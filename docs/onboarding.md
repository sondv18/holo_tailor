# Hướng dẫn trong ứng dụng (Product Tour / Onboarding)

Module `apps/web/src/onboarding/` chỉ khách từng bước ngay trên màn hình: tour Chào mừng, checklist người mới,
tour theo từng màn, trang **Hướng dẫn** để xem lại, khung **Có gì mới** theo số phiên bản. Bản mẫu viết cho
HOLO POS (`D:/ai_code/pos_local`), chép sang HOLO Tailor qua HOLO Repair (cùng khuôn phiếu việc): lõi giữ nguyên,
phần riêng tiệm may ở `adapter.ts` (`APP_ID = 'tailor'`, một tiệm nên mã tiệm cố định `shop`), `tours/index.ts`,
`facts.ts`, `i18n.en.ts` và phần test riêng. `components.tsx` có thêm `SwitchRow` và `Alert` nhỏ (như Repair).
`<Card>` (`components/ui.tsx`) nhận prop `tour="..."` và gắn thành `data-tour`, nên thẻ Card không cần bọc thêm `<div>`.

## Nguyên tắc

- **Không đụng luồng nghiệp vụ**: không sửa server, API, service, DB. Trong giao diện chỉ thêm thuộc tính
  `data-tour="..."` vào JSX, bọc `OnboardingProvider` một lần ở `App.tsx`, thêm mục menu **Hướng dẫn**,
  nút ❓, thẻ bật/tắt trong Cài đặt và checklist ở Tổng quan.
- **Lỗi không lan ra app**: mọi thành phần của module nằm trong ranh giới lỗi riêng (`Boundary.tsx`),
  bộ chạy tour bọc `try/catch`. Không tìm thấy phần tử của một bước (sau khi chờ tối đa 5 giây, bước có
  điều kiện 1,2 giây) thì bỏ qua bước đó; lỗi khác thì dừng tour. App vẫn chạy bình thường.
- **Chạy offline**: Driver.js (MIT) cài qua npm, đóng gói cùng app, không dùng CDN.
- **Lưu trên máy**: trạng thái (đã xem, sự kiện, checklist thu gọn/ẩn, công tắc, phiên bản đã thấy) lưu
  `localStorage`, khóa `holo.onb.v1:<appId>:<storeId>:<userId>`. Không lưu gì trên server.
- **Lọc theo vai trò**: tour khai báo `perms` (giống quyền của menu) và/hoặc `roles`. Thợ may
  chỉ thấy tour màn mình được dùng (Chào mừng, Bảng giá, Bảng việc, Lịch hẹn, Đơn may, Tiền công, Giao diện). Checklist chỉ hiện cho
  người có `settings.manage` (chủ tiệm). Màn Thiết lập lần đầu và Đăng nhập nằm ngoài Provider nên không bao giờ có tour.
- **Tắt được**: Cài đặt > Hướng dẫn (hoặc trang Hướng dẫn) có công tắc, lưu theo tài khoản trên máy đó.
  Tắt hẳn khi build: `VITE_HOLO_ONBOARDING=off pnpm build` (trang Hướng dẫn vẫn còn phần chữ).

## Thành phần

| File | Vai trò |
| --- | --- |
| `adapter.ts` | **Chỗ nối duy nhất với app**: mã app, tên, số phiên bản, tài khoản đang đăng nhập (`useAccount`), gọi API (`apiGet`), ngôn ngữ, màn không hiện gì (`/print/`), màn có nút ❓ đặt sẵn, đường dẫn trang Hướng dẫn, văn bản hướng dẫn nhanh. |
| `tours/index.ts` | **Nội dung**: danh sách tour (`TOURS`), hành trình (`JOURNEYS`), checklist (`CHECKLIST`), quyền thấy checklist. Chỉ là dữ liệu. |
| `facts.ts` | Dữ kiện cho checklist, đọc từ API GET có sẵn. |
| `i18n.en.ts`, `i18n.ts` | Bản dịch tiếng Anh của module (khóa = câu tiếng Việt gốc, như i18n của app); thiếu thì dùng từ điển chung, cuối cùng giữ tiếng Việt. |
| `types.ts` | Kiểu `TourDef`, `TourStep`, `JourneyDef`, `ResumePoint`, `ChecklistItemDef`, `OnbState`. |
| `storage.ts` | Đọc/ghi localStorage, chịu được dữ liệu hỏng, hết dung lượng. |
| `registry.ts` | Hàm thuần: lọc vai trò/quyền, tour của màn, tour/hành trình tự hiện, tính checklist, bước theo thiết bị; logic hành trình (màn của hành trình theo quyền, bước kế/trước qua màn, bắt đầu từ màn hiện tại, tiếp tục từ chỗ dừng, bộ đếm bước). |
| `version.ts` | So sánh phiên bản, chọn tour "Có gì mới" cần hiện. |
| `dom.ts` | Tìm phần tử `data-tour` **đang hiện** (bỏ phần tử bị ẩn theo bố cục), chờ phần tử render. |
| `engine.ts` | Bộ chạy trên Driver.js, chạy một tour hoặc một chuỗi màn: chuyển màn khi bước có `route`, chờ phần tử, bỏ bước thiếu / bỏ cả màn lỗi, tự sang bước khi người dùng làm xong (`advanceWhen`), nút "Tiếp: <màn> →", "Bỏ qua", bộ đếm "Màn x/y · Bước a/b". |
| `Provider.tsx` | Tự hiện hành trình đầy đủ / Có gì mới, lưu chỗ dừng, theo dõi đổi màn cho checklist, nút ❓ nổi. |
| `components.tsx` | Nút ❓, checklist, thẻ bật/tắt trong Cài đặt, trang Hướng dẫn. |
| `Boundary.tsx`, `context.ts`, `index.ts`, `onboarding.css` | Ranh giới lỗi, context (dùng ngoài Provider vẫn an toàn), API công khai, giao diện popover theo màu chủ đạo + chế độ tối. |
| `onboarding.test.ts` | Unit test + kiểm tra tĩnh mọi `data-tour` của tour có trong mã nguồn. |
| `scripts/tour-e2e.ts` | Playwright: kiểm tra selector trên màn hình thật (máy tính + điện thoại), chạy hết từng tour, chạy hành trình từ đầu / từ màn giữa / tiếp tục từ chỗ dừng, chụp ảnh. |

## Hoạt động

- **Hành trình liền mạch** (`JOURNEYS`, hiện có `journey-full` "Hướng dẫn đầy đủ"): chuỗi tour theo thứ tự
  đường đi của một đơn may — Tổng quan → Cài đặt tiệm → Bảng giá (mẫu may, công đoạn) → Nhân viên (thợ) → Kho vải
  → Khách hàng (số đo theo bộ) → Nhận đơn → Bảng việc (chuyển bước, lịch thử, công đoạn) → Lịch hẹn → Đơn may
  (trả đồ, thu tiền) → Thu chi → Báo cáo (cuối màn Tổng quan) → Tiền công. Mỗi tour là một
  "màn"; tour vẫn chạy lẻ được.
  - Bước cuối của mỗi màn có nút **"Tiếp: <màn kế> →"** (chuyển màn, chờ vẽ xong rồi chạy tiếp); **"Trước"** ở bước
    đầu màn quay về bước cuối màn trước; **"Bỏ qua"** hoặc ✕ dừng cả hành trình.
  - Bộ đếm **"Màn 3/13 · Bước 2/4"**. Bước bị bỏ (vd. nút "Thêm mẫu may" với thợ may, phần trong đơn khi chưa mở đơn) **không tính** vào bộ đếm,
    và nút ở bước trước nó ghi đúng "Tiếp: <màn kế> →" / "Xong".
  - Màn tài khoản không có quyền bị bỏ khỏi chuỗi (quản lý: Tổng quan → Bảng giá → Kho vải → Khách hàng → Nhận đơn →
    Bảng việc → Lịch hẹn → Đơn may → Thu chi → Báo cáo → Tiền công; thu ngân: Tổng quan → Bảng giá → Khách hàng →
    Nhận đơn → Bảng việc → Lịch hẹn → Đơn may → Tiền công; thợ may: Tổng quan → Bảng giá → Bảng việc → Lịch hẹn →
    Đơn may → Tiền công; thủ kho vải: Tổng quan → Bảng giá → Kho vải → Bảng việc → Lịch hẹn → Đơn may → Tiền công).
  - Bước chỉ vào phần tử bên trong một bản ghi (số đo của khách, chuyển bước / lịch thử / công đoạn / tiền của đơn)
    là `optional`; bước trước có `advanceWhen: { appear: ... }` nên người dùng bấm mở một khách / một đơn thì đi tiếp
    vào trong, không mở thì bấm Tiếp bỏ qua. Màn lỗi hoặc thiếu hết phần tử
    được bỏ qua, hành trình đi tiếp màn kế, không dừng.
  - Tự hiện ~1 giây sau khi chủ cửa hàng (`autoStartRoles: ['owner']` của hành trình) đăng nhập lần đầu. Đóng
    giữa chừng cũng tính là đã xem (không tự hiện lại) nhưng **lưu chỗ dừng** (màn + bước, `state.resume`).
  - Trang Hướng dẫn: **"Xem toàn bộ từ đầu"** và **"Tiếp tục từ chỗ dừng"** (hiện khi có chỗ dừng, ghi "Đang dừng ở:
    <màn>"). Xem hết thì xóa chỗ dừng. Bước đã lưu không còn trên thiết bị này (vd. bước chỉ có trên máy tính) thì
    tiếp ở bước sau đó; màn không còn quyền thì chạy từ đầu.
- **Nút ❓** trên màn thuộc hành trình mở menu: **"Từ màn này đến hết"** (chạy hành trình từ màn đang xem; nếu màn có
  nhiều trang thì bắt đầu ở bước của trang đang mở), **"Chỉ màn này"**, "Tất cả hướng dẫn".
  Màn không thuộc hành trình mà có tour thì chạy tour đó; không có tour thì mở trang Hướng dẫn.
- Hộp giữa màn hình (bước không có `target`) có nền mờ phía sau (`body.holo-tour-center`).
- **Checklist 6 việc** (Tổng quan + trang Hướng dẫn): thông tin tiệm (đã có SĐT hoặc địa chỉ — `GET /shop`),
  bảng giá, công đoạn (`GET /services`), có thợ may đang làm (`GET /staff`), đơn đầu tiên (`GET /jobs?filter=all`), đơn đã trả
  (`GET /jobs?filter=done`): **tính từ dữ liệu thật**, không đếm lượt bấm. Việc không suy ra được từ dữ liệu:
  *Xem tiền công thợ* (xem tour hoặc đã mở màn `/payroll`). Đọc lại khi đổi màn (tối đa 4 giây/lần) và khi quay lại cửa sổ.
  Bấm một việc chạy tour của việc đó. Thu gọn / ẩn được; mở lại ở trang Hướng dẫn.
- **Xem lại**: (a) nút ❓ — nổi ở góc dưới phải mọi màn (Tailor không có màn toàn màn hình); (b) trang **Hướng dẫn** (menu, dưới Cài đặt): thẻ hành trình như trên, rồi
  từng màn riêng lẻ mà tài khoản được xem, ✓ Đã xem / Mới / Có cập nhật, nút Xem / Xem lại, nút "Hiện lại hướng dẫn cho
  người mới" (xóa trạng thái đã xem, hiện lại checklist), công tắc bật/tắt, và nội dung
  `docs/HUONG-DAN-NHANH.txt`; (c) bấm việc trong checklist.
- **Có gì mới**: HOLO Tailor 0.1.0 là bản đầu tiên nên chưa có tour này; thêm từ bản sau. Tour có `whatsNewVersion`. Lần đầu mở app sau khi số phiên bản (`package.json`) tăng qua mốc đó,
  tour hiện một lần. Người dùng mới (chưa từng mở app) không thấy — họ xem hành trình đầy đủ.
- **Tour nhiều màn**: bước có `route` khác màn hiện tại thì chuyển màn rồi chờ phần tử.
- **Chuyển bước theo thao tác**: `advanceWhen: { appear: 'product-form' }` (phần tử xuất hiện) hoặc
  `{ route: '/products' }` (đã sang màn). Bộ chạy tự kiểm tra mỗi 300 ms, không chèn lệnh vào hàm nghiệp vụ.

## Thêm một tour

1. Gắn `data-tour="ten-moi"` vào phần tử trong JSX (phần tử có khung hiển thị; với component không nhận
   thuộc tính lạ thì bọc một `<div data-tour="...">`). Cùng tên có thể gắn ở cả bố cục máy tính và điện thoại:
   bộ chạy lấy phần tử **đang hiện** đầu tiên. `target` cũng nhận mảng tên để dự phòng
   (vd. `['nav-main', 'nav-mobile-menu']`).
2. Thêm `TourDef` vào `tours/index.ts`:

   ```ts
   const customers: TourDef = {
     id: 'customers',
     title: 'Khách hàng và công nợ',
     summary: 'Thêm khách, xem công nợ, thu nợ.',
     routes: ['/customers'],          // nút ❓ ở màn này chạy tour
     perms: ['customers.read'],       // ai được thấy
     steps: [
       { target: 'customers-add', route: '/customers', title: 'Thêm khách', body: '...', side: 'bottom' },
       { target: 'customer-form', optional: true, title: '...', body: '...' },
     ],
   };
   ```

   Trường của bước: `target`, `route`, `title`, `body`, `side`, `optional` (bước có điều kiện, thiếu không
   báo lỗi), `device: 'desktop' | 'mobile'`, `advanceWhen`. Sửa nội dung lớn: tăng `version` của tour để người
   đã xem thấy nhãn "Có cập nhật".
3. Thêm bản dịch tiếng Anh cho mọi câu vào `i18n.en.ts` (test báo câu thiếu).
4. Muốn tour nằm trong hành trình: đặt `screen: 'Tên màn ngắn'` (hiện ở nút "Tiếp: Tên màn →"; thiếu thì dùng
   `title`) và thêm `id` vào `tourIds` của hành trình trong `tours/index.ts`, đúng vị trí theo thứ tự nghiệp vụ:

   ```ts
   export const FULL_JOURNEY: JourneyDef = {
     id: 'journey-full',
     title: 'Hướng dẫn đầy đủ',
     summary: '...',
     tourIds: ['welcome', 'store-info', 'products', 'inventory', 'customers', 'sales', 'reports'],
     autoStartRoles: ['admin'],
   };
   ```

   Hành trình khác (vd. cho thu ngân) là một `JourneyDef` nữa trong `JOURNEYS`. Bước đầu của tour nên có `route`
   (để chạy từ màn khác thì chuyển màn được); tour trong hành trình không cần `autoStartRoles` riêng.
5. `TZ=UTC pnpm test` (kiểm tra tĩnh selector + bản dịch), rồi chạy `scripts/tour-e2e.ts` trên app đang chạy.

**Tour Có gì mới** cho bản mới: thêm `TourDef` với `whatsNewVersion: 'x.y.z'` (bằng số phiên bản sẽ phát hành),
bước đầu không có `target` (hộp giữa màn hình), các bước sau chỉ vào tính năng mới.

## Kiểm thử

```bash
TZ=UTC pnpm test        # gồm apps/web/src/onboarding/onboarding.test.ts
pnpm typecheck && pnpm lint && pnpm build

# Trên app đang chạy (Edge hoặc Chrome có sẵn trên máy; tài khoản thử, không dùng dữ liệu thật):
TL_E2E_URL=http://127.0.0.1:47926 TL_E2E_USER=<chủ> TL_E2E_PASS=<mk> \
TL_E2E_USER2=<thợ may> TL_E2E_PASS2=<mk> TL_E2E_SHOTS=./tour-shots node scripts/tour-e2e.ts
# Quản lý / thu ngân / thủ kho vải: chạy lại với TL_E2E_USER2=<tài khoản đó>
# Ngoài từng tour và hành trình, script mở một đơn và một khách thật để kiểm tra các bước bên trong bản ghi.
```

Kịch bản e2e báo lỗi (thoát mã 1) nếu phần tử `data-tour` của một bước không có trên màn hình tương ứng
(trừ bước `optional`), nếu tour không hiện popover, hoặc còn lớp phủ sau bước cuối. Với hành trình, nó báo lỗi
nếu thứ tự màn khác `journeySegments` theo quyền, số "Màn x/y" sai, bộ đếm bước vượt tổng, "Trước" ở đầu màn 2
không về cuối màn 1, "Bỏ qua" không dừng, "Tiếp tục từ chỗ dừng" mở sai bước, hoặc ❓ > "Từ màn này đến hết" ở màn
giữa không đi đúng tới hết.

## Chép sang app HOLO khác (Salon, Cafe, Eat...)

**Chép nguyên** (không cần sửa):

- `apps/web/src/onboarding/` gồm `types.ts`, `storage.ts`, `registry.ts`, `version.ts`, `dom.ts`, `engine.ts`,
  `i18n.ts`, `Boundary.tsx`, `context.ts`, `Provider.tsx`, `components.tsx`, `index.ts`, `onboarding.css`,
  `onboarding.test.ts` (sửa phần test riêng của POS: danh sách tour theo vai trò, 6 việc checklist).
- `scripts/tour-e2e.ts` (sửa khóa localStorage `holo.onb.v1:pos:` nếu đổi `APP_ID`).

**Sửa theo app**:

1. `adapter.ts`: `APP_ID` (vd. `salon`), `APP_NAME`, đường dẫn import `store`/`api`/`i18n` (khuôn giống POS thì
   giữ nguyên), `INLINE_HELP_ROUTES` (màn tự đặt nút ❓, vd. màn bán hàng/đặt lịch toàn màn hình),
   `QUICK_GUIDE_TEXT` (đặt `null` nếu app không có `docs/user-guide/HUONG-DAN-NHANH.txt`).
2. `tours/index.ts`: viết lại tour theo màn của app, `CHECKLIST` + `CHECKLIST_PERM`.
3. `facts.ts`: dữ kiện checklist từ API GET của app.
4. `i18n.en.ts`: giữ phần "Giao diện chung" + "Checklist", thay phần nội dung tour.
5. `Provider.tsx` › `routeEvent`: sự kiện điều hướng dùng cho checklist (vd. đã mở trang in, màn báo cáo).

**Gắn vào app** (mỗi chỗ vài dòng):

1. `apps/web/package.json`: `pnpm --filter <web> add driver.js`; gốc: `pnpm add -Dw playwright-core` (cho e2e).
2. `App.tsx`: bọc phần đã đăng nhập bằng `<OnboardingProvider>` (cả nhánh trang in để theo dõi in);
   thêm `<Route path="/guide" element={<Guide />} />` với `const Guide = lazy(() => import('./onboarding/components.tsx'))`.
3. `Layout.tsx`: mục menu `{ to: '/guide', label: 'Hướng dẫn', icon: <BookOpen size={18} /> }` cạnh Giới thiệu;
   `data-tour="nav-main"` cho thanh menu (dọc và ngang), `nav-mobile-menu` cho nút menu điện thoại,
   `nav-pos` (hoặc tên màn chính của app) nếu tour Chào mừng chỉ vào đó.
4. `packages/shared/src/i18n/en/admin.ts`: `'Hướng dẫn': 'Guide'` (nhãn menu dịch bằng từ điển chung).
5. Tổng quan: `<OnboardingChecklist />` dưới tiêu đề. Cài đặt: `<OnboardingSettingsCard />` (cả nhánh không phải quản trị).
6. Màn toàn màn hình không có nút nổi: `<TourHelpButton />` ở thanh trên của màn đó.
7. `LangSwitch.tsx`: `data-tour="lang-switch"`; `Appearance.tsx`: bọc `<div data-tour="settings-appearance">` (nếu tour dùng).
8. `data-tour` cho các màn có tour.

## Giới hạn hiện tại

- Trạng thái lưu theo máy: đổi máy/trình duyệt thì hành trình hiện lại và mất chỗ dừng (chấp nhận được, không sửa server).
- Hướng dẫn dạng chữ chỉ có tiếng Việt.
