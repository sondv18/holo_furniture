# HOLO Furniture — ghi chú cho AI/agent

Phần mềm quản lý cửa hàng nội thất (mục 36 kế hoạch HOLO), dựng từ khuôn `holo_building` (bán hàng, quy đổi đơn vị, giao hàng, công nợ theo công trình). Thêm lõi nội thất: hồ sơ công trình, đo đạc, báo giá phiên bản, đơn và tiến độ hạng mục, lịch giao lắp, nghiệm thu, bảo hành, quyết toán.

- Monorepo pnpm: `apps/server` (Fastify + node:sqlite), `apps/web` (React/Vite/Tailwind 4), `packages/shared`, `launcher` (C# 5, .NET 4.8, build bằng `launcher/build.ps1`), `installer` (NSIS).
- Tên kỹ thuật: `FurnitureHoloAI`, biến môi trường `FU_`, cổng 48320, gói `@furniture/...`, localStorage `fu.`, cookie phiên `fusid`, CSDL `furniture.db`, sao lưu `.fubak`.
- Lõi nội thất: quy tắc thuần ở `packages/shared/src/furniture.ts`; nghiệp vụ ở `apps/server/src/application/furniture.ts` (bảng `fu_*`, migration `0003_furniture`); HTTP dưới `/api/v1/fu/...`; màn web ở `apps/web/src/pages/fu`. Phần kế thừa khuôn giữ tên kỹ thuật `building` (file `building.ts`, route `/building/...`).
- Node portable: trong bash `export PATH="/d/ai_code/pos_local/.tools/node:$PATH"` (hoặc `.tools/node` của repo nếu có).
- Lệnh: `TZ=UTC pnpm test` (test không được phụ thuộc múi giờ máy), `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm package`.
- Tài liệu: `docs/01-mo-ta-san-pham.md`, `docs/02-dac-ta.md` (quy tắc mã BR-xx), `docs/03-ke-hoach.md`, `docs/architecture.md`, `docs/adr/`. Test theo mã BR ở `tests/building.test.ts` (BR-01…22) và `tests/furniture.test.ts` (BR-30…49).
- Bất biến: tiền = số nguyên đồng; số lượng = milli; kích thước = mm nguyên; thời gian = ms UTC (ô giờ lịch nhập/hiển thị theo giờ máy); tồn chỉ đổi qua `postMovement`; ghi trong `tx()` + audit; migration chỉ thêm mới; API lỗi dạng `{code,message,details}` (lỗi nhập liệu 422); 428 APPROVAL_REQUIRED ⇒ client hỏi PIN rồi gửi lại với `X-Approval-Token`; thao tác tiền dùng `Idempotency-Key`.
- Thông báo lỗi server là câu tiếng Việt đã điền sẵn tham số (`fmt`), dịch ở server theo mẫu `{name}`: thêm câu mới thì thêm bản tiếng Anh. Mỗi câu `t('...')` mới phải có bản tiếng Anh trong `packages/shared/src/i18n/en/*.ts` (nội thất ở `en/furniture.ts`); `tests/i18n.test.ts` kiểm tra thiếu bản dịch và quét chữ ngành khác.
- Không đưa dữ liệu khách/thật vào test; dữ liệu thử ở `.devdata/` (gitignore). Dữ liệu mẫu đánh dấu "(mẫu)".
- Giữ `MIEN-TRU-TRACH-NHIEM.md`, `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md` và ô đồng ý ở Thiết lập lần đầu.
