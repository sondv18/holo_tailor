// SPDX-License-Identifier: GPL-3.0-or-later
// Đơn may nhiều trạng thái (BR-01 đến BR-25), tiền công công đoạn (TC-), kho vải. Tên test theo mã quy tắc ở docs/02-dac-ta.md.
// Đồng hồ giả bắt đầu 02:00 UTC (09:00 giờ Việt Nam) để ngày của tiệm không phụ thuộc múi giờ máy chạy test.
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, makeApp, setupOwner, type TestApp } from './helpers.ts';

let t: TestApp;
let owner: Client;
let cashier: Client;
let thoAn: Client;
let thoBinh: Client;
let keeper: Client;
let clock = 0;
const staff: Record<string, string> = {};
const svc: Record<string, string> = {};
const mat: Record<string, string> = {};
const DAY = '2026-12-15';
const HOUR = 3_600_000;
const DAY_MS = 86_400_000;

const key = () => randomUUID();
type Res = { statusCode: number; body: string; json: () => any };
const ok = async (p: Promise<Res>) => {
  const r = await p;
  if (r.statusCode >= 300) throw new Error(`${r.statusCode} ${r.body}`);
  return r.json();
};
const code = async (p: Promise<{ statusCode: number }>) => (await p).statusCode;
const err = async (p: Promise<Res>) => {
  const r = await p;
  return { status: r.statusCode, msg: (r.json() as { message?: string }).message ?? r.body };
};

/** Đơn may đo chuẩn: một áo dài vải khách mang. */
const aoDai = (extra: Record<string, unknown> = {}) => ({ kind: 'garment', serviceId: svc.aodai, qty: 1, fabricSource: 'customer', fabricNote: 'Lụa hồng 2,5 m', ...extra });
const newJob = (c: Client, body: Record<string, unknown> = {}) =>
  c.req('POST', '/jobs', { clientKey: key(), kind: 'tailor', customerName: 'Chị Lan', customerPhone: '0901 234 567', lines: [aoDai()], ...body });
const job = (id: string) => owner.ok('GET', `/jobs/${id}`);
const status = (c: Client, id: string, from: string, to: string, body: Record<string, unknown> = {}) => c.req('POST', `/jobs/${id}/status`, { from, to, ...body });
const assignAll = async (id: string, staffId: string) => {
  const j = await job(id);
  const ids = j.tasks.filter((x: any) => x.status === 'todo').map((x: any) => x.id);
  if (ids.length) await owner.ok('POST', `/jobs/${id}/tasks/assign`, { taskIds: ids, staffId });
};
/** Thợ An làm xong mọi công đoạn đang chờ. */
const doneAll = async (id: string, c: Client = thoAn) => {
  const j = await job(id);
  for (const x of j.tasks.filter((x: any) => x.status === 'todo')) await ok(c.req('POST', `/jobs/${id}/tasks/${x.id}/done`, { clientKey: key() }));
};
/** Giao cho An, làm xong, kiểm tra đạt → Chờ trả. */
const toReady = async (id: string) => {
  await assignAll(id, staff.An!);
  await doneAll(id);
  let j = await job(id);
  if (j.status === 'received') await ok(status(owner, id, 'received', 'sewing'));
  j = await job(id);
  await ok(status(owner, id, j.status, 'qc'));
  await ok(owner.req('POST', `/jobs/${id}/qc`, { from: 'qc', pass: true }));
};
const deliver = (c: Client, id: string, payments: { method: string; amount: number }[], extra: Record<string, unknown> = {}) =>
  c.req('POST', `/jobs/${id}/deliver`, { clientKey: key(), from: 'ready', payments, receiverName: 'Chị Lan', ...extra });

beforeEach(async () => {
  clock = Date.UTC(2026, 11, 15, 2, 0, 0);
  t = await makeApp();
  (t.ctx.opts as { now?: () => number }).now = () => clock++;
  owner = await setupOwner(t.app);
  await owner.ok('PUT', '/shop', { name: 'May Đo Thử', timezone: 'Asia/Ho_Chi_Minh', minDepositPct: 30 });
  const users: Record<string, string> = {};
  for (const [u, role] of [
    ['thungan', 'cashier'],
    ['thoan', 'tailor'],
    ['thobinh', 'tailor'],
    ['thukho', 'storekeeper'],
  ] as const)
    users[u] = (await owner.ok('POST', '/users', { username: u, fullName: u, role, password: 'matkhau123' })).id;
  staff.An = (await owner.ok('POST', '/staff', { name: 'An', userId: users.thoan })).id;
  staff.Binh = (await owner.ok('POST', '/staff', { name: 'Bình', userId: users.thobinh })).id;
  svc.aodai = (
    await owner.ok('POST', '/services', { name: 'Áo dài', kind: 'tailor', garmentType: 'aodai', price: 600000, fabricMeters: 2.5, stageRates: { cut: 30000, sew: 150000, overlock: 10000, press: 10000 } })
  ).id;
  svc.quan = (await owner.ok('POST', '/services', { name: 'Quần âu', kind: 'tailor', garmentType: 'pants', price: 350000, stageRates: { cut: 20000, sew: 80000, press: 10000 } })).id;
  svc.somi = (await owner.ok('POST', '/services', { name: 'Sơ mi đồng phục', kind: 'tailor', garmentType: 'shirt', price: 180000, stageRates: { cut: 10000, sew: 40000, button: 5000 } })).id;
  svc.gau = (await owner.ok('POST', '/services', { name: 'Lên gấu quần', kind: 'alter', price: 40000, stageRates: { alter: 20000 } })).id;
  svc.eo = (await owner.ok('POST', '/services', { name: 'Bóp eo', kind: 'alter', price: 80000, stageRates: { alter: 40000 } })).id;
  mat.lua = (await owner.ok('POST', '/materials', { name: 'Lụa tơ tằm', kind: 'fabric', color: 'Đỏ', unit: 'm', price: 250000, minStock: 5 })).id;
  mat.cuc = (await owner.ok('POST', '/materials', { name: 'Cúc trai', kind: 'notion', unit: 'cái', price: 3000, minStock: 20 })).id;
  await owner.ok('POST', '/stock/in', { clientKey: key(), materialId: mat.lua, qty: 10, unitCost: 150000 });
  await owner.ok('POST', '/stock/in', { clientKey: key(), materialId: mat.cuc, qty: 100, unitCost: 1000 });
  cashier = new Client(t.app);
  await cashier.login('thungan', 'matkhau123');
  thoAn = new Client(t.app);
  await thoAn.login('thoan', 'matkhau123');
  thoBinh = new Client(t.app);
  await thoBinh.login('thobinh', 'matkhau123');
  keeper = new Client(t.app);
  await keeper.login('thukho', 'matkhau123');
});
afterEach(async () => {
  await t.app.close();
});

describe('nhận đơn', () => {
  it('BR-01 bắt buộc khách và ít nhất một sản phẩm; khách cũ nhận theo số điện thoại', async () => {
    expect(await code(newJob(cashier, { customerName: '', customerPhone: '' }))).toBe(422);
    expect(await code(newJob(cashier, { lines: [] }))).toBe(422);
    const a = (await ok(newJob(cashier))).job;
    const b = (await ok(newJob(cashier, { customerName: 'Lan' }))).job;
    expect(a.customerId).toBe(b.customerId);
    expect(a.customerPhone).toBe('0901234567');
    expect(a.status).toBe('received');
    expect(a.due).toBe(600000);
    expect(a.summary).toContain('Áo dài');
  });

  it('BR-02 mã đơn theo ngày DM-yyMMdd-NNN', async () => {
    const a = (await ok(newJob(cashier))).job;
    const b = (await ok(newJob(cashier))).job;
    expect(a.code).toBe('DM-261215-001');
    expect(b.code).toBe('DM-261215-002');
    expect(a.day).toBe(DAY);
  });

  it('BR-03 gửi lại cùng clientKey không tạo đơn, không cọc hai lần', async () => {
    const body = { clientKey: key(), customerName: 'Minh', lines: [aoDai()], deposit: { method: 'cash', amount: 200000 } };
    const a = await ok(cashier.req('POST', '/jobs', body));
    const b = await ok(cashier.req('POST', '/jobs', body));
    expect(b.job.id).toBe(a.job.id);
    expect(b.job.paid).toBe(200000);
    expect((await owner.ok('GET', '/jobs?filter=all')).length).toBe(1);
  });

  it('BR-04 ảnh mẫu, ảnh vải: chỉ nhận ảnh, tối đa 12 ảnh', async () => {
    const j = (await ok(newJob(cashier))).job;
    const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a0000', 'hex').toString('base64');
    expect(await code(cashier.req('POST', `/jobs/${j.id}/photos`, { kind: 'sample', dataUrl: 'data:text/plain;base64,QQ==' }))).toBe(422);
    for (let k = 0; k < 12; k++) await ok(cashier.req('POST', `/jobs/${j.id}/photos`, { kind: 'fabric', dataUrl: png }));
    expect(await code(cashier.req('POST', `/jobs/${j.id}/photos`, { kind: 'fabric', dataUrl: png }))).toBe(422);
    expect((await job(j.id)).photos.length).toBe(12);
  });

  it('BR-11 vải khách mang phải ghi mô tả; vải tiệm phải có dòng vải gắn với sản phẩm', async () => {
    expect((await err(newJob(cashier, { lines: [aoDai({ fabricNote: '' })] }))).msg).toContain('vải khách mang');
    expect((await err(newJob(cashier, { lines: [aoDai({ fabricSource: 'shop', fabricNote: '' })] }))).msg).toContain('Chọn vải tiệm');
    const r = await ok(
      newJob(cashier, {
        lines: [aoDai({ fabricSource: 'shop', fabricNote: '' }), { kind: 'material', materialId: mat.lua, qty: 2.5, forLine: 0 }],
      }),
    );
    const fabric = r.job.lines.find((l: any) => l.kind === 'material');
    expect(fabric.qty).toBe(2.5);
    expect(fabric.amount).toBe(625000);
    expect(fabric.forLineId).toBe(r.job.lines.find((l: any) => l.kind === 'garment').id);
    expect(r.job.due).toBe(1225000);
  });

  it('BR-08 giá khác bảng giá cần quyền sửa giá; sản phẩm tự nhập phải có giá', async () => {
    expect(await code(newJob(cashier, { lines: [aoDai({ price: 500000 })] }))).toBe(403);
    const r = await ok(newJob(owner, { lines: [aoDai({ price: 500000 })] }));
    expect(r.job.due).toBe(500000);
    expect((await err(newJob(cashier, { lines: [{ kind: 'garment', name: 'Áo khoác dạ' }] }))).msg).toContain('Nhập giá');
    const own = await ok(newJob(cashier, { lines: [{ kind: 'garment', name: 'Áo khoác dạ', price: 900000 }] }));
    // Sản phẩm không có trong bảng giá: một công đoạn May chung, đơn giá 0 để quản lý đặt khi giao
    expect(own.job.tasks.map((x: any) => [x.stage, x.rate])).toEqual([['sew', 0]]);
  });

  it('BR-17 cọc: cảnh báo thấp hơn mức tối thiểu, chặn cọc lớn hơn tiền đơn', async () => {
    const low = await ok(newJob(cashier, { deposit: { method: 'cash', amount: 100000 } }));
    expect(low.warnings.join(' ')).toContain('30%');
    const enough = await ok(newJob(cashier, { deposit: { method: 'transfer', amount: 300000 } }));
    expect(enough.warnings.join(' ')).not.toContain('30%');
    expect(enough.job.paid).toBe(300000);
    expect(enough.job.balance).toBe(300000);
    expect(await code(newJob(cashier, { deposit: { method: 'cash', amount: 700000 } }))).toBe(422);
    // Thợ không thu tiền
    expect(await code(newJob(thoAn, {}))).toBe(403);
  });

  it('BR-21 giảm giá cần quyền sửa giá và lý do; không vượt tiền đơn', async () => {
    expect(await code(newJob(cashier, { discount: 50000, discountReason: 'Khách quen' }))).toBe(403);
    expect(await code(newJob(owner, { discount: 50000 }))).toBe(422);
    expect(await code(newJob(owner, { discount: 700000, discountReason: 'x' }))).toBe(422);
    const r = await ok(newJob(owner, { discount: 50000, discountReason: 'Khách quen' }));
    expect(r.job.due).toBe(550000);
    const j = await ok(owner.req('POST', `/jobs/${r.job.id}/discount`, { discount: 0 }));
    expect(j.due).toBe(600000);
  });
});

describe('số đo', () => {
  it('BR-05 số đo theo bộ: sửa tạo phiên bản mới, giữ lịch sử, không đổi thì không tạo', async () => {
    const c = (await ok(newJob(cashier))).job.customerId;
    const v1 = await ok(cashier.req('POST', `/customers/${c}/measures`, { kind: 'aodai', values: { bust: 86, waist: 66, hip: 90 } }));
    expect(v1.version).toBe(1);
    const same = await ok(cashier.req('POST', `/customers/${c}/measures`, { kind: 'aodai', values: { bust: 86, waist: 66, hip: 90 } }));
    expect(same.version).toBe(1);
    const v2 = await ok(thoAn.req('POST', `/customers/${c}/measures`, { kind: 'aodai', values: { bust: 87.25, waist: 66, hip: 90 }, note: 'Khách tăng cân' }));
    expect(v2.version).toBe(2);
    expect(v2.values.bust).toBe(87.3);
    const list = await owner.ok('GET', `/customers/${c}/measures`);
    expect(list.filter((m: any) => m.kind === 'aodai').map((m: any) => m.version)).toEqual([2, 1]);
    // Thủ kho không sửa số đo
    expect(await code(keeper.req('POST', `/customers/${c}/measures`, { kind: 'pants', values: { waist: 70 } }))).toBe(403);
  });

  it('BR-05 đơn may đo gắn bộ số đo mới nhất; thiếu số đo thì cảnh báo', async () => {
    const first = await ok(newJob(cashier));
    expect(first.warnings.join(' ')).toContain('chưa có số đo');
    const c = first.job.customerId;
    await ok(cashier.req('POST', `/customers/${c}/measures`, { kind: 'aodai', values: { bust: 86, waist: 66 } }));
    const second = await ok(newJob(cashier, { customerId: c }));
    expect(second.warnings.join(' ')).not.toContain('chưa có số đo');
    const line = second.job.lines[0];
    expect(line.measureVersion).toBe(1);
    expect(second.job.measures[0].values.bust).toBe(86);
  });
});

describe('trạng thái và công đoạn', () => {
  it('BR-06 đổi trạng thái theo bảng chuyển, lệch trạng thái thì 409 STALE', async () => {
    const j = (await ok(newJob(cashier, { fittingAt: clock + DAY_MS }))).job;
    expect(await code(status(owner, j.id, 'received', 'ready'))).toBe(422);
    await ok(status(owner, j.id, 'received', 'sewing'));
    const stale = await t.app.inject({
      method: 'POST',
      url: `/api/v1/jobs/${j.id}/status`,
      headers: { host: '127.0.0.1', cookie: owner.cookie, 'x-csrf-token': owner.csrf },
      payload: { from: 'received', to: 'sewing' },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe('STALE');
    await ok(status(owner, j.id, 'sewing', 'fitting'));
    expect((await job(j.id)).status).toBe('fitting');
  });

  it('BR-07 mọi thay đổi ghi lịch sử; sửa thông tin đơn bắt buộc lý do', async () => {
    const j = (await ok(newJob(cashier))).job;
    expect(await code(cashier.req('PUT', `/jobs/${j.id}`, { customerName: 'Chị Lan', request: 'Cổ cao', reason: '' }))).toBe(422);
    await ok(cashier.req('PUT', `/jobs/${j.id}`, { customerId: j.customerId, request: 'Cổ cao 5 cm', reason: 'Khách gọi đổi kiểu' }));
    await ok(cashier.req('POST', `/jobs/${j.id}/notes`, { note: 'Khách hẹn chiều mới qua' }));
    const ev = (await job(j.id)).events.map((e: any) => e.kind);
    expect(ev).toEqual(expect.arrayContaining(['create', 'edit', 'note']));
  });

  it('TC-01 nhận đơn tạo công đoạn theo bảng giá mẫu; thợ chỉ báo xong việc của mình', async () => {
    const j = (await ok(newJob(cashier))).job;
    expect(j.tasks.map((x: any) => x.stage).sort()).toEqual(['cut', 'overlock', 'press', 'sew']);
    const cut = j.tasks.find((x: any) => x.stage === 'cut');
    await owner.ok('POST', `/jobs/${j.id}/tasks/assign`, { taskIds: [cut.id], staffId: staff.Binh });
    expect(await code(thoAn.req('POST', `/jobs/${j.id}/tasks/${cut.id}/done`, { clientKey: key() }))).toBe(403);
    // Thợ tự nhận công đoạn chưa giao
    const sew = j.tasks.find((x: any) => x.stage === 'sew');
    const after = await ok(thoAn.req('POST', `/jobs/${j.id}/tasks/${sew.id}/done`, { clientKey: key() }));
    const t2 = after.tasks.find((x: any) => x.id === sew.id);
    expect(t2.staffName).toBe('An');
    expect(t2.amount).toBe(150000);
    // Bắt tay làm thì đơn tự sang Đang may
    expect(after.status).toBe('sewing');
    // Thủ kho không báo xong công đoạn
    expect(await code(keeper.req('POST', `/jobs/${j.id}/tasks/${cut.id}/done`, { clientKey: key() }))).toBe(403);
  });

  it('TC-02 gửi lại cùng clientKey không ghi công hai lần; hủy công đoạn cần lý do', async () => {
    const j = (await ok(newJob(cashier))).job;
    const sew = j.tasks.find((x: any) => x.stage === 'sew');
    const k = key();
    await ok(thoAn.req('POST', `/jobs/${j.id}/tasks/${sew.id}/done`, { clientKey: k }));
    await ok(thoAn.req('POST', `/jobs/${j.id}/tasks/${sew.id}/done`, { clientKey: k }));
    let p = await owner.ok('GET', `/payroll?from=${DAY}&to=${DAY}`);
    expect(p.rows.find((r: any) => r.staffId === staff.An).wage).toBe(150000);
    expect(await code(thoAn.req('POST', `/jobs/${j.id}/tasks/${sew.id}/undo`, { reason: 'Nhầm' }))).toBe(403);
    expect(await code(owner.req('POST', `/jobs/${j.id}/tasks/${sew.id}/undo`, { reason: '' }))).toBe(422);
    await ok(owner.req('POST', `/jobs/${j.id}/tasks/${sew.id}/undo`, { reason: 'Báo nhầm' }));
    p = await owner.ok('GET', `/payroll?from=${DAY}&to=${DAY}`);
    expect(p.rows.find((r: any) => r.staffId === staff.An)?.wage ?? 0).toBe(0);
  });

  it('TC-03 đồng phục làm dần: báo xong một phần tách phần còn lại', async () => {
    const j = (
      await ok(
        newJob(cashier, {
          kind: 'uniform',
          organization: 'Trường Tiểu học Kim Đồng',
          lines: [{ kind: 'garment', serviceId: svc.somi, qty: 30, fabricSource: 'customer', fabricNote: 'Vải trường giao' }],
        }),
      )
    ).job;
    const sew = j.tasks.find((x: any) => x.stage === 'sew');
    const after = await ok(thoAn.req('POST', `/jobs/${j.id}/tasks/${sew.id}/done`, { clientKey: key(), qty: 12 }));
    const sews = after.tasks.filter((x: any) => x.stage === 'sew');
    expect(sews.map((x: any) => [x.status, x.qty]).sort()).toEqual([
      ['done', 12],
      ['todo', 18],
    ]);
    expect(sews.find((x: any) => x.status === 'done').amount).toBe(480000);
    expect(await code(thoAn.req('POST', `/jobs/${j.id}/tasks/${sews.find((x: any) => x.status === 'todo').id}/done`, { clientKey: key(), qty: 19 }))).toBe(422);
  });

  it('TC-07 thêm công đoạn sửa: đơn giá theo bảng giá, khác bảng giá cần quyền sửa giá', async () => {
    const j = (await ok(newJob(cashier))).job;
    const lineId = j.lines[0].id;
    const a = await ok(owner.req('POST', `/jobs/${j.id}/tasks`, { lineId, stage: 'sew', note: 'Chít lại eo' }));
    const added = a.tasks.find((x: any) => x.rework);
    expect(added.rate).toBe(150000);
    const b = await ok(owner.req('POST', `/jobs/${j.id}/tasks`, { lineId, stage: 'alter', rate: 30000, staffId: staff.Binh }));
    expect(b.tasks.find((x: any) => x.stage === 'alter').staffName).toBe('Bình');
    expect(await code(thoAn.req('POST', `/jobs/${j.id}/tasks`, { lineId, stage: 'alter' }))).toBe(403);
  });
});

describe('hẹn thử', () => {
  it('BR-16 hẹn thử lần 1, lần 2; thử chưa vừa thì ghi chỗ sửa, chỉnh số đo tạo phiên bản mới', async () => {
    const c0 = (await ok(newJob(cashier))).job.customerId;
    await ok(cashier.req('POST', `/customers/${c0}/measures`, { kind: 'aodai', values: { bust: 86, waist: 66 } }));
    const j = (await ok(newJob(cashier, { customerId: c0, fittingAt: clock + 3 * DAY_MS }))).job;
    expect(j.nextFittingAt).toBeGreaterThan(clock);
    await assignAll(j.id, staff.An!);
    await doneAll(j.id);
    await ok(status(owner, j.id, 'sewing', 'fitting'));
    expect(await code(cashier.req('POST', `/jobs/${j.id}/fitting-result`, { from: 'fitting', result: 'alter' }))).toBe(422);
    const lineId = j.lines[0].id;
    const r = await ok(
      cashier.req('POST', `/jobs/${j.id}/fitting-result`, {
        from: 'fitting',
        result: 'alter',
        note: 'Eo rộng 1 cm',
        adjust: [{ lineId, values: { waist: 65 } }],
        nextFittingAt: clock + 5 * DAY_MS,
      }),
    );
    expect(r.status).toBe('altering');
    expect(r.fittings.map((f: any) => [f.no, f.result])).toEqual([
      [1, 'alter'],
      [2, null],
    ]);
    const line = r.lines.find((l: any) => l.id === lineId);
    expect(line.measureVersion).toBe(2);
    const ms = await owner.ok('GET', `/customers/${c0}/measures`);
    expect(ms.find((m: any) => m.version === 2).values).toEqual({ bust: 86, waist: 65 });
    // Sửa sau thử: thêm công đoạn sửa, làm xong, thử lần 2 vừa → kiểm tra
    const a = await ok(owner.req('POST', `/jobs/${j.id}/tasks`, { lineId, stage: 'alter', rate: 20000, staffId: staff.An }));
    expect(a.tasks.filter((x: any) => x.status === 'todo').length).toBe(1);
    await doneAll(j.id);
    await ok(status(owner, j.id, 'altering', 'fitting'));
    const ok2 = await ok(cashier.req('POST', `/jobs/${j.id}/fitting-result`, { from: 'fitting', result: 'ok' }));
    expect(ok2.status).toBe('qc');
    expect(ok2.nextFittingAt).toBeNull();
  });

  it('BR-16 chuyển Hẹn thử phải có lịch thử; dời lịch thử không tạo lần mới', async () => {
    const j = (await ok(newJob(cashier))).job;
    await ok(status(owner, j.id, 'received', 'sewing'));
    expect((await err(status(owner, j.id, 'sewing', 'fitting'))).msg).toContain('Hẹn lịch thử');
    await ok(cashier.req('POST', `/jobs/${j.id}/fittings`, { scheduledAt: clock + DAY_MS }));
    const r = await ok(cashier.req('POST', `/jobs/${j.id}/fittings`, { scheduledAt: clock + 2 * DAY_MS }));
    expect(r.fittings.length).toBe(1);
    const agenda = await owner.ok('GET', `/agenda?from=${clock}&to=${clock + 7 * DAY_MS}`);
    expect(agenda.filter((x: any) => x.type === 'fitting').length).toBe(1);
  });

  it('BR-15 đơn quá hẹn trả, quá hẹn thử hiện ở bộ lọc', async () => {
    const a = (await ok(newJob(cashier, { promisedAt: clock + HOUR, fittingAt: clock + HOUR }))).job;
    await ok(newJob(cashier, { promisedAt: clock + 5 * DAY_MS }));
    clock += 2 * HOUR;
    const over = await owner.ok('GET', '/jobs?filter=overdue');
    expect(over.map((x: any) => x.id)).toEqual([a.id]);
    expect(over[0].overdue).toBe(true);
    expect(over[0].fittingOverdue).toBe(true);
    expect((await owner.ok('GET', '/jobs/counts')).overdue).toBe(1);
  });
});

describe('phát sinh, kiểm tra, kho vải', () => {
  it('BR-09 phát sinh sau nhận đơn chờ khách duyệt, chưa duyệt thì chưa tính tiền và chưa giao việc', async () => {
    const j = (await ok(newJob(cashier))).job;
    const e = await ok(cashier.req('POST', `/jobs/${j.id}/extras`, { lines: [{ kind: 'extra', name: 'Thêu hoa ngực', price: 150000 }, { kind: 'material', materialId: mat.cuc, qty: 6 }] }));
    expect(e.hasPending).toBe(true);
    expect(e.pendingAmount).toBe(168000);
    expect(e.due).toBe(600000);
    const pend = e.lines.filter((l: any) => l.state === 'pending');
    expect(await code(thoAn.req('POST', `/jobs/${j.id}/approve`, { approve: pend.map((l: any) => l.id) }))).toBe(403);
    expect(await code(cashier.req('POST', `/jobs/${j.id}/approve`, { approve: [pend[0].id] }))).toBe(422);
    const a = await ok(cashier.req('POST', `/jobs/${j.id}/approve`, { approve: [pend[0].id], decline: [pend[1].id], channel: 'phone' }));
    expect(a.due).toBe(750000);
    expect(a.hasPending).toBe(false);
  });

  it('BR-12 lấy vải theo đơn trừ kho, không vượt số trên đơn, không vượt tồn; hoàn kho cần lý do', async () => {
    const j = (
      await ok(newJob(cashier, { lines: [aoDai({ fabricSource: 'shop', fabricNote: '' }), { kind: 'material', materialId: mat.lua, qty: 2.5, forLine: 0 }] }))
    ).job;
    const line = j.lines.find((l: any) => l.kind === 'material');
    expect(await code(cashier.req('POST', `/jobs/${j.id}/issue`, { clientKey: key(), lineId: line.id, qty: 1 }))).toBe(403);
    expect(await code(keeper.req('POST', `/jobs/${j.id}/issue`, { clientKey: key(), lineId: line.id, qty: 3 }))).toBe(422);
    await ok(keeper.req('POST', `/jobs/${j.id}/issue`, { clientKey: key(), lineId: line.id, qty: 2.5 }));
    let m = (await owner.ok('GET', '/materials')).find((x: any) => x.id === mat.lua);
    expect(m.stock).toBe(7.5);
    expect(await code(keeper.req('POST', `/jobs/${j.id}/return`, { lineId: line.id, qty: 0.5, reason: '' }))).toBe(422);
    await ok(keeper.req('POST', `/jobs/${j.id}/return`, { lineId: line.id, qty: 0.5, reason: 'Cắt thừa' }));
    m = (await owner.ok('GET', '/materials')).find((x: any) => x.id === mat.lua);
    expect(m.stock).toBe(8);
    const moves = await owner.ok('GET', `/stock/moves?material=${mat.lua}`);
    expect(moves.map((x: any) => x.kind)).toEqual(expect.arrayContaining(['in', 'issue', 'return']));
    // Không đủ tồn
    const big = (await ok(newJob(owner, { lines: [aoDai({ fabricSource: 'shop', fabricNote: '' }), { kind: 'material', materialId: mat.lua, qty: 9, forLine: 0 }] }))).job;
    const bl = big.lines.find((l: any) => l.kind === 'material');
    const r = await t.app.inject({
      method: 'POST',
      url: `/api/v1/jobs/${big.id}/issue`,
      headers: { host: '127.0.0.1', cookie: keeper.cookie, 'x-csrf-token': keeper.csrf },
      payload: { clientKey: key(), lineId: bl.id, qty: 9 },
    });
    expect(r.statusCode).toBe(409);
  });

  it('BR-13 giá vốn bình quân khi nhập kho; kiểm tra đạt cần xong công đoạn và xuất đủ vải', async () => {
    await owner.ok('POST', '/stock/in', { clientKey: key(), materialId: mat.lua, qty: 10, unitCost: 170000 });
    expect((await owner.ok('GET', '/materials')).find((x: any) => x.id === mat.lua).cost).toBe(160000);
    const j = (
      await ok(newJob(cashier, { lines: [aoDai({ fabricSource: 'shop', fabricNote: '' }), { kind: 'material', materialId: mat.lua, qty: 2.5, forLine: 0 }] }))
    ).job;
    await ok(status(owner, j.id, 'received', 'sewing'));
    expect((await err(status(owner, j.id, 'sewing', 'qc'))).msg).toContain('công đoạn');
    await assignAll(j.id, staff.An!);
    await doneAll(j.id);
    await ok(status(owner, j.id, 'sewing', 'qc'));
    expect((await err(owner.req('POST', `/jobs/${j.id}/qc`, { from: 'qc', pass: true }))).msg).toContain('chưa xuất đủ');
    // Không đạt: quay lại sửa, phải ghi lỗi
    expect(await code(owner.req('POST', `/jobs/${j.id}/qc`, { from: 'qc', pass: false }))).toBe(422);
    const bad = await ok(owner.req('POST', `/jobs/${j.id}/qc`, { from: 'qc', pass: false, note: 'Đường may lệch' }));
    expect(bad.status).toBe('altering');
    await ok(status(owner, j.id, 'altering', 'qc'));
    const line = j.lines.find((l: any) => l.kind === 'material');
    await ok(keeper.req('POST', `/jobs/${j.id}/issue`, { clientKey: key(), lineId: line.id, qty: 2.5 }));
    const good = await ok(owner.req('POST', `/jobs/${j.id}/qc`, { from: 'qc', pass: true }));
    expect(good.status).toBe('ready');
    expect(good.materialCost).toBe(400000);
    // Thợ không kiểm tra hoàn thiện
    expect((await job(j.id)).status).toBe('ready');
  });
});

describe('trả hàng, giao từng món, hủy', () => {
  it('BR-18 trả hàng thu đủ phần còn lại, chốt doanh thu; đơn đã trả không sửa', async () => {
    const j = (await ok(newJob(cashier, { deposit: { method: 'cash', amount: 200000 } }))).job;
    await toReady(j.id);
    expect(await code(deliver(cashier, j.id, [{ method: 'cash', amount: 100000 }]))).toBe(422);
    const d = await ok(deliver(cashier, j.id, [{ method: 'transfer', amount: 400000 }]));
    expect(d.status).toBe('delivered');
    expect(d.balance).toBe(0);
    expect(await code(cashier.req('PUT', `/jobs/${j.id}`, { customerId: j.customerId, reason: 'x' }))).toBe(409);
    const rep = await owner.ok('GET', `/reports?from=${DAY}&to=${DAY}`);
    expect(rep.revenue).toBe(600000);
    expect(rep.delivered).toBe(1);
    expect(rep.wages).toBe(200000);
    expect(rep.byMethod.transfer).toBe(400000);
  });

  it('lãi gộp chỉ trừ tiền hoàn sau khi trả hàng, không trừ cọc trả lại, tiền thừa', async () => {
    const gross = async () => (await owner.ok('GET', `/reports?from=${DAY}&to=${DAY}`)).grossProfit as number;
    const refund = (id: string, amount: number) => owner.req('POST', `/jobs/${id}/refund`, { clientKey: key(), method: 'cash', amount, reason: 'Trả lại khách' });
    // Hủy phiếu, trả lại cọc: chưa từng là doanh thu
    const a = (await ok(newJob(cashier, { deposit: { method: 'cash', amount: 200000 } }))).job;
    await ok(owner.req('POST', `/jobs/${a.id}/cancel`, { reason: 'Khách đổi ý', refundMethod: 'cash' }));
    expect(await gross()).toBe(0);
    // Hoàn bớt cọc trước khi trả hàng: không giảm lãi
    const b = (await ok(newJob(cashier, { deposit: { method: 'cash', amount: 200000 } }))).job;
    await ok(refund(b.id, 200000));
    expect(await gross()).toBe(0);
    // Tiền thừa trả lại khi xong: lãi bằng đúng tiền phải trả
    const x = (await ok(newJob(cashier, { deposit: { method: 'cash', amount: 600000 } }))).job;
    await ok(owner.req('POST', `/jobs/${x.id}/discount`, { discount: 50000, reason: 'Khách quen' }));
    await toReady(x.id);
    expect((await ok(deliver(cashier, x.id, []))).due).toBe(550000);
    const r = await owner.ok('GET', `/reports?from=${DAY}&to=${DAY}`);
    expect(r.refunds).toBe(0);
    expect(r.grossProfit).toBe(550000);
    // Hoàn sau khi trả hàng: giảm đúng số tiền hoàn
    await toReady(b.id);
    await ok(deliver(cashier, b.id, [{ method: 'cash', amount: 600000 }]));
    const before = await gross();
    await ok(refund(b.id, 10000));
    expect(await gross()).toBe(before - 10000);
  });

  it('BR-19 giao từng món: món phải làm xong, thu tối thiểu theo tỉ lệ, giao hết thì dùng Trả hàng', async () => {
    const j = (
      await ok(
        newJob(cashier, {
          lines: [
            { kind: 'garment', serviceId: svc.quan, qty: 2, fabricSource: 'customer', fabricNote: 'Vải xám' },
            { kind: 'garment', serviceId: svc.quan, qty: 2, fabricSource: 'customer', fabricNote: 'Vải đen' },
          ],
        }),
      )
    ).job;
    const [l1, l2] = j.lines;
    expect((await err(cashier.req('POST', `/jobs/${j.id}/handover`, { clientKey: key(), items: [{ lineId: l1.id, qty: 2 }], receiverName: 'Lan' }))).msg).toContain('chưa làm xong');
    await assignAll(j.id, staff.An!);
    for (const x of j.tasks.filter((x: any) => x.lineId === l1.id)) await ok(thoAn.req('POST', `/jobs/${j.id}/tasks/${x.id}/done`, { clientKey: key() }));
    // 2/4 sản phẩm của đơn 1.400.000 → thu ít nhất 700.000
    expect((await err(cashier.req('POST', `/jobs/${j.id}/handover`, { clientKey: key(), items: [{ lineId: l1.id, qty: 2 }], receiverName: 'Lan', payments: [{ method: 'cash', amount: 500000 }] }))).msg).toContain(
      '700.000',
    );
    const h = await ok(cashier.req('POST', `/jobs/${j.id}/handover`, { clientKey: key(), items: [{ lineId: l1.id, qty: 2 }], receiverName: 'Lan', payments: [{ method: 'cash', amount: 700000 }] }));
    expect(h.lines.find((l: any) => l.id === l1.id).deliveredQty).toBe(2);
    expect(h.paid).toBe(700000);
    // Đơn đã giao một phần thì không hủy được
    expect(await code(owner.req('POST', `/jobs/${j.id}/cancel`, { reason: 'Khách bỏ' }))).toBe(422);
    for (const x of j.tasks.filter((x: any) => x.lineId === l2.id)) await ok(thoAn.req('POST', `/jobs/${j.id}/tasks/${x.id}/done`, { clientKey: key() }));
    expect((await err(cashier.req('POST', `/jobs/${j.id}/handover`, { clientKey: key(), items: [{ lineId: l2.id, qty: 2 }], receiverName: 'Lan', payments: [{ method: 'cash', amount: 700000 }] }))).msg).toContain(
      'Trả hàng',
    );
  });

  it('BR-20 hủy đơn: hoàn vải đã xuất, hoàn tiền đã thu, cần lý do', async () => {
    const j = (
      await ok(
        newJob(cashier, {
          lines: [aoDai({ fabricSource: 'shop', fabricNote: '' }), { kind: 'material', materialId: mat.lua, qty: 2.5, forLine: 0 }],
          deposit: { method: 'cash', amount: 500000 },
        }),
      )
    ).job;
    const line = j.lines.find((l: any) => l.kind === 'material');
    await ok(keeper.req('POST', `/jobs/${j.id}/issue`, { clientKey: key(), lineId: line.id, qty: 2.5 }));
    expect(await code(cashier.req('POST', `/jobs/${j.id}/cancel`, { reason: 'Khách đổi ý' }))).toBe(403);
    expect(await code(owner.req('POST', `/jobs/${j.id}/cancel`, { reason: '' }))).toBe(422);
    const c = await ok(owner.req('POST', `/jobs/${j.id}/cancel`, { reason: 'Khách đổi ý' }));
    expect(c.status).toBe('cancelled');
    expect(c.paid).toBe(0);
    expect((await owner.ok('GET', '/materials')).find((x: any) => x.id === mat.lua).stock).toBe(10);
    expect(await code(owner.req('POST', `/jobs/${j.id}/payments`, { clientKey: key(), method: 'cash', amount: 1000 }))).toBe(409);
  });

  it('BR-22 đồng phục: bắt buộc đơn vị, danh sách người không vượt số lượng, đủ người mới kiểm tra đạt', async () => {
    const line = { kind: 'garment', serviceId: svc.somi, qty: 3, fabricSource: 'customer', fabricNote: 'Vải công ty' };
    expect(await code(newJob(cashier, { kind: 'uniform', lines: [line] }))).toBe(422);
    const four = [
      { name: 'An', size: 's' },
      { name: 'Bình', size: 'M' },
      { name: 'Chi', size: 'M' },
      { name: 'Dũng', size: 'L' },
    ];
    expect(await code(newJob(cashier, { kind: 'uniform', organization: 'Công ty X', lines: [line], people: [{ line: 0, list: four }] }))).toBe(422);
    const r = await ok(newJob(cashier, { kind: 'uniform', organization: 'Công ty X', lines: [line], people: [{ line: 0, list: four.slice(0, 2) }] }));
    expect(r.warnings.join(' ')).toContain('2/3');
    expect(r.job.people.map((p: any) => p.size)).toEqual(['S', 'M']);
    const j = r.job;
    await assignAll(j.id, staff.An!);
    await doneAll(j.id);
    await ok(status(owner, j.id, 'sewing', 'qc'));
    expect((await err(owner.req('POST', `/jobs/${j.id}/qc`, { from: 'qc', pass: true }))).msg).toContain('danh sách 2 người');
    await ok(cashier.req('PUT', `/jobs/${j.id}/people`, { lineId: j.lines[0].id, people: [...j.people.map((p: any) => ({ id: p.id, name: p.name, size: p.size })), { name: 'Chi', size: 'M' }] }));
    const ready = await ok(owner.req('POST', `/jobs/${j.id}/qc`, { from: 'qc', pass: true }));
    expect(ready.status).toBe('ready');
  });

  it('BR-23 đơn sửa nhanh chỉ gồm hạng mục sửa, tính giá theo món', async () => {
    expect(await code(newJob(cashier, { kind: 'alter', lines: [aoDai()] }))).toBe(422);
    const r = await ok(
      newJob(cashier, {
        kind: 'alter',
        lines: [
          { kind: 'alter', serviceId: svc.gau, qty: 3 },
          { kind: 'alter', serviceId: svc.eo, qty: 1 },
        ],
      }),
    );
    expect(r.job.due).toBe(200000);
    expect(r.job.tasks.map((x: any) => [x.stage, x.qty, x.rate])).toEqual([
      ['alter', 3, 20000],
      ['alter', 1, 40000],
    ]);
    // Đơn sửa nhanh không nhắc cọc
    expect(r.warnings.join(' ')).not.toContain('%');
  });
});

describe('tiền công và báo cáo', () => {
  it('TC-05 TC-06 bảng tiền công theo ngày báo xong; thợ chỉ xem của mình; chốt kỳ thì không báo xong vào kỳ đó', async () => {
    const j = (await ok(newJob(cashier))).job;
    await assignAll(j.id, staff.An!);
    const cut = j.tasks.find((x: any) => x.stage === 'cut');
    await ok(thoAn.req('POST', `/jobs/${j.id}/tasks/${cut.id}/done`, { clientKey: key() }));
    const mine = await thoAn.ok('GET', `/payroll?from=${DAY}&to=${DAY}`);
    expect(mine.rows.map((r: any) => r.name)).toEqual(['An']);
    expect(mine.rows[0].wage).toBe(30000);
    expect(mine.rows[0].pieces).toBe(1);
    expect(mine.tasks[0].stage).toBe('cut');
    await owner.ok('POST', '/payroll/periods', { from: DAY, to: DAY });
    const sew = j.tasks.find((x: any) => x.stage === 'sew');
    expect(await code(thoAn.req('POST', `/jobs/${j.id}/tasks/${sew.id}/done`, { clientKey: key() }))).toBe(409);
    clock += DAY_MS;
    await ok(thoAn.req('POST', `/jobs/${j.id}/tasks/${sew.id}/done`, { clientKey: key() }));
  });

  it('BR-25 báo cáo: năng suất thợ theo công đoạn, lãi từng đơn, vải đã dùng, đúng hẹn', async () => {
    const j = (
      await ok(
        newJob(cashier, {
          promisedAt: clock + 5 * DAY_MS,
          lines: [aoDai({ fabricSource: 'shop', fabricNote: '' }), { kind: 'material', materialId: mat.lua, qty: 2.5, forLine: 0 }],
        }),
      )
    ).job;
    const line = j.lines.find((l: any) => l.kind === 'material');
    await ok(keeper.req('POST', `/jobs/${j.id}/issue`, { clientKey: key(), lineId: line.id, qty: 2.5 }));
    await toReady(j.id);
    await ok(deliver(cashier, j.id, [{ method: 'cash', amount: 1225000 }]));
    const r = await owner.ok('GET', `/reports?from=${DAY}&to=${DAY}`);
    expect(r.revenue).toBe(1225000);
    expect(r.materialCost).toBe(375000);
    expect(r.grossProfit).toBe(850000);
    expect(r.byStaff[0]).toMatchObject({ name: 'An', wage: 200000 });
    expect(r.byStaff[0].byStage.sew).toBe(1);
    expect(r.orderProfit[0]).toMatchObject({ code: j.code, revenue: 1225000, materialCost: 375000, wage: 200000, profit: 650000 });
    expect(r.fabricUsage[0]).toMatchObject({ name: 'Lụa tơ tằm', qty: 2.5 });
    expect(r.onTimeRate).toBe(1);
    expect(r.byKind.tailor.jobs).toBe(1);
    // Thợ không xem báo cáo
    expect(await code(thoBinh.req('GET', `/reports?from=${DAY}&to=${DAY}`))).toBe(403);
    // Xuất Excel
    const x = await owner.req('GET', `/reports/export?from=${DAY}&to=${DAY}`);
    expect(x.statusCode).toBe(200);
  });
});
