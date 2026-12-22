# 02 · Đặc tả — HOLO Furniture

Quy tắc nghiệp vụ đánh mã **BR-xx**. BR-01…BR-22 là phần bán lẻ, giao hàng, công nợ kế thừa từ khuôn (test trong `tests/building.test.ts`); BR-30…BR-49 là nghiệp vụ riêng cửa hàng nội thất (test trong `tests/furniture.test.ts`). Quy tắc chung kế thừa từ khuôn POS (tiền số nguyên đồng, thời gian ms UTC, tồn chỉ đổi qua `postMovement`, audit, chống gửi trùng) vẫn áp dụng.

## 1. Đơn vị và giá

- **BR-01 Quy đổi đơn vị.** Mỗi sản phẩm có một đơn vị gốc (hệ số 1). Đơn vị khác có hệ số `factor_milli` (nghìn phần, cho phép số lẻ như 7,22) quy về đơn vị gốc; có thể khai theo đơn vị cha (Kiện = 20 Tấm, Cuộn = 50 Mét). Số lượng quy về gốc = làm tròn half-up đến 0,001. Tồn, giá vốn, thẻ kho luôn theo đơn vị gốc.
- **BR-02 Giá theo đơn vị bán.** Giá khai riêng cho từng đơn vị (không suy từ hệ số). Không sửa hệ số của đơn vị đã có giao dịch (bán, nhập, kiểm kê); muốn đổi phải tạo đơn vị mới.
- **BR-03 Giá theo nhóm khách.** Nhóm khách có mức giá `retail` (lẻ), `contractor` (đối tác: kiến trúc sư, nhà thầu), `dealer` (đại lý). Đơn vị thiếu giá riêng thì dùng giá lẻ. Đổi khách trên đơn tạm thì tính lại giá các dòng chưa sửa tay.
- **BR-04 Sửa giá tay, giảm giá** vượt hạn mức vai trò cần quản lý duyệt PIN (kế thừa khuôn), lưu người duyệt và lý do.

## 2. Giao hàng

- **BR-05 Đơn giao hàng** (`fulfillment = delivery`) bắt buộc có khách và địa chỉ (nhập tay hoặc lấy từ công trình). Lúc bán **không trừ tồn**; phần chưa giao được giữ (reserved). Không bán vượt tồn khả dụng = tồn thực − giữ (trừ khi cho phép tồn âm).
- **BR-06 Trừ tồn khi xác nhận giao**, theo số lượng thực giao, ghi giá vốn tại thời điểm giao.
- **BR-07 Giao nhiều lần.** Một đơn có nhiều phiếu giao; tổng đã lên phiếu (chưa hủy) không vượt phần còn lại. Trạng thái đơn: chờ giao → giao một phần → đã giao đủ.
- **BR-08 Xác nhận phiếu giao** ghi người nhận, số thực giao từng dòng (được ít hơn kế hoạch, phần thiếu quay lại chờ giao), ký nhận. Phiếu đã xác nhận không sửa; gửi lại do mất mạng trả kết quả cũ. Phiếu chưa giao hủy được kèm lý do.
- **BR-09 Phí giao.** Theo km (đơn giá × km), theo chuyến, hoặc miễn phí; cộng phí bốc xếp. Khi xác nhận, phí ghi vào công nợ khách (gắn công trình của đơn). Chi phí chuyến chỉ dùng tính **lãi chuyến** = phí vận chuyển + bốc xếp − chi phí.

## 3. Trả hàng, hủy

- **BR-10 Trả hàng.** Không trả vượt số đã giao (đơn giao) hoặc đã bán (đơn tại quầy) trừ phần đã trả. Hàng trả cộng lại tồn. Tiền = đơn giá thực sau chiết khấu × số lượng, trừ công nợ hoặc hoàn tiền mặt/chuyển khoản. Cần quyền `returns.create` hoặc quản lý duyệt.
- **BR-11 Hủy phần chưa giao.** Chỉ với đơn giao hàng, không vượt phần chưa giao và chưa lên phiếu, không đụng tồn; tiền xử lý như BR-10.
- **BR-20 Không hủy cả đơn** đã có phiếu giao được xác nhận hoặc đã có phiếu trả; phải dùng trả hàng / hủy phần chưa giao. Hủy đơn giao chưa giao thì hủy luôn các phiếu giao đang chờ.

## 4. Công nợ khách

- **BR-12 Công nợ theo công trình.** Mỗi bút toán công nợ có thể gắn công trình. Công trình thuộc một khách; đơn chỉ gắn công trình đang thực hiện của chính khách đó.
- **BR-13 Hạn mức nợ.** Bán ghi nợ làm dư nợ vượt hạn mức bị chặn, cần quyền `debt.override_limit` hoặc quản lý duyệt PIN.
- **BR-14 Nợ quá hạn chặn bán.** Khi bật cài đặt (mặc định bật), khách có nợ quá hạn thì bán ghi nợ thêm cần quản lý duyệt.
- **BR-15 Hạn thanh toán.** Khách có số ngày hạn; mỗi khoản tăng nợ có `due_at` = thời điểm phát sinh + số ngày. Khoản giảm phân bổ FIFO vào khoản tăng cũ nhất; nợ quá hạn là phần chưa phân bổ của khoản đã qua hạn.
- **BR-16 Thu nợ từng phần**, có thể chỉ định công trình (không vượt nợ của công trình), chống gửi trùng bằng `Idempotency-Key`, in phiếu thu.
- **BR-17 Đối chiếu công nợ** theo kỳ (có thể theo công trình): nợ đầu kỳ + phát sinh tăng − phát sinh giảm = nợ cuối kỳ; in biên bản có chỗ ký hai bên.

## 5. Nhà cung cấp, ca, kiểm soát

- **BR-18 Công nợ nhà cung cấp.** Xác nhận phiếu nhập có nhà cung cấp ghi tăng nợ phải trả; trả tiền từng phần không vượt số đang nợ; ghi tăng nợ đầu kỳ/điều chỉnh có lý do.
- **BR-19 Đối soát ca.** Tiền mặt dự kiến = đầu ca + bán tiền mặt + thu nợ tiền mặt − hoàn hủy đơn − hoàn trả hàng tiền mặt − trả nhà cung cấp tiền mặt. Trả tiền mặt cho nhà cung cấp cần ca đang mở.
- **BR-21 Kiểm kê.** Phiếu kiểm kê ở trạng thái nháp (`draft`) sửa được số đếm; đã chốt thì không.
- **BR-22 Phân quyền.** Thủ kho: nhập kho, kiểm kê, xe, phiếu giao; không bán, không xem báo cáo. Kế toán: công nợ khách và nhà cung cấp, thu nợ, báo cáo, ca; không bán, không nhập kho.

## 7. Nội thất: hồ sơ công trình, đo đạc, báo giá

- **BR-30 Đo đạc và ảnh.** Mỗi công trình có danh sách số đo: vị trí/phòng, hạng mục, rộng × cao × sâu (mm, số nguyên 0…100 000), số lượng, mẫu, chất liệu, màu, ngày đo. Xóa số đo là xóa mềm. Ảnh hiện trường/mẫu lưu trong CSDL (JPEG/PNG/WebP, tối đa 1,5 MB sau khi thu nhỏ ở trình duyệt), gắn công trình và tùy chọn gắn số đo.
- **BR-31 Khối lượng tính tiền theo kích thước.** Mỗi dòng báo giá chọn cách tính: theo cái/bộ (= số lượng), theo m² (= rộng × cao × số lượng / 10⁶), theo mét dài (= rộng × số lượng / 1000); làm tròn 0,001. Tính theo m² bắt buộc có rộng và cao, theo mét dài bắt buộc có rộng. Thành tiền dòng = khối lượng × đơn giá, làm tròn đồng.
- **BR-32 Tổng, chiết khấu, cọc tối thiểu.** Tổng báo giá = tạm tính − chiết khấu (chiết khấu không vượt tạm tính). Cọc tối thiểu = tổng × tỷ lệ cọc (cài đặt, mặc định 30 %), làm tròn lên bội 1 000 đồng và không vượt tổng. Giá vốn dự kiến từng dòng chỉ người xem báo cáo mới thấy.
- **BR-33 Phiên bản báo giá.** Mỗi lần lập báo giá mới cho công trình là một phiên bản (số tăng dần, mã `BG`). Phiên bản mới chuyển các phiên bản còn hiệu lực trước đó (đang soạn, đã gửi, đã chốt mà chưa lên đơn) sang *đã thay thế*. Chỉ sửa được báo giá *đang soạn* hoặc *đã gửi*; đã chốt / đã thay thế thì tạo phiên bản mới (sao chép). Công trình đang có đơn mở thì không tạo phiên bản mới: thay đổi sau khi chốt ghi bằng phát sinh (BR-40).
- **BR-34 Duyệt thiết kế.** Báo giá có trạng thái thiết kế: chờ duyệt / đã duyệt / không duyệt. Không duyệt phải ghi lý do. Sửa nội dung báo giá đưa thiết kế về *chờ duyệt*.
- **BR-35 Khách chốt / từ chối.** Báo giá đang soạn hoặc đã gửi mới được chốt / từ chối; quá ngày hiệu lực thì không chốt được (tạo phiên bản mới). Từ chối phải ghi lý do. Lưu người ghi nhận, thời điểm, ghi chú.

## 8. Nội thất: đơn đặt, tiến độ, tiền

- **BR-36 Lên đơn.** Chỉ lên đơn (mã `DH`) từ báo giá khách đã chốt **và** thiết kế đã duyệt; mỗi báo giá tối đa một đơn. Hạng mục của đơn sao chép từ báo giá; chiết khấu báo giá phân bổ theo tỷ lệ giá trị từng hạng mục (dòng cuối nhận phần dư) để tổng hạng mục = giá trị hợp đồng. Giá vốn kế hoạch = khối lượng × giá vốn dự kiến.
- **BR-37 Tiến độ hạng mục theo nguồn hàng.** Có sẵn trong kho: chờ → sẵn sàng (xuất kho đơn vị gốc qua `postMovement`, không đủ tồn thì chặn, giá vốn = bình quân). Đặt nhà cung cấp: chờ → đã đặt NCC (bắt buộc chọn nhà cung cấp) → sẵn sàng (giá vốn thực tế ghi tăng công nợ phải trả nhà cung cấp). Sản xuất tại xưởng: chờ → đang sản xuất → sẵn sàng. Sau đó: đã giao → đã lắp → đã nghiệm thu. Mỗi lần chuyển ghi sự kiện (người, thời điểm, ghi chú). Tiến độ đơn (%) = bình quân bậc của các hạng mục chưa hủy.
- **BR-38 Thiếu cọc cần duyệt.** Chuyển hạng mục sang đặt NCC / sản xuất khi khách trả chưa đủ cọc tối thiểu cần quyền `orders.settle` hoặc quản lý duyệt PIN (lưu người duyệt).
- **BR-39 Thu cọc, thu tiền, hoàn tiền.** Phiếu thu (`TC`) / hoàn (`HT`) theo đơn, tiền mặt hoặc chuyển khoản, cần ca đang mở, chống gửi trùng bằng `Idempotency-Key`. Không thu vượt phần còn phải thu; hoàn không vượt số khách đã trả, phải có lý do và cần quản lý duyệt.
- **BR-40 Phát sinh có duyệt.** Phát sinh (mã `PS`) tăng hoặc giảm giá trị đơn kèm chi phí; ở trạng thái *chờ duyệt* chưa tính vào giá trị. Duyệt cần quyền `changes.approve` hoặc quản lý duyệt PIN; không duyệt phải có lý do; phát sinh giảm không làm giá trị đơn âm. Đơn còn phát sinh chờ duyệt thì chưa quyết toán.

## 9. Nội thất: giao lắp, nghiệm thu, bảo hành

- **BR-41 Lịch giao / lắp.** Lịch (mã `LL`) gồm loại (giao / lắp / bảo hành), đội, giờ bắt đầu – kết thúc (ms UTC, nhập và hiển thị theo giờ máy), các hạng mục. Giờ kết thúc phải sau giờ bắt đầu. Một đội không có hai lịch *chờ thực hiện* chồng giờ (chạm mép không tính là trùng). Lịch giao chỉ nhận hạng mục *sẵn sàng*; lịch lắp nhận hạng mục sẵn sàng / đã giao (và đã lắp khi lắp lại sau nghiệm thu lỗi). Một hạng mục không nằm trong hai lịch chờ cùng loại. Đổi lịch, hủy lịch phải ghi lý do.
- **BR-42 Hoàn thành lịch, giao từng phần.** Lịch giao xong chuyển các hạng mục sang *đã giao*; lịch lắp xong chuyển sang *đã lắp* (giao kèm lắp được). Một đơn giao/lắp nhiều đợt.
- **BR-43 Nghiệm thu.** Biên bản (mã `NT`) ghi người ký nhận, từng hạng mục đạt / lỗi (lỗi bắt buộc mô tả), gắn lịch lắp nếu có. Chỉ nghiệm thu hạng mục đã lắp, hoặc đã giao mà không cần lắp. Hạng mục đạt chuyển *đã nghiệm thu* và bắt đầu tính bảo hành; hạng mục lỗi giữ trạng thái để xếp lịch sửa / lắp lại.
- **BR-44 Bảo hành.** Hạn bảo hành = ngày nghiệm thu + số tháng của hạng mục (tháng lịch, cuối tháng thì lùi về ngày cuối). Phiếu bảo hành (`PBH`) chỉ cho hạng mục đã nghiệm thu, tự xác định trong hạn / hết hạn. Xếp lịch sửa tạo lịch loại bảo hành. Kết quả: đã sửa / từ chối (từ chối cần lý do). Trong hạn không thu phí; hết hạn thu phí sửa ghi vào công nợ khách theo công trình. Chi phí sửa ghi vào lãi công trình.

## 10. Nội thất: quyết toán, hủy, đối soát, báo cáo, quyền

- **BR-45 Quyết toán.** Chỉ khi mọi hạng mục chưa hủy đã nghiệm thu, không còn phát sinh chờ duyệt, không còn lịch chờ thực hiện. Khách trả thừa thì phải hoàn trước. Phần còn phải thu ghi công nợ khách gắn công trình, hạn thanh toán theo số ngày của khách (BR-15). Cần quyền `orders.settle` hoặc quản lý duyệt. Đơn đã quyết toán khóa, không sửa.
- **BR-46 Hủy đơn.** Chỉ hủy đơn chưa giao / lắp hạng mục nào; cần quản lý duyệt, lý do; hoàn cho khách không vượt số đã trả (phiếu hoàn chống gửi trùng). Phần đã trả không hoàn được giữ lại làm doanh thu hủy. Hủy đơn hủy luôn hạng mục, lịch chờ và phát sinh chờ duyệt.
- **BR-47 Đối soát ca.** Tiền mặt dự kiến cuối ca cộng thu cọc / thu tiền đơn nội thất bằng tiền mặt, trừ hoàn tiền mặt; báo cáo ca tách riêng tiền mặt / chuyển khoản của đơn nội thất.
- **BR-48 Báo cáo.** Tiến độ đơn (tiến độ %, hạng mục đã nghiệm thu, trễ hẹn, lịch kế tiếp, còn phải thu); lãi công trình = doanh thu − giá vốn hạng mục − chi phí giao lắp − chi phí phát sinh − chi phí bảo hành + phí bảo hành thu; tồn hàng mẫu trưng bày; hiệu suất đội lắp (số lịch, đúng hẹn trong 30 phút sau giờ kết thúc, hạng mục đã lắp, nghiệm thu đạt lần đầu, phiếu bảo hành). Tất cả xuất Excel / CSV theo ngôn ngữ.
- **BR-49 Phân quyền.** Tư vấn bán hàng: đo đạc, báo giá, lên đơn, thu tiền, tiếp nhận bảo hành. Thủ kho / điều phối lắp đặt: tiến độ hạng mục, đội, lịch giao lắp, nghiệm thu, bảo hành; không thu tiền, không duyệt phát sinh. Kế toán: thu tiền đơn, báo cáo; không xếp lịch. Quản lý / chủ: duyệt phát sinh, quyết toán, hủy đơn. Mọi thao tác sửa, hủy, giảm, duyệt lưu nhật ký người / thời điểm / lý do.

## 6. Chứng từ

| Tiền tố | Chứng từ |
|---|---|
| `BH` | Đơn bán |
| `PG` | Phiếu giao |
| `TH` | Trả hàng |
| `HG` | Hủy phần chưa giao |
| `TN` | Thu nợ khách |
| `TNCC` | Trả nhà cung cấp |
| `CT` | Mã công trình |
| `BG` | Báo giá nội thất (theo phiên bản) |
| `DH` | Đơn nội thất |
| `TC` / `HT` | Thu cọc, thu tiền / hoàn tiền đơn nội thất |
| `PS` | Phát sinh |
| `LL` | Lịch giao / lắp / bảo hành |
| `NT` | Biên bản nghiệm thu |
| `PBH` | Phiếu bảo hành |
