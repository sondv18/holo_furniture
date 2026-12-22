// SPDX-License-Identifier: GPL-3.0-or-later
// Zod schemas cho input API (dùng chung server validate + web form) và kiểu DTO trả về.
import { z } from 'zod';
import type { Permission, RoleCode, DiscountLimits } from './permissions.ts';
import type { PriceLevel } from './building.ts';

const id = z.string().min(1).max(64);
const money = z.number().int().min(0).max(1e13);
const qty = z.number().int().positive().max(1e12);
const text = (max = 255) => z.string().trim().max(max);
const optText = (max = 255) => z.string().trim().max(max).optional().nullable();

// ---------------- Auth / setup
export const SetupInput = z.object({
  storeName: text(120).min(1),
  storePhone: optText(30),
  storeAddress: optText(255),
  adminUsername: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_.]+$/),
  adminFullName: text(80).min(1),
  adminPassword: z.string().min(8).max(128),
  adminPin: z.string().regex(/^\d{4,6}$/),
  sampleData: z.boolean().default(false),
  /** Chỉ chế độ máy chủ: mã khởi tạo in ra trong nhật ký máy chủ lần chạy đầu. */
  setupToken: z.string().trim().max(64).optional(),
});
export type SetupInput = z.infer<typeof SetupInput>;

export const LoginInput = z.object({ username: z.string().trim().min(1).max(40), password: z.string().min(1).max(128) });
export const ApproveInput = z.object({ username: z.string().trim().min(1).max(40), pin: z.string().regex(/^\d{4,6}$/), permission: z.string().max(60) });
export const ChangePasswordInput = z.object({ oldPassword: z.string().min(1), newPassword: z.string().min(8).max(128) });

export const UserInput = z.object({
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_.]+$/),
  fullName: text(80).min(1),
  role: z.enum(['admin', 'manager', 'cashier', 'storekeeper', 'accountant']),
  password: z.string().min(8).max(128).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional().nullable(),
  active: z.boolean().default(true),
});

// ---------------- Catalog
export const CategoryInput = z.object({ name: text(80).min(1), active: z.boolean().default(true) });
export const UnitInput = z.object({ name: text(30).min(1), allowDecimal: z.boolean().default(false), active: z.boolean().default(true) });

export const ProductUnitInput = z.object({
  id: id.optional(),
  unitId: id,
  /** Hệ số so với đơn vị gốc, x1000 (7,22 kg/cây => 7220). */
  factorMilli: z.number().int().min(1).max(1e9),
  isBase: z.boolean(),
  retailPriceMinor: money,
  contractorPriceMinor: money.nullable().optional(),
  dealerPriceMinor: money.nullable().optional(),
  barcodes: z.array(z.string().trim().min(1).max(64)).max(10).default([]),
  active: z.boolean().default(true),
});
export const ProductInput = z.object({
  sku: z.string().trim().max(40).optional().nullable(), // trống -> tự sinh
  name: text(200).min(1),
  categoryId: id.nullable().optional(),
  trackInventory: z.boolean().default(true),
  /** Hàng mẫu trưng bày tại cửa hàng (báo cáo tồn mẫu). */
  isSample: z.boolean().optional(),
  active: z.boolean().default(true),
  units: z.array(ProductUnitInput).min(1).max(10),
});
export type ProductInput = z.infer<typeof ProductInput>;

// ---------------- Partners
export const CustomerInput = z.object({
  name: text(120).min(1),
  phone: optText(30),
  groupId: id.nullable().optional(),
  creditLimitMinor: money.nullable().optional(),
  address: optText(255),
  taxCode: optText(20),
  note: optText(500),
  openingDebtMinor: z.number().int().min(0).max(1e13).optional(),
  paymentTermDays: z.number().int().min(0).max(365).default(0),
  active: z.boolean().default(true),
});
export const SupplierInput = z.object({
  name: text(120).min(1),
  phone: optText(30),
  address: optText(255),
  note: optText(500),
  active: z.boolean().default(true),
});

// ---------------- Inventory
export const ReceiptItemInput = z.object({ productUnitId: id, qtyMilli: qty, unitCostMinor: money });
export const ReceiptInput = z.object({
  supplierId: id.nullable().optional(),
  receivedAt: z.number().int().optional(),
  note: optText(500),
  items: z.array(ReceiptItemInput).max(1000),
});
export const CountCreateInput = z.object({ categoryId: id.nullable().optional(), note: optText(500) });
export const CountItemsInput = z.object({
  items: z.array(z.object({ variantId: id, countedQtyMilli: z.number().int().min(0).max(1e12).nullable() })).max(5000),
});
export const AdjustmentInput = z.object({
  reason: z.enum(['damaged', 'lost', 'internal_use', 'other']),
  note: optText(500),
  items: z.array(z.object({ variantId: id, qtyDeltaMilli: z.number().int().refine((v) => v !== 0) })).min(1).max(1000),
});

// ---------------- Shifts
export const ShiftOpenInput = z.object({ openingCashMinor: money });
export const ShiftCloseInput = z.object({ countedCashMinor: money, note: optText(500) });

// ---------------- Sales
export const DraftCreateInput = z.object({ clientRef: z.string().max(64).optional() });
export const DraftPatchInput = z.object({
  customerId: id.nullable().optional(),
  projectId: id.nullable().optional(),
  fulfillment: z.enum(['pickup', 'delivery']).optional(),
  deliveryAddress: optText(255),
  note: optText(500),
  orderDiscountMinor: money.optional(),
  label: optText(40),
});
export const DraftAddItemInput = z
  .object({ productUnitId: id.optional(), barcode: z.string().trim().max(64).optional(), qtyMilli: qty.default(1000) })
  .refine((v) => v.productUnitId || v.barcode, 'Cần productUnitId hoặc barcode');
export const DraftItemPatchInput = z.object({
  qtyMilli: qty.optional(),
  unitPriceMinor: money.optional(),
  discountMinor: money.optional(),
});
export const PaymentMethod = z.enum(['cash', 'bank_transfer', 'card']);
export type PaymentMethod = z.infer<typeof PaymentMethod>;
export const CheckoutInput = z.object({
  expectedVersion: z.number().int().min(0),
  payments: z
    .array(
      z.object({
        method: PaymentMethod,
        amountMinor: money,
        tenderedMinor: money.optional(),
        reference: optText(60),
      }),
    )
    .max(5),
  debtMinor: money.default(0),
  confirmClock: z.boolean().optional(),
});
export type CheckoutInput = z.infer<typeof CheckoutInput>;
export const VoidInput = z.object({ reason: text(255).min(3) });
export const DebtPaymentInput = z.object({ amountMinor: money.refine((v) => v > 0), method: z.enum(['cash', 'bank_transfer']), note: optText(500), projectId: id.nullable().optional() });

// ---------------- Settings
export const StoreSettingsInput = z.object({
  name: text(120).min(1),
  phone: optText(30),
  address: optText(255),
  taxCode: optText(20),
  receiptFooter: optText(300),
  paperWidth: z.enum(['58', '80']),
  kioskPrinting: z.boolean(),
  allowNegativeStock: z.boolean(),
  bankBin: z.string().regex(/^\d{6}$/).nullable().optional(),
  bankAccountNo: z.string().regex(/^[0-9A-Za-z]{1,19}$/).nullable().optional(),
  bankAccountName: optText(80),
  showQrOnReceipt: z.boolean(),
  backupExternalDir: optText(400),
  backupPasswordEnabled: z.boolean().optional(),
  backupOrdersExcel: z.boolean().optional(),
  updateCheckEnabled: z.boolean(),
  blockOverdueDebt: z.boolean().optional(),
  defaultFeeMode: z.enum(['per_km', 'per_trip', 'free']).optional(),
  defaultFeeRateMinor: money.optional(),
  depositPctBp: z.number().int().min(0).max(10000).optional(),
  defaultWarrantyMonths: z.number().int().min(0).max(120).optional(),
  sessionIdleHours: z.number().int().min(1).max(72),
});
export type StoreSettingsInput = z.infer<typeof StoreSettingsInput>;

// ---------------- DTOs
export interface MeDto {
  user: { id: string; username: string; fullName: string; role: RoleCode };
  permissions: Permission[];
  csrfToken: string;
  store: { id: string; name: string; timezone: string };
}

export interface DiscountLimitsDto {
  limits: DiscountLimits;
}

export interface ProductUnitDto {
  id: string;
  variantId: string;
  unitId: string;
  unitName: string;
  allowDecimal: boolean;
  factorMilli: number;
  isBase: boolean;
  retailPriceMinor: number;
  contractorPriceMinor: number | null;
  dealerPriceMinor: number | null;
  barcodes: string[];
  active: boolean;
}
export interface ProductDto {
  id: string;
  sku: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  trackInventory: boolean;
  isSample: boolean;
  active: boolean;
  variantId: string;
  baseUnitName: string;
  avgCostMinor: number;
  qtyOnHandMilli: number;
  units: ProductUnitDto[];
}

export interface DraftItemDto {
  id: string;
  productUnitId: string;
  variantId: string;
  productName: string;
  sku: string;
  unitName: string;
  allowDecimal: boolean;
  factorMilli: number;
  qtyMilli: number;
  listPriceMinor: number;
  currentListPriceMinor: number;
  unitPriceMinor: number;
  priceSource: 'list' | 'manual';
  discountMinor: number;
  grossMinor: number;
  lineTotalMinor: number;
  qtyOnHandMilli: number;
}
export interface DraftDto {
  id: string;
  label: string | null;
  status: string;
  version: number;
  customer: { id: string; name: string; phone: string | null; priceLevel: PriceLevel; debtBalanceMinor: number; creditLimitMinor: number | null; overdueMinor: number } | null;
  project: { id: string; name: string; address: string | null; distanceKmMilli: number | null } | null;
  fulfillment: 'pickup' | 'delivery';
  deliveryAddress: string | null;
  note: string | null;
  orderDiscountMinor: number;
  items: DraftItemDto[];
  totals: { grossMinor: number; discountMinor: number; totalMinor: number };
  transferRef: string;
  createdAt: number;
  updatedAt: number;
}

export interface CheckoutResultDto {
  saleId: string;
  invoiceNo: string;
  totalMinor: number;
  paidMinor: number;
  debtMinor: number;
  changeMinor: number;
  customerDebtBalanceMinor: number | null;
}

export interface ApiErrorDto {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

// ---------------- Công trình, giao hàng lẻ, trả hàng, công nợ NCC
export const ProjectInput = z.object({
  customerId: id,
  name: text(160).min(1),
  address: optText(255),
  contactName: optText(80),
  contactPhone: optText(30),
  distanceKmMilli: z.number().int().min(0).max(1e7).nullable().optional(),
  status: z.enum(['active', 'closed']).default('active'),
  note: optText(500),
});
export const VehicleInput = z.object({ plate: text(20).min(1), name: text(80).min(1), capacityNote: optText(120), active: z.boolean().default(true) });
export const DriverInput = z.object({ name: text(80).min(1), phone: optText(30), active: z.boolean().default(true) });
export const DeliveryCreateInput = z.object({
  saleId: id,
  vehicleId: id.nullable().optional(),
  driverId: id.nullable().optional(),
  address: optText(255),
  distanceKmMilli: z.number().int().min(0).max(1e7).default(0),
  feeMode: z.enum(['per_km', 'per_trip', 'free']),
  rateMinor: money.default(0),
  loadingFeeMinor: money.default(0),
  tripCostMinor: money.default(0),
  scheduledAt: z.number().int().nullable().optional(),
  note: optText(500),
  items: z.array(z.object({ saleItemId: id, qtyMilli: qty })).min(1).max(500),
});
export type DeliveryCreateInput = z.infer<typeof DeliveryCreateInput>;
export const DeliveryConfirmInput = z.object({
  receiverName: text(80).min(1),
  receiverPhone: optText(30),
  signed: z.boolean(),
  tripCostMinor: money.optional(),
  note: optText(500),
  items: z.array(z.object({ deliveryItemId: id, deliveredQtyMilli: z.number().int().min(0).max(1e12), note: optText(200) })).min(1).max(500),
});
export type DeliveryConfirmInput = z.infer<typeof DeliveryConfirmInput>;
export const DeliveryCancelInput = z.object({ reason: text(255).min(3) });
export const ReturnInput = z.object({
  kind: z.enum(['return', 'cancel']),
  refundMethod: z.enum(['debt', 'cash', 'bank_transfer']),
  reason: text(255).min(3),
  items: z.array(z.object({ saleItemId: id, qtyMilli: qty })).min(1).max(500),
});
export type ReturnInput = z.infer<typeof ReturnInput>;
export const SupplierPaymentInput = z.object({ amountMinor: money.refine((v) => v > 0), method: z.enum(['cash', 'bank_transfer']), note: optText(500) });
export const SupplierOpeningInput = z.object({ amountMinor: z.number().int().min(-1e13).max(1e13).refine((v) => v !== 0), note: text(255).min(3) });

// ---------------- Nội thất: đo đạc, báo giá phiên bản, đơn, giao lắp, nghiệm thu, bảo hành
const mm = z.number().int().min(0).max(100_000);
const signedMoney = z.number().int().min(-1e13).max(1e13);
const epoch = z.number().int().min(0).max(4_102_444_800_000);
export const MeasurementInput = z.object({
  area: text(80).min(1),
  itemName: text(120).min(1),
  widthMm: mm,
  heightMm: mm,
  depthMm: mm,
  qtyMilli: qty,
  model: optText(120),
  material: optText(120),
  color: optText(80),
  note: optText(500),
  measuredAt: epoch,
});
export const PhotoInput = z.object({
  measurementId: id.nullable().optional(),
  caption: optText(200),
  /** data:image/jpeg;base64,... (đã thu nhỏ phía trình duyệt) */
  dataUrl: z.string().max(2_000_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
});
export const QuoteItemInput = z.object({
  name: text(160).min(1),
  productId: id.nullable().optional(),
  area: optText(80),
  model: optText(120),
  material: optText(120),
  color: optText(80),
  widthMm: mm,
  heightMm: mm,
  depthMm: mm,
  qtyMilli: qty,
  priceBasis: z.enum(['unit', 'm2', 'm']),
  unitName: text(20).min(1),
  unitPriceMinor: money,
  unitCostMinor: money,
  supplyKind: z.enum(['stock', 'supplier', 'production']),
  needsInstall: z.boolean().default(true),
  warrantyMonths: z.number().int().min(0).max(120),
  note: optText(300),
});
export const QuoteInput = z.object({
  items: z.array(QuoteItemInput).min(1).max(200),
  discountMinor: money.default(0),
  validUntil: epoch.nullable().optional(),
  designNote: optText(1000),
  note: optText(1000),
});
export type QuoteInput = z.infer<typeof QuoteInput>;
export const QuoteDecisionInput = z.object({ note: optText(500) });
export const QuoteRejectInput = z.object({ note: text(500).min(3) });
export const OrderCreateInput = z.object({ quoteId: id, expectedDoneAt: epoch.nullable().optional(), note: optText(500) });
export const OrderItemAdvanceInput = z.object({
  status: z.enum(['ordered', 'producing', 'ready']),
  supplierId: id.nullable().optional(),
  actualCostMinor: money.nullable().optional(),
  expectedAt: epoch.nullable().optional(),
  note: optText(300),
});
export const OrderPaymentInput = z.object({ kind: z.enum(['deposit', 'payment', 'refund']), method: z.enum(['cash', 'bank_transfer']), amountMinor: money.refine((v) => v > 0), note: optText(300) });
export const ChangeOrderInput = z.object({ description: text(300).min(3), amountMinor: signedMoney, costMinor: money.default(0) });
export const ChangeDecisionInput = z.object({ approve: z.boolean(), note: optText(300) });
export const TeamInput = z.object({ name: text(80).min(1), leader: optText(80), phone: optText(30), members: optText(300), active: z.boolean().default(true) });
export const JobInput = z.object({
  orderId: id,
  kind: z.enum(['delivery', 'install']),
  teamId: id,
  startAt: epoch,
  endAt: epoch,
  itemIds: z.array(id).min(1).max(200),
  costMinor: money.default(0),
  note: optText(500),
});
export const JobDoneInput = z.object({ costMinor: money.optional(), note: optText(500) });
export const JobCancelInput = z.object({ reason: text(255).min(3) });
export const AcceptanceInput = z.object({
  signerName: text(80).min(1),
  signerPhone: optText(30),
  jobId: id.nullable().optional(),
  items: z.array(z.object({ orderItemId: id, ok: z.boolean(), note: optText(300) })).min(1).max(200),
  note: optText(1000),
});
export const WarrantyClaimInput = z.object({ orderItemId: id, issue: text(500).min(3), reportedAt: epoch.optional() });
export const WarrantyResolveInput = z.object({
  status: z.enum(['scheduled', 'fixed', 'rejected']),
  resolution: optText(500),
  chargeMinor: money.default(0),
  costMinor: money.default(0),
});
export const OrderSettleInput = z.object({ note: optText(500) });
export const OrderCancelInput = z.object({ reason: text(255).min(3), refundMinor: money, method: z.enum(['cash', 'bank_transfer']).default('cash') });
