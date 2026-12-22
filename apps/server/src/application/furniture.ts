// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ cửa hàng nội thất: đo đạc + ảnh, báo giá phiên bản (duyệt thiết kế, khách chốt), đơn đặt từ báo giá,
// tiến độ hạng mục (đặt NCC / sản xuất / xuất kho), thu cọc, phát sinh có duyệt, đội và lịch giao/lắp chống trùng,
// nghiệm thu, bảo hành, quyết toán cọc + công nợ, hủy đơn, báo cáo.
import {
  billableQty,
  canAdvanceItem,
  depositRequired,
  dueAtFrom,
  findConflict,
  formatMoney,
  inWarranty,
  itemAcceptable,
  itemSchedulable,
  nextQuoteVersion,
  orderBalance,
  orderProgressPct,
  projectProfit,
  quoteEditable,
  quoteLineTotal,
  quoteTotals,
  settlementOf,
  teamOnTime,
  valueOf,
  warrantyUntil,
  type ItemStatus,
  type QuoteInput,
  type QuoteStatus,
  type SupplyKind,
} from '@furniture/shared';
import type { z } from 'zod';
import type {
  AcceptanceInput,
  ChangeOrderInput,
  JobInput,
  MeasurementInput,
  OrderCancelInput,
  OrderCreateInput,
  OrderItemAdvanceInput,
  OrderPaymentInput,
  PhotoInput,
  TeamInput,
  WarrantyClaimInput,
  WarrantyResolveInput,
} from '@furniture/shared';
import type { Row } from '../db/database.ts';
import { permOrApproval, requirePerm, type Actor, type AppContext } from '../core/context.ts';
import { AppError, badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { addLedger, addSupplierLedger } from './partners.ts';
import { requireOpenShift } from './shifts.ts';
import { allowNegativeStock, defaultWarehouseId, getBalance, postMovement } from './stock.ts';

/** Điền tham số vào câu thông báo (khóa dịch giữ dạng {tên}, máy chủ dịch theo mẫu). */
const fmt = (m: string, p: Record<string, unknown>) => m.replace(/\{(\w+)\}/g, (_, k: string) => String(p[k]));
const code = (ctx: AppContext, prefix: string) => `${prefix}${String(ctx.nextCounter(prefix)).padStart(5, '0')}`;

function projectRow(ctx: AppContext, projectId: string): Row {
  const r = ctx.db.get<Row>('SELECT pr.*, c.name AS customer_name, c.payment_term_days FROM projects pr JOIN customers c ON c.id = pr.customer_id WHERE pr.id = ? AND pr.store_id = ?', projectId, ctx.storeId());
  if (!r) throw notFound('Công trình');
  return r;
}

// ======================================================================
// Đo đạc + ảnh (BR-30)
// ======================================================================
function measurementDto(r: Row) {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    area: r.area as string,
    itemName: r.item_name as string,
    widthMm: r.width_mm as number,
    heightMm: r.height_mm as number,
    depthMm: r.depth_mm as number,
    qtyMilli: r.qty_milli as number,
    model: r.model as string | null,
    material: r.material as string | null,
    color: r.color as string | null,
    note: r.note as string | null,
    measuredAt: r.measured_at as number,
    createdBy: r.created_by_name as string,
    photoCount: (r.photo_count ?? 0) as number,
  };
}

export function listMeasurements(ctx: AppContext, projectId: string) {
  projectRow(ctx, projectId);
  return ctx.db
    .all<Row>(
      `SELECT m.*, u.full_name AS created_by_name, (SELECT COUNT(*) FROM fu_photos f WHERE f.measurement_id = m.id) AS photo_count
       FROM fu_measurements m JOIN users u ON u.id = m.created_by WHERE m.project_id = ? AND m.deleted_at IS NULL ORDER BY m.area, m.created_at`,
      projectId,
    )
    .map(measurementDto);
}

export function saveMeasurement(ctx: AppContext, actor: Actor, projectId: string, id: string | null, input: z.infer<typeof MeasurementInput>): string {
  requirePerm(actor, 'quotes.write');
  return ctx.db.tx(() => {
    projectRow(ctx, projectId);
    if (!id) {
      id = uuidv7();
      ctx.db.run(
        `INSERT INTO fu_measurements(id, store_id, project_id, area, item_name, width_mm, height_mm, depth_mm, qty_milli, model, material, color, note, measured_at, created_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        ctx.storeId(),
        projectId,
        input.area,
        input.itemName,
        input.widthMm,
        input.heightMm,
        input.depthMm,
        input.qtyMilli,
        input.model ?? null,
        input.material ?? null,
        input.color ?? null,
        input.note ?? null,
        input.measuredAt,
        actor.userId,
        ctx.now(),
      );
    } else {
      const r = ctx.db.run(
        `UPDATE fu_measurements SET area = ?, item_name = ?, width_mm = ?, height_mm = ?, depth_mm = ?, qty_milli = ?, model = ?, material = ?, color = ?, note = ?, measured_at = ?
         WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
        input.area,
        input.itemName,
        input.widthMm,
        input.heightMm,
        input.depthMm,
        input.qtyMilli,
        input.model ?? null,
        input.material ?? null,
        input.color ?? null,
        input.note ?? null,
        input.measuredAt,
        id,
        projectId,
      );
      if (!r.changes) throw notFound('Số đo');
    }
    ctx.audit(actor, 'measurement.save', 'project', projectId, { id, area: input.area, item: input.itemName, w: input.widthMm, h: input.heightMm, d: input.depthMm });
    return id;
  });
}

export function deleteMeasurement(ctx: AppContext, actor: Actor, projectId: string, id: string): void {
  requirePerm(actor, 'quotes.write');
  ctx.db.tx(() => {
    const r = ctx.db.run('UPDATE fu_measurements SET deleted_at = ? WHERE id = ? AND project_id = ? AND deleted_at IS NULL', ctx.now(), id, projectId);
    if (!r.changes) throw notFound('Số đo');
    ctx.audit(actor, 'measurement.delete', 'project', projectId, { id });
  });
}

const MAX_PHOTO_BYTES = 1_500_000;

export function addPhoto(ctx: AppContext, actor: Actor, projectId: string, input: z.infer<typeof PhotoInput>): string {
  requirePerm(actor, 'quotes.write');
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(input.dataUrl);
  if (!m) throw badRequest('Ảnh không hợp lệ');
  const data = Buffer.from(m[2]!, 'base64');
  if (!data.length || data.length > MAX_PHOTO_BYTES) throw badRequest('Ảnh quá lớn (tối đa 1,5 MB)');
  return ctx.db.tx(() => {
    projectRow(ctx, projectId);
    if (input.measurementId && !ctx.db.get('SELECT 1 FROM fu_measurements WHERE id = ? AND project_id = ?', input.measurementId, projectId)) throw badRequest('Số đo không thuộc công trình này');
    const id = uuidv7();
    ctx.db.run(
      'INSERT INTO fu_photos(id, store_id, project_id, measurement_id, mime, data, caption, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      id,
      ctx.storeId(),
      projectId,
      input.measurementId ?? null,
      m[1]!,
      data,
      input.caption ?? null,
      actor.userId,
      ctx.now(),
    );
    ctx.audit(actor, 'photo.add', 'project', projectId, { id, bytes: data.length });
    return id;
  });
}

export function listPhotos(ctx: AppContext, projectId: string) {
  return ctx.db
    .all<Row>('SELECT id, measurement_id, caption, created_at, length(data) AS bytes FROM fu_photos WHERE project_id = ? AND store_id = ? ORDER BY created_at', projectId, ctx.storeId())
    .map((r) => ({ id: r.id as string, measurementId: r.measurement_id as string | null, caption: r.caption as string | null, createdAt: r.created_at as number, bytes: r.bytes as number }));
}

export function getPhoto(ctx: AppContext, id: string): { mime: string; data: Buffer } {
  const r = ctx.db.get<Row>('SELECT mime, data FROM fu_photos WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!r) throw notFound('Ảnh');
  return { mime: r.mime as string, data: Buffer.from(r.data as Uint8Array) };
}

export function deletePhoto(ctx: AppContext, actor: Actor, id: string): void {
  requirePerm(actor, 'quotes.write');
  ctx.db.tx(() => {
    const r = ctx.db.get<Row>('SELECT project_id FROM fu_photos WHERE id = ? AND store_id = ?', id, ctx.storeId());
    if (!r) throw notFound('Ảnh');
    ctx.db.run('DELETE FROM fu_photos WHERE id = ?', id);
    ctx.audit(actor, 'photo.delete', 'project', r.project_id as string, { id });
  });
}

// ======================================================================
// Báo giá phiên bản (BR-31 .. BR-35)
// ======================================================================
function quoteItemDto(r: Row) {
  return {
    id: r.id as string,
    position: r.position as number,
    name: r.name as string,
    productId: r.product_id as string | null,
    area: r.area as string | null,
    model: r.model as string | null,
    material: r.material as string | null,
    color: r.color as string | null,
    widthMm: r.width_mm as number,
    heightMm: r.height_mm as number,
    depthMm: r.depth_mm as number,
    qtyMilli: r.qty_milli as number,
    priceBasis: r.price_basis as 'unit' | 'm2' | 'm',
    billableMilli: r.billable_milli as number,
    unitName: r.unit_name as string,
    unitPriceMinor: r.unit_price_minor as number,
    unitCostMinor: r.unit_cost_minor as number,
    lineTotalMinor: r.line_total_minor as number,
    supplyKind: r.supply_kind as SupplyKind,
    needsInstall: !!r.needs_install,
    warrantyMonths: r.warranty_months as number,
    note: r.note as string | null,
  };
}

function quoteDto(r: Row) {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    projectName: r.project_name as string,
    customerName: r.customer_name as string,
    code: r.code as string,
    versionNo: r.version_no as number,
    status: r.status as QuoteStatus,
    designStatus: r.design_status as 'pending' | 'approved' | 'rejected',
    designNote: r.design_note as string | null,
    subtotalMinor: r.subtotal_minor as number,
    discountMinor: r.discount_minor as number,
    totalMinor: r.total_minor as number,
    costMinor: r.cost_minor as number,
    depositRequiredMinor: r.deposit_required_minor as number,
    validUntil: r.valid_until as number | null,
    note: r.note as string | null,
    decisionNote: r.decision_note as string | null,
    createdBy: r.created_by_name as string,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
    decidedBy: r.decided_by_name as string | null,
    decidedAt: r.decided_at as number | null,
    orderId: r.order_id as string | null,
  };
}

const QUOTE_SELECT = `SELECT q.*, pr.name AS project_name, c.name AS customer_name, u.full_name AS created_by_name, d.full_name AS decided_by_name,
  (SELECT id FROM fu_orders o WHERE o.quote_id = q.id) AS order_id
  FROM fu_quotes q JOIN projects pr ON pr.id = q.project_id JOIN customers c ON c.id = pr.customer_id
  JOIN users u ON u.id = q.created_by LEFT JOIN users d ON d.id = q.decided_by`;

export function listQuotes(ctx: AppContext, opts: { projectId?: string; status?: string } = {}) {
  const where = ['q.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  if (opts.projectId) {
    where.push('q.project_id = ?');
    params.push(opts.projectId);
  }
  if (opts.status) {
    where.push('q.status = ?');
    params.push(opts.status);
  }
  return ctx.db.all<Row>(`${QUOTE_SELECT} WHERE ${where.join(' AND ')} ORDER BY q.created_at DESC LIMIT 500`, ...params).map(quoteDto);
}

export function getQuote(ctx: AppContext, id: string) {
  const r = ctx.db.get<Row>(`${QUOTE_SELECT} WHERE q.id = ? AND q.store_id = ?`, id, ctx.storeId());
  if (!r) throw notFound('Báo giá');
  const items = ctx.db.all<Row>('SELECT * FROM fu_quote_items WHERE quote_id = ? ORDER BY position', id).map(quoteItemDto);
  return { ...quoteDto(r), items };
}

function writeQuoteItems(ctx: AppContext, quoteId: string, input: QuoteInput) {
  ctx.db.run('DELETE FROM fu_quote_items WHERE quote_id = ?', quoteId);
  input.items.forEach((it, i) => {
    if (it.priceBasis !== 'unit' && it.widthMm <= 0) throw badRequest(fmt('Dòng {n}: cần nhập chiều rộng để tính theo m² / mét dài', { n: i + 1 }));
    if (it.priceBasis === 'm2' && it.heightMm <= 0) throw badRequest(fmt('Dòng {n}: cần nhập chiều cao để tính theo m²', { n: i + 1 }));
    if (it.productId && !ctx.db.get('SELECT 1 FROM products WHERE id = ? AND store_id = ?', it.productId, ctx.storeId())) throw badRequest('Sản phẩm không tồn tại');
    const billable = billableQty(it.priceBasis, it.widthMm, it.heightMm, it.qtyMilli);
    ctx.db.run(
      `INSERT INTO fu_quote_items(id, quote_id, position, name, product_id, area, model, material, color, width_mm, height_mm, depth_mm, qty_milli, price_basis, billable_milli,
        unit_name, unit_price_minor, unit_cost_minor, line_total_minor, supply_kind, needs_install, warranty_months, note)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      uuidv7(),
      quoteId,
      i + 1,
      it.name,
      it.productId ?? null,
      it.area ?? null,
      it.model ?? null,
      it.material ?? null,
      it.color ?? null,
      it.widthMm,
      it.heightMm,
      it.depthMm,
      it.qtyMilli,
      it.priceBasis,
      billable,
      it.unitName,
      it.unitPriceMinor,
      it.unitCostMinor,
      quoteLineTotal({ basis: it.priceBasis, widthMm: it.widthMm, heightMm: it.heightMm, qtyMilli: it.qtyMilli, unitPriceMinor: it.unitPriceMinor }),
      it.supplyKind,
      it.needsInstall,
      it.warrantyMonths,
      it.note ?? null,
    );
  });
  const totals = quoteTotals(
    input.items.map((it) => ({ basis: it.priceBasis, widthMm: it.widthMm, heightMm: it.heightMm, qtyMilli: it.qtyMilli, unitPriceMinor: it.unitPriceMinor, unitCostMinor: it.unitCostMinor })),
    input.discountMinor,
  );
  if (input.discountMinor > totals.subtotalMinor) throw badRequest('Chiết khấu lớn hơn tổng tiền báo giá');
  const dep = depositRequired(totals.totalMinor, ctx.getSetting<number>('depositPctBp', 3000));
  return { ...totals, depositRequiredMinor: dep };
}

/** Tạo phiên bản báo giá mới; các phiên bản còn hiệu lực trước đó chuyển "đã thay thế" (BR-33). */
export function createQuote(ctx: AppContext, actor: Actor, projectId: string, input: QuoteInput): string {
  requirePerm(actor, 'quotes.write');
  return ctx.db.tx(() => {
    const pr = projectRow(ctx, projectId);
    if (pr.status !== 'active') throw badRequest('Công trình đã đóng');
    if (ctx.db.get("SELECT 1 FROM fu_orders WHERE project_id = ? AND status = 'open'", projectId)) {
      throw conflict('ORDER_EXISTS', 'Công trình đang có đơn đặt từ báo giá đã chốt; thay đổi sau khi chốt ghi bằng phát sinh có duyệt');
    }
    const versions = ctx.db.all<Row>('SELECT version_no FROM fu_quotes WHERE project_id = ?', projectId).map((r) => r.version_no as number);
    const id = uuidv7();
    const now = ctx.now();
    const no = nextQuoteVersion(versions);
    ctx.db.run(
      `UPDATE fu_quotes SET status = 'superseded', updated_at = ?, updated_by = ? WHERE project_id = ? AND status IN ('draft','sent','approved')
       AND id NOT IN (SELECT quote_id FROM fu_orders)`,
      now,
      actor.userId,
      projectId,
    );
    ctx.db.run(
      `INSERT INTO fu_quotes(id, store_id, project_id, code, version_no, status, design_status, design_note, valid_until, note, created_by, created_at, updated_by, updated_at)
       VALUES (?,?,?,?,?, 'draft', 'pending', ?,?,?,?,?,?,?)`,
      id,
      ctx.storeId(),
      projectId,
      code(ctx, 'BG'),
      no,
      input.designNote ?? null,
      input.validUntil ?? null,
      input.note ?? null,
      actor.userId,
      now,
      actor.userId,
      now,
    );
    const t = writeQuoteItems(ctx, id, input);
    ctx.db.run(
      'UPDATE fu_quotes SET subtotal_minor = ?, discount_minor = ?, total_minor = ?, cost_minor = ?, deposit_required_minor = ? WHERE id = ?',
      t.subtotalMinor,
      t.discountMinor,
      t.totalMinor,
      t.costMinor,
      t.depositRequiredMinor,
      id,
    );
    ctx.audit(actor, 'quote.create', 'quote', id, { projectId, version: no, total: t.totalMinor });
    return id;
  });
}

/** Sửa báo giá: chỉ khi đang soạn / đã gửi (BR-33). Thiết kế đã duyệt bị đặt lại "chờ duyệt" khi đổi nội dung. */
export function updateQuote(ctx: AppContext, actor: Actor, id: string, input: QuoteInput): void {
  requirePerm(actor, 'quotes.write');
  ctx.db.tx(() => {
    const q = ctx.db.get<Row>('SELECT * FROM fu_quotes WHERE id = ? AND store_id = ?', id, ctx.storeId());
    if (!q) throw notFound('Báo giá');
    if (!quoteEditable(q.status as QuoteStatus)) throw conflict('QUOTE_LOCKED', 'Báo giá đã chốt hoặc đã thay thế, hãy tạo phiên bản mới');
    const t = writeQuoteItems(ctx, id, input);
    ctx.db.run(
      `UPDATE fu_quotes SET subtotal_minor = ?, discount_minor = ?, total_minor = ?, cost_minor = ?, deposit_required_minor = ?, valid_until = ?, note = ?, design_note = ?,
        design_status = CASE WHEN design_status = 'approved' THEN 'pending' ELSE design_status END, updated_by = ?, updated_at = ? WHERE id = ?`,
      t.subtotalMinor,
      t.discountMinor,
      t.totalMinor,
      t.costMinor,
      t.depositRequiredMinor,
      input.validUntil ?? null,
      input.note ?? null,
      input.designNote ?? null,
      actor.userId,
      ctx.now(),
      id,
    );
    ctx.audit(actor, 'quote.update', 'quote', id, { total: t.totalMinor, before: q.total_minor });
  });
}

/** Tạo phiên bản mới chép từ một phiên bản cũ. */
export function copyQuote(ctx: AppContext, actor: Actor, id: string): string {
  const q = getQuote(ctx, id);
  return createQuote(ctx, actor, q.projectId, {
    items: q.items.map((it) => ({
      name: it.name,
      productId: it.productId,
      area: it.area,
      model: it.model,
      material: it.material,
      color: it.color,
      widthMm: it.widthMm,
      heightMm: it.heightMm,
      depthMm: it.depthMm,
      qtyMilli: it.qtyMilli,
      priceBasis: it.priceBasis,
      unitName: it.unitName,
      unitPriceMinor: it.unitPriceMinor,
      unitCostMinor: it.unitCostMinor,
      supplyKind: it.supplyKind,
      needsInstall: it.needsInstall,
      warrantyMonths: it.warrantyMonths,
      note: it.note,
    })),
    discountMinor: q.discountMinor,
    validUntil: q.validUntil,
    designNote: q.designNote,
    note: q.note,
  });
}

function quoteForDecision(ctx: AppContext, id: string): Row {
  const q = ctx.db.get<Row>('SELECT * FROM fu_quotes WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!q) throw notFound('Báo giá');
  return q;
}

export function markQuoteSent(ctx: AppContext, actor: Actor, id: string): void {
  requirePerm(actor, 'quotes.write');
  ctx.db.tx(() => {
    const q = quoteForDecision(ctx, id);
    if (q.status !== 'draft') throw conflict('QUOTE_STATE', 'Chỉ báo giá đang soạn mới chuyển sang đã gửi');
    ctx.db.run("UPDATE fu_quotes SET status = 'sent', updated_by = ?, updated_at = ? WHERE id = ?", actor.userId, ctx.now(), id);
    ctx.audit(actor, 'quote.sent', 'quote', id);
  });
}

/** Duyệt / không duyệt thiết kế (BR-34). Không duyệt phải ghi lý do. */
export function decideDesign(ctx: AppContext, actor: Actor, id: string, approve: boolean, note: string | null | undefined): void {
  requirePerm(actor, 'quotes.write');
  ctx.db.tx(() => {
    const q = quoteForDecision(ctx, id);
    if (!quoteEditable(q.status as QuoteStatus) && q.status !== 'approved') throw conflict('QUOTE_LOCKED', 'Báo giá đã đóng');
    if (!approve && !note?.trim()) throw badRequest('Nhập lý do không duyệt thiết kế');
    if (!approve && ctx.db.get('SELECT 1 FROM fu_orders WHERE quote_id = ?', id)) throw conflict('ORDER_EXISTS', 'Báo giá đã lên đơn');
    ctx.db.run(
      'UPDATE fu_quotes SET design_status = ?, design_note = COALESCE(?, design_note), design_by = ?, design_at = ?, updated_at = ? WHERE id = ?',
      approve ? 'approved' : 'rejected',
      note?.trim() || null,
      actor.userId,
      ctx.now(),
      ctx.now(),
      id,
    );
    ctx.audit(actor, approve ? 'quote.design_approve' : 'quote.design_reject', 'quote', id, { note });
  });
}

/** Khách chốt / từ chối báo giá (BR-35): chốt khi còn hiệu lực; từ chối cần lý do. */
export function decideQuote(ctx: AppContext, actor: Actor, id: string, approve: boolean, note: string | null | undefined): void {
  requirePerm(actor, 'quotes.write');
  ctx.db.tx(() => {
    const q = quoteForDecision(ctx, id);
    if (!quoteEditable(q.status as QuoteStatus)) throw conflict('QUOTE_STATE', 'Báo giá không còn ở trạng thái chờ khách quyết định');
    if (approve && q.valid_until !== null && (q.valid_until as number) < ctx.now()) throw conflict('QUOTE_EXPIRED', 'Báo giá đã hết hiệu lực, hãy tạo phiên bản mới');
    if (!approve && !note?.trim()) throw badRequest('Nhập lý do khách từ chối');
    ctx.db.run(
      'UPDATE fu_quotes SET status = ?, decision_note = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?',
      approve ? 'approved' : 'rejected',
      note?.trim() || null,
      actor.userId,
      ctx.now(),
      ctx.now(),
      id,
    );
    ctx.audit(actor, approve ? 'quote.approve' : 'quote.reject', 'quote', id, { total: q.total_minor, note });
  });
}

// ======================================================================
// Đơn đặt (BR-36 .. BR-38)
// ======================================================================
function orderRow(ctx: AppContext, id: string): Row {
  const o = ctx.db.get<Row>('SELECT * FROM fu_orders WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!o) throw notFound('Đơn nội thất');
  return o;
}
function openOrder(ctx: AppContext, id: string): Row {
  const o = orderRow(ctx, id);
  if (o.status !== 'open') throw conflict('ORDER_CLOSED', 'Đơn đã quyết toán hoặc đã hủy');
  return o;
}

function moneyOf(ctx: AppContext, orderId: string) {
  const o = orderRow(ctx, orderId);
  const pay = ctx.db.get<Row>(
    `SELECT COALESCE(SUM(amount_minor) FILTER (WHERE kind <> 'refund'), 0) AS paid, COALESCE(SUM(amount_minor) FILTER (WHERE kind = 'refund'), 0) AS refunded,
            COALESCE(SUM(amount_minor) FILTER (WHERE kind = 'deposit'), 0) AS deposit
     FROM fu_payments WHERE order_id = ?`,
    orderId,
  )!;
  const ch = ctx.db.get<Row>(
    `SELECT COALESCE(SUM(amount_minor) FILTER (WHERE status = 'approved'), 0) AS approved, COALESCE(SUM(amount_minor) FILTER (WHERE status = 'pending'), 0) AS pending,
            COALESCE(SUM(cost_minor) FILTER (WHERE status = 'approved'), 0) AS cost
     FROM fu_changes WHERE order_id = ?`,
    orderId,
  )!;
  const m = { contractMinor: o.contract_minor as number, approvedChangesMinor: ch.approved as number, paidMinor: pay.paid as number, refundedMinor: pay.refunded as number };
  return { ...m, ...orderBalance(m), pendingChangesMinor: ch.pending as number, changeCostMinor: ch.cost as number, depositPaidMinor: pay.deposit as number, depositRequiredMinor: o.deposit_required_minor as number };
}

/** Lên đơn từ báo giá đã khách chốt và thiết kế đã duyệt (BR-36). Mỗi báo giá chỉ một đơn. */
export function createOrder(ctx: AppContext, actor: Actor, input: z.infer<typeof OrderCreateInput>): string {
  requirePerm(actor, 'orders.manage');
  return ctx.db.tx(() => {
    const q = quoteForDecision(ctx, input.quoteId);
    if (q.status !== 'approved') throw conflict('QUOTE_NOT_APPROVED', 'Báo giá chưa được khách chốt');
    if (q.design_status !== 'approved') throw conflict('DESIGN_NOT_APPROVED', 'Thiết kế chưa được duyệt');
    if (ctx.db.get('SELECT 1 FROM fu_orders WHERE quote_id = ?', q.id)) throw conflict('ORDER_EXISTS', 'Báo giá này đã lên đơn');
    const pr = projectRow(ctx, q.project_id as string);
    const id = uuidv7();
    const now = ctx.now();
    ctx.db.run(
      `INSERT INTO fu_orders(id, store_id, project_id, customer_id, quote_id, code, status, contract_minor, deposit_required_minor, expected_done_at, note, created_by, created_at)
       VALUES (?,?,?,?,?,?, 'open', ?,?,?,?,?,?)`,
      id,
      ctx.storeId(),
      pr.id,
      pr.customer_id,
      q.id,
      code(ctx, 'DH'),
      q.total_minor,
      q.deposit_required_minor,
      input.expectedDoneAt ?? null,
      input.note ?? null,
      actor.userId,
      now,
    );
    const items = ctx.db.all<Row>('SELECT * FROM fu_quote_items WHERE quote_id = ? ORDER BY position', q.id);
    // Chiết khấu báo giá phân bổ theo tỷ lệ thành tiền để tổng hạng mục khớp giá trị hợp đồng
    const sub = q.subtotal_minor as number;
    let allocated = 0;
    items.forEach((it, i) => {
      const share = i === items.length - 1 ? (q.total_minor as number) - allocated : sub > 0 ? Math.round(((it.line_total_minor as number) * (q.total_minor as number)) / sub) : 0;
      allocated += share;
      ctx.db.run(
        `INSERT INTO fu_order_items(id, order_id, position, name, product_id, area, model, material, color, width_mm, height_mm, depth_mm, qty_milli, unit_name, line_total_minor,
          planned_cost_minor, supply_kind, needs_install, status, warranty_months, note, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'waiting', ?,?,?)`,
        uuidv7(),
        id,
        it.position,
        it.name,
        it.product_id,
        it.area,
        it.model,
        it.material,
        it.color,
        it.width_mm,
        it.height_mm,
        it.depth_mm,
        it.qty_milli,
        it.unit_name,
        share,
        valueOf(it.billable_milli as number, it.unit_cost_minor as number),
        it.supply_kind,
        it.needs_install,
        it.warranty_months,
        it.note,
        now,
      );
    });
    ctx.audit(actor, 'order.create', 'fu_order', id, { quoteId: q.id, contract: q.total_minor });
    ctx.outbox('fu_order', id, 'order.created', { orderId: id });
    return id;
  });
}

function orderItemDto(r: Row) {
  return {
    id: r.id as string,
    position: r.position as number,
    name: r.name as string,
    productId: r.product_id as string | null,
    area: r.area as string | null,
    model: r.model as string | null,
    material: r.material as string | null,
    color: r.color as string | null,
    widthMm: r.width_mm as number,
    heightMm: r.height_mm as number,
    depthMm: r.depth_mm as number,
    qtyMilli: r.qty_milli as number,
    unitName: r.unit_name as string,
    lineTotalMinor: r.line_total_minor as number,
    plannedCostMinor: r.planned_cost_minor as number,
    actualCostMinor: r.actual_cost_minor as number | null,
    supplyKind: r.supply_kind as SupplyKind,
    supplierId: r.supplier_id as string | null,
    supplierName: r.supplier_name as string | null,
    needsInstall: !!r.needs_install,
    status: r.status as ItemStatus,
    expectedAt: r.expected_at as number | null,
    warrantyMonths: r.warranty_months as number,
    acceptedAt: r.accepted_at as number | null,
    warrantyUntil: r.warranty_until as number | null,
    note: r.note as string | null,
  };
}

const ORDER_SELECT = `SELECT o.*, pr.name AS project_name, pr.address AS project_address, pr.code AS project_code, c.name AS customer_name, c.phone AS customer_phone,
  q.code AS quote_code, q.version_no, u.full_name AS created_by_name
  FROM fu_orders o JOIN projects pr ON pr.id = o.project_id JOIN customers c ON c.id = o.customer_id JOIN fu_quotes q ON q.id = o.quote_id JOIN users u ON u.id = o.created_by`;

function orderHead(ctx: AppContext, r: Row) {
  const statuses = ctx.db.all<Row>('SELECT status FROM fu_order_items WHERE order_id = ?', r.id).map((x) => x.status as ItemStatus);
  const money = moneyOf(ctx, r.id as string);
  return {
    id: r.id as string,
    code: r.code as string,
    status: r.status as 'open' | 'settled' | 'cancelled',
    projectId: r.project_id as string,
    projectCode: r.project_code as string,
    projectName: r.project_name as string,
    projectAddress: r.project_address as string | null,
    customerId: r.customer_id as string,
    customerName: r.customer_name as string,
    customerPhone: r.customer_phone as string | null,
    quoteId: r.quote_id as string,
    quoteCode: r.quote_code as string,
    quoteVersion: r.version_no as number,
    expectedDoneAt: r.expected_done_at as number | null,
    note: r.note as string | null,
    createdBy: r.created_by_name as string,
    createdAt: r.created_at as number,
    settledAt: r.settled_at as number | null,
    cancelledAt: r.cancelled_at as number | null,
    cancelReason: r.cancel_reason as string | null,
    debtPostedMinor: r.debt_posted_minor as number,
    keptMinor: r.kept_minor as number,
    progressPct: orderProgressPct(statuses),
    itemCount: statuses.filter((s) => s !== 'cancelled').length,
    acceptedCount: statuses.filter((s) => s === 'accepted').length,
    late: r.status === 'open' && r.expected_done_at !== null && (r.expected_done_at as number) < ctx.now(),
    money,
  };
}

export function listOrders(ctx: AppContext, opts: { status?: string; q?: string; projectId?: string } = {}) {
  const where = ['o.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  if (opts.status) {
    where.push('o.status = ?');
    params.push(opts.status);
  }
  if (opts.projectId) {
    where.push('o.project_id = ?');
    params.push(opts.projectId);
  }
  if (opts.q?.trim()) {
    const like = `%${opts.q.trim()}%`;
    where.push('(o.code LIKE ? OR pr.name LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)');
    params.push(like, like, like, like);
  }
  return ctx.db.all<Row>(`${ORDER_SELECT} WHERE ${where.join(' AND ')} ORDER BY o.status, o.created_at DESC LIMIT 300`, ...params).map((r) => orderHead(ctx, r));
}

export function getOrder(ctx: AppContext, id: string) {
  const r = ctx.db.get<Row>(`${ORDER_SELECT} WHERE o.id = ? AND o.store_id = ?`, id, ctx.storeId());
  if (!r) throw notFound('Đơn nội thất');
  const items = ctx.db
    .all<Row>('SELECT i.*, s.name AS supplier_name FROM fu_order_items i LEFT JOIN suppliers s ON s.id = i.supplier_id WHERE i.order_id = ? ORDER BY i.position', id)
    .map(orderItemDto);
  const payments = ctx.db
    .all<Row>('SELECT p.*, u.full_name AS by_name FROM fu_payments p JOIN users u ON u.id = p.created_by WHERE p.order_id = ? ORDER BY p.created_at', id)
    .map((p) => ({ id: p.id, docNo: p.doc_no, kind: p.kind, method: p.method, amountMinor: p.amount_minor, note: p.note, createdBy: p.by_name, createdAt: p.created_at }));
  const changes = ctx.db
    .all<Row>('SELECT ch.*, u.full_name AS by_name, d.full_name AS decided_name FROM fu_changes ch JOIN users u ON u.id = ch.requested_by LEFT JOIN users d ON d.id = ch.decided_by WHERE ch.order_id = ? ORDER BY ch.created_at', id)
    .map((c) => ({
      id: c.id,
      code: c.code,
      description: c.description,
      amountMinor: c.amount_minor,
      costMinor: c.cost_minor,
      status: c.status,
      requestedBy: c.by_name,
      createdAt: c.created_at,
      decidedBy: c.decided_name,
      decidedAt: c.decided_at,
      decisionNote: c.decision_note,
    }));
  const jobs = listJobs(ctx, { orderId: id });
  const acceptances = ctx.db
    .all<Row>('SELECT a.*, u.full_name AS by_name FROM fu_acceptances a JOIN users u ON u.id = a.created_by WHERE a.order_id = ? ORDER BY a.created_at', id)
    .map((a) => ({
      id: a.id,
      code: a.code,
      jobId: a.job_id,
      signerName: a.signer_name,
      signerPhone: a.signer_phone,
      passed: !!a.passed,
      note: a.note,
      createdBy: a.by_name,
      createdAt: a.created_at,
      items: ctx.db
        .all<Row>('SELECT ai.*, i.name FROM fu_acceptance_items ai JOIN fu_order_items i ON i.id = ai.order_item_id WHERE ai.acceptance_id = ? ORDER BY i.position', a.id)
        .map((x) => ({ orderItemId: x.order_item_id, name: x.name, ok: !!x.ok, note: x.note })),
    }));
  const claims = listClaims(ctx, { orderId: id });
  return { ...orderHead(ctx, r), items, payments, changes, jobs, acceptances, claims };
}

/** Cập nhật tiến độ hạng mục (BR-37, BR-38): đặt NCC / sản xuất cần đủ cọc (thiếu cọc phải quản lý duyệt). */
export function advanceItem(
  ctx: AppContext,
  actor: Actor,
  orderId: string,
  itemId: string,
  input: z.infer<typeof OrderItemAdvanceInput>,
  approvalToken: string | null,
): void {
  requirePerm(actor, 'orders.manage');
  ctx.db.tx(() => {
    openOrder(ctx, orderId);
    const it = ctx.db.get<Row>('SELECT * FROM fu_order_items WHERE id = ? AND order_id = ?', itemId, orderId);
    if (!it) throw notFound('Hạng mục');
    const from = it.status as ItemStatus;
    if (!canAdvanceItem(from, input.status, it.supply_kind as SupplyKind)) {
      throw conflict('ITEM_STATE', fmt('Không chuyển được hạng mục từ {from} sang {to}', { from, to: input.status }));
    }
    let approver: string | null = null;
    if (from === 'waiting') {
      const m = moneyOf(ctx, orderId);
      if (m.netPaidMinor < m.depositRequiredMinor) {
        approver = permOrApproval(ctx, actor, 'orders.settle', approvalToken, 'Khách chưa đặt đủ cọc. Cần quản lý duyệt để đặt hàng / sản xuất.');
        if (approver === null) approver = actor.userId;
      }
    }
    let supplierId = (it.supplier_id as string | null) ?? null;
    let actual = (it.actual_cost_minor as number | null) ?? null;
    if (input.status === 'ordered') {
      if (!input.supplierId) throw badRequest('Chọn nhà cung cấp cho hạng mục đặt hàng');
      if (!ctx.db.get('SELECT 1 FROM suppliers WHERE id = ? AND store_id = ?', input.supplierId, ctx.storeId())) throw badRequest('Nhà cung cấp không tồn tại');
      supplierId = input.supplierId;
    }
    if (input.actualCostMinor !== undefined && input.actualCostMinor !== null) actual = input.actualCostMinor;
    if (input.status === 'ready') {
      // Hàng đặt NCC về: ghi công nợ phải trả NCC theo giá nhập thực tế
      if (from === 'ordered' && supplierId && (actual ?? 0) > 0) {
        addSupplierLedger(ctx, actor, supplierId, 'receipt', 'fu_order_item', itemId, actual as number, `${it.name}`);
      }
      // Hàng có sẵn gắn sản phẩm: xuất kho, giá vốn = bình quân
      if (from === 'waiting' && it.supply_kind === 'stock' && it.product_id) {
        const v = ctx.db.get<Row>('SELECT v.id, p.track_inventory FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.product_id = ?', it.product_id)!;
        if (v.track_inventory) {
          const wh = defaultWarehouseId(ctx);
          const bal = getBalance(ctx, wh, v.id as string);
          if (bal.qty < (it.qty_milli as number) && !allowNegativeStock(ctx)) throw conflict('INSUFFICIENT_STOCK', fmt('Không đủ tồn kho cho hạng mục {name}', { name: it.name }));
          const mv = postMovement(ctx, { warehouseId: wh, variantId: v.id as string, type: 'delivery', sourceType: 'fu_order_item', sourceId: itemId, qtyDeltaMilli: -(it.qty_milli as number) });
          if (actual === null) actual = valueOf(it.qty_milli as number, mv.unitCostMinor);
        }
      }
    }
    ctx.db.run(
      'UPDATE fu_order_items SET status = ?, supplier_id = ?, actual_cost_minor = ?, expected_at = COALESCE(?, expected_at), note = COALESCE(?, note), updated_at = ? WHERE id = ?',
      input.status,
      supplierId,
      actual,
      input.expectedAt ?? null,
      input.note ?? null,
      ctx.now(),
      itemId,
    );
    itemEvent(ctx, actor, itemId, from, input.status, input.note ?? null);
    ctx.audit(actor, 'order.item_advance', 'fu_order', orderId, { itemId, from, to: input.status, actual }, approver !== actor.userId ? approver : null);
  });
}

function itemEvent(ctx: AppContext, actor: Actor, itemId: string, from: string, to: string, note: string | null) {
  ctx.db.run('INSERT INTO fu_item_events(id, order_item_id, from_status, to_status, note, created_by, created_at) VALUES (?,?,?,?,?,?,?)', uuidv7(), itemId, from, to, note, actor.userId, ctx.now());
}

// ======================================================================
// Thu cọc / thu tiền / hoàn tiền (BR-39)
// ======================================================================
export function collectOrderPayment(
  ctx: AppContext,
  actor: Actor,
  orderId: string,
  input: z.infer<typeof OrderPaymentInput>,
  idempotencyKey: string,
  approvalToken: string | null,
): { id: string; docNo: string } {
  requirePerm(actor, 'orders.collect');
  return ctx.db.tx(() => {
    const prev = ctx.db.get<Row>('SELECT result_json FROM idempotency_keys WHERE key = ? AND scope = ?', idempotencyKey, 'fu_payment');
    if (prev) return JSON.parse(prev.result_json as string);
    openOrder(ctx, orderId);
    const shift = requireOpenShift(ctx);
    const m = moneyOf(ctx, orderId);
    let approver: string | null = null;
    if (input.kind === 'refund') {
      if (input.amountMinor > m.netPaidMinor) throw badRequest('Số tiền hoàn lớn hơn số khách đã trả');
      if (!input.note?.trim()) throw badRequest('Nhập lý do hoàn tiền');
      approver = permOrApproval(ctx, actor, 'orders.settle', approvalToken, 'Hoàn tiền cho khách cần quản lý duyệt');
    } else if (input.amountMinor > m.remainingMinor) {
      throw badRequest('Số tiền thu lớn hơn số còn phải thu của đơn');
    }
    const id = uuidv7();
    const docNo = ctx.nextDocNo(input.kind === 'refund' ? 'HT' : 'TC');
    ctx.db.run(
      `INSERT INTO fu_payments(id, store_id, order_id, doc_no, kind, method, amount_minor, shift_id, note, approved_by, created_by, created_at, idempotency_key)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      ctx.storeId(),
      orderId,
      docNo,
      input.kind,
      input.method,
      input.amountMinor,
      shift.id,
      input.note ?? null,
      approver,
      actor.userId,
      ctx.now(),
      idempotencyKey,
    );
    ctx.audit(actor, `order.${input.kind}`, 'fu_order', orderId, { amount: input.amountMinor, method: input.method, docNo }, approver);
    ctx.touchTxnTime(ctx.now());
    const result = { id, docNo };
    ctx.db.run('INSERT INTO idempotency_keys(key, scope, result_json, created_at) VALUES (?,?,?,?)', idempotencyKey, 'fu_payment', JSON.stringify(result), ctx.now());
    return result;
  });
}

// ======================================================================
// Phát sinh có duyệt (BR-40)
// ======================================================================
export function createChange(ctx: AppContext, actor: Actor, orderId: string, input: z.infer<typeof ChangeOrderInput>): string {
  requirePerm(actor, 'orders.manage');
  return ctx.db.tx(() => {
    openOrder(ctx, orderId);
    if (input.amountMinor === 0 && input.costMinor === 0) throw badRequest('Phát sinh cần có số tiền hoặc chi phí');
    const id = uuidv7();
    ctx.db.run(
      `INSERT INTO fu_changes(id, store_id, order_id, code, description, amount_minor, cost_minor, status, requested_by, created_at) VALUES (?,?,?,?,?,?,?, 'pending', ?,?)`,
      id,
      ctx.storeId(),
      orderId,
      code(ctx, 'PS'),
      input.description,
      input.amountMinor,
      input.costMinor,
      actor.userId,
      ctx.now(),
    );
    ctx.audit(actor, 'order.change_request', 'fu_order', orderId, { id, amount: input.amountMinor, description: input.description });
    return id;
  });
}

export function decideChange(ctx: AppContext, actor: Actor, changeId: string, approve: boolean, note: string | null | undefined, approvalToken: string | null): void {
  requirePerm(actor, 'orders.manage');
  ctx.db.tx(() => {
    const c = ctx.db.get<Row>('SELECT * FROM fu_changes WHERE id = ? AND store_id = ?', changeId, ctx.storeId());
    if (!c) throw notFound('Phát sinh');
    openOrder(ctx, c.order_id as string);
    if (c.status !== 'pending') throw conflict('CHANGE_DECIDED', 'Phát sinh đã được xử lý');
    if (!approve && !note?.trim()) throw badRequest('Nhập lý do không duyệt');
    const approver = permOrApproval(ctx, actor, 'changes.approve', approvalToken, 'Duyệt phát sinh cần quản lý xác nhận');
    if (approve && (c.amount_minor as number) < 0) {
      const m = moneyOf(ctx, c.order_id as string);
      if (m.totalMinor + (c.amount_minor as number) < 0) throw badRequest('Phát sinh giảm làm giá trị đơn nhỏ hơn 0');
    }
    ctx.db.run(
      'UPDATE fu_changes SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?',
      approve ? 'approved' : 'rejected',
      approver ?? actor.userId,
      ctx.now(),
      note?.trim() || null,
      changeId,
    );
    ctx.audit(actor, approve ? 'order.change_approve' : 'order.change_reject', 'fu_order', c.order_id as string, { changeId, amount: c.amount_minor, note }, approver);
  });
}

// ======================================================================
// Đội giao/lắp + lịch (BR-41, BR-42)
// ======================================================================
export function listTeams(ctx: AppContext) {
  return ctx.db
    .all<Row>('SELECT * FROM fu_teams WHERE store_id = ? ORDER BY active DESC, name', ctx.storeId())
    .map((r) => ({ id: r.id as string, name: r.name as string, leader: r.leader as string | null, phone: r.phone as string | null, members: r.members as string | null, active: !!r.active }));
}

export function saveTeam(ctx: AppContext, actor: Actor, id: string | null, input: z.infer<typeof TeamInput>): string {
  requirePerm(actor, 'install.manage');
  return ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM fu_teams WHERE store_id = ? AND name = ? COLLATE NOCASE AND id <> ?', ctx.storeId(), input.name, id ?? '')) throw conflict('DUPLICATE', 'Tên đội đã tồn tại');
    if (!id) {
      id = uuidv7();
      ctx.db.run('INSERT INTO fu_teams(id, store_id, name, leader, phone, members, active, created_at) VALUES (?,?,?,?,?,?,?,?)', id, ctx.storeId(), input.name, input.leader ?? null, input.phone ?? null, input.members ?? null, input.active, ctx.now());
    } else {
      const r = ctx.db.run('UPDATE fu_teams SET name = ?, leader = ?, phone = ?, members = ?, active = ? WHERE id = ? AND store_id = ?', input.name, input.leader ?? null, input.phone ?? null, input.members ?? null, input.active, id, ctx.storeId());
      if (!r.changes) throw notFound('Đội lắp');
    }
    ctx.audit(actor, 'team.save', 'fu_team', id, input);
    return id;
  });
}

function jobDto(ctx: AppContext, r: Row) {
  return {
    id: r.id as string,
    code: r.code as string,
    orderId: r.order_id as string,
    orderCode: r.order_code as string,
    projectName: r.project_name as string,
    customerName: r.customer_name as string,
    kind: r.kind as 'delivery' | 'install' | 'warranty',
    teamId: r.team_id as string,
    teamName: r.team_name as string,
    startAt: r.start_at as number,
    endAt: r.end_at as number,
    status: r.status as 'planned' | 'done' | 'cancelled',
    address: r.address as string | null,
    costMinor: r.cost_minor as number,
    note: r.note as string | null,
    warrantyClaimId: r.warranty_claim_id as string | null,
    cancelReason: r.cancel_reason as string | null,
    doneAt: r.done_at as number | null,
    items: ctx.db
      .all<Row>('SELECT i.id, i.name, i.status FROM fu_job_items ji JOIN fu_order_items i ON i.id = ji.order_item_id WHERE ji.job_id = ? ORDER BY i.position', r.id)
      .map((x) => ({ id: x.id as string, name: x.name as string, status: x.status as ItemStatus })),
  };
}

const JOB_SELECT = `SELECT j.*, o.code AS order_code, pr.name AS project_name, c.name AS customer_name, t.name AS team_name
  FROM fu_jobs j JOIN fu_orders o ON o.id = j.order_id JOIN projects pr ON pr.id = o.project_id JOIN customers c ON c.id = o.customer_id JOIN fu_teams t ON t.id = j.team_id`;

export function listJobs(ctx: AppContext, opts: { from?: number; to?: number; teamId?: string; status?: string; orderId?: string } = {}) {
  const where = ['j.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  if (opts.from !== undefined && opts.to !== undefined) {
    where.push('j.start_at < ? AND j.end_at > ?');
    params.push(opts.to, opts.from);
  }
  if (opts.teamId) {
    where.push('j.team_id = ?');
    params.push(opts.teamId);
  }
  if (opts.status) {
    where.push('j.status = ?');
    params.push(opts.status);
  }
  if (opts.orderId) {
    where.push('j.order_id = ?');
    params.push(opts.orderId);
  }
  return ctx.db.all<Row>(`${JOB_SELECT} WHERE ${where.join(' AND ')} ORDER BY j.start_at LIMIT 1000`, ...params).map((r) => jobDto(ctx, r));
}

function assertTeamFree(ctx: AppContext, teamId: string, startAt: number, endAt: number, excludeJobId = '') {
  const team = ctx.db.get<Row>('SELECT active FROM fu_teams WHERE id = ? AND store_id = ?', teamId, ctx.storeId());
  if (!team) throw badRequest('Đội lắp không tồn tại');
  if (!team.active) throw badRequest('Đội lắp đã ngừng hoạt động');
  if (endAt <= startAt) throw badRequest('Giờ kết thúc phải sau giờ bắt đầu');
  const others = ctx.db
    .all<Row>("SELECT code, start_at, end_at FROM fu_jobs WHERE team_id = ? AND status = 'planned' AND id <> ? AND start_at < ? AND end_at > ?", teamId, excludeJobId, endAt, startAt)
    .map((r) => ({ code: r.code as string, startAt: r.start_at as number, endAt: r.end_at as number }));
  const hit = findConflict({ startAt, endAt }, others);
  if (hit) throw new AppError(409, 'TEAM_BUSY', fmt('Đội đã có lịch {code} trùng giờ', { code: hit.code }), { code: hit.code, startAt: hit.startAt, endAt: hit.endAt });
}

export function createJob(ctx: AppContext, actor: Actor, input: Omit<z.infer<typeof JobInput>, 'kind'> & { kind: 'delivery' | 'install' | 'warranty'; warrantyClaimId?: string | null }): string {
  requirePerm(actor, input.kind === 'warranty' ? 'warranty.manage' : 'install.manage');
  return ctx.db.tx(() => {
    const o = orderRow(ctx, input.orderId);
    if (input.kind !== 'warranty' && o.status !== 'open') throw conflict('ORDER_CLOSED', 'Đơn đã quyết toán hoặc đã hủy');
    if (o.status === 'cancelled') throw conflict('ORDER_CLOSED', 'Đơn đã hủy');
    assertTeamFree(ctx, input.teamId, input.startAt, input.endAt);
    const ids = [...new Set(input.itemIds)];
    for (const itemId of ids) {
      const it = ctx.db.get<Row>('SELECT status, name FROM fu_order_items WHERE id = ? AND order_id = ?', itemId, input.orderId);
      if (!it) throw badRequest('Hạng mục không thuộc đơn này');
      if (input.kind !== 'warranty') {
        if (!itemSchedulable(input.kind, it.status as ItemStatus)) throw conflict('ITEM_NOT_READY', fmt('Hạng mục {name} chưa sẵn sàng để xếp lịch', { name: it.name }));
        const dup = ctx.db.get<Row>(
          "SELECT j.code FROM fu_job_items ji JOIN fu_jobs j ON j.id = ji.job_id WHERE ji.order_item_id = ? AND j.status = 'planned' AND j.kind = ?",
          itemId,
          input.kind,
        );
        if (dup) throw conflict('ITEM_SCHEDULED', fmt('Hạng mục {name} đã có trong lịch {code}', { name: it.name, code: dup.code }));
      }
    }
    const pr = ctx.db.get<Row>('SELECT address FROM projects WHERE id = ?', o.project_id)!;
    const id = uuidv7();
    ctx.db.run(
      `INSERT INTO fu_jobs(id, store_id, order_id, code, kind, team_id, start_at, end_at, status, address, cost_minor, note, warranty_claim_id, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?, 'planned', ?,?,?,?,?,?)`,
      id,
      ctx.storeId(),
      input.orderId,
      code(ctx, 'LL'),
      input.kind,
      input.teamId,
      input.startAt,
      input.endAt,
      pr.address ?? null,
      input.costMinor,
      input.note ?? null,
      input.warrantyClaimId ?? null,
      actor.userId,
      ctx.now(),
    );
    for (const itemId of ids) ctx.db.run('INSERT INTO fu_job_items(job_id, order_item_id) VALUES (?,?)', id, itemId);
    ctx.audit(actor, 'job.create', 'fu_job', id, { orderId: input.orderId, kind: input.kind, teamId: input.teamId, startAt: input.startAt, endAt: input.endAt });
    return id;
  });
}

export function rescheduleJob(ctx: AppContext, actor: Actor, id: string, input: { teamId: string; startAt: number; endAt: number; reason: string }): void {
  requirePerm(actor, 'install.manage');
  ctx.db.tx(() => {
    const j = ctx.db.get<Row>('SELECT * FROM fu_jobs WHERE id = ? AND store_id = ?', id, ctx.storeId());
    if (!j) throw notFound('Lịch giao/lắp');
    if (j.status !== 'planned') throw conflict('JOB_CLOSED', 'Lịch đã xong hoặc đã hủy');
    assertTeamFree(ctx, input.teamId, input.startAt, input.endAt, id);
    ctx.db.run('UPDATE fu_jobs SET team_id = ?, start_at = ?, end_at = ? WHERE id = ?', input.teamId, input.startAt, input.endAt, id);
    ctx.audit(actor, 'job.reschedule', 'fu_job', id, { from: { teamId: j.team_id, startAt: j.start_at, endAt: j.end_at }, to: input, reason: input.reason });
  });
}

/** Hoàn thành lịch: giao → hạng mục "đã giao"; lắp → "đã lắp". */
export function completeJob(ctx: AppContext, actor: Actor, id: string, input: { costMinor?: number; note?: string | null }): void {
  ctx.db.tx(() => {
    const j = ctx.db.get<Row>('SELECT * FROM fu_jobs WHERE id = ? AND store_id = ?', id, ctx.storeId());
    if (!j) throw notFound('Lịch giao/lắp');
    requirePerm(actor, j.kind === 'warranty' ? 'warranty.manage' : 'install.manage');
    if (j.status !== 'planned') throw conflict('JOB_CLOSED', 'Lịch đã xong hoặc đã hủy');
    const now = ctx.now();
    ctx.db.run(
      "UPDATE fu_jobs SET status = 'done', done_at = ?, done_by = ?, cost_minor = COALESCE(?, cost_minor), note = COALESCE(?, note) WHERE id = ?",
      now,
      actor.userId,
      input.costMinor ?? null,
      input.note ?? null,
      id,
    );
    if (j.kind !== 'warranty') {
      const to: ItemStatus = j.kind === 'delivery' ? 'delivered' : 'installed';
      const items = ctx.db.all<Row>('SELECT i.id, i.status FROM fu_job_items ji JOIN fu_order_items i ON i.id = ji.order_item_id WHERE ji.job_id = ?', id);
      for (const it of items) {
        const from = it.status as ItemStatus;
        if (to === 'delivered' && from !== 'ready') continue;
        if (to === 'installed' && !['ready', 'delivered', 'installed'].includes(from)) continue;
        ctx.db.run('UPDATE fu_order_items SET status = ?, updated_at = ? WHERE id = ?', to, now, it.id);
        itemEvent(ctx, actor, it.id as string, from, to, `${j.code}`);
      }
    }
    ctx.audit(actor, 'job.done', 'fu_job', id, { kind: j.kind, cost: input.costMinor });
  });
}

export function cancelJob(ctx: AppContext, actor: Actor, id: string, reason: string): void {
  ctx.db.tx(() => {
    const j = ctx.db.get<Row>('SELECT * FROM fu_jobs WHERE id = ? AND store_id = ?', id, ctx.storeId());
    if (!j) throw notFound('Lịch giao/lắp');
    requirePerm(actor, j.kind === 'warranty' ? 'warranty.manage' : 'install.manage');
    if (j.status !== 'planned') throw conflict('JOB_CLOSED', 'Lịch đã xong hoặc đã hủy');
    ctx.db.run("UPDATE fu_jobs SET status = 'cancelled', cancel_reason = ? WHERE id = ?", reason, id);
    ctx.audit(actor, 'job.cancel', 'fu_job', id, { reason });
  });
}

// ======================================================================
// Nghiệm thu (BR-43)
// ======================================================================
export function createAcceptance(ctx: AppContext, actor: Actor, orderId: string, input: z.infer<typeof AcceptanceInput>): { id: string; code: string; passed: boolean } {
  requirePerm(actor, 'install.manage');
  return ctx.db.tx(() => {
    openOrder(ctx, orderId);
    if (input.jobId && !ctx.db.get('SELECT 1 FROM fu_jobs WHERE id = ? AND order_id = ?', input.jobId, orderId)) throw badRequest('Lịch không thuộc đơn này');
    const seen = new Set<string>();
    const now = ctx.now();
    const rows: { it: Row; ok: boolean; note: string | null }[] = [];
    for (const x of input.items) {
      if (seen.has(x.orderItemId)) throw badRequest('Hạng mục bị lặp');
      seen.add(x.orderItemId);
      const it = ctx.db.get<Row>('SELECT * FROM fu_order_items WHERE id = ? AND order_id = ?', x.orderItemId, orderId);
      if (!it) throw badRequest('Hạng mục không thuộc đơn này');
      if (!itemAcceptable(it.status as ItemStatus, !!it.needs_install)) throw conflict('ITEM_NOT_INSTALLED', fmt('Hạng mục {name} chưa giao/lắp xong để nghiệm thu', { name: it.name }));
      if (!x.ok && !x.note?.trim()) throw badRequest(fmt('Ghi rõ lỗi của hạng mục {name}', { name: it.name }));
      rows.push({ it, ok: x.ok, note: x.note?.trim() || null });
    }
    const passed = rows.every((r) => r.ok);
    const id = uuidv7();
    const no = code(ctx, 'NT');
    ctx.db.run(
      'INSERT INTO fu_acceptances(id, store_id, order_id, job_id, code, signer_name, signer_phone, passed, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      id,
      ctx.storeId(),
      orderId,
      input.jobId ?? null,
      no,
      input.signerName,
      input.signerPhone ?? null,
      passed,
      input.note ?? null,
      actor.userId,
      now,
    );
    for (const r of rows) {
      ctx.db.run('INSERT INTO fu_acceptance_items(acceptance_id, order_item_id, ok, note) VALUES (?,?,?,?)', id, r.it.id, r.ok, r.note);
      if (r.ok) {
        ctx.db.run(
          "UPDATE fu_order_items SET status = 'accepted', accepted_at = ?, warranty_until = ?, updated_at = ? WHERE id = ?",
          now,
          warrantyUntil(now, r.it.warranty_months as number),
          now,
          r.it.id,
        );
        itemEvent(ctx, actor, r.it.id as string, r.it.status as string, 'accepted', no);
      }
    }
    ctx.audit(actor, 'order.acceptance', 'fu_order', orderId, { id, code: no, passed, items: rows.length });
    return { id, code: no, passed };
  });
}

// ======================================================================
// Bảo hành (BR-44)
// ======================================================================
function claimDto(r: Row) {
  return {
    id: r.id as string,
    code: r.code as string,
    orderId: r.order_id as string,
    orderCode: r.order_code as string,
    orderItemId: r.order_item_id as string,
    itemName: r.item_name as string,
    customerName: r.customer_name as string,
    customerPhone: r.customer_phone as string | null,
    projectName: r.project_name as string,
    issue: r.issue as string,
    reportedAt: r.reported_at as number,
    inWarranty: !!r.in_warranty,
    warrantyUntil: r.warranty_until as number | null,
    status: r.status as 'open' | 'scheduled' | 'fixed' | 'rejected',
    resolution: r.resolution as string | null,
    chargeMinor: r.charge_minor as number,
    costMinor: r.cost_minor as number,
    closedAt: r.closed_at as number | null,
  };
}

const CLAIM_SELECT = `SELECT w.*, o.code AS order_code, i.name AS item_name, i.warranty_until, c.name AS customer_name, c.phone AS customer_phone, pr.name AS project_name
  FROM fu_warranty_claims w JOIN fu_orders o ON o.id = w.order_id JOIN fu_order_items i ON i.id = w.order_item_id
  JOIN customers c ON c.id = o.customer_id JOIN projects pr ON pr.id = o.project_id`;

export function listClaims(ctx: AppContext, opts: { status?: string; orderId?: string; q?: string } = {}) {
  const where = ['w.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  if (opts.status === 'active') where.push("w.status IN ('open','scheduled')");
  else if (opts.status) {
    where.push('w.status = ?');
    params.push(opts.status);
  }
  if (opts.orderId) {
    where.push('w.order_id = ?');
    params.push(opts.orderId);
  }
  if (opts.q?.trim()) {
    const like = `%${opts.q.trim()}%`;
    where.push('(w.code LIKE ? OR o.code LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR i.name LIKE ?)');
    params.push(like, like, like, like, like);
  }
  return ctx.db.all<Row>(`${CLAIM_SELECT} WHERE ${where.join(' AND ')} ORDER BY w.reported_at DESC LIMIT 500`, ...params).map(claimDto);
}

/** Tiếp nhận bảo hành: chỉ cho hạng mục đã nghiệm thu; tự xác định trong hay ngoài hạn. */
export function createClaim(ctx: AppContext, actor: Actor, input: z.infer<typeof WarrantyClaimInput>): { id: string; code: string; inWarranty: boolean } {
  requirePerm(actor, 'warranty.manage');
  return ctx.db.tx(() => {
    const it = ctx.db.get<Row>('SELECT i.*, o.store_id, o.status AS order_status FROM fu_order_items i JOIN fu_orders o ON o.id = i.order_id WHERE i.id = ?', input.orderItemId);
    if (!it || it.store_id !== ctx.storeId()) throw notFound('Hạng mục');
    if (it.status !== 'accepted') throw conflict('ITEM_NOT_ACCEPTED', 'Chỉ tiếp nhận bảo hành cho hạng mục đã nghiệm thu');
    const at = input.reportedAt ?? ctx.now();
    const within = inWarranty(at, it.warranty_until as number | null);
    const id = uuidv7();
    const no = code(ctx, 'PBH');
    ctx.db.run(
      `INSERT INTO fu_warranty_claims(id, store_id, order_id, order_item_id, code, issue, reported_at, in_warranty, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?, 'open', ?,?)`,
      id,
      ctx.storeId(),
      it.order_id,
      it.id,
      no,
      input.issue,
      at,
      within,
      actor.userId,
      ctx.now(),
    );
    ctx.audit(actor, 'warranty.create', 'fu_order', it.order_id as string, { id, code: no, inWarranty: within });
    return { id, code: no, inWarranty: within };
  });
}

/** Xử lý bảo hành: trong hạn không thu phí; ngoài hạn phí sửa ghi công nợ khách của công trình. */
export function resolveClaim(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof WarrantyResolveInput>): void {
  requirePerm(actor, 'warranty.manage');
  ctx.db.tx(() => {
    const w = ctx.db.get<Row>('SELECT w.*, o.customer_id, o.project_id FROM fu_warranty_claims w JOIN fu_orders o ON o.id = w.order_id WHERE w.id = ? AND w.store_id = ?', id, ctx.storeId());
    if (!w) throw notFound('Phiếu bảo hành');
    if (w.status === 'fixed' || w.status === 'rejected') throw conflict('CLAIM_CLOSED', 'Phiếu bảo hành đã đóng');
    if (input.chargeMinor > 0 && w.in_warranty) throw badRequest('Trong hạn bảo hành không thu phí sửa');
    if (input.status === 'rejected' && !input.resolution?.trim()) throw badRequest('Nhập lý do từ chối bảo hành');
    const closing = input.status !== 'scheduled';
    ctx.db.run(
      'UPDATE fu_warranty_claims SET status = ?, resolution = ?, charge_minor = ?, cost_minor = ?, closed_by = ?, closed_at = ? WHERE id = ?',
      input.status,
      input.resolution ?? null,
      input.status === 'fixed' ? input.chargeMinor : 0,
      input.costMinor,
      closing ? actor.userId : null,
      closing ? ctx.now() : null,
      id,
    );
    if (input.status === 'fixed' && input.chargeMinor > 0) {
      addLedger(ctx, actor, w.customer_id as string, 'sale_debt', 'fu_warranty', id, input.chargeMinor, null, `${w.code}`, { projectId: w.project_id as string });
    }
    ctx.audit(actor, 'warranty.resolve', 'fu_order', w.order_id as string, { id, status: input.status, charge: input.chargeMinor, cost: input.costMinor });
  });
}

// ======================================================================
// Quyết toán / hủy đơn (BR-45, BR-46)
// ======================================================================
export function settleOrder(ctx: AppContext, actor: Actor, id: string, note: string | null | undefined, approvalToken: string | null): { debtMinor: number } {
  return ctx.db.tx(() => {
    const approver = permOrApproval(ctx, actor, 'orders.settle', approvalToken, 'Quyết toán đơn cần quản lý duyệt');
    const o = openOrder(ctx, id);
    const notAccepted = ctx.db.get<Row>("SELECT COUNT(*) AS n FROM fu_order_items WHERE order_id = ? AND status NOT IN ('accepted','cancelled')", id)!.n as number;
    if (notAccepted > 0) throw conflict('NOT_ACCEPTED', fmt('Còn {n} hạng mục chưa nghiệm thu', { n: notAccepted }));
    if (ctx.db.get("SELECT 1 FROM fu_changes WHERE order_id = ? AND status = 'pending'", id)) throw conflict('CHANGES_PENDING', 'Còn phát sinh chưa duyệt');
    if (ctx.db.get("SELECT 1 FROM fu_jobs WHERE order_id = ? AND status = 'planned' AND kind <> 'warranty'", id)) throw conflict('JOBS_PLANNED', 'Còn lịch giao/lắp chưa hoàn thành');
    const m = moneyOf(ctx, id);
    const s = settlementOf(m);
    if (s.refundDueMinor > 0) throw conflict('REFUND_REQUIRED', fmt('Khách đã trả thừa {amount}, hãy hoàn tiền trước khi quyết toán', { amount: formatMoney(s.refundDueMinor) }));
    if (s.debtMinor > 0) {
      const term = ctx.db.get<Row>('SELECT payment_term_days FROM customers WHERE id = ?', o.customer_id)!.payment_term_days as number;
      addLedger(ctx, actor, o.customer_id as string, 'sale_debt', 'fu_order', id, s.debtMinor, null, note ?? null, { projectId: o.project_id as string, dueAt: dueAtFrom(ctx.now(), term) });
    }
    ctx.db.run("UPDATE fu_orders SET status = 'settled', settled_at = ?, settled_by = ?, debt_posted_minor = ?, approved_by = ? WHERE id = ?", ctx.now(), actor.userId, s.debtMinor, approver, id);
    ctx.audit(actor, 'order.settle', 'fu_order', id, { total: m.totalMinor, paid: m.netPaidMinor, debt: s.debtMinor, note }, approver);
    ctx.outbox('fu_order', id, 'order.settled', { orderId: id, debtMinor: s.debtMinor });
    return { debtMinor: s.debtMinor };
  });
}

export function cancelOrder(
  ctx: AppContext,
  actor: Actor,
  id: string,
  input: z.infer<typeof OrderCancelInput>,
  idempotencyKey: string,
  approvalToken: string | null,
): { refundMinor: number; keptMinor: number } {
  return ctx.db.tx(() => {
    const prev = ctx.db.get<Row>('SELECT result_json FROM idempotency_keys WHERE key = ? AND scope = ?', idempotencyKey, 'fu_cancel');
    if (prev) return JSON.parse(prev.result_json as string);
    const approver = permOrApproval(ctx, actor, 'orders.settle', approvalToken, 'Hủy đơn nội thất cần quản lý duyệt');
    openOrder(ctx, id);
    const moved = ctx.db.get<Row>("SELECT name FROM fu_order_items WHERE order_id = ? AND status IN ('delivered','installed','accepted') LIMIT 1", id);
    if (moved) throw conflict('ITEMS_DELIVERED', fmt('Hạng mục {name} đã giao/lắp, không hủy cả đơn được; hãy ghi phát sinh giảm rồi quyết toán', { name: moved.name }));
    const m = moneyOf(ctx, id);
    if (input.refundMinor > m.netPaidMinor) throw badRequest('Số tiền hoàn lớn hơn số khách đã trả');
    const kept = m.netPaidMinor - input.refundMinor;
    const now = ctx.now();
    if (input.refundMinor > 0) {
      const shift = requireOpenShift(ctx);
      ctx.db.run(
        `INSERT INTO fu_payments(id, store_id, order_id, doc_no, kind, method, amount_minor, shift_id, note, approved_by, created_by, created_at, idempotency_key)
         VALUES (?,?,?,?, 'refund', ?,?,?,?,?,?,?,?)`,
        uuidv7(),
        ctx.storeId(),
        id,
        ctx.nextDocNo('HT'),
        input.method,
        input.refundMinor,
        shift.id,
        input.reason,
        approver,
        actor.userId,
        now,
        `${idempotencyKey}:refund`,
      );
    }
    ctx.db.run("UPDATE fu_order_items SET status = 'cancelled', updated_at = ? WHERE order_id = ? AND status <> 'cancelled'", now, id);
    ctx.db.run("UPDATE fu_jobs SET status = 'cancelled', cancel_reason = ? WHERE order_id = ? AND status = 'planned'", input.reason, id);
    ctx.db.run("UPDATE fu_changes SET status = 'rejected', decided_by = ?, decided_at = ?, decision_note = ? WHERE order_id = ? AND status = 'pending'", actor.userId, now, input.reason, id);
    ctx.db.run("UPDATE fu_orders SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, kept_minor = ?, approved_by = ? WHERE id = ?", now, actor.userId, input.reason, kept, approver, id);
    ctx.audit(actor, 'order.cancel', 'fu_order', id, { reason: input.reason, refund: input.refundMinor, kept }, approver);
    const result = { refundMinor: input.refundMinor, keptMinor: kept };
    ctx.db.run('INSERT INTO idempotency_keys(key, scope, result_json, created_at) VALUES (?,?,?,?)', idempotencyKey, 'fu_cancel', JSON.stringify(result), now);
    return result;
  });
}

// ======================================================================
// Báo cáo + tổng quan (BR-48)
// ======================================================================
export function progressReport(ctx: AppContext) {
  return listOrders(ctx, { status: 'open' }).map((o) => {
    const next = ctx.db.get<Row>("SELECT code, kind, start_at FROM fu_jobs WHERE order_id = ? AND status = 'planned' ORDER BY start_at LIMIT 1", o.id);
    return {
      code: o.code,
      projectName: o.projectName,
      customerName: o.customerName,
      createdAt: o.createdAt,
      expectedDoneAt: o.expectedDoneAt,
      progressPct: o.progressPct,
      items: o.itemCount,
      accepted: o.acceptedCount,
      late: o.late ? 1 : 0,
      nextJob: next ? `${next.code}` : '',
      nextJobAt: (next?.start_at as number | undefined) ?? null,
      remainingMinor: o.money.remainingMinor,
    };
  });
}

export function projectProfitReport(ctx: AppContext, from: number, to: number) {
  const rows = ctx.db.all<Row>(
    `${ORDER_SELECT} WHERE o.store_id = ? AND o.created_at >= ? AND o.created_at < ? ORDER BY o.created_at`,
    ctx.storeId(),
    from,
    to,
  );
  return rows.map((r) => {
    const m = moneyOf(ctx, r.id as string);
    const cancelled = r.status === 'cancelled';
    const itemCost = cancelled
      ? 0
      : (ctx.db.get<Row>("SELECT COALESCE(SUM(COALESCE(actual_cost_minor, planned_cost_minor)), 0) AS c FROM fu_order_items WHERE order_id = ? AND status <> 'cancelled'", r.id)!.c as number);
    const jobCost = ctx.db.get<Row>("SELECT COALESCE(SUM(cost_minor), 0) AS c FROM fu_jobs WHERE order_id = ? AND status = 'done'", r.id)!.c as number;
    const w = ctx.db.get<Row>("SELECT COALESCE(SUM(cost_minor), 0) AS c, COALESCE(SUM(charge_minor), 0) AS ch FROM fu_warranty_claims WHERE order_id = ? AND status = 'fixed'", r.id)!;
    const revenue = cancelled ? (r.kept_minor as number) : m.totalMinor;
    const changeCost = cancelled ? 0 : m.changeCostMinor;
    return {
      code: r.code as string,
      status: r.status as string,
      projectName: r.project_name as string,
      customerName: r.customer_name as string,
      createdAt: r.created_at as number,
      revenueMinor: revenue,
      itemCostMinor: itemCost,
      jobCostMinor: jobCost,
      changeCostMinor: changeCost,
      warrantyNetMinor: (w.ch as number) - (w.c as number),
      profitMinor: projectProfit({
        revenueMinor: revenue,
        itemCostMinor: itemCost,
        jobCostMinor: jobCost,
        changeCostMinor: changeCost,
        warrantyCostMinor: w.c as number,
        warrantyChargeMinor: w.ch as number,
      }),
      remainingMinor: r.status === 'open' ? m.remainingMinor : 0,
    };
  });
}

export function sampleStockReport(ctx: AppContext) {
  const wh = defaultWarehouseId(ctx);
  return ctx.db
    .all<Row>(
      `SELECT p.sku, p.name, c.name AS category_name, u.name AS unit_name, COALESCE(b.qty_on_hand_milli, 0) AS qty, v.avg_cost_minor, p.updated_at,
         (SELECT MAX(created_at) FROM stock_movements m WHERE m.variant_id = v.id) AS last_move
       FROM products p JOIN product_variants v ON v.product_id = p.id JOIN units u ON u.id = v.base_unit_id
       LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN stock_balances b ON b.variant_id = v.id AND b.warehouse_id = ?
       WHERE p.store_id = ? AND p.is_sample = 1 AND p.active = 1 ORDER BY p.name`,
      wh,
      ctx.storeId(),
    )
    .map((r) => ({
      sku: r.sku as string,
      name: r.name as string,
      categoryName: (r.category_name as string | null) ?? '',
      unitName: r.unit_name as string,
      qtyMilli: r.qty as number,
      avgCostMinor: r.avg_cost_minor as number,
      valueMinor: valueOf(Math.max(0, r.qty as number), r.avg_cost_minor as number),
      lastMoveAt: (r.last_move as number | null) ?? null,
    }));
}

export function teamPerformanceReport(ctx: AppContext, from: number, to: number) {
  return listTeams(ctx).map((t) => {
    const jobs = ctx.db.all<Row>('SELECT id, kind, status, end_at, done_at FROM fu_jobs WHERE team_id = ? AND start_at >= ? AND start_at < ?', t.id, from, to);
    const stat = teamOnTime(jobs.map((j) => ({ status: j.status as 'planned' | 'done' | 'cancelled', endAt: j.end_at as number, doneAt: j.done_at as number | null })));
    const installDone = jobs.filter((j) => j.kind === 'install' && j.status === 'done').map((j) => j.id as string);
    const items = installDone.length
      ? (ctx.db.get<Row>(`SELECT COUNT(DISTINCT order_item_id) AS n FROM fu_job_items WHERE job_id IN (${installDone.map(() => '?').join(',')})`, ...installDone)!.n as number)
      : 0;
    const acc = installDone.length
      ? ctx.db.get<Row>(`SELECT COUNT(*) AS n, COALESCE(SUM(passed), 0) AS ok FROM fu_acceptances WHERE job_id IN (${installDone.map(() => '?').join(',')})`, ...installDone)!
      : { n: 0, ok: 0 };
    const claims = installDone.length
      ? (ctx.db.get<Row>(
          `SELECT COUNT(DISTINCT w.id) AS n FROM fu_warranty_claims w JOIN fu_job_items ji ON ji.order_item_id = w.order_item_id WHERE ji.job_id IN (${installDone.map(() => '?').join(',')})`,
          ...installDone,
        )!.n as number)
      : 0;
    return {
      teamName: t.name,
      jobs: jobs.length,
      done: stat.done,
      cancelled: jobs.filter((j) => j.status === 'cancelled').length,
      onTime: stat.onTime,
      onTimePct: stat.onTimePct,
      itemsInstalled: items,
      acceptances: acc.n as number,
      firstPassPct: (acc.n as number) ? Math.round(((acc.ok as number) * 100) / (acc.n as number)) : 0,
      warrantyClaims: claims,
    };
  });
}

export function furnitureDashboard(ctx: AppContext, dayFrom: number, dayTo: number) {
  const sid = ctx.storeId();
  const n = (sql: string, ...p: any[]) => ctx.db.get<Row>(sql, ...p)!.n as number;
  return {
    quotesPending: n("SELECT COUNT(*) AS n FROM fu_quotes WHERE store_id = ? AND status IN ('draft','sent')", sid),
    ordersOpen: n("SELECT COUNT(*) AS n FROM fu_orders WHERE store_id = ? AND status = 'open'", sid),
    ordersLate: n("SELECT COUNT(*) AS n FROM fu_orders WHERE store_id = ? AND status = 'open' AND expected_done_at IS NOT NULL AND expected_done_at < ?", sid, ctx.now()),
    jobsToday: listJobs(ctx, { from: dayFrom, to: dayTo, status: 'planned' }),
    warrantyOpen: n("SELECT COUNT(*) AS n FROM fu_warranty_claims WHERE store_id = ? AND status IN ('open','scheduled')", sid),
    changesPending: n("SELECT COUNT(*) AS n FROM fu_changes WHERE store_id = ? AND status = 'pending'", sid),
  };
}
