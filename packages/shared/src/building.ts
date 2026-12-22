// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ bán lẻ kế thừa từ khuôn (thuần, không đụng DB): mức giá theo nhóm khách,
// phí vận chuyển, phần còn phải giao, trạng thái giao, phân bổ công nợ FIFO, đối chiếu công nợ.
import { lineGross } from './money.ts';

// ---------------- Giá theo nhóm khách (BR-03)
export const PRICE_LEVELS = ['retail', 'contractor', 'dealer'] as const;
export type PriceLevel = (typeof PRICE_LEVELS)[number];
export const PRICE_LEVEL_NAMES: Record<PriceLevel, string> = {
  retail: 'Giá lẻ',
  contractor: 'Giá đối tác (KTS, nhà thầu)',
  dealer: 'Giá đại lý',
};

export interface UnitPrices {
  retail_price_minor: number;
  contractor_price_minor: number | null;
  dealer_price_minor: number | null;
}

/** Giá áp dụng theo mức giá của nhóm khách; mức không khai giá riêng thì dùng giá lẻ. */
export function priceForLevel(unit: UnitPrices, level: PriceLevel): number {
  if (level === 'contractor' && unit.contractor_price_minor !== null) return unit.contractor_price_minor;
  if (level === 'dealer' && unit.dealer_price_minor !== null) return unit.dealer_price_minor;
  return unit.retail_price_minor;
}

// ---------------- Phí vận chuyển (BR-09)
export const FEE_MODES = ['per_km', 'per_trip', 'free'] as const;
export type FeeMode = (typeof FEE_MODES)[number];

/** Phí vận chuyển: theo km = km x đơn giá; theo chuyến = đơn giá; miễn phí = 0. km lưu milli (1500 = 1,5 km). */
export function shippingFee(mode: FeeMode, distanceKmMilli: number, rateMinor: number): number {
  if (mode === 'free') return 0;
  if (mode === 'per_trip') return rateMinor;
  return lineGross(distanceKmMilli, rateMinor);
}

/** Lãi chuyến = phí vận chuyển + bốc xếp thu của khách - chi phí chuyến (xăng, lương tài xế, bốc vác). */
export function tripProfit(shipFeeMinor: number, loadingFeeMinor: number, tripCostMinor: number): number {
  return shipFeeMinor + loadingFeeMinor - tripCostMinor;
}

// ---------------- Giao nhiều lần (BR-07)
export interface LineProgress {
  qtyMilli: number;
  deliveredQtyMilli: number;
  cancelledQtyMilli: number;
  returnedQtyMilli: number;
}

/** Phần còn phải giao của một dòng = đặt - đã giao - đã hủy. */
export function remainingQty(l: LineProgress): number {
  return Math.max(0, l.qtyMilli - l.deliveredQtyMilli - l.cancelledQtyMilli);
}

/** Số lượng còn trả lại được: đơn giao = đã giao - đã trả; đơn lấy tại quầy = đã bán - đã trả. */
export function returnableQty(l: LineProgress, fulfillment: 'pickup' | 'delivery'): number {
  const out = fulfillment === 'delivery' ? l.deliveredQtyMilli : l.qtyMilli - l.cancelledQtyMilli;
  return Math.max(0, out - l.returnedQtyMilli);
}

export type DeliveryStatus = 'none' | 'pending' | 'partial' | 'done';

export function deliveryStatus(fulfillment: 'pickup' | 'delivery', lines: LineProgress[]): DeliveryStatus {
  if (fulfillment !== 'delivery') return 'none';
  const rem = lines.reduce((s, l) => s + remainingQty(l), 0);
  const delivered = lines.reduce((s, l) => s + l.deliveredQtyMilli, 0);
  if (rem === 0) return 'done';
  return delivered > 0 ? 'partial' : 'pending';
}

/** Đơn giá thực của một dòng sau mọi chiết khấu (để tính tiền hàng trả / hủy phần chưa giao). */
export function netAmountFor(qtyMilli: number, line: { qtyMilli: number; lineTotalMinor: number }): number {
  if (line.qtyMilli <= 0) return 0;
  if (qtyMilli >= line.qtyMilli) return line.lineTotalMinor;
  return Math.round((line.lineTotalMinor * qtyMilli) / line.qtyMilli);
}

// ---------------- Công nợ FIFO và hạn thanh toán (BR-15)
export interface DebtCharge {
  id: string;
  amountMinor: number;
  createdAt: number;
  dueAt: number | null;
}

export interface ChargeOutstanding extends DebtCharge {
  outstandingMinor: number;
  overdue: boolean;
}

/**
 * Phân bổ tổng tiền đã giảm nợ (thu nợ, trả hàng, hủy) vào các khoản nợ cũ nhất trước.
 * Trả về các khoản còn nợ, đánh dấu quá hạn khi dueAt < now.
 */
export function allocateFifo(charges: DebtCharge[], creditsMinor: number, now: number): ChargeOutstanding[] {
  let credit = Math.max(0, creditsMinor);
  const sorted = [...charges].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const out: ChargeOutstanding[] = [];
  for (const c of sorted) {
    const used = Math.min(credit, c.amountMinor);
    credit -= used;
    const outstanding = c.amountMinor - used;
    if (outstanding > 0) out.push({ ...c, outstandingMinor: outstanding, overdue: c.dueAt !== null && c.dueAt < now });
  }
  return out;
}

/** Hạn thanh toán = thời điểm phát sinh + số ngày nợ (0 = không có hạn). */
export function dueAtFrom(createdAt: number, termDays: number): number | null {
  if (!termDays || termDays <= 0) return null;
  return createdAt + termDays * 86_400_000;
}

// ---------------- Đối chiếu công nợ (BR-17)
export interface StatementEntry {
  at: number;
  amountMinor: number;
}

export function statementTotals(entries: StatementEntry[], from: number, to: number) {
  let opening = 0;
  let increase = 0;
  let decrease = 0;
  for (const e of entries) {
    if (e.at < from) opening += e.amountMinor;
    else if (e.at < to) {
      if (e.amountMinor >= 0) increase += e.amountMinor;
      else decrease += -e.amountMinor;
    }
  }
  return { openingMinor: opening, increaseMinor: increase, decreaseMinor: decrease, closingMinor: opening + increase - decrease };
}
