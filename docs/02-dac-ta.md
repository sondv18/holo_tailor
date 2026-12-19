# 02 · Đặc tả nghiệp vụ và kỹ thuật — HOLO Tailor

Tiền lưu **số nguyên đồng**. Thời gian lưu **mili-giây UTC**; "ngày" của đơn, của khoản thu và của kỳ tiền công tính theo múi giờ của tiệm trong Cài đặt. Vải tính theo **mét, làm tròn 2 chữ số lẻ**; số đo tính theo **cm, làm tròn 1 chữ số lẻ**. Máy chủ luôn tự tính lại tiền (không tin giá do giao diện gửi lên). Test đặt tên theo mã quy tắc (`tests/jobs.test.ts`, `tests/api.test.ts`, `packages/shared/src/shared.test.ts`).

---

## 1. Quy trình nghiệp vụ

```
Đã nhận → Đang may ⇄ Chờ thử → (vừa) ─────────────→ Kiểm tra → Chờ trả → Đã trả
   │          │         │                              │   ▲       │
   │          │         └→ (chưa vừa) Sửa sau thử ──────┘   │       └→ mở lại: Sửa sau thử (có lý do)
   │          └──────────── xong mọi công đoạn ─────────────┘
   └── mọi trạng thái chưa trả: Hủy (BR-20)        Kiểm tra không đạt → Sửa sau thử
```

| Trạng thái (`status`) | Nghĩa |
|---|---|
| `received` Đã nhận | Vừa nhận đơn, chưa ai bắt tay làm |
| `sewing` Đang may | Thợ đang làm các công đoạn. Báo xong công đoạn đầu tiên thì đơn tự sang trạng thái này |
| `fitting` Chờ thử | Đang chờ khách đến thử (phải có lịch thử chưa ghi kết quả) |
| `altering` Sửa sau thử | Thử chưa vừa, hoặc kiểm tra không đạt, hoặc mở lại từ Chờ trả |
| `qc` Kiểm tra | Kiểm tra hoàn thiện trước khi giao |
| `ready` Chờ trả | Đã kiểm tra đạt, chờ khách nhận |
| `delivered` Đã trả | Đã giao hết hàng, thu đủ tiền, chốt doanh thu. Không sửa được nữa |
| `cancelled` Đã hủy | Hủy trước khi giao |

Bảng chuyển bằng tay (`JOB_FLOW`, `packages/shared/src/tailor.ts`): `received → sewing`; `sewing → fitting, qc`; `fitting → sewing`; `altering → fitting, qc`; `ready → altering` (bắt buộc lý do). Các bước khác chỉ đi qua thao tác riêng: Ghi kết quả thử (`fitting →` `altering` / `sewing` / `qc`), Kiểm tra (`qc →` `ready` / `altering`), Trả hàng (→ `delivered`), Hủy (→ `cancelled`).

Ba **loại đơn** (`kind`):

| Loại | Dùng cho |
|---|---|
| `tailor` May đo | May theo số đo khách: áo, quần, váy, áo dài, vest… |
| `alter` Sửa nhanh | Lên gấu, bóp eo, thay khóa… tính giá theo món, không nhắc cọc |
| `uniform` Đồng phục | Đơn số lượng lớn của cơ quan, trường, lớp: danh sách người mặc và cỡ |

## 2. Quy tắc nghiệp vụ (BR)

### 2.1. Nhận đơn

| Mã | Quy tắc |
|---|---|
| BR-01 | Đơn bắt buộc có khách (tên hoặc số điện thoại) và ít nhất một sản phẩm may hoặc hạng mục sửa. Số điện thoại đã có thì gắn vào khách cũ. Ghi yêu cầu chung, ghi chú nhận đơn, hẹn thử lần 1, hẹn trả |
| BR-02 | Mã đơn theo ngày của tiệm: `DM-yyMMdd-NNN`, tăng dần trong ngày, không trùng |
| BR-03 | Mọi thao tác tạo chứng từ (tạo đơn, cọc, thu tiền, báo xong công đoạn, xuất vải, nhập kho, giao từng món, trả hàng) mang `clientKey`; gửi lại cùng khóa trả về kết quả cũ, không tạo thêm |
| BR-04 | Ảnh mẫu, ảnh vải, ảnh lúc thử, ảnh giao: JPEG, PNG hoặc WebP, tối đa 1,5 MB mỗi ảnh (giao diện tự thu nhỏ), tối đa 12 ảnh mỗi đơn, lưu trong cơ sở dữ liệu (nằm trong bản sao lưu) |
| BR-08 | Giá mặc định lấy từ bảng giá (mẫu may, hạng mục sửa, vải tiệm). Giá khác bảng giá cần quyền `job.price`. Sản phẩm tự nhập phải có giá; số lượng sản phẩm là số nguyên |
| BR-11 | Mỗi sản phẩm may ghi nguồn vải: không dùng vải, **vải khách mang** (bắt buộc mô tả, ghi số mét nhận) hoặc **vải tiệm** (bắt buộc có dòng vải từ kho gắn với sản phẩm đó, tính tiền theo mét) |
| BR-17 | Cọc khi nhận đơn hoặc thu thêm sau: không vượt số phải trả. Đơn may đo, đồng phục có cọc thấp hơn **mức tối thiểu (%)** trong Cài đặt thì **cảnh báo** (không chặn). Tiền phải trả = tổng dòng đã duyệt − giảm giá |
| BR-21 | Giảm giá cần quyền `job.price` và lý do, không lớn hơn tổng dòng đã duyệt; ghi nhật ký thao tác. Giảm giá phân bổ theo tỉ lệ vào các dòng khi trả hàng (khớp từng đồng) |

### 2.2. Số đo

| Mã | Quy tắc |
|---|---|
| BR-05 | Số đo theo **bộ** (áo, quần, váy, áo dài, vest), mỗi bộ có danh sách số đo riêng. Mỗi lần đo hoặc chỉnh là một **phiên bản mới** (không ghi đè, có người và thời điểm, đơn đã chỉnh nếu có); không có số nào đổi thì không tạo phiên bản. Sản phẩm may đo gắn phiên bản mới nhất lúc nhận đơn; thiếu số đo thì cảnh báo. Chỉnh số đo sau khi thử tạo phiên bản mới và sản phẩm chuyển sang dùng bản mới. Quyền `measure.edit` |

### 2.3. Trạng thái, lịch sử, hẹn

| Mã | Quy tắc |
|---|---|
| BR-06 | Chỉ chuyển theo bảng ở mục 1. Mỗi yêu cầu đổi trạng thái gửi kèm trạng thái người dùng đang thấy (`from`); khác trạng thái thật thì `409 STALE` để tải lại. Chuyển Kiểm tra khi còn công đoạn chưa xong bị chặn |
| BR-07 | Mọi thay đổi ghi `job_events` (chỉ thêm, không sửa, không xóa): loại, trạng thái trước và sau, ghi chú, dữ liệu kèm, người làm, thời điểm. Sửa thông tin đơn bắt buộc lý do và lưu giá trị trước khi sửa |
| BR-15 | Đơn chưa xong (trước `ready`) có hẹn trả đã qua là **trễ hẹn**; lịch thử chưa ghi kết quả đã qua giờ là **trễ hẹn thử**. Tô đỏ / cam ở danh sách, bảng việc, lịch hẹn, tổng quan; có bộ lọc riêng |
| BR-16 | Hẹn thử lần 1, lần 2…: mỗi lúc chỉ một lịch thử đang chờ (đặt lại thì dời lịch, không tạo lần mới). Chuyển sang Chờ thử phải có lịch thử. Ghi kết quả: **vừa** (còn công đoạn thì về Đang may, hết thì sang Kiểm tra) hoặc **cần sửa** (bắt buộc ghi chỗ sửa hoặc chỉnh số đo, sang Sửa sau thử, hẹn lần sau nếu cần). Đơn Chờ trả muốn hẹn thử phải mở lại trước |

### 2.4. Phát sinh, công đoạn, kiểm tra, kho vải

| Mã | Quy tắc |
|---|---|
| BR-09 | **Phát sinh** sau khi nhận đơn (thêu, ren, đổi kiểu, phụ liệu, may gấp…) là dòng chờ khách duyệt: chưa tính vào tiền phải trả, chưa tạo công đoạn, chưa xuất kho. Khách duyệt hoặc từ chối **từng dòng**, ghi kênh xác nhận (tại tiệm, gọi điện, tin nhắn); mọi dòng chờ phải được quyết. Còn phát sinh chờ duyệt thì không kiểm tra đạt, không trả hàng |
| BR-12 | Xuất vải, phụ liệu theo dòng đã duyệt của đơn (quyền `material.issue`): không vượt số trên đơn, không vượt tồn (`409 OUT_OF_STOCK`), ghi giá vốn bình quân lúc xuất. Hoàn kho bắt buộc lý do, không vượt số đã xuất |
| BR-13 | Nhập kho tính **giá vốn bình quân gia quyền** (làm tròn đồng); kiểm kê ghi chênh lệch có lý do. Kiểm tra hoàn thiện (quyền `job.qc`): **đạt** khi mọi công đoạn xong, không còn phát sinh chờ duyệt, vải phụ liệu đã xuất đủ, đơn đồng phục đủ người trong danh sách; **không đạt** bắt buộc ghi lỗi và về Sửa sau thử |
| BR-22 | **Đồng phục**: bắt buộc tên đơn vị đặt. Danh sách người mặc (tên, cỡ in hoa, ghi chú) theo từng dòng sản phẩm, không nhiều hơn số lượng; thiếu thì cảnh báo, sửa sau được; người đã nhận hàng không xóa được. Phiếu cho thợ in bảng cỡ |
| BR-23 | **Sửa nhanh** chỉ gồm hạng mục sửa (lên gấu, bóp eo…) tính giá theo món; mỗi hạng mục tạo một công đoạn Sửa đồ theo đơn giá công của hạng mục |

### 2.5. Giao hàng, tiền

| Mã | Quy tắc |
|---|---|
| BR-18 | Trả hàng (từ Chờ trả, quyền `job.deliver`): ghi người nhận, thu **đúng** số còn phải trả (nhiều cách trả, VietQR); trả thừa thì ghi phiếu hoàn. Chốt tiền phải trả, ngày trả, phân bổ giảm giá. Đơn đã trả **không sửa**: điều chỉnh bằng hoàn tiền liên kết với đơn |
| BR-19 | **Giao từng món** trước khi xong cả đơn (đồng phục giao theo người): chỉ món đã làm xong mọi công đoạn (không còn công đoạn làm lại chờ); thu ít nhất phần tiền tương ứng tỉ lệ số món đã giao trừ số đã trả. Giao hết thì phải qua Kiểm tra và Trả hàng |
| BR-20 | Hủy đơn (quyền `job.cancel`, bắt buộc lý do): vải phụ liệu đã xuất tự hoàn kho, tiền đã thu tự hoàn bằng chứng từ hoàn tiền. Đơn đã giao một phần không hủy được (hoàn tiền phần chưa giao). Đơn đã hủy không thu tiền, không thêm ảnh |

### 2.6. Tiền công thợ (TC)

| Mã | Quy tắc |
|---|---|
| TC-01 | Mẫu may trong bảng giá khai **đơn giá công từng công đoạn** (cắt, may, vắt sổ, đính cúc, là; hạng mục sửa: Sửa đồ). Dòng được duyệt tự tạo công đoạn có đơn giá > 0 với số lượng bằng số sản phẩm; sản phẩm tự nhập có một công đoạn May đơn giá 0. Quản lý giao công đoạn cho thợ; thợ chỉ báo xong việc của mình, việc chưa giao thì nhận về mình |
| TC-02 | Tiền công = đơn giá × số lượng, ghi **lúc báo xong**, tính vào ngày báo xong. Gửi lại cùng `clientKey` không ghi hai lần. Bỏ báo xong cần quyền `job.assign` và lý do, trừ tiền công khỏi kỳ |
| TC-03 | Làm dần (đồng phục): báo xong một phần số lượng thì phần còn lại tách thành công đoạn mới chưa làm |
| TC-04 | Thưởng, phạt, tạm ứng nhập theo ngày; lương cứng khai trong hồ sơ nhân viên, chia theo số ngày của kỳ |
| TC-05 | Bảng tiền công theo kỳ: số món-công đoạn, tiền công, thưởng, lương cứng, phạt, tạm ứng, còn nhận; chi tiết từng công đoạn. Thợ chỉ xem của mình |
| TC-06 | Chốt kỳ (chủ tiệm): ngày trong kỳ đã chốt không báo xong / bỏ báo xong công đoạn, không trả hàng, không hoàn tiền, không thêm xóa khoản tiền công. Mở chốt bắt buộc lý do |
| TC-07 | Thêm công đoạn sửa, làm lại (sau thử hoặc kiểm tra không đạt): đơn giá mặc định theo bảng giá của mẫu, khác bảng giá cần quyền `job.price` |

### 2.7. Báo cáo (BR-25)

Theo kỳ: đơn nhận, đơn trả, hủy, số món giao; doanh thu theo loại đơn, tách tiền may sửa và tiền vải phụ liệu; giảm giá, hoàn tiền, giá vốn vải phụ liệu, lãi gộp; theo cách trả; theo ngày; **năng suất thợ** theo công đoạn (số món, làm lại, tiền công); số ngày làm trung bình, tỉ lệ đúng hẹn; số lần thử trung bình, số lần sửa sau thử, kiểm tra không đạt; sản phẩm may nhiều; vải đã dùng; vải dưới tồn tối thiểu; **lãi từng đơn** (doanh thu − vải − tiền công); đơn quá hẹn; đơn đang làm theo trạng thái; thu chi và lãi lỗ. Xuất Excel báo cáo, danh sách đơn, tiền công.

## 3. Kiểm soát chung

| Yêu cầu | Cách làm |
|---|---|
| Phân quyền theo vai trò | Bảng mục 9; máy chủ kiểm lại mọi API (`requirePerm`), giao diện chỉ ẩn nút |
| Chi nhánh | Bản 0.1 một tiệm. Nhiều chi nhánh là việc sau 0.1 (xem `03-ke-hoach.md`) |
| Lưu người, thời điểm, lý do sửa, hủy, giảm giá | `job_events` + `audit_log`; lý do bắt buộc khi sửa thông tin đơn, giảm giá, hủy, hoàn tiền, hoàn kho, kiểm kê, bỏ báo xong, mở lại đơn, mở chốt kỳ |
| Giao dịch đã chốt điều chỉnh bằng chứng từ liên kết | BR-18, BR-20, TC-06 |
| Chống gửi trùng khi mất kết nối | BR-03 |
| Tìm kiếm, lọc, xuất Excel | Danh sách đơn: mã, tên, số điện thoại, đơn vị, người mặc, sản phẩm; lọc nhóm trạng thái, trễ hẹn, thử hôm nay, loại đơn, thợ; Excel |
| Sao lưu | Theo khuôn: tự động hằng ngày và trước khi nâng cấp, tải bản sao lưu, khôi phục |
| Đối soát cuối ca/kỳ | Sổ quỹ theo ngày (tiền mặt từ đơn + thu chi), kiểm két, chốt kỳ tiền công |

## 4. Các phân hệ

| Phân hệ | Chức năng |
|---|---|
| Đơn may | Danh sách, lọc, tìm, Excel; nhận đơn (khách, số đo, sản phẩm, vải, phụ liệu, người mặc, hẹn thử, hẹn trả, cọc, ảnh); chi tiết đơn (thao tác theo trạng thái, số đo theo sản phẩm, lịch thử, người mặc, ảnh, dòng và xuất/hoàn vải, công đoạn, tiền và lãi tạm tính, lịch sử) |
| Bảng việc | Cột theo trạng thái đang mở, trễ hẹn tô đỏ, trễ hẹn thử tô cam, số công đoạn xong, lọc việc của tôi |
| Lịch hẹn | Hẹn thử và hẹn trả 7 ngày, quá hẹn chưa xong xếp đầu |
| Kho vải | Vải (mét) và phụ liệu: màu, tồn, đang chờ xuất, giá bán, giá vốn, nhập kho, kiểm kê, lịch sử xuất nhập |
| Bảng giá | Mẫu may đo (loại sản phẩm, giá, vải dự kiến, đơn giá công từng công đoạn) và hạng mục sửa |
| In | Biên nhận (mã QR, hẹn thử, hẹn trả, cọc), phiếu cho thợ (số đo, mẫu, vải, công đoạn, cỡ; không ghi giá), phiếu giao hàng (khổ 80 / 58 mm) |
| Khách hàng | Tìm, ghi chú, **số đo theo bộ và lịch sử phiên bản**, lịch sử đơn, tổng chi tiêu |
| Nhân viên | Thợ may và nhân viên, tài khoản, lương cứng |
| Thu chi, tiền công, tổng quan | Theo khuôn HOLO, nguồn số liệu là đơn may và công đoạn |
| Cài đặt | Thông tin tiệm, cọc tối thiểu, số ngày hẹn trả gợi ý, điều khoản in trên biên nhận, VietQR, máy in, giao diện, ngôn ngữ, sao lưu |

## 9. Phân quyền

| Quyền | Chủ tiệm | Quản lý | Tiếp khách, thu ngân | Thợ may | Thủ kho vải |
|---|---|---|---|---|---|
| `job.view` xem đơn, bảng việc, lịch hẹn | ✓ | ✓ | ✓ | ✓ | ✓ |
| `job.create` nhận đơn, sửa đơn, hẹn thử, danh sách người mặc | ✓ | ✓ | ✓ | | |
| `job.work` báo xong công đoạn, chuyển tiến độ, ghi kết quả thử | ✓ | ✓ | (ghi kết quả thử) | ✓ | |
| `job.assign` giao công đoạn, thêm công đoạn, bỏ báo xong | ✓ | ✓ | | | |
| `job.approve` phát sinh, ghi nhận khách duyệt | ✓ | ✓ | ✓ | | |
| `job.qc` kiểm tra hoàn thiện | ✓ | ✓ | | | |
| `job.deliver` cọc, thu tiền, giao hàng | ✓ | ✓ | ✓ | | |
| `job.price` sửa giá, giảm giá | ✓ | ✓ | | | |
| `job.cancel` hủy đơn, hoàn tiền | ✓ | ✓ | | | |
| `measure.edit` đo, chỉnh số đo | ✓ | ✓ | ✓ | ✓ | |
| `material.issue` xuất, hoàn vải phụ liệu theo đơn | ✓ | ✓ | | ✓ | ✓ |
| `stock.manage` danh mục vải, nhập kho, kiểm kê | ✓ | ✓ | | | ✓ |
| `customer.manage` khách hàng | ✓ | ✓ | ✓ | | |
| `cash.manage` thu chi | ✓ | ✓ | | | |
| `report.view`, `payroll.view_all`, `payroll.manage` | ✓ | ✓ | | | |
| `payroll.close`, `catalog.manage`, `settings.manage`, `users.manage` | ✓ | | | | |

Mọi người xem được tiền công của chính mình. Bảng giá ai cũng xem được, chỉ chủ tiệm sửa.

## 10. Dữ liệu

Kiến trúc theo khuôn HOLO: Fastify + `node:sqlite`. Migration chỉ thêm mới (`apps/server/src/db/migrations.ts`; 0001, 0002 chưa phát hành).

| Bảng | Nội dung chính |
|---|---|
| `users`, `sessions`, `settings`, `audit_log` | Theo khuôn |
| `services` | Bảng giá: loại (may đo / sửa), loại sản phẩm (bộ số đo), giá, đơn giá công từng công đoạn (JSON), vải dự kiến |
| `staff`, `staff_salaries` | Nhân viên (`is_tech` = thợ may), lương cứng theo ngày áp dụng |
| `customers` | Khách hàng |
| `measure_sets` | Số đo: khách, bộ, phiên bản, giá trị (JSON, cm), ghi chú, đơn đã chỉnh, người, lúc. `UNIQUE(customer_id, kind, version)` |
| `materials` | Vải, phụ liệu: mã, tên, loại, màu, đơn vị, giá bán, tồn REAL (`CHECK >= 0`), giá vốn bình quân, tồn tối thiểu |
| `jobs` | Đơn: mã, ngày, loại, trạng thái, khách, đơn vị, yêu cầu, hẹn trả, giảm giá và lý do, lần phát sinh, số phải trả khi trả, người nhận, hủy (người, lúc, lý do), `client_key` |
| `job_lines` | Dòng: loại (sản phẩm / sửa / vải phụ liệu / phát sinh), mẫu hoặc vải, tên, kiểu dáng, số lượng, giá, trạng thái duyệt, nguồn vải, mô tả và số mét vải khách, dòng sản phẩm của vải tiệm, phiên bản số đo, số đã xuất, giá vốn, số đã giao, giảm giá phân bổ |
| `job_tasks` | Công đoạn: dòng, công đoạn, số lượng, đơn giá, tiền công, thợ, trạng thái, làm lại, ngày báo xong, `client_key` |
| `job_fittings` | Lịch thử: lần, giờ hẹn, giờ thử, kết quả, ghi chú |
| `job_people` | Người mặc đồng phục: dòng, tên, cỡ, ghi chú, lúc nhận hàng |
| `stock_moves` | Nhập, xuất theo đơn, hoàn, điều chỉnh: số lượng có dấu (REAL), giá vốn, đơn, dòng, nhà cung cấp, `client_key` |
| `job_payments` | Cọc, thu, hoàn: cách trả, số tiền, ngày, `client_key` |
| `job_events` | Lịch sử đơn (BR-07) |
| `job_photos` | Ảnh (BLOB) |
| `cash_entries`, `cash_counts` | Thu chi ngoài đơn, kiểm két |
| `payroll_items`, `payroll_periods` | Khoản tiền công, kỳ đã chốt |

## 11. Cập nhật tức thời giữa các máy

Máy chủ phát sự kiện qua SSE (`/api/v1/events`) với loại `jobs`, `stock`, `catalog`; các màn đang mở tự tải lại (danh sách đơn, bảng việc, lịch hẹn, chi tiết đơn, kho). Mất kết nối thì tự nối lại.

## 12. Kiểm thử bắt buộc

- Mỗi quy tắc BR và TC có ít nhất một test API (fastify inject) mang mã trong tên.
- Phân quyền theo bảng mục 9 (`tests/api.test.ts`).
- Tiền khớp từng đồng: phải trả, đã thu, hoàn, tiền công, giá vốn bình quân, chia giảm giá.
- Test không phụ thuộc múi giờ máy: chạy `TZ=UTC pnpm test` (CI GitHub chạy UTC).
- i18n đủ bản dịch tiếng Anh cho mọi câu `t()` (`tests/i18n.test.ts`).
