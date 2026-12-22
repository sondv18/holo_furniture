// SPDX-License-Identifier: GPL-3.0-or-later
// Kiểm thử nghiệp vụ cửa hàng nội thất theo mã BR-30 .. BR-49 trong docs/02-dac-ta.md.
// Không phụ thuộc múi giờ máy: mọi thời điểm là mili-giây UTC dựng bằng Date.UTC.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMonths,
  billableQty,
  canAdvanceItem,
  depositRequired,
  inWarranty,
  orderBalance,
  orderProgressPct,
  quoteTotals,
  settlementOf,
  slotsOverlap,
  teamOnTime,
  warrantyUntil,
} from '@furniture/shared';
import { Client, createProduct, idem, makeEnv, openShift, receive, type TestEnv } from './helpers.ts';

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 15, 1, 0, 0); // 08:00 giờ VN ngày 15/12/2026

// ---------------------------------------------------------------- hàm thuần
describe('BR-31 khối lượng tính tiền theo kích thước', () => {
  it('theo cái / m² / mét dài', () => {
    expect(billableQty('unit', 0, 0, 2000)).toBe(2000);
    expect(billableQty('m2', 2400, 2700, 1000)).toBe(6480); // tủ áo 2,4 x 2,7 m = 6,48 m²
    expect(billableQty('m2', 1200, 600, 3000)).toBe(2160); // 3 tấm 1,2 x 0,6 = 2,16 m²
    expect(billableQty('m', 3250, 0, 1000)).toBe(3250); // tủ bếp dưới 3,25 mét dài
    expect(billableQty('m', 0, 0, 1000)).toBe(0);
  });
});

describe('BR-32 tổng báo giá, chiết khấu, cọc tối thiểu', () => {
  it('chiết khấu không vượt tạm tính; lãi dự kiến = tổng - giá vốn', () => {
    const lines = [
      { basis: 'm2' as const, widthMm: 2400, heightMm: 2700, qtyMilli: 1000, unitPriceMinor: 3_500_000, unitCostMinor: 2_300_000 },
      { basis: 'unit' as const, widthMm: 0, heightMm: 0, qtyMilli: 2000, unitPriceMinor: 850_000, unitCostMinor: 500_000 },
    ];
    const t = quoteTotals(lines, 680_000);
    expect(t.subtotalMinor).toBe(22_680_000 + 1_700_000);
    expect(t.totalMinor).toBe(24_380_000 - 680_000);
    expect(t.costMinor).toBe(14_904_000 + 1_000_000);
    expect(t.marginMinor).toBe(t.totalMinor - t.costMinor);
    expect(quoteTotals(lines, 999_999_999).discountMinor).toBe(t.subtotalMinor);
  });
  it('cọc = tổng x tỷ lệ, làm tròn lên nghìn, không vượt tổng', () => {
    expect(depositRequired(23_700_000, 3000)).toBe(7_110_000);
    expect(depositRequired(1_234_567, 3000)).toBe(371_000);
    expect(depositRequired(500, 10_000)).toBe(500);
    expect(depositRequired(1_000_000, 0)).toBe(0);
  });
});

describe('BR-37 bước chuyển tiến độ hạng mục theo nguồn hàng', () => {
  it('chờ → đặt NCC / sản xuất / sẵn sàng tùy nguồn; đặt/sản xuất → sẵn sàng', () => {
    expect(canAdvanceItem('waiting', 'ordered', 'supplier')).toBe(true);
    expect(canAdvanceItem('waiting', 'ordered', 'production')).toBe(false);
    expect(canAdvanceItem('waiting', 'producing', 'production')).toBe(true);
    expect(canAdvanceItem('waiting', 'ready', 'stock')).toBe(true);
    expect(canAdvanceItem('waiting', 'ready', 'supplier')).toBe(false);
    expect(canAdvanceItem('producing', 'ready', 'production')).toBe(true);
    expect(canAdvanceItem('ready', 'ordered', 'supplier')).toBe(false);
    expect(orderProgressPct(['waiting', 'accepted', 'cancelled'])).toBe(50);
  });
});

describe('BR-41 lịch trùng giờ', () => {
  it('hai khoảng giao nhau là trùng; chạm đầu cuối không trùng', () => {
    expect(slotsOverlap({ startAt: T0, endAt: T0 + 3 * H }, { startAt: T0 + 2 * H, endAt: T0 + 4 * H })).toBe(true);
    expect(slotsOverlap({ startAt: T0, endAt: T0 + 3 * H }, { startAt: T0 + 3 * H, endAt: T0 + 4 * H })).toBe(false);
    expect(slotsOverlap({ startAt: T0, endAt: T0 + 8 * H }, { startAt: T0 + H, endAt: T0 + 2 * H })).toBe(true);
  });
});

describe('BR-44 hạn bảo hành theo tháng lịch', () => {
  it('cộng tháng giữ giờ, ngày cuối tháng lùi về cuối tháng', () => {
    expect(addMonths(Date.UTC(2026, 0, 31, 2), 1)).toBe(Date.UTC(2026, 1, 28, 2));
    expect(addMonths(Date.UTC(2026, 11, 15, 1), 12)).toBe(Date.UTC(2027, 11, 15, 1));
    expect(warrantyUntil(T0, 0)).toBeNull();
    const until = warrantyUntil(T0, 12)!;
    expect(inWarranty(until, until)).toBe(true);
    expect(inWarranty(until + 1, until)).toBe(false);
    expect(inWarranty(T0, null)).toBe(false);
  });
});

describe('BR-45 số tiền quyết toán', () => {
  it('còn thiếu ghi nợ, trả thừa phải hoàn', () => {
    const m = { contractMinor: 20_000_000, approvedChangesMinor: 1_500_000, paidMinor: 15_000_000, refundedMinor: 0 };
    expect(orderBalance(m).remainingMinor).toBe(6_500_000);
    expect(settlementOf(m)).toEqual({ debtMinor: 6_500_000, refundDueMinor: 0 });
    expect(settlementOf({ ...m, approvedChangesMinor: -6_000_000 })).toEqual({ debtMinor: 0, refundDueMinor: 1_000_000 });
  });
});

describe('BR-48 tỷ lệ đúng hẹn của đội', () => {
  it('xong trước giờ kết thúc + 30 phút là đúng hẹn', () => {
    const r = teamOnTime([
      { status: 'done', endAt: T0, doneAt: T0 + 20 * 60_000 },
      { status: 'done', endAt: T0, doneAt: T0 + 2 * H },
      { status: 'cancelled', endAt: T0, doneAt: null },
      { status: 'planned', endAt: T0, doneAt: null },
    ]);
    expect(r).toEqual({ done: 2, onTime: 1, onTimePct: 50 });
  });
});

// ---------------------------------------------------------------- luồng API
describe('Luồng nội thất qua API', () => {
  let env: TestEnv;
  let admin: Client;
  let customerId: string;
  let projectId: string;
  let supplierId: string;

  const quoteBody = (over: Record<string, unknown> = {}) => ({
    discountMinor: 380_000,
    validUntil: T0 + 30 * 24 * H,
    designNote: 'Phương án A, gỗ MDF chống ẩm',
    items: [
      {
        name: 'Tủ áo cánh lùa',
        area: 'Phòng ngủ chính',
        material: 'MDF chống ẩm phủ melamine',
        color: 'Vân sồi',
        widthMm: 2400,
        heightMm: 2700,
        depthMm: 600,
        qtyMilli: 1000,
        priceBasis: 'm2',
        unitName: 'm²',
        unitPriceMinor: 3_500_000,
        unitCostMinor: 2_300_000,
        supplyKind: 'production',
        needsInstall: true,
        warrantyMonths: 24,
      },
      {
        name: 'Tủ bếp dưới',
        area: 'Bếp',
        material: 'Gỗ nhựa',
        color: 'Trắng',
        widthMm: 3200,
        heightMm: 810,
        depthMm: 580,
        qtyMilli: 1000,
        priceBasis: 'm',
        unitName: 'Mét',
        unitPriceMinor: 4_200_000,
        unitCostMinor: 2_900_000,
        supplyKind: 'supplier',
        needsInstall: true,
        warrantyMonths: 12,
      },
      {
        name: 'Ghế ăn',
        area: 'Bếp',
        widthMm: 0,
        heightMm: 0,
        depthMm: 0,
        qtyMilli: 4000,
        priceBasis: 'unit',
        unitName: 'Cái',
        unitPriceMinor: 850_000,
        unitCostMinor: 520_000,
        supplyKind: 'stock',
        needsInstall: false,
        warrantyMonths: 6,
      },
    ],
    ...over,
  });

  /** Đổi giờ máy chủ thử rồi đăng nhập lại (phiên hết hạn khi nhàn rỗi quá lâu). */
  const at = async (t: number) => {
    env.clock.now = t;
    admin = await Client.login(env);
  };

  beforeAll(async () => {
    env = await makeEnv();
    env.clock.now = T0;
    admin = await Client.login(env);
    customerId = (await admin.ok<any>('POST', '/customers', { name: 'Chị Hoa căn hộ', phone: '0900000101', creditLimitMinor: 0, paymentTermDays: 10, active: true })).id;
    projectId = (await admin.ok<any>('POST', '/projects', { customerId, name: 'Căn hộ tầng 12', address: 'Tòa mẫu, quận mẫu', status: 'active' })).id;
    supplierId = (await admin.ok<any>('POST', '/suppliers', { name: 'Xưởng tủ bếp mẫu', active: true })).id;
  });
  afterAll(async () => {
    await env.close();
  });

  it('BR-30 đo đạc: lưu kích thước mm, ảnh hiện trường, xóa mềm', async () => {
    const m = await admin.ok<any>('POST', `/fu/projects/${projectId}/measurements`, {
      area: 'Phòng ngủ chính',
      itemName: 'Hốc tủ áo',
      widthMm: 2400,
      heightMm: 2700,
      depthMm: 600,
      qtyMilli: 1000,
      measuredAt: T0,
    });
    const bad = await admin.post(`/fu/projects/${projectId}/measurements`, { area: 'Bếp', itemName: 'Tường', widthMm: -1, heightMm: 0, depthMm: 0, qtyMilli: 1000, measuredAt: T0 });
    expect(bad.statusCode).toBe(422);
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const ph = await admin.ok<any>('POST', `/fu/projects/${projectId}/photos`, { measurementId: m.id, caption: 'Hốc tủ', dataUrl: png });
    const img = await admin.get(`/fu/photos/${ph.id}`);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    const list = await admin.ok<any[]>('GET', `/fu/projects/${projectId}/measurements`);
    expect(list[0].photoCount).toBe(1);
    const m2 = await admin.ok<any>('POST', `/fu/projects/${projectId}/measurements`, { area: 'Bếp', itemName: 'Tường bếp', widthMm: 3200, heightMm: 0, depthMm: 0, qtyMilli: 1000, measuredAt: T0 });
    await admin.ok('DELETE', `/fu/projects/${projectId}/measurements/${m2.id}`);
    expect((await admin.ok<any[]>('GET', `/fu/projects/${projectId}/measurements`)).length).toBe(1);
  });

  let q1: string;
  let q2: string;
  it('BR-31/BR-32 báo giá tính theo m², mét dài, cái; cọc 30%', async () => {
    const bad = await admin.post(`/fu/projects/${projectId}/quotes`, quoteBody({ items: [{ ...quoteBody().items[0], heightMm: 0 }] }));
    expect(bad.statusCode).toBe(422);
    q1 = (await admin.ok<any>('POST', `/fu/projects/${projectId}/quotes`, quoteBody())).id;
    const q = await admin.ok<any>('GET', `/fu/quotes/${q1}`);
    expect(q.versionNo).toBe(1);
    expect(q.items.map((i: any) => i.billableMilli)).toEqual([6480, 3200, 4000]);
    expect(q.subtotalMinor).toBe(22_680_000 + 13_440_000 + 3_400_000);
    expect(q.totalMinor).toBe(39_520_000 - 380_000);
    expect(q.depositRequiredMinor).toBe(depositRequired(39_140_000, 3000));
  });

  it('BR-33 phiên bản mới thay thế bản cũ; bản đã thay thế không sửa được', async () => {
    q2 = (await admin.ok<any>('POST', `/fu/quotes/${q1}/copy`)).id;
    const v1 = await admin.ok<any>('GET', `/fu/quotes/${q1}`);
    const v2 = await admin.ok<any>('GET', `/fu/quotes/${q2}`);
    expect(v1.status).toBe('superseded');
    expect(v2.versionNo).toBe(2);
    expect((await admin.put(`/fu/quotes/${q1}`, quoteBody())).statusCode).toBe(409);
    await admin.ok('PUT', `/fu/quotes/${q2}`, quoteBody({ discountMinor: 0 }));
    expect((await admin.ok<any>('GET', `/fu/quotes/${q2}`)).totalMinor).toBe(39_520_000);
  });

  it('BR-34/BR-35/BR-36 chưa duyệt thiết kế thì không lên đơn; từ chối cần lý do; hết hạn không chốt', async () => {
    await admin.ok('POST', `/fu/quotes/${q2}/send`);
    expect((await admin.post(`/fu/quotes/${q2}/design-reject`, { note: '' })).statusCode).toBe(422);
    await admin.ok('POST', `/fu/quotes/${q2}/approve`, { note: 'Khách đồng ý giá' });
    const r = await admin.post('/fu/orders', { quoteId: q2 });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('DESIGN_NOT_APPROVED');

    // báo giá hết hiệu lực
    const pr2 = (await admin.ok<any>('POST', '/projects', { customerId, name: 'Nhà phố (thử hết hạn)', status: 'active' })).id;
    const qx = (await admin.ok<any>('POST', `/fu/projects/${pr2}/quotes`, quoteBody({ validUntil: T0 - H }))).id;
    expect((await admin.post(`/fu/quotes/${qx}/approve`, {})).json().code).toBe('QUOTE_EXPIRED');
    expect((await admin.post(`/fu/quotes/${qx}/reject`, { note: '' })).statusCode).toBe(422);
    await admin.ok('POST', `/fu/quotes/${qx}/reject`, { note: 'Khách chọn bên khác' });
  });

  let orderId: string;
  let items: any[];
  it('BR-36 lên đơn từ báo giá đã chốt + thiết kế đã duyệt; mỗi báo giá một đơn; không tạo phiên bản khi đã có đơn', async () => {
    await admin.ok('POST', `/fu/quotes/${q2}/design-approve`, { note: 'Khách ký bản vẽ' });
    orderId = (await admin.ok<any>('POST', '/fu/orders', { quoteId: q2, expectedDoneAt: T0 + 20 * 24 * H })).id;
    expect((await admin.post('/fu/orders', { quoteId: q2 })).json().code).toBe('ORDER_EXISTS');
    expect((await admin.post(`/fu/projects/${projectId}/quotes`, quoteBody())).json().code).toBe('ORDER_EXISTS');
    const o = await admin.ok<any>('GET', `/fu/orders/${orderId}`);
    items = o.items;
    expect(o.money.contractMinor).toBe(39_520_000);
    expect(items.reduce((s: number, i: any) => s + i.lineTotalMinor, 0)).toBe(39_520_000);
    expect(o.money.depositRequiredMinor).toBe(11_856_000);
    expect(o.progressPct).toBe(0);
  });

  it('BR-38 chưa đủ cọc thì đặt hàng / sản xuất cần quản lý duyệt (nhân viên bị hỏi PIN)', async () => {
    await admin.ok('POST', '/admin/users', { username: 'tuvan', fullName: 'Tư vấn', role: 'cashier', password: 'tuvan12345', pin: '2222', active: true });
    const staff = await Client.login(env, 'tuvan', 'tuvan12345');
    const r = await staff.post(`/fu/orders/${orderId}/items/${items[0].id}/advance`, { status: 'producing' });
    expect(r.statusCode).toBe(428);
    expect(r.json().details.permission).toBe('orders.settle');
  });

  it('BR-39 thu cọc cần ca mở, chống gửi trùng, không thu vượt còn lại', async () => {
    const key = idem();
    const noShift = await admin.post(`/fu/orders/${orderId}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 12_000_000 }, { 'idempotency-key': key });
    expect(noShift.json().code).toBe('SHIFT_REQUIRED');
    await openShift(admin, 1_000_000);
    const a = await admin.ok<any>('POST', `/fu/orders/${orderId}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 12_000_000 }, { 'idempotency-key': key });
    const b = await admin.ok<any>('POST', `/fu/orders/${orderId}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 12_000_000 }, { 'idempotency-key': key });
    expect(b.docNo).toBe(a.docNo);
    const over = await admin.post(`/fu/orders/${orderId}/payments`, { kind: 'payment', method: 'cash', amountMinor: 30_000_000 }, { 'idempotency-key': idem() });
    expect(over.statusCode).toBe(422);
    const o = await admin.ok<any>('GET', `/fu/orders/${orderId}`);
    expect(o.money.netPaidMinor).toBe(12_000_000);
    expect(o.payments).toHaveLength(1);
  });

  it('BR-37 tiến độ: sản xuất → sẵn sàng; đặt NCC → về ghi nợ NCC; hàng có sẵn xuất kho', async () => {
    const prod = await createProduct(admin, 'Ghế ăn gỗ sồi', [{ unit: 'Cái', factor: 1, retail: 850_000 }]);
    await receive(admin, prod.unitIdByFactor(1), 3000, 500_000);
    // gắn sản phẩm cho dòng ghế: qua phiên bản mới không được (đã có đơn) → kiểm tra xuất kho bằng đơn thứ hai
    await admin.ok('POST', `/fu/orders/${orderId}/items/${items[0].id}/advance`, { status: 'producing', expectedAt: T0 + 7 * 24 * H });
    await admin.ok('POST', `/fu/orders/${orderId}/items/${items[0].id}/advance`, { status: 'ready', actualCostMinor: 14_500_000 });
    expect((await admin.post(`/fu/orders/${orderId}/items/${items[1].id}/advance`, { status: 'ordered' })).statusCode).toBe(422);
    await admin.ok('POST', `/fu/orders/${orderId}/items/${items[1].id}/advance`, { status: 'ordered', supplierId });
    await admin.ok('POST', `/fu/orders/${orderId}/items/${items[1].id}/advance`, { status: 'ready', actualCostMinor: 9_000_000 });
    const sup = await admin.ok<any>('GET', `/suppliers/${supplierId}/ledger`);
    expect(JSON.stringify(sup)).toContain('9000000');
    expect((await admin.post(`/fu/orders/${orderId}/items/${items[2].id}/advance`, { status: 'producing' })).statusCode).toBe(409);
    await admin.ok('POST', `/fu/orders/${orderId}/items/${items[2].id}/advance`, { status: 'ready', actualCostMinor: 2_080_000 });

    // đơn thứ hai: hàng có sẵn gắn sản phẩm, tồn 3 cái nhưng cần 4 → chặn
    const pr3 = (await admin.ok<any>('POST', '/projects', { customerId, name: 'Văn phòng (ghế có sẵn)', status: 'active' })).id;
    const body = quoteBody({ discountMinor: 0, items: [{ ...quoteBody().items[2], productId: prod.product.id }] });
    const qq = (await admin.ok<any>('POST', `/fu/projects/${pr3}/quotes`, body)).id;
    await admin.ok('POST', `/fu/quotes/${qq}/design-approve`);
    await admin.ok('POST', `/fu/quotes/${qq}/approve`);
    const o2 = (await admin.ok<any>('POST', '/fu/orders', { quoteId: qq })).id;
    const it2 = (await admin.ok<any>('GET', `/fu/orders/${o2}`)).items[0];
    await admin.ok('POST', `/fu/orders/${o2}/payments`, { kind: 'deposit', method: 'bank_transfer', amountMinor: 1_020_000 }, { 'idempotency-key': idem() });
    const short = await admin.post(`/fu/orders/${o2}/items/${it2.id}/advance`, { status: 'ready' });
    expect(short.json().code).toBe('INSUFFICIENT_STOCK');
    await receive(admin, prod.unitIdByFactor(1), 1000, 500_000);
    await admin.ok('POST', `/fu/orders/${o2}/items/${it2.id}/advance`, { status: 'ready' });
    const after = (await admin.ok<any>('GET', `/fu/orders/${o2}`)).items[0];
    expect(after.actualCostMinor).toBe(2_000_000);
    const bal = await admin.ok<any>('GET', `/products/${prod.product.id}`);
    expect(bal.qtyOnHandMilli).toBe(0);
  });

  let teamA: string;
  let teamB: string;
  let jobDeliver: string;
  let jobInstall: string;
  it('BR-41 lịch giao/lắp chống trùng đội, hạng mục phải sẵn sàng, không xếp hai lần', async () => {
    teamA = (await admin.ok<any>('POST', '/fu/teams', { name: 'Đội lắp A', leader: 'Anh Bình', active: true })).id;
    teamB = (await admin.ok<any>('POST', '/fu/teams', { name: 'Đội lắp B', active: true })).id;
    const busyOther = (await admin.ok<any>('POST', '/projects', { customerId, name: 'Công trình khác', status: 'active' })).id;
    void busyOther;
    jobDeliver = (
      await admin.ok<any>('POST', '/fu/jobs', { orderId, kind: 'delivery', teamId: teamA, startAt: T0 + 24 * H, endAt: T0 + 26 * H, itemIds: [items[2].id], costMinor: 300_000 })
    ).id;
    const clash = await admin.post('/fu/jobs', { orderId, kind: 'install', teamId: teamA, startAt: T0 + 25 * H, endAt: T0 + 30 * H, itemIds: [items[0].id] });
    expect(clash.statusCode).toBe(409);
    expect(clash.json().code).toBe('TEAM_BUSY');
    // chạm giờ kết thúc không tính trùng
    jobInstall = (
      await admin.ok<any>('POST', '/fu/jobs', { orderId, kind: 'install', teamId: teamA, startAt: T0 + 26 * H, endAt: T0 + 32 * H, itemIds: [items[0].id, items[1].id], costMinor: 1_200_000 })
    ).id;
    const dup = await admin.post('/fu/jobs', { orderId, kind: 'install', teamId: teamB, startAt: T0 + 26 * H, endAt: T0 + 30 * H, itemIds: [items[0].id] });
    expect(dup.json().code).toBe('ITEM_SCHEDULED');
    const notReady = await admin.post('/fu/jobs', { orderId, kind: 'delivery', teamId: teamB, startAt: T0 + 40 * H, endAt: T0 + 41 * H, itemIds: [items[2].id] });
    expect(notReady.json().code).toBe('ITEM_SCHEDULED');
    // đổi lịch sang đội B, kiểm tra trùng lại
    await admin.ok('POST', `/fu/jobs/${jobInstall}/reschedule`, { teamId: teamB, startAt: T0 + 25 * H, endAt: T0 + 31 * H, reason: 'Đội A bận việc khác' });
    const jobs = await admin.ok<any[]>('GET', `/fu/jobs?teamId=${teamB}`);
    expect(jobs[0].startAt).toBe(T0 + 25 * H); // lưu mili-giây UTC đúng như gửi
  });

  it('BR-42/BR-43 giao từng phần, lắp xong mới nghiệm thu; lỗi ghi rõ; đạt mới bắt đầu bảo hành', async () => {
    const early = await admin.post(`/fu/orders/${orderId}/acceptances`, { signerName: 'Chị Hoa', items: [{ orderItemId: items[0].id, ok: true }] });
    expect(early.json().code).toBe('ITEM_NOT_INSTALLED');
    await at(T0 + 25.5 * H);
    await admin.ok('POST', `/fu/jobs/${jobDeliver}/done`, {});
    await at(T0 + 30 * H);
    await admin.ok('POST', `/fu/jobs/${jobInstall}/done`, { costMinor: 1_300_000 });
    let o = await admin.ok<any>('GET', `/fu/orders/${orderId}`);
    expect(o.items.map((i: any) => i.status)).toEqual(['installed', 'installed', 'delivered']);
    const noNote = await admin.post(`/fu/orders/${orderId}/acceptances`, { signerName: 'Chị Hoa', items: [{ orderItemId: items[1].id, ok: false }] });
    expect(noNote.statusCode).toBe(422);
    const a = await admin.ok<any>('POST', `/fu/orders/${orderId}/acceptances`, {
      signerName: 'Chị Hoa',
      jobId: jobInstall,
      items: [
        { orderItemId: items[0].id, ok: true },
        { orderItemId: items[1].id, ok: false, note: 'Cánh tủ lệch 3 mm' },
        { orderItemId: items[2].id, ok: true },
      ],
    });
    expect(a.passed).toBe(false);
    o = await admin.ok<any>('GET', `/fu/orders/${orderId}`);
    expect(o.items[0].status).toBe('accepted');
    expect(o.items[0].warrantyUntil).toBe(addMonths(T0 + 30 * H, 24));
    expect(o.items[1].status).toBe('installed');
    // lắp lại hạng mục lỗi rồi nghiệm thu lại
    const redo = (await admin.ok<any>('POST', '/fu/jobs', { orderId, kind: 'install', teamId: teamB, startAt: T0 + 48 * H, endAt: T0 + 50 * H, itemIds: [items[1].id] })).id;
    await at(T0 + 49 * H);
    await admin.ok('POST', `/fu/jobs/${redo}/done`, {});
    await admin.ok('POST', `/fu/orders/${orderId}/acceptances`, { signerName: 'Chị Hoa', jobId: redo, items: [{ orderItemId: items[1].id, ok: true }] });
  });

  it('BR-40 phát sinh: chờ duyệt chưa tính; nhân viên duyệt bị hỏi PIN; quản lý duyệt cộng vào đơn', async () => {
    const ch = (await admin.ok<any>('POST', `/fu/orders/${orderId}/changes`, { description: 'Thêm kệ trang trí', amountMinor: 1_500_000, costMinor: 700_000 })).id;
    let o = await admin.ok<any>('GET', `/fu/orders/${orderId}`);
    expect(o.money.totalMinor).toBe(39_520_000);
    expect(o.money.pendingChangesMinor).toBe(1_500_000);
    const staff = await Client.login(env, 'tuvan', 'tuvan12345');
    expect((await staff.post(`/fu/changes/${ch}/decide`, { approve: true })).statusCode).toBe(428);
    expect((await admin.post(`/fu/changes/${ch}/decide`, { approve: false, note: '' })).statusCode).toBe(422);
    await admin.ok('POST', `/fu/changes/${ch}/decide`, { approve: true, note: 'Đã báo khách' });
    o = await admin.ok<any>('GET', `/fu/orders/${orderId}`);
    expect(o.money.totalMinor).toBe(41_020_000);
    expect((await admin.post(`/fu/changes/${ch}/decide`, { approve: true })).json().code).toBe('CHANGE_DECIDED');
  });

  it('BR-45 quyết toán: còn thiếu ghi công nợ công trình với hạn theo khách; đơn khóa', async () => {
    await admin.ok('POST', `/fu/orders/${orderId}/payments`, { kind: 'payment', method: 'bank_transfer', amountMinor: 20_000_000 }, { 'idempotency-key': idem() });
    const r = await admin.ok<any>('POST', `/fu/orders/${orderId}/settle`, { note: 'Quyết toán sau nghiệm thu' });
    expect(r.debtMinor).toBe(41_020_000 - 32_000_000);
    const pr = await admin.ok<any>('GET', `/projects/${projectId}`);
    expect(pr.debtMinor).toBe(9_020_000);
    const out = await admin.ok<any>('GET', `/customers/${customerId}/outstanding`);
    expect(JSON.stringify(out)).toContain(String(T0 + 49 * H + 10 * 24 * H));
    expect((await admin.post(`/fu/orders/${orderId}/changes`, { description: 'Sau quyết toán', amountMinor: 100_000 })).json().code).toBe('ORDER_CLOSED');
  });

  it('BR-44 bảo hành: trong hạn miễn phí, ngoài hạn thu phí ghi công nợ', async () => {
    const o = await admin.ok<any>('GET', `/fu/orders/${orderId}`);
    const w1 = await admin.ok<any>('POST', '/fu/warranty', { orderItemId: o.items[0].id, issue: 'Ray trượt kêu', reportedAt: T0 + 60 * 24 * H });
    expect(w1.inWarranty).toBe(true);
    expect((await admin.post(`/fu/warranty/${w1.id}/resolve`, { status: 'fixed', chargeMinor: 200_000 })).statusCode).toBe(422);
    const sch = await admin.ok<any>('POST', `/fu/warranty/${w1.id}/schedule`, { teamId: teamA, startAt: T0 + 61 * 24 * H, endAt: T0 + 61 * 24 * H + 2 * H });
    expect(sch.id).toBeTruthy();
    await admin.ok('POST', `/fu/warranty/${w1.id}/resolve`, { status: 'fixed', resolution: 'Thay ray', costMinor: 150_000 });
    // ghế bảo hành 6 tháng: báo lỗi sau 7 tháng là ngoài hạn
    const w2 = await admin.ok<any>('POST', '/fu/warranty', { orderItemId: o.items[2].id, issue: 'Gãy chân ghế', reportedAt: addMonths(T0 + 30 * H, 7) });
    expect(w2.inWarranty).toBe(false);
    await admin.ok('POST', `/fu/warranty/${w2.id}/resolve`, { status: 'fixed', resolution: 'Thay chân', chargeMinor: 250_000, costMinor: 100_000 });
    expect((await admin.ok<any>('GET', `/projects/${projectId}`)).debtMinor).toBe(9_020_000 + 250_000);
    expect((await admin.post(`/fu/warranty/${w2.id}/resolve`, { status: 'rejected', resolution: 'x' })).json().code).toBe('CLAIM_CLOSED');
  });

  it('BR-46 hủy đơn: quản lý duyệt, hoàn ≤ đã thu, phần giữ lại; không hủy đơn đã giao/lắp', async () => {
    const pr4 = (await admin.ok<any>('POST', '/projects', { customerId, name: 'Nhà phố (khách hủy)', status: 'active' })).id;
    const qq = (await admin.ok<any>('POST', `/fu/projects/${pr4}/quotes`, quoteBody())).id;
    await admin.ok('POST', `/fu/quotes/${qq}/design-approve`);
    await admin.ok('POST', `/fu/quotes/${qq}/approve`);
    const o3 = (await admin.ok<any>('POST', '/fu/orders', { quoteId: qq })).id;
    await admin.ok('POST', `/fu/orders/${o3}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 10_000_000 }, { 'idempotency-key': idem() });
    const staff = await Client.login(env, 'tuvan', 'tuvan12345');
    expect((await staff.post(`/fu/orders/${o3}/cancel`, { reason: 'Khách đổi ý', refundMinor: 7_000_000 }, { 'idempotency-key': idem() })).statusCode).toBe(428);
    expect((await admin.post(`/fu/orders/${o3}/cancel`, { reason: 'Khách đổi ý', refundMinor: 11_000_000 }, { 'idempotency-key': idem() })).statusCode).toBe(422);
    const key = idem();
    const r = await admin.ok<any>('POST', `/fu/orders/${o3}/cancel`, { reason: 'Khách đổi ý', refundMinor: 7_000_000, method: 'cash' }, { 'idempotency-key': key });
    expect(r).toEqual({ refundMinor: 7_000_000, keptMinor: 3_000_000 });
    expect(await admin.ok<any>('POST', `/fu/orders/${o3}/cancel`, { reason: 'Khách đổi ý', refundMinor: 7_000_000, method: 'cash' }, { 'idempotency-key': key })).toEqual(r);
    const o = await admin.ok<any>('GET', `/fu/orders/${o3}`);
    expect(o.status).toBe('cancelled');
    expect(o.items.every((i: any) => i.status === 'cancelled')).toBe(true);
    // đơn đã quyết toán: không hủy được
    expect((await admin.post(`/fu/orders/${orderId}/cancel`, { reason: 'Thử hủy', refundMinor: 0 }, { 'idempotency-key': idem() })).json().code).toBe('ORDER_CLOSED');
  });

  it('BR-47 đối soát ca có tiền đơn nội thất', async () => {
    const cur = await admin.ok<any>('GET', '/shifts/current');
    const s = cur.summary ?? cur;
    expect(s.orderCollectedCashMinor).toBe(12_000_000 + 10_000_000);
    expect(s.orderRefundCashMinor).toBe(7_000_000);
    expect(s.orderCollectedTransferMinor).toBe(20_000_000 + 1_020_000);
    expect(s.expectedCashMinor).toBe(1_000_000 + 22_000_000 - 7_000_000);
  });

  it('BR-48 báo cáo lãi công trình, tiến độ, tồn mẫu, hiệu suất đội; xuất Excel', async () => {
    const rows = await admin.ok<any[]>('GET', '/fu/reports/profit?from=2026-12-01&to=2026-12-31');
    const main = rows.find((r) => r.projectName === 'Căn hộ tầng 12');
    // doanh thu 41.020.000 - giá vốn (14.500.000 + 9.000.000 + 2.080.000) - giao lắp (300.000 + 1.300.000) - phát sinh 700.000 + bảo hành (250.000 - 250.000)
    expect(main.profitMinor).toBe(41_020_000 - 25_580_000 - 1_600_000 - 700_000);
    const cancelled = rows.find((r) => r.status === 'cancelled');
    expect(cancelled.revenueMinor).toBe(3_000_000);
    const teams = await admin.ok<any[]>('GET', '/fu/reports/teams?from=2026-12-01&to=2026-12-31');
    const a = teams.find((t) => t.teamName === 'Đội lắp A');
    expect(a.done).toBe(1);
    const b = teams.find((t) => t.teamName === 'Đội lắp B');
    expect(b.firstPassPct).toBe(50);
    const prod = await admin.ok<any>('POST', '/products', {
      name: 'Sofa mẫu trưng bày',
      isSample: true,
      trackInventory: true,
      active: true,
      units: [{ unitId: (await admin.ok<any[]>('GET', '/units'))[0].id, factorMilli: 1000, isBase: true, retailPriceMinor: 15_000_000, barcodes: [], active: true }],
    });
    await receive(admin, prod.units[0].id, 1000, 9_000_000);
    const samples = await admin.ok<any[]>('GET', '/fu/reports/samples');
    expect(samples.map((s) => s.name)).toEqual(['Sofa mẫu trưng bày']);
    expect(samples[0].valueMinor).toBe(9_000_000);
    const x = await admin.get('/fu/reports/progress?format=xlsx');
    expect(x.statusCode).toBe(200);
  });

  it('BR-49 phân quyền: thủ kho/điều phối không thu tiền, không duyệt phát sinh; kế toán không xếp lịch', async () => {
    await admin.ok('POST', '/admin/users', { username: 'dieuphoi', fullName: 'Điều phối', role: 'storekeeper', password: 'dieuphoi123', pin: '3333', active: true });
    await admin.ok('POST', '/admin/users', { username: 'ketoan', fullName: 'Kế toán', role: 'accountant', password: 'ketoan12345', pin: '4444', active: true });
    const dp = await Client.login(env, 'dieuphoi', 'dieuphoi123');
    const kt = await Client.login(env, 'ketoan', 'ketoan12345');
    expect((await dp.post(`/fu/orders/${orderId}/payments`, { kind: 'payment', method: 'cash', amountMinor: 1000 }, { 'idempotency-key': idem() })).statusCode).toBe(403);
    expect((await dp.post('/fu/teams', { name: 'Đội C', active: true })).statusCode).toBe(200);
    expect((await kt.post('/fu/teams', { name: 'Đội D', active: true })).statusCode).toBe(403);
    expect((await dp.get('/fu/reports/profit')).statusCode).toBe(403);
    expect((await kt.get('/fu/reports/profit')).statusCode).toBe(200);
  });
});
