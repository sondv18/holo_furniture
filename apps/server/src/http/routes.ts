// SPDX-License-Identifier: GPL-3.0-or-later
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  AdjustmentInput,
  ApproveInput,
  CategoryInput,
  ChangePasswordInput,
  CheckoutInput,
  CountCreateInput,
  CountItemsInput,
  CustomerInput,
  DebtPaymentInput,
  DraftAddItemInput,
  DraftCreateInput,
  DraftItemPatchInput,
  DraftPatchInput,
  LoginInput,
  ProductInput,
  ReceiptInput,
  SetupInput,
  ShiftCloseInput,
  ShiftOpenInput,
  StoreSettingsInput,
  SupplierInput,
  UnitInput,
  UserInput,
  VoidInput,
  ProjectInput,
  VehicleInput,
  DriverInput,
  DeliveryCreateInput,
  DeliveryConfirmInput,
  DeliveryCancelInput,
  ReturnInput,
  SupplierPaymentInput,
  SupplierOpeningInput,
  MeasurementInput,
  PhotoInput,
  QuoteInput,
  QuoteDecisionInput,
  QuoteRejectInput,
  OrderCreateInput,
  OrderItemAdvanceInput,
  OrderPaymentInput,
  ChangeOrderInput,
  ChangeDecisionInput,
  TeamInput,
  JobInput,
  JobDoneInput,
  JobCancelInput,
  AcceptanceInput,
  WarrantyClaimInput,
  WarrantyResolveInput,
  OrderSettleInput,
  OrderCancelInput,
  businessDate,
  startOfBusinessDay,
  zonedDateToEpoch,
  type Permission,
  buildVietQr,
  translate,
  translateMessage,
  type Lang,
} from '@furniture/shared';
import type { Actor, AppContext } from '../core/context.ts';
import { requirePerm } from '../core/context.ts';
import { AppError, badRequest, forbidden } from '../core/errors.ts';
import { safeEqual } from '../core/security.ts';
import { SESSION_COOKIE, reqLang } from './app.ts';
import * as auth from '../application/auth.ts';
import { resetTopPassword, topAccounts } from '../application/recovery.ts';
import * as catalog from '../application/catalog.ts';
import * as partners from '../application/partners.ts';
import * as inventory from '../application/inventory.ts';
import * as shifts from '../application/shifts.ts';
import * as sales from '../application/sales.ts';
import * as reports from '../application/reports.ts';
import * as settings from '../application/settings.ts';
import * as backup from '../application/backup.ts';
import * as ordersExcel from '../application/ordersExcel.ts';
import * as io from '../application/io.ts';
import * as bu from '../application/building.ts';
import * as fu from '../application/furniture.ts';
import { writeLauncherConfig, checkForUpdate, diagnostics } from '../application/system.ts';
import { EXIT_INSTALL_UPDATE, prepareInstall, startUpdate, updateState } from '../application/selfUpdate.ts';
import { createLabelJob, LabelJobInput, renderLabelJob, LABEL_PRINT_JS } from '../application/labels.ts';

const DISCOUNT_LIMITS = z.object({
  admin: z.object({ lineBp: z.number().int().min(0).max(10000).nullable(), orderBp: z.number().int().min(0).max(10000).nullable(), maxOrderMinor: z.number().int().min(0).nullable() }),
  manager: z.object({ lineBp: z.number().int().min(0).max(10000).nullable(), orderBp: z.number().int().min(0).max(10000).nullable(), maxOrderMinor: z.number().int().min(0).nullable() }),
  cashier: z.object({ lineBp: z.number().int().min(0).max(10000).nullable(), orderBp: z.number().int().min(0).max(10000).nullable(), maxOrderMinor: z.number().int().min(0).nullable() }),
});

function nextDay(d: string): string {
  const s = d.replace(/-/g, '');
  const t = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)) + 1));
  return `${t.getUTCFullYear()}${String(t.getUTCMonth() + 1).padStart(2, '0')}${String(t.getUTCDate()).padStart(2, '0')}`;
}

export async function registerRoutes(app: FastifyInstance, ctx: AppContext, opts: { port: number }): Promise<void> {
  /** Đóng máy chủ sau khi trả lời xong; launcher đọc mã thoát để biết việc tiếp theo. */
  const exitSoon = (code: number) => {
    if (ctx.opts.exit) return ctx.opts.exit(code);
    setTimeout(() => {
      app.close().finally(() => {
        ctx.db.close();
        process.exit(code);
      });
    }, 100);
  };
  const A = (req: FastifyRequest): Actor => req.actor!;
  const need = (req: FastifyRequest, p: Permission) => requirePerm(A(req), p);
  const q = (req: FastifyRequest) => req.query as Record<string, string | undefined>;
  const p = (req: FastifyRequest) => req.params as Record<string, string>;
  const approval = (req: FastifyRequest) => (req.headers['x-approval-token'] as string | undefined) ?? null;
  const range = (req: FastifyRequest) => {
    const tz = ctx.tz();
    const today = businessDate(ctx.now(), tz);
    const from = q(req).from ?? today;
    const to = q(req).to ?? from;
    if (!/^\d{4}-?\d{2}-?\d{2}$/.test(from) || !/^\d{4}-?\d{2}-?\d{2}$/.test(to)) throw badRequest('Khoảng ngày không hợp lệ');
    return { from: zonedDateToEpoch(from, tz), to: zonedDateToEpoch(nextDay(to), tz) };
  };
  const num = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? Number(v) : d);
  const send = async (reply: any, buf: Buffer | string, filename: string, type: string) =>
    reply.header('Content-Type', type).header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`).send(buf);
  /** Tên file tải về theo ngôn ngữ (khóa từ điển là tên gốc tiếng Việt không dấu). */
  const fname = (lang: Lang, viName: string) => translate(lang, viName);

  const base = '/api/v1';

  // ---------- Health / setup / auth
  app.get(`${base}/health/ready`, async () => ({
    ok: true,
    version: ctx.opts.version,
    setup: auth.isSetupDone(ctx),
    schema: ctx.db.schemaVersion(),
    clockWarning: auth.isSetupDone(ctx) ? ctx.clockWarning() : null,
  }));
  app.get(`${base}/setup/status`, async () => ({
    setup: auth.isSetupDone(ctx),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    mode: ctx.isServer ? 'server' : 'desktop',
    needSetupToken: ctx.isServer && !auth.isSetupDone(ctx),
  }));
  app.post(`${base}/setup`, async (req) => {
    const input = SetupInput.parse(req.body);
    if (ctx.opts.server && !auth.isSetupDone(ctx) && !safeEqual(input.setupToken ?? '', ctx.opts.server.setupToken)) {
      throw new AppError(403, 'BAD_SETUP_TOKEN', 'Mã khởi tạo không đúng. Xem mã trong nhật ký máy chủ (docker compose logs furniture).');
    }
    auth.runSetup(ctx, input);
    writeLauncherConfig(ctx);
    if (ctx.opts.server) fs.rmSync(path.join(ctx.opts.dataDir, 'setup-token.txt'), { force: true });
    return { ok: true };
  });

  app.post(`${base}/auth/login`, async (req, reply) => {
    auth.requireSetup(ctx);
    const input = LoginInput.parse(req.body);
    const r = auth.login(ctx, input.username, input.password, req.ip);
    reply.setCookie(SESSION_COOKIE, r.token, { httpOnly: true, sameSite: 'strict', path: '/', secure: !!ctx.opts.server?.secureCookie });
    return { ok: true };
  });
  app.post(`${base}/auth/logout`, async (req, reply) => {
    auth.logout(ctx, A(req));
    reply.clearCookie(SESSION_COOKIE, { path: '/', secure: !!ctx.opts.server?.secureCookie });
    return { ok: true };
  });
  app.get(`${base}/auth/me`, async (req) => {
    const a = A(req);
    const store = ctx.store()!;
    return {
      user: { id: a.userId, username: a.username, fullName: a.fullName, role: a.role },
      permissions: [...a.permissions],
      csrfToken: req.csrf,
      store: { id: store.id, name: store.name, timezone: store.timezone },
    };
  });
  app.post(`${base}/auth/approve`, async (req) => {
    const input = ApproveInput.parse(req.body);
    return auth.approve(ctx, input.username, input.pin, input.permission);
  });
  app.get(`${base}/auth/approvers`, async (req) => auth.approvers(ctx, String(q(req).permission ?? '')));
  app.post(`${base}/auth/change-password`, async (req) => {
    const input = ChangePasswordInput.parse(req.body);
    auth.changePassword(ctx, A(req), input.oldPassword, input.newPassword);
    return { ok: true };
  });

  // ---------- Users
  app.get(`${base}/admin/users`, async (req) => {
    need(req, 'users.manage');
    return auth.listUsers(ctx);
  });
  app.post(`${base}/admin/users`, async (req) => {
    need(req, 'users.manage');
    return { id: auth.saveUser(ctx, A(req), null, UserInput.parse(req.body)) };
  });
  app.put(`${base}/admin/users/:id`, async (req) => {
    need(req, 'users.manage');
    return { id: auth.saveUser(ctx, A(req), p(req).id!, UserInput.parse(req.body)) };
  });

  // ---------- Settings
  app.get(`${base}/settings`, async () => settings.getStoreSettings(ctx));
  app.put(`${base}/settings`, async (req) => {
    need(req, 'settings.manage');
    settings.saveStoreSettings(ctx, A(req), StoreSettingsInput.parse(req.body));
    writeLauncherConfig(ctx);
    return settings.getStoreSettings(ctx);
  });
  app.get(`${base}/settings/vietqr-test`, async (req) => {
    need(req, 'settings.manage');
    const bin = ctx.getSetting<string | null>('bankBin', null);
    const acc = ctx.getSetting<string | null>('bankAccountNo', null);
    if (!bin || !acc) throw new AppError(409, 'BANK_NOT_CONFIGURED', 'Chưa cấu hình tài khoản ngân hàng');
    return { payload: buildVietQr({ bankBin: bin, accountNo: acc, amountMinor: 10000, content: 'TT THU QR' }) };
  });
  app.get(`${base}/settings/discount-limits`, async () => settings.getDiscountLimits(ctx));
  app.put(`${base}/settings/discount-limits`, async (req) => {
    need(req, 'settings.manage');
    settings.saveDiscountLimits(ctx, A(req), DISCOUNT_LIMITS.parse(req.body));
    return settings.getDiscountLimits(ctx);
  });

  // ---------- Catalog
  app.get(`${base}/categories`, async () => catalog.listCategories(ctx));
  app.post(`${base}/categories`, async (req) => {
    need(req, 'products.write');
    return { id: catalog.saveCategory(ctx, A(req), null, CategoryInput.parse(req.body)) };
  });
  app.put(`${base}/categories/:id`, async (req) => {
    need(req, 'products.write');
    return { id: catalog.saveCategory(ctx, A(req), p(req).id!, CategoryInput.parse(req.body)) };
  });
  app.get(`${base}/units`, async () => catalog.listUnits(ctx));
  app.post(`${base}/units`, async (req) => {
    need(req, 'products.write');
    return { id: catalog.saveUnit(ctx, A(req), null, UnitInput.parse(req.body)) };
  });
  app.put(`${base}/units/:id`, async (req) => {
    need(req, 'products.write');
    return { id: catalog.saveUnit(ctx, A(req), p(req).id!, UnitInput.parse(req.body)) };
  });
  app.get(`${base}/products`, async (req) => {
    need(req, 'products.read');
    const x = q(req);
    return catalog.searchProducts(ctx, {
      q: x.q,
      categoryId: x.categoryId,
      active: (x.active as any) ?? 'active',
      limit: num(x.limit, 50),
      offset: num(x.offset, 0),
    });
  });
  app.get(`${base}/products/lookup`, async (req) => {
    need(req, 'products.read');
    const r = catalog.lookupBarcode(ctx, String(q(req).barcode ?? ''));
    if (!r) throw new AppError(404, 'BARCODE_NOT_FOUND', 'Không tìm thấy mã vạch');
    return r;
  });
  app.get(`${base}/products/:id`, async (req) => {
    need(req, 'products.read');
    return catalog.getProduct(ctx, p(req).id!);
  });
  app.post(`${base}/products`, async (req) => {
    need(req, 'products.write');
    const id = catalog.saveProduct(ctx, A(req), null, ProductInput.parse(req.body));
    return catalog.getProduct(ctx, id);
  });
  app.put(`${base}/products/:id`, async (req) => {
    need(req, 'products.write');
    const id = catalog.saveProduct(ctx, A(req), p(req).id!, ProductInput.parse(req.body));
    return catalog.getProduct(ctx, id);
  });
  app.delete(`${base}/products/:id`, async (req) => {
    need(req, 'products.write');
    catalog.deleteProduct(ctx, A(req), p(req).id!);
    return { ok: true };
  });
  app.post(`${base}/product-units/:id/internal-barcode`, async (req) => {
    need(req, 'products.write');
    return { barcode: catalog.generateInternalBarcode(ctx, A(req), p(req).id!) };
  });
  app.get(`${base}/products-import/template`, async (req, reply) => {
    need(req, 'products.write');
    const lang = reqLang(req);
    return send(reply, await io.importTemplate(lang), fname(lang, 'mau-nhap-san-pham') + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  app.post(`${base}/products-import/preview`, async (req) => {
    need(req, 'products.write');
    const r = await io.previewImport(ctx, req.body as Buffer, String(q(req).filename ?? 'file.xlsx'));
    const lang = reqLang(req);
    if (lang !== 'vi') for (const row of r.rows) row.errors = row.errors.map((e) => translateMessage(lang, e));
    return r;
  });
  app.post(`${base}/products-import/commit`, async (req) => {
    need(req, 'products.write');
    if (q(req).withOpening === '1') need(req, 'inventory.receive');
    return io.commitImport(ctx, A(req), req.body as Buffer, String(q(req).filename ?? 'file.xlsx'));
  });

  // ---------- Tem mã vạch
  app.post(`${base}/labels/jobs`, async (req) => {
    need(req, 'labels.print');
    return createLabelJob(ctx, A(req), LabelJobInput.parse(req.body), reqLang(req));
  });
  app.get('/label-print/:token', async (req, reply) => reply.type('text/html; charset=utf-8').send(renderLabelJob(p(req).token!, typeof q(req).lang === 'string' ? reqLang(req) : undefined)));
  app.get('/label-print.js', async (_req, reply) => reply.type('application/javascript; charset=utf-8').send(LABEL_PRINT_JS));

  // ---------- Customers / suppliers / debts
  app.get(`${base}/customer-groups`, async () => partners.listCustomerGroups(ctx));
  app.get(`${base}/customers`, async (req) => {
    need(req, 'customers.read');
    const x = q(req);
    return partners.searchCustomers(ctx, x.q ?? '', { onlyDebt: x.onlyDebt === '1', limit: num(x.limit, 50), offset: num(x.offset, 0) });
  });
  app.get(`${base}/customers/:id`, async (req) => {
    need(req, 'customers.read');
    return partners.getCustomer(ctx, p(req).id!);
  });
  app.post(`${base}/customers`, async (req) => {
    need(req, 'customers.write');
    const input = CustomerInput.parse(req.body);
    if (input.creditLimitMinor !== undefined && input.creditLimitMinor !== null) need(req, 'debt.override_limit');
    if (input.openingDebtMinor) need(req, 'debt.override_limit');
    return partners.getCustomer(ctx, partners.saveCustomer(ctx, A(req), null, input));
  });
  app.put(`${base}/customers/:id`, async (req) => {
    need(req, 'customers.write');
    const input = CustomerInput.parse(req.body);
    const cur = partners.getCustomer(ctx, p(req).id!);
    if ((input.creditLimitMinor ?? null) !== cur.creditLimitMinor) need(req, 'debt.override_limit');
    return partners.getCustomer(ctx, partners.saveCustomer(ctx, A(req), p(req).id!, input));
  });
  app.get(`${base}/customers/:id/ledger`, async (req) => {
    need(req, 'customers.read');
    return partners.customerLedger(ctx, p(req).id!, q(req).projectId || null);
  });
  app.get(`${base}/customers/:id/sales`, async (req) => {
    need(req, 'customers.read');
    return ctx.db
      .all<any>(
        "SELECT id, invoice_no, sold_at, total_minor, debt_minor, status FROM sales WHERE customer_id = ? AND store_id = ? ORDER BY sold_at DESC LIMIT 200",
        p(req).id!,
        ctx.storeId(),
      )
      .map((r) => ({ id: r.id, invoiceNo: r.invoice_no, soldAt: r.sold_at, totalMinor: r.total_minor, debtMinor: r.debt_minor, status: r.status }));
  });
  app.post(`${base}/customers/:id/debt-payments`, async (req) => {
    need(req, 'debt.collect');
    const key = String(req.headers['idempotency-key'] ?? '');
    if (key.length < 8) throw badRequest('Thiếu Idempotency-Key');
    return partners.collectDebt(ctx, A(req), p(req).id!, DebtPaymentInput.parse(req.body), key);
  });
  app.get(`${base}/debt-payments/:id`, async (req) => {
    need(req, 'customers.read');
    return partners.getDebtPayment(ctx, p(req).id!);
  });
  app.get(`${base}/suppliers`, async (req) => {
    need(req, 'inventory.read');
    return partners.searchSuppliers(ctx, q(req).q ?? '');
  });
  app.post(`${base}/suppliers`, async (req) => {
    need(req, 'inventory.receive');
    return { id: partners.saveSupplier(ctx, A(req), null, SupplierInput.parse(req.body)) };
  });
  app.put(`${base}/suppliers/:id`, async (req) => {
    need(req, 'inventory.receive');
    return { id: partners.saveSupplier(ctx, A(req), p(req).id!, SupplierInput.parse(req.body)) };
  });

  // ---------- Inventory
  app.get(`${base}/inventory/receipts`, async (req) => {
    need(req, 'inventory.read');
    return inventory.listReceipts(ctx, { status: q(req).status, limit: num(q(req).limit, 50), offset: num(q(req).offset, 0) });
  });
  app.get(`${base}/inventory/receipts/:id`, async (req) => {
    need(req, 'inventory.read');
    return inventory.getReceipt(ctx, p(req).id!);
  });
  app.post(`${base}/inventory/receipts`, async (req) => {
    need(req, 'inventory.receive');
    return inventory.getReceipt(ctx, inventory.saveReceipt(ctx, A(req), null, ReceiptInput.parse(req.body)));
  });
  app.put(`${base}/inventory/receipts/:id`, async (req) => {
    need(req, 'inventory.receive');
    return inventory.getReceipt(ctx, inventory.saveReceipt(ctx, A(req), p(req).id!, ReceiptInput.parse(req.body)));
  });
  app.post(`${base}/inventory/receipts/:id/confirm`, async (req) => {
    need(req, 'inventory.receive');
    return inventory.confirmReceipt(ctx, A(req), p(req).id!);
  });
  app.post(`${base}/inventory/receipts/:id/cancel`, async (req) => {
    need(req, 'inventory.receive');
    inventory.cancelReceipt(ctx, A(req), p(req).id!);
    return { ok: true };
  });
  app.get(`${base}/inventory/counts`, async (req) => {
    need(req, 'inventory.read');
    return inventory.listCounts(ctx);
  });
  app.post(`${base}/inventory/counts`, async (req) => {
    need(req, 'inventory.count');
    const input = CountCreateInput.parse(req.body);
    return inventory.getCount(ctx, inventory.createCount(ctx, A(req), input.categoryId ?? null, input.note ?? null));
  });
  app.get(`${base}/inventory/counts/:id`, async (req) => {
    need(req, 'inventory.read');
    return inventory.getCount(ctx, p(req).id!);
  });
  app.patch(`${base}/inventory/counts/:id/items`, async (req) => {
    need(req, 'inventory.count');
    inventory.updateCountItems(ctx, A(req), p(req).id!, CountItemsInput.parse(req.body).items);
    return { ok: true };
  });
  app.post(`${base}/inventory/counts/:id/confirm`, async (req) => {
    need(req, 'inventory.count');
    return inventory.confirmCount(ctx, A(req), p(req).id!, q(req).force === '1');
  });
  app.post(`${base}/inventory/counts/:id/cancel`, async (req) => {
    need(req, 'inventory.count');
    inventory.cancelCount(ctx, A(req), p(req).id!);
    return { ok: true };
  });
  app.get(`${base}/inventory/adjustments`, async (req) => {
    need(req, 'inventory.read');
    return inventory.listAdjustments(ctx);
  });
  app.post(`${base}/inventory/adjustments`, async (req) => {
    need(req, 'inventory.adjust');
    return inventory.createAdjustment(ctx, A(req), AdjustmentInput.parse(req.body));
  });
  app.get(`${base}/inventory/balances`, async (req, reply) => {
    need(req, 'inventory.read');
    const x = q(req);
    const data = inventory.balances(ctx, { q: x.q, categoryId: x.categoryId, onlyLow: x.onlyLow === '1' });
    if (x.format) {
      const sheet: reports.Sheet = {
        title: 'Ton kho',
        columns: [
          { key: 'sku', header: 'Mã hàng' },
          { key: 'name', header: 'Tên hàng' },
          { key: 'categoryName', header: 'Danh mục' },
          { key: 'unitName', header: 'Đơn vị' },
          { key: 'qtyMilli', header: 'Tồn', type: 'qty' },
          { key: 'avgCostMinor', header: 'Giá vốn BQ', type: 'money' },
          { key: 'valueMinor', header: 'Giá trị tồn', type: 'money' },
        ],
        rows: data.items as any,
      };
      return exportSheet(reply, sheet, x.format, fname(reqLang(req), 'ton-kho'), reqLang(req));
    }
    return data;
  });
  app.get(`${base}/inventory/stock-card/:variantId`, async (req) => {
    need(req, 'inventory.read');
    const r = range(req);
    return inventory.stockCard(ctx, p(req).variantId!, r.from, r.to, reqLang(req));
  });

  // ---------- Shifts
  app.get(`${base}/shifts/current`, async () => {
    const s = shifts.currentShift(ctx);
    return s ? shifts.shiftSummary(ctx, s.id) : null;
  });
  app.post(`${base}/shifts/open`, async (req) => {
    need(req, 'shifts.open_close');
    const id = shifts.openShift(ctx, A(req), ShiftOpenInput.parse(req.body).openingCashMinor);
    return shifts.shiftSummary(ctx, id);
  });
  app.post(`${base}/shifts/:id/close`, async (req) => {
    need(req, 'shifts.open_close');
    const input = ShiftCloseInput.parse(req.body);
    const r = shifts.closeShift(ctx, A(req), p(req).id!, input.countedCashMinor, input.note);
    backup.createBackup(ctx, 'ket-ca', A(req)).catch((e) => req.log.error(e, 'auto backup after shift close failed'));
    return r;
  });
  app.get(`${base}/shifts`, async (req) => {
    const r = range(req);
    return shifts.listShifts(ctx, A(req), r.from, r.to);
  });
  app.get(`${base}/shifts/:id`, async (req) => {
    const s = shifts.shiftSummary(ctx, p(req).id!);
    if (s.cashierId !== A(req).userId) need(req, 'shifts.view_all');
    return s;
  });

  // ---------- Sales
  app.get(`${base}/sales/drafts`, async (req) => {
    need(req, 'sales.create');
    return sales.listOpenDrafts(ctx);
  });
  app.post(`${base}/sales/drafts`, async (req) => sales.createDraft(ctx, A(req), DraftCreateInput.parse(req.body ?? {}).clientRef));
  app.get(`${base}/sales/drafts/:id`, async (req) => {
    need(req, 'sales.create');
    return sales.getDraft(ctx, p(req).id!);
  });
  app.patch(`${base}/sales/drafts/:id`, async (req) => {
    need(req, 'sales.create');
    return sales.patchDraft(ctx, A(req), p(req).id!, DraftPatchInput.parse(req.body), approval(req));
  });
  app.delete(`${base}/sales/drafts/:id`, async (req) => {
    need(req, 'sales.create');
    sales.cancelDraft(ctx, A(req), p(req).id!);
    return { ok: true };
  });
  app.post(`${base}/sales/drafts/:id/items`, async (req) => sales.addItem(ctx, A(req), p(req).id!, DraftAddItemInput.parse(req.body)));
  app.patch(`${base}/sales/drafts/:id/items/:itemId`, async (req) => {
    need(req, 'sales.create');
    return sales.patchItem(ctx, A(req), p(req).id!, p(req).itemId!, DraftItemPatchInput.parse(req.body), approval(req));
  });
  app.delete(`${base}/sales/drafts/:id/items/:itemId`, async (req) => {
    need(req, 'sales.create');
    return sales.removeItem(ctx, A(req), p(req).id!, p(req).itemId!);
  });
  app.post(`${base}/sales/drafts/:id/reprice`, async (req) => {
    need(req, 'sales.create');
    return sales.repriceDraft(ctx, A(req), p(req).id!);
  });
  app.get(`${base}/sales/drafts/:id/vietqr`, async (req) => {
    need(req, 'sales.create');
    const amount = num(q(req).amount, 0);
    return sales.draftVietQr(ctx, p(req).id!, amount);
  });
  app.post(`${base}/sales/drafts/:id/checkout`, async (req, reply) => {
    const r = sales.checkout(ctx, A(req), p(req).id!, CheckoutInput.parse(req.body), String(req.headers['idempotency-key'] ?? ''), approval(req));
    return reply.code(201).send(r);
  });
  app.get(`${base}/sales`, async (req) => {
    const r = range(req);
    const x = q(req);
    return sales.listSales(ctx, A(req), { ...r, q: x.q, status: x.status, delivery: x.delivery, projectId: x.projectId, limit: num(x.limit, 50), offset: num(x.offset, 0) });
  });
  app.get(`${base}/sales/last`, async (req) => ({ id: sales.lastSaleId(ctx, A(req)) }));
  app.get(`${base}/sales/:id`, async (req) => {
    const s = sales.getSale(ctx, p(req).id!);
    return s;
  });
  app.post(`${base}/sales/:id/void`, async (req) => sales.voidSale(ctx, A(req), p(req).id!, VoidInput.parse(req.body).reason, approval(req)));
  app.post(`${base}/sales/:id/print`, async (req) => {
    ctx.audit(A(req), 'sale.print', 'sale', p(req).id!, { reprint: q(req).reprint === '1' });
    return { ok: true };
  });

  // ---------- Reports
  const reportSheet = (kind: string, r: { from: number; to: number }, groupBy: reports.GroupBy, lang: Lang): reports.Sheet => {
    if (kind === 'revenue') {
      return {
        title: 'Doanh thu',
        columns: [
          { key: 'label', header: 'Nhóm' },
          { key: 'orders', header: 'Số đơn', type: 'number' },
          { key: 'qtyMilli', header: 'Số lượng', type: 'qty' },
          { key: 'grossMinor', header: 'Doanh thu gộp', type: 'money' },
          { key: 'discountMinor', header: 'Chiết khấu', type: 'money' },
          { key: 'netMinor', header: 'Doanh thu thuần', type: 'money' },
          { key: 'cogsMinor', header: 'Giá vốn', type: 'money' },
          { key: 'profitMinor', header: 'Lãi gộp', type: 'money' },
        ],
        rows: reports.revenueBy(ctx, r, groupBy, lang) as any,
      };
    }
    if (kind === 'debts') {
      return {
        title: 'Cong no',
        columns: [
          { key: 'code', header: 'Mã KH' },
          { key: 'name', header: 'Khách hàng' },
          { key: 'phone', header: 'SĐT' },
          { key: 'balanceMinor', header: 'Dư nợ', type: 'money' },
          { key: 'creditLimitMinor', header: 'Hạn mức', type: 'money' },
          { key: 'a0', header: 'Dưới 30 ngày', type: 'money' },
          { key: 'a30', header: '30-60 ngày', type: 'money' },
          { key: 'a60', header: 'Trên 60 ngày', type: 'money' },
        ],
        rows: reports.debtReport(ctx).map((d) => ({ ...d, a0: d.aging.d0_30, a30: d.aging.d30_60, a60: d.aging.d60 })),
      };
    }
    if (kind === 'voids') {
      return {
        title: 'Don huy',
        columns: [
          { key: 'invoiceNo', header: 'Số phiếu' },
          { key: 'soldAt', header: 'Giờ bán', type: 'datetime' },
          { key: 'voidedAt', header: 'Giờ hủy', type: 'datetime' },
          { key: 'totalMinor', header: 'Giá trị', type: 'money' },
          { key: 'cashierName', header: 'Thu ngân' },
          { key: 'voidedBy', header: 'Người hủy/duyệt' },
          { key: 'reason', header: 'Lý do' },
        ],
        rows: reports.voidReport(ctx, r) as any,
      };
    }
    throw badRequest('Loại báo cáo không hợp lệ');
  };
  const exportSheet = async (reply: any, sheet: reports.Sheet, format: string, name: string, lang: Lang) => {
    if (format === 'csv') return send(reply, io.sheetToCsv(ctx, sheet, lang), `${name}.csv`, 'text/csv; charset=utf-8');
    return send(reply, await io.sheetToXlsx(ctx, [sheet], lang), `${name}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  app.get(`${base}/reports/dashboard`, async (req) => {
    const from = startOfBusinessDay(ctx.now(), ctx.tz());
    const to = zonedDateToEpoch(nextDay(businessDate(ctx.now(), ctx.tz())), ctx.tz());
    if (!A(req).permissions.has('reports.view')) {
      return { today: null, top: [], last7: [], low: [], debtTotalMinor: null, openDrafts: 0 };
    }
    return reports.dashboard(ctx, from, to);
  });
  app.get(`${base}/reports/summary`, async (req) => {
    need(req, 'reports.view');
    return reports.revenueSummary(ctx, range(req));
  });
  app.get(`${base}/reports/:kind`, async (req, reply) => {
    need(req, 'reports.view');
    const kind = p(req).kind!;
    const groupBy = (q(req).groupBy ?? 'day') as reports.GroupBy;
    if (!['day', 'cashier', 'product', 'category', 'payment', 'customer'].includes(groupBy)) throw badRequest('groupBy không hợp lệ');
    const r = range(req);
    const lang = reqLang(req);
    if (q(req).format) return exportSheet(reply, reportSheet(kind, r, groupBy, lang), q(req).format!, `${fname(lang, 'bao-cao')}-${kind}-${groupBy}`, lang);
    if (kind === 'revenue') return reports.revenueBy(ctx, r, groupBy, lang);
    if (kind === 'debts') return reports.debtReport(ctx);
    if (kind === 'voids') return reports.voidReport(ctx, r);
    throw badRequest('Loại báo cáo không hợp lệ');
  });

  // ---------- Khuôn chung: công trình, xe, giao hàng lẻ, trả hàng, công nợ
  const idem = (req: FastifyRequest) => {
    const key = String(req.headers['idempotency-key'] ?? '');
    if (key.length < 8) throw badRequest('Thiếu Idempotency-Key');
    return key;
  };
  app.get(`${base}/projects`, async (req) => {
    need(req, 'customers.read');
    return bu.listProjects(ctx, { customerId: q(req).customerId, q: q(req).q, status: q(req).status });
  });
  app.get(`${base}/projects/:id`, async (req) => {
    need(req, 'customers.read');
    return bu.getProject(ctx, p(req).id!);
  });
  app.post(`${base}/projects`, async (req) => ({ id: bu.saveProject(ctx, A(req), null, ProjectInput.parse(req.body)) }));
  app.put(`${base}/projects/:id`, async (req) => ({ id: bu.saveProject(ctx, A(req), p(req).id!, ProjectInput.parse(req.body)) }));

  app.get(`${base}/vehicles`, async (req) => {
    need(req, 'delivery.read');
    return bu.listVehicles(ctx);
  });
  app.post(`${base}/vehicles`, async (req) => ({ id: bu.saveVehicle(ctx, A(req), null, VehicleInput.parse(req.body)) }));
  app.put(`${base}/vehicles/:id`, async (req) => ({ id: bu.saveVehicle(ctx, A(req), p(req).id!, VehicleInput.parse(req.body)) }));
  app.get(`${base}/drivers`, async (req) => {
    need(req, 'delivery.read');
    return bu.listDrivers(ctx);
  });
  app.post(`${base}/drivers`, async (req) => ({ id: bu.saveDriver(ctx, A(req), null, DriverInput.parse(req.body)) }));
  app.put(`${base}/drivers/:id`, async (req) => ({ id: bu.saveDriver(ctx, A(req), p(req).id!, DriverInput.parse(req.body)) }));

  app.get(`${base}/deliveries`, async (req) => {
    need(req, 'delivery.read');
    const x = q(req);
    const r = x.from ? range(req) : undefined;
    return bu.listDeliveries(ctx, { status: x.status, saleId: x.saleId, q: x.q, ...(r ?? {}) });
  });
  app.get(`${base}/deliveries/:id`, async (req) => {
    need(req, 'delivery.read');
    return bu.getDelivery(ctx, p(req).id!);
  });
  app.get(`${base}/sales/:id/delivery-plan`, async (req) => {
    need(req, 'delivery.read');
    return bu.deliveryPlan(ctx, p(req).id!);
  });
  app.post(`${base}/deliveries`, async (req, reply) => reply.code(201).send({ id: bu.createDelivery(ctx, A(req), DeliveryCreateInput.parse(req.body)) }));
  app.post(`${base}/deliveries/:id/confirm`, async (req) => bu.confirmDelivery(ctx, A(req), p(req).id!, DeliveryConfirmInput.parse(req.body)));
  app.post(`${base}/deliveries/:id/cancel`, async (req) => {
    bu.cancelDelivery(ctx, A(req), p(req).id!, DeliveryCancelInput.parse(req.body).reason);
    return { ok: true };
  });

  app.get(`${base}/sales/:id/returns`, async (req) => bu.listReturns(ctx, p(req).id!));
  app.post(`${base}/sales/:id/returns`, async (req, reply) => reply.code(201).send(bu.createReturn(ctx, A(req), p(req).id!, ReturnInput.parse(req.body), idem(req), approval(req))));

  app.get(`${base}/customers/:id/outstanding`, async (req) => {
    need(req, 'customers.read');
    return partners.customerOutstanding(ctx, p(req).id!);
  });
  app.get(`${base}/customers/:id/statement`, async (req) => {
    need(req, 'customers.read');
    const r = range(req);
    return partners.customerStatement(ctx, p(req).id!, r.from, r.to, q(req).projectId || null);
  });

  app.get(`${base}/suppliers/:id/ledger`, async (req) => {
    need(req, 'inventory.read');
    return partners.supplierLedger(ctx, p(req).id!);
  });
  app.post(`${base}/suppliers/:id/payments`, async (req) => {
    need(req, 'supplier_debt.pay');
    return partners.paySupplier(ctx, A(req), p(req).id!, SupplierPaymentInput.parse(req.body), idem(req));
  });
  app.post(`${base}/suppliers/:id/debt-adjust`, async (req) => {
    need(req, 'supplier_debt.pay');
    const x = SupplierOpeningInput.parse(req.body);
    return { balanceMinor: partners.supplierOpening(ctx, A(req), p(req).id!, x.amountMinor, x.note) };
  });

  app.get(`${base}/building/dashboard`, async (req) => {
    need(req, 'delivery.read');
    return bu.buildingDashboard(ctx);
  });
  const buildingSheet = (kind: string, r: { from: number; to: number }, days: number): reports.Sheet => {
    if (kind === 'debt-due') {
      return {
        title: 'Nợ đến hạn',
        columns: [
          { key: 'customerName', header: 'Khách hàng' },
          { key: 'phone', header: 'Điện thoại' },
          { key: 'projectName', header: 'Công trình' },
          { key: 'docNo', header: 'Chứng từ' },
          { key: 'createdAt', header: 'Ngày phát sinh', type: 'date' },
          { key: 'dueAt', header: 'Hạn thanh toán', type: 'date' },
          { key: 'daysOverdue', header: 'Số ngày quá hạn', type: 'number' },
          { key: 'outstandingMinor', header: 'Còn nợ', type: 'money' },
        ],
        rows: bu.debtDueReport(ctx, days) as any,
      };
    }
    if (kind === 'projects') {
      return {
        title: 'Doanh thu công trình',
        columns: [
          { key: 'code', header: 'Mã' },
          { key: 'name', header: 'Công trình' },
          { key: 'customerName', header: 'Khách hàng' },
          { key: 'orders', header: 'Số đơn', type: 'number' },
          { key: 'revenueMinor', header: 'Doanh thu thuần', type: 'money' },
          { key: 'cogsMinor', header: 'Giá vốn', type: 'money' },
          { key: 'grossProfitMinor', header: 'Lãi gộp', type: 'money' },
          { key: 'deliveryFeesMinor', header: 'Phí vận chuyển', type: 'money' },
          { key: 'debtMinor', header: 'Còn nợ', type: 'money' },
        ],
        rows: bu.projectRevenueReport(ctx, r.from, r.to) as any,
      };
    }
    if (kind === 'trips') {
      return {
        title: 'Lãi từng chuyến',
        columns: [
          { key: 'docNo', header: 'Phiếu giao' },
          { key: 'invoiceNo', header: 'Đơn bán' },
          { key: 'customerName', header: 'Khách hàng' },
          { key: 'projectName', header: 'Công trình' },
          { key: 'plate', header: 'Xe' },
          { key: 'driverName', header: 'Tài xế' },
          { key: 'deliveredAt', header: 'Giao lúc', type: 'datetime' },
          { key: 'shipFeeMinor', header: 'Phí vận chuyển', type: 'money' },
          { key: 'loadingFeeMinor', header: 'Phí bốc xếp', type: 'money' },
          { key: 'tripCostMinor', header: 'Chi phí chuyến', type: 'money' },
          { key: 'tripProfitMinor', header: 'Lãi chuyến', type: 'money' },
        ],
        rows: bu.tripProfitReport(ctx, r.from, r.to) as any,
      };
    }
    throw badRequest('Loại báo cáo không hợp lệ');
  };
  app.get(`${base}/building/reports/:kind`, async (req, reply) => {
    need(req, 'reports.view');
    const kind = p(req).kind!;
    const r = range(req);
    const days = num(q(req).days, 7);
    const lang = reqLang(req);
    const sheet = buildingSheet(kind, r, days);
    if (q(req).format) return exportSheet(reply, sheet, q(req).format!, `${fname(lang, 'bao-cao')}-${kind}`, lang);
    return sheet.rows;
  });

  // ---------- Nội thất: đo đạc, báo giá phiên bản, đơn, giao lắp, nghiệm thu, bảo hành
  const F = `${base}/fu`;
  app.get(`${F}/projects/:id/measurements`, async (req) => {
    need(req, 'customers.read');
    return fu.listMeasurements(ctx, p(req).id!);
  });
  app.post(`${F}/projects/:id/measurements`, async (req) => ({ id: fu.saveMeasurement(ctx, A(req), p(req).id!, null, MeasurementInput.parse(req.body)) }));
  app.put(`${F}/projects/:id/measurements/:mid`, async (req) => ({ id: fu.saveMeasurement(ctx, A(req), p(req).id!, p(req).mid!, MeasurementInput.parse(req.body)) }));
  app.delete(`${F}/projects/:id/measurements/:mid`, async (req) => {
    fu.deleteMeasurement(ctx, A(req), p(req).id!, p(req).mid!);
    return { ok: true };
  });
  app.get(`${F}/projects/:id/photos`, async (req) => {
    need(req, 'customers.read');
    return fu.listPhotos(ctx, p(req).id!);
  });
  app.post(`${F}/projects/:id/photos`, { bodyLimit: 3_000_000 }, async (req) => ({ id: fu.addPhoto(ctx, A(req), p(req).id!, PhotoInput.parse(req.body)) }));
  app.get(`${F}/photos/:id`, async (req, reply) => {
    need(req, 'customers.read');
    const ph = fu.getPhoto(ctx, p(req).id!);
    return reply.header('Content-Type', ph.mime).header('Cache-Control', 'private, max-age=86400').send(ph.data);
  });
  app.delete(`${F}/photos/:id`, async (req) => {
    fu.deletePhoto(ctx, A(req), p(req).id!);
    return { ok: true };
  });

  app.get(`${F}/quotes`, async (req) => {
    need(req, 'customers.read');
    return fu.listQuotes(ctx, { projectId: q(req).projectId, status: q(req).status });
  });
  app.get(`${F}/quotes/:id`, async (req) => {
    need(req, 'customers.read');
    return fu.getQuote(ctx, p(req).id!);
  });
  app.post(`${F}/projects/:id/quotes`, async (req, reply) => reply.code(201).send({ id: fu.createQuote(ctx, A(req), p(req).id!, QuoteInput.parse(req.body)) }));
  app.put(`${F}/quotes/:id`, async (req) => {
    fu.updateQuote(ctx, A(req), p(req).id!, QuoteInput.parse(req.body));
    return { ok: true };
  });
  app.post(`${F}/quotes/:id/copy`, async (req, reply) => reply.code(201).send({ id: fu.copyQuote(ctx, A(req), p(req).id!) }));
  app.post(`${F}/quotes/:id/send`, async (req) => {
    fu.markQuoteSent(ctx, A(req), p(req).id!);
    return { ok: true };
  });
  app.post(`${F}/quotes/:id/design-approve`, async (req) => {
    fu.decideDesign(ctx, A(req), p(req).id!, true, QuoteDecisionInput.parse(req.body ?? {}).note);
    return { ok: true };
  });
  app.post(`${F}/quotes/:id/design-reject`, async (req) => {
    fu.decideDesign(ctx, A(req), p(req).id!, false, QuoteRejectInput.parse(req.body).note);
    return { ok: true };
  });
  app.post(`${F}/quotes/:id/approve`, async (req) => {
    fu.decideQuote(ctx, A(req), p(req).id!, true, QuoteDecisionInput.parse(req.body ?? {}).note);
    return { ok: true };
  });
  app.post(`${F}/quotes/:id/reject`, async (req) => {
    fu.decideQuote(ctx, A(req), p(req).id!, false, QuoteRejectInput.parse(req.body).note);
    return { ok: true };
  });

  app.get(`${F}/orders`, async (req) => {
    need(req, 'customers.read');
    return fu.listOrders(ctx, { status: q(req).status, q: q(req).q, projectId: q(req).projectId });
  });
  app.get(`${F}/orders/:id`, async (req) => {
    need(req, 'customers.read');
    return fu.getOrder(ctx, p(req).id!);
  });
  app.post(`${F}/orders`, async (req, reply) => reply.code(201).send({ id: fu.createOrder(ctx, A(req), OrderCreateInput.parse(req.body)) }));
  app.post(`${F}/orders/:id/items/:itemId/advance`, async (req) => {
    fu.advanceItem(ctx, A(req), p(req).id!, p(req).itemId!, OrderItemAdvanceInput.parse(req.body), approval(req));
    return { ok: true };
  });
  app.post(`${F}/orders/:id/payments`, async (req) => fu.collectOrderPayment(ctx, A(req), p(req).id!, OrderPaymentInput.parse(req.body), idem(req), approval(req)));
  app.post(`${F}/orders/:id/changes`, async (req, reply) => reply.code(201).send({ id: fu.createChange(ctx, A(req), p(req).id!, ChangeOrderInput.parse(req.body)) }));
  app.post(`${F}/changes/:id/decide`, async (req) => {
    const x = ChangeDecisionInput.parse(req.body);
    fu.decideChange(ctx, A(req), p(req).id!, x.approve, x.note, approval(req));
    return { ok: true };
  });
  app.post(`${F}/orders/:id/acceptances`, async (req, reply) => reply.code(201).send(fu.createAcceptance(ctx, A(req), p(req).id!, AcceptanceInput.parse(req.body))));
  app.post(`${F}/orders/:id/settle`, async (req) => fu.settleOrder(ctx, A(req), p(req).id!, OrderSettleInput.parse(req.body ?? {}).note, approval(req)));
  app.post(`${F}/orders/:id/cancel`, async (req) => fu.cancelOrder(ctx, A(req), p(req).id!, OrderCancelInput.parse(req.body), idem(req), approval(req)));

  app.get(`${F}/teams`, async (req) => {
    need(req, 'delivery.read');
    return fu.listTeams(ctx);
  });
  app.post(`${F}/teams`, async (req) => ({ id: fu.saveTeam(ctx, A(req), null, TeamInput.parse(req.body)) }));
  app.put(`${F}/teams/:id`, async (req) => ({ id: fu.saveTeam(ctx, A(req), p(req).id!, TeamInput.parse(req.body)) }));
  app.get(`${F}/jobs`, async (req) => {
    need(req, 'delivery.read');
    const x = q(req);
    const r = x.from ? range(req) : undefined;
    return fu.listJobs(ctx, { ...(r ?? {}), teamId: x.teamId, status: x.status, orderId: x.orderId });
  });
  app.post(`${F}/jobs`, async (req, reply) => reply.code(201).send({ id: fu.createJob(ctx, A(req), JobInput.parse(req.body)) }));
  app.post(`${F}/jobs/:id/reschedule`, async (req) => {
    const x = z.object({ teamId: z.string().min(1).max(64), startAt: z.number().int().min(0), endAt: z.number().int().min(0), reason: z.string().trim().min(3).max(255) }).parse(req.body);
    fu.rescheduleJob(ctx, A(req), p(req).id!, x);
    return { ok: true };
  });
  app.post(`${F}/jobs/:id/done`, async (req) => {
    fu.completeJob(ctx, A(req), p(req).id!, JobDoneInput.parse(req.body ?? {}));
    return { ok: true };
  });
  app.post(`${F}/jobs/:id/cancel`, async (req) => {
    fu.cancelJob(ctx, A(req), p(req).id!, JobCancelInput.parse(req.body).reason);
    return { ok: true };
  });

  app.get(`${F}/warranty`, async (req) => {
    need(req, 'customers.read');
    return fu.listClaims(ctx, { status: q(req).status, orderId: q(req).orderId, q: q(req).q });
  });
  app.post(`${F}/warranty`, async (req, reply) => reply.code(201).send(fu.createClaim(ctx, A(req), WarrantyClaimInput.parse(req.body))));
  app.post(`${F}/warranty/:id/resolve`, async (req) => {
    fu.resolveClaim(ctx, A(req), p(req).id!, WarrantyResolveInput.parse(req.body));
    return { ok: true };
  });
  app.post(`${F}/warranty/:id/schedule`, async (req, reply) => {
    const x = z.object({ teamId: z.string().min(1).max(64), startAt: z.number().int().min(0), endAt: z.number().int().min(0), note: z.string().trim().max(500).nullable().optional() }).parse(req.body);
    const w = fu.listClaims(ctx, {}).find((c) => c.id === p(req).id);
    if (!w) throw badRequest('Phiếu bảo hành không tồn tại');
    const id = fu.createJob(ctx, A(req), { orderId: w.orderId, kind: 'warranty', teamId: x.teamId, startAt: x.startAt, endAt: x.endAt, itemIds: [w.orderItemId], costMinor: 0, note: x.note ?? null, warrantyClaimId: w.id });
    fu.resolveClaim(ctx, A(req), w.id, { status: 'scheduled', resolution: x.note ?? null, chargeMinor: 0, costMinor: 0 });
    return reply.code(201).send({ id });
  });

  app.get(`${F}/dashboard`, async (req) => {
    need(req, 'delivery.read');
    const from = startOfBusinessDay(ctx.now(), ctx.tz());
    const to = zonedDateToEpoch(nextDay(businessDate(ctx.now(), ctx.tz())), ctx.tz());
    return fu.furnitureDashboard(ctx, from, to);
  });
  const furnitureSheet = (kind: string, r: { from: number; to: number }): reports.Sheet => {
    if (kind === 'progress') {
      return {
        title: 'Tiến độ đơn nội thất',
        columns: [
          { key: 'code', header: 'Mã đơn' },
          { key: 'projectName', header: 'Công trình' },
          { key: 'customerName', header: 'Khách hàng' },
          { key: 'createdAt', header: 'Ngày lên đơn', type: 'date' },
          { key: 'expectedDoneAt', header: 'Hẹn hoàn thành', type: 'date' },
          { key: 'progressPct', header: 'Tiến độ (%)', type: 'number' },
          { key: 'items', header: 'Số hạng mục', type: 'number' },
          { key: 'accepted', header: 'Đã nghiệm thu', type: 'number' },
          { key: 'late', header: 'Trễ hẹn', type: 'number' },
          { key: 'nextJob', header: 'Lịch kế tiếp' },
          { key: 'nextJobAt', header: 'Giờ lịch kế tiếp', type: 'datetime' },
          { key: 'remainingMinor', header: 'Còn phải thu', type: 'money' },
        ],
        rows: fu.progressReport(ctx) as any,
      };
    }
    if (kind === 'profit') {
      return {
        title: 'Lãi công trình',
        columns: [
          { key: 'code', header: 'Mã đơn' },
          { key: 'projectName', header: 'Công trình' },
          { key: 'customerName', header: 'Khách hàng' },
          { key: 'createdAt', header: 'Ngày lên đơn', type: 'date' },
          { key: 'revenueMinor', header: 'Doanh thu', type: 'money' },
          { key: 'itemCostMinor', header: 'Giá vốn hạng mục', type: 'money' },
          { key: 'jobCostMinor', header: 'Chi phí giao lắp', type: 'money' },
          { key: 'changeCostMinor', header: 'Chi phí phát sinh', type: 'money' },
          { key: 'warrantyNetMinor', header: 'Bảo hành (thu - chi)', type: 'money' },
          { key: 'profitMinor', header: 'Lãi', type: 'money' },
          { key: 'remainingMinor', header: 'Còn phải thu', type: 'money' },
        ],
        rows: fu.projectProfitReport(ctx, r.from, r.to) as any,
      };
    }
    if (kind === 'samples') {
      return {
        title: 'Tồn hàng mẫu',
        columns: [
          { key: 'sku', header: 'Mã hàng' },
          { key: 'name', header: 'Tên hàng' },
          { key: 'categoryName', header: 'Nhóm hàng' },
          { key: 'unitName', header: 'Đơn vị' },
          { key: 'qtyMilli', header: 'Tồn', type: 'qty' },
          { key: 'valueMinor', header: 'Giá trị tồn', type: 'money' },
          { key: 'lastMoveAt', header: 'Biến động gần nhất', type: 'date' },
        ],
        rows: fu.sampleStockReport(ctx) as any,
      };
    }
    if (kind === 'teams') {
      return {
        title: 'Hiệu suất đội lắp',
        columns: [
          { key: 'teamName', header: 'Đội' },
          { key: 'jobs', header: 'Số lịch', type: 'number' },
          { key: 'done', header: 'Đã xong', type: 'number' },
          { key: 'cancelled', header: 'Đã hủy', type: 'number' },
          { key: 'onTimePct', header: 'Đúng hẹn (%)', type: 'number' },
          { key: 'itemsInstalled', header: 'Hạng mục đã lắp', type: 'number' },
          { key: 'firstPassPct', header: 'Nghiệm thu đạt lần đầu (%)', type: 'number' },
          { key: 'warrantyClaims', header: 'Phiếu bảo hành', type: 'number' },
        ],
        rows: fu.teamPerformanceReport(ctx, r.from, r.to) as any,
      };
    }
    throw badRequest('Loại báo cáo không hợp lệ');
  };
  app.get(`${F}/reports/:kind`, async (req, reply) => {
    need(req, 'reports.view');
    const kind = p(req).kind!;
    const r = range(req);
    const lang = reqLang(req);
    const sheet = furnitureSheet(kind, r);
    if (q(req).format) return exportSheet(reply, sheet, q(req).format!, `${fname(lang, 'bao-cao')}-${kind}`, lang);
    return sheet.rows;
  });

  // ---------- Backup
  app.get(`${base}/admin/backups`, async (req) => {
    need(req, 'backup.create');
    return { items: backup.listBackups(ctx), status: backup.backupStatus(ctx) };
  });
  app.post(`${base}/admin/backups`, async (req) => {
    need(req, 'backup.create');
    const r = await backup.createBackup(ctx, 'thu-cong', A(req));
    return { ...r, file: path.basename(r.file) };
  });
  app.get(`${base}/admin/backups/:name/download`, async (req, reply) => {
    need(req, 'backup.create');
    return send(reply, backup.readBackupFile(ctx, p(req).name!), p(req).name!, 'application/octet-stream');
  });
  app.get(`${base}/admin/orders-excel`, async (req) => {
    need(req, 'backup.create');
    return { enabled: ordersExcel.ordersExcelEnabled(ctx), keep: ordersExcel.ORDERS_EXCEL_KEEP, items: ordersExcel.listOrdersExcel(ctx) };
  });
  app.get(`${base}/admin/orders-excel/:name/download`, async (req, reply) => {
    need(req, 'backup.create');
    return send(reply, ordersExcel.readOrdersExcel(ctx, p(req).name!), p(req).name!, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  app.put(`${base}/admin/backup-password`, async (req) => {
    need(req, 'settings.manage');
    const b = z.object({ password: z.string().min(8).max(128).nullable() }).parse(req.body);
    backup.setBackupPassword(ctx, A(req), b.password);
    return backup.backupStatus(ctx);
  });
  const restoreBody = (req: FastifyRequest): Buffer => {
    const name = q(req).file;
    if (name) return backup.readBackupFile(ctx, name);
    if (!Buffer.isBuffer(req.body)) throw badRequest('Cần gửi file sao lưu');
    return req.body;
  };
  app.post(`${base}/admin/restore/validate`, async (req) => {
    need(req, 'backup.restore');
    const v = backup.validateBackup(ctx, restoreBody(req), (req.headers['x-backup-password'] as string) || undefined);
    return { manifest: v.manifest, warnings: v.warnings.map((w) => translateMessage(reqLang(req), w)) };
  });
  app.post(`${base}/admin/restore`, async (req) => {
    need(req, 'backup.restore');
    const r = await backup.restoreBackup(ctx, A(req), restoreBody(req), (req.headers['x-backup-password'] as string) || undefined);
    return r;
  });

  // ---------- System
  app.get(`${base}/system/info`, async (req) => ({
    version: ctx.opts.version,
    node: process.versions.node,
    sqlite: process.versions.sqlite,
    schema: ctx.db.schemaVersion(),
    dataDir: A(req).permissions.has('settings.manage') ? ctx.opts.dataDir : null,
    backup: backup.backupStatus(ctx),
    clockWarning: ctx.clockWarning(),
    integrity: ctx.getMeta('last_integrity_check'),
    platform: process.platform,
    mode: ctx.isServer ? 'server' : 'desktop',
  }));
  // Cập nhật ngay (bản cài Windows): tải, sao lưu, rồi thoát để launcher mở bộ cài
  app.post(`${base}/system/update/start`, async (req) => {
    need(req, 'settings.manage');
    return startUpdate(ctx);
  });
  app.get(`${base}/system/update/status`, async (req) => {
    need(req, 'settings.manage');
    return updateState(ctx);
  });
  app.post(`${base}/system/update/install`, async (req, reply) => {
    need(req, 'settings.manage');
    const r = await prepareInstall(ctx, A(req));
    reply.send({ ok: true, ...r });
    exitSoon(EXIT_INSTALL_UPDATE);
    return reply;
  });
  app.get(`${base}/system/update-check`, async (req) => {
    const r: Awaited<ReturnType<typeof checkForUpdate>> = await checkForUpdate(ctx);
    return 'error' in r && typeof r.error === 'string' ? { ...r, error: translateMessage(reqLang(req), r.error) } : r;
  });
  app.get(`${base}/system/diagnostics`, async (req, reply) => {
    need(req, 'settings.manage');
    return send(reply, JSON.stringify(diagnostics(ctx), null, 2), fname(reqLang(req), 'chan-doan-furniture-holoai') + '.json', 'application/json');
  });
  app.post(`${base}/system/open-external`, async (req) => {
    // Mở trình duyệt TRÊN MÁY CHẠY SERVER: chỉ có nghĩa khi chạy trên một máy.
    if (ctx.isServer) throw forbidden('Chức năng này chỉ dùng khi chạy trên một máy');
    const b = z.object({ path: z.string().regex(/^\/[\w\-/?=&.%]*$/) }).parse(req.body);
    const url = `http://127.0.0.1:${opts.port}${b.path}`;
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true, url };
  });

  // ---------- Launcher (xác thực bằng token file cục bộ)
  app.get(`${base}/launcher/status`, async () => {
    const setup = auth.isSetupDone(ctx);
    return {
      version: ctx.opts.version,
      openDrafts: setup ? (ctx.db.get<any>("SELECT COUNT(*) AS n FROM draft_orders WHERE status = 'open' AND EXISTS (SELECT 1 FROM draft_order_items i WHERE i.draft_order_id = draft_orders.id)")!.n as number) : 0,
      shiftOpen: setup ? !!shifts.currentShift(ctx) : false,
    };
  });
  app.post(`${base}/launcher/backup`, async () => {
    if (!auth.isSetupDone(ctx)) return { ok: false };
    const r = await backup.createBackup(ctx, 'thu-cong', null);
    return { ok: true, file: path.basename(r.file), external: r.external, externalError: r.externalError };
  });
  // Đặt lại mật khẩu khi chủ quên (biểu tượng cạnh đồng hồ). Danh sách dạng văn bản: mỗi dòng tên đăng nhập<TAB>họ tên.
  app.get(`${base}/launcher/accounts`, async (_req, reply) => {
    const list = auth.isSetupDone(ctx) ? topAccounts(ctx) : [];
    return reply.type('text/plain; charset=utf-8').send(list.map((a) => `${a.username}\t${a.fullName.replace(/\s+/g, ' ')}\n`).join(''));
  });
  app.post(`${base}/launcher/reset-password`, async (req) => {
    const b = (req.body ?? {}) as { username?: unknown; password?: unknown };
    resetTopPassword(ctx, String(b.username ?? ''), String(b.password ?? ''), 'launcher');
    return { ok: true };
  });
  app.post(`${base}/launcher/shutdown`, async (_req, reply) => {
    if (auth.isSetupDone(ctx)) {
      try {
        await backup.createBackup(ctx, 'thoat', null);
      } catch (e) {
        app.log.error(e);
      }
    }
    reply.send({ ok: true });
    exitSoon(0);
    return reply;
  });

}
