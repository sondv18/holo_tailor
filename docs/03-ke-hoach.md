# 03 · Kế hoạch xây dựng — HOLO Tailor

Nguyên tắc:
- **Dựng từ khuôn HOLO Repair** (`D:/ai_code/holo_repair`, lõi phiếu việc nhiều trạng thái), giữ đăng nhập, phân quyền, i18n, giao diện sáng / tối và màu, launcher Windows, bộ cài, Docker, CI, sao lưu; thay thiết bị, linh kiện, bảo hành bằng đơn may, số đo, hẹn thử, công đoạn, kho vải.
- **Mỗi giai đoạn kết thúc bằng một bản dùng được.**
- Quy tắc nghiệp vụ lấy theo mã trong `02-dac-ta.md`; test đặt tên theo mã (ví dụ `BR-16 hẹn thử lần 1, lần 2…`).
- Giấy phép và miễn trừ bắt buộc theo khuôn: `MIEN-TRU-TRACH-NHIEM.md`, `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`, ô đồng ý ở màn Thiết lập lần đầu.
- Trạng thái và bảng chuyển ở một chỗ (`JOB_FLOW`, `packages/shared/src/tailor.ts`), nghiệp vụ trong `apps/server/src/app/jobs.ts`.

## Tên

| | Giá trị |
|---|---|
| Tên hiển thị | HOLO Tailor |
| Tên kỹ thuật (exe, thư mục dữ liệu, registry, mutex) | `TailorHoloAI` |
| Repo | GitHub `sondv18/holo_tailor` (thư mục máy `D:/ai_code/holo_tailor`) |
| Thư mục dữ liệu Windows | `%LOCALAPPDATA%\TailorHoloAI\data` |
| Tiền tố biến môi trường | `TL_` (`TL_DATA_DIR`, `TL_WEB_DIR`, `TL_PORT`, `TL_MODE`, `TL_ALLOW_LAN`, `TL_PUBLIC_HOSTS`, `TL_SECRET`…) |
| Khóa localStorage | `tl.` (`tl.lang`, `tl.mode`, `tl.accent`, `tl.menu`, `tl.nav`) |
| Gói | `@tailor/shared`, `@tailor/web`, `@tailor/server` |
| Cổng mặc định | 48220 |
| Cookie phiên | `tlsid` (`SESSION_COOKIE` trong `apps/server/src/http/app.ts`). Cookie không phân biệt cổng: mỗi bản sao **phải đổi tên cookie** riêng, nếu trùng thì các phần mềm HOLO chạy cùng 127.0.0.1 sẽ đăng xuất lẫn nhau |
| Ảnh Docker | `ghcr.io/sondv18/holo_tailor` |

> Đã phát hành thì **không đổi tên kỹ thuật** (thư mục dữ liệu, exe, registry): máy đã cài sẽ mất dữ liệu. Chỉ đổi tên hiển thị.

## Giai đoạn 0 — Dựng khung (xong)

- Sao chép holo_repair (bỏ `node_modules`, `release`, `.git`, dữ liệu) → đổi tên theo bảng trên; 0.1.0 ở cả 4 `package.json`.
- Bỏ thiết bị, IMEI, mật khẩu máy, linh kiện, bảo hành; giữ phiếu việc nhiều trạng thái, biên nhận QR, lịch sử, cọc, tiền công, nhân viên, khách, thu chi, cài đặt.
- Vai trò owner / manager / cashier (tiếp khách, thu ngân) / tailor (thợ may) / storekeeper (thủ kho vải) và bảng quyền mục 9 của `02-dac-ta.md`.
- Biểu tượng mới (cái kéo, màu #0f766e): favicon, icon đăng nhập, `launcher/assets/app.ico`.

**Xong khi:** typecheck, lint, test, build qua; đăng nhập được.

## Giai đoạn 1 — Đơn may → bản 0.1 (xong)

| STT | Màn hình / phần | Quy tắc |
|---|---|---|
| 1 | Nhận đơn (`/jobs/new`): loại đơn, khách, số đo, sản phẩm, kiểu dáng, nguồn vải, phụ liệu, người mặc, ảnh, hẹn thử, hẹn trả, cọc, giảm giá, in biên nhận | BR-01 → BR-05, BR-08, BR-11, BR-17, BR-21 → BR-23 |
| 2 | Danh sách đơn (`/jobs`): lọc nhóm trạng thái, trễ hẹn, thử hôm nay, loại đơn, thợ, tìm, Excel | BR-15 |
| 3 | Chi tiết đơn (`/jobs/:id`): thao tác theo trạng thái, hẹn thử và kết quả thử, chỉnh số đo, phát sinh và khách duyệt, công đoạn (giao, báo xong, làm dần, bỏ báo xong, thêm), xuất / hoàn vải, kiểm tra, giao từng món, trả hàng, cọc, thu, hoàn, hủy, người mặc, ảnh, lịch sử | BR-06 → BR-20, BR-22, TC-01 → TC-03, TC-07 |
| 4 | Bảng việc (`/board`), Lịch hẹn (`/agenda`) | BR-15, BR-16 |
| 5 | Kho vải (`/materials`): vải theo mét, phụ liệu, nhập kho, kiểm kê, lịch sử | BR-12, BR-13 |
| 6 | Bảng giá (`/catalog`): mẫu may đo với đơn giá công từng công đoạn, hạng mục sửa | TC-01 |
| 7 | In biên nhận, phiếu cho thợ, phiếu giao hàng | |
| 8 | Tổng quan và báo cáo, Excel | BR-25 |
| 9 | Tiền công theo công đoạn, chốt kỳ | TC-04 → TC-06 |
| 10 | Khách hàng (số đo theo phiên bản, lịch sử đơn), nhân viên (thợ may), thu chi, cài đặt (cọc tối thiểu, ngày hẹn trả gợi ý, điều khoản biên nhận) | BR-05 |
| 11 | Tiếng Anh đầy đủ, dữ liệu mẫu `scripts/demo.mjs` | |

**Xong khi:** typecheck, lint, `TZ=UTC` test, build qua; chạy thử trên trình duyệt ở cổng 48220 với dữ liệu mẫu.

## Giai đoạn 2 — sau 0.1

- **Nhiều chi nhánh:** bảng `branches`, đơn, kho, thu chi theo chi nhánh; tài khoản gắn chi nhánh; chuyển vải giữa chi nhánh.
- Nhắn tin (SMS / Zalo OA) báo khách: nhắc lịch thử, hàng xong; khách duyệt phát sinh bằng đường dẫn.
- Trang tra cứu đơn cho khách bằng mã đơn và số điện thoại.
- Công nợ khách doanh nghiệp (đồng phục trả sau), hóa đơn theo đợt giao.
- Nhập danh sách người mặc từ file Excel; in nhãn tên, cỡ cho từng chiếc đồng phục.
- Nhà cung cấp vải, phiếu nhập nhiều dòng, công nợ nhập hàng; vải theo cây (cuộn) và số mét còn lại của từng cây.
- Nhắc hàng để quá lâu chưa lấy.
- Bộ cài Windows và ảnh Docker bản 0.1 (dựng `launcher`, `installer`).

## Chạy khi phát triển

```bash
export PATH="/d/ai_code/pos_local/.tools/node:$PATH"
pnpm install
pnpm dev                       # máy chủ + giao diện
pnpm typecheck && pnpm lint && TZ=UTC pnpm test && pnpm build
# Chạy bản đã build với dữ liệu mẫu (thư mục dữ liệu trống):
TL_DATA_DIR=/tmp/tl TL_WEB_DIR=apps/web/dist node apps/server/dist/main.cjs
node scripts/demo.mjs http://127.0.0.1:48220 /tmp/tl/tai-khoan-mau.txt
```
