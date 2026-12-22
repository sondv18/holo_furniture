// SPDX-License-Identifier: GPL-3.0-or-later
// Hồ sơ công trình của khách (nhà, căn hộ, văn phòng): địa chỉ, doanh thu và công nợ theo công trình, in đối chiếu.
// Bấm một dòng để mở hồ sơ: đo đạc, ảnh, báo giá phiên bản, đơn nội thất.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { FileText, Pencil, Plus } from 'lucide-react';
import { parseQty } from '@furniture/shared';
import { api, errMsg } from '../lib/api.ts';
import { money, monthStartIso, qty, todayIso } from '../lib/format.ts';
import { printUrl } from '../lib/print.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Table, Textarea } from '../components/ui.tsx';

export interface ProjectRow {
  id: string;
  code: string;
  customerId: string;
  customerName: string;
  name: string;
  address: string | null;
  contactName: string | null;
  contactPhone: string | null;
  distanceKmMilli: number | null;
  status: 'active' | 'closed';
  note: string | null;
  debtMinor: number;
  revenueMinor: number;
}

export default function Projects() {
  const can = useApp((s) => s.can);
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active');
  const [edit, setEdit] = useState<Partial<ProjectRow> | null>(null);
  const [stmt, setStmt] = useState<ProjectRow | null>(null);
  const list = useQuery({
    queryKey: ['projects', 'list', q, status],
    queryFn: () => api.get<ProjectRow[]>(`/projects?q=${encodeURIComponent(q)}&status=${status}`),
  });
  return (
    <div>
      <PageHeader
        title={t('Công trình')}
        actions={
          can('projects.write') && (
            <Button data-tour="projects-add" onClick={() => setEdit({ status: 'active' })}>
              <Plus size={16} /> {t('Thêm công trình')}
            </Button>
          )
        }
      />
      <div data-tour="projects-filter" className="mb-3 flex flex-wrap gap-2">
        <Input className="w-72" placeholder={t('Tìm tên, mã, địa chỉ, khách…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">{t('Đang thực hiện')}</option>
          <option value="closed">{t('Đã đóng')}</option>
          <option value="">{t('Tất cả')}</option>
        </Select>
      </div>
      <div data-tour="projects-list">
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={(r) => nav(`/projects/${r.id}`)}
        columns={[
          { key: 'c', header: t('Mã'), render: (r) => <span className="font-mono text-xs">{r.code}</span> },
          {
            key: 'n',
            header: t('Công trình'),
            primary: true,
            render: (r) => (
              <div>
                <div className="font-medium">
                  {r.name} {r.status === 'closed' && <Badge>{t('Đã đóng')}</Badge>}
                </div>
                <div className="text-xs text-slate-500">{r.address ?? ''}</div>
              </div>
            ),
          },
          { key: 'k', header: t('Khách hàng'), render: (r) => r.customerName },
          { key: 'km', header: t('Khoảng cách'), align: 'right', render: (r) => (r.distanceKmMilli !== null ? `${qty(r.distanceKmMilli)} km` : '') },
          { key: 'rv', header: t('Doanh thu'), align: 'right', render: (r) => money(r.revenueMinor) },
          { key: 'd', header: t('Còn nợ'), align: 'right', render: (r) => <span className={r.debtMinor > 0 ? 'font-semibold text-red-600' : ''}>{money(r.debtMinor)}</span> },
          {
            key: 'a',
            header: '',
            render: (r) => (
              <div className="flex gap-1">
                {can('projects.write') && (
                  <Button
                    size="sm"
                    variant="ghost"
                    title={t('Sửa')}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEdit(r);
                    }}
                  >
                    <Pencil size={14} />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={(e) => {
                    e.stopPropagation();
                    setStmt(r);
                  }}
                >
                  <FileText size={14} /> {t('Đối chiếu')}
                </Button>
              </div>
            ),
          },
        ]}
      />
      </div>
      {edit && <ProjectForm project={edit} onClose={() => setEdit(null)} />}
      {stmt && <StatementDialog customerId={stmt.customerId} projectId={stmt.id} title={stmt.name} onClose={() => setStmt(null)} />}
    </div>
  );
}

export function ProjectForm({ project, onClose, fixedCustomer }: { project: Partial<ProjectRow>; onClose: () => void; fixedCustomer?: { id: string; name: string } }) {
  const qc = useQueryClient();
  const [p, setP] = useState<Partial<ProjectRow>>({ ...project, customerId: project.customerId ?? fixedCustomer?.id });
  const [km, setKm] = useState(project.distanceKmMilli !== null && project.distanceKmMilli !== undefined ? String(project.distanceKmMilli / 1000).replace('.', ',') : '');
  const [cq, setCq] = useState('');
  const customers = useQuery({
    queryKey: ['customers-pick', 'project', cq],
    queryFn: () => api.get<{ items: { id: string; name: string; phone: string | null }[] }>(`/customers?limit=30&q=${encodeURIComponent(cq)}`),
    enabled: !fixedCustomer,
  });
  const save = async () => {
    try {
      const body = {
        customerId: p.customerId,
        name: p.name,
        address: p.address || null,
        contactName: p.contactName || null,
        contactPhone: p.contactPhone || null,
        distanceKmMilli: km.trim() ? parseQty(km) : null,
        status: p.status ?? 'active',
        note: p.note || null,
      };
      if (p.id) await api.put(`/projects/${p.id}`, body);
      else await api.post('/projects', body);
      toast(t('Đã lưu công trình'));
      void qc.invalidateQueries({ queryKey: ['projects'] });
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
      title={p.id ? t('Sửa công trình') : t('Thêm công trình')}
      footer={
        <Button onClick={() => void save()} disabled={!p.name?.trim() || !p.customerId}>
          {t('Lưu')}
        </Button>
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={t('Khách hàng / chủ đầu tư *')} className="md:col-span-2">
          {fixedCustomer ? (
            <Input value={fixedCustomer.name} disabled />
          ) : (
            <div className="flex gap-2">
              <Input className="w-48" placeholder={t('Tìm khách…')} value={cq} onChange={(e) => setCq(e.target.value)} />
              <Select value={p.customerId ?? ''} onChange={(e) => setP({ ...p, customerId: e.target.value })}>
                <option value="">{t('Chọn…')}</option>
                {p.customerId && !customers.data?.items.some((c) => c.id === p.customerId) && <option value={p.customerId}>{p.customerName ?? p.customerId}</option>}
                {customers.data?.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `· ${c.phone}` : ''}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </Field>
        <Field label={t('Tên công trình *')} className="md:col-span-2">
          <Input autoFocus value={p.name ?? ''} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </Field>
        <Field label={t('Địa chỉ giao hàng')} className="md:col-span-2">
          <Input value={p.address ?? ''} onChange={(e) => setP({ ...p, address: e.target.value })} />
        </Field>
        <Field label={t('Người nhận tại công trình')}>
          <Input value={p.contactName ?? ''} onChange={(e) => setP({ ...p, contactName: e.target.value })} />
        </Field>
        <Field label={t('SĐT người nhận')}>
          <Input value={p.contactPhone ?? ''} onChange={(e) => setP({ ...p, contactPhone: e.target.value })} />
        </Field>
        <Field label={t('Khoảng cách từ cửa hàng (km)')} hint={t('Dùng để tính phí vận chuyển theo km')}>
          <Input inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} />
        </Field>
        <Field label={t('Trạng thái')}>
          <Select value={p.status ?? 'active'} onChange={(e) => setP({ ...p, status: e.target.value as any })}>
            <option value="active">{t('Đang thực hiện')}</option>
            <option value="closed">{t('Đã đóng')}</option>
          </Select>
        </Field>
        <Field label={t('Ghi chú')} className="md:col-span-2">
          <Textarea rows={2} value={p.note ?? ''} onChange={(e) => setP({ ...p, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/** Chọn kỳ rồi in biên bản đối chiếu công nợ (của khách hoặc một công trình). */
export function StatementDialog({ customerId, projectId, title, onClose }: { customerId: string; projectId?: string | null; title: string; onClose: () => void }) {
  const [from, setFrom] = useState(monthStartIso());
  const [to, setTo] = useState(todayIso());
  const qs = new URLSearchParams({ from, to });
  if (projectId) qs.set('projectId', projectId);
  const st = useQuery({ queryKey: ['statement', customerId, qs.toString()], queryFn: () => api.get<any>(`/customers/${customerId}/statement?${qs}`) });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Đối chiếu công nợ: {name}', { name: title })}
      footer={
        <Button onClick={() => void printUrl(`/print/statement/${customerId}?${qs}`)}>
          <FileText size={16} /> {t('In biên bản')}
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Từ ngày')}>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={t('Đến ngày')}>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      {st.data && (
        <div className="mt-4 space-y-1 text-sm">
          <Row l={t('Nợ đầu kỳ')} r={money(st.data.openingMinor)} />
          <Row l={t('Phát sinh tăng')} r={money(st.data.increaseMinor)} />
          <Row l={t('Phát sinh giảm')} r={money(st.data.decreaseMinor)} />
          <Row l={t('Nợ cuối kỳ')} r={<b>{money(st.data.closingMinor)}</b>} />
          <div className="text-xs text-slate-500">{t('{n} chứng từ trong kỳ', { n: st.data.entries.length })}</div>
        </div>
      )}
    </Modal>
  );
}

const Row = ({ l, r }: { l: string; r: React.ReactNode }) => (
  <div className="flex justify-between">
    <span className="text-slate-500">{l}</span>
    <span className="tabular">{r}</span>
  </div>
);
