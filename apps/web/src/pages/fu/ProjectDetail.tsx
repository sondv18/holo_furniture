// SPDX-License-Identifier: GPL-3.0-or-later
// Hồ sơ một công trình: đo đạc + ảnh hiện trường, báo giá theo phiên bản (duyệt thiết kế, khách chốt), lên đơn.
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Camera, Check, Copy, FileText, Pencil, Plus, Printer, Send, Trash2, X } from 'lucide-react';
import { parseQty } from '@furniture/shared';
import { api, errMsg } from '../../lib/api.ts';
import { money, qty } from '../../lib/format.ts';
import { printUrl } from '../../lib/print.ts';
import { toast, useApp } from '../../lib/store.ts';
import { t } from '../../lib/i18n.ts';
import { confirmDialog } from '../../components/dialogs.tsx';
import { Alert, Badge, Button, Card, Field, Input, Modal, PageHeader, Table, Tabs, Textarea } from '../../components/ui.tsx';
import type { ProjectRow } from '../Projects.tsx';
import { QuoteEditor, itemsFromMeasurements } from './QuoteEditor.tsx';
import { askText } from './askText.tsx';
import { DESIGN_STATUS_LABEL, QUOTE_STATUS_LABEL, dims, dtl, fromLocalDate, lbl, toLocalDate, type QuoteRow } from './common.tsx';

export interface Measurement {
  id: string;
  area: string;
  itemName: string;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  qtyMilli: number;
  model: string | null;
  material: string | null;
  color: string | null;
  note: string | null;
  measuredAt: number;
  createdBy: string;
  photoCount: number;
}

type Tab = 'measure' | 'quotes' | 'orders';

export default function ProjectDetail() {
  const { id = '' } = useParams();
  const [tab, setTab] = useState<Tab>('measure');
  const project = useQuery({ queryKey: ['projects', 'one', id], queryFn: () => api.get<ProjectRow>(`/projects/${id}`) });
  const p = project.data;
  return (
    <div>
      <div className="mb-2">
        <Link to="/projects" className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline">
          <ArrowLeft size={14} /> {t('Công trình')}
        </Link>
      </div>
      <PageHeader title={p ? `${p.code} · ${p.name}` : t('Công trình')}>
        {p && (
          <span>
            {p.customerName}
            {p.address ? ` · ${p.address}` : ''}
            {p.contactPhone ? ` · ${p.contactPhone}` : ''}
          </span>
        )}
      </PageHeader>
      <div className="mb-3" data-tour="project-tabs">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'measure', label: t('Đo đạc') },
            { value: 'quotes', label: t('Báo giá') },
            { value: 'orders', label: t('Đơn nội thất') },
          ]}
        />
      </div>
      {tab === 'measure' && <MeasureTab projectId={id} />}
      {tab === 'quotes' && <QuotesTab projectId={id} closed={p?.status === 'closed'} />}
      {tab === 'orders' && <OrdersOfProject projectId={id} />}
    </div>
  );
}

// ---------------------------------------------------------------- Đo đạc
function MeasureTab({ projectId }: { projectId: string }) {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Partial<Measurement> | null>(null);
  const list = useQuery({ queryKey: ['fu-measure', projectId], queryFn: () => api.get<Measurement[]>(`/fu/projects/${projectId}/measurements`) });
  const photos = useQuery({ queryKey: ['fu-photos', projectId], queryFn: () => api.get<{ id: string; measurementId: string | null; caption: string | null; createdAt: number }[]>(`/fu/projects/${projectId}/photos`) });
  const fileRef = useRef<HTMLInputElement>(null);
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  const [view, setView] = useState<string | null>(null);
  const upload = async (file: File) => {
    try {
      const dataUrl = await shrinkImage(file);
      await api.post(`/fu/projects/${projectId}/photos`, { measurementId: photoFor, caption: file.name.slice(0, 200), dataUrl });
      toast(t('Đã thêm ảnh'));
      void qc.invalidateQueries({ queryKey: ['fu-photos', projectId] });
      void qc.invalidateQueries({ queryKey: ['fu-measure', projectId] });
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const del = async (m: Measurement) => {
    if (!(await confirmDialog(t('Xóa số đo'), `${m.area} · ${m.itemName}`, t('Xóa'), true))) return;
    try {
      await api.del(`/fu/projects/${projectId}/measurements/${m.id}`);
      void qc.invalidateQueries({ queryKey: ['fu-measure', projectId] });
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div className="space-y-4">
      <Card
        title={t('Số đo tại công trình (mm)')}
        actions={
          can('quotes.write') && (
            <>
              <Button size="sm" variant="outline" onClick={() => (setPhotoFor(null), fileRef.current?.click())}>
                <Camera size={14} /> {t('Thêm ảnh')}
              </Button>
              <Button size="sm" data-tour="measure-add" onClick={() => setEdit({ qtyMilli: 1000, measuredAt: Date.now() })}>
                <Plus size={14} /> {t('Thêm số đo')}
              </Button>
            </>
          )
        }
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void upload(f);
          }}
        />
        <Table
          rows={list.data ?? []}
          rowKey={(r) => r.id}
          onRow={can('quotes.write') ? (r) => setEdit(r) : undefined}
          columns={[
            { key: 'a', header: t('Vị trí'), render: (r) => r.area },
            { key: 'i', header: t('Hạng mục'), primary: true, render: (r) => <span className="font-medium">{r.itemName}</span> },
            { key: 'd', header: t('Rộng x Cao x Sâu'), render: (r) => <span className="tabular">{dims(r.widthMm, r.heightMm, r.depthMm)}</span> },
            { key: 'q', header: t('Số lượng'), align: 'right', render: (r) => qty(r.qtyMilli) },
            { key: 'm', header: t('Mẫu / chất liệu / màu'), render: (r) => [r.model, r.material, r.color].filter(Boolean).join(' · ') },
            { key: 't', header: t('Ngày đo'), render: (r) => dtl(r.measuredAt) },
            {
              key: 'x',
              header: '',
              render: (r) =>
                can('quotes.write') && (
                  <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button size="sm" variant="ghost" title={t('Thêm ảnh')} onClick={() => (setPhotoFor(r.id), fileRef.current?.click())}>
                      <Camera size={14} /> {r.photoCount || ''}
                    </Button>
                    <Button size="sm" variant="ghost" title={t('Xóa')} onClick={() => void del(r)}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                ),
            },
          ]}
        />
      </Card>
      <Card title={t('Ảnh hiện trường, mẫu')}>
        {!photos.data?.length ? (
          <div className="text-sm text-slate-400">{t('Chưa có ảnh')}</div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {photos.data.map((ph) => (
              <button key={ph.id} type="button" className="overflow-hidden rounded border border-slate-200" onClick={() => setView(ph.id)} title={ph.caption ?? ''}>
                <img src={`/api/v1/fu/photos/${ph.id}`} alt={ph.caption ?? ''} className="h-24 w-32 object-cover" loading="lazy" />
              </button>
            ))}
          </div>
        )}
      </Card>
      {view && (
        <Modal
          open
          size="xl"
          onClose={() => setView(null)}
          title={t('Ảnh')}
          footer={
            can('quotes.write') && (
              <Button
                variant="danger"
                onClick={async () => {
                  try {
                    await api.del(`/fu/photos/${view}`);
                    setView(null);
                    void qc.invalidateQueries({ queryKey: ['fu-photos', projectId] });
                    void qc.invalidateQueries({ queryKey: ['fu-measure', projectId] });
                  } catch (e) {
                    toast(errMsg(e), 'error');
                  }
                }}
              >
                <Trash2 size={14} /> {t('Xóa ảnh')}
              </Button>
            )
          }
        >
          <img src={`/api/v1/fu/photos/${view}`} alt="" className="mx-auto max-h-[70vh]" />
        </Modal>
      )}
      {edit && <MeasureForm projectId={projectId} m={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** Thu nhỏ ảnh còn cạnh dài 1600 px, nén JPEG (ảnh điện thoại thường vài MB). */
async function shrinkImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error(t('Không đọc được ảnh')));
      i.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const mmVal = (v: string) => {
  const n = Number(v.replace(/[^\d]/g, ''));
  return Number.isFinite(n) ? Math.min(100_000, n) : 0;
};

function MeasureForm({ projectId, m, onClose }: { projectId: string; m: Partial<Measurement>; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Partial<Measurement>>(m);
  const [q, setQ] = useState(String((m.qtyMilli ?? 1000) / 1000).replace('.', ','));
  const [day, setDay] = useState(toLocalDate(m.measuredAt ?? Date.now()));
  const save = async () => {
    try {
      const body = {
        area: f.area ?? '',
        itemName: f.itemName ?? '',
        widthMm: f.widthMm ?? 0,
        heightMm: f.heightMm ?? 0,
        depthMm: f.depthMm ?? 0,
        qtyMilli: parseQty(q) ?? 1000,
        model: f.model || null,
        material: f.material || null,
        color: f.color || null,
        note: f.note || null,
        measuredAt: fromLocalDate(day) ?? Date.now(),
      };
      if (f.id) await api.put(`/fu/projects/${projectId}/measurements/${f.id}`, body);
      else await api.post(`/fu/projects/${projectId}/measurements`, body);
      toast(t('Đã lưu số đo'));
      void qc.invalidateQueries({ queryKey: ['fu-measure', projectId] });
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const num = (k: 'widthMm' | 'heightMm' | 'depthMm', label: string) => (
    <Field label={label}>
      <Input inputMode="numeric" value={f[k] ? String(f[k]) : ''} onChange={(e) => setF({ ...f, [k]: mmVal(e.target.value) })} />
    </Field>
  );
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={f.id ? t('Sửa số đo') : t('Thêm số đo')}
      footer={
        <Button onClick={() => void save()} disabled={!f.area?.trim() || !f.itemName?.trim()}>
          {t('Lưu')}
        </Button>
      }
    >
      <div className="grid gap-3 md:grid-cols-3">
        <Field label={t('Vị trí / phòng *')}>
          <Input autoFocus value={f.area ?? ''} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder={t('Phòng khách, bếp…')} />
        </Field>
        <Field label={t('Hạng mục *')} className="md:col-span-2">
          <Input value={f.itemName ?? ''} onChange={(e) => setF({ ...f, itemName: e.target.value })} placeholder={t('Tủ áo, kệ tivi, rèm…')} />
        </Field>
        {num('widthMm', t('Rộng (mm)'))}
        {num('heightMm', t('Cao (mm)'))}
        {num('depthMm', t('Sâu (mm)'))}
        <Field label={t('Số lượng')}>
          <Input inputMode="decimal" value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <Field label={t('Ngày đo')}>
          <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Field label={t('Mẫu')}>
          <Input value={f.model ?? ''} onChange={(e) => setF({ ...f, model: e.target.value })} />
        </Field>
        <Field label={t('Chất liệu')}>
          <Input value={f.material ?? ''} onChange={(e) => setF({ ...f, material: e.target.value })} />
        </Field>
        <Field label={t('Màu')}>
          <Input value={f.color ?? ''} onChange={(e) => setF({ ...f, color: e.target.value })} />
        </Field>
        <Field label={t('Ghi chú')} className="md:col-span-3">
          <Textarea rows={2} value={f.note ?? ''} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Báo giá
function QuotesTab({ projectId, closed }: { projectId: string; closed: boolean }) {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const nav = useNavigate();
  const list = useQuery({ queryKey: ['fu-quotes', projectId], queryFn: () => api.get<QuoteRow[]>(`/fu/quotes?projectId=${projectId}`) });
  const [sel, setSel] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ quote: QuoteRow | null; seed?: QuoteRow['items'] } | null>(null);
  const measures = useQuery({ queryKey: ['fu-measure', projectId], queryFn: () => api.get<Measurement[]>(`/fu/projects/${projectId}/measurements`) });
  const current = sel ?? list.data?.[0]?.id ?? null;
  const detail = useQuery({ queryKey: ['fu-quote', current], queryFn: () => api.get<QuoteRow>(`/fu/quotes/${current}`), enabled: !!current });
  const q = detail.data;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['fu-quotes', projectId] });
    void qc.invalidateQueries({ queryKey: ['fu-quote'] });
  };
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const ask = (title: string, required: boolean) => askText(title, t('Lý do'), required ? 3 : 0);
  const hasOrder = list.data?.some((x) => x.orderId);
  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <Card
        title={t('Phiên bản báo giá')}
        actions={
          can('quotes.write') &&
          !closed &&
          !hasOrder && (
            <Button size="sm" data-tour="quote-new" onClick={() => setEditor({ quote: null, seed: itemsFromMeasurements(measures.data ?? []) })}>
              <Plus size={14} /> {t('Báo giá mới')}
            </Button>
          )
        }
      >
        {!list.data?.length && <div className="text-sm text-slate-400">{t('Chưa có báo giá. Bấm Báo giá mới để lập từ số đo.')}</div>}
        <div className="space-y-1">
          {list.data?.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => setSel(x.id)}
              className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${x.id === current ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">
                  {t('Phiên bản {n}', { n: x.versionNo })} <span className="font-mono text-xs text-slate-500">{x.code}</span>
                </span>
                <span className="tabular">{money(x.totalMinor)}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                <Badge color={x.status === 'approved' ? 'green' : x.status === 'rejected' || x.status === 'superseded' ? 'slate' : 'amber'}>{lbl(QUOTE_STATUS_LABEL, x.status)}</Badge>
                {x.orderId && <Badge color="blue">{t('Đã lên đơn')}</Badge>}
              </div>
            </button>
          ))}
        </div>
      </Card>
      {q && (
        <Card
          title={
            <span>
              {q.code} · {t('Phiên bản {n}', { n: q.versionNo })}
            </span>
          }
          actions={
            <>
              <Button size="sm" variant="outline" onClick={() => void printUrl(`/print/fu-quote/${q.id}`)}>
                <Printer size={14} /> {t('In báo giá')}
              </Button>
              {can('quotes.write') && !closed && !hasOrder && (
                <Button size="sm" variant="outline" onClick={() => void act(() => api.post(`/fu/quotes/${q.id}/copy`), t('Đã tạo phiên bản mới'))}>
                  <Copy size={14} /> {t('Tạo phiên bản mới')}
                </Button>
              )}
            </>
          }
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <Badge color={q.status === 'approved' ? 'green' : 'amber'}>{lbl(QUOTE_STATUS_LABEL, q.status)}</Badge>
            <Badge color={q.designStatus === 'approved' ? 'green' : q.designStatus === 'rejected' ? 'red' : 'amber'}>{lbl(DESIGN_STATUS_LABEL, q.designStatus)}</Badge>
            {q.validUntil && <span className="text-xs text-slate-500">{t('Hiệu lực đến {d}', { d: dtl(q.validUntil) })}</span>}
          </div>
          {q.designNote && <Alert>{q.designNote}</Alert>}
          {q.decisionNote && (
            <div className="mt-2 text-sm text-slate-600">
              {t('Ghi chú quyết định')}: {q.decisionNote}
            </div>
          )}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <th className="py-1 pr-2">{t('Hạng mục')}</th>
                  <th className="py-1 pr-2">{t('Kích thước (mm)')}</th>
                  <th className="py-1 pr-2 text-right">{t('Khối lượng')}</th>
                  <th className="py-1 pr-2 text-right">{t('Đơn giá')}</th>
                  <th className="py-1 text-right">{t('Thành tiền')}</th>
                </tr>
              </thead>
              <tbody>
                {q.items?.map((it) => (
                  <tr key={it.id} className="border-b border-slate-100 align-top">
                    <td className="py-1 pr-2">
                      <div className="font-medium">{it.name}</div>
                      <div className="text-xs text-slate-500">{[it.area, it.material, it.color].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="tabular py-1 pr-2">{dims(it.widthMm, it.heightMm, it.depthMm)}</td>
                    <td className="tabular py-1 pr-2 text-right">
                      {qty(it.billableMilli ?? 0)} {it.unitName}
                    </td>
                    <td className="tabular py-1 pr-2 text-right">{money(it.unitPriceMinor)}</td>
                    <td className="tabular py-1 text-right">{money(it.lineTotalMinor ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 ml-auto max-w-xs space-y-1 text-sm">
            <Row l={t('Tạm tính')} r={money(q.subtotalMinor)} />
            <Row l={t('Chiết khấu')} r={money(q.discountMinor)} />
            <Row l={t('Tổng báo giá')} r={<b>{money(q.totalMinor)}</b>} />
            <Row l={t('Cọc tối thiểu')} r={money(q.depositRequiredMinor)} />
            {can('reports.view') && <Row l={t('Lãi dự kiến')} r={money(q.totalMinor - q.costMinor)} />}
          </div>
          {can('quotes.write') && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3" data-tour="quote-actions">
              {(q.status === 'draft' || q.status === 'sent') && (
                <Button size="sm" variant="outline" onClick={() => setEditor({ quote: q })}>
                  <Pencil size={14} /> {t('Sửa')}
                </Button>
              )}
              {q.status === 'draft' && (
                <Button size="sm" variant="outline" onClick={() => void act(() => api.post(`/fu/quotes/${q.id}/send`), t('Đã chuyển sang đã gửi khách'))}>
                  <Send size={14} /> {t('Đã gửi khách')}
                </Button>
              )}
              {q.designStatus !== 'approved' && q.status !== 'superseded' && q.status !== 'rejected' && (
                <Button size="sm" variant="outline" onClick={() => void act(() => api.post(`/fu/quotes/${q.id}/design-approve`, {}), t('Đã duyệt thiết kế'))}>
                  <Check size={14} /> {t('Duyệt thiết kế')}
                </Button>
              )}
              {q.designStatus === 'pending' && (q.status === 'draft' || q.status === 'sent') && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const note = await ask(t('Lý do không duyệt thiết kế'), true);
                    if (note) await act(() => api.post(`/fu/quotes/${q.id}/design-reject`, { note }), t('Đã ghi không duyệt thiết kế'));
                  }}
                >
                  <X size={14} /> {t('Không duyệt thiết kế')}
                </Button>
              )}
              {(q.status === 'draft' || q.status === 'sent') && (
                <>
                  <Button size="sm" onClick={() => void act(() => api.post(`/fu/quotes/${q.id}/approve`, {}), t('Khách đã chốt báo giá'))}>
                    <Check size={14} /> {t('Khách chốt báo giá')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      const note = await ask(t('Lý do khách từ chối'), true);
                      if (note) await act(() => api.post(`/fu/quotes/${q.id}/reject`, { note }), t('Đã ghi khách từ chối'));
                    }}
                  >
                    <X size={14} /> {t('Khách từ chối')}
                  </Button>
                </>
              )}
              {q.status === 'approved' && !q.orderId && can('orders.manage') && (
                <Button
                  size="sm"
                  data-tour="quote-to-order"
                  disabled={q.designStatus !== 'approved'}
                  title={q.designStatus !== 'approved' ? t('Thiết kế chưa được duyệt') : ''}
                  onClick={async () => {
                    try {
                      const r = await api.post<{ id: string }>('/fu/orders', { quoteId: q.id });
                      toast(t('Đã lên đơn'));
                      refresh();
                      nav(`/orders/${r.id}`);
                    } catch (e) {
                      toast(errMsg(e), 'error');
                    }
                  }}
                >
                  <FileText size={14} /> {t('Lên đơn đặt')}
                </Button>
              )}
              {q.orderId && (
                <Button size="sm" variant="outline" onClick={() => nav(`/orders/${q.orderId}`)}>
                  <FileText size={14} /> {t('Xem đơn')}
                </Button>
              )}
            </div>
          )}
        </Card>
      )}
      {editor && (
        <QuoteEditor
          projectId={projectId}
          quote={editor.quote}
          seed={editor.seed}
          onClose={() => setEditor(null)}
          onSaved={(id) => {
            setSel(id);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function OrdersOfProject({ projectId }: { projectId: string }) {
  const nav = useNavigate();
  const list = useQuery({ queryKey: ['fu-orders', 'project', projectId], queryFn: () => api.get<any[]>(`/fu/orders?projectId=${projectId}`) });
  return (
    <Table
      rows={list.data ?? []}
      rowKey={(r) => r.id}
      onRow={(r) => nav(`/orders/${r.id}`)}
      empty={t('Chưa có đơn. Lên đơn từ báo giá khách đã chốt.')}
      columns={[
        { key: 'c', header: t('Mã đơn'), primary: true, render: (r) => <span className="font-mono">{r.code}</span> },
        { key: 'p', header: t('Tiến độ'), render: (r) => `${r.progressPct}%` },
        { key: 't', header: t('Giá trị'), align: 'right', render: (r) => money(r.money.totalMinor) },
        { key: 'r', header: t('Còn phải thu'), align: 'right', render: (r) => money(r.money.remainingMinor) },
      ]}
    />
  );
}

const Row = ({ l, r }: { l: string; r: React.ReactNode }) => (
  <div className="flex justify-between gap-3">
    <span className="text-slate-500">{l}</span>
    <span className="tabular">{r}</span>
  </div>
);
