// SPDX-License-Identifier: GPL-3.0-or-later
// Kiểm thử module Hướng dẫn: lưu trữ, lọc vai trò, checklist, What's New, bản dịch và selector data-tour.
// Chỉ nạp các file thuần (không React, không Driver.js).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { permissionsOf, type SystemRole } from '@tailor/shared';
import { OnbStorage, normalize, storageKey, type KV } from './storage.ts';
import {
  autoStartJourney,
  autoStartTour,
  canView,
  checklistProgress,
  computeChecklist,
  journeySegments,
  nextPos,
  prevPos,
  resumePosition,
  routeAt,
  routeMatches,
  segmentForRoute,
  startStepForRoute,
  stepCounter,
  stepsForDevice,
  tourStatus,
  toursForRoute,
  visibleTours,
} from './registry.ts';
import { compareVersions, pendingWhatsNew } from './version.ts';
import { CHECKLIST, CHECKLIST_PERM, FULL_JOURNEY, JOURNEYS, TOURS } from './tours/index.ts';
import EN from './i18n.en.ts';
import type { TourDef, Viewer } from './types.ts';

const memKV = (): KV & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const viewer = (role: SystemRole): Viewer => ({ role, permissions: permissionsOf(role) });
const ROLE_PERMISSIONS = (r: SystemRole) => permissionsOf(r) as string[];

describe('Storage (localStorage theo tài khoản + cửa hàng)', () => {
  it('khóa tách theo app, cửa hàng, tài khoản', () => {
    expect(storageKey('pos', 'S1', 'U1')).toBe('holo.onb.v1:pos:S1:U1');
    const kv = memKV();
    const a = new OnbStorage('pos', 'S1', 'U1', kv);
    const b = new OnbStorage('pos', 'S1', 'U2', kv);
    a.markSeen('sales', 1, true, 100);
    expect(a.isSeen('sales')).toBe(true);
    expect(b.isSeen('sales')).toBe(false);
    expect(new OnbStorage('pos', 'S1', 'U1', kv).get().seen.sales).toEqual({ at: 100, v: 1, completed: true });
  });

  it('dữ liệu hỏng / thiếu trường / sai kiểu => mặc định, không ném lỗi', () => {
    const kv = memKV();
    kv.setItem(storageKey('pos', 'S', 'U'), '{không phải json');
    const s = new OnbStorage('pos', 'S', 'U', kv);
    expect(s.get().enabled).toBe(true);
    expect(normalize({ enabled: 'x', seen: { a: { at: 'x' }, b: { at: 5 } }, events: { e: 'x', f: 3 }, checklist: null, lastVersion: 3 })).toEqual({
      enabled: true,
      seen: { b: { at: 5, v: 1, completed: false } },
      events: { f: 3 },
      checklist: { hidden: false, collapsed: false },
      lastVersion: null,
      resume: null,
    });
    expect(normalize({ resume: { journeyId: 'j', tourId: 't', step: -1 } }).resume).toBeNull();
    expect(normalize({ resume: { journeyId: 'j', tourId: 't', step: 2, at: 5 } }).resume).toEqual({ journeyId: 'j', tourId: 't', step: 2, at: 5 });
  });

  it('ghi lỗi (hết dung lượng) vẫn giữ trạng thái trong phiên', () => {
    const kv = memKV();
    kv.setItem = () => {
      throw new Error('QuotaExceeded');
    };
    const s = new OnbStorage('pos', 'S', 'U', kv);
    s.setEnabled(false);
    expect(s.get().enabled).toBe(false);
  });

  it('sự kiện chỉ ghi lần đầu; reset giữ công tắc bật và phiên bản', () => {
    const s = new OnbStorage('pos', 'S', 'U', memKV());
    s.recordEvent('visit:/reports', 1);
    s.recordEvent('visit:/reports', 2);
    expect(s.get().events['visit:/reports']).toBe(1);
    s.setLastVersion('2.0.2');
    s.setEnabled(false);
    s.setChecklist({ hidden: true });
    s.markSeen('welcome');
    s.setResume({ journeyId: 'j', tourId: 'sales', step: 1, at: 1 });
    let calls = 0;
    s.subscribe(() => calls++);
    s.reset();
    expect(calls).toBe(1);
    expect(s.get()).toEqual({ enabled: true, seen: {}, events: {}, checklist: { hidden: false, collapsed: false }, lastVersion: '2.0.2', resume: null });
  });

  it('phiên bản nội dung tour: xem bản cũ => "Có cập nhật"', () => {
    const s = new OnbStorage('pos', 'S', 'U', memKV());
    const t: TourDef = { id: 'x', title: 'X', summary: '', steps: [], version: 2 };
    expect(tourStatus(t, s.get())).toBe('new');
    s.markSeen('x', 1);
    expect(tourStatus(t, s.get())).toBe('updated');
    expect(s.isSeen('x', 2)).toBe(false);
    s.markSeen('x', 2);
    expect(tourStatus(t, s.get())).toBe('seen');
  });
});

describe('Registry: lọc theo vai trò / quyền / màn', () => {
  const ids = (v: Viewer) => visibleTours(TOURS, v).map((t) => t.id);

  it('thợ may chỉ thấy tour màn mình được dùng', () => {
    expect(ids(viewer('tailor')).sort()).toEqual(['agenda', 'appearance', 'board', 'catalog', 'jobs', 'payroll', 'welcome'].sort());
  });
  it('thu ngân: nhận đơn, khách hàng, đơn may, bảng việc', () => {
    expect(ids(viewer('cashier')).sort()).toEqual(['agenda', 'appearance', 'board', 'catalog', 'customers', 'intake', 'jobs', 'payroll', 'welcome'].sort());
  });
  it('thủ kho vải thấy kho vải, không thấy nhận đơn', () => {
    const m = ids(viewer('storekeeper'));
    expect(m).toContain('materials');
    expect(m).not.toContain('intake');
    expect(m).not.toContain('customers');
  });
  it('quản lý không thấy tour cần quyền cài đặt tiệm, tài khoản', () => {
    const m = ids(viewer('manager'));
    expect(m).toEqual(expect.arrayContaining(['catalog', 'materials', 'customers', 'intake', 'board', 'agenda', 'jobs', 'cash', 'reports', 'payroll']));
    expect(m).not.toContain('shop');
    expect(m).not.toContain('staff');
  });
  it('chủ tiệm thấy tất cả', () => {
    expect(ids(viewer('owner')).length).toBe(TOURS.length);
  });
  it('vai trò + quyền phải thỏa cả hai; chưa đăng nhập => không thấy gì', () => {
    const t: TourDef = { id: 'a', title: '', summary: '', roles: ['manager'], perms: ['report.view'], steps: [] };
    expect(canView(t, viewer('manager'))).toBe(true);
    expect(canView(t, viewer('owner'))).toBe(false);
    expect(canView(t, { role: 'manager', permissions: [] })).toBe(false);
    expect(canView(t, null)).toBe(false);
  });
  it('khớp màn theo từng đoạn đường dẫn', () => {
    expect(routeMatches('/', '/')).toBe(true);
    expect(routeMatches('/', '/jobs')).toBe(false);
    expect(routeMatches('/jobs', '/jobs')).toBe(true);
    expect(routeMatches('/jobs', '/jobs/abc')).toBe(true);
    expect(routeMatches('/jobs', '/jobs-x')).toBe(false);
  });
  it('nút ❓: tour của màn hiện tại, đã lọc quyền, không gồm What\'s New', () => {
    expect(toursForRoute(TOURS, '/board', viewer('tailor')).map((t) => t.id)).toEqual(['board']);
    expect(toursForRoute(TOURS, '/materials', viewer('tailor'))).toEqual([]);
    expect(toursForRoute(TOURS, '/materials', viewer('storekeeper')).map((t) => t.id)).toEqual(['materials']);
    expect(toursForRoute(TOURS, '/customers', viewer('tailor'))).toEqual([]);
    expect(toursForRoute(TOURS, '/jobs/new', viewer('cashier')).map((t) => t.id)).toEqual(['intake', 'jobs']);
    expect(toursForRoute(TOURS, '/cash', viewer('manager')).map((t) => t.id)).toEqual(['cash']);
  });
  it('hành trình đầy đủ tự hiện lần đầu cho chủ tiệm, không cho nhân viên; tắt hướng dẫn => không tự hiện', () => {
    const s = new OnbStorage('tailor', 'S', 'U', memKV());
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('owner'), s.get())?.id).toBe(FULL_JOURNEY.id);
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('tailor'), s.get())).toBeNull();
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('cashier'), s.get())).toBeNull();
    expect(autoStartTour(TOURS, viewer('owner'), s.get())).toBeNull(); // tour lẻ không tự hiện
    s.markSeen(FULL_JOURNEY.id);
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('owner'), s.get())).toBeNull();
    s.reset();
    s.setEnabled(false);
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('owner'), s.get())).toBeNull();
  });
});

describe('Hành trình liền mạch qua nhiều màn', () => {
  const ids = (v: Viewer) => journeySegments(FULL_JOURNEY, TOURS, v).map((t) => t.id);
  const tour = (id: string) => TOURS.find((x) => x.id === id)!;

  it('thứ tự nghiệp vụ tiệm may; màn không có quyền bị bỏ qua', () => {
    expect(ids(viewer('owner'))).toEqual(['welcome', 'shop', 'catalog', 'staff', 'materials', 'customers', 'intake', 'board', 'agenda', 'jobs', 'cash', 'reports', 'payroll']);
    expect(ids(viewer('manager'))).toEqual(['welcome', 'catalog', 'materials', 'customers', 'intake', 'board', 'agenda', 'jobs', 'cash', 'reports', 'payroll']);
    expect(ids(viewer('cashier'))).toEqual(['welcome', 'catalog', 'customers', 'intake', 'board', 'agenda', 'jobs', 'payroll']);
    expect(ids(viewer('tailor'))).toEqual(['welcome', 'catalog', 'board', 'agenda', 'jobs', 'payroll']);
    expect(ids(viewer('storekeeper'))).toEqual(['welcome', 'catalog', 'materials', 'board', 'agenda', 'jobs', 'payroll']);
    expect(journeySegments({ id: 'x', title: '', summary: '', tourIds: ['khong-co', 'board'] }, TOURS, viewer('tailor')).map((x) => x.id)).toEqual(['board']);
  });

  it('chuyển bước qua màn: hết màn này sang bước đầu màn kế; lùi ở bước đầu về bước cuối màn trước; màn rỗng bị nhảy qua', () => {
    const lens = [3, 0, 2];
    expect(nextPos(lens, { seg: 0, step: 1 })).toEqual({ seg: 0, step: 2 });
    expect(nextPos(lens, { seg: 0, step: 2 })).toEqual({ seg: 2, step: 0 });
    expect(nextPos(lens, { seg: 2, step: 1 })).toBeNull();
    expect(prevPos(lens, { seg: 2, step: 0 })).toEqual({ seg: 0, step: 2 });
    expect(prevPos(lens, { seg: 0, step: 0 })).toBeNull();
  });

  it('bắt đầu từ màn hiện tại (nút ❓ ở một màn chạy màn đó → hết)', () => {
    const segs = journeySegments(FULL_JOURNEY, TOURS, viewer('owner'));
    expect(segmentForRoute(segs, '/dashboard')).toBe(0);
    expect(segmentForRoute(segs, '/settings')).toBe(1);
    expect(segmentForRoute(segs, '/catalog')).toBe(2);
    expect(segmentForRoute(segs, '/staff')).toBe(3);
    expect(segmentForRoute(segs, '/materials')).toBe(4);
    expect(segmentForRoute(segs, '/customers')).toBe(5);
    expect(segmentForRoute(segs, '/jobs/new')).toBe(6);
    expect(segmentForRoute(segs, '/board')).toBe(7);
    expect(segmentForRoute(segs, '/agenda')).toBe(8);
    expect(segmentForRoute(segs, '/jobs')).toBe(9);
    expect(segmentForRoute(segs, '/payroll')).toBe(12);
    expect(segmentForRoute(segs, '/guide')).toBe(-1);
    const tech = journeySegments(FULL_JOURNEY, TOURS, viewer('tailor'));
    expect(segmentForRoute(tech, '/jobs')).toBe(4);
    expect(routeAt(tour('welcome'), stepsForDevice(tour('welcome'), true), 0)).toBe('/dashboard');
    expect(startStepForRoute(tour('reports'), stepsForDevice(tour('reports'), true), '/dashboard')).toBe(0);
  });

  it('tiếp tục từ chỗ dừng; màn không còn (đổi quyền) => từ đầu', () => {
    const segs = journeySegments(FULL_JOURNEY, TOURS, viewer('owner'));
    const r = (tourId: string, step: number) => ({ journeyId: FULL_JOURNEY.id, tourId, step, at: 1 });
    expect(resumePosition(segs, r('intake', 2), true, FULL_JOURNEY.id)).toEqual({ seg: 6, step: 2 });
    expect(resumePosition(segs, r('intake', 2), false, FULL_JOURNEY.id)).toEqual({ seg: 6, step: 2 });
    // bước đã lưu vượt quá số bước (nội dung đổi): sang màn kế
    expect(resumePosition(segs, r('board', 99), true, FULL_JOURNEY.id)).toEqual({ seg: 8, step: 0 });
    const tech = journeySegments(FULL_JOURNEY, TOURS, viewer('tailor'));
    expect(resumePosition(tech, r('materials', 1), true, FULL_JOURNEY.id)).toBeNull();
    expect(resumePosition(segs, r('materials', 1), true, 'khac')).toBeNull();
    expect(resumePosition(segs, null, true, FULL_JOURNEY.id)).toBeNull();
  });

  it('bộ đếm bước không tính bước bị bỏ qua', () => {
    // tour có một bước không tìm thấy phần tử (vd. nút Nhận đơn với thợ may) => "Bước 4/4"
    expect(stepCounter(5, new Set([4]), 3)).toEqual({ current: 4, total: 4 });
    expect(stepCounter(5, new Set(), 0)).toEqual({ current: 1, total: 5 });
    expect(stepCounter(2, new Set([1]), 0)).toEqual({ current: 1, total: 1 });
  });

  it('mỗi màn trong hành trình có tên ngắn (nút "Tiếp: <màn> →"), màn đầu và bước đầu có route', () => {
    for (const id of FULL_JOURNEY.tourIds) {
      expect(tour(id).screen, id).toBeTruthy();
      expect(tour(id).routes?.length, id).toBeGreaterThan(0);
      expect(tour(id).steps[0]!.route, id).toBeTruthy();
    }
  });
});

describe('Checklist người mới (tính từ dữ liệu thật)', () => {
  it('6 việc, chỉ chủ tiệm thấy', () => {
    expect(CHECKLIST.map((c) => c.id)).toEqual(['shop-info', 'catalog', 'tailors', 'first-job', 'first-delivery', 'payroll']);
    expect(ROLE_PERMISSIONS('owner')).toContain(CHECKLIST_PERM);
    for (const r of ['manager', 'cashier', 'tailor', 'storekeeper'] as const) expect(ROLE_PERMISSIONS(r), r).not.toContain(CHECKLIST_PERM);
  });

  it('việc có dữ kiện: chỉ xong theo dữ liệu, xem tour không tính', () => {
    const s = new OnbStorage('tailor', 'S', 'U', memKV());
    s.markSeen('intake');
    const rows = computeChecklist(CHECKLIST, { hasJob: false, shopInfo: undefined }, s.get());
    expect(rows.find((r) => r.id === 'first-job')!.done).toBe(false);
    const rows2 = computeChecklist(CHECKLIST, { shopInfo: true, hasService: true, hasTailor: true, hasJob: true, hasDelivered: true }, s.get());
    expect(rows2.filter((r) => r.done).map((r) => [r.id, r.source])).toEqual([
      ['shop-info', 'data'],
      ['catalog', 'data'],
      ['tailors', 'data'],
      ['first-job', 'data'],
      ['first-delivery', 'data'],
    ]);
  });

  it('việc không suy ra được từ dữ liệu: xong khi xem tour hoặc quan sát điều hướng', () => {
    const s = new OnbStorage('tailor', 'S', 'U', memKV());
    const get = () => computeChecklist(CHECKLIST, {}, s.get());
    expect(get().find((r) => r.id === 'payroll')!.done).toBe(false);
    s.recordEvent('visit:/payroll');
    expect(get().find((r) => r.id === 'payroll')).toMatchObject({ done: true, source: 'event' });
    const s2 = new OnbStorage('tailor', 'S', 'U2', memKV());
    s2.markSeen('payroll');
    expect(computeChecklist(CHECKLIST, {}, s2.get()).find((r) => r.id === 'payroll')).toMatchObject({ done: true, source: 'tour' });
    expect(checklistProgress(get())).toEqual({ done: 1, total: 6, complete: false });
  });

  it('hoàn thành đủ 6 việc', () => {
    const s = new OnbStorage('tailor', 'S', 'U', memKV());
    s.recordEvent('visit:/payroll');
    const rows = computeChecklist(CHECKLIST, { shopInfo: true, hasService: true, hasTailor: true, hasJob: true, hasDelivered: true }, s.get());
    expect(checklistProgress(rows).complete).toBe(true);
  });
});

describe("What's New theo số phiên bản", () => {
  const wn = (v: string): TourDef => ({ id: 'wn-' + v, title: '', summary: '', whatsNewVersion: v, steps: [] });
  const list = [wn('2.0.2'), wn('2.1.0'), wn('2.0.10')];
  it('so sánh phiên bản theo số', () => {
    expect(compareVersions('2.0.10', '2.0.9')).toBe(1);
    expect(compareVersions('2.0.2', '2.0.2')).toBe(0);
    expect(compareVersions('2.0', '2.0.1')).toBe(-1);
  });
  it('chỉ hiện sau khi cập nhật, một lần, lấy bản mới nhất trong khoảng', () => {
    expect(pendingWhatsNew(list, null, '2.0.2')).toBeNull(); // người dùng mới: không hiện
    expect(pendingWhatsNew(list, '2.0.2', '2.0.2')).toBeNull(); // chưa cập nhật
    expect(pendingWhatsNew(list, '2.0.1', '2.0.2')?.id).toBe('wn-2.0.2');
    expect(pendingWhatsNew(list, '2.0.1', '2.0.10')?.id).toBe('wn-2.0.10');
    expect(pendingWhatsNew(list, '2.0.1', '3.0.0')?.id).toBe('wn-2.1.0');
    expect(pendingWhatsNew(list, '2.1.0', '3.0.0')).toBeNull();
  });
  it('bản đầu tiên (0.1.x) chưa có tour Có gì mới; tour Có gì mới (nếu có) không vượt phiên bản trong package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as { version: string };
    if (compareVersions(pkg.version, '0.2.0') < 0) expect(TOURS.filter((t) => t.whatsNewVersion)).toEqual([]);
    for (const t of TOURS) if (t.whatsNewVersion) expect(compareVersions(t.whatsNewVersion, pkg.version), t.id).toBeLessThanOrEqual(0);
  });
});

describe('Nội dung tour', () => {
  it('mã tour không trùng, mỗi tour có bước, checklist trỏ tới tour có thật', () => {
    const ids = TOURS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of TOURS) expect(t.steps.length, t.id).toBeGreaterThan(0);
    for (const c of CHECKLIST) expect(ids, c.id).toContain(c.tourId);
  });

  it('mọi câu hiển thị đều có bản dịch tiếng Anh', () => {
    const texts = new Set<string>();
    for (const t of TOURS) {
      texts.add(t.title).add(t.summary);
      for (const s of t.steps) texts.add(s.title).add(s.body);
    }
    for (const c of CHECKLIST) texts.add(c.title);
    for (const j of JOURNEYS) texts.add(j.title).add(j.summary);
    for (const t of TOURS) if (t.screen) texts.add(t.screen);
    const missing = [...texts].filter((x) => EN[x] === undefined);
    expect(missing).toEqual([]);
  });

  it('mọi câu t()/ot() trong giao diện module có bản dịch', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const src = ['components.tsx', 'engine.ts'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    const keys = [...src.matchAll(/\bot\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]!.replace(/\\'/g, "'"));
    expect(keys.length).toBeGreaterThan(10);
    expect(keys.filter((k) => EN[k] === undefined)).toEqual([]);
  });
});

describe('Selector data-tour có trong giao diện', () => {
  // Kiểm tra tĩnh: mỗi tên data-tour mà tour dùng phải được gắn trong mã nguồn giao diện.
  // Kiểm tra trên màn hình thật (desktop + điện thoại): scripts/tour-e2e.ts (Playwright).
  const webSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx$/.test(e.name)) files.push(p);
    }
  };
  walk(webSrc);
  const declared = new Set<string>();
  // data-tour="x" trên phần tử, hoặc tour="x" trên <Card> (Card chuyển thành data-tour)
  for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:data-tour|\btour)="([^"]+)"/g)) declared.add(m[1]!);

  for (const t of TOURS) {
    it(`tour ${t.id}`, () => {
      const missing: string[] = [];
      for (const s of t.steps) {
        const names = s.target ? (Array.isArray(s.target) ? s.target : [s.target]) : [];
        if (names.length && !names.some((n) => declared.has(n))) missing.push(names.join(' | '));
        if (s.advanceWhen?.appear && !declared.has(s.advanceWhen.appear)) missing.push(s.advanceWhen.appear);
        for (const n of names) if (!declared.has(n)) expect.soft(declared.has(n), `data-tour="${n}" (tour ${t.id})`).toBe(true);
      }
      expect(missing).toEqual([]);
    });
  }
});
