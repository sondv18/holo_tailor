# HOLO Tailor — ghi chú cho Claude

- Phần mềm tiệm may đo, sửa quần áo, đồng phục. Lõi là **đơn may nhiều trạng thái** (Đã nhận → Đang may ⇄ Chờ thử → Sửa sau thử → Kiểm tra → Chờ trả → Đã trả, hoặc Hủy), dựng từ khuôn HOLO Repair. Nghiệp vụ và mã quy tắc (BR, TC) ở `docs/02-dac-ta.md`; test đặt tên theo mã quy tắc (`tests/jobs.test.ts`).
- Trạng thái, bảng chuyển (`JOB_FLOW`), công đoạn, bộ số đo, schema Zod và DTO đơn: `packages/shared/src/tailor.ts`; báo cáo, thu chi, tiền công: `tailor2.ts`. Nghiệp vụ đơn: `apps/server/src/app/jobs.ts`; số đo: `app/measures.ts`; kho vải: `app/materials.ts`; tiền công: `app/payroll.ts`.
- Mọi đổi trạng thái gửi kèm `from` (trạng thái đang thấy), lệch thì 409 STALE. Mọi thao tác tạo chứng từ (đơn, cọc, thu, báo xong công đoạn, xuất vải, giao hàng) có `clientKey` chống gửi trùng. Mọi thay đổi ghi `job_events` (chỉ thêm). Đơn đã trả không sửa: điều chỉnh bằng hoàn tiền.
- Số đo không ghi đè: mỗi lần đo / chỉnh là phiên bản mới trong `measure_sets`; dòng sản phẩm gắn `measure_set_id`.
- Tiền công thợ = đơn giá công đoạn × số lượng, ghi lúc báo xong (`job_tasks.done_day`); kỳ lương đã chốt chặn báo xong vào ngày trong kỳ (`assertOpen`).
- Monorepo pnpm: `apps/server` (Fastify 5 + node:sqlite), `apps/web` (React 19 + Vite 7 + Tailwind 4), `packages/shared` (alias `@tailor/shared`). Khuôn chung `D:/ai_code/content_holoai/docs/KHUON-DU-AN.md`.
- Node 26 portable trên máy dev: `export PATH="/d/ai_code/pos_local/.tools/node:$PATH"` (dạng `D:/` không chạy trong Git Bash). Test chạy bằng `pnpm exec vitest run`, không dùng npx.
- Kiểm tra trước khi commit: `pnpm typecheck && pnpm lint && TZ=UTC pnpm test && pnpm build`. Test không được dựa vào múi giờ máy (CI chạy UTC; test dùng đồng hồ giả 02:00 UTC).
- Giao diện tiếng Việt qua `t()`; câu mới phải có bản tiếng Anh: `node scripts/i18n.mjs missing thieu.json` rồi `merge`. Nhãn trong shared (trạng thái, công đoạn, số đo) và thông báo lỗi máy chủ cũng cần bản dịch (mẫu `{a}` cho câu có biến).
- Mọi route API nằm trong `apps/server/src/http/routes.ts`; kiểm quyền bằng `requirePerm` (`app/perm.ts`) theo bảng quyền `packages/shared/src/roles.ts` (owner, manager, cashier, tailor, storekeeper).
- Tiền lưu số nguyên đồng; vải theo mét REAL làm tròn 2 chữ số (`r2`); số đo cm 1 chữ số. Thời gian lưu mili-giây UTC. Không dùng font-weight 800 (dùng 700).
- Migration chỉ thêm mới trong `db/migrations.ts`, không sửa migration đã phát hành (0001, 0002 chưa phát hành).
- Máy chủ đọc `index.html` một lần lúc khởi động: build lại web thì phải khởi động lại máy chủ.
- Dữ liệu mẫu: `node scripts/demo.mjs <địa chỉ> <file ghi tài khoản>` trên thư mục dữ liệu trống; mật khẩu chủ lấy từ biến `TL_DEMO_OWNER_PASSWORD` nếu có, mọi mật khẩu chỉ ghi vào file.
- Tài liệu sản phẩm: `docs/`.
