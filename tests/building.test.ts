// SPDX-License-Identifier: GPL-3.0-or-later
// Kiểm thử phần bán lẻ, quy đổi đơn vị, giao hàng, công nợ (khuôn chung) theo mã BR trong docs/02-dac-ta.md.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  allocateFifo,
  chainFactor,
  convertQty,
  deliveryStatus,
  dueAtFrom,
  fromBaseQty,
  priceForLevel,
  shippingFee,
  splitByUnits,
  statementTotals,
  toBaseQty,
  tripProfit,
} from '@furniture/shared';
import { Client, createProduct, idem, makeEnv, openShift, receive, type TestEnv } from './helpers.ts';
import { reconcileStock } from '../apps/server/src/application/inventory.ts';

const DAY = 86_400_000;

describe('Hàm thuần', () => {
  it('BR-01 quy đổi nhiều cấp, hệ số lẻ, làm tròn 0,001', () => {
    expect(toBaseQty(3000, 7220)).toBe(21660); // 3 cuộn vải (7,22 m/cuộn) = 21,66 m
    expect(toBaseQty(1500, 7220)).toBe(10830);
    expect(toBaseQty(2000, 20000)).toBe(40000); // 2 kiện ván = 40 tấm
    expect(toBaseQty(1000, 7500)).toBe(7500); // 1 chuyến = 7,5 m³
    expect(fromBaseQty(21660, 7220)).toBe(3000);
    expect(convertQty(1000, 1_000_000, 7220)).toBe(138504); // 1000 m vải = 138,504 cuộn
    expect(chainFactor(1000_000, 1000)).toBe(1_000_000); // hộp lớn = 1000 cái
    expect(splitByUnits(47000, [{ name: 'Tấm', factorMilli: 1000 }, { name: 'Kiện', factorMilli: 20000 }])).toEqual([
      { name: 'Kiện', qtyMilli: 2000 },
      { name: 'Tấm', qtyMilli: 7000 },
    ]);
  });

  it('BR-03 giá theo nhóm khách, thiếu giá riêng dùng giá lẻ', () => {
    const u = { retail_price_minor: 95000, contractor_price_minor: 90000, dealer_price_minor: null };
    expect(priceForLevel(u, 'retail')).toBe(95000);
    expect(priceForLevel(u, 'contractor')).toBe(90000);
    expect(priceForLevel(u, 'dealer')).toBe(95000);
  });

  it('BR-07 trạng thái giao theo phần còn lại', () => {
    const l = (q: number, d: number, c = 0) => ({ qtyMilli: q, deliveredQtyMilli: d, cancelledQtyMilli: c, returnedQtyMilli: 0 });
    expect(deliveryStatus('pickup', [l(1000, 0)])).toBe('none');
    expect(deliveryStatus('delivery', [l(1000, 0)])).toBe('pending');
    expect(deliveryStatus('delivery', [l(1000, 400)])).toBe('partial');
    expect(deliveryStatus('delivery', [l(1000, 400, 600)])).toBe('done');
  });

  it('BR-09 phí vận chuyển theo km / chuyến / miễn phí, lãi chuyến', () => {
    expect(shippingFee('per_km', 8500, 15000)).toBe(127500);
    expect(shippingFee('per_trip', 8500, 300000)).toBe(300000);
    expect(shippingFee('free', 8500, 300000)).toBe(0);
    expect(tripProfit(127500, 50000, 90000)).toBe(87500);
  });

  it('BR-15 phân bổ FIFO, nợ quá hạn', () => {
    const now = 100 * DAY;
    const charges = [
      { id: 'a', amountMinor: 1000, createdAt: 10 * DAY, dueAt: 40 * DAY },
      { id: 'b', amountMinor: 2000, createdAt: 50 * DAY, dueAt: 80 * DAY },
      { id: 'c', amountMinor: 500, createdAt: 90 * DAY, dueAt: 120 * DAY },
    ];
    const out = allocateFifo(charges, 1500, now);
    expect(out.map((o) => [o.id, o.outstandingMinor, o.overdue])).toEqual([
      ['b', 1500, true],
      ['c', 500, false],
    ]);
    expect(dueAtFrom(0, 0)).toBeNull();
    expect(dueAtFrom(0, 30)).toBe(30 * DAY);
  });

  it('BR-17 đối chiếu: đầu kỳ + tăng - giảm = cuối kỳ', () => {
    const t = statementTotals(
      [
        { at: 1, amountMinor: 500 },
        { at: 5, amountMinor: 1000 },
        { at: 6, amountMinor: -300 },
        { at: 20, amountMinor: 99 },
      ],
      3,
      10,
    );
    expect(t).toEqual({ openingMinor: 500, increaseMinor: 1000, decreaseMinor: 300, closingMinor: 1200 });
  });
});

let env: TestEnv;
let admin: Client;

beforeEach(async () => {
  env = await makeEnv();
  admin = await Client.login(env);
});
afterEach(async () => {
  await env.close();
});

async function customer(name: string, extra: Record<string, unknown> = {}) {
  return (await admin.ok<any>('POST', '/customers', { name, active: true, ...extra })).id as string;
}
async function group(level: string) {
  return (await admin.ok<any[]>('GET', '/customer-groups')).find((g) => g.priceLevel === level)!.id as string;
}
async function board() {
  return createProduct(admin, 'Ván MDF chống ẩm', [
    { unit: 'Tấm', factor: 1, retail: 95000, contractor: 90000, wholesale: 86000 },
    { unit: 'Kiện', factor: 20, retail: 1880000, contractor: 1780000, wholesale: 1700000 },
  ]);
}
async function fabric() {
  return createProduct(admin, 'Vải rèm chống nắng', [
    { unit: 'Mét', factor: 1, retail: 18500 },
    { unit: 'Cuộn', factor: 7.22, retail: 134000 },
  ]);
}
async function draftWith(c: Client, items: { productUnitId: string; qtyMilli: number }[], patch: Record<string, unknown> = {}) {
  const d = await c.ok<any>('POST', '/sales/drafts', {});
  if (Object.keys(patch).length) await c.ok('PATCH', `/sales/drafts/${d.id}`, patch);
  for (const it of items) await c.ok('POST', `/sales/drafts/${d.id}/items`, it);
  return c.ok<any>('GET', `/sales/drafts/${d.id}`);
}
async function checkout(c: Client, d: any, debtMinor = 0, headers: Record<string, string> = {}) {
  const total = d.totals.totalMinor;
  return c.req(
    'POST',
    `/sales/drafts/${d.id}/checkout`,
    { expectedVersion: d.version, payments: total - debtMinor > 0 ? [{ method: 'cash', amountMinor: total - debtMinor }] : [], debtMinor },
    { 'idempotency-key': idem(), ...headers },
  );
}
async function stockOf(productId: string) {
  return (await admin.ok<any>('GET', `/products/${productId}`)).qtyOnHandMilli as number;
}

describe('Quy đổi đơn vị và giá theo nhóm khách', () => {
  it('BR-01 bán theo cây, tồn trừ theo kg (đơn vị gốc)', async () => {
    const p = await fabric();
    await receive(admin, p.unitIdByFactor(1), 1_000_000, 15800); // 1000 kg
    await openShift(admin);
    const d = await draftWith(admin, [{ productUnitId: p.unitIdByFactor(7.22), qtyMilli: 3000 }]);
    expect(d.totals.totalMinor).toBe(402000);
    expect((await checkout(admin, d)).statusCode).toBe(201);
    expect(await stockOf(p.product.id)).toBe(1_000_000 - 21660);
    expect(reconcileStock(env.ctx)).toEqual([]);
  });

  it('BR-02 không đổi hệ số của đơn vị đã có giao dịch', async () => {
    const p = await fabric();
    await receive(admin, p.unitIdByFactor(7.22), 10000, 120000);
    const cur = p.product;
    const r = await admin.put(`/products/${cur.id}`, {
      name: cur.name,
      trackInventory: true,
      active: true,
      units: cur.units.map((u: any) => ({ ...u, factorMilli: u.factorMilli === 7220 ? 7400 : u.factorMilli })),
    });
    expect(r.statusCode).toBe(422);
  });

  it('BR-03 giá đối tác / đại lý theo nhóm khách, đổi khách thì tính lại giá', async () => {
    const p = await board();
    const tho = await customer('Anh Khoa kiến trúc sư', { groupId: await group('contractor') });
    const dl = await customer('Đại lý', { groupId: await group('dealer') });
    let d = await draftWith(admin, [{ productUnitId: p.unitIdByFactor(1), qtyMilli: 10000 }], { customerId: tho });
    expect(d.items[0].unitPriceMinor).toBe(90000);
    d = await admin.ok<any>('PATCH', `/sales/drafts/${d.id}`, { customerId: dl });
    expect(d.items[0].unitPriceMinor).toBe(86000);
    d = await admin.ok<any>('PATCH', `/sales/drafts/${d.id}`, { customerId: null });
    expect(d.items[0].unitPriceMinor).toBe(95000);
  });
});

describe('Đơn giao hàng nhiều lần', () => {
  async function setup() {
    const p = await board();
    await receive(admin, p.unitIdByFactor(1), 500_000, 80000); // 500 bao
    const cus = await customer('Anh Tư', { groupId: await group('contractor'), creditLimitMinor: 100_000_000, paymentTermDays: 30 });
    const pr = (await admin.ok<any>('POST', '/projects', { customerId: cus, name: 'Nhà phố', address: '12 đường số 7', distanceKmMilli: 8500, status: 'active' })).id as string;
    await openShift(admin);
    return { p, cus, pr };
  }
  async function deliveryOrder(s: Awaited<ReturnType<typeof setup>>, qtyMilli = 100_000, debtMinor?: number) {
    const d = await draftWith(admin, [{ productUnitId: s.p.unitIdByFactor(1), qtyMilli }], { customerId: s.cus });
    await admin.ok('PATCH', `/sales/drafts/${d.id}`, { projectId: s.pr, fulfillment: 'delivery' });
    const fresh = await admin.ok<any>('GET', `/sales/drafts/${d.id}`);
    const r = await checkout(admin, fresh, debtMinor ?? fresh.totals.totalMinor);
    expect(r.statusCode, r.body).toBe(201);
    return admin.ok<any>('GET', `/sales/${r.json().saleId}`);
  }

  it('BR-05 đơn giao giữ tồn: tồn thực chưa trừ nhưng không bán vượt tồn khả dụng', async () => {
    const s = await setup();
    const sale = await deliveryOrder(s, 450_000);
    expect(sale.fulfillment).toBe('delivery');
    expect(sale.deliveryAddress).toBe('12 đường số 7');
    expect(await stockOf(s.p.product.id)).toBe(500_000);
    const d = await draftWith(admin, [{ productUnitId: s.p.unitIdByFactor(1), qtyMilli: 60_000 }]);
    const r = await checkout(admin, d);
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('INSUFFICIENT_STOCK');
  });

  it('BR-05 đơn giao phải có khách và địa chỉ', async () => {
    const s = await setup();
    const d = await draftWith(admin, [{ productUnitId: s.p.unitIdByFactor(1), qtyMilli: 1000 }], { fulfillment: 'delivery' });
    const r = await checkout(admin, d);
    expect(r.statusCode).toBe(422);
  });

  it('BR-06 BR-07 BR-08 BR-09 giao hai chuyến, trừ tồn khi xác nhận, phí vào công nợ công trình', async () => {
    const s = await setup();
    const sale = await deliveryOrder(s, 100_000);
    const item = sale.items[0];
    // Chuyến 1: 60 bao, phí theo km
    const d1 = (await admin.ok<any>('POST', '/deliveries', { saleId: sale.id, distanceKmMilli: 8500, feeMode: 'per_km', rateMinor: 15000, loadingFeeMinor: 50000, tripCostMinor: 90000, items: [{ saleItemId: item.id, qtyMilli: 60_000 }] })).id;
    // Không lập phiếu vượt phần còn lại (60 đã lên phiếu, còn 40)
    expect((await admin.post('/deliveries', { saleId: sale.id, feeMode: 'free', items: [{ saleItemId: item.id, qtyMilli: 50_000 }] })).statusCode).toBe(422);
    let del = await admin.ok<any>('GET', `/deliveries/${d1}`);
    expect(del.shipFeeMinor).toBe(127500);
    expect(await stockOf(s.p.product.id)).toBe(500_000); // BR-06: chưa trừ khi chưa giao
    // Xác nhận: giao thiếu 2 bao (vỡ)
    del = await admin.ok<any>('POST', `/deliveries/${d1}/confirm`, { receiverName: 'Chú Năm', signed: true, items: [{ deliveryItemId: del.items[0].id, deliveredQtyMilli: 58_000, note: 'Vỡ 2 bao' }] });
    expect(del.status).toBe('delivered');
    expect(del.tripProfitMinor).toBe(127500 + 50000 - 90000);
    expect(await stockOf(s.p.product.id)).toBe(442_000);
    let after = await admin.ok<any>('GET', `/sales/${sale.id}`);
    expect(after.deliveryStatus).toBe('partial');
    expect(after.items[0].deliveredQtyMilli).toBe(58_000);
    // Gửi lại xác nhận (mất mạng) không trừ tồn lần hai
    await admin.ok('POST', `/deliveries/${d1}/confirm`, { receiverName: 'Chú Năm', signed: true, items: [{ deliveryItemId: del.items[0].id, deliveredQtyMilli: 58_000 }] });
    expect(await stockOf(s.p.product.id)).toBe(442_000);
    // Phí vận chuyển + bốc xếp ghi vào công nợ công trình
    const proj = await admin.ok<any>('GET', `/projects/${s.pr}`);
    expect(proj.debtMinor).toBe(sale.totalMinor + 177500);
    // Chuyến 2: phần còn lại 42 bao
    const d2 = (await admin.ok<any>('POST', '/deliveries', { saleId: sale.id, feeMode: 'per_trip', rateMinor: 200000, items: [{ saleItemId: item.id, qtyMilli: 42_000 }] })).id;
    const del2 = await admin.ok<any>('GET', `/deliveries/${d2}`);
    // Không giao vượt phần còn lại
    expect((await admin.post(`/deliveries/${d2}/confirm`, { receiverName: 'A', signed: true, items: [{ deliveryItemId: del2.items[0].id, deliveredQtyMilli: 43_000 }] })).statusCode).toBe(422);
    await admin.ok('POST', `/deliveries/${d2}/confirm`, { receiverName: 'A', signed: false, items: [{ deliveryItemId: del2.items[0].id, deliveredQtyMilli: 42_000 }] });
    after = await admin.ok<any>('GET', `/sales/${sale.id}`);
    expect(after.deliveryStatus).toBe('done');
    expect(after.cogsMinor).toBe(100 * 80000);
    expect(reconcileStock(env.ctx)).toEqual([]);
    // Phiếu đã giao không hủy được
    expect((await admin.post(`/deliveries/${d2}/cancel`, { reason: 'thử hủy' })).statusCode).toBe(409);
  });

  it('BR-10 trả hàng: không vượt đã giao, cộng tồn, giảm công nợ', async () => {
    const s = await setup();
    const sale = await deliveryOrder(s, 20_000);
    const item = sale.items[0];
    const d1 = (await admin.ok<any>('POST', '/deliveries', { saleId: sale.id, feeMode: 'free', items: [{ saleItemId: item.id, qtyMilli: 10_000 }] })).id;
    const del = await admin.ok<any>('GET', `/deliveries/${d1}`);
    await admin.ok('POST', `/deliveries/${d1}/confirm`, { receiverName: 'A', signed: true, items: [{ deliveryItemId: del.items[0].id, deliveredQtyMilli: 10_000 }] });
    const before = (await admin.ok<any>('GET', `/customers/${s.cus}`)).debtBalanceMinor;
    const over = await admin.post(`/sales/${sale.id}/returns`, { kind: 'return', refundMethod: 'debt', reason: 'Thừa hàng', items: [{ saleItemId: item.id, qtyMilli: 11_000 }] }, { 'idempotency-key': idem() });
    expect(over.statusCode).toBe(422);
    const key = idem();
    const r = await admin.ok<any>('POST', `/sales/${sale.id}/returns`, { kind: 'return', refundMethod: 'debt', reason: 'Thừa hàng', items: [{ saleItemId: item.id, qtyMilli: 3_000 }] }, { 'idempotency-key': key });
    expect(r.amountMinor).toBe(3 * 90000);
    // Gửi trùng không ghi hai lần
    await admin.ok('POST', `/sales/${sale.id}/returns`, { kind: 'return', refundMethod: 'debt', reason: 'Thừa hàng', items: [{ saleItemId: item.id, qtyMilli: 3_000 }] }, { 'idempotency-key': key });
    expect(await stockOf(s.p.product.id)).toBe(500_000 - 10_000 + 3_000);
    expect((await admin.ok<any>('GET', `/customers/${s.cus}`)).debtBalanceMinor).toBe(before - 270000);
    expect(reconcileStock(env.ctx)).toEqual([]);
  });

  it('BR-11 hủy phần chưa giao: không đụng tồn, đơn thành đã giao đủ', async () => {
    const s = await setup();
    const sale = await deliveryOrder(s, 20_000);
    const item = sale.items[0];
    const d1 = (await admin.ok<any>('POST', '/deliveries', { saleId: sale.id, feeMode: 'free', items: [{ saleItemId: item.id, qtyMilli: 15_000 }] })).id;
    const del = await admin.ok<any>('GET', `/deliveries/${d1}`);
    // Phần đã lên phiếu giao không hủy được
    expect((await admin.post(`/sales/${sale.id}/returns`, { kind: 'cancel', refundMethod: 'debt', reason: 'Khách đổi ý', items: [{ saleItemId: item.id, qtyMilli: 6_000 }] }, { 'idempotency-key': idem() })).statusCode).toBe(422);
    await admin.ok('POST', `/deliveries/${d1}/confirm`, { receiverName: 'A', signed: true, items: [{ deliveryItemId: del.items[0].id, deliveredQtyMilli: 15_000 }] });
    await admin.ok('POST', `/sales/${sale.id}/returns`, { kind: 'cancel', refundMethod: 'debt', reason: 'Khách đổi ý', items: [{ saleItemId: item.id, qtyMilli: 5_000 }] }, { 'idempotency-key': idem() });
    const after = await admin.ok<any>('GET', `/sales/${sale.id}`);
    expect(after.deliveryStatus).toBe('done');
    expect(await stockOf(s.p.product.id)).toBe(485_000);
  });

  it('BR-20 không hủy đơn đã giao một phần', async () => {
    const s = await setup();
    const sale = await deliveryOrder(s, 10_000);
    const d1 = (await admin.ok<any>('POST', '/deliveries', { saleId: sale.id, feeMode: 'free', items: [{ saleItemId: sale.items[0].id, qtyMilli: 5_000 }] })).id;
    const del = await admin.ok<any>('GET', `/deliveries/${d1}`);
    await admin.ok('POST', `/deliveries/${d1}/confirm`, { receiverName: 'A', signed: true, items: [{ deliveryItemId: del.items[0].id, deliveredQtyMilli: 5_000 }] });
    expect((await admin.post(`/sales/${sale.id}/void`, { reason: 'Hủy thử' })).statusCode).toBe(409);
  });
});

describe('Công nợ', () => {
  it('BR-12 BR-16 công nợ theo công trình, thu từng phần không vượt nợ công trình', async () => {
    const p = await board();
    await receive(admin, p.unitIdByFactor(1), 100_000, 80000);
    const cus = await customer('Anh Tư');
    const a = (await admin.ok<any>('POST', '/projects', { customerId: cus, name: 'CT A', address: 'A', status: 'active' })).id;
    const b = (await admin.ok<any>('POST', '/projects', { customerId: cus, name: 'CT B', address: 'B', status: 'active' })).id;
    await openShift(admin);
    for (const [pr, q] of [
      [a, 10_000],
      [b, 5_000],
    ] as const) {
      const d = await draftWith(admin, [{ productUnitId: p.unitIdByFactor(1), qtyMilli: q }], { customerId: cus });
      await admin.ok('PATCH', `/sales/drafts/${d.id}`, { projectId: pr });
      const f = await admin.ok<any>('GET', `/sales/drafts/${d.id}`);
      expect((await checkout(admin, f, f.totals.totalMinor)).statusCode).toBe(201);
    }
    expect((await admin.ok<any>('GET', `/projects/${a}`)).debtMinor).toBe(950000);
    expect((await admin.ok<any>('GET', `/projects/${b}`)).debtMinor).toBe(475000);
    expect((await admin.ok<any>('GET', `/customers/${cus}`)).debtBalanceMinor).toBe(1425000);
    const over = await admin.post(`/customers/${cus}/debt-payments`, { amountMinor: 500000, method: 'cash', projectId: b }, { 'idempotency-key': idem() });
    expect(over.statusCode).toBe(422);
    await admin.ok('POST', `/customers/${cus}/debt-payments`, { amountMinor: 400000, method: 'cash', projectId: a }, { 'idempotency-key': idem() });
    expect((await admin.ok<any>('GET', `/projects/${a}`)).debtMinor).toBe(550000);
    // Dự án khác khách thì không gắn vào đơn được
    const other = await customer('Người khác');
    const d = await draftWith(admin, [], { customerId: other });
    expect((await admin.patch(`/sales/drafts/${d.id}`, { projectId: a })).statusCode).toBe(422);
  });

  it('BR-13 vượt hạn mức nợ bị chặn, cần quản lý duyệt', async () => {
    const p = await board();
    await receive(admin, p.unitIdByFactor(1), 100_000, 80000);
    await admin.ok('POST', '/admin/users', { username: 'banhang', fullName: 'Bán hàng', role: 'cashier', password: 'cashier123', pin: '5555', active: true });
    const cashier = await Client.login(env, 'banhang', 'cashier123');
    const cus = await customer('Chị Lan', { creditLimitMinor: 500000 });
    await openShift(admin);
    const d = await draftWith(cashier, [{ productUnitId: p.unitIdByFactor(1), qtyMilli: 10_000 }], { customerId: cus });
    const r = await checkout(cashier, d, d.totals.totalMinor);
    expect(r.statusCode).toBe(428);
    const tok = (await admin.ok<any>('POST', '/auth/approve', { username: 'admin', pin: '1234', permission: 'debt.override_limit' })).token;
    const r2 = await checkout(cashier, await cashier.ok<any>('GET', `/sales/drafts/${d.id}`), d.totals.totalMinor, { 'x-approval-token': tok });
    expect(r2.statusCode).toBe(201);
  });

  it('BR-14 BR-15 khách có nợ quá hạn thì bán nợ thêm phải duyệt; thu nợ trừ khoản cũ trước', async () => {
    const p = await board();
    await receive(admin, p.unitIdByFactor(1), 100_000, 80000);
    await admin.ok('POST', '/admin/users', { username: 'banhang', fullName: 'Bán hàng', role: 'cashier', password: 'cashier123', pin: '5555', active: true });
    const cashier = await Client.login(env, 'banhang', 'cashier123');
    const cus = await customer('Anh Ba', { paymentTermDays: 10 });
    await openShift(admin);
    const d1 = await draftWith(cashier, [{ productUnitId: p.unitIdByFactor(1), qtyMilli: 2_000 }], { customerId: cus });
    expect((await checkout(cashier, d1, d1.totals.totalMinor)).statusCode).toBe(201);
    env.clock.now += 11 * DAY;
    admin = await Client.login(env);
    const cashier2 = await Client.login(env, 'banhang', 'cashier123');
    const out = await admin.ok<any[]>('GET', `/customers/${cus}/outstanding`);
    expect(out[0].overdue).toBe(true);
    const due = await admin.ok<any[]>('GET', '/building/reports/debt-due?days=0');
    expect(due.length).toBe(1);
    const d2 = await draftWith(cashier2, [{ productUnitId: p.unitIdByFactor(1), qtyMilli: 1_000 }], { customerId: cus });
    expect((await checkout(cashier2, d2, d2.totals.totalMinor)).statusCode).toBe(428);
    // Thu hết khoản cũ => hết quá hạn, bán nợ tiếp bình thường
    await admin.ok('POST', `/customers/${cus}/debt-payments`, { amountMinor: 190000, method: 'cash' }, { 'idempotency-key': idem() });
    expect((await checkout(cashier2, await cashier2.ok<any>('GET', `/sales/drafts/${d2.id}`), d2.totals.totalMinor)).statusCode).toBe(201);
  });

  it('BR-17 đối chiếu công nợ theo kỳ', async () => {
    const cus = await customer('Anh Năm', { openingDebtMinor: 1_000_000 });
    env.clock.now += 2 * DAY;
    admin = await Client.login(env);
    await openShift(admin);
    await admin.ok('POST', `/customers/${cus}/debt-payments`, { amountMinor: 300000, method: 'cash' }, { 'idempotency-key': idem() });
    const st = await admin.ok<any>('GET', `/customers/${cus}/statement?from=2026-12-15&to=2026-12-16`);
    expect(st.openingMinor).toBe(1_000_000);
    expect(st.decreaseMinor).toBe(300000);
    expect(st.closingMinor).toBe(700000);
    expect(st.entries.length).toBe(1);
  });

  it('BR-18 BR-19 công nợ NCC: nhập ghi tăng, trả tiền mặt trừ vào tiền ca', async () => {
    const p = await board();
    const sup = (await admin.ok<any>('POST', '/suppliers', { name: 'NCC ván', active: true })).id;
    const r = await admin.ok<any>('POST', '/inventory/receipts', { supplierId: sup, items: [{ productUnitId: p.unitIdByFactor(1), qtyMilli: 100_000, unitCostMinor: 80000 }] });
    await admin.ok('POST', `/inventory/receipts/${r.id}/confirm`);
    expect((await admin.ok<any[]>('GET', '/suppliers')).find((s) => s.id === sup).debtBalanceMinor).toBe(8_000_000);
    const shift = await openShift(admin, 10_000_000);
    expect((await admin.post(`/suppliers/${sup}/payments`, { amountMinor: 9_000_000, method: 'cash' }, { 'idempotency-key': idem() })).statusCode).toBe(422);
    await admin.ok('POST', `/suppliers/${sup}/payments`, { amountMinor: 3_000_000, method: 'cash' }, { 'idempotency-key': idem() });
    await admin.ok('POST', `/suppliers/${sup}/payments`, { amountMinor: 1_000_000, method: 'bank_transfer' }, { 'idempotency-key': idem() });
    expect((await admin.ok<any[]>('GET', `/suppliers/${sup}/ledger`)).at(-1).balanceMinor).toBe(4_000_000);
    const sum = await admin.ok<any>('GET', `/shifts/${shift.id}`);
    expect(sum.supplierPaidCashMinor).toBe(3_000_000);
    expect(sum.expectedCashMinor).toBe(7_000_000);
  });
});

describe('Kiểm soát chung', () => {
  it('BR-21 phiếu kiểm kê nháp sửa được số đếm', async () => {
    const p = await board();
    await receive(admin, p.unitIdByFactor(1), 10_000, 80000);
    const c = await admin.ok<any>('POST', '/inventory/counts', {});
    const cnt = await admin.ok<any>('GET', `/inventory/counts/${c.id}`);
    expect(cnt.status).toBe('draft');
    await admin.ok('PATCH', `/inventory/counts/${c.id}/items`, { items: [{ variantId: p.product.variantId, countedQtyMilli: 9_000 }] });
  });

  it('BR-22 thủ kho không bán hàng, không xem báo cáo; kế toán không nhập kho', async () => {
    await admin.ok('POST', '/admin/users', { username: 'thukho', fullName: 'Thủ kho', role: 'storekeeper', password: 'storekeeper1', pin: '1111', active: true });
    await admin.ok('POST', '/admin/users', { username: 'ketoan', fullName: 'Kế toán', role: 'accountant', password: 'accountant1', pin: '2222', active: true });
    const sk = await Client.login(env, 'thukho', 'storekeeper1');
    const ac = await Client.login(env, 'ketoan', 'accountant1');
    expect((await sk.post('/sales/drafts', {})).statusCode).toBe(403);
    expect((await sk.get('/reports/summary')).statusCode).toBe(403);
    expect((await sk.get('/deliveries')).statusCode).toBe(200);
    expect((await ac.post('/inventory/receipts', { items: [] })).statusCode).toBe(403);
    expect((await ac.get('/building/reports/projects')).statusCode).toBe(200);
  });
});
