// SPDX-License-Identifier: GPL-3.0-or-later
// Kiểm thử module Hướng dẫn trên ứng dụng đang chạy (Playwright, dùng Edge/Chrome có sẵn trên máy, không tải trình duyệt).
//  1) Kiểm tra selector: mở từng màn của từng tour, BÁO LỖI nếu phần tử data-tour của bước không có trên màn hình.
//  2) Chạy thật từng tour qua giao diện (trang Hướng dẫn > Xem, bấm Tiếp tới hết) và chụp ảnh từng bước.
//  3) Hành trình liền mạch: chạy trọn từ đầu (trang Hướng dẫn > Xem toàn bộ), kiểm tra thứ tự màn, nút "Tiếp: <màn> →",
//     "Trước" quay về màn trước; dừng giữa chừng rồi "Tiếp tục từ chỗ dừng"; bấm ❓ > "Từ màn này đến hết" ở màn giữa.
//  4) API của màn chậm 1,5 giây rồi bấm ❓: bước tùy chọn vẫn có, tổng "Bước x/y" không đổi.
//  5) Mở bản ghi thật giữa tour (đơn, khách): tổng "Bước x/y" không đổi khi bản ghi hiện ra.
// Chạy trên máy tính (1366x800) và điện thoại (390x844), Edge --lang=vi-VN, múi giờ Asia/Ho_Chi_Minh. Không ghi gì vào dữ liệu.
//
// Cách chạy (Node 26 chạy thẳng file .ts):
//   TL_E2E_URL=http://127.0.0.1:47926 TL_E2E_USER=chu TL_E2E_PASS=... \
//   [TL_E2E_USER2..6=... TL_E2E_PASS2..6=...: các vai trò khác] [TL_E2E_SHOTS=thu-muc-anh] [TL_E2E_BROWSER=msedge|chrome|<đường dẫn exe>] \
//   node scripts/tour-e2e.ts
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page, type Route } from 'playwright-core';
import { FULL_JOURNEY, TOURS } from '../apps/web/src/onboarding/tours/index.ts';
import { journeySegments, stepsForDevice, visibleTours } from '../apps/web/src/onboarding/registry.ts';

const BASE = (process.env.TL_E2E_URL ?? 'http://127.0.0.1:47926').replace(/\/$/, '');
const SHOTS = process.env.TL_E2E_SHOTS ?? '';
// TL_E2E_ONLY=4-5: chỉ chạy phần 4) API chậm và 5) mở bản ghi giữa tour
const ONLY_NEW = process.env.TL_E2E_ONLY === '4-5';
// Tài khoản thử: TL_E2E_USER/PASS, thêm TL_E2E_USER2..6/PASS2..6 để chạy đủ các vai trò
const accounts = ['', '2', '3', '4', '5', '6']
  .map((n) => ({ user: process.env[`TL_E2E_USER${n}`], pass: process.env[`TL_E2E_PASS${n}`] }))
  .filter((a): a is { user: string; pass: string } => !!a.user && !!a.pass);
if (!accounts.length) {
  console.error('Cần TL_E2E_USER và TL_E2E_PASS (tài khoản thử).');
  process.exit(2);
}

const VIEWPORTS = [
  { name: 'desktop', desktop: true, opts: { viewport: { width: 1366, height: 800 } } },
  { name: 'mobile', desktop: false, opts: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
];

const errors: string[] = [];
const warn: string[] = [];
const sel = (n: string) => `[data-tour="${n}"]`;

async function launch(): Promise<Browser> {
  const b = process.env.TL_E2E_BROWSER ?? 'msedge';
  const args = ['--lang=vi-VN'];
  if (b === 'msedge' || b === 'chrome') return chromium.launch({ channel: b, headless: true, args });
  return chromium.launch({ executablePath: b, headless: true, args });
}

async function visible(page: Page, names: string[], timeout: number): Promise<boolean> {
  const end = Date.now() + timeout;
  do {
    for (const n of names) {
      const loc = page.locator(sel(n));
      const c = await loc.count();
      for (let i = 0; i < c; i++) if (await loc.nth(i).isVisible()) return true;
    }
    await page.waitForTimeout(150);
  } while (Date.now() < end);
  return false;
}

async function login(ctx: BrowserContext, user: string, pass: string) {
  const r = await ctx.request.post(`${BASE}/api/v1/auth/login`, { data: { username: user, password: pass } });
  if (!r.ok()) throw new Error(`Đăng nhập ${user} lỗi ${r.status()}`);
  const me = await (await ctx.request.get(`${BASE}/api/v1/auth/me`)).json();
  // HOLO Tailor không có ca bán hàng; chỉ một tiệm nên mã tiệm của module là 'shop' (adapter.ts)
  return me as { id: string; role: string; username: string; permissions: string[] };
}

/** Đánh dấu đã xem tour Chào mừng + đang ở phiên bản hiện tại để không tự bật tour khi kiểm tra. */
async function quietOnboarding(ctx: BrowserContext, userId: string) {
  const key = `holo.onb.v1:tailor:shop:${userId}`;
  await ctx.addInitScript(
    ([k]) => {
      if (sessionStorage.getItem('e2e-init')) return;
      sessionStorage.setItem('e2e-init', '1');
      const v = JSON.parse(localStorage.getItem(k!) ?? '{}');
      v.seen = { ...(v.seen ?? {}), welcome: { at: 1, v: 1 }, 'journey-full': { at: 1, v: 1 } };
      v.lastVersion = '999.0.0';
      localStorage.setItem(k!, JSON.stringify(v));
    },
    [key],
  );
}

async function checkSelectors(page: Page, label: string, viewer: { role: string; permissions: string[] }, desktop: boolean) {
  for (const tour of visibleTours(TOURS, viewer)) {
    let route = tour.routes?.[0] ?? '/';
    await page.goto(BASE + route);
    for (const [i, s] of stepsForDevice(tour, desktop).entries()) {
      if (s.route && s.route !== route) {
        route = s.route;
        await page.goto(BASE + route);
      }
      if (!s.target) continue;
      const names = Array.isArray(s.target) ? s.target : [s.target];
      const ok = await visible(page, names, s.optional ? 1500 : 6000);
      const msg = `[${label}] tour "${tour.id}" bước ${i + 1}: không thấy ${names.map(sel).join(' | ')} trên ${route}`;
      if (!ok && !s.optional) errors.push(msg);
      else if (!ok) warn.push(msg + ' (bước có điều kiện, bỏ qua)');
    }
  }
}

/** Mở một bản ghi thật (đơn may, khách) rồi kiểm tra phần tử mà bước optional của tour chỉ vào. */
async function checkRecords(page: Page, label: string, viewer: { permissions: string[] }) {
  if (viewer.permissions.includes('job.view')) {
    await page.goto(BASE + '/jobs');
    const row = page.locator('[data-tour="jobs-list"] a[href^="/jobs/"]').first();
    if (await row.waitFor({ state: 'visible', timeout: 6000 }).then(() => true, () => false)) {
      await row.click();
      for (const n of ['job-money', 'job-tasks']) if (!(await visible(page, [n], 6000))) errors.push(`[${label}] mở đơn: không thấy ${sel(n)}`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-mo-don.png`) });
    } else warn.push(`[${label}] chưa có đơn nào để mở thử`);
  }
  if (viewer.permissions.includes('customer.manage')) {
    await page.goto(BASE + '/customers');
    const row = page.locator('[data-tour="customers-list"] tbody tr').first();
    if (await row.waitFor({ state: 'visible', timeout: 6000 }).then(() => true, () => false)) {
      await row.click();
      if (!(await visible(page, ['customer-measures'], 6000))) errors.push(`[${label}] mở khách: không thấy ${sel('customer-measures')}`);
    } else warn.push(`[${label}] chưa có khách nào để mở thử`);
  }
}

async function runTours(page: Page, label: string, viewer: { role: string; permissions: string[] }) {
  for (const tour of visibleTours(TOURS, viewer).filter((t) => !t.hidden)) {
    await page.goto(BASE + '/guide');
    const btn = page.locator(`[data-guide-tour="${tour.id}"] button`);
    await btn.waitFor({ state: 'visible', timeout: 8000 });
    await btn.click();
    let n = 0;
    for (; n < 20; n++) {
      const pop = page.locator('.driver-popover');
      try {
        await pop.waitFor({ state: 'visible', timeout: 8000 });
      } catch {
        if (n === 0) errors.push(`[${label}] tour "${tour.id}" không hiện popover`);
        break;
      }
      await page.waitForTimeout(450); // chờ hiệu ứng
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-${tour.id}-${String(n + 1).padStart(2, '0')}.png`) });
      const next = page.locator('.driver-popover-next-btn');
      const step = await pop.getAttribute('data-tour-step');
      const isLast = /^(Xong|Done)$/.test(((await next.textContent()) ?? '').trim());
      await next.click();
      if (isLast) {
        n++;
        break;
      }
      // chờ sang bước khác (hoặc tour kết thúc)
      await page.waitForFunction((prev) => document.querySelector('.driver-popover')?.getAttribute('data-tour-step') !== prev, step, { timeout: 10000 }).catch(() => {});
    }
    await page.waitForTimeout(300);
    if (await page.locator('.driver-popover').isVisible()) errors.push(`[${label}] tour "${tour.id}" chưa đóng sau bước cuối`);
    if (await page.locator('.driver-overlay').isVisible().catch(() => false)) errors.push(`[${label}] tour "${tour.id}" còn lớp phủ sau khi xong`);
    console.log(`  ${label} ${tour.id}: ${n} bước`);
  }
  // Đã xem => trang Hướng dẫn hiện "Xem lại"
  await page.goto(BASE + '/guide');
  const seen = await page
    .locator('[data-guide-tour] button', { hasText: /Xem lại|Replay/ })
    .first()
    .waitFor({ state: 'visible', timeout: 8000 })
    .then(() => true, () => false);
  if (!seen) errors.push(`[${label}] trang Hướng dẫn không có tour nào ở trạng thái đã xem`);
}

type Pop = { step: string; tour: string; screen: string; next: string; progress: string; prev: boolean };

async function readPop(page: Page, timeout = 10000): Promise<Pop | null> {
  const pop = page.locator('.driver-popover');
  try {
    await pop.waitFor({ state: 'visible', timeout });
  } catch {
    return null;
  }
  await page.waitForTimeout(450);
  return pop.evaluate((el) => {
    const step = el.getAttribute('data-tour-step') ?? '';
    const prev = el.querySelector<HTMLElement>('.driver-popover-prev-btn');
    return {
      step,
      tour: step.split(':')[0]!,
      screen: el.getAttribute('data-tour-screen') ?? '',
      next: (el.querySelector('.driver-popover-next-btn')?.textContent ?? '').trim(),
      progress: (el.querySelector('.driver-popover-progress-text')?.textContent ?? '').trim(),
      prev: !!prev && prev.style.display !== 'none' && prev.offsetParent !== null,
    };
  });
}

async function clickAndWaitChange(page: Page, btn: string, prev: string) {
  await page.locator(btn).click({ timeout: 10000 }).catch(() => errors.push(`không bấm được ${btn} ở bước ${prev}`));
  await page.waitForFunction((p) => document.querySelector('.driver-popover')?.getAttribute('data-tour-step') !== p, prev, { timeout: 15000 }).catch(() => {});
}

const isDone = (t: string) => /^(Xong|Done)$/.test(t);
const isNextScreen = (t: string) => /^(Tiếp|Next): .+ →$/.test(t);

/** Bấm Tiếp tới hết hành trình, kiểm tra thứ tự màn + nút chuyển màn; trả về danh sách màn đã đi qua. */
async function driveJourney(page: Page, label: string, tag: string, expected: string[], total = expected.length): Promise<string[]> {
  const visited: string[] = [];
  let shot = 0;
  for (let n = 0; n < 80; n++) {
    const p = await readPop(page);
    if (!p) {
      errors.push(`[${label}] ${tag}: popover biến mất giữa chừng (sau ${visited.join(' → ')})`);
      return visited;
    }
    if (visited.at(-1) !== p.tour) {
      visited.push(p.tour);
      // số màn đánh theo cả hành trình (chạy từ màn giữa vẫn là "Màn 4/6")
      const want = `${total - expected.length + visited.length}/${total}`;
      if (p.screen !== want) errors.push(`[${label}] ${tag}: data-tour-screen="${p.screen}", mong "${want}"`);
      if (!/(Màn|Screen) \d+\/\d+ · (Bước|Step) 1\//.test(p.progress)) errors.push(`[${label}] ${tag}: bước đầu màn ${p.tour} có bộ đếm "${p.progress}"`);
      if (SHOTS && shot < 40) await page.screenshot({ path: path.join(SHOTS, `${label}-${tag}-${String(++shot).padStart(2, '0')}-${p.tour}-dau.png`) });
    }
    const m = /(?:Bước|Step) (\d+)\/(\d+)/.exec(p.progress);
    if (m && Number(m[1]) > Number(m[2])) errors.push(`[${label}] ${tag}: bộ đếm sai "${p.progress}"`);
    if (isDone(p.next)) {
      await page.locator('.driver-popover-next-btn').click();
      break;
    }
    if (isNextScreen(p.next) && SHOTS && shot < 40) await page.screenshot({ path: path.join(SHOTS, `${label}-${tag}-${String(++shot).padStart(2, '0')}-${p.tour}-chuyen-man.png`) });
    await clickAndWaitChange(page, '.driver-popover-next-btn', p.step);
  }
  await page.waitForTimeout(400);
  if (await page.locator('.driver-popover').isVisible()) errors.push(`[${label}] ${tag}: hành trình chưa đóng sau bước cuối`);
  if (visited.join(',') !== expected.join(',')) errors.push(`[${label}] ${tag}: thứ tự màn ${visited.join(' → ')} ≠ ${expected.join(' → ')}`);
  console.log(`  ${label} ${tag}: ${visited.join(' → ')}`);
  return visited;
}

async function runJourney(page: Page, label: string, viewer: { role: string; permissions: string[] }, desktop: boolean) {
  const segs = journeySegments(FULL_JOURNEY, TOURS, viewer).filter((t) => stepsForDevice(t, desktop).length);
  const ids = segs.map((t) => t.id);

  // 1) Từ đầu
  await page.goto(BASE + '/guide');
  await page.locator('[data-onb-journey="begin"]').click();
  await driveJourney(page, label, 'hanh-trinh', ids);

  // 2) "Trước" ở bước đầu màn 2 quay về bước cuối màn 1; dừng ở màn 2 rồi tiếp tục từ chỗ dừng
  if (ids.length >= 2) {
    await page.goto(BASE + '/guide');
    await page.locator('[data-onb-journey="begin"]').click();
    let p = await readPop(page);
    for (let n = 0; p && p.tour === ids[0] && n < 30; n++) {
      await clickAndWaitChange(page, '.driver-popover-next-btn', p.step);
      p = await readPop(page);
    }
    if (!p || p.tour !== ids[1]) errors.push(`[${label}] không sang được màn 2 (${ids[1]})`);
    else {
      if (!p.prev) errors.push(`[${label}] bước đầu màn 2 không có nút Trước`);
      else {
        await clickAndWaitChange(page, '.driver-popover-prev-btn', p.step);
        const back = await readPop(page);
        if (back?.tour !== ids[0] || !isNextScreen(back.next)) errors.push(`[${label}] "Trước" ở màn 2 không về bước cuối màn 1 (được ${back?.step}, nút "${back?.next}")`);
        else await clickAndWaitChange(page, '.driver-popover-next-btn', back.step);
        p = await readPop(page);
      }
      const at = p?.step;
      await page.locator('.holo-tour-skip').click();
      await page.waitForTimeout(400);
      if (await page.locator('.driver-popover').isVisible()) errors.push(`[${label}] "Bỏ qua" không dừng hành trình`);
      await page.goto(BASE + '/guide');
      const resume = page.locator('[data-onb-journey="resume"]');
      if (!(await resume.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false))) errors.push(`[${label}] không có nút "Tiếp tục từ chỗ dừng"`);
      else {
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-tiep-tuc-trang-huong-dan.png`) });
        await resume.click();
        const r = await readPop(page);
        if (r?.step !== at) errors.push(`[${label}] tiếp tục từ chỗ dừng mở "${r?.step}", mong "${at}"`);
        else console.log(`  ${label} tiếp tục từ chỗ dừng: ${at}`);
        await page.locator('.driver-popover-close-btn').click();
      }
    }
  }

  // 3) ❓ ở màn giữa > "Từ màn này đến hết"
  const mid = segs[Math.min(ids.length - 1, Math.max(1, Math.floor(ids.length / 2)))]!;
  await page.goto(BASE + (mid.routes?.[0] ?? '/'));
  const help = page.locator('[data-tour="onb-help"]:visible').first();
  await help.waitFor({ state: 'visible', timeout: 8000 }).catch(() => errors.push(`[${label}] không thấy nút ❓ trên ${mid.routes?.[0]}`));
  await help.click();
  const fromHere = page.locator('[data-onb-help="from-here"]');
  if (!(await fromHere.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false))) errors.push(`[${label}] nút ❓ không mở menu "Từ màn này đến hết"`);
  else {
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-nut-hoi-menu.png`) });
    await fromHere.click();
    await driveJourney(page, label, `tu-man-${mid.id}`, ids.slice(ids.indexOf(mid.id)), ids.length);
  }
}

/** Đi hết một tour, trả về các bước đã qua và các tổng "Bước x/y" đã thấy. */
async function walkTour(page: Page, first: Pop | null, onStep?: (p: Pop) => Promise<Pop | null | void>): Promise<{ steps: string[]; totals: Set<string> }> {
  const steps: string[] = [];
  const totals = new Set<string>();
  let p = first;
  for (let n = 0; p && n < 20; n++) {
    steps.push(p.step);
    const m = /(?:Bước|Step) \d+\/(\d+)/.exec(p.progress);
    if (m) totals.add(m[1]!);
    const moved = onStep ? await onStep(p) : undefined;
    if (moved) {
      p = moved;
      continue;
    }
    if (isDone(p.next)) {
      await page.locator('.driver-popover-next-btn').click({ timeout: 5000 }).catch(() => errors.push(`tour dừng trước nút Xong ở bước ${p!.step} (${steps.join(', ')})`));
      break;
    }
    await clickAndWaitChange(page, '.driver-popover-next-btn', p.step);
    p = await readPop(page, 4000);
  }
  return { steps, totals };
}

async function startHelp(page: Page, route: string): Promise<Pop | null> {
  await page.goto(BASE + route);
  await page.locator('[data-tour="onb-help"]:visible').first().click();
  const only = page.locator('[data-onb-help="only-here"]');
  if (await only.waitFor({ state: 'visible', timeout: 2000 }).then(() => true, () => false)) await only.click();
  return readPop(page);
}

/** 4) API của màn chậm 1,5 giây, bấm ❓ ngay: bước tùy chọn vẫn có, tổng "Bước x/y" không đổi, "Xong" không hiện sớm. */
async function runSlow(page: Page, label: string, viewer: { role: string; permissions: string[] }, desktop: boolean) {
  const cases: { tour: string; targets: string[]; api: RegExp; route: string }[] = [
    { tour: 'welcome', targets: ['dash-status'], api: /\/api\/v1\/jobs\/counts(\?|$)/, route: '/dashboard' },
    { tour: 'reports', targets: ['reports-stats', 'reports-profit'], api: /\/api\/v1\/reports(\?|$)/, route: '/dashboard' },
    { tour: 'payroll', targets: ['payroll-table', 'payroll-tasks'], api: /\/api\/v1\/payroll(\?|$)/, route: '/payroll' },
  ];
  const slow = async (route: Route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue().catch(() => undefined);
  };
  for (const c of cases) {
    const tour = visibleTours(TOURS, viewer).find((t) => t.id === c.tour);
    if (!tour) continue;
    const steps = stepsForDevice(tour, desktop);
    await page.route(c.api, slow);
    let first: Pop | null;
    if (c.tour === 'reports') {
      // tour Báo cáo không có nút ❓ riêng ở Tổng quan: mở từ trang Hướng dẫn rồi tải chậm
      await page.goto(BASE + '/guide');
      await page.locator(`[data-guide-tour="${c.tour}"] button`).click();
      first = await readPop(page);
    } else first = await startHelp(page, c.route);
    const r = await walkTour(page, first);
    await page.unroute(c.api, slow);
    // Tài khoản không có dữ liệu ở màn này (vd. thủ kho chưa gắn nhân viên: Tiền công báo lỗi) thì bước dữ liệu vắng là đúng
    const apiOk = c.tour !== 'payroll' || (await page.request.get(`${BASE}/api/v1/payroll?from=2026-01-01&to=2026-01-31`)).ok();
    if (apiOk) for (const target of c.targets) {
      const idx = steps.findIndex((s) => s.target === target);
      if (idx >= 0 && !r.steps.includes(`${c.tour}:${idx}`)) errors.push(`[${label}] API chậm: tour ${c.tour} bỏ mất bước ${target} (${r.steps.join(', ')})`);
    }
    if (r.totals.size !== 1) errors.push(`[${label}] API chậm: tour ${c.tour} đổi tổng số bước ${[...r.totals].join(' → ')}`);
    console.log(`  ${label} api-cham ${c.tour}: ${r.steps.length} bước, tổng ${[...r.totals].join('/')}`);
  }
}

/** 5) Mở bản ghi thật giữa tour (bấm một đơn / một khách): tổng "Bước x/y" không đổi khi bản ghi hiện ra. */
async function runOpenRecord(page: Page, label: string, viewer: { role: string; permissions: string[] }) {
  const cases = [
    { tour: 'jobs', route: '/jobs', at: 'jobs:2', click: '[data-tour="jobs-list"] a[href^="/jobs/"]', expect: 'jobs:3' },
    { tour: 'customers', route: '/customers', at: 'customers:1', click: '[data-tour="customers-list"] tbody tr', expect: 'customers:2' },
  ];
  for (const c of cases) {
    if (!visibleTours(TOURS, viewer).some((t) => t.id === c.tour)) continue;
    let opened = false;
    const r = await walkTour(page, await startHelp(page, c.route), async (p) => {
      if (p.step !== c.at || opened) return;
      const row = page.locator(c.click).first();
      if (!(await row.isVisible().catch(() => false))) return;
      opened = true;
      await row.click({ force: true });
      await page.waitForFunction((x) => document.querySelector('.driver-popover')?.getAttribute('data-tour-step') !== x, p.step, { timeout: 8000 }).catch(() => {});
      const q = await readPop(page);
      if (q?.step !== c.expect) errors.push(`[${label}] mở bản ghi trong tour ${c.tour}: bước sau là "${q?.step}", mong "${c.expect}"`);
      return q;
    });
    if (!opened) {
      warn.push(`[${label}] tour ${c.tour}: không có bản ghi để mở thử`);
      continue;
    }
    if (r.totals.size !== 1) errors.push(`[${label}] mở bản ghi trong tour ${c.tour}: tổng số bước đổi ${[...r.totals].join(' → ')}`);
    console.log(`  ${label} mo-ban-ghi ${c.tour}: ${r.steps.join(' → ')}, tổng ${[...r.totals].join('/')}`);
  }
}

const browser = await launch();
try {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  for (const acc of accounts) {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ ...vp.opts, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
      const me = await login(ctx, acc.user, acc.pass);
      await quietOnboarding(ctx, me.id);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`[${acc.user}-${vp.name}] lỗi trang: ${e.message}`));
      const label = `${me.role}-${vp.name}`;
      console.log(`Kiểm tra ${label}`);
      if (!ONLY_NEW) {
        await checkSelectors(page, label, me, vp.desktop);
        await checkRecords(page, label, me);
        await runTours(page, label, me);
        await runJourney(page, label, me, vp.desktop);
      }
      await runSlow(page, label, me, vp.desktop);
      await runOpenRecord(page, label, me);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
for (const w of warn) console.log('  lưu ý:', w);
if (errors.length) {
  console.error(`\n${errors.length} lỗi:\n` + errors.map((e) => '  ✗ ' + e).join('\n'));
  process.exit(1);
}
console.log('\nTất cả selector data-tour có trên màn hình; mọi tour và hành trình chạy hết.');
