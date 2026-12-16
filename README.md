# HOLO Tailor

Phần mềm quản lý tiệm may đo, sửa quần áo, nhận may đồng phục: **đơn may nhiều trạng thái** từ lúc đo khách đến lúc giao hàng, số đo khách theo phiên bản, hẹn thử, công đoạn cắt may giao thợ và tiền công theo công đoạn, kho vải theo mét, phát sinh cho khách duyệt, giao từng món, thu chi, báo cáo lãi từng đơn. Chạy trên máy Windows không cần mạng (điện thoại, máy tính bảng trong tiệm vào qua Wi-Fi) hoặc trên VPS gắn tên miền.

Giấy phép: GPL-3.0-or-later. Cùng khuôn với HOLO Repair và các phần mềm HOLO khác.

## Cách tiệm dùng

```
Nhận đơn, đo → Đang may ⇄ Chờ thử → (chưa vừa) Sửa sau thử → Kiểm tra → Chờ trả → Trả hàng, thu tiền
```

Quy tắc nghiệp vụ: [docs/02-dac-ta.md](docs/02-dac-ta.md). Kế hoạch các giai đoạn: [docs/03-ke-hoach.md](docs/03-ke-hoach.md).

## Trạng thái

Bản 0.1.0: nhận đơn may đo / sửa nhanh / đồng phục (khách, số đo theo bộ và phiên bản, mẫu, kiểu dáng, vải khách mang hoặc vải tiệm, phụ liệu, người mặc và cỡ, ảnh, hẹn thử, hẹn trả, cọc, in biên nhận có QR), công đoạn cắt / may / vắt sổ / đính cúc / là / sửa giao thợ và báo xong (làm dần), hẹn thử và kết quả thử, chỉnh số đo, sửa sau thử, phát sinh khách duyệt từng dòng, kiểm tra hoàn thiện, giao từng món, trả hàng (nhiều cách trả, VietQR), hủy và hoàn tiền bằng chứng từ, lịch hẹn, bảng việc, kho vải theo mét và phụ liệu (giá vốn bình quân, xuất theo đơn, kiểm kê), tiền công theo công đoạn (lương cứng, thưởng, phạt, tạm ứng, chốt kỳ), khách hàng, thu chi, báo cáo lãi từng đơn và năng suất thợ, Excel, 5 vai trò, sáng/tối, tiếng Việt/English.

## Chạy khi phát triển

Cần Node 26 và pnpm 10.

```bash
pnpm install
pnpm dev          # máy chủ :48220 (tsx watch) + giao diện Vite :5180
pnpm typecheck && pnpm lint && TZ=UTC pnpm test
pnpm build        # apps/web/dist + apps/server/dist/main.cjs
```

Chạy bản đã build:

```bash
TL_WEB_DIR=apps/web/dist node apps/server/dist/main.cjs
```

Mở trình duyệt tại địa chỉ máy chủ in ra, tạo tài khoản chủ tiệm. Dữ liệu mẫu để thử (thư mục dữ liệu trống): `node scripts/demo.mjs http://127.0.0.1:48220 <file ghi tài khoản>`.

## Cài trên VPS

```bash
curl -fsSL https://raw.githubusercontent.com/sondv18/holo_tailor/main/deploy/install.sh -o install.sh
sudo bash install.sh
```

Docker + Caddy (HTTPS tự động), sao lưu hằng ngày. Chi tiết: [docs/04-cai-dat-vps.md](docs/04-cai-dat-vps.md).

## Biến môi trường

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `TL_DATA_DIR` | Thư mục dữ liệu (`tailor.db`, `secret.key`, log) | `%LOCALAPPDATA%\TailorHoloAI\data` hoặc `~/.local/share/TailorHoloAI/data` |
| `TL_PORT` | Cổng | 48220 (chế độ máy tự tìm cổng trống) |
| `TL_WEB_DIR` | Thư mục giao diện đã build | — |
| `TL_SECRET` | Chuỗi bí mật để mã hóa thông tin nhạy cảm (nên đặt trên VPS); nếu trống tự sinh `secret.key` | — |
| `TL_MODE` | `desktop` hoặc `server` (VPS) | desktop |
| `TL_PUBLIC_HOSTS` | Tên miền được phép (chế độ server) | — |
| `TL_SETUP_TOKEN` | Mã bắt buộc khi tạo tài khoản chủ trên VPS | sinh ngẫu nhiên, in ra log và file `setup-token.txt` |
| `TL_HOST`, `TL_ALLOW_LAN` | Địa chỉ lắng nghe (server); cho máy khác trong LAN truy cập (desktop) | 127.0.0.1 ở desktop, 0.0.0.0 ở server |
| `TL_SECURE_COOKIE`, `TL_TRUST_PROXY` | Cookie chỉ qua HTTPS; IP proxy tin cậy (sau Caddy/Nginx) | 1; loopback,uniquelocal |
| `TL_BACKUP_DIR`, `TL_BACKUP_KEEP` | Thư mục sao lưu hằng ngày; số bản giữ lại | `<dữ liệu>/backups`; 14 |

## Cấu trúc

```
apps/server     Fastify 5 + node:sqlite, API /api/v1
apps/web        React 19 + Vite + Tailwind 4 + TanStack Query
packages/shared Kiểu dữ liệu, Zod, vai trò/quyền, bản dịch
tests           Test API bằng vitest
docs            Mô tả, đặc tả, kế hoạch
```

Tài liệu chi tiết: [docs/README.md](docs/README.md).

## Miễn trừ trách nhiệm, điều khoản bổ sung, bảo mật

HOLO Tailor được cung cấp **nguyên trạng, không có bảo hành**. Tác giả chỉ chịu trách nhiệm về bản phát hành chính thức tại kho mã này; **bản do người khác sửa đổi, đóng gói lại hoặc tải từ nguồn khác thuộc trách nhiệm của người sửa đổi, phân phối**, kể cả lỗi bảo mật do họ gây ra.

- [MIEN-TRU-TRACH-NHIEM.md](MIEN-TRU-TRACH-NHIEM.md): miễn trừ trách nhiệm (tiếng Việt, có tóm tắt tiếng Anh).
- [DIEU-KHOAN-BO-SUNG.md](DIEU-KHOAN-BO-SUNG.md): điều khoản bổ sung theo Điều 7 GPL-3 (bản sửa đổi phải ghi rõ, không dùng tên và thương hiệu HOLO, bồi hoàn).
- [SECURITY.md](SECURITY.md): cơ chế bảo mật và cách báo lỗ hổng (báo riêng, không mở issue công khai).

The additional terms under GPLv3 section 7 in `DIEU-KHOAN-BO-SUNG.md` apply to this program and all modified versions.
