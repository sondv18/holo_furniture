// SPDX-License-Identifier: GPL-3.0-or-later
// Nội dung các tour của HOLO Furniture. Chỉ là dữ liệu: câu tiếng Việt gốc (dịch ở ../i18n.ts) + tên data-tour.
// Thêm tour mới: viết một TourDef, thêm vào TOURS, gắn data-tour="..." vào JSX của màn tương ứng,
// thêm bản dịch tiếng Anh vào ../i18n.en.ts. Kiểm thử tours.test.ts tự kiểm tra selector có trong mã nguồn.
import type { ChecklistItemDef, JourneyDef, TourDef } from '../types.ts';

const welcome: TourDef = {
  id: 'welcome',
  title: 'Chào mừng đến HOLO Furniture',
  screen: 'Tổng quan',
  summary: 'Làm quen menu, màn bán hàng và danh sách việc cần làm.',
  routes: ['/'],
  steps: [
    {
      title: 'Chào mừng đến HOLO Furniture',
      body: 'Hướng dẫn sẽ đi lần lượt qua các màn chính. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu chính',
      body: 'Các màn được chia theo nhóm: Bán hàng, Hàng hóa & kho, Công trình & giao lắp, Quản trị. Bạn chỉ thấy các màn mà tài khoản được phép dùng.',
      side: 'right',
    },
    {
      target: 'nav-pos',
      device: 'desktop',
      optional: true, // thủ kho, kế toán không có quyền bán: không có nút này
      title: 'Màn bán hàng (F1)',
      body: 'Bấm đây hoặc phím F1 ở bất kỳ đâu để vào màn bán hàng.',
      side: 'bottom',
    },
    {
      target: 'onb-checklist',
      route: '/',
      optional: true,
      title: 'Việc cần làm để bắt đầu',
      body: 'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu cửa hàng). Bấm một việc để được hướng dẫn từng bước.',
      side: 'bottom',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.',
      side: 'left',
    },
  ],
};

const storeInfo: TourDef = {
  id: 'store-info',
  title: 'Thông tin cửa hàng',
  screen: 'Cài đặt cửa hàng',
  summary: 'Tên, số điện thoại, địa chỉ in trên hóa đơn.',
  routes: ['/settings'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-store',
      route: '/settings',
      title: 'Thông tin cửa hàng',
      body: 'Điền số điện thoại, địa chỉ, mã số thuế và lời chào cuối hóa đơn. Các thông tin này được in trên hóa đơn, phiếu giao hàng và biên bản đối chiếu công nợ.',
      side: 'bottom',
    },
    {
      target: 'settings-save',
      title: 'Lưu cài đặt',
      body: 'Bấm "Lưu cài đặt" sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi đã có số điện thoại hoặc địa chỉ.',
      side: 'bottom',
    },
  ],
};

const products: TourDef = {
  id: 'products',
  title: 'Sản phẩm',
  screen: 'Sản phẩm',
  summary: 'Thêm sản phẩm, đơn vị quy đổi, mã vạch, nhập từ Excel.',
  routes: ['/products'],
  perms: ['products.write'],
  steps: [
    {
      target: 'products-tabs',
      route: '/products',
      title: 'Sản phẩm, danh mục, đơn vị',
      body: 'Ba thẻ để quản lý danh sách sản phẩm, nhóm hàng (danh mục) và đơn vị tính (Cái, Bộ, Tấm, Kiện, m², Mét...).',
      side: 'bottom',
    },
    {
      target: 'products-filter',
      title: 'Tìm và lọc',
      body: 'Gõ tên (không dấu), mã hàng hoặc quét mã vạch; lọc theo danh mục, đang bán hoặc ngừng bán.',
      side: 'bottom',
    },
    {
      target: 'products-import',
      title: 'Nhập nhiều sản phẩm từ Excel',
      body: 'Tải file mẫu, điền danh sách hàng, xem trước rồi nhập một lần.',
      side: 'bottom',
    },
    {
      target: 'products-add',
      title: 'Thêm sản phẩm',
      body: 'Bấm "Thêm sản phẩm" để mở form. Hướng dẫn sẽ tự đi tiếp khi form hiện ra.',
      side: 'bottom',
      advanceWhen: { appear: 'product-form' },
    },
    {
      target: 'product-form',
      optional: true,
      title: 'Thông tin sản phẩm',
      body: 'Nhập tên, đơn vị cơ bản và giá lẻ, giá đối tác, giá đại lý. Thêm đơn vị quy đổi (1 Kiện = 20 Tấm), mỗi đơn vị một mã vạch. Bấm Lưu khi xong.',
      side: 'top',
    },
  ],
};

const inventory: TourDef = {
  id: 'inventory',
  title: 'Nhập hàng và tồn kho',
  screen: 'Nhập hàng & kho',
  summary: 'Tạo phiếu nhập, xác nhận nhập kho, xem tồn và hàng sắp hết.',
  routes: ['/receipts', '/inventory'],
  perms: ['inventory.receive'],
  steps: [
    {
      target: 'receipts-new',
      route: '/receipts',
      title: 'Tạo phiếu nhập',
      body: 'Mỗi lần nhập hàng từ nhà cung cấp (hàng trưng bày, ván, phụ kiện...) tạo một phiếu: chọn hàng, số lượng, giá nhập rồi "Xác nhận nhập kho". Giá vốn tự tính bình quân.',
      side: 'bottom',
    },
    {
      target: 'receipts-list',
      title: 'Danh sách phiếu nhập',
      body: 'Phiếu nháp có thể sửa tiếp; phiếu đã nhập kho không sửa được, chỉ hủy (tồn kho được trả lại).',
      side: 'top',
    },
    {
      target: 'inventory-stats',
      route: '/inventory',
      title: 'Tồn kho',
      body: 'Số mặt hàng, giá trị tồn theo giá vốn và số hàng đã hết hoặc âm.',
      side: 'bottom',
    },
    {
      target: 'inventory-filter',
      title: 'Hàng sắp hết',
      body: 'Đánh dấu "Chỉ hàng hết / âm" để biết cần nhập gì. Bấm vào một dòng để xem thẻ kho (lịch sử nhập, xuất).',
      side: 'bottom',
    },
  ],
};

const fleet: TourDef = {
  id: 'fleet',
  title: 'Xe và tài xế',
  screen: 'Xe & tài xế',
  summary: 'Khai báo xe giao hàng và tài xế để gắn vào phiếu giao.',
  routes: ['/fleet'],
  perms: ['fleet.manage'],
  steps: [
    {
      target: 'fleet-cards',
      route: '/fleet',
      title: 'Xe giao hàng và tài xế',
      body: 'Thêm biển số, tên xe và tài xế. Khi lập phiếu giao chỉ cần chọn xe, tài xế; báo cáo tính được lãi từng chuyến.',
      side: 'bottom',
    },
  ],
};

const customers: TourDef = {
  id: 'customers',
  title: 'Khách hàng và công nợ',
  screen: 'Khách hàng & công nợ',
  summary: 'Nhóm giá, hạn mức nợ, hạn thanh toán, thu nợ, đối chiếu công nợ.',
  routes: ['/customers'],
  perms: ['customers.read'],
  steps: [
    {
      target: 'customers-add',
      route: '/customers',
      optional: true,
      title: 'Thêm khách',
      body: 'Chọn nhóm khách (khách lẻ, kiến trúc sư/nhà thầu, đại lý) để áp giá, đặt hạn mức nợ và số ngày được nợ.',
      side: 'bottom',
    },
    {
      target: 'customers-filter',
      route: '/customers',
      title: 'Tìm khách, lọc khách đang nợ',
      body: 'Gõ tên, số điện thoại hoặc mã khách. Đánh dấu "Chỉ khách đang nợ" để xem ai cần thu.',
      side: 'bottom',
    },
    {
      target: 'customers-list',
      title: 'Mở một khách',
      body: 'Bấm vào một khách để xem sổ công nợ, khoản quá hạn và công nợ tách theo từng công trình. Hướng dẫn tự đi tiếp khi chi tiết hiện ra.',
      side: 'top',
      advanceWhen: { appear: 'customer-detail' },
    },
    {
      target: 'customer-detail',
      optional: true,
      title: 'Đang nợ, quá hạn, hạn mức',
      body: 'Bên dưới chia theo sổ công nợ, khoản chưa trả, công trình và lịch sử mua. Nút "Thu nợ" thu từng phần, "Đối chiếu công nợ" in biên bản cho khách ký.',
      side: 'bottom',
    },
  ],
};

const projects: TourDef = {
  id: 'projects',
  title: 'Công trình',
  screen: 'Công trình',
  summary: 'Hồ sơ công trình: đo đạc, ảnh, báo giá theo phiên bản; doanh thu và công nợ tách riêng.',
  routes: ['/projects'],
  perms: ['customers.read'],
  steps: [
    {
      target: 'projects-add',
      route: '/projects',
      optional: true,
      title: 'Thêm công trình',
      body: 'Gắn công trình với khách (chủ nhà, kiến trúc sư, công ty) và ghi địa chỉ. Bấm vào một công trình để đo đạc, chụp ảnh và lập báo giá.',
      side: 'bottom',
    },
    {
      target: 'projects-filter',
      route: '/projects',
      title: 'Tìm và lọc công trình',
      body: 'Tìm theo tên, mã, địa chỉ, khách; lọc công trình đang thực hiện hoặc đã đóng.',
      side: 'bottom',
    },
    {
      target: 'projects-list',
      title: 'Mở hồ sơ công trình',
      body: 'Bấm một dòng để vào hồ sơ: nhập số đo từng hạng mục, thêm ảnh, lập báo giá từ số đo, gửi khách, duyệt thiết kế, khách chốt rồi lên đơn. Mỗi lần sửa sau khi gửi là một phiên bản mới.',
      side: 'top',
    },
  ],
};

const deliveries: TourDef = {
  id: 'deliveries',
  title: 'Giao hàng',
  screen: 'Giao hàng',
  summary: 'Lập phiếu giao nhiều chuyến, xác nhận đã giao, in phiếu cho khách ký.',
  routes: ['/deliveries'],
  perms: ['delivery.read'],
  steps: [
    {
      target: 'deliveries-tabs',
      route: '/deliveries',
      title: 'Theo dõi giao hàng',
      body: 'Đơn chờ giao, phiếu chờ giao, đã giao, đã hủy. Một đơn có thể giao làm nhiều chuyến.',
      side: 'bottom',
    },
    {
      target: 'deliveries-search',
      title: 'Tìm phiếu, đơn',
      body: 'Gõ số phiếu, số đơn, tên khách hoặc địa chỉ công trình.',
      side: 'bottom',
    },
    {
      target: 'deliveries-list',
      title: 'Lập phiếu giao, xác nhận đã giao',
      body: 'Ở "Đơn chờ giao" bấm "Lập phiếu giao": chọn hàng chuyến này, xe, tài xế, phí vận chuyển và bốc xếp. Giao xong mở phiếu, bấm "Xác nhận đã giao", ghi người nhận và hàng thiếu, vỡ nếu có; in phiếu giao cho khách ký.',
      side: 'top',
    },
  ],
};

const sales: TourDef = {
  id: 'sales',
  title: 'Bán hàng',
  screen: 'Bán hàng',
  summary: 'Tìm hàng, chọn khách, nhiều đơn cùng lúc, thanh toán và in lại.',
  routes: ['/pos'],
  perms: ['sales.create'],
  steps: [
    {
      target: 'pos-open-shift',
      route: '/pos',
      optional: true,
      title: 'Mở ca trước khi bán',
      body: 'Nhập tiền mặt đang có trong két rồi bấm "Mở ca". Hướng dẫn sẽ tự đi tiếp khi ca đã mở.',
      advanceWhen: { appear: 'pos-search' },
    },
    {
      target: 'pos-search',
      route: '/pos',
      title: 'Tìm hàng (F3)',
      body: 'Quét mã vạch hoặc gõ tên, mã hàng (không cần dấu) rồi Enter để thêm vào đơn. Phím F3 đưa con trỏ về ô này.',
      side: 'bottom',
    },
    {
      target: 'pos-drafts',
      title: 'Nhiều đơn cùng lúc (F2)',
      body: 'Mỗi tab là một đơn đang bán dở. F2 tạo đơn mới, Ctrl+Tab chuyển đơn: khách chưa trả xong vẫn phục vụ được khách khác.',
      side: 'bottom',
    },
    {
      target: 'pos-cart',
      title: 'Giỏ hàng',
      body: 'Sửa số lượng (+/-), bấm vào đơn giá để giảm giá hoặc sửa giá dòng. Mũi tên ↑↓ chọn dòng, Delete xóa dòng.',
      side: 'top',
    },
    {
      target: 'pos-customer',
      title: 'Chọn khách (F4)',
      body: 'Chọn khách là tự áp đúng bảng giá (lẻ, đối tác, đại lý), gắn công trình và cho ghi nợ. Không chọn = khách lẻ.',
      side: 'left',
    },
    {
      target: 'pos-fulfillment',
      optional: true,
      title: 'Lấy tại cửa hàng hay giao tận nơi',
      body: 'Chọn "Giao tận nơi" và công trình để giữ hàng chờ giao; tồn kho trừ khi xác nhận phiếu giao ở màn Giao hàng.',
      side: 'left',
    },
    {
      target: 'pos-totals',
      title: 'Tổng tiền và giảm giá đơn (F8)',
      body: 'Kiểm tra số tiền khách cần trả. F8 giảm giá cả đơn; vượt hạn mức sẽ cần quản lý nhập PIN.',
      side: 'left',
    },
    {
      target: 'pos-pay',
      title: 'Thanh toán (F9)',
      body: 'Tiền mặt (tự tính tiền thừa), chuyển khoản VietQR, thẻ, kết hợp hoặc ghi nợ theo công trình. Thanh toán xong hóa đơn được in.',
      side: 'top',
    },
    {
      target: 'pos-reprint',
      title: 'In lại đơn trước (F10)',
      body: 'Khách cần thêm một bản hóa đơn? Bấm đây hoặc F10.',
      side: 'top',
    },
    {
      target: 'pos-shortcuts',
      device: 'desktop',
      title: 'Phím tắt',
      body: 'Các phím tắt luôn hiện ở đây. Thuộc vài phím là bán nhanh hơn nhiều.',
      side: 'top',
    },
  ],
};

const reports: TourDef = {
  id: 'reports',
  title: 'Báo cáo',
  screen: 'Báo cáo',
  summary: 'Doanh thu, lãi gộp, nợ đến hạn, công trình, lãi từng chuyến; xuất Excel.',
  routes: ['/reports'],
  perms: ['reports.view'],
  steps: [
    {
      target: 'reports-tabs',
      route: '/reports',
      title: 'Các loại báo cáo',
      body: 'Doanh thu và lãi gộp, công nợ khách hàng, nợ đến hạn, doanh thu từng công trình, lãi từng chuyến xe, đơn hủy.',
      side: 'bottom',
    },
    {
      target: 'reports-filter',
      optional: true,
      title: 'Khoảng ngày và cách nhóm',
      body: 'Chọn hôm nay, tuần, tháng hoặc khoảng tùy ý; nhóm theo ngày, sản phẩm, danh mục, thu ngân hoặc hình thức thanh toán.',
      side: 'bottom',
    },
    {
      target: 'reports-stats',
      optional: true,
      title: 'Số liệu tổng',
      body: 'Doanh thu thuần, lãi gộp, bán ghi nợ và đơn hủy trong khoảng đã chọn.',
      side: 'bottom',
    },
    {
      target: 'reports-export',
      title: 'Xuất Excel / CSV',
      body: 'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.',
      side: 'left',
    },
  ],
};

const printing: TourDef = {
  id: 'printing',
  title: 'In hóa đơn',
  summary: 'Khổ giấy, in im lặng, in lại hóa đơn đã bán.',
  routes: ['/sales'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-print',
      route: '/settings',
      title: 'Cài đặt in',
      body: 'Chọn khổ giấy 80 mm hoặc 58 mm. Bật "In im lặng" để in thẳng ra máy in mặc định, không hiện hộp thoại.',
      side: 'top',
    },
    {
      target: 'sales-list',
      route: '/sales',
      title: 'In lại hóa đơn đã bán',
      body: 'Bấm vào một đơn để xem chi tiết và in lại. Ở màn bán hàng, F10 in lại đơn vừa bán.',
      side: 'top',
    },
  ],
};

const fuOrders: TourDef = {
  id: 'fu-orders',
  title: 'Đơn nội thất',
  screen: 'Đơn nội thất',
  summary: 'Tiến độ từng hạng mục, thu cọc, phát sinh có duyệt, nghiệm thu, quyết toán.',
  routes: ['/orders'],
  perms: ['customers.read'],
  steps: [
    {
      target: 'orders-filter',
      route: '/orders',
      title: 'Tìm và lọc đơn',
      body: 'Đơn đang thực hiện, đã quyết toán hoặc đã hủy. Đơn quá ngày hẹn hoàn thành có nhãn Trễ hẹn.',
      side: 'bottom',
    },
    {
      target: 'orders-list',
      title: 'Mở một đơn',
      body: 'Bấm một đơn để cập nhật tiến độ (đặt nhà cung cấp, sản xuất, sẵn sàng), thu cọc, thêm phát sinh, xếp lịch giao/lắp, nghiệm thu và quyết toán. Hướng dẫn tự đi tiếp khi chi tiết hiện ra.',
      side: 'top',
      advanceWhen: { appear: 'order-money' },
    },
    {
      target: 'order-money',
      optional: true,
      title: 'Giá trị, đã trả, còn phải thu',
      body: 'Hợp đồng cộng phát sinh đã duyệt là tổng giá trị. Chưa đủ cọc tối thiểu thì đặt hàng / sản xuất cần quản lý duyệt PIN. Khi quyết toán, phần còn lại ghi vào công nợ của công trình.',
      side: 'bottom',
    },
    {
      target: 'order-schedule',
      optional: true,
      title: 'Xếp lịch và nghiệm thu',
      body: 'Xếp lịch giao hoặc lắp cho các hạng mục đã sẵn sàng; giao từng phần được. Lắp xong lập biên bản nghiệm thu, hạng mục đạt bắt đầu tính bảo hành.',
      side: 'bottom',
    },
  ],
};

const fuSchedule: TourDef = {
  id: 'fu-schedule',
  title: 'Lịch giao lắp',
  screen: 'Lịch giao lắp',
  summary: 'Lịch theo tuần của các đội, chống trùng giờ, đổi lịch có lý do.',
  routes: ['/schedule'],
  perms: ['delivery.read'],
  steps: [
    {
      target: 'schedule-filter',
      route: '/schedule',
      title: 'Chọn tuần và đội',
      body: 'Chuyển tuần, lọc theo đội hoặc trạng thái. Giờ hiển thị theo giờ của máy đang dùng.',
      side: 'bottom',
    },
    {
      target: 'schedule-list',
      optional: true,
      title: 'Lịch từng ngày',
      body: 'Mỗi lịch ghi đội, giờ, hạng mục. Bấm dấu tích khi xong, đổi lịch hoặc hủy lịch phải ghi lý do. Một đội không nhận hai lịch trùng giờ.',
      side: 'top',
    },
  ],
};

const fuWarranty: TourDef = {
  id: 'fu-warranty',
  title: 'Bảo hành',
  screen: 'Bảo hành',
  summary: 'Phiếu bảo hành từ hạng mục đã nghiệm thu: trong hạn hay hết hạn, xếp lịch sửa, ghi kết quả và phí sửa.',
  routes: ['/warranty'],
  perms: ['customers.read'],
  steps: [
    {
      target: 'warranty-filter',
      route: '/warranty',
      title: 'Tìm và lọc phiếu bảo hành',
      body: 'Tìm theo mã phiếu, tên khách hoặc hạng mục. Mặc định hiện phiếu đang xử lý; chọn Đã sửa xong, Từ chối hoặc Tất cả để xem lại.',
      side: 'bottom',
    },
    {
      target: 'warranty-list',
      title: 'Phiếu bảo hành',
      body: 'Khách báo lỗi thì mở đơn nội thất, bấm Bảo hành ở hạng mục đã nghiệm thu để lập phiếu. Hạn bảo hành tính từ ngày nghiệm thu; nhãn Trong hạn hoặc Hết hạn cho biết có được sửa miễn phí không. Bấm mã đơn để mở lại đơn.',
      side: 'top',
    },
    {
      target: 'warranty-schedule',
      optional: true,
      title: 'Xếp lịch sửa',
      body: 'Chọn đội và giờ đến sửa. Lịch sửa hiện chung trong Lịch giao lắp và không được trùng giờ với lịch khác của đội.',
      side: 'left',
    },
    {
      target: 'warranty-resolve',
      optional: true,
      title: 'Ghi kết quả',
      body: 'Sửa xong thì ghi cách xử lý; từ chối bảo hành phải ghi lý do. Phiếu hết hạn bảo hành nhập phí sửa, số tiền tự ghi vào công nợ của khách.',
      side: 'left',
    },
  ],
};

export const TOURS: TourDef[] = [welcome, storeInfo, products, inventory, fleet, customers, projects, fuOrders, fuSchedule, fuWarranty, sales, deliveries, reports, printing];

/**
 * Hành trình đầy đủ theo thứ tự nghiệp vụ cửa hàng nội thất: chuẩn bị cửa hàng → hàng hóa, đơn vị, giá →
 * nhập kho → xe giao hàng → khách và công trình (đo đạc, báo giá) → đơn nội thất → lịch giao lắp → bảo hành → bán lẻ → giao hàng → báo cáo.
 * Màn người dùng không có quyền thì tự bỏ qua (vd. thủ kho: Tổng quan → Sản phẩm → Nhập hàng → Xe → Khách → Công trình → Giao hàng).
 */
export const FULL_JOURNEY: JourneyDef = {
  id: 'journey-full',
  title: 'Hướng dẫn đầy đủ',
  summary: 'Đi lần lượt qua các màn chính, từ chuẩn bị cửa hàng, hàng hóa, khách và công trình tới báo giá, đơn nội thất, lịch giao lắp, bảo hành và báo cáo.',
  tourIds: ['welcome', 'store-info', 'products', 'inventory', 'fleet', 'customers', 'projects', 'fu-orders', 'fu-schedule', 'fu-warranty', 'sales', 'deliveries', 'reports'],
  autoStartRoles: ['admin'],
};
export const JOURNEYS: JourneyDef[] = [FULL_JOURNEY];

/** Checklist người mới (chỉ hiện cho chủ cửa hàng, xem CHECKLIST_PERM). */
export const CHECKLIST: ChecklistItemDef[] = [
  { id: 'store-info', title: 'Điền thông tin cửa hàng', tourId: 'store-info', fact: 'storeInfo' },
  { id: 'first-product', title: 'Thêm sản phẩm và đơn vị quy đổi', tourId: 'products', fact: 'hasProduct' },
  { id: 'stock', title: 'Nhập hàng vào kho', tourId: 'inventory', fact: 'hasReceipt' },
  { id: 'first-project', title: 'Thêm khách và công trình', tourId: 'projects', fact: 'hasProject' },
  { id: 'first-sale', title: 'Bán đơn hàng đầu tiên', tourId: 'sales', fact: 'hasSale' },
  { id: 'delivery', title: 'Lập phiếu giao hàng', tourId: 'deliveries', fact: 'hasDelivery' },
];

/** Quyền cần có để thấy checklist người mới (chủ cửa hàng). */
export const CHECKLIST_PERM = 'settings.manage';
