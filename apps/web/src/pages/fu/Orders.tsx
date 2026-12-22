// SPDX-License-Identifier: GPL-3.0-or-later
// Danh sách đơn nội thất: tiến độ, còn phải thu, trễ hẹn.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { api } from '../../lib/api.ts';
import { money } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { Badge, Input, PageHeader, Select, Table } from '../../components/ui.tsx';
import { ORDER_STATUS_LABEL, Progress, dtl, lbl, type OrderHead } from './common.tsx';

export default function Orders() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('open');
  const list = useQuery({ queryKey: ['fu-orders', q, status], queryFn: () => api.get<OrderHead[]>(`/fu/orders?status=${status}&q=${encodeURIComponent(q)}`) });
  return (
    <div>
      <PageHeader title={t('Đơn nội thất')}>{t('Lên đơn từ báo giá khách đã chốt trong màn Công trình.')}</PageHeader>
      <div className="mb-3 flex flex-wrap gap-2" data-tour="orders-filter">
        <Input className="w-72" placeholder={t('Tìm mã đơn, công trình, khách…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">{t('Đang thực hiện')}</option>
          <option value="settled">{t('Đã quyết toán')}</option>
          <option value="cancelled">{t('Đã hủy')}</option>
          <option value="">{t('Tất cả')}</option>
        </Select>
      </div>
      <div data-tour="orders-list">
        <Table
          rows={list.data ?? []}
          rowKey={(r) => r.id}
          onRow={(r) => nav(`/orders/${r.id}`)}
          columns={[
            { key: 'c', header: t('Mã đơn'), render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            {
              key: 'p',
              header: t('Công trình'),
              primary: true,
              render: (r) => (
                <div>
                  <div className="font-medium">
                    {r.projectName} {r.late && <Badge color="red">{t('Trễ hẹn')}</Badge>}
                  </div>
                  <div className="text-xs text-slate-500">{r.customerName}</div>
                </div>
              ),
            },
            { key: 's', header: t('Trạng thái'), render: (r) => <Badge color={r.status === 'open' ? 'amber' : r.status === 'settled' ? 'green' : 'slate'}>{lbl(ORDER_STATUS_LABEL, r.status)}</Badge> },
            { key: 'g', header: t('Tiến độ'), render: (r) => <Progress pct={r.progressPct} /> },
            { key: 'h', header: t('Hẹn hoàn thành'), render: (r) => dtl(r.expectedDoneAt) },
            { key: 't', header: t('Giá trị'), align: 'right', render: (r) => money(r.money.totalMinor) },
            { key: 'r', header: t('Còn phải thu'), align: 'right', render: (r) => <span className={r.money.remainingMinor > 0 ? 'font-semibold text-red-600' : ''}>{money(r.money.remainingMinor)}</span> },
          ]}
        />
      </div>
    </div>
  );
}
