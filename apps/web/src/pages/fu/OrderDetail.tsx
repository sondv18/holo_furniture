// SPDX-License-Identifier: GPL-3.0-or-later
// Chi tiết đơn nội thất: tiến độ từng hạng mục, thu cọc/thu tiền, phát sinh có duyệt, lịch giao/lắp,
// biên bản nghiệm thu, bảo hành, quyết toán cọc + công nợ, hủy đơn.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Ban, CalendarPlus, Check, ClipboardCheck, HandCoins, Plus, Printer, ShieldCheck, Wrench, X } from 'lucide-react';
import { canAdvanceItem, itemAcceptable, type ItemStatus } from '@furniture/shared';
import { api, errMsg, newIdemKey } from '../../lib/api.ts';
import { methodLabel, money, qty } from '../../lib/format.ts';
import { printUrl } from '../../lib/print.ts';
import { toast, useApp } from '../../lib/store.ts';
import { t } from '../../lib/i18n.ts';
import { confirmDialog } from '../../components/dialogs.tsx';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Modal, MoneyInput, PageHeader, Select, Stat, Table, Textarea } from '../../components/ui.tsx';
import { askText } from './askText.tsx';
import { JobDialog, RescheduleDialog } from './JobDialog.tsx';
import {
  CHANGE_STATUS_LABEL,
  CLAIM_STATUS_LABEL,
  ItemStatusBadge,
  JOB_KIND_LABEL,
  JOB_STATUS_LABEL,
  ORDER_STATUS_LABEL,
  PAY_KIND_LABEL,
  Progress,
  dims,
  dl,
  dtl,
  fromLocalDate,
  itemStatusLabel,
  lbl,
  supplyLabel,
  type ClaimRow,
  type JobRow,
  type OrderHead,
  type OrderItem,
} from './common.tsx';

interface OrderFull extends OrderHead {
  items: OrderItem[];
  payments: { id: string; docNo: string; kind: string; method: string; amountMinor: number; note: string | null; createdBy: string; createdAt: number }[];
  changes: { id: string; code: string; description: string; amountMinor: number; costMinor: number; status: string; requestedBy: string; createdAt: number; decidedBy: string | null; decisionNote: string | null }[];
  jobs: JobRow[];
  acceptances: { id: string; code: string; signerName: string; passed: boolean; createdAt: number; note: string | null; items: { orderItemId: string; name: string; ok: boolean; note: string | null }[] }[];
  claims: ClaimRow[];
}

export default function OrderDetail() {
  const { id = '' } = useParams();
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const o = useQuery({ queryKey: ['fu-order', id], queryFn: () => api.get<OrderFull>(`/fu/orders/${id}`) });
  const [pay, setPay] = useState<'deposit' | 'payment' | 'refund' | null>(null);
  const [advance, setAdvance] = useState<OrderItem | null>(null);
  const [job, setJob] = useState(false);
  const [resched, setResched] = useState<JobRow | null>(null);
  const [accept, setAccept] = useState(false);
  const [change, setChange] = useState(false);
  const [claim, setClaim] = useState<OrderItem | null>(null);
  const [cancel, setCancel] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['fu-order', id] });
    void qc.invalidateQueries({ queryKey: ['fu-orders'] });
    void qc.invalidateQueries({ queryKey: ['fu-jobs'] });
  };
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  if (!o.data) return null;
  const d = o.data;
  const open = d.status === 'open';
  const m = d.money;
  const depositOk = m.netPaidMinor >= m.depositRequiredMinor;
  return (
    <div>
      <div className="mb-2">
        <Link to="/orders" className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline">
          <ArrowLeft size={14} /> {t('Đơn nội thất')}
        </Link>
      </div>
      <PageHeader
        title={`${d.code} · ${d.projectName}`}
        actions={
          <>
            {open && can('orders.collect') && (
              <>
                <Button data-tour="order-collect" onClick={() => setPay(depositOk ? 'payment' : 'deposit')}>
                  <HandCoins size={16} /> {depositOk ? t('Thu tiền') : t('Thu cọc')}
                </Button>
                {m.netPaidMinor > 0 && (
                  <Button variant="outline" onClick={() => setPay('refund')}>
                    {t('Hoàn tiền')}
                  </Button>
                )}
              </>
            )}
            {open && (
              <Button
                variant="outline"
                data-tour="order-settle"
                onClick={async () => {
                  if (!(await confirmDialog(t('Quyết toán đơn'), t('Phần còn phải thu {amount} sẽ ghi vào công nợ của công trình. Đơn đã quyết toán không sửa được.', { amount: money(m.remainingMinor) }), t('Quyết toán')))) return;
                  await run(() => api.post(`/fu/orders/${id}/settle`, {}), t('Đã quyết toán đơn'));
                }}
              >
                <Check size={16} /> {t('Quyết toán')}
              </Button>
            )}
            {open && (
              <Button variant="ghost" onClick={() => setCancel(true)}>
                <Ban size={16} /> {t('Hủy đơn')}
              </Button>
            )}
          </>
        }
      >
        <span>
          {d.customerName}
          {d.customerPhone ? ` · ${d.customerPhone}` : ''} · {t('Báo giá {code} phiên bản {n}', { code: d.quoteCode, n: d.quoteVersion })} ·{' '}
          <Link className="text-brand-700 hover:underline" to={`/projects/${d.projectId}`}>
            {t('Hồ sơ công trình')}
          </Link>
        </span>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Badge color={open ? 'amber' : d.status === 'settled' ? 'green' : 'slate'}>{lbl(ORDER_STATUS_LABEL, d.status)}</Badge>
        <Progress pct={d.progressPct} />
        {d.late && <Badge color="red">{t('Trễ hẹn')}</Badge>}
        {d.expectedDoneAt && <span className="text-sm text-slate-500">{t('Hẹn hoàn thành {d}', { d: dtl(d.expectedDoneAt) })}</span>}
        {d.cancelReason && <span className="text-sm text-red-600">{d.cancelReason}</span>}
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5" data-tour="order-money">
        <Stat label={t('Hợp đồng')} value={money(m.contractMinor)} />
        <Stat label={t('Phát sinh đã duyệt')} value={money(m.approvedChangesMinor)} sub={m.pendingChangesMinor ? t('Chờ duyệt {amount}', { amount: money(m.pendingChangesMinor) }) : undefined} />
        <Stat label={t('Tổng giá trị')} value={money(m.totalMinor)} />
        <Stat label={t('Khách đã trả')} value={money(m.netPaidMinor)} sub={depositOk ? t('Đã đủ cọc') : t('Cọc tối thiểu {amount}', { amount: money(m.depositRequiredMinor) })} tone={depositOk ? 'green' : 'red'} />
        <Stat label={d.status === 'settled' ? t('Đã ghi công nợ') : t('Còn phải thu')} value={money(d.status === 'settled' ? d.debtPostedMinor : d.status === 'cancelled' ? 0 : m.remainingMinor)} tone={m.remainingMinor > 0 && open ? 'red' : undefined} />
      </div>

      <Card
        className="mb-4"
        title={t('Hạng mục và tiến độ')}
        actions={
          open &&
          can('install.manage') && (
            <>
              <Button size="sm" variant="outline" data-tour="order-schedule" onClick={() => setJob(true)}>
                <CalendarPlus size={14} /> {t('Xếp lịch giao / lắp')}
              </Button>
              <Button size="sm" variant="outline" data-tour="order-accept" onClick={() => setAccept(true)}>
                <ClipboardCheck size={14} /> {t('Nghiệm thu')}
              </Button>
            </>
          )
        }
      >
        <Table
          rows={d.items}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'n',
              header: t('Hạng mục'),
              primary: true,
              render: (r) => (
                <div>
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-slate-500">{[r.area, r.material, r.color, dims(r.widthMm, r.heightMm, r.depthMm)].filter(Boolean).join(' · ')}</div>
                </div>
              ),
            },
            { key: 'q', header: t('Số lượng'), align: 'right', render: (r) => `${qty(r.qtyMilli)}` },
            { key: 's', header: t('Trạng thái'), render: (r) => <ItemStatusBadge s={r.status} /> },
            { key: 'k', header: t('Nguồn hàng'), render: (r) => [supplyLabel(r.supplyKind), r.supplierName].filter(Boolean).join(' · ') },
            { key: 'e', header: t('Dự kiến có hàng'), render: (r) => dl(r.expectedAt) },
            { key: 'v', header: t('Giá trị'), align: 'right', render: (r) => <span className="whitespace-nowrap">{money(r.lineTotalMinor)}</span> },
            ...(can('reports.view') ? [{ key: 'c', header: t('Giá vốn'), align: 'right' as const, render: (r: OrderItem) => <span className="whitespace-nowrap">{money(r.actualCostMinor ?? r.plannedCostMinor)}</span> }] : []),
            { key: 'w', header: t('Bảo hành đến'), render: (r) => <span className="whitespace-nowrap">{r.warrantyUntil ? dl(r.warrantyUntil) : ''}</span> },
            {
              key: 'a',
              header: '',
              render: (r) => (
                <div className="flex gap-1">
                  {open && can('orders.manage') && ['waiting', 'ordered', 'producing'].includes(r.status) && (
                    <Button size="sm" variant="outline" onClick={() => setAdvance(r)}>
                      {t('Cập nhật')}
                    </Button>
                  )}
                  {r.status === 'accepted' && can('warranty.manage') && (
                    <Button size="sm" variant="ghost" onClick={() => setClaim(r)}>
                      <ShieldCheck size={14} /> {t('Bảo hành')}
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('Lịch giao / lắp')}>
          <Table
            rows={d.jobs}
            rowKey={(r) => r.id}
            empty={t('Chưa có lịch')}
            columns={[
              {
                key: 'c',
                header: t('Lịch'),
                primary: true,
                render: (r) => (
                  <div>
                    <span className="font-mono text-xs">{r.code}</span> · {lbl(JOB_KIND_LABEL, r.kind)} · {r.teamName}
                    <div className="text-xs text-slate-500">{r.items.map((i) => i.name).join(', ')}</div>
                  </div>
                ),
              },
              { key: 't', header: t('Thời gian'), render: (r) => `${dtl(r.startAt)} → ${dtl(r.endAt)}` },
              { key: 's', header: t('Trạng thái'), render: (r) => <Badge color={r.status === 'done' ? 'green' : r.status === 'cancelled' ? 'slate' : 'amber'}>{lbl(JOB_STATUS_LABEL, r.status)}</Badge> },
              {
                key: 'a',
                header: '',
                render: (r) => r.status === 'planned' && can(r.kind === 'warranty' ? 'warranty.manage' : 'install.manage') && <JobActions job={r} onDone={refresh} onReschedule={() => setResched(r)} />,
              },
            ]}
          />
        </Card>
        <Card
          title={t('Phát sinh')}
          actions={
            open &&
            can('orders.manage') && (
              <Button size="sm" variant="outline" onClick={() => setChange(true)}>
                <Plus size={14} /> {t('Thêm phát sinh')}
              </Button>
            )
          }
        >
          <Table
            rows={d.changes}
            rowKey={(r) => r.id}
            empty={t('Chưa có phát sinh')}
            columns={[
              { key: 'd', header: t('Nội dung'), primary: true, render: (r) => <div>{r.description}<div className="text-xs text-slate-500">{r.code} · {r.requestedBy}</div></div> },
              { key: 'm', header: t('Số tiền'), align: 'right', render: (r) => money(r.amountMinor) },
              { key: 's', header: t('Trạng thái'), render: (r) => <Badge color={r.status === 'approved' ? 'green' : r.status === 'rejected' ? 'slate' : 'amber'}>{lbl(CHANGE_STATUS_LABEL, r.status)}</Badge> },
              {
                key: 'a',
                header: '',
                render: (r) =>
                  r.status === 'pending' &&
                  open &&
                  can('orders.manage') && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => void run(() => api.post(`/fu/changes/${r.id}/decide`, { approve: true }), t('Đã duyệt phát sinh'))}>
                        <Check size={14} />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          const note = await askText(t('Không duyệt phát sinh'), t('Lý do'));
                          if (note) await run(() => api.post(`/fu/changes/${r.id}/decide`, { approve: false, note }), t('Đã ghi không duyệt'));
                        }}
                      >
                        <X size={14} />
                      </Button>
                    </div>
                  ),
              },
            ]}
          />
        </Card>
        <Card title={t('Thu / hoàn tiền')}>
          <Table
            rows={d.payments}
            rowKey={(r) => r.id}
            empty={t('Chưa thu tiền')}
            columns={[
              { key: 'n', header: t('Chứng từ'), primary: true, render: (r) => <span className="font-mono text-xs">{r.docNo}</span> },
              { key: 'k', header: t('Loại'), render: (r) => `${lbl(PAY_KIND_LABEL, r.kind)} · ${methodLabel(r.method)}` },
              { key: 'm', header: t('Số tiền'), align: 'right', render: (r) => <span className={r.kind === 'refund' ? 'text-red-600' : ''}>{money(r.kind === 'refund' ? -r.amountMinor : r.amountMinor)}</span> },
              { key: 't', header: t('Thời gian'), render: (r) => dtl(r.createdAt) },
            ]}
          />
        </Card>
        <Card title={t('Biên bản nghiệm thu')}>
          {!d.acceptances.length && <div className="text-sm text-slate-400">{t('Chưa nghiệm thu')}</div>}
          <div className="space-y-2">
            {d.acceptances.map((a) => (
              <div key={a.id} className="rounded border border-slate-200 p-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span>
                    <span className="font-mono text-xs">{a.code}</span> · {a.signerName} · {dtl(a.createdAt)}
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge color={a.passed ? 'green' : 'amber'}>{a.passed ? t('Đạt') : t('Có lỗi')}</Badge>
                    <Button size="sm" variant="ghost" title={t('In biên bản')} onClick={() => void printUrl(`/print/fu-acceptance/${d.id}?a=${a.id}`)}>
                      <Printer size={14} />
                    </Button>
                  </span>
                </div>
                <ul className="mt-1 text-xs text-slate-600">
                  {a.items.map((x) => (
                    <li key={x.orderItemId}>
                      {x.ok ? '✓' : '✗'} {x.name}
                      {x.note ? ` · ${x.note}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
        <Card title={t('Bảo hành')} className="lg:col-span-2">
          <Table
            rows={d.claims}
            rowKey={(r) => r.id}
            empty={t('Chưa có phiếu bảo hành')}
            columns={[
              { key: 'c', header: t('Phiếu'), primary: true, render: (r) => <span className="font-mono text-xs">{r.code}</span> },
              { key: 'i', header: t('Hạng mục'), render: (r) => r.itemName },
              { key: 'x', header: t('Lỗi'), render: (r) => r.issue },
              { key: 'w', header: t('Trong hạn'), render: (r) => (r.inWarranty ? <Badge color="green">{t('Trong hạn')}</Badge> : <Badge color="red">{t('Hết hạn')}</Badge>) },
              { key: 's', header: t('Trạng thái'), render: (r) => lbl(CLAIM_STATUS_LABEL, r.status) },
            ]}
          />
        </Card>
      </div>

      {pay && <PayDialog orderId={id} kind={pay} money={m} onClose={() => setPay(null)} onDone={refresh} />}
      {advance && <AdvanceDialog orderId={id} item={advance} onClose={() => setAdvance(null)} onDone={refresh} />}
      {job && <JobDialog orderId={id} items={d.items} onClose={() => setJob(false)} />}
      {resched && <RescheduleDialog job={resched} onClose={() => setResched(null)} />}
      {accept && <AcceptDialog order={d} onClose={() => setAccept(false)} onDone={refresh} />}
      {change && <ChangeDialog orderId={id} onClose={() => setChange(false)} onDone={refresh} />}
      {claim && <ClaimDialog item={claim} onClose={() => setClaim(null)} onDone={refresh} />}
      {cancel && <CancelDialog orderId={id} paid={m.netPaidMinor} onClose={() => setCancel(false)} onDone={refresh} />}
    </div>
  );
}

export function JobActions({ job, onDone, onReschedule }: { job: JobRow; onDone: () => void; onReschedule: () => void }) {
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      onDone();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="outline" title={t('Hoàn thành')} onClick={() => void run(() => api.post(`/fu/jobs/${job.id}/done`, {}), t('Đã ghi hoàn thành'))}>
        <Check size={14} />
      </Button>
      <Button size="sm" variant="ghost" title={t('Đổi lịch')} onClick={onReschedule}>
        <Wrench size={14} />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        title={t('Hủy lịch')}
        onClick={async () => {
          const reason = await askText(t('Hủy lịch {code}', { code: job.code }), t('Lý do'));
          if (reason) await run(() => api.post(`/fu/jobs/${job.id}/cancel`, { reason }), t('Đã hủy lịch'));
        }}
      >
        <X size={14} />
      </Button>
    </div>
  );
}

function PayDialog({ orderId, kind: k0, money: m, onClose, onDone }: { orderId: string; kind: 'deposit' | 'payment' | 'refund'; money: OrderHead['money']; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState(k0);
  const suggest = kind === 'refund' ? 0 : kind === 'deposit' ? Math.max(0, Math.min(m.remainingMinor, m.depositRequiredMinor - m.netPaidMinor)) : m.remainingMinor;
  const [amount, setAmount] = useState<number | null>(suggest || null);
  const [method, setMethod] = useState<'cash' | 'bank_transfer'>('cash');
  const [note, setNote] = useState('');
  const [key] = useState(newIdemKey());
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ docNo: string }>(`/fu/orders/${orderId}/payments`, { kind, method, amountMinor: amount, note: note || null }, { headers: { 'Idempotency-Key': key } });
      toast(t('Đã ghi {doc}', { doc: r.docNo }));
      onDone();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={lbl(PAY_KIND_LABEL, kind)}
      footer={
        <Button loading={busy} onClick={() => void save()} disabled={!amount || (kind === 'refund' && note.trim().length < 3)}>
          {t('Ghi nhận')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <Field label={t('Loại')}>
          <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="deposit">{t('Thu cọc')}</option>
            <option value="payment">{t('Thu tiền')}</option>
            <option value="refund">{t('Hoàn tiền')}</option>
          </Select>
        </Field>
        <Field label={t('Số tiền')} hint={kind === 'refund' ? t('Khách đã trả {amount}', { amount: money(m.netPaidMinor) }) : t('Còn phải thu {amount}', { amount: money(m.remainingMinor) })}>
          <MoneyInput autoFocus value={amount} onChange={setAmount} />
        </Field>
        <Field label={t('Hình thức')}>
          <Select value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
            <option value="cash">{t('Tiền mặt')}</option>
            <option value="bank_transfer">{t('Chuyển khoản')}</option>
          </Select>
        </Field>
        <Field label={kind === 'refund' ? t('Lý do hoàn *') : t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function AdvanceDialog({ orderId, item, onClose, onDone }: { orderId: string; item: OrderItem; onClose: () => void; onDone: () => void }) {
  const can = useApp((s) => s.can);
  const options = (['ordered', 'producing', 'ready'] as ItemStatus[]).filter((s) => canAdvanceItem(item.status, s, item.supplyKind));
  const [to, setTo] = useState<ItemStatus>(options[0] ?? 'ready');
  const suppliers = useQuery({ queryKey: ['suppliers-pick'], queryFn: () => api.get<any>('/suppliers?limit=200'), enabled: to === 'ordered' });
  const [supplierId, setSupplierId] = useState('');
  const [cost, setCost] = useState<number | null>(item.actualCostMinor);
  const [expected, setExpected] = useState('');
  const [note, setNote] = useState('');
  const list: { id: string; name: string }[] = Array.isArray(suppliers.data) ? suppliers.data : (suppliers.data?.items ?? []);
  const save = async () => {
    try {
      await api.post(`/fu/orders/${orderId}/items/${item.id}/advance`, {
        status: to,
        supplierId: to === 'ordered' ? supplierId || list[0]?.id : null,
        actualCostMinor: cost,
        expectedAt: expected ? fromLocalDate(expected) : null,
        note: note || null,
      });
      toast(t('Đã cập nhật hạng mục'));
      onDone();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <Modal open onClose={onClose} title={item.name} footer={<Button onClick={() => void save()}>{t('Lưu')}</Button>}>
      <div className="mb-2 text-sm text-slate-500">
        {t('Hiện tại')}: {itemStatusLabel(item.status)} · {supplyLabel(item.supplyKind)}
      </div>
      <div className="grid gap-3">
        <Field label={t('Chuyển sang')}>
          <Select value={to} onChange={(e) => setTo(e.target.value as ItemStatus)}>
            {options.map((s) => (
              <option key={s} value={s}>
                {itemStatusLabel(s)}
              </option>
            ))}
          </Select>
        </Field>
        {to === 'ordered' && (
          <Field label={t('Nhà cung cấp *')}>
            <Select value={supplierId || list[0]?.id || ''} onChange={(e) => setSupplierId(e.target.value)}>
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {to !== 'ready' && (
          <Field label={t('Dự kiến có hàng')}>
            <Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
          </Field>
        )}
        {can('reports.view') && (
          <Field label={t('Giá vốn thực tế')} hint={item.supplyKind === 'supplier' && to === 'ready' ? t('Hàng nhà cung cấp về: số này ghi vào công nợ phải trả nhà cung cấp') : t('Bỏ trống nếu chưa biết')}>
            <MoneyInput value={cost} onChange={setCost} />
          </Field>
        )}
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function AcceptDialog({ order, onClose, onDone }: { order: OrderFull; onClose: () => void; onDone: () => void }) {
  const eligible = order.items.filter((i) => itemAcceptable(i.status, i.needsInstall));
  const [rows, setRows] = useState(() => eligible.map((i) => ({ id: i.id, name: i.name, use: true, ok: true, note: '' })));
  const [signer, setSigner] = useState(order.customerName);
  const [phone, setPhone] = useState(order.customerPhone ?? '');
  const jobs = order.jobs.filter((j) => j.status === 'done' && j.kind === 'install');
  const [jobId, setJobId] = useState(jobs[jobs.length - 1]?.id ?? '');
  const [note, setNote] = useState('');
  const use = rows.filter((r) => r.use);
  const save = async () => {
    try {
      const r = await api.post<{ code: string; passed: boolean }>(`/fu/orders/${order.id}/acceptances`, {
        signerName: signer,
        signerPhone: phone || null,
        jobId: jobId || null,
        note: note || null,
        items: use.map((x) => ({ orderItemId: x.id, ok: x.ok, note: x.note || null })),
      });
      toast(r.passed ? t('Nghiệm thu đạt {code}', { code: r.code }) : t('Đã lập biên bản {code}, có hạng mục lỗi', { code: r.code }));
      onDone();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={t('Lập biên bản nghiệm thu')}
      footer={
        <Button onClick={() => void save()} disabled={!use.length || !signer.trim() || use.some((x) => !x.ok && x.note.trim().length < 1)}>
          {t('Lưu biên bản')}
        </Button>
      }
    >
      {!eligible.length ? (
        <Alert kind="warn">{t('Chưa có hạng mục đã lắp (hoặc đã giao với hàng không cần lắp) để nghiệm thu.')}</Alert>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <Field label={t('Người ký nhận *')}>
              <Input value={signer} onChange={(e) => setSigner(e.target.value)} />
            </Field>
            <Field label={t('SĐT người ký')}>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field label={t('Theo lịch lắp')}>
              <Select value={jobId} onChange={(e) => setJobId(e.target.value)}>
                <option value="">{t('Không gắn lịch')}</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.code} · {j.teamName}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {rows.map((r, i) => (
            <div key={r.id} className="grid items-center gap-2 rounded border border-slate-200 p-2 md:grid-cols-[1fr_auto_auto_2fr]">
              <Checkbox checked={r.use} onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, use: v } : x)))} label={r.name} />
              <Checkbox checked={r.ok} onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, ok: v } : x)))} label={t('Đạt')} />
              <span />
              <Input placeholder={r.ok ? t('Ghi chú') : t('Mô tả lỗi *')} value={r.note} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)))} />
            </div>
          ))}
          <Field label={t('Ghi chú biên bản')}>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      )}
    </Modal>
  );
}

function ChangeDialog({ orderId, onClose, onDone }: { orderId: string; onClose: () => void; onDone: () => void }) {
  const can = useApp((s) => s.can);
  const [desc, setDesc] = useState('');
  const [sign, setSign] = useState<1 | -1>(1);
  const [amount, setAmount] = useState<number | null>(null);
  const [cost, setCost] = useState<number | null>(0);
  const save = async () => {
    try {
      await api.post(`/fu/orders/${orderId}/changes`, { description: desc, amountMinor: sign * (amount ?? 0), costMinor: cost ?? 0 });
      toast(t('Đã thêm phát sinh, chờ duyệt'));
      onDone();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Thêm phát sinh')}
      footer={
        <Button onClick={() => void save()} disabled={desc.trim().length < 3}>
          {t('Lưu')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <Field label={t('Nội dung *')}>
          <Textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Field label={t('Loại')}>
          <Select value={String(sign)} onChange={(e) => setSign(e.target.value === '-1' ? -1 : 1)}>
            <option value="1">{t('Tăng giá trị đơn')}</option>
            <option value="-1">{t('Giảm giá trị đơn')}</option>
          </Select>
        </Field>
        <Field label={t('Số tiền')}>
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        {can('reports.view') && (
          <Field label={t('Chi phí phát sinh (giá vốn)')}>
            <MoneyInput value={cost} onChange={setCost} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function ClaimDialog({ item, onClose, onDone }: { item: OrderItem; onClose: () => void; onDone: () => void }) {
  const [issue, setIssue] = useState('');
  const save = async () => {
    try {
      const r = await api.post<{ code: string; inWarranty: boolean }>('/fu/warranty', { orderItemId: item.id, issue });
      toast(r.inWarranty ? t('Đã tiếp nhận {code}: trong hạn bảo hành', { code: r.code }) : t('Đã tiếp nhận {code}: hết hạn bảo hành, sửa có tính phí', { code: r.code }));
      onDone();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Tiếp nhận bảo hành: {name}', { name: item.name })}
      footer={
        <Button onClick={() => void save()} disabled={issue.trim().length < 3}>
          {t('Tiếp nhận')}
        </Button>
      }
    >
      <div className="mb-2 text-sm text-slate-500">{item.warrantyUntil ? t('Bảo hành đến {d}', { d: dl(item.warrantyUntil) }) : t('Hạng mục không có bảo hành')}</div>
      <Field label={t('Lỗi khách báo *')}>
        <Textarea autoFocus rows={3} value={issue} onChange={(e) => setIssue(e.target.value)} />
      </Field>
    </Modal>
  );
}

function CancelDialog({ orderId, paid, onClose, onDone }: { orderId: string; paid: number; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState<number | null>(0);
  const [method, setMethod] = useState<'cash' | 'bank_transfer'>('cash');
  const [key] = useState(newIdemKey());
  const save = async () => {
    try {
      const r = await api.post<{ refundMinor: number; keptMinor: number }>(`/fu/orders/${orderId}/cancel`, { reason, refundMinor: refund ?? 0, method }, { headers: { 'Idempotency-Key': key } });
      toast(t('Đã hủy đơn. Hoàn {refund}, giữ lại {kept}', { refund: money(r.refundMinor), kept: money(r.keptMinor) }));
      onDone();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Hủy đơn')}
      footer={
        <Button variant="danger" onClick={() => void save()} disabled={reason.trim().length < 3}>
          {t('Hủy đơn')}
        </Button>
      }
    >
      <Alert kind="warn">{t('Chỉ hủy được đơn chưa giao/lắp hạng mục nào. Phần khách đã trả không hoàn được giữ lại làm doanh thu hủy.')}</Alert>
      <div className="mt-3 grid gap-3">
        <Field label={t('Lý do hủy *')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label={t('Hoàn cho khách')} hint={t('Khách đã trả {amount}', { amount: money(paid) })}>
          <MoneyInput value={refund} onChange={setRefund} />
        </Field>
        <Field label={t('Hình thức hoàn')}>
          <Select value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
            <option value="cash">{t('Tiền mặt')}</option>
            <option value="bank_transfer">{t('Chuyển khoản')}</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
