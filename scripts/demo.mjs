// SPDX-License-Identifier: GPL-3.0-or-later
// Tạo dữ liệu mẫu cho máy thử (KHÔNG dùng cho tiệm thật): tài khoản, thợ may, bảng giá, kho vải, khách có số đo
// và các đơn may ở đủ trạng thái. Máy chủ phải đang chạy và chưa thiết lập lần đầu.
//   node scripts/demo.mjs http://127.0.0.1:48220 <file-ghi-tai-khoan>
// Mật khẩu sinh ngẫu nhiên, chỉ ghi vào file chỉ định (không in ra màn hình); TL_DEMO_OWNER_PASSWORD đặt sẵn mật khẩu chủ tiệm khi thử.
import fs from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';

const [base = 'http://127.0.0.1:48220', outFile] = process.argv.slice(2);
if (!outFile) {
  console.error('Cách dùng: node scripts/demo.mjs <địa chỉ máy chủ> <file ghi tài khoản>');
  process.exit(1);
}
const pw = () => randomBytes(9).toString('base64url');

class Client {
  cookie = '';
  csrf = '';
  async login(username, password) {
    const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    if (!r.ok) throw new Error(`login ${username}: ${r.status} ${await r.text()}`);
    this.cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
    this.csrf = (await r.json()).csrfToken;
    return this;
  }
  async ok(method, url, body) {
    const r = await fetch(`${base}/api/v1${url}`, {
      method,
      headers: { cookie: this.cookie, 'x-csrf-token': this.csrf, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${await r.text()}`);
    return r.json();
  }
}

const st = await (await fetch(`${base}/api/v1/setup/status`)).json();
if (st.setup) {
  console.error('Máy chủ đã thiết lập rồi; dữ liệu mẫu chỉ chạy trên thư mục dữ liệu trống.');
  process.exit(1);
}
const acc = { owner: process.env.TL_DEMO_OWNER_PASSWORD || pw(), quanly: pw(), tiepkhach: pw(), tho_an: pw(), tho_binh: pw(), thukho: pw() };
const r = await fetch(`${base}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fullName: 'Nguyễn Hồng Ân', username: 'owner', password: acc.owner }) });
if (!r.ok) throw new Error(`setup ${r.status} ${await r.text()}`);
fs.writeFileSync(outFile, `Tài khoản dữ liệu mẫu HOLO Tailor (${base}) - chỉ dùng thử\n` + Object.entries(acc).map(([u, p]) => `${u}\t${p}`).join('\n') + '\n');

const owner = await new Client().login('owner', acc.owner);
await owner.ok('PUT', '/shop', {
  name: 'Nhà May Hồng Ân',
  address: '25 Hàng Bông, Hoàn Kiếm, Hà Nội',
  phone: '0904 252 525',
  timezone: 'Asia/Ho_Chi_Minh',
  minDepositPct: 30,
  tailorDays: 7,
  alterDays: 2,
  intakeTerms: 'Quý khách mang theo biên nhận khi thử và nhận hàng. Hàng quá hẹn 30 ngày không đến nhận, tiệm không chịu trách nhiệm bảo quản. Vải khách mang tiệm chỉ nhận theo số mét ghi trên biên nhận.',
});
const users = {};
for (const [u, fullName, role] of [
  ['quanly', 'Trần Thu Hà', 'manager'],
  ['tiepkhach', 'Lê Mai Anh', 'cashier'],
  ['tho_an', 'Nguyễn Văn An', 'tailor'],
  ['tho_binh', 'Phạm Thị Bình', 'tailor'],
  ['thukho', 'Võ Văn Kho', 'storekeeper'],
])
  users[u] = (await owner.ok('POST', '/users', { username: u, fullName, role, password: acc[u] })).id;
const staff = {
  an: (await owner.ok('POST', '/staff', { name: 'An', phone: '0901000001', userId: users.tho_an, isTech: true })).id,
  binh: (await owner.ok('POST', '/staff', { name: 'Bình', phone: '0901000002', userId: users.tho_binh, isTech: true })).id,
  chi: (await owner.ok('POST', '/staff', { name: 'Chi', phone: '0901000003', isTech: true })).id,
};
await owner.ok('POST', '/staff', { name: 'Mai Anh', userId: users.tiepkhach, isTech: false });

const svc = {};
for (const [k, name, groupName, garmentType, price, fabricMeters, stageRates] of [
  ['aodai', 'Áo dài', 'Áo dài', 'aodai', 650000, 2.6, { cut: 40000, sew: 180000, overlock: 15000, button: 10000, press: 15000 }],
  ['vest', 'Vest nam 2 mảnh', 'Vest', 'vest', 2200000, 3, { cut: 120000, sew: 600000, overlock: 30000, button: 30000, press: 40000 }],
  ['somi', 'Sơ mi nam', 'Sơ mi', 'shirt', 320000, 1.6, { cut: 20000, sew: 80000, overlock: 10000, button: 10000, press: 10000 }],
  ['somidp', 'Sơ mi đồng phục', 'Đồng phục', 'shirt', 180000, 1.5, { cut: 10000, sew: 40000, overlock: 5000, button: 5000, press: 5000 }],
  ['quan', 'Quần âu', 'Quần', 'pants', 380000, 1.3, { cut: 20000, sew: 90000, overlock: 10000, button: 5000, press: 10000 }],
  ['vay', 'Váy liền thân', 'Váy', 'dress', 550000, 2, { cut: 30000, sew: 150000, overlock: 15000, press: 10000 }],
])
  svc[k] = (await owner.ok('POST', '/services', { name, groupName, kind: 'tailor', garmentType, price, fabricMeters, stageRates })).id;
for (const [k, name, price, rate] of [
  ['gau', 'Lên gấu quần', 40000, 20000],
  ['eo', 'Bóp eo', 80000, 40000],
  ['khoa', 'Thay khóa kéo', 60000, 30000],
  ['tay', 'Cắt ngắn tay áo', 70000, 35000],
])
  svc[k] = (await owner.ok('POST', '/services', { name, groupName: 'Sửa', kind: 'alter', garmentType: 'other', price, stageRates: { alter: rate } })).id;

const mat = {};
for (const [k, sku, name, kind, color, unit, price, minStock, qty, unitCost] of [
  ['lua', 'V-LUA', 'Lụa tơ tằm Hà Đông', 'fabric', 'Đỏ đô', 'm', 280000, 5, 18.5, 170000],
  ['gam', 'V-GAM', 'Gấm hoa', 'fabric', 'Xanh ngọc', 'm', 220000, 5, 3.2, 140000],
  ['wool', 'V-WOOL', 'Wool Ý pha', 'fabric', 'Xám chì', 'm', 450000, 4, 12, 300000],
  ['kate', 'V-KATE', 'Kate sơ mi', 'fabric', 'Trắng', 'm', 90000, 20, 60, 55000],
  ['cuc', 'PL-CUC', 'Cúc trai', 'notion', '', 'cái', 3000, 50, 400, 1000],
  ['khoa', 'PL-KHOA', 'Khóa giọt nước', 'notion', '', 'cái', 15000, 10, 30, 6000],
]) {
  await owner.ok('POST', '/materials', { sku, name, kind, color, unit, price, minStock });
  mat[k] = (await owner.ok('GET', '/materials')).find((m) => m.sku === sku).id;
  await owner.ok('POST', '/stock/in', { clientKey: randomUUID(), materialId: mat[k], qty, unitCost, supplier: 'Chợ Đồng Xuân' });
}

const desk = await new Client().login('tiepkhach', acc.tiepkhach);
const an = await new Client().login('tho_an', acc.tho_an);
const binh = await new Client().login('tho_binh', acc.tho_binh);
const kho = await new Client().login('thukho', acc.thukho);
const H = 3_600_000;
const D = 24 * H;
const now = Date.now();
const at = (days, hour) => {
  const d = new Date(now + days * D);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};

const customer = async (name, phone, measures) => {
  const c = await owner.ok('POST', '/customers', { name, phone, note: '' });
  for (const [kind, values, note] of measures) await desk.ok('POST', `/customers/${c.id}/measures`, { kind, values, note: note ?? '' });
  return c.id;
};
const job = async (body) => (await desk.ok('POST', '/jobs', { clientKey: randomUUID(), kind: 'tailor', ...body })).job;
const get = (j) => owner.ok('GET', `/jobs/${j.id}`);
const assign = async (j, staffId, stages) => {
  const d = await get(j);
  const ids = d.tasks.filter((x) => x.status === 'todo' && (!stages || stages.includes(x.stage))).map((x) => x.id);
  if (ids.length) await owner.ok('POST', `/jobs/${j.id}/tasks/assign`, { taskIds: ids, staffId });
};
const done = async (c, j, stages) => {
  const d = await get(j);
  for (const x of d.tasks.filter((x) => x.status === 'todo' && (!stages || stages.includes(x.stage)))) await c.ok('POST', `/jobs/${j.id}/tasks/${x.id}/done`, { clientKey: randomUUID() });
};
const issueAll = async (j) => {
  const d = await get(j);
  for (const l of d.lines.filter((x) => x.kind === 'material' && x.state === 'approved' && x.issuedQty < x.qty))
    await kho.ok('POST', `/jobs/${j.id}/issue`, { clientKey: randomUUID(), lineId: l.id, qty: Math.round((l.qty - l.issuedQty) * 100) / 100 });
};
const status = (j, from, to, note = '') => owner.ok('POST', `/jobs/${j.id}/status`, { from, to, note });
const qcPass = (j) => owner.ok('POST', `/jobs/${j.id}/qc`, { from: 'qc', pass: true });

const lan = await customer('Chị Nguyễn Thị Lan', '0912345678', [['aodai', { neck: 34, shoulder: 36, bust: 86, waist: 66, hip: 90, armhole: 38, sleeve: 56, bustHeight: 24, waistHeight: 38, length: 135 }]]);
const minh = await customer('Anh Trần Đức Minh', '0983456789', [
  ['vest', { neck: 39, shoulder: 45, chest: 96, waist: 84, hip: 96, armhole: 46, sleeve: 62, length: 74 }],
  ['pants', { waist: 82, hip: 96, thigh: 58, knee: 42, hem: 20, crotch: 66, length: 102 }],
]);
const hoa = await customer('Cô Phạm Thu Hoa', '0904111222', [['dress', { shoulder: 37, bust: 90, waist: 72, hip: 96, armhole: 40, sleeve: 20, length: 105 }]]);
await desk.ok('POST', `/customers/${hoa}/measures`, { kind: 'dress', values: { shoulder: 37, bust: 92, waist: 74, hip: 97, armhole: 40, sleeve: 20, length: 105 }, note: 'Đo lại đầu mùa' });

// 1. Áo dài vải tiệm, đã cắt may, hẹn thử hôm nay
const j1 = await job({
  customerId: lan,
  request: 'Áo dài cưới cổ thuyền, tay lỡ',
  fittingAt: at(0, 16),
  promisedAt: at(5, 17),
  lines: [
    { kind: 'garment', serviceId: svc.aodai, style: 'Cổ thuyền 2 cm, tay lỡ, xẻ tà cao', fabricSource: 'shop' },
    { kind: 'material', materialId: mat.lua, qty: 2.6, forLine: 0 },
    { kind: 'material', materialId: mat.cuc, qty: 6 },
  ],
  deposit: { method: 'transfer', amount: 500000 },
});
await issueAll(j1);
await assign(j1, staff.an);
await done(an, j1, ['cut', 'sew', 'overlock']);
await status(j1, 'sewing', 'fitting');

// 2. Vest + quần âu vải khách, thử lần 1 chưa vừa, đang sửa sau thử, hẹn thử lần 2
const j2 = await job({
  customerId: minh,
  fittingAt: at(-2, 10),
  promisedAt: at(4, 18),
  lines: [
    { kind: 'garment', serviceId: svc.vest, style: 'Hai khuy, ve xuôi, xẻ sau', fabricSource: 'customer', fabricNote: 'Dạ xanh than Ý', fabricMeters: 3.2 },
    { kind: 'garment', serviceId: svc.quan, style: 'Ly đơn, ống côn nhẹ', fabricSource: 'customer', fabricNote: 'Cùng cây vải vest', fabricMeters: 1.3 },
  ],
  deposit: { method: 'cash', amount: 1000000 },
});
await assign(j2, staff.binh);
await done(binh, j2, ['cut', 'sew']);
await status(j2, 'sewing', 'fitting');
const d2 = await get(j2);
await desk.ok('POST', `/jobs/${j2.id}/fitting-result`, {
  from: 'fitting',
  result: 'alter',
  note: 'Vai vest hơi rộng, eo quần rộng 1 cm',
  adjust: [{ lineId: d2.lines[1].id, values: { waist: 81 } }],
  nextFittingAt: at(1, 18),
});
await owner.ok('POST', `/jobs/${j2.id}/tasks`, { lineId: d2.lines[0].id, stage: 'alter', rate: 50000, staffId: staff.binh, note: 'Thu vai 0,5 cm' });

// 3. Váy, đang may, trễ hẹn thử
const j3 = await job({
  customerId: hoa,
  fittingAt: at(-1, 9),
  promisedAt: at(3, 17),
  lines: [{ kind: 'garment', serviceId: svc.vay, style: 'Cổ tròn, chiết eo, dài qua gối', fabricSource: 'shop' }, { kind: 'material', materialId: mat.gam, qty: 2, forLine: 0 }],
  deposit: { method: 'cash', amount: 300000 },
});
await assign(j3, staff.an, ['cut']);
await done(an, j3, ['cut']);

// 4. Đồng phục công ty, giao một phần
const people = [
  ['Nguyễn Văn Hải', 'M'],
  ['Trần Thị Thu', 'S'],
  ['Lê Quốc Bảo', 'L'],
  ['Phạm Minh Đức', 'XL'],
  ['Hoàng Thị Yến', 'S'],
  ['Đỗ Văn Toàn', 'M'],
  ['Vũ Thị Hạnh', 'M'],
  ['Bùi Văn Long', 'L'],
].map(([name, size]) => ({ name, size }));
const j4 = await job({
  kind: 'uniform',
  customerName: 'Chị Hương (hành chính)',
  customerPhone: '0243 888 999',
  organization: 'Công ty TNHH Minh Phát',
  promisedAt: at(6, 17),
  lines: [{ kind: 'garment', serviceId: svc.somidp, qty: 8, style: 'Tay dài, logo thêu ngực trái', fabricSource: 'shop' }, { kind: 'material', materialId: mat.kate, qty: 12, forLine: 0 }],
  people: [{ line: 0, list: people }],
  deposit: { method: 'transfer', amount: 800000 },
});
await issueAll(j4);
await assign(j4, staff.chi, ['cut']);
await done(owner, j4, ['cut']);
const d4 = await get(j4);
for (const x of d4.tasks.filter((t) => t.status === 'todo')) {
  await owner.ok('POST', `/jobs/${j4.id}/tasks/assign`, { taskIds: [x.id], staffId: staff.binh });
  await binh.ok('POST', `/jobs/${j4.id}/tasks/${x.id}/done`, { clientKey: randomUUID(), qty: 4 });
}
const p4 = (await get(j4)).people.slice(0, 4).map((p) => p.id);
await desk.ok('POST', `/jobs/${j4.id}/handover`, { clientKey: randomUUID(), personIds: p4, receiverName: 'Chị Hương', payments: [{ method: 'transfer', amount: 460000 }] });

// 5. Sửa nhanh, chờ trả
const j5 = await job({
  kind: 'alter',
  customerName: 'Anh Phúc',
  customerPhone: '0918777666',
  promisedAt: at(0, 18),
  lines: [
    { kind: 'alter', serviceId: svc.gau, qty: 2, style: 'Lên 3 cm, giữ gấu cũ' },
    { kind: 'alter', serviceId: svc.khoa, qty: 1 },
  ],
});
await assign(j5, staff.an);
await done(an, j5);
await status(j5, 'sewing', 'qc');
await qcPass(j5);

// 6. Sơ mi, đã trả hàng
const j6 = await job({
  customerId: minh,
  promisedAt: at(-1, 17),
  lines: [{ kind: 'garment', serviceId: svc.somi, qty: 2, fabricSource: 'shop' }, { kind: 'material', materialId: mat.kate, qty: 3.2, forLine: 0 }],
  deposit: { method: 'cash', amount: 300000 },
});
await issueAll(j6);
await assign(j6, staff.an);
await done(an, j6);
await status(j6, 'sewing', 'qc');
await qcPass(j6);
const due6 = (await get(j6)).balance;
await desk.ok('POST', `/jobs/${j6.id}/deliver`, { clientKey: randomUUID(), from: 'ready', payments: [{ method: 'cash', amount: due6 }], receiverName: 'Anh Minh' });

// 7. Mới nhận, có phát sinh chờ duyệt
const j7 = await job({
  customerName: 'Chị Ngọc',
  customerPhone: '0909555444',
  fittingAt: at(2, 15),
  promisedAt: at(7, 17),
  lines: [{ kind: 'garment', serviceId: svc.aodai, fabricSource: 'customer', fabricNote: 'Gấm vàng khách mang', fabricMeters: 2.5 }],
  deposit: { method: 'cash', amount: 200000 },
});
await desk.ok('POST', `/jobs/${j7.id}/extras`, { lines: [{ kind: 'extra', name: 'Thêu hoa sen thân trước', price: 350000 }], note: 'Khách hỏi thêm thêu' });

// 8. Đơn hủy
const j8 = await job({ kind: 'alter', customerName: 'Anh Khoa', customerPhone: '0966111000', lines: [{ kind: 'alter', serviceId: svc.eo, qty: 1 }] });
await owner.ok('POST', `/jobs/${j8.id}/cancel`, { reason: 'Khách đổi ý, lấy đồ về', refundMethod: 'cash' });

await owner.ok('POST', '/cash/entries', { kind: 'out', category: 'Mặt bằng', amount: 6000000, note: 'Tiền thuê tháng này' }).catch(() => undefined);
console.log('Đã tạo dữ liệu mẫu: 8 đơn, 10 mục bảng giá, 6 loại vải phụ liệu, 6 tài khoản. Tài khoản ghi ở file chỉ định.');
