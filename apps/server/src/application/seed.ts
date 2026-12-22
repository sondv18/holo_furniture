// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ liệu mẫu để dùng thử (chọn trong wizard). Toàn bộ hàng mẫu có tiền tố mã "DEMO"; tên khách, nhà cung cấp, đội lắp đều là tên giả.
// Gồm: hàng trưng bày + vật tư (có đơn vị quy đổi), khách lẻ / kiến trúc sư / đại lý, 3 công trình, 2 đội lắp,
// một hồ sơ căn hộ đã đo đạc → báo giá đã chốt → đơn nội thất, và một báo giá đang soạn cho công trình khác.
import type { Row } from '../db/database.ts';
import type { AppContext } from '../core/context.ts';
import { loadActor } from './auth.ts';
import { saveProject, saveDriver, saveVehicle } from './building.ts';
import { saveCategory, saveProduct } from './catalog.ts';
import { createOrder, createQuote, decideDesign, decideQuote, markQuoteSent, saveMeasurement, saveTeam } from './furniture.ts';
import { confirmReceipt, saveReceipt } from './inventory.ts';
import { saveCustomer, saveSupplier } from './partners.ts';

interface U {
  u: string;
  /** hệ số so với đơn vị gốc (số thực, sẽ x1000) */
  f: number;
  retail: number;
  /** giá đối tác (kiến trúc sư / nhà thầu) */
  dt?: number;
  /** giá đại lý */
  dl?: number;
}

export function seedSampleData(ctx: AppContext, adminId: string): void {
  const actor = loadActor(ctx, adminId, 'seed')!;
  const unit = (name: string) => ctx.db.get<Row>('SELECT id FROM units WHERE name = ?', name)!.id as string;
  const cat = {
    sofa: saveCategory(ctx, actor, null, { name: 'Sofa & ghế', active: true }),
    table: saveCategory(ctx, actor, null, { name: 'Bàn', active: true }),
    cabinet: saveCategory(ctx, actor, null, { name: 'Tủ & kệ', active: true }),
    bed: saveCategory(ctx, actor, null, { name: 'Giường & nệm', active: true }),
    board: saveCategory(ctx, actor, null, { name: 'Ván & vật tư', active: true }),
    hw: saveCategory(ctx, actor, null, { name: 'Phụ kiện', active: true }),
    curtain: saveCategory(ctx, actor, null, { name: 'Rèm & vải', active: true }),
  };
  const P = (sku: string, name: string, categoryId: string, units: U[], isSample = false) =>
    saveProduct(ctx, actor, null, {
      sku,
      name,
      categoryId,
      trackInventory: true,
      active: true,
      isSample,
      units: units.map((x) => ({
        unitId: unit(x.u),
        factorMilli: Math.round(x.f * 1000),
        isBase: x.f === 1,
        retailPriceMinor: x.retail,
        contractorPriceMinor: x.dt ?? null,
        dealerPriceMinor: x.dl ?? null,
        barcodes: [],
        active: true,
      })),
    });
  const ids: Record<string, string> = {};
  ids.sofa = P('DEMO01', 'Sofa góc vải bố 2m4 (mẫu trưng bày)', cat.sofa, [{ u: 'Cái', f: 1, retail: 18500000, dt: 17200000, dl: 16500000 }], true);
  ids.dining = P('DEMO02', 'Bộ bàn ăn gỗ sồi 6 ghế (mẫu trưng bày)', cat.table, [{ u: 'Bộ', f: 1, retail: 14900000, dt: 14000000, dl: 13300000 }], true);
  ids.chair = P('DEMO03', 'Ghế ăn gỗ sồi nệm vải (mẫu)', cat.sofa, [{ u: 'Cái', f: 1, retail: 1450000, dt: 1350000, dl: 1280000 }]);
  ids.tv = P('DEMO04', 'Kệ tivi MDF phủ melamine 1m8 (mẫu)', cat.cabinet, [{ u: 'Cái', f: 1, retail: 4200000, dt: 3900000, dl: 3700000 }]);
  ids.mattress = P('DEMO05', 'Nệm cao su 1m6 x 2m (mẫu trưng bày)', cat.bed, [{ u: 'Cái', f: 1, retail: 9800000, dt: 9300000, dl: 8900000 }], true);
  ids.mdf = P('DEMO06', 'Ván MDF chống ẩm 17mm (mẫu)', cat.board, [
    { u: 'Tấm', f: 1, retail: 520000, dt: 495000, dl: 470000 },
    { u: 'Kiện', f: 20, retail: 10000000, dt: 9600000, dl: 9200000 },
  ]);
  ids.hinge = P('DEMO07', 'Bản lề giảm chấn (mẫu)', cat.hw, [
    { u: 'Cái', f: 1, retail: 45000, dt: 41000, dl: 38000 },
    { u: 'Hộp', f: 20, retail: 850000, dt: 790000, dl: 740000 },
  ]);
  ids.fabric = P('DEMO08', 'Vải rèm chống nắng khổ 2m8 (mẫu)', cat.curtain, [
    { u: 'Mét', f: 1, retail: 185000, dt: 172000, dl: 165000 },
    { u: 'Cuộn', f: 50, retail: 8800000, dt: 8400000, dl: 8000000 },
  ]);

  const supWorkshop = saveSupplier(ctx, actor, null, { name: 'Xưởng mộc đối tác (mẫu)', phone: '0900000001', address: null, note: 'Dữ liệu mẫu', active: true });
  const supBoard = saveSupplier(ctx, actor, null, { name: 'Nhà cung cấp ván và phụ kiện (mẫu)', phone: '0900000002', address: null, note: 'Dữ liệu mẫu', active: true });
  saveSupplier(ctx, actor, null, { name: 'Nhà cung cấp sofa, nệm (mẫu)', phone: '0900000003', address: null, note: 'Dữ liệu mẫu', active: true });
  const group = (code: string) => ctx.db.get<Row>('SELECT id FROM customer_groups WHERE code = ?', code)!.id as string;
  const mai = saveCustomer(ctx, actor, null, {
    name: 'Chị Mai căn hộ 2 phòng ngủ (mẫu)',
    phone: '0911111111',
    groupId: null,
    creditLimitMinor: 20000000,
    paymentTermDays: 7,
    address: null,
    taxCode: null,
    note: null,
    active: true,
  });
  const kts = saveCustomer(ctx, actor, null, {
    name: 'Anh Khoa kiến trúc sư (mẫu)',
    phone: '0922222222',
    groupId: group('DT'),
    creditLimitMinor: 80000000,
    paymentTermDays: 30,
    address: null,
    taxCode: null,
    note: 'Đối tác thiết kế mẫu',
    active: true,
  });
  saveCustomer(ctx, actor, null, { name: 'Đại lý nội thất Bình An (mẫu)', phone: '0933333333', groupId: group('DL'), creditLimitMinor: 150000000, paymentTermDays: 15, address: 'Huyện mẫu', taxCode: null, note: null, active: true });
  const apt = saveProject(ctx, actor, null, {
    customerId: mai,
    name: 'Căn hộ 2 phòng ngủ tầng 12 (mẫu)',
    address: 'Tòa A, chung cư mẫu, phường mẫu',
    contactName: 'Chị Mai',
    contactPhone: '0911111111',
    distanceKmMilli: 8500,
    status: 'active',
    note: 'Bàn giao thô, khách muốn tông gỗ sáng',
  });
  const house = saveProject(ctx, actor, null, {
    customerId: kts,
    name: 'Nhà phố 3 tầng đường số 7 (mẫu)',
    address: 'Số 12 đường số 7, phường mẫu',
    contactName: 'Anh Khoa',
    contactPhone: '0922222222',
    distanceKmMilli: 12000,
    status: 'active',
    note: null,
  });
  saveProject(ctx, actor, null, { customerId: kts, name: 'Văn phòng 120 m² (mẫu)', address: 'Tầng 5 tòa nhà mẫu', contactName: null, contactPhone: null, distanceKmMilli: 15000, status: 'active', note: null });
  saveVehicle(ctx, actor, null, { plate: '51C-000.01', name: 'Xe tải 1,5 tấn thùng kín', capacityNote: 'Chở đồ gỗ một căn hộ', active: true });
  saveDriver(ctx, actor, null, { name: 'Tài xế Hùng (mẫu)', phone: '0955555555', active: true });
  saveTeam(ctx, actor, null, { name: 'Đội lắp 1 (mẫu)', leader: 'Anh Sơn', phone: '0966666661', members: 'Sơn, Tài, Lộc', active: true });
  saveTeam(ctx, actor, null, { name: 'Đội lắp 2 (mẫu)', leader: 'Anh Phát', phone: '0966666662', members: 'Phát, Danh', active: true });

  const baseUnitOf = (productId: string) =>
    ctx.db.get<Row>('SELECT pu.id FROM product_units pu JOIN product_variants v ON v.id = pu.variant_id WHERE v.product_id = ? AND pu.is_base = 1', productId)!.id as string;
  const r1 = saveReceipt(ctx, actor, null, {
    supplierId: supBoard,
    note: 'Tồn đầu kỳ (dữ liệu mẫu)',
    items: [
      { productUnitId: baseUnitOf(ids.mdf), qtyMilli: 120000, unitCostMinor: 410000 },
      { productUnitId: baseUnitOf(ids.hinge), qtyMilli: 400000, unitCostMinor: 30000 },
      { productUnitId: baseUnitOf(ids.fabric), qtyMilli: 150000, unitCostMinor: 120000 },
    ],
  });
  confirmReceipt(ctx, actor, r1);
  const r2 = saveReceipt(ctx, actor, null, {
    supplierId: supWorkshop,
    note: 'Hàng trưng bày, tồn đầu kỳ (dữ liệu mẫu)',
    items: [
      { productUnitId: baseUnitOf(ids.sofa), qtyMilli: 2000, unitCostMinor: 13500000 },
      { productUnitId: baseUnitOf(ids.dining), qtyMilli: 1000, unitCostMinor: 10800000 },
      { productUnitId: baseUnitOf(ids.chair), qtyMilli: 12000, unitCostMinor: 950000 },
      { productUnitId: baseUnitOf(ids.tv), qtyMilli: 4000, unitCostMinor: 2900000 },
      { productUnitId: baseUnitOf(ids.mattress), qtyMilli: 2000, unitCostMinor: 7200000 },
    ],
  });
  confirmReceipt(ctx, actor, r2);

  // Hồ sơ căn hộ: đo đạc → báo giá → khách chốt, thiết kế duyệt → lên đơn (chưa thu cọc, để người dùng thử thu cọc khi mở ca).
  const now = ctx.now();
  const m = (area: string, itemName: string, w: number, h: number, d: number, material: string | null, color: string | null) =>
    saveMeasurement(ctx, actor, apt, null, { area, itemName, widthMm: w, heightMm: h, depthMm: d, qtyMilli: 1000, model: null, material, color, note: null, measuredAt: now });
  m('Phòng ngủ chính', 'Tủ áo cánh lùa kịch trần', 2400, 2600, 600, 'MDF chống ẩm phủ melamine', 'Vân sồi sáng');
  m('Phòng khách', 'Kệ tivi treo tường', 1800, 450, 400, 'MDF chống ẩm phủ melamine', 'Trắng + vân sồi');
  m('Phòng khách', 'Rèm 2 lớp cửa ban công', 3200, 2700, 0, 'Vải chống nắng + voan', 'Kem');
  type Item = Parameters<typeof createQuote>[3]['items'][number];
  const item = (x: Partial<Item> & { name: string }): Item => ({
    widthMm: 0,
    heightMm: 0,
    depthMm: 0,
    qtyMilli: 1000,
    priceBasis: 'unit',
    unitName: 'Cái',
    unitPriceMinor: 0,
    unitCostMinor: 0,
    supplyKind: 'production',
    needsInstall: true,
    warrantyMonths: 24,
    ...x,
  });
  const q1 = createQuote(ctx, actor, apt, {
    items: [
      item({ name: 'Tủ áo cánh lùa kịch trần', area: 'Phòng ngủ chính', material: 'MDF chống ẩm phủ melamine', color: 'Vân sồi sáng', widthMm: 2400, heightMm: 2600, depthMm: 600, priceBasis: 'm2', unitName: 'm²', unitPriceMinor: 3200000, unitCostMinor: 2100000 }),
      item({ name: 'Kệ tivi treo tường', area: 'Phòng khách', material: 'MDF chống ẩm phủ melamine', color: 'Trắng + vân sồi', widthMm: 1800, heightMm: 450, depthMm: 400, priceBasis: 'm', unitName: 'Mét', unitPriceMinor: 2600000, unitCostMinor: 1650000 }),
      item({ name: 'Rèm 2 lớp cửa ban công', area: 'Phòng khách', material: 'Vải chống nắng + voan', color: 'Kem', widthMm: 3200, heightMm: 2700, priceBasis: 'm2', unitName: 'm²', unitPriceMinor: 420000, unitCostMinor: 260000, supplyKind: 'supplier', warrantyMonths: 12 }),
      item({ name: 'Bộ bàn ăn gỗ sồi 6 ghế', productId: ids.dining, area: 'Phòng bếp', unitName: 'Bộ', unitPriceMinor: 14900000, unitCostMinor: 10800000, supplyKind: 'stock', needsInstall: false, warrantyMonths: 12 }),
    ],
    discountMinor: 1000000,
    validUntil: now + 30 * 86_400_000,
    designNote: 'Tủ áo 3 cánh lùa, ray giảm chấn; kệ tivi có hộc kéo',
    note: 'Giá đã gồm vận chuyển và lắp đặt trong nội thành',
  });
  markQuoteSent(ctx, actor, q1);
  decideDesign(ctx, actor, q1, true, null);
  decideQuote(ctx, actor, q1, true, 'Khách chốt qua điện thoại');
  createOrder(ctx, actor, { quoteId: q1, expectedDoneAt: now + 21 * 86_400_000, note: null });

  // Nhà phố: một báo giá đang soạn.
  createQuote(ctx, actor, house, {
    items: [
      item({ name: 'Tủ bếp trên và dưới', area: 'Bếp', material: 'Gỗ công nghiệp phủ acrylic', color: 'Xanh rêu', widthMm: 3600, priceBasis: 'm', unitName: 'Mét', unitPriceMinor: 5800000, unitCostMinor: 3900000 }),
      item({ name: 'Sofa góc vải bố 2m4', productId: ids.sofa, area: 'Phòng khách', unitPriceMinor: 17200000, unitCostMinor: 13500000, supplyKind: 'supplier', needsInstall: false, warrantyMonths: 12 }),
    ],
    discountMinor: 0,
    validUntil: now + 14 * 86_400_000,
    designNote: null,
    note: null,
  });
}
