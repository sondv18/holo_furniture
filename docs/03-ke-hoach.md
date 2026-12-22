# 03 · Kế hoạch xây dựng — HOLO Furniture

Nguyên tắc:
- **Dựng từ khuôn HOLO Building** (`holo_building`): giữ đăng nhập, phân quyền, ca, kho, in ấn, sao lưu, i18n, sáng/tối, hướng dẫn, giao diện, launcher Windows, bộ cài, Docker, CI, cùng phần bán hàng, quy đổi đơn vị, giao hàng, công nợ. Thêm lõi nội thất (mã BR-30…BR-49).
- **Mỗi giai đoạn kết thúc bằng một bản dùng được.** Quy tắc theo mã trong `02-dac-ta.md`, test đặt tên theo mã.
- Giấy phép & miễn trừ bắt buộc: `MIEN-TRU-TRACH-NHIEM.md`, `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`, ô đồng ý ở Thiết lập lần đầu.

## Tên

| | Giá trị |
|---|---|
| Tên hiển thị | HOLO Furniture |
| Tên kỹ thuật (exe, thư mục dữ liệu, registry, mutex) | `FurnitureHoloAI` |
| Repo | GitHub `sondv18/holo_furniture` (thư mục máy `D:/ai_code/holo_furniture`) |
| Thư mục dữ liệu Windows | `%LOCALAPPDATA%\FurnitureHoloAI\data` |
| Tiền tố biến môi trường | `FU_` (`FU_DATA_DIR`, `FU_WEB_DIR`, `FU_PORT`, `FU_MODE`…) |
| Khóa localStorage | `fu.` |
| Cookie phiên | `fusid` |
| Gói | `@furniture/shared`, `@furniture/web`, `@furniture/server` |
| Cổng mặc định | 48320 |
| Ảnh Docker | `ghcr.io/sondv18/holo_furniture` |

> Đã phát hành thì **không đổi tên kỹ thuật**.

## Giai đoạn 0 — Dựng khung ✔

- Sao chép khuôn `holo_building`, đổi tên theo bảng (cổng 48320, cookie `fusid`, khóa `fu.`, `FU_`, `.fubak`), phiên bản 0.1.0; icon mới (sofa).
- Đơn vị mẫu ngành (Cái, Bộ, Chiếc, Tấm, Kiện, m², Mét, Cuộn, Hộp, Thanh…), nhóm khách Lẻ / Kiến trúc sư-nhà thầu / Đại lý, dữ liệu mẫu cửa hàng nội thất.
- Viết lại chữ ngành trong giao diện, bản dịch, tour, tài liệu, bộ cài, launcher; test quét chữ ngành khác.

**Xong khi:** typecheck, lint, test, build qua; đăng nhập được.

## Giai đoạn 1 — Lõi nội thất → bản 0.1 ✔

| STT | Hạng mục | Mã |
|---|---|---|
| 1 | Hồ sơ công trình, đo đạc, ảnh | BR-30 |
| 2 | Báo giá: khối lượng theo m² / mét dài / cái, chiết khấu, cọc tối thiểu | BR-31, BR-32 |
| 3 | Phiên bản báo giá, duyệt thiết kế, khách chốt / từ chối | BR-33…BR-35 |
| 4 | Lên đơn, tiến độ hạng mục theo nguồn hàng, thiếu cọc cần duyệt | BR-36…BR-38 |
| 5 | Thu cọc / thu tiền / hoàn tiền, phát sinh có duyệt | BR-39, BR-40 |
| 6 | Đội, lịch giao lắp chống trùng, giao từng phần, nghiệm thu | BR-41…BR-43 |
| 7 | Bảo hành, quyết toán, hủy đơn, đối soát ca | BR-44…BR-47 |
| 8 | Báo cáo tiến độ, lãi công trình, tồn mẫu, hiệu suất đội; Tổng quan; phân quyền | BR-48, BR-49 |
| 9 | Màn web: Công trình & báo giá, Đơn nội thất, Lịch giao lắp, Bảo hành, in báo giá / biên bản; tour hướng dẫn | |

**Xong khi:** test BR qua với `TZ=UTC`, kiểm trên trình duyệt cổng 48320 với dữ liệu mẫu (sáng/tối, tiếng Anh).

## Giai đoạn 2 — Mở rộng (sau 0.1)

- Định mức vật tư (BOM) cho hạng mục sản xuất, lệnh sản xuất chi tiết, trừ vật tư theo định mức.
- Nhiều chi nhánh, phân quyền theo chi nhánh; chuyển kho hàng mẫu giữa showroom.
- Gửi báo giá / biên bản qua Zalo, email; khách ký nghiệm thu trên điện thoại.
- Lịch theo dạng lưới giờ kéo thả; nhắc lịch cho đội lắp.
- Thanh toán theo tiến độ hợp đồng (nhiều đợt), cảnh báo đơn sắp trễ.
