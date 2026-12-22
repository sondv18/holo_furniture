// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ riêng cửa hàng nội thất (thuần, không đụng DB): khối lượng tính tiền theo kích thước,
// báo giá phiên bản, tiến độ hạng mục, lịch giao/lắp chống trùng đội, bảo hành, quyết toán đơn.
import { lineGross } from './money.ts';

// ---------------- Khối lượng tính tiền theo kích thước (BR-31)
/** Cách tính giá một hạng mục: theo cái/bộ, theo m² (rộng x cao), theo mét dài (rộng). */
export const PRICE_BASES = ['unit', 'm2', 'm'] as const;
export type PriceBasis = (typeof PRICE_BASES)[number];
export const PRICE_BASIS_NAMES: Record<PriceBasis, string> = {
  unit: 'Theo cái/bộ',
  m2: 'Theo m²',
  m: 'Theo mét dài',
};

/**
 * Khối lượng tính tiền (milli): theo cái = số lượng; theo m² = rộng(mm) x cao(mm) x số lượng / 10^6;
 * theo mét dài = rộng(mm) x số lượng / 1000. Kích thước thiếu (0) với cách tính theo m²/m thì khối lượng = 0.
 */
export function billableQty(basis: PriceBasis, widthMm: number, heightMm: number, qtyMilli: number): number {
  if (basis === 'unit') return qtyMilli;
  if (basis === 'm2') return Math.round((Math.max(0, widthMm) * Math.max(0, heightMm) * qtyMilli) / 1_000_000);
  return Math.round((Math.max(0, widthMm) * qtyMilli) / 1000);
}

export interface QuoteLineCalc {
  basis: PriceBasis;
  widthMm: number;
  heightMm: number;
  qtyMilli: number;
  unitPriceMinor: number;
  unitCostMinor?: number;
}

/** Thành tiền một dòng = khối lượng tính tiền x đơn giá (làm tròn đồng). */
export function quoteLineTotal(l: QuoteLineCalc): number {
  return lineGross(billableQty(l.basis, l.widthMm, l.heightMm, l.qtyMilli), l.unitPriceMinor);
}

/** Tổng báo giá: tạm tính, chiết khấu (không vượt tạm tính), tổng, giá vốn dự kiến, lãi dự kiến. */
export function quoteTotals(lines: QuoteLineCalc[], discountMinor: number) {
  const subtotal = lines.reduce((s, l) => s + quoteLineTotal(l), 0);
  const discount = Math.min(Math.max(0, discountMinor), subtotal);
  const cost = lines.reduce((s, l) => s + lineGross(billableQty(l.basis, l.widthMm, l.heightMm, l.qtyMilli), l.unitCostMinor ?? 0), 0);
  const total = subtotal - discount;
  return { subtotalMinor: subtotal, discountMinor: discount, totalMinor: total, costMinor: cost, marginMinor: total - cost };
}

// ---------------- Báo giá phiên bản (BR-33)
export const QUOTE_STATUSES = ['draft', 'sent', 'approved', 'rejected', 'superseded'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];
export const DESIGN_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type DesignStatus = (typeof DESIGN_STATUSES)[number];

/** Chỉ sửa được báo giá đang soạn hoặc đã gửi; đã chốt / bị thay thế / bị từ chối thì phải tạo phiên bản mới. */
export function quoteEditable(status: QuoteStatus): boolean {
  return status === 'draft' || status === 'sent';
}

/** Số phiên bản kế tiếp của một hồ sơ. */
export function nextQuoteVersion(existing: number[]): number {
  return existing.length ? Math.max(...existing) + 1 : 1;
}

/** Tiền cọc tối thiểu theo tỷ lệ (phần vạn), làm tròn lên tới nghìn đồng. */
export function depositRequired(totalMinor: number, pctBp: number): number {
  if (totalMinor <= 0 || pctBp <= 0) return 0;
  const raw = (totalMinor * pctBp) / 10_000;
  return Math.min(totalMinor, Math.ceil(raw / 1000) * 1000);
}

// ---------------- Tiến độ hạng mục (BR-37)
export const SUPPLY_KINDS = ['stock', 'supplier', 'production'] as const;
export type SupplyKind = (typeof SUPPLY_KINDS)[number];
export const SUPPLY_KIND_NAMES: Record<SupplyKind, string> = {
  stock: 'Có sẵn trong kho',
  supplier: 'Đặt nhà cung cấp',
  production: 'Sản xuất tại xưởng',
};

export const ITEM_STATUSES = ['waiting', 'ordered', 'producing', 'ready', 'delivered', 'installed', 'accepted', 'cancelled'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export const ITEM_STATUS_NAMES: Record<ItemStatus, string> = {
  waiting: 'Chờ đặt/sản xuất',
  ordered: 'Đã đặt NCC',
  producing: 'Đang sản xuất',
  ready: 'Sẵn sàng giao',
  delivered: 'Đã giao',
  installed: 'Đã lắp',
  accepted: 'Đã nghiệm thu',
  cancelled: 'Đã hủy',
};

const RANK: Record<ItemStatus, number> = { waiting: 0, ordered: 1, producing: 1, ready: 2, delivered: 3, installed: 4, accepted: 5, cancelled: 0 };

/**
 * Bước chuyển thủ công hợp lệ: chờ → đã đặt NCC (hàng đặt) / đang sản xuất (hàng xưởng) / sẵn sàng (hàng có sẵn);
 * đã đặt / đang sản xuất → sẵn sàng. Giao, lắp, nghiệm thu chỉ đi qua lịch giao/lắp và biên bản nghiệm thu.
 */
export function canAdvanceItem(from: ItemStatus, to: ItemStatus, supply: SupplyKind): boolean {
  if (from === 'waiting') {
    if (to === 'ordered') return supply === 'supplier';
    if (to === 'producing') return supply === 'production';
    if (to === 'ready') return supply === 'stock';
    return false;
  }
  if ((from === 'ordered' || from === 'producing') && to === 'ready') return true;
  return false;
}

/** Phần trăm tiến độ của đơn (bỏ hạng mục đã hủy). */
export function orderProgressPct(statuses: ItemStatus[]): number {
  const live = statuses.filter((s) => s !== 'cancelled');
  if (!live.length) return 0;
  return Math.round((live.reduce((s, x) => s + RANK[x], 0) * 100) / (live.length * 5));
}

/** Hạng mục được đưa vào lịch giao (sẵn sàng) / lịch lắp (sẵn sàng, đã giao, hoặc đã lắp mà nghiệm thu lỗi cần lắp lại). */
export function itemSchedulable(kind: 'delivery' | 'install', status: ItemStatus): boolean {
  if (kind === 'delivery') return status === 'ready';
  return status === 'ready' || status === 'delivered' || status === 'installed';
}

/** Hạng mục được nghiệm thu: đã lắp; hoặc đã giao nếu không cần lắp. */
export function itemAcceptable(status: ItemStatus, needsInstall: boolean): boolean {
  return status === 'installed' || (!needsInstall && status === 'delivered');
}

// ---------------- Lịch giao/lắp chống trùng đội (BR-41)
export interface Slot {
  startAt: number;
  endAt: number;
}

/** Hai khoảng [start, end) giao nhau. Kết thúc đúng lúc bắt đầu của lịch kia thì không trùng. */
export function slotsOverlap(a: Slot, b: Slot): boolean {
  return a.startAt < b.endAt && b.startAt < a.endAt;
}

export function findConflict<T extends Slot>(slot: Slot, others: T[]): T | null {
  return others.find((o) => slotsOverlap(slot, o)) ?? null;
}

// ---------------- Bảo hành (BR-44)
/** Cộng tháng theo lịch (giữ giờ, ngày vượt cuối tháng thì lùi về ngày cuối tháng). */
export function addMonths(epochMs: number, months: number): number {
  const d = new Date(epochMs);
  const day = d.getUTCDate();
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.getTime();
}

/** Hạn bảo hành = lúc nghiệm thu + số tháng bảo hành (0 tháng = không bảo hành). */
export function warrantyUntil(acceptedAt: number, months: number): number | null {
  if (!months || months <= 0) return null;
  return addMonths(acceptedAt, months);
}

/** Báo lỗi trong hạn bảo hành thì miễn phí; ngoài hạn thì tính phí sửa. */
export function inWarranty(reportedAt: number, until: number | null): boolean {
  return until !== null && reportedAt <= until;
}

// ---------------- Tiền của đơn, quyết toán (BR-32, BR-45, BR-46)
export interface OrderMoney {
  contractMinor: number;
  approvedChangesMinor: number;
  paidMinor: number;
  refundedMinor: number;
}

export function orderBalance(m: OrderMoney) {
  const total = m.contractMinor + m.approvedChangesMinor;
  const netPaid = m.paidMinor - m.refundedMinor;
  return { totalMinor: total, netPaidMinor: netPaid, remainingMinor: total - netPaid };
}

/** Quyết toán: phần còn thiếu ghi công nợ khách; trả thừa thì phải hoàn trước khi quyết toán. */
export function settlementOf(m: OrderMoney): { debtMinor: number; refundDueMinor: number } {
  const r = orderBalance(m).remainingMinor;
  return { debtMinor: Math.max(0, r), refundDueMinor: Math.max(0, -r) };
}

/** Hủy đơn: hoàn tối đa số đã thu; phần giữ lại (bồi thường hủy) = đã thu - hoàn. */
export function cancelKeepMinor(netPaidMinor: number, refundMinor: number): number {
  if (refundMinor < 0 || refundMinor > netPaidMinor) throw new RangeError('refund');
  return netPaidMinor - refundMinor;
}

/** Lãi công trình = doanh thu (hợp đồng + phát sinh, hoặc phần giữ lại khi hủy) - giá vốn hạng mục - chi phí giao lắp - chi phí phát sinh - chi phí bảo hành + phí bảo hành thu. */
export function projectProfit(x: { revenueMinor: number; itemCostMinor: number; jobCostMinor: number; changeCostMinor: number; warrantyCostMinor: number; warrantyChargeMinor: number }): number {
  return x.revenueMinor - x.itemCostMinor - x.jobCostMinor - x.changeCostMinor - x.warrantyCostMinor + x.warrantyChargeMinor;
}

// ---------------- Hiệu suất đội lắp (BR-48)
export interface TeamJobStat {
  status: 'planned' | 'done' | 'cancelled';
  endAt: number;
  doneAt: number | null;
}

/** Số lịch xong, xong đúng hẹn (trước giờ kết thúc dự kiến + 30 phút), tỷ lệ đúng hẹn (%). */
export function teamOnTime(jobs: TeamJobStat[], graceMs = 30 * 60_000) {
  const done = jobs.filter((j) => j.status === 'done' && j.doneAt !== null);
  const onTime = done.filter((j) => (j.doneAt as number) <= j.endAt + graceMs).length;
  return { done: done.length, onTime, onTimePct: done.length ? Math.round((onTime * 100) / done.length) : 0 };
}
