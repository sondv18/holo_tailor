# 01 · Mô tả sản phẩm — HOLO Tailor

> Phần mềm quản lý tiệm may đo, sửa quần áo, nhận may đồng phục: **đơn may nhiều trạng thái** từ lúc đo khách đến lúc giao hàng, số đo khách theo phiên bản, hẹn thử, công đoạn cắt may giao cho thợ và tính tiền công theo công đoạn, kho vải theo mét, thu chi và báo cáo lãi từng đơn. Miễn phí, mã nguồn mở (GPL-3.0), cùng khuôn với các phần mềm HOLO khác.

## 1. Vấn đề

Tiệm may nhỏ thường quản lý bằng sổ số đo, giấy biên nhận viết tay và trí nhớ của chủ tiệm:

- **Sổ số đo** viết tay, khách quay lại sau một năm không biết số nào mới nhất, ai đo, đã chỉnh gì sau lần thử.
- **Hẹn thử, hẹn trả** nhớ trong đầu; khách đến thử mà hàng chưa cắt, hoặc hàng xong nằm cả tháng không ai gọi.
- **Vải khách mang** không ghi số mét, cắt thiếu thì tranh cãi; vải của tiệm bán lẻ theo mét nhưng không biết tồn bao nhiêu, giá vốn bao nhiêu.
- **Phát sinh miệng:** khách bảo thêm ren, đổi kiểu cổ; đến lúc trả hàng không ai nhớ giá đã thỏa thuận.
- **Tiền công thợ** tính theo sản phẩm, theo công đoạn (cắt, may, vắt sổ, đính cúc, là) cộng tay cuối tháng, hay sai và hay cãi nhau.
- **Đơn đồng phục** vài chục, vài trăm chiếc: danh sách tên, cỡ trên giấy, giao dần từng người không biết ai đã nhận.
- Cuối tháng không biết **đơn nào lãi**, đơn nào lỗ sau khi trừ vải và tiền công.

## 2. Giải pháp: một đơn may đi suốt từ lúc đo đến lúc giao

```
Đã nhận → Đang may ⇄ Chờ thử → (vừa) → Kiểm tra → Chờ trả → Đã trả
                        └→ (chưa vừa) Sửa sau thử → Hẹn thử lần 2 / Kiểm tra
```

1. **Nhận đơn trong một màn:** khách (tự nhận khách cũ theo số điện thoại), loại đơn (may đo, sửa nhanh, đồng phục), sản phẩm theo bảng giá kèm kiểu dáng, nguồn vải (vải khách mang có mô tả và số mét, hoặc vải tiệm lấy từ kho), phụ liệu, số đo, ảnh mẫu và ảnh vải, hẹn thử lần 1, hẹn trả, cọc. In **biên nhận** có mã đơn và mã QR.
2. **Số đo theo bộ và theo phiên bản:** áo, quần, váy, áo dài, vest; mỗi lần đo hay chỉnh sau thử là một phiên bản mới, xem lại được số nào đổi, ai đổi, đổi lúc nào. Đơn gắn đúng phiên bản dùng để cắt.
3. **Công đoạn và thợ:** mỗi mẫu trong bảng giá khai đơn giá công từng công đoạn; nhận đơn là có sẵn danh sách công đoạn. Quản lý giao việc, thợ báo xong trên điện thoại, đồng phục báo xong dần từng phần. **Tiền công tự tính** khi báo xong.
4. **Hẹn thử:** lịch hẹn theo ngày, ghi kết quả thử (vừa / cần sửa), chỉnh số đo, thêm công đoạn sửa, hẹn lần 2.
5. **Phát sinh cho khách duyệt** từng dòng, ghi kênh xác nhận; chưa duyệt thì chưa tính tiền, chưa giao thợ.
6. **Kiểm tra hoàn thiện** trước khi giao: chỉ đạt khi xong mọi công đoạn, đã xuất đủ vải, đủ danh sách người mặc.
7. **Giao từng món** hoặc theo từng người (đồng phục), thu tiền tương ứng; **trả hàng** thu nốt, in phiếu giao hàng.
8. **Kho vải theo mét** và phụ liệu: nhập kho có giá vốn bình quân, xuất theo đơn, kiểm kê, cảnh báo sắp hết.
9. **Báo cáo:** doanh thu, lãi gộp, lãi từng đơn, năng suất thợ theo công đoạn, đúng hẹn, số lần thử, vải đã dùng; xuất Excel.

## 3. Người dùng

| Vai trò | Việc chính |
|---|---|
| Chủ tiệm | Bảng giá và đơn giá công, nhân viên, cài đặt, chốt kỳ lương, xem mọi báo cáo |
| Quản lý | Giao việc cho thợ, kiểm tra hoàn thiện, sửa giá, giảm giá, hủy đơn, kho, thu chi, báo cáo |
| Tiếp khách, thu ngân | Nhận đơn, đo khách, hẹn thử, ghi kết quả thử, phát sinh cho khách duyệt, thu tiền, giao hàng |
| Thợ may | Xem việc của mình, báo xong công đoạn, ghi số đo, lấy vải theo đơn, xem tiền công của mình |
| Thủ kho vải | Danh mục vải phụ liệu, nhập kho, xuất theo đơn, kiểm kê |

## 4. Phạm vi bản 0.1

- Một tiệm; chạy trên máy Windows (điện thoại, máy tính bảng trong tiệm vào qua Wi-Fi) hoặc trên VPS gắn tên miền.
- Đủ các phân hệ ở mục 4 của `02-dac-ta.md`, tiếng Việt và tiếng Anh, giao diện sáng / tối.
- Chưa có: nhiều chi nhánh, nhắn tin cho khách, trang tra cứu đơn cho khách, công nợ khách doanh nghiệp (xem `03-ke-hoach.md`).

## 5. Nguyên tắc

- Mọi thao tác quan trọng có người, thời điểm, lý do; đơn đã trả không sửa, điều chỉnh bằng chứng từ hoàn tiền.
- Tiền là số nguyên đồng, khớp từng đồng; vải theo mét lẻ.
- Dữ liệu nằm trên máy của tiệm; không có máy chủ trung tâm.
