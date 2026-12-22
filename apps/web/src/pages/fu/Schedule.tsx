// SPDX-License-Identifier: GPL-3.0-or-later
// Lịch giao / lắp / bảo hành theo ngày, lọc theo đội; quản lý đội lắp đặt.
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { api, errMsg } from '../../lib/api.ts';
import { toast, useApp } from '../../lib/store.ts';
import { getLang, t } from '../../lib/i18n.ts';
import { Badge, Button, Card, Checkbox, Field, Input, Modal, PageHeader, Select, Table, Tabs } from '../../components/ui.tsx';
import { JobActions } from './OrderDetail.tsx';
import { RescheduleDialog } from './JobDialog.tsx';
import { JOB_KIND_LABEL, JOB_STATUS_LABEL, lbl, type JobRow, type TeamRow } from './common.tsx';

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const loc = () => (getLang() === 'en' ? 'en-GB' : 'vi-VN');
const hm = (ms: number) => new Date(ms).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit', hour12: false });
const dayLabel = (ms: number) => new Date(ms).toLocaleDateString(loc(), { weekday: 'long', day: '2-digit', month: '2-digit' });

function monday(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export default function Schedule() {
  const [tab, setTab] = useState<'jobs' | 'teams'>('jobs');
  return (
    <div>
      <PageHeader title={t('Lịch giao lắp')}>{t('Giờ hiển thị theo giờ của máy này. Một đội không nhận hai lịch trùng giờ.')}</PageHeader>
      <div className="mb-3">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'jobs', label: t('Lịch theo tuần') },
            { value: 'teams', label: t('Đội lắp đặt') },
          ]}
        />
      </div>
      {tab === 'jobs' ? <Week /> : <Teams />}
    </div>
  );
}

function Week() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const [start, setStart] = useState(() => monday(new Date()));
  const [teamId, setTeamId] = useState('');
  const [status, setStatus] = useState('');
  const [resched, setResched] = useState<JobRow | null>(null);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const teams = useQuery({ queryKey: ['fu-teams'], queryFn: () => api.get<TeamRow[]>('/fu/teams') });
  const jobs = useQuery({
    queryKey: ['fu-jobs', ymd(start), teamId, status],
    queryFn: () => api.get<JobRow[]>(`/fu/jobs?from=${ymd(start)}&to=${ymd(end)}&teamId=${teamId}&status=${status}`),
  });
  const days = useMemo(() => {
    const m = new Map<string, JobRow[]>();
    for (const j of jobs.data ?? []) {
      const k = ymd(new Date(j.startAt));
      m.set(k, [...(m.get(k) ?? []), j]);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [jobs.data]);
  const shift = (n: number) => {
    const x = new Date(start);
    x.setDate(x.getDate() + n);
    setStart(x);
  };
  const refresh = () => void qc.invalidateQueries({ queryKey: ['fu-jobs'] });
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2" data-tour="schedule-filter">
        <Button size="sm" variant="outline" onClick={() => shift(-7)} aria-label={t('Tuần trước')}>
          <ChevronLeft size={16} />
        </Button>
        <span className="text-sm font-medium">
          {start.toLocaleDateString(loc())} – {end.toLocaleDateString(loc())}
        </span>
        <Button size="sm" variant="outline" onClick={() => shift(7)} aria-label={t('Tuần sau')}>
          <ChevronRight size={16} />
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setStart(monday(new Date()))}>
          {t('Tuần này')}
        </Button>
        <Select className="w-48" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">{t('Tất cả đội')}</option>
          {teams.data?.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </Select>
        <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('Mọi trạng thái')}</option>
          <option value="planned">{t('Chờ thực hiện')}</option>
          <option value="done">{t('Đã xong')}</option>
          <option value="cancelled">{t('Đã hủy')}</option>
        </Select>
      </div>
      {!days.length && <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-sm text-slate-400">{t('Tuần này chưa có lịch. Xếp lịch trong màn chi tiết đơn nội thất.')}</div>}
      <div className="space-y-4" data-tour="schedule-list">
        {days.map(([k, rows]) => (
          <Card key={k} title={dayLabel(rows[0]!.startAt)}>
            <Table
              rows={rows}
              rowKey={(r) => r.id}
              columns={[
                { key: 't', header: t('Giờ'), render: (r) => <span className="tabular">{`${hm(r.startAt)} – ${hm(r.endAt)}`}</span> },
                {
                  key: 'w',
                  header: t('Việc'),
                  primary: true,
                  render: (r) => (
                    <div>
                      <div className="font-medium">
                        {lbl(JOB_KIND_LABEL, r.kind)} · {r.projectName}
                      </div>
                      <div className="text-xs text-slate-500">
                        <Link className="text-brand-700 hover:underline" to={`/orders/${r.orderId}`}>
                          {r.orderCode}
                        </Link>{' '}
                        · {r.customerName}
                        {r.address ? ` · ${r.address}` : ''}
                      </div>
                      <div className="text-xs text-slate-500">{r.items.map((i) => i.name).join(', ')}</div>
                    </div>
                  ),
                },
                { key: 'd', header: t('Đội'), render: (r) => r.teamName },
                { key: 's', header: t('Trạng thái'), render: (r) => <Badge color={r.status === 'done' ? 'green' : r.status === 'cancelled' ? 'slate' : 'amber'}>{lbl(JOB_STATUS_LABEL, r.status)}</Badge> },
                {
                  key: 'a',
                  header: '',
                  render: (r) => r.status === 'planned' && can(r.kind === 'warranty' ? 'warranty.manage' : 'install.manage') && <JobActions job={r} onDone={refresh} onReschedule={() => setResched(r)} />,
                },
              ]}
            />
          </Card>
        ))}
      </div>
      {resched && <RescheduleDialog job={resched} onClose={() => setResched(null)} />}
    </div>
  );
}

function Teams() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const teams = useQuery({ queryKey: ['fu-teams'], queryFn: () => api.get<TeamRow[]>('/fu/teams') });
  const [edit, setEdit] = useState<TeamRow | 'new' | null>(null);
  return (
    <div>
      {can('install.manage') && (
        <div className="mb-3">
          <Button onClick={() => setEdit('new')}>
            <Plus size={16} /> {t('Thêm đội')}
          </Button>
        </div>
      )}
      <Table
        rows={teams.data ?? []}
        rowKey={(r) => r.id}
        onRow={can('install.manage') ? (r) => setEdit(r) : undefined}
        empty={t('Chưa có đội lắp đặt')}
        columns={[
          { key: 'n', header: t('Tên đội'), primary: true, render: (r) => <span className="font-medium">{r.name}</span> },
          { key: 'l', header: t('Đội trưởng'), render: (r) => [r.leader, r.phone].filter(Boolean).join(' · ') },
          { key: 'm', header: t('Thành viên'), render: (r) => r.members },
          { key: 'a', header: t('Trạng thái'), render: (r) => (r.active ? <Badge color="green">{t('Đang làm')}</Badge> : <Badge>{t('Tạm nghỉ')}</Badge>) },
        ]}
      />
      {edit && (
        <TeamDialog
          team={edit === 'new' ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            void qc.invalidateQueries({ queryKey: ['fu-teams'] });
            setEdit(null);
          }}
        />
      )}
    </div>
  );
}

function TeamDialog({ team, onClose, onSaved }: { team: TeamRow | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: team?.name ?? '', leader: team?.leader ?? '', phone: team?.phone ?? '', members: team?.members ?? '', active: team?.active ?? true });
  const save = async () => {
    try {
      const body = { name: f.name, leader: f.leader || null, phone: f.phone || null, members: f.members || null, active: f.active };
      if (team) await api.put(`/fu/teams/${team.id}`, body);
      else await api.post('/fu/teams', body);
      toast(t('Đã lưu đội'));
      onSaved();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={team ? t('Sửa đội') : t('Thêm đội')}
      footer={
        <Button onClick={() => void save()} disabled={!f.name.trim()}>
          {t('Lưu')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <Field label={t('Tên đội *')}>
          <Input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t('Đội trưởng')}>
          <Input value={f.leader} onChange={(e) => setF({ ...f, leader: e.target.value })} />
        </Field>
        <Field label={t('Số điện thoại')}>
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label={t('Thành viên')}>
          <Input value={f.members} onChange={(e) => setF({ ...f, members: e.target.value })} />
        </Field>
        <Checkbox checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={t('Đang làm (nhận lịch mới)')} />
      </div>
    </Modal>
  );
}
