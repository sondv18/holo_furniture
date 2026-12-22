// SPDX-License-Identifier: GPL-3.0-or-later
// Kiểu dữ liệu và nhãn dùng chung cho các màn nội thất.
import { formatDate, formatDateTime, ITEM_STATUS_NAMES, PRICE_BASIS_NAMES, SUPPLY_KIND_NAMES, type ItemStatus, type PriceBasis, type SupplyKind } from '@furniture/shared';
import { t } from '../../lib/i18n.ts';
import { Badge } from '../../components/ui.tsx';

/** Múi giờ của máy đang dùng (ô nhập giờ và hiển thị lịch theo giờ máy). */
export const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Hiển thị ngày giờ theo giờ máy. */
export const dtl = (v: number | null | undefined) => (v ? formatDateTime(v, localTz()) : '—');
/** Hiển thị ngày (không giờ) theo giờ máy: hạn bảo hành, ngày dự kiến có hàng. */
export const dl = (v: number | null | undefined) => (v ? formatDate(v, localTz()) : '—');
const pad = (n: number) => String(n).padStart(2, '0');
/** Mili-giây UTC → giá trị ô datetime-local (giờ máy). */
export function toLocalInput(ms: number): string {
  const x = new Date(ms);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}
/** Ô datetime-local (giờ máy) → mili-giây UTC; rỗng/không hợp lệ → null. */
export function fromLocalInput(v: string): number | null {
  if (!v) return null;
  const ms = new Date(v).getTime();
  return Number.isFinite(ms) ? ms : null;
}
/** Ô date (giờ máy, đầu ngày) → mili-giây UTC. */
export function fromLocalDate(v: string): number | null {
  return fromLocalInput(v ? `${v}T00:00` : '');
}
export function toLocalDate(ms: number): string {
  return toLocalInput(ms).slice(0, 10);
}
/** Kích thước mm → '2400 x 2700 x 600'. */
export const dims = (w: number, h: number, d: number) => [w, h, d].filter((x) => x > 0).join(' x ') || '—';

export const itemStatusLabel = (s: ItemStatus) => t(ITEM_STATUS_NAMES[s] ?? s);
export const supplyLabel = (s: SupplyKind) => t(SUPPLY_KIND_NAMES[s] ?? s);
export const basisLabel = (s: PriceBasis) => t(PRICE_BASIS_NAMES[s] ?? s);

const ITEM_COLOR: Record<ItemStatus, 'slate' | 'green' | 'red' | 'amber' | 'blue'> = {
  waiting: 'slate',
  ordered: 'amber',
  producing: 'amber',
  ready: 'blue',
  delivered: 'blue',
  installed: 'blue',
  accepted: 'green',
  cancelled: 'red',
};
export const ItemStatusBadge = ({ s }: { s: ItemStatus }) => <Badge color={ITEM_COLOR[s]}>{itemStatusLabel(s)}</Badge>;

export const QUOTE_STATUS_LABEL: Record<string, string> = { draft: 'Đang soạn', sent: 'Đã gửi khách', approved: 'Khách đã chốt', rejected: 'Khách từ chối', superseded: 'Đã thay thế' };
export const DESIGN_STATUS_LABEL: Record<string, string> = { pending: 'Thiết kế chờ duyệt', approved: 'Thiết kế đã duyệt', rejected: 'Thiết kế không duyệt' };
export const ORDER_STATUS_LABEL: Record<string, string> = { open: 'Đang thực hiện', settled: 'Đã quyết toán', cancelled: 'Đã hủy' };
export const JOB_KIND_LABEL: Record<string, string> = { delivery: 'Giao hàng', install: 'Lắp đặt', warranty: 'Bảo hành' };
export const JOB_STATUS_LABEL: Record<string, string> = { planned: 'Chờ thực hiện', done: 'Đã xong', cancelled: 'Đã hủy' };
export const PAY_KIND_LABEL: Record<string, string> = { deposit: 'Thu cọc', payment: 'Thu tiền', refund: 'Hoàn tiền' };
export const CHANGE_STATUS_LABEL: Record<string, string> = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Không duyệt' };
export const CLAIM_STATUS_LABEL: Record<string, string> = { open: 'Mới tiếp nhận', scheduled: 'Đã hẹn sửa', fixed: 'Đã sửa xong', rejected: 'Từ chối' };
export const lbl = (m: Record<string, string>, k: string) => t(m[k] ?? k);

export interface QuoteItem {
  id?: string;
  name: string;
  productId?: string | null;
  area?: string | null;
  model?: string | null;
  material?: string | null;
  color?: string | null;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  qtyMilli: number;
  priceBasis: PriceBasis;
  billableMilli?: number;
  unitName: string;
  unitPriceMinor: number;
  unitCostMinor: number;
  lineTotalMinor?: number;
  supplyKind: SupplyKind;
  needsInstall: boolean;
  warrantyMonths: number;
  note?: string | null;
}

export interface QuoteRow {
  id: string;
  projectId: string;
  projectName: string;
  customerName: string;
  code: string;
  versionNo: number;
  status: string;
  designStatus: string;
  designNote: string | null;
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  costMinor: number;
  depositRequiredMinor: number;
  validUntil: number | null;
  note: string | null;
  decisionNote: string | null;
  createdBy: string;
  createdAt: number;
  decidedAt: number | null;
  orderId: string | null;
  items?: QuoteItem[];
}

export interface OrderMoney {
  contractMinor: number;
  approvedChangesMinor: number;
  pendingChangesMinor: number;
  totalMinor: number;
  paidMinor: number;
  refundedMinor: number;
  netPaidMinor: number;
  remainingMinor: number;
  depositRequiredMinor: number;
}

export interface OrderHead {
  id: string;
  code: string;
  status: 'open' | 'settled' | 'cancelled';
  projectId: string;
  projectName: string;
  projectAddress: string | null;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  quoteCode: string;
  quoteVersion: number;
  expectedDoneAt: number | null;
  createdAt: number;
  progressPct: number;
  itemCount: number;
  acceptedCount: number;
  late: boolean;
  keptMinor: number;
  debtPostedMinor: number;
  cancelReason: string | null;
  money: OrderMoney;
}

export interface OrderItem {
  id: string;
  name: string;
  area: string | null;
  material: string | null;
  color: string | null;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  qtyMilli: number;
  unitName: string;
  lineTotalMinor: number;
  plannedCostMinor: number;
  actualCostMinor: number | null;
  supplyKind: SupplyKind;
  supplierName: string | null;
  needsInstall: boolean;
  status: ItemStatus;
  expectedAt: number | null;
  warrantyMonths: number;
  warrantyUntil: number | null;
}

export interface JobRow {
  id: string;
  code: string;
  orderId: string;
  orderCode: string;
  projectName: string;
  customerName: string;
  kind: 'delivery' | 'install' | 'warranty';
  teamId: string;
  teamName: string;
  startAt: number;
  endAt: number;
  status: 'planned' | 'done' | 'cancelled';
  address: string | null;
  costMinor: number;
  note: string | null;
  cancelReason: string | null;
  doneAt: number | null;
  items: { id: string; name: string; status: ItemStatus }[];
}

export interface TeamRow {
  id: string;
  name: string;
  leader: string | null;
  phone: string | null;
  members: string | null;
  active: boolean;
}

export interface ClaimRow {
  id: string;
  code: string;
  orderId: string;
  orderCode: string;
  orderItemId: string;
  itemName: string;
  customerName: string;
  customerPhone: string | null;
  projectName: string;
  issue: string;
  reportedAt: number;
  inWarranty: boolean;
  warrantyUntil: number | null;
  status: 'open' | 'scheduled' | 'fixed' | 'rejected';
  resolution: string | null;
  chargeMinor: number;
  costMinor: number;
}

/** Thanh tiến độ (%). */
export function Progress({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded bg-slate-200">
        <div className="h-full bg-brand-600" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
      <span className="tabular text-xs text-slate-600">{pct}%</span>
    </div>
  );
}
