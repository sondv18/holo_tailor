// SPDX-License-Identifier: GPL-3.0-or-later
// Nội dung các tour của HOLO Tailor. Chỉ là dữ liệu: câu tiếng Việt gốc (dịch ở ../i18n.en.ts) + tên data-tour.
// Thêm tour mới: viết một TourDef, thêm vào TOURS, gắn data-tour="..." vào JSX của màn tương ứng,
// thêm bản dịch tiếng Anh vào ../i18n.en.ts. onboarding.test.ts tự kiểm tra selector có trong mã nguồn.
// Quyền (perms) lấy đúng quyền của menu / nút trong app (packages/shared/src/roles.ts).
import type { ChecklistItemDef, JourneyDef, TourDef } from '../types.ts';

const welcome: TourDef = {
  id: 'welcome',
  title: 'Chào mừng đến HOLO Tailor',
  screen: 'Tổng quan',
  summary: 'Làm quen menu, đơn đang làm, hẹn thử hôm nay và danh sách việc cần làm.',
  routes: ['/dashboard'],
  steps: [
    {
      route: '/dashboard',
      title: 'Chào mừng đến HOLO Tailor',
      body: 'Hướng dẫn sẽ đi lần lượt qua các màn chính của tiệm may, theo đúng đường đi của một đơn: nhận đơn, đo, may, thử, trả đồ. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu chính',
      body: 'Đơn may, Bảng việc, Lịch hẹn, Kho vải, Bảng giá, Khách hàng, Tiền công, Cài đặt. Bạn chỉ thấy các màn mà tài khoản được phép dùng.',
      side: 'right',
    },
    {
      target: 'dash-status',
      optional: true,
      title: 'Đơn đang ở tiệm',
      body: 'Số đơn ở từng bước: đã nhận, đang may, chờ thử, sửa sau thử, kiểm tra, chờ trả. Bấm một ô để xem danh sách.',
      side: 'bottom',
    },
    {
      target: 'dash-fittings',
      optional: true,
      title: 'Hẹn thử hôm nay',
      body: 'Khách hẹn tới thử đồ hôm nay và đơn trễ hẹn trả hiện ngay ở đây để không ai bị quên.',
      side: 'bottom',
    },
    {
      target: 'onb-checklist',
      optional: true,
      title: 'Việc cần làm để bắt đầu',
      body: 'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu của tiệm). Bấm một việc để được hướng dẫn từng bước.',
      side: 'bottom',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.',
      side: 'left',
    },
  ],
};

const shop: TourDef = {
  id: 'shop',
  title: 'Cài đặt tiệm',
  screen: 'Cài đặt tiệm',
  summary: 'Thông tin in trên biên nhận, cọc tối thiểu, tài khoản nhận chuyển khoản.',
  routes: ['/settings'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-shop',
      route: '/settings',
      title: 'Thông tin tiệm',
      body: 'Tên tiệm, địa chỉ, số điện thoại. Các thông tin này in trên biên nhận, phiếu cho thợ và phiếu giao hàng.',
      side: 'bottom',
    },
    {
      target: 'settings-rules',
      title: 'Quy định nhận đơn',
      body: 'Cọc tối thiểu (phần mềm nhắc khi thu cọc thấp hơn), số ngày hẹn trả mặc định của đơn may, đơn sửa và điều khoản in ở cuối biên nhận.',
      side: 'top',
    },
    {
      target: 'settings-bank',
      optional: true,
      title: 'Tài khoản nhận chuyển khoản',
      body: 'Khai ngân hàng và số tài khoản để biên nhận, phiếu giao hàng in mã VietQR cho khách quét trả tiền.',
      side: 'top',
    },
    {
      target: 'settings-save',
      title: 'Lưu cài đặt',
      body: 'Bấm "Lưu thay đổi" sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi đã có số điện thoại hoặc địa chỉ.',
      side: 'bottom',
    },
  ],
};

const catalog: TourDef = {
  id: 'catalog',
  title: 'Bảng giá và công đoạn',
  screen: 'Bảng giá',
  summary: 'Mẫu may, hạng mục sửa: giá cho khách và tiền công thợ theo từng công đoạn.',
  routes: ['/catalog'],
  perms: ['job.view'],
  steps: [
    {
      target: 'catalog-tabs',
      route: '/catalog',
      title: 'May đo và sửa quần áo',
      body: 'Tab May đo là các mẫu may (áo dài, vest, sơ mi, quần âu…); tab Sửa quần áo là hạng mục sửa nhanh (lên gấu, thu eo, thay khóa…).',
      side: 'bottom',
    },
    {
      target: 'catalog-list',
      title: 'Giá và công đoạn',
      body: 'Mỗi mẫu có giá cho khách và danh sách công đoạn: cắt, may, vắt sổ, đính cúc, là… kèm đơn giá công. Thợ báo xong công đoạn nào thì tiền công tính theo đơn giá đó.',
      side: 'top',
    },
    {
      target: 'catalog-add',
      optional: true,
      title: 'Thêm mẫu may',
      body: 'Thêm mẫu mới hoặc hạng mục sửa. Lúc nhận đơn chỉ cần chọn, giá và công đoạn tự điền.',
      side: 'left',
    },
  ],
};

const staff: TourDef = {
  id: 'staff',
  title: 'Thợ may và nhân viên',
  screen: 'Nhân viên',
  summary: 'Thêm thợ may để giao công đoạn, tạo tài khoản đăng nhập theo vai trò.',
  routes: ['/staff'],
  perms: ['users.manage'],
  steps: [
    {
      target: 'staff-add',
      route: '/staff',
      title: 'Thêm nhân viên',
      body: 'Thêm thợ may để giao công đoạn và tính tiền công. Tạo tài khoản đăng nhập khi người đó cần dùng phần mềm: thợ may, thu ngân, thủ kho vải, quản lý.',
      side: 'left',
    },
    {
      target: 'staff-list',
      title: 'Danh sách nhân viên',
      body: 'Người nghỉ việc thì bỏ chọn Đang làm, lịch sử đơn và tiền công vẫn giữ.',
      side: 'top',
    },
  ],
};

const materials: TourDef = {
  id: 'materials',
  title: 'Kho vải, phụ liệu',
  screen: 'Kho vải',
  summary: 'Vải theo mét, phụ liệu theo cái: nhập kho, kiểm kê, xuất theo đơn.',
  routes: ['/materials'],
  perms: ['stock.manage'],
  steps: [
    {
      target: 'materials-add',
      route: '/materials',
      title: 'Thêm vải, phụ liệu',
      body: 'Mã, tên, màu, giá bán theo mét hoặc theo cái và mức tồn tối thiểu. Vải khách mang tới không cần nhập kho, chỉ ghi số mét trong đơn.',
      side: 'left',
    },
    {
      target: 'materials-list',
      title: 'Tồn kho và nhập kho',
      body: 'Các nút cuối mỗi dòng: nhập kho (ghi giá vốn), kiểm kê, lịch sử, sửa. Vải sắp hết được báo ở Tổng quan.',
      side: 'top',
    },
    {
      target: 'materials-tabs',
      optional: true,
      title: 'Lịch sử xuất nhập',
      body: 'Vải xuất theo từng đơn may; phần thừa hoàn lại kho. Mọi lần nhập, xuất, điều chỉnh đều ghi lại ở đây.',
      side: 'bottom',
    },
  ],
};

const customers: TourDef = {
  id: 'customers',
  title: 'Khách hàng và số đo',
  screen: 'Khách hàng',
  summary: 'Tìm khách, xem số đo theo bộ và lịch sử đơn.',
  routes: ['/customers'],
  perms: ['customer.manage'],
  steps: [
    {
      target: 'customers-search',
      route: '/customers',
      title: 'Tìm khách',
      body: 'Gõ số điện thoại hoặc tên. Khách tự được lưu khi nhận đơn, không cần thêm trước.',
      side: 'bottom',
    },
    {
      target: 'customers-list',
      title: 'Mở một khách',
      body: 'Bấm một khách để xem số đo, lịch sử đơn và tổng chi tiêu. Chưa có khách: bấm "Tiếp" để đi tiếp.',
      side: 'top',
      advanceWhen: { appear: 'customer-measures' },
    },
    {
      target: 'customer-measures',
      optional: true,
      title: 'Số đo theo bộ',
      body: 'Số đo áo, quần, váy, áo dài, vest lưu riêng từng bộ. Mỗi lần đo hay chỉnh sau thử là một bản mới, số đổi được tô màu, bản cũ vẫn xem lại được.',
      side: 'left',
    },
  ],
};

const intake: TourDef = {
  id: 'intake',
  title: 'Nhận đơn may',
  screen: 'Nhận đơn',
  summary: 'Chọn loại đơn, ghi khách, sản phẩm, vải, số đo, hẹn thử, hẹn trả rồi in biên nhận.',
  routes: ['/jobs/new'],
  perms: ['job.create'],
  steps: [
    {
      target: 'intake-kind',
      route: '/jobs/new',
      title: 'Loại đơn',
      body: 'May đo (may mới theo số đo), Sửa nhanh (lên gấu, thu eo…) hoặc Đồng phục (nhiều người mặc, theo cỡ).',
      side: 'bottom',
    },
    {
      target: 'intake-customer',
      title: 'Khách hàng',
      body: 'Gõ số điện thoại: khách cũ tự hiện tên và số đo đã có.',
      side: 'bottom',
    },
    {
      target: 'intake-promise',
      title: 'Hẹn thử, hẹn trả, cọc',
      body: 'Đặt giờ hẹn thử lần đầu, giờ hẹn trả và thu cọc. Hẹn thử hiện ở Lịch hẹn và Tổng quan.',
      side: 'top',
    },
    {
      target: 'intake-lines',
      title: 'Sản phẩm và vải',
      body: 'Chọn mẫu may từ bảng giá, ghi kiểu dáng, vải của tiệm (xuất từ kho) hoặc vải khách mang (ghi số mét).',
      side: 'top',
    },
    {
      target: 'intake-measures',
      optional: true,
      title: 'Số đo',
      body: 'Đo và ghi số đo ngay ở đây; đơn gắn đúng bản số đo đã dùng.',
      side: 'top',
    },
    {
      target: 'intake-save',
      title: 'Lưu đơn và in biên nhận',
      body: 'Bấm "Lưu đơn". Chọn "In biên nhận" để in ngay biên nhận đưa khách giữ; công đoạn tự tạo theo bảng giá.',
      side: 'bottom',
    },
  ],
};

const board: TourDef = {
  id: 'board',
  title: 'Bảng việc và công đoạn',
  screen: 'Bảng việc',
  summary: 'Theo dõi đơn theo từng bước, giao công đoạn cho thợ, thợ báo xong, ghi kết quả thử.',
  routes: ['/board'],
  perms: ['job.view'],
  steps: [
    {
      target: 'board-columns',
      route: '/board',
      title: 'Đơn theo từng bước',
      body: 'Mỗi cột là một bước: đã nhận, đang may, chờ thử, sửa sau thử, kiểm tra, chờ trả. Thẻ đỏ là quá hẹn trả, chữ cam là quá hẹn thử. Bấm một thẻ để mở đơn.',
      side: 'bottom',
      advanceWhen: { appear: 'job-actions' },
    },
    {
      target: 'job-actions',
      optional: true,
      title: 'Chuyển bước',
      body: 'Nút đầu tiên chuyển đơn sang bước kế: ghi kết quả thử, chuyển kiểm tra, giao từng món. Mọi lần đổi bước đều ghi ai làm, lúc nào.',
      side: 'bottom',
    },
    {
      target: 'job-fittings',
      optional: true,
      title: 'Lịch thử',
      body: 'Thử lần 1, lần 2: vừa thì may tiếp; chưa vừa thì ghi chỗ sửa, chỉnh số đo và hẹn lần sau.',
      side: 'top',
    },
    {
      target: 'job-tasks',
      optional: true,
      title: 'Công đoạn',
      body: 'Giao từng công đoạn cho thợ. Thợ bấm "Báo xong" trên điện thoại; tiền công ghi theo đơn giá công đoạn, ngày báo xong.',
      side: 'top',
    },
  ],
};

const agenda: TourDef = {
  id: 'agenda',
  title: 'Lịch hẹn thử, hẹn trả',
  screen: 'Lịch hẹn',
  summary: 'Hẹn thử và hẹn trả của đơn đang làm trong 7 ngày.',
  routes: ['/agenda'],
  perms: ['job.view'],
  steps: [
    {
      target: 'agenda-days',
      route: '/agenda',
      title: 'Lịch 7 ngày',
      body: 'Mỗi ô là một ngày: giờ hẹn thử, hẹn trả, mã đơn và khách. Hẹn đã quá mà chưa xong hiện riêng ở trên cùng.',
      side: 'top',
    },
    {
      target: 'agenda-nav',
      title: 'Xem tuần khác',
      body: 'Lùi, tới tuần sau hoặc quay về hôm nay.',
      side: 'left',
    },
  ],
};

const jobs: TourDef = {
  id: 'jobs',
  title: 'Đơn may, trả đồ và thu tiền',
  screen: 'Đơn may',
  summary: 'Tìm đơn, trả đồ, thu tiền, in phiếu giao hàng.',
  routes: ['/jobs'],
  perms: ['job.view'],
  steps: [
    {
      target: 'jobs-filters',
      route: '/jobs',
      title: 'Lọc đơn',
      body: 'Đang làm, Trễ hẹn, Hẹn thử hôm nay, Chờ trả, Phát sinh chờ duyệt, Đã trả, Đã hủy. Khách tới lấy đồ: mở Chờ trả.',
      side: 'bottom',
    },
    {
      target: 'jobs-search',
      title: 'Tìm đơn',
      body: 'Tìm theo mã đơn, tên khách, số điện thoại, đơn vị, người mặc hoặc tên sản phẩm.',
      side: 'bottom',
    },
    {
      target: 'jobs-list',
      title: 'Mở một đơn',
      body: 'Bấm một đơn để xem chi tiết. Chưa có đơn: bấm "Tiếp" để đi tiếp.',
      side: 'top',
      advanceWhen: { appear: 'job-money' },
    },
    {
      target: 'job-money',
      optional: true,
      title: 'Tiền của đơn',
      body: 'Tiền hàng, phát sinh khách đã duyệt, giảm giá, đã cọc, còn phải trả.',
      side: 'top',
    },
    {
      target: 'job-actions',
      optional: true,
      title: 'Trả đồ, thu tiền',
      body: 'Đơn đã kiểm tra xong ở bước Chờ trả: bấm "Giao từng món", thu tiền mặt, chuyển khoản VietQR hoặc thẻ, ghi người nhận, in phiếu giao hàng. Tiền mặt tự vào sổ quỹ.',
      side: 'bottom',
    },
  ],
};

const cash: TourDef = {
  id: 'cash',
  title: 'Thu chi và kiểm két',
  screen: 'Thu chi',
  summary: 'Sổ quỹ tiền mặt, phiếu thu chi khác, kiểm két cuối ngày.',
  routes: ['/cash'],
  perms: ['cash.manage'],
  steps: [
    {
      target: 'cash-book',
      route: '/cash',
      title: 'Sổ quỹ tiền mặt',
      body: 'Tiền mặt thu cọc và trả đồ tự vào sổ quỹ. Tồn đầu, thu, chi và tồn cuối của từng ngày.',
      side: 'right',
    },
    {
      target: 'cash-entry',
      title: 'Phiếu thu, phiếu chi',
      body: 'Ghi các khoản khác: tiền mặt bằng, điện nước, mua kim chỉ, nhập vải trả tiền mặt.',
      side: 'bottom',
    },
    {
      target: 'cash-count',
      title: 'Kiểm két',
      body: 'Cuối ngày đếm tiền thật trong két, phần mềm báo thừa hoặc thiếu so với sổ.',
      side: 'bottom',
    },
  ],
};

const reports: TourDef = {
  id: 'reports',
  title: 'Báo cáo',
  screen: 'Báo cáo',
  summary: 'Doanh thu, lãi gộp, đơn đã trả, tỉ lệ đúng hẹn, lãi từng đơn, xuất Excel.',
  routes: ['/dashboard'],
  perms: ['report.view'],
  steps: [
    {
      target: 'reports-period',
      route: '/dashboard',
      title: 'Chọn khoảng ngày',
      body: 'Báo cáo nằm ở cuối màn Tổng quan: chọn hôm nay, tuần này, tháng này, tháng trước hoặc khoảng tùy ý.',
      side: 'bottom',
    },
    {
      target: 'reports-stats',
      optional: true,
      title: 'Số liệu tổng',
      body: 'Doanh thu, lãi gộp (doanh thu trừ giá vốn vải, phụ liệu), số đơn đã trả và tỉ lệ trả đúng hẹn. Bên dưới là năng suất thợ, sản phẩm may nhiều, vải đã dùng.',
      side: 'bottom',
    },
    {
      target: 'reports-profit',
      optional: true,
      title: 'Lãi từng đơn',
      body: 'Mỗi đơn đã trả: tiền thu trừ vải và tiền công thợ, biết ngay đơn nào lãi nhiều.',
      side: 'top',
    },
    {
      target: 'reports-export',
      title: 'Xuất Excel',
      body: 'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.',
      side: 'left',
    },
  ],
};

const payroll: TourDef = {
  id: 'payroll',
  title: 'Tiền công thợ',
  screen: 'Tiền công',
  summary: 'Tiền công theo công đoạn, lương cứng, thưởng, phạt, tạm ứng, chốt kỳ.',
  routes: ['/payroll'],
  steps: [
    {
      target: 'payroll-period',
      route: '/payroll',
      title: 'Chọn kỳ',
      body: 'Chọn tháng hoặc khoảng ngày cần xem tiền công.',
      side: 'bottom',
    },
    {
      target: 'payroll-table',
      optional: true,
      title: 'Tiền công từng người',
      body: 'Còn nhận = tiền công công đoạn + thưởng + lương cứng − phạt − tạm ứng. Thợ may chỉ thấy tiền công của mình.',
      side: 'top',
    },
    {
      target: 'payroll-tasks',
      optional: true,
      title: 'Công đoạn đã làm',
      body: 'Từng công đoạn đã báo xong trong kỳ: đơn nào, ngày nào, bao nhiêu tiền.',
      side: 'top',
    },
  ],
};

const appearance: TourDef = {
  id: 'appearance',
  title: 'Giao diện và ngôn ngữ',
  summary: 'Tiếng Việt / English, chế độ tối, màu chủ đạo, menu ngang hoặc dọc.',
  routes: ['/settings'],
  steps: [
    {
      target: 'lang-switch',
      route: '/settings',
      title: 'Ngôn ngữ',
      body: 'Đổi giữa tiếng Việt và English. Lưu riêng trên máy này.',
      side: 'bottom',
    },
    {
      target: 'settings-tabs',
      title: 'Giao diện',
      body: 'Tab "Giao diện & ngôn ngữ": chế độ sáng / tối, màu chủ đạo, màu nền menu, menu ngang hoặc dọc, bật tắt hướng dẫn.',
      side: 'bottom',
    },
    {
      target: 'settings-appearance',
      optional: true,
      title: 'Tùy chỉnh giao diện',
      body: 'Đổi xong áp dụng ngay, lưu riêng trên từng máy.',
      side: 'top',
    },
  ],
};

// Chưa có tour "Có gì mới": 0.1.0 là bản đầu tiên. Bản sau thêm TourDef với whatsNewVersion (xem docs/onboarding.md).
export const TOURS: TourDef[] = [welcome, shop, catalog, staff, materials, customers, intake, board, agenda, jobs, cash, reports, payroll, appearance];

/**
 * Hành trình đầy đủ theo đường đi của một đơn may: cài đặt tiệm → bảng giá, công đoạn → thợ → kho vải
 * → khách, số đo → nhận đơn → bảng việc (thử, công đoạn) → lịch hẹn → đơn may (trả đồ, thu tiền) → thu chi
 * → báo cáo → tiền công. Màn người dùng không có quyền thì tự bỏ qua
 * (thợ may: Tổng quan → Bảng giá → Bảng việc → Lịch hẹn → Đơn may → Tiền công).
 */
export const FULL_JOURNEY: JourneyDef = {
  id: 'journey-full',
  title: 'Hướng dẫn đầy đủ',
  summary: 'Đi lần lượt qua các màn chính, từ cài đặt tiệm, bảng giá, thợ, kho vải tới nhận đơn, đo, thử, trả đồ và xem báo cáo.',
  tourIds: ['welcome', 'shop', 'catalog', 'staff', 'materials', 'customers', 'intake', 'board', 'agenda', 'jobs', 'cash', 'reports', 'payroll'],
  autoStartRoles: ['owner'],
};
export const JOURNEYS: JourneyDef[] = [FULL_JOURNEY];

/** Checklist người mới (chỉ hiện cho chủ tiệm, xem CHECKLIST_PERM). */
export const CHECKLIST: ChecklistItemDef[] = [
  { id: 'shop-info', title: 'Điền thông tin tiệm', tourId: 'shop', fact: 'shopInfo' },
  { id: 'catalog', title: 'Lập bảng giá, công đoạn', tourId: 'catalog', fact: 'hasService' },
  { id: 'tailors', title: 'Thêm thợ may', tourId: 'staff', fact: 'hasTailor' },
  { id: 'first-job', title: 'Nhận đơn may đầu tiên', tourId: 'intake', fact: 'hasJob' },
  { id: 'first-delivery', title: 'Trả đồ, thu tiền lần đầu', tourId: 'jobs', fact: 'hasDelivered' },
  { id: 'payroll', title: 'Xem tiền công thợ', tourId: 'payroll', events: ['visit:/payroll'] },
];

/** Quyền cần có để thấy checklist người mới (chủ tiệm). */
export const CHECKLIST_PERM = 'settings.manage';
