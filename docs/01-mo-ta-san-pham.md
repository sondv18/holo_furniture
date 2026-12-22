# 01 · Mô tả sản phẩm — HOLO Furniture

## Đối tượng

Cửa hàng / xưởng nội thất quy mô nhỏ và vừa: nhận làm tủ bếp, tủ áo, kệ, giường, rèm theo kích thước căn hộ, nhà phố, văn phòng; bán thêm hàng có sẵn (sofa, bàn ghế, nệm, phụ kiện). Khách là chủ nhà, kiến trúc sư / nhà thầu và đại lý. Một đơn thường kéo dài vài tuần: đo đạc, báo giá nhiều lần, cọc, sản xuất hoặc đặt hàng, giao lắp nhiều đợt, nghiệm thu, rồi bảo hành.

## Vấn đề cần giải quyết

| Vấn đề thực tế | Cách HOLO Furniture xử lý |
|---|---|
| Số đo, ảnh hiện trường nằm rải rác trên điện thoại, sổ tay | Hồ sơ công trình gom số đo từng hạng mục (mm), chất liệu, màu, mẫu và ảnh |
| Báo giá sửa nhiều lần, không biết khách chốt bản nào | Báo giá theo phiên bản; bản mới thay thế bản cũ; ghi rõ ai chốt, lúc nào, lý do từ chối |
| Tính tiền theo m², mét dài dễ sai | Khối lượng tính tiền tự tính từ kích thước theo cách tính của từng dòng |
| Sản xuất khi khách chưa cọc đủ | Cọc tối thiểu theo tỷ lệ cài đặt; thiếu cọc mà đặt hàng / sản xuất phải quản lý duyệt PIN |
| Không biết hạng mục nào đang ở xưởng, nhà cung cấp hay đã giao | Tiến độ từng hạng mục theo nguồn hàng; tiến độ % của đơn; đơn trễ hẹn |
| Phát sinh nói miệng, cuối công trình cãi nhau | Phát sinh tăng / giảm có duyệt, chưa duyệt thì không tính |
| Đội lắp bị xếp trùng giờ | Lịch giao lắp theo đội, chặn trùng giờ, đổi lịch có lý do |
| Bàn giao không có biên bản, bảo hành không rõ hạn | Biên bản nghiệm thu từng hạng mục; bảo hành tính từ ngày nghiệm thu; ngoài hạn thu phí |
| Cọc, tiền thu nhiều lần, quyết toán lệch | Thu cọc / thu tiền / hoàn tiền theo đơn, chống gửi trùng; quyết toán ghi phần còn lại vào công nợ công trình |
| Không biết công trình lời lỗ | Báo cáo lãi công trình gồm giá vốn hạng mục, chi phí giao lắp, phát sinh, bảo hành |

## Phạm vi bản 0.1

- Hồ sơ công trình, đo đạc, ảnh; báo giá phiên bản, duyệt thiết kế, khách chốt; in báo giá.
- Đơn nội thất: tiến độ hạng mục, đặt nhà cung cấp (ghi công nợ phải trả), xuất kho hàng có sẵn, thu cọc / thu tiền / hoàn tiền, phát sinh có duyệt.
- Lịch giao lắp, đội lắp, giao từng phần, nghiệm thu, in biên bản, bảo hành.
- Quyết toán cọc và công nợ, hủy đơn; đối soát ca có tiền đơn nội thất.
- Báo cáo tiến độ, lãi công trình, tồn hàng mẫu, hiệu suất đội lắp; Excel/CSV.
- Kế thừa khuôn: bán lẻ, quy đổi đơn vị, giá theo nhóm khách, giao hàng lẻ, trả hàng, công nợ khách và nhà cung cấp, kho, kiểm kê, ca, sao lưu, chế độ máy chủ.
- Vai trò: Chủ cửa hàng, Quản lý, Tư vấn bán hàng/thu ngân, Thủ kho/điều phối lắp đặt, Kế toán.

## Ngoài phạm vi 0.1

Bản vẽ thiết kế / 3D, định mức vật tư (BOM) và lệnh sản xuất chi tiết ở xưởng, nhiều chi nhánh và phân quyền theo chi nhánh, nhiều kho, ký số biên bản, gửi báo giá qua Zalo/email, hóa đơn điện tử (xem ADR 0005).
