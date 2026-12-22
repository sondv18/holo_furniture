// SPDX-License-Identifier: GPL-3.0-or-later
// Xếp lịch giao / lắp cho một đơn: chọn đội, giờ bắt đầu - kết thúc (giờ máy), các hạng mục, chi phí dự kiến.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { itemSchedulable } from '@furniture/shared';
import { api, errMsg } from '../../lib/api.ts';
import { toast } from '../../lib/store.ts';
import { t } from '../../lib/i18n.ts';
import { Alert, Button, Checkbox, Field, Input, Modal, MoneyInput, Select, Textarea } from '../../components/ui.tsx';
import { ItemStatusBadge, dtl, fromLocalInput, toLocalInput, type JobRow, type OrderItem, type TeamRow } from './common.tsx';

function nextSlot(): number {
  const x = new Date(Date.now() + 86_400_000);
  x.setHours(8, 0, 0, 0);
  return x.getTime();
}

export function JobDialog({ orderId, items, onClose }: { orderId: string; items: OrderItem[]; onClose: () => void }) {
  const qc = useQueryClient();
  const teams = useQuery({ queryKey: ['fu-teams'], queryFn: () => api.get<TeamRow[]>('/fu/teams') });
  const [kind, setKind] = useState<'delivery' | 'install'>('install');
  const [teamId, setTeamId] = useState('');
  const s0 = nextSlot();
  const [start, setStart] = useState(toLocalInput(s0));
  const [end, setEnd] = useState(toLocalInput(s0 + 4 * 3_600_000));
  const [cost, setCost] = useState<number | null>(0);
  const [note, setNote] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [err, setErr] = useState<string | null>(null);
  const eligible = items.filter((i) => itemSchedulable(kind, i.status));
  const team = teamId || teams.data?.find((x) => x.active)?.id || '';
  const save = async () => {
    setErr(null);
    const startAt = fromLocalInput(start);
    const endAt = fromLocalInput(end);
    if (!startAt || !endAt) return setErr(t('Nhập giờ bắt đầu và kết thúc'));
    try {
      await api.post('/fu/jobs', { orderId, kind, teamId: team, startAt, endAt, itemIds: [...sel], costMinor: cost ?? 0, note: note || null });
      toast(t('Đã xếp lịch'));
      void qc.invalidateQueries({ queryKey: ['fu-order', orderId] });
      void qc.invalidateQueries({ queryKey: ['fu-jobs'] });
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={t('Xếp lịch giao / lắp')}
      footer={
        <Button onClick={() => void save()} disabled={!sel.size || !team}>
          {t('Lưu lịch')}
        </Button>
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={t('Loại lịch')}>
          <Select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as 'delivery' | 'install');
              setSel(new Set());
            }}
          >
            <option value="install">{t('Lắp đặt')}</option>
            <option value="delivery">{t('Giao hàng')}</option>
          </Select>
        </Field>
        <Field label={t('Đội')}>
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
        <Field label={t('Chi phí dự kiến (công, xe)')}>
          <MoneyInput value={cost} onChange={setCost} />
        </Field>
        <Field label={t('Ghi chú')}>
          <Textarea rows={1} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <div className="mt-3">
        <div className="mb-1 text-sm font-medium">{t('Hạng mục')}</div>
        {!eligible.length && <div className="text-sm text-slate-400">{kind === 'delivery' ? t('Chưa có hạng mục sẵn sàng giao') : t('Chưa có hạng mục sẵn sàng lắp')}</div>}
        <div className="space-y-1">
          {eligible.map((i) => (
            <div key={i.id} className="flex items-center justify-between gap-2 rounded border border-slate-100 px-2 py-1">
              <Checkbox
                checked={sel.has(i.id)}
                onChange={(v) => {
                  const n = new Set(sel);
                  if (v) n.add(i.id);
                  else n.delete(i.id);
                  setSel(n);
                }}
                label={i.name}
              />
              <ItemStatusBadge s={i.status} />
            </div>
          ))}
        </div>
      </div>
      {err && (
        <div className="mt-3">
          <Alert kind="error">{err}</Alert>
        </div>
      )}
    </Modal>
  );
}

/** Đổi giờ / đổi đội của một lịch chờ thực hiện (kiểm tra trùng lại). */
export function RescheduleDialog({ job, onClose }: { job: JobRow; onClose: () => void }) {
  const qc = useQueryClient();
  const teams = useQuery({ queryKey: ['fu-teams'], queryFn: () => api.get<TeamRow[]>('/fu/teams') });
  const [teamId, setTeamId] = useState(job.teamId);
  const [start, setStart] = useState(toLocalInput(job.startAt));
  const [end, setEnd] = useState(toLocalInput(job.endAt));
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setErr(null);
    try {
      await api.post(`/fu/jobs/${job.id}/reschedule`, { teamId, startAt: fromLocalInput(start), endAt: fromLocalInput(end), reason });
      toast(t('Đã đổi lịch'));
      void qc.invalidateQueries({ queryKey: ['fu-jobs'] });
      void qc.invalidateQueries({ queryKey: ['fu-order'] });
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Đổi lịch {code}', { code: job.code })}
      footer={
        <Button onClick={() => void save()} disabled={reason.trim().length < 3}>
          {t('Lưu')}
        </Button>
      }
    >
      <div className="mb-2 text-sm text-slate-500">
        {t('Lịch hiện tại')}: {dtl(job.startAt)} → {dtl(job.endAt)} · {job.teamName}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={t('Đội')} className="md:col-span-2">
          <Select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            {teams.data
              ?.filter((x) => x.active || x.id === job.teamId)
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
        <Field label={t('Lý do đổi lịch *')} className="md:col-span-2">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
      {err && (
        <div className="mt-3">
          <Alert kind="error">{err}</Alert>
        </div>
      )}
    </Modal>
  );
}
