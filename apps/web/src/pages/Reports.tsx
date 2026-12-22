// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { api, download, errMsg } from '../lib/api.ts';
import { d as dateOnly, dt, money, qty, METHOD_LABEL } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { DateRange, rangeQs, todayRange, type Range } from '../components/DateRange.tsx';
import { Badge, Button, PageHeader, Select, Stat, Table, Tabs } from '../components/ui.tsx';

type Kind = 'revenue' | 'debts' | 'debt-due' | 'projects' | 'trips' | 'voids' | 'fu-progress' | 'fu-profit' | 'fu-samples' | 'fu-teams';
type FuCol = { key: string; header: string; type?: 'money' | 'date' | 'datetime' | 'qty' | 'number' | 'pct' | 'bool' };
// Báo cáo nội thất (BR-48): tiến độ, lãi công trình, tồn mẫu, hiệu suất đội lắp. Cột giống bản xuất Excel.
const FU_COLS: Record<string, FuCol[]> = {
  'fu-progress': [
    { key: 'code', header: 'Mã đơn' },
    { key: 'projectName', header: 'Công trình' },
    { key: 'customerName', header: 'Khách hàng' },
    { key: 'expectedDoneAt', header: 'Hẹn hoàn thành', type: 'date' },
    { key: 'progressPct', header: 'Tiến độ (%)', type: 'pct' },
    { key: 'accepted', header: 'Đã nghiệm thu', type: 'number' },
    { key: 'items', header: 'Số hạng mục', type: 'number' },
    { key: 'late', header: 'Trễ hẹn', type: 'bool' },
    { key: 'nextJobAt', header: 'Lịch kế tiếp', type: 'datetime' },
    { key: 'remainingMinor', header: 'Còn phải thu', type: 'money' },
  ],
  'fu-profit': [
    { key: 'code', header: 'Mã đơn' },
    { key: 'projectName', header: 'Công trình' },
    { key: 'revenueMinor', header: 'Doanh thu', type: 'money' },
    { key: 'itemCostMinor', header: 'Giá vốn hạng mục', type: 'money' },
    { key: 'jobCostMinor', header: 'Chi phí giao lắp', type: 'money' },
    { key: 'changeCostMinor', header: 'Chi phí phát sinh', type: 'money' },
    { key: 'warrantyNetMinor', header: 'Bảo hành (thu - chi)', type: 'money' },
    { key: 'profitMinor', header: 'Lãi', type: 'money' },
  ],
  'fu-samples': [
    { key: 'sku', header: 'Mã hàng' },
    { key: 'name', header: 'Tên hàng' },
    { key: 'categoryName', header: 'Nhóm hàng' },
    { key: 'qtyMilli', header: 'Tồn', type: 'qty' },
    { key: 'valueMinor', header: 'Giá trị tồn', type: 'money' },
    { key: 'lastMoveAt', header: 'Biến động gần nhất', type: 'date' },
  ],
  'fu-teams': [
    { key: 'teamName', header: 'Đội' },
    { key: 'jobs', header: 'Số lịch', type: 'number' },
    { key: 'done', header: 'Đã xong', type: 'number' },
    { key: 'onTimePct', header: 'Đúng hẹn (%)', type: 'pct' },
    { key: 'itemsInstalled', header: 'Hạng mục đã lắp', type: 'number' },
    { key: 'firstPassPct', header: 'Nghiệm thu đạt lần đầu (%)', type: 'pct' },
    { key: 'warrantyClaims', header: 'Phiếu bảo hành', type: 'number' },
  ],
};
function fuCell(c: FuCol, v: any) {
  if (v === null || v === undefined) return '';
  switch (c.type) {
    case 'money':
      return money(v);
    case 'date':
      return dateOnly(v);
    case 'datetime':
      return dt(v);
    case 'qty':
      return qty(v);
    case 'pct':
      return `${v}%`;
    case 'bool':
      return v ? <Badge color="red">{t('Trễ hẹn')}</Badge> : '';
    default:
      return String(v);
  }
}
const BUILDING_KINDS: Kind[] = ['debt-due', 'projects', 'trips'];
const GROUPS: [string, string][] = [
  ['day', 'Theo ngày'],
  ['product', 'Theo sản phẩm'],
  ['category', 'Theo danh mục'],
  ['cashier', 'Theo thu ngân'],
  ['customer', 'Theo khách hàng'],
  ['payment', 'Theo hình thức thanh toán'],
];
// Tiêu đề cột nhóm theo groupBy (dịch lúc render).
const GROUP_COL: Record<string, string> = {
  day: 'Ngày',
  product: 'Sản phẩm',
  category: 'Danh mục',
  cashier: 'Thu ngân',
  customer: 'Khách hàng',
  payment: 'Hình thức thanh toán',
};

export default function Reports() {
  const [kind, setKind] = useState<Kind>('revenue');
  const [range, setRange] = useState<Range>(todayRange());
  const [groupBy, setGroupBy] = useState('day');
  const [days, setDays] = useState('7');
  const isBu = BUILDING_KINDS.includes(kind);
  const isFu = kind.startsWith('fu-');
  const qs = isBu ? `${rangeQs(range)}&days=${days}` : isFu ? rangeQs(range) : `${rangeQs(range)}&groupBy=${groupBy}`;
  const path = isBu ? `/building/reports/${kind}` : isFu ? `/fu/reports/${kind.slice(3)}` : `/reports/${kind}`;
  const summary = useQuery({ queryKey: ['report-summary', range], queryFn: () => api.get<any>(`/reports/summary?${rangeQs(range)}`), enabled: kind === 'revenue' });
  const data = useQuery({ queryKey: ['report', kind, qs], queryFn: () => api.get<any[]>(`${path}?${qs}`) });
  const exp = (format: 'xlsx' | 'csv') => download(`${path}?${qs}&format=${format}`, `bao-cao.${format}`).catch((e) => toast(errMsg(e), 'error'));
  const s = summary.data;

  return (
    <div>
      <PageHeader
        title={t('Báo cáo')}
        actions={
          <div data-tour="reports-export" className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void exp('xlsx')}>
              <FileSpreadsheet size={16} /> Excel
            </Button>
            <Button variant="outline" onClick={() => void exp('csv')}>
              <FileText size={16} /> CSV
            </Button>
          </div>
        }
      />
      <div data-tour="reports-tabs">
      <Tabs
        value={kind}
        onChange={setKind}
        items={[
          { value: 'revenue', label: t('Doanh thu & lãi gộp') },
          { value: 'debts', label: t('Công nợ khách hàng') },
          { value: 'debt-due', label: t('Nợ đến hạn') },
          { value: 'fu-progress', label: t('Tiến độ đơn nội thất') },
          { value: 'fu-profit', label: t('Lãi công trình') },
          { value: 'fu-samples', label: t('Tồn hàng mẫu') },
          { value: 'fu-teams', label: t('Hiệu suất đội lắp') },
          { value: 'projects', label: t('Doanh thu công trình') },
          { value: 'trips', label: t('Lãi từng chuyến') },
          { value: 'voids', label: t('Đơn hủy') },
        ]}
      />
      </div>
      {kind === 'debt-due' && (
        <div className="mb-4 flex items-center gap-3">
          <Select className="w-64" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="0">{t('Chỉ khoản đã quá hạn')}</option>
            <option value="7">{t('Quá hạn và đến hạn trong 7 ngày')}</option>
            <option value="30">{t('Quá hạn và đến hạn trong 30 ngày')}</option>
          </Select>
        </div>
      )}
      {kind !== 'debts' && kind !== 'debt-due' && (
        <div data-tour="reports-filter" className="mb-4 flex flex-wrap items-center gap-3">
          <DateRange value={range} onChange={setRange} />
          {kind === 'revenue' && (
            <Select className="w-56" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
              {GROUPS.map(([v, l]) => (
                <option key={v} value={v}>
                  {t(l)}
                </option>
              ))}
            </Select>
          )}
        </div>
      )}
      {kind === 'revenue' && s && (
        <div data-tour="reports-stats" className="mb-4 grid grid-cols-2 gap-2 lg:gap-4 lg:grid-cols-4">
          <Stat label={t('Doanh thu thuần')} value={money(s.netMinor)} sub={t('{orders} đơn · gộp {gross} · giảm {discount}', { orders: s.orders, gross: money(s.grossMinor), discount: money(s.discountMinor) })} />
          <Stat label={t('Lãi gộp')} value={money(s.grossProfitMinor)} sub={t('Giá vốn {amount}', { amount: money(s.cogsMinor) })} tone="green" />
          <Stat label={t('Bán ghi nợ')} value={money(s.debtSoldMinor)} sub={Object.entries(s.byPayment as Record<string, number>).map(([k, v]) => `${t(METHOD_LABEL[k] ?? k)} ${money(v)}`).join(' · ')} />
          <Stat label={t('Đơn hủy')} value={s.voidedCount} sub={money(s.voidedTotalMinor)} tone={s.voidedCount ? 'red' : undefined} />
        </div>
      )}
      {kind === 'revenue' && (
        <Table
          rows={data.data ?? []}
          rowKey={(r) => r.key}
          columns={[
            { key: 'l', header: t(GROUP_COL[groupBy] ?? 'Nhóm'), render: (r) => r.label },
            { key: 'o', header: t('Số đơn'), align: 'right', render: (r) => r.orders },
            ...(groupBy === 'product' || groupBy === 'category' ? [{ key: 'q', header: t('Số lượng'), align: 'right' as const, render: (r: any) => (r.unitName ? `${qty(r.qtyMilli)} ${r.unitName}` : qty(r.qtyMilli)) }] : []),
            { key: 'g', header: t('Doanh thu gộp'), align: 'right', render: (r) => money(r.grossMinor) },
            { key: 'd', header: t('Giảm giá'), align: 'right', render: (r) => money(r.discountMinor) },
            { key: 'n', header: t('Doanh thu thuần'), align: 'right', render: (r) => <b>{money(r.netMinor)}</b> },
            ...(groupBy !== 'payment'
              ? [
                  { key: 'c', header: t('Giá vốn'), align: 'right' as const, render: (r: any) => money(r.cogsMinor) },
                  { key: 'p', header: t('Lãi gộp'), align: 'right' as const, render: (r: any) => <span className="text-emerald-700">{money(r.profitMinor)}</span> },
                ]
              : []),
          ]}
        />
      )}
      {kind === 'debts' && (
        <Table
          rows={data.data ?? []}
          rowKey={(r) => r.id}
          columns={[
            { key: 'c', header: t('Mã'), render: (r) => r.code },
            { key: 'n', header: t('Khách hàng'), render: (r) => r.name },
            { key: 'p', header: t('SĐT'), render: (r) => r.phone ?? '' },
            { key: 'b', header: t('Dư nợ'), align: 'right', render: (r) => <b className="text-red-600">{money(r.balanceMinor)}</b> },
            { key: 'l', header: t('Hạn mức'), align: 'right', render: (r) => (r.creditLimitMinor === null ? '—' : money(r.creditLimitMinor)) },
            { key: 'a0', header: t('< 30 ngày'), align: 'right', render: (r) => money(r.aging.d0_30) },
            { key: 'a1', header: t('30–60 ngày'), align: 'right', render: (r) => money(r.aging.d30_60) },
            { key: 'a2', header: t('> 60 ngày'), align: 'right', render: (r) => <span className={r.aging.d60 ? 'font-semibold text-red-600' : ''}>{money(r.aging.d60)}</span> },
          ]}
        />
      )}
      {kind === 'debt-due' && (
        <Table
          rows={data.data ?? []}
          rowKey={(r) => `${r.customerId}-${r.docNo}-${r.createdAt}`}
          columns={[
            { key: 'c', header: t('Khách hàng'), render: (r) => r.customerName },
            { key: 'p', header: t('Điện thoại'), render: (r) => r.phone ?? '' },
            { key: 'pr', header: t('Công trình'), render: (r) => r.projectName ?? '' },
            { key: 'd', header: t('Chứng từ'), render: (r) => <span className="font-mono text-xs">{r.docNo}</span> },
            { key: 't', header: t('Ngày phát sinh'), render: (r) => dateOnly(r.createdAt) },
            { key: 'h', header: t('Hạn thanh toán'), render: (r) => dateOnly(r.dueAt) },
            { key: 'o', header: '', render: (r) => (r.daysOverdue > 0 ? <Badge color="red">{t('Quá {n} ngày', { n: r.daysOverdue })}</Badge> : <Badge color="amber">{t('Sắp đến hạn')}</Badge>) },
            { key: 'a', header: t('Còn nợ'), align: 'right', render: (r) => <b>{money(r.outstandingMinor)}</b> },
          ]}
        />
      )}
      {kind === 'projects' && (
        <Table
          rows={data.data ?? []}
          rowKey={(r) => r.projectId}
          columns={[
            { key: 'c', header: t('Mã'), render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            { key: 'n', header: t('Công trình'), render: (r) => r.name },
            { key: 'k', header: t('Khách hàng'), render: (r) => r.customerName },
            { key: 'o', header: t('Số đơn'), align: 'right', render: (r) => r.orders },
            { key: 'r', header: t('Doanh thu thuần'), align: 'right', render: (r) => <b>{money(r.revenueMinor)}</b> },
            { key: 'g', header: t('Lãi gộp'), align: 'right', render: (r) => <span className="text-emerald-700">{money(r.grossProfitMinor)}</span> },
            { key: 'f', header: t('Phí vận chuyển'), align: 'right', render: (r) => money(r.deliveryFeesMinor) },
            { key: 'd', header: t('Còn nợ'), align: 'right', render: (r) => <span className={r.debtMinor > 0 ? 'text-red-600' : ''}>{money(r.debtMinor)}</span> },
          ]}
        />
      )}
      {kind === 'trips' && (
        <Table
          rows={data.data ?? []}
          rowKey={(r) => r.id ?? r.docNo}
          columns={[
            { key: 'd', header: t('Phiếu giao'), render: (r) => <span className="font-mono text-xs">{r.docNo}</span> },
            { key: 'c', header: t('Khách hàng'), render: (r) => [r.customerName, r.projectName].filter(Boolean).join(' — ') },
            { key: 'v', header: t('Xe / tài xế'), render: (r) => [r.plate, r.driverName].filter(Boolean).join(' · ') },
            { key: 't', header: t('Giao lúc'), render: (r) => dt(r.deliveredAt) },
            { key: 'f', header: t('Phí vận chuyển'), align: 'right', render: (r) => money(r.shipFeeMinor) },
            { key: 'l', header: t('Phí bốc xếp'), align: 'right', render: (r) => money(r.loadingFeeMinor) },
            { key: 'x', header: t('Chi phí chuyến'), align: 'right', render: (r) => money(r.tripCostMinor) },
            { key: 'p', header: t('Lãi chuyến'), align: 'right', render: (r) => <b className={r.tripProfitMinor < 0 ? 'text-red-600' : 'text-emerald-700'}>{money(r.tripProfitMinor)}</b> },
          ]}
        />
      )}
      {isFu && (
        <Table
          rows={data.data ?? []}
          rowKey={(r) => r.id ?? r.code ?? r.sku ?? r.teamId ?? r.teamName}
          columns={(FU_COLS[kind] ?? []).map((c, i) => ({
            key: c.key,
            header: t(c.header),
            primary: i === 1,
            align: c.type && c.type !== 'date' && c.type !== 'datetime' && c.type !== 'bool' ? ('right' as const) : undefined,
            render: (r: any) => fuCell(c, r[c.key]),
          }))}
        />
      )}
      {kind === 'voids' && (
        <Table
          rows={data.data ?? []}
          rowKey={(r) => r.id ?? r.invoiceNo}
          columns={[
            { key: 'n', header: t('Số phiếu'), render: (r) => r.invoiceNo },
            { key: 's', header: t('Giờ bán'), render: (r) => dt(r.soldAt) },
            { key: 'v', header: t('Giờ hủy'), render: (r) => dt(r.voidedAt) },
            { key: 't', header: t('Giá trị'), align: 'right', render: (r) => money(r.totalMinor) },
            { key: 'c', header: t('Thu ngân'), render: (r) => r.cashierName },
            { key: 'b', header: t('Người hủy/duyệt'), render: (r) => r.voidedBy },
            { key: 'r', header: t('Lý do'), render: (r) => r.reason },
          ]}
        />
      )}
    </div>
  );
}
