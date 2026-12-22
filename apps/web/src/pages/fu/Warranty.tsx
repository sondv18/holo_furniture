// SPDX-License-Identifier: GPL-3.0-or-later
// Phiếu bảo hành: tiếp nhận lỗi (trong màn chi tiết đơn), xếp lịch sửa, ghi kết quả. Ngoài hạn bảo hành sửa có tính phí → công nợ.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api, errMsg } from '../../lib/api.ts';
import { money } from '../../lib/format.ts';
import { toast, useApp } from '../../lib/store.ts';
import { t } from '../../lib/i18n.ts';
import { Badge, Button, Field, Input, Modal, MoneyInput, PageHeader, Select, Table, Textarea } from '../../components/ui.tsx';
import { CLAIM_STATUS_LABEL, dtl, fromLocalInput, lbl, toLocalInput, type ClaimRow, type TeamRow } from './common.tsx';

export default function Warranty() {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [status, setStatus] = useState('active');
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['fu-claims', status, q], queryFn: () => api.get<ClaimRow[]>(`/fu/warranty?status=${status}&q=${encodeURIComponent(q)}`) });
  const [sched, setSched] = useState<ClaimRow | null>(null);
  const [resolve, setResolve] = useState<ClaimRow | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['fu-claims'] });
    void qc.invalidateQueries({ queryKey: ['fu-jobs'] });
  };
  return (
    <div>
      <PageHeader title={t('Bảo hành')}>{t('Tiếp nhận bảo hành từ hạng mục đã nghiệm thu trong màn chi tiết đơn nội thất.')}</PageHeader>
      <div className="mb-3 flex flex-wrap gap-2" data-tour="warranty-filter">
        <Input className="w-72" placeholder={t('Tìm phiếu, khách, hạng mục…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">{t('Đang xử lý')}</option>
          <option value="fixed">{t('Đã sửa xong')}</option>
          <option value="rejected">{t('Từ chối')}</option>
          <option value="">{t('Tất cả')}</option>
        </Select>
      </div>
      <div data-tour="warranty-list">
        <Table
          rows={list.data ?? []}
          rowKey={(r) => r.id}
          empty={t('Không có phiếu bảo hành')}
          columns={[
            {
              key: 'c',
              header: t('Phiếu'),
              primary: true,
              render: (r) => (
                <div>
                  <div>
                    <span className="font-mono text-xs">{r.code}</span> · {r.itemName}
                  </div>
                  <div className="text-xs text-slate-500">
                    <Link className="text-brand-700 hover:underline" to={`/orders/${r.orderId}`}>
                      {r.orderCode}
                    </Link>{' '}
                    · {r.customerName}
                    {r.customerPhone ? ` · ${r.customerPhone}` : ''}
                  </div>
                </div>
              ),
            },
            { key: 'i', header: t('Lỗi'), render: (r) => r.issue },
            { key: 'd', header: t('Ngày báo'), render: (r) => dtl(r.reportedAt) },
            { key: 'w', header: t('Hạn bảo hành'), render: (r) => <Badge color={r.inWarranty ? 'green' : 'red'}>{r.inWarranty ? t('Trong hạn') : t('Hết hạn')}</Badge> },
            { key: 's', header: t('Trạng thái'), render: (r) => <div>{lbl(CLAIM_STATUS_LABEL, r.status)}{r.resolution && <div className="text-xs text-slate-500">{r.resolution}</div>}{r.chargeMinor > 0 && <div className="text-xs">{t('Phí sửa')}: {money(r.chargeMinor)}</div>}</div> },
            {
              key: 'a',
              header: '',
              render: (r) =>
                can('warranty.manage') &&
                (r.status === 'open' || r.status === 'scheduled') && (
                  <div className="flex gap-1">
                    {r.status === 'open' && (
                      <Button size="sm" variant="outline" data-tour="warranty-schedule" onClick={() => setSched(r)}>
                        {t('Xếp lịch sửa')}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" data-tour="warranty-resolve" onClick={() => setResolve(r)}>
                      {t('Ghi kết quả')}
                    </Button>
                  </div>
                ),
            },
          ]}
        />
      </div>
      {sched && <SchedDialog claim={sched} onClose={() => setSched(null)} onDone={refresh} />}
      {resolve && <ResolveDialog claim={resolve} onClose={() => setResolve(null)} onDone={refresh} />}
    </div>
  );
}

function SchedDialog({ claim, onClose, onDone }: { claim: ClaimRow; onClose: () => void; onDone: () => void }) {
  const teams = useQuery({ queryKey: ['fu-teams'], queryFn: () => api.get<TeamRow[]>('/fu/teams') });
  const s0 = (() => {
    const x = new Date(Date.now() + 86_400_000);
    x.setHours(9, 0, 0, 0);
    return x.getTime();
  })();
  const [teamId, setTeamId] = useState('');
  const [start, setStart] = useState(toLocalInput(s0));
  const [end, setEnd] = useState(toLocalInput(s0 + 2 * 3_600_000));
  const [note, setNote] = useState('');
  const team = teamId || teams.data?.find((x) => x.active)?.id || '';
  const save = async () => {
    try {
      await api.post(`/fu/warranty/${claim.id}/schedule`, { teamId: team, startAt: fromLocalInput(start), endAt: fromLocalInput(end), note: note || null });
      toast(t('Đã xếp lịch sửa'));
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
      title={t('Xếp lịch sửa {code}', { code: claim.code })}
      footer={
        <Button onClick={() => void save()} disabled={!team}>
          {t('Lưu lịch')}
        </Button>
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={t('Đội')} className="md:col-span-2">
          <Select value={team} onChange={(e) => setTeamId(e.target.value)}>
            {teams.data
              ?.filter((x) => x.active)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t('Bắt đầu (giờ máy)')}>
          <Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label={t('Kết thúc (giờ máy)')}>
          <Input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
        <Field label={t('Ghi chú')} className="md:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function ResolveDialog({ claim, onClose, onDone }: { claim: ClaimRow; onClose: () => void; onDone: () => void }) {
  const can = useApp((s) => s.can);
  const [status, setStatus] = useState<'fixed' | 'rejected'>('fixed');
  const [resolution, setResolution] = useState('');
  const [charge, setCharge] = useState<number | null>(0);
  const [cost, setCost] = useState<number | null>(0);
  const save = async () => {
    try {
      await api.post(`/fu/warranty/${claim.id}/resolve`, { status, resolution: resolution || null, chargeMinor: claim.inWarranty ? 0 : (charge ?? 0), costMinor: cost ?? 0 });
      toast(t('Đã ghi kết quả bảo hành'));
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
      title={t('Kết quả {code}', { code: claim.code })}
      footer={
        <Button onClick={() => void save()} disabled={status === 'rejected' && resolution.trim().length < 3}>
          {t('Lưu')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <Field label={t('Kết quả')}>
          <Select value={status} onChange={(e) => setStatus(e.target.value as 'fixed' | 'rejected')}>
            <option value="fixed">{t('Đã sửa xong')}</option>
            <option value="rejected">{t('Từ chối bảo hành')}</option>
          </Select>
        </Field>
        <Field label={status === 'rejected' ? t('Lý do từ chối *') : t('Cách xử lý')}>
          <Textarea rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} />
        </Field>
        {!claim.inWarranty && status === 'fixed' && (
          <Field label={t('Phí sửa thu khách')} hint={t('Hết hạn bảo hành: phí sửa ghi vào công nợ của khách')}>
            <MoneyInput value={charge} onChange={setCharge} />
          </Field>
        )}
        {can('reports.view') && (
          <Field label={t('Chi phí sửa (giá vốn)')}>
            <MoneyInput value={cost} onChange={setCost} />
          </Field>
        )}
      </div>
    </Modal>
  );
}
