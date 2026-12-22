// SPDX-License-Identifier: GPL-3.0-or-later
// Xuất Excel danh sách đơn hằng ngày, cất cạnh bản sao lưu (tùy chọn trong Sao lưu, mặc định bật).
// File Excel đọc được bằng Excel/Google Sheets mà không cần phần mềm: phòng khi máy hỏng hoặc cần đối chiếu nhanh.
//
// KHUÔN CHUNG cho các app HOLO: phần riêng của từng ngành chỉ là hàm dailyOrderSheets() bên dưới
// (đơn là gì, cột nào). Phần còn lại (lịch xuất, tên file, giữ 5 bản, chép ra thư mục ngoài, tải về) giữ nguyên.
import fs from 'node:fs';
import path from 'node:path';
import { businessDate, ITEM_STATUS_NAMES, SUPPLY_KIND_NAMES, zonedDateToEpoch, type ItemStatus, type SupplyKind } from '@furniture/shared';
import type { AppContext } from '../core/context.ts';
import { badRequest, notFound } from '../core/errors.ts';
import type { Row } from '../db/database.ts';
import { backupDir, externalBackupDir } from './backup.ts';
import { sheetToXlsx } from './io.ts';
import type { Sheet } from './reports.ts';

/** Số file Excel giữ lại (mỗi nơi lưu). */
export const ORDERS_EXCEL_KEEP = 5;
/** Khi máy tắt nhiều ngày, lúc bật lại xuất bù tối đa từng này ngày gần nhất. */
const CATCH_UP_DAYS = ORDERS_EXCEL_KEEP;
const PREFIX = 'DonHang_';
const NAME_RE = /^DonHang_\d{4}-\d{2}-\d{2}\.xlsx$/;

export function ordersExcelEnabled(ctx: AppContext): boolean {
  return ctx.getSetting<boolean>('backupOrdersExcel', true);
}

export function ordersExcelDir(ctx: AppContext): string {
  const d = path.join(backupDir(ctx), 'excel');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const dashed = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
const fileName = (day: string) => `${PREFIX}${dashed(day)}.xlsx`;

/** Ngày kinh doanh (YYYYMMDD) cách hôm nay `back` ngày, theo múi giờ cửa hàng. */
function dayBefore(ctx: AppContext, back: number): string {
  const tz = ctx.tz();
  const today = zonedDateToEpoch(businessDate(ctx.now(), tz), tz);
  // Lùi từng ngày theo giờ cửa hàng (an toàn với giờ mùa hè): lấy giữa trưa ngày trước rồi tính lại ngày.
  return businessDate(today - back * 86400_000 + 12 * 3600_000, tz);
}

/** Khoảng giờ [từ, đến) của một ngày kinh doanh theo múi giờ cửa hàng. */
function dayRange(ctx: AppContext, day: string): [number, number] {
  const tz = ctx.tz();
  const from = zonedDateToEpoch(day, tz);
  return [from, zonedDateToEpoch(businessDate(from + 36 * 3600_000, tz), tz)];
}

const METHOD: Record<string, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Thẻ' };
const methods = (s: unknown) =>
  String(s ?? '')
    .split(', ')
    .filter(Boolean)
    .map((m) => METHOD[m] ?? m)
    .join(', ');

/**
 * PHẦN RIÊNG TỪNG APP: các trang tính cho đơn của một ngày kinh doanh.
 * HOLO Furniture: trang Đơn đặt (đơn từ báo giá đã chốt: lên đơn, quyết toán, hủy hoặc có thu/hoàn tiền trong ngày)
 * + Hạng mục của các đơn đó + Thu tiền đơn (phiếu cọc/thu/hoàn trong ngày) + Báo giá chốt trong ngày,
 * và trang Bán quầy + Chi tiết hàng (hóa đơn bán lẻ trong ngày, cả hóa đơn đã hủy).
 */
export function dailyOrderSheets(ctx: AppContext, day: string): Sheet[] {
  const sid = ctx.storeId();
  const [from, to] = dayRange(ctx, day);
  const inDay = (col: string) => `(${col} >= ${from} AND ${col} < ${to})`;
  const orders = ctx.db.all<Row>(
    `SELECT o.*, q.code AS quote_code, p.code AS project_code, p.name AS project_name, p.address, c.name AS customer_name, c.phone AS customer_phone,
            (SELECT COALESCE(SUM(amount_minor), 0) FROM fu_changes ch WHERE ch.order_id = o.id AND ch.status = 'approved') AS changes_minor,
            (SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount_minor ELSE amount_minor END), 0) FROM fu_payments x WHERE x.order_id = o.id) AS net_paid,
            (SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount_minor ELSE amount_minor END), 0) FROM fu_payments x WHERE x.order_id = o.id AND ${inDay('x.created_at')}) AS day_net
     FROM fu_orders o JOIN fu_quotes q ON q.id = o.quote_id JOIN projects p ON p.id = o.project_id JOIN customers c ON c.id = o.customer_id
     WHERE o.store_id = ? AND (${inDay('o.created_at')} OR ${inDay('o.settled_at')} OR ${inDay('o.cancelled_at')}
       OR EXISTS (SELECT 1 FROM fu_payments x WHERE x.order_id = o.id AND ${inDay('x.created_at')}))
     ORDER BY o.created_at, o.code`,
    sid,
  );
  const ids = orders.map((o) => o.id as string);
  const items = ids.length
    ? ctx.db.all<Row>(
        `SELECT i.*, o.code AS order_code FROM fu_order_items i JOIN fu_orders o ON o.id = i.order_id
         WHERE i.order_id IN (${ids.map(() => '?').join(',')}) ORDER BY o.created_at, o.code, i.position`,
        ...ids,
      )
    : [];
  const pays = ctx.db.all<Row>(
    `SELECT x.doc_no, x.created_at, x.kind, x.method, x.amount_minor, x.note, o.code AS order_code, c.name AS customer_name, u.full_name AS created_by_name
     FROM fu_payments x JOIN fu_orders o ON o.id = x.order_id JOIN customers c ON c.id = o.customer_id JOIN users u ON u.id = x.created_by
     WHERE x.store_id = ? AND ${inDay('x.created_at')} ORDER BY x.created_at`,
    sid,
  );
  const quotes = ctx.db.all<Row>(
    `SELECT q.code, q.version_no, q.decided_at, q.subtotal_minor, q.discount_minor, q.total_minor, q.deposit_required_minor, q.decision_note,
            p.code AS project_code, p.name AS project_name, c.name AS customer_name, u.full_name AS decided_by_name,
            (SELECT o.code FROM fu_orders o WHERE o.quote_id = q.id) AS order_code
     FROM fu_quotes q JOIN projects p ON p.id = q.project_id JOIN customers c ON c.id = p.customer_id LEFT JOIN users u ON u.id = q.decided_by
     WHERE q.store_id = ? AND q.status = 'approved' AND ${inDay('q.decided_at')} ORDER BY q.decided_at`,
    sid,
  );
  const orderStatus: Record<string, string> = { open: 'Đang thực hiện', settled: 'Đã quyết toán', cancelled: 'Đã hủy' };
  const payKind: Record<string, string> = { deposit: 'Thu cọc', payment: 'Thu tiền', refund: 'Hoàn tiền' };
  return [
    {
      title: 'Đơn đặt',
      columns: [
        { key: 'code', header: 'Số đơn' },
        { key: 'createdAt', header: 'Giờ lên đơn', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'quote', header: 'Báo giá' },
        { key: 'project', header: 'Công trình' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'phone', header: 'Điện thoại' },
        { key: 'address', header: 'Địa chỉ' },
        { key: 'contract', header: 'Giá trị hợp đồng', type: 'money' },
        { key: 'changes', header: 'Phát sinh đã duyệt', type: 'money' },
        { key: 'total', header: 'Tổng phải thu', type: 'money' },
        { key: 'deposit', header: 'Cọc yêu cầu', type: 'money' },
        { key: 'paid', header: 'Đã thu', type: 'money' },
        { key: 'remaining', header: 'Còn phải thu', type: 'money' },
        { key: 'dayNet', header: 'Thu trong ngày', type: 'money' },
        { key: 'expected', header: 'Hẹn xong', type: 'date' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: orders.map((o) => {
        const total = (o.contract_minor as number) + (o.changes_minor as number);
        return {
          code: o.code,
          createdAt: o.created_at,
          status: orderStatus[o.status as string] ?? o.status,
          quote: o.quote_code,
          project: `${o.project_code} ${o.project_name}`,
          customer: o.customer_name,
          phone: o.customer_phone ?? '',
          address: o.address ?? '',
          contract: o.contract_minor,
          changes: o.changes_minor,
          total,
          deposit: o.deposit_required_minor,
          paid: o.net_paid,
          remaining: o.status === 'cancelled' ? 0 : total - (o.net_paid as number),
          dayNet: o.day_net,
          expected: o.expected_done_at ?? null,
          note: o.status === 'cancelled' ? o.cancel_reason ?? '' : o.note ?? '',
        };
      }),
    },
    {
      title: 'Hạng mục',
      columns: [
        { key: 'order', header: 'Số đơn' },
        { key: 'name', header: 'Hạng mục' },
        { key: 'area', header: 'Khu vực' },
        { key: 'spec', header: 'Mẫu, vật liệu, màu' },
        { key: 'size', header: 'Kích thước (mm)' },
        { key: 'qty', header: 'Số lượng', type: 'qty' },
        { key: 'unit', header: 'Đơn vị' },
        { key: 'total', header: 'Thành tiền', type: 'money' },
        { key: 'supply', header: 'Nguồn hàng' },
        { key: 'status', header: 'Tiến độ' },
        { key: 'warranty', header: 'Bảo hành (tháng)', type: 'number' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: items.map((i) => ({
        order: i.order_code,
        name: i.name,
        area: i.area ?? '',
        spec: [i.model, i.material, i.color].filter(Boolean).join(', '),
        size: [i.width_mm, i.height_mm, i.depth_mm].some((v) => (v as number) > 0) ? `${i.width_mm} x ${i.height_mm} x ${i.depth_mm}` : '',
        qty: i.qty_milli,
        unit: i.unit_name,
        total: i.line_total_minor,
        supply: SUPPLY_KIND_NAMES[i.supply_kind as SupplyKind] ?? i.supply_kind,
        status: ITEM_STATUS_NAMES[i.status as ItemStatus] ?? i.status,
        warranty: i.warranty_months,
        note: i.note ?? '',
      })),
    },
    {
      title: 'Thu tiền đơn',
      columns: [
        { key: 'docNo', header: 'Số phiếu' },
        { key: 'at', header: 'Giờ', type: 'datetime' },
        { key: 'order', header: 'Số đơn' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'kind', header: 'Loại' },
        { key: 'method', header: 'Hình thức' },
        { key: 'amount', header: 'Số tiền', type: 'money' },
        { key: 'by', header: 'Người lập' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: pays.map((x) => ({
        docNo: x.doc_no,
        at: x.created_at,
        order: x.order_code,
        customer: x.customer_name,
        kind: payKind[x.kind as string] ?? x.kind,
        method: METHOD[x.method as string] ?? x.method,
        amount: x.kind === 'refund' ? -(x.amount_minor as number) : x.amount_minor,
        by: x.created_by_name,
        note: x.note ?? '',
      })),
    },
    {
      title: 'Báo giá chốt',
      columns: [
        { key: 'code', header: 'Số báo giá' },
        { key: 'version', header: 'Phiên bản', type: 'number' },
        { key: 'decidedAt', header: 'Giờ chốt', type: 'datetime' },
        { key: 'project', header: 'Công trình' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'subtotal', header: 'Tiền hàng', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Tổng tiền', type: 'money' },
        { key: 'deposit', header: 'Cọc yêu cầu', type: 'money' },
        { key: 'order', header: 'Số đơn' },
        { key: 'by', header: 'Người ghi nhận' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: quotes.map((q) => ({
        code: q.code,
        version: q.version_no,
        decidedAt: q.decided_at,
        project: `${q.project_code} ${q.project_name}`,
        customer: q.customer_name,
        subtotal: q.subtotal_minor,
        discount: q.discount_minor,
        total: q.total_minor,
        deposit: q.deposit_required_minor,
        order: q.order_code ?? '',
        by: q.decided_by_name ?? '',
        note: q.decision_note ?? '',
      })),
    },
    ...counterSheets(ctx, day),
  ];
}

/** Hóa đơn bán lẻ tại quầy trong ngày (khuôn POS). */
function counterSheets(ctx: AppContext, day: string): Sheet[] {
  const sid = ctx.storeId();
  const sales = ctx.db.all<Row>(
    `SELECT s.id, s.invoice_no, s.sold_at, s.status, s.customer_name_snapshot, u.full_name AS cashier_name,
            s.gross_minor, s.discount_minor, s.total_minor, s.paid_minor, s.debt_minor, s.note, s.void_reason,
            (SELECT GROUP_CONCAT(p.method, ', ') FROM payments p WHERE p.sale_id = s.id AND p.kind = 'payment') AS methods
     FROM sales s JOIN users u ON u.id = s.cashier_id
     WHERE s.store_id = ? AND s.business_date = ? ORDER BY s.sold_at`,
    sid,
    day,
  );
  const items = ctx.db.all<Row>(
    `SELECT s.invoice_no, i.sku_snapshot, i.name_snapshot, i.unit_name_snapshot, i.qty_milli, i.unit_price_minor,
            i.discount_minor + i.allocated_order_discount_minor AS discount_minor, i.line_total_minor, s.status
     FROM sale_items i JOIN sales s ON s.id = i.sale_id
     WHERE s.store_id = ? AND s.business_date = ? ORDER BY s.sold_at, i.sort_order`,
    sid,
    day,
  );
  const saleStatus = (s: unknown) => (s === 'voided' ? 'Đã hủy' : 'Hoàn tất');
  return [
    {
      title: 'Bán quầy',
      columns: [
        { key: 'invoiceNo', header: 'Số phiếu' },
        { key: 'soldAt', header: 'Giờ bán', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'cashier', header: 'Thu ngân' },
        { key: 'gross', header: 'Tiền hàng', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Tổng tiền', type: 'money' },
        { key: 'paid', header: 'Đã trả', type: 'money' },
        { key: 'debt', header: 'Ghi nợ', type: 'money' },
        { key: 'methods', header: 'Hình thức' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: sales.map((o) => ({
        invoiceNo: o.invoice_no,
        soldAt: o.sold_at,
        status: saleStatus(o.status),
        customer: o.customer_name_snapshot ?? '',
        cashier: o.cashier_name,
        gross: o.gross_minor,
        discount: o.discount_minor,
        total: o.total_minor,
        paid: o.paid_minor,
        debt: o.debt_minor,
        methods: methods(o.methods),
        note: o.status === 'voided' ? o.void_reason ?? '' : o.note ?? '',
      })),
    },
    {
      title: 'Chi tiết hàng',
      columns: [
        { key: 'invoiceNo', header: 'Số phiếu' },
        { key: 'sku', header: 'Mã hàng' },
        { key: 'name', header: 'Tên hàng' },
        { key: 'unit', header: 'Đơn vị' },
        { key: 'qty', header: 'Số lượng', type: 'qty' },
        { key: 'price', header: 'Đơn giá', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Thành tiền', type: 'money' },
        { key: 'status', header: 'Trạng thái' },
      ],
      rows: items.map((i) => ({
        invoiceNo: i.invoice_no,
        sku: i.sku_snapshot,
        name: i.name_snapshot,
        unit: i.unit_name_snapshot,
        qty: i.qty_milli,
        price: i.unit_price_minor,
        discount: i.discount_minor,
        total: i.line_total_minor,
        status: saleStatus(i.status),
      })),
    },
  ];
}


function prune(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(ORDERS_EXCEL_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Ghi file Excel của một ngày (ghi đè nếu đã có). Ngày không có đơn thì không tạo file. Trả tên file hoặc null. */
export async function exportOrdersExcel(ctx: AppContext, day: string): Promise<string | null> {
  const sheets = dailyOrderSheets(ctx, day);
  if (sheets.every((s) => s.rows.length === 0)) return null;
  const name = fileName(day);
  const buf = await sheetToXlsx(ctx, sheets);
  const dir = ordersExcelDir(ctx);
  fs.writeFileSync(path.join(dir, name), buf);
  prune(dir);
  const ext = externalBackupDir(ctx);
  if (ext) {
    try {
      const extDir = path.join(ext, 'excel');
      fs.mkdirSync(extDir, { recursive: true });
      fs.copyFileSync(path.join(dir, name), path.join(extDir, name));
      prune(extDir);
    } catch (e) {
      ctx.setMeta('last_orders_excel_error', (e as Error).message);
    }
  }
  return name;
}

/**
 * Gọi định kỳ (cùng nhịp sao lưu hằng ngày). Xuất các ngày đã kết thúc chưa xuất, tối đa CATCH_UP_DAYS ngày gần nhất.
 * Ngày hôm nay chưa xuất vì còn đang bán.
 */
export async function runDailyOrdersExcel(ctx: AppContext): Promise<string[]> {
  if (!ordersExcelEnabled(ctx)) return [];
  const yesterday = dayBefore(ctx, 1);
  const last = ctx.getMeta('orders_excel_last_day') ?? '';
  if (last >= yesterday) return [];
  const done: string[] = [];
  for (let back = CATCH_UP_DAYS; back >= 1; back--) {
    const day = dayBefore(ctx, back);
    if (day <= last) continue;
    const name = await exportOrdersExcel(ctx, day);
    if (name) done.push(name);
  }
  ctx.setMeta('orders_excel_last_day', yesterday);
  return done;
}

export function listOrdersExcel(ctx: AppContext) {
  const dir = ordersExcelDir(ctx);
  return fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, createdAt: st.mtimeMs };
    });
}

export function readOrdersExcel(ctx: AppContext, name: string): Buffer {
  if (!NAME_RE.test(name)) throw badRequest('Tên file không hợp lệ');
  const f = path.join(ordersExcelDir(ctx), name);
  if (!fs.existsSync(f)) throw notFound('File');
  return fs.readFileSync(f);
}
