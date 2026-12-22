# Kiến trúc HOLO Furniture

```
FurnitureHoloAI.exe (C# launcher, khay hệ thống)
   │ chạy ẩn                       │ mở
   ▼                               ▼
runtime\node.exe server\main.cjs   msedge --app=http://127.0.0.1:<port>/pos --kiosk-printing
   │  Fastify 127.0.0.1 only  ◄────┘  (React SPA từ web\)
   ▼
%LOCALAPPDATA%\FurnitureHoloAI\data\furniture.db (SQLite WAL) + backups\*.fubak + logs\
```

## Nguyên tắc dữ liệu
- Tiền: số nguyên đồng (`*_minor`). Số lượng: nghìn phần (`qty_milli`). Hệ số quy đổi: nghìn phần (`factor_milli`, ví dụ 7220 = 7,22 kg/cây), quy về đơn vị gốc bằng `toBaseQty`. Làm tròn half-up bằng BigInt (`packages/shared/src/money.ts`).
- Tồn kho theo đơn vị cơ bản; mọi thay đổi tồn đi qua `postMovement` (ghi `stock_movements` + `stock_balances` + giá vốn bình quân) trong cùng transaction.
- Mọi lệnh ghi: `BEGIN IMMEDIATE` (lồng nhau dùng SAVEPOINT), audit log + outbox trong cùng transaction.
- Số chứng từ theo ngày kinh doanh (múi giờ cửa hàng): `BH-YYYYMMDD-0001`, `PN-`, `KK-`, `DC-`, `TN-`, phiếu giao `PG-`, trả hàng `TH-`, hủy phần chưa giao `HG-`, trả nhà cung cấp `TNCC-`; không tái sử dụng.
- Checkout / thu nợ idempotent bằng `Idempotency-Key`. Đơn tạm có `version` (optimistic).
- Snapshot tên/giá/giá vốn vào `sale_items`; sửa sản phẩm không ảnh hưởng đơn cũ.

## Bảo mật cục bộ
- Server chỉ nghe 127.0.0.1; kiểm tra Host/Origin (chống DNS rebinding / CSRF từ trang khác).
- Cookie phiên HttpOnly SameSite=Strict + header `X-CSRF-Token`; CSP chặn script ngoài.
- Mật khẩu/PIN băm scrypt; giới hạn đăng nhập sai.
- Thao tác vượt quyền trả `428 APPROVAL_REQUIRED`; quản lý nhập PIN ⇒ token duyệt dùng 1 lần, hết hạn 2 phút, ghi `approver_id` vào audit.
- Endpoint launcher dùng token ngẫu nhiên trong file `data/launcher.token`.

## Sao lưu
`.fubak` = zip(manifest.json, furniture.db) tạo bằng `DatabaseSync.backup()` (an toàn khi đang chạy); tùy chọn mã hóa AES-256-GCM (header `FUBAKENC1`, khóa dẫn xuất scrypt). Khôi phục: kiểm tra checksum, schema, `integrity_check` trên bản tạm, tự sao lưu bản hiện tại trước khi thay.

## In
- Hóa đơn: iframe ẩn tải `/print/sale/:id?auto=1` ⇒ `window.print()`; với `--kiosk-printing` đi thẳng máy in mặc định.
- Tem mã vạch: server dựng HTML (`/label-print/:token`, token 30 phút) và mở bằng trình duyệt mặc định để người dùng chọn máy in tem.

## Phần kế thừa khuôn (bán lẻ, giao hàng, công nợ)
- Lõi dùng lại được nằm ở `packages/shared/src/building.ts` (giá theo nhóm khách, phí giao, tiến độ giao/trả, phân bổ nợ FIFO, đối chiếu) và `packages/shared/src/money.ts` (quy đổi đơn vị). Không phụ thuộc cơ sở dữ liệu, test thuần được.
- Nghiệp vụ server: `apps/server/src/application/building.ts` (công trình, xe, tài xế, phiếu giao, trả hàng, báo cáo); bán hàng và công nợ mở rộng trong `sales.ts`, `partners.ts`.
- Đơn giao hàng không trừ kho lúc bán: số lượng chưa giao được tính là **giữ tồn** (`reservedQty`), tồn khả dụng = tồn thực − giữ. Xác nhận phiếu giao mới ghi `stock_movements` loại `delivery` và giá vốn.
- Công nợ khách: `customer_ledger_entries` có `project_id` và `due_at`; nợ quá hạn tính bằng phân bổ FIFO các khoản giảm vào khoản tăng cũ nhất.
- Migration `0002_building` chỉ thêm bảng/cột mới so với khuôn.

## Nghiệp vụ nội thất
- Quy tắc thuần ở `packages/shared/src/furniture.ts`: khối lượng tính tiền theo m² / mét dài / cái, tổng báo giá, cọc tối thiểu, phiên bản, bước chuyển tiến độ theo nguồn hàng, lịch trùng giờ, hạn bảo hành (cộng tháng lịch), số tiền quyết toán / hủy, lãi công trình, tỷ lệ đúng hẹn. Test thuần trong `tests/furniture.test.ts`.
- Server: `apps/server/src/application/furniture.ts`, migration `0003_furniture` (bảng `fu_measurements`, `fu_photos`, `fu_quotes`, `fu_quote_items`, `fu_orders`, `fu_order_items`, `fu_item_events`, `fu_payments`, `fu_changes`, `fu_teams`, `fu_jobs`, `fu_job_items`, `fu_acceptances`, `fu_acceptance_items`, `fu_warranty_claims`; cột `products.is_sample`). HTTP dưới `/api/v1/fu/...` trong `src/http/routes.ts`.
- Hạng mục hàng có sẵn xuất kho qua `postMovement` khi chuyển sẵn sàng; hạng mục đặt nhà cung cấp về thì ghi tăng công nợ phải trả. Quyết toán ghi phần còn thiếu vào `customer_ledger_entries` (nguồn `fu_order`, gắn công trình, hạn theo khách); phí sửa ngoài hạn bảo hành ghi nguồn `fu_warranty`.
- Thu cọc / thu tiền / hoàn tiền (`fu_payments`) dùng `Idempotency-Key` và gắn ca; đối soát ca cộng tiền mặt đơn nội thất. Thao tác cần duyệt (thiếu cọc, hoàn tiền, duyệt phát sinh, quyết toán, hủy) dùng `permOrApproval` ⇒ 428 + PIN.
- Giờ lịch giao lắp lưu ms UTC; web nhập/hiển thị bằng `datetime-local` theo giờ máy (`pages/fu/common.tsx`).
- Web: `apps/web/src/pages/fu` (hồ sơ công trình, soạn báo giá, đơn, lịch, bảo hành), in `print/PrintFuQuote.tsx`, `print/PrintFuAcceptance.tsx`.
