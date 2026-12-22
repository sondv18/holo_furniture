# HOLO Furniture

Phần mềm quản lý **cửa hàng nội thất** (tủ bếp, tủ áo, sofa, bàn ghế, giường, rèm… làm theo kích thước hoặc có sẵn): hồ sơ công trình, đo đạc, báo giá theo phiên bản, đơn đặt và tiến độ từng hạng mục, lịch giao lắp, nghiệm thu, bảo hành, công nợ. Dùng theo một trong hai cách:

- **Cài trên một máy Windows** tại cửa hàng: không cần Internet, dữ liệu nằm trên máy của bạn.
- **Cài lên máy chủ (VPS)**: chủ, tư vấn bán hàng, điều phối lắp đặt, kế toán vào bằng trình duyệt từ bất cứ đâu, kể cả điện thoại.

Phần mềm tự do, giấy phép **GPL-3.0-or-later**, dùng miễn phí.

## Tính năng chính (bản 0.1)

- **Hồ sơ công trình**: khách, địa chỉ, số đo từng hạng mục (rộng × cao × sâu mm, chất liệu, màu, mẫu), ảnh hiện trường và ảnh mẫu.
- **Báo giá theo phiên bản**: tính theo cái/bộ, theo m² hoặc mét dài từ số đo; chiết khấu, cọc tối thiểu, lãi dự kiến; gửi khách, duyệt thiết kế, khách chốt / từ chối có lý do; sửa sau khi chốt là phiên bản mới; in báo giá A4.
- **Đơn nội thất**: lên đơn từ báo giá đã chốt, mỗi hạng mục theo dõi nguồn hàng (có sẵn, đặt nhà cung cấp, sản xuất tại xưởng) và tiến độ; chưa đủ cọc thì đặt hàng / sản xuất cần quản lý duyệt PIN; hàng nhà cung cấp về tự ghi công nợ phải trả.
- **Thu cọc, thu tiền, hoàn tiền** theo đơn, chống gửi trùng khi mất mạng; **phát sinh** tăng/giảm có duyệt.
- **Lịch giao lắp** theo tuần, phân đội, chống trùng giờ, đổi lịch / hủy lịch có lý do, giao từng phần.
- **Nghiệm thu** từng hạng mục đạt / lỗi, in biên bản; **bảo hành** tính từ ngày nghiệm thu, trong hạn miễn phí, ngoài hạn thu phí vào công nợ.
- **Quyết toán** cọc và công nợ theo công trình; hủy đơn có hoàn tiền và phần giữ lại.
- **Báo cáo**: tiến độ đơn, lãi công trình, tồn hàng mẫu trưng bày, hiệu suất đội lắp; xuất Excel/CSV.
- Kế thừa khuôn: bán lẻ tại quầy (hàng có sẵn, phụ kiện), quy đổi đơn vị (Kiện/Tấm, Cuộn/Mét, Hộp/Cái), giá theo nhóm khách (lẻ, kiến trúc sư/nhà thầu, đại lý), giao hàng lẻ, trả hàng, công nợ khách và nhà cung cấp, kho, kiểm kê, ca làm việc, sao lưu.
- Vai trò Chủ cửa hàng / Quản lý / Tư vấn bán hàng-thu ngân / Thủ kho-điều phối lắp đặt / Kế toán; mọi thao tác sửa, hủy, giảm giá, duyệt đều lưu người, thời điểm, lý do.

## Cài đặt (người dùng)

Tải tại [trang Releases](https://github.com/sondv18/holo_furniture/releases): `FurnitureHoloAI-<phiên bản>-Setup.exe` (cài cho người dùng hiện tại, không cần quyền Administrator) hoặc bản `portable.zip` (giải nén và chạy `FurnitureHoloAI.exe`). Yêu cầu Windows 10/11 64-bit có Microsoft Edge. Xem [hướng dẫn nhanh](docs/user-guide/HUONG-DAN-NHANH.txt).

## Cài lên máy chủ (VPS)

Một lệnh trên VPS Ubuntu/Debian (Docker + HTTPS tự động):

```bash
curl -fsSL https://raw.githubusercontent.com/sondv18/holo_furniture/main/deploy/install.sh -o install.sh
sudo bash install.sh
```

Chi tiết: [Cài HOLO Furniture lên máy chủ](docs/user-guide/cai-dat-may-chu-vps.md). Image: `ghcr.io/sondv18/holo_furniture`.

## Phát triển

Mã nguồn: https://github.com/sondv18/holo_furniture

Yêu cầu: Node.js ≥ 26 (dùng `node:sqlite`), pnpm 10, Windows để build launcher.

```powershell
pnpm install
pnpm test            # kiểm thử (vitest): khuôn gốc, BR-01…BR-22 (tests/building.test.ts), nội thất BR-30…BR-49 (tests/furniture.test.ts)
pnpm typecheck
pnpm build           # build web (Vite) + bundle server (esbuild)
pnpm package         # đóng gói release/ (launcher C#, runtime Node, portable zip, Setup.exe nếu có NSIS)
```

Chạy thử khi phát triển: `pnpm --filter @furniture/server dev` (cổng 48320, dữ liệu theo `FU_DATA_DIR`) và `pnpm --filter @furniture/web dev` (Vite proxy `/api`).

Cấu trúc:

| Thư mục | Nội dung |
|---|---|
| `apps/server` | Fastify + node:sqlite, nghiệp vụ trong `src/application` (nội thất: `furniture.ts`), HTTP trong `src/http` |
| `apps/web` | React + Vite + Tailwind; màn nội thất ở `src/pages/fu`, màn bán hàng tại `src/pages/pos` |
| `packages/shared` | Tiền tệ số nguyên, quy tắc nội thất thuần (`furniture.ts`), phân quyền, schema zod, bản dịch |
| `launcher` | Launcher C# .NET Framework 4.8 (khay hệ thống, chạy server ẩn, mở Edge `--app`) |
| `installer` | Script NSIS |
| `docs` | Mô tả sản phẩm, đặc tả (mã BR), kế hoạch, kiến trúc, ADR, hướng dẫn |

## Giấy phép

Copyright © HOLO Furniture contributors. Phát hành theo [GNU GPL v3 hoặc mới hơn](LICENSE). Phần mềm cung cấp "nguyên trạng", không bảo hành. Các thành phần bên thứ ba giữ giấy phép riêng (xem `THIRD_PARTY_LICENSES.txt` trong bản phát hành).

## Miễn trừ trách nhiệm, điều khoản bổ sung, bảo mật

HOLO Furniture được cung cấp **nguyên trạng, không có bảo hành**. Tác giả chỉ chịu trách nhiệm về bản phát hành chính thức tại kho mã này; **bản do người khác sửa đổi, đóng gói lại hoặc tải từ nguồn khác thuộc trách nhiệm của người sửa đổi, phân phối**, kể cả lỗi bảo mật do họ gây ra.

- [MIEN-TRU-TRACH-NHIEM.md](MIEN-TRU-TRACH-NHIEM.md): miễn trừ trách nhiệm (tiếng Việt, có tóm tắt tiếng Anh).
- [DIEU-KHOAN-BO-SUNG.md](DIEU-KHOAN-BO-SUNG.md): điều khoản bổ sung theo Điều 7 GPL-3 (bản sửa đổi phải ghi rõ, không dùng tên và thương hiệu HOLO, bồi hoàn).
- [SECURITY.md](SECURITY.md): cơ chế bảo mật và cách báo lỗ hổng (báo riêng, không mở issue công khai).

The additional terms under GPLv3 section 7 in `DIEU-KHOAN-BO-SUNG.md` apply to this program and all modified versions.
