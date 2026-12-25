// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo theo khoảng ngày (ngày, tuần, tháng) và xuất Excel cho báo cáo, bảng tiền công.
import ExcelJS from 'exceljs';
import {
  JOB_KINDS,
  JOB_KIND_LABELS,
  JOB_STATUS_LABELS,
  PAY_METHODS,
  PAY_METHOD_LABELS,
  STAGE_LABELS,
  WORK_STATUSES,
  r2,
  translate,
  type JobKind,
  type JobListItemDto,
  type JobStatus,
  type Lang,
  type PayMethod,
  type ReportDto,
  type Stage,
} from '@tailor/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { requirePerm } from './perm.ts';
import { payroll } from './payroll.ts';
import { statusCounts } from './jobs.ts';
import { getShop, shopDay, shopTime } from './shop.ts';

export function report(ctx: AppContext, actor: Actor, from: string, to: string): ReportDto {
  requirePerm(actor, 'report.view');
  const q = (sql: string, ...p: (string | number)[]) => ctx.db.all<Row>(sql, ...p);
  const one = (sql: string, ...p: (string | number)[]) => ctx.db.get<Row>(sql, ...p)!;
  // Doanh thu ghi nhận ngày trả hàng
  const done = "j.status = 'delivered' AND j.delivered_day >= ? AND j.delivered_day <= ?";
  const tot = one(`SELECT COUNT(*) AS n, COALESCE(SUM(j.due),0) AS revenue, COALESCE(SUM(j.discount),0) AS discount FROM jobs j WHERE ${done}`, from, to);
  const lines = one(
    `SELECT COALESCE(SUM(CASE WHEN l.kind <> 'material' THEN l.amount - l.discount_share ELSE 0 END),0) AS sewing,
      COALESCE(SUM(CASE WHEN l.kind = 'material' THEN l.amount - l.discount_share ELSE 0 END),0) AS material,
      COALESCE(SUM(l.cost),0) AS cost, COALESCE(SUM(CASE WHEN l.kind IN ('garment','alter') THEN l.qty ELSE 0 END),0) AS pieces
     FROM job_lines l JOIN jobs j ON j.id = l.job_id WHERE ${done} AND l.state = 'approved'`,
    from,
    to,
  );
  const byKind = Object.fromEntries(JOB_KINDS.map((k) => [k, { jobs: 0, revenue: 0 }])) as ReportDto['byKind'];
  for (const r of q(`SELECT j.kind, COUNT(*) AS n, SUM(j.due) AS rev FROM jobs j WHERE ${done} GROUP BY j.kind`, from, to)) byKind[r.kind as JobKind] = { jobs: r.n, revenue: r.rev };
  const received = one('SELECT COUNT(*) AS n FROM jobs WHERE day >= ? AND day <= ?', from, to).n as number;
  const cancelled = one("SELECT COUNT(*) AS n FROM jobs WHERE status = 'cancelled' AND day >= ? AND day <= ?", from, to).n as number;
  // Chỉ hoàn tiền lập SAU khi trả hàng mới giảm lãi: tiền thừa và cọc trả lại khi hủy (không có client_key) chưa từng là doanh thu
  const refunds = one(
    "SELECT COALESCE(SUM(p.amount),0) AS s FROM job_payments p JOIN jobs j ON j.id = p.job_id WHERE p.kind = 'refund' AND p.client_key IS NOT NULL AND j.status = 'delivered' AND p.created_at >= j.delivered_at AND p.day >= ? AND p.day <= ?",
    from,
    to,
  ).s as number;
  const byMethod = Object.fromEntries(PAY_METHODS.map((m) => [m, 0])) as Record<PayMethod, number>;
  for (const r of q("SELECT method, SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) AS s FROM job_payments WHERE day >= ? AND day <= ? GROUP BY method", from, to))
    byMethod[r.method as PayMethod] = r.s;
  const days = new Map<string, { day: string; received: number; delivered: number; revenue: number }>();
  const dayRow = (d: string) => days.get(d) ?? days.set(d, { day: d, received: 0, delivered: 0, revenue: 0 }).get(d)!;
  for (const r of q('SELECT day, COUNT(*) AS n FROM jobs WHERE day >= ? AND day <= ? GROUP BY day', from, to)) dayRow(r.day).received = r.n;
  for (const r of q(`SELECT j.delivered_day AS day, COUNT(*) AS n, SUM(j.due) AS rev FROM jobs j WHERE ${done} GROUP BY j.delivered_day`, from, to)) {
    dayRow(r.day).delivered = r.n;
    dayRow(r.day).revenue = r.rev;
  }
  const pay = payroll(ctx, actor, from, to);
  const byStaff = pay.rows
    .filter((r) => r.pieces || r.wage)
    .map((r) => {
      const mine = pay.tasks.filter((t) => t.staffId === r.staffId);
      const byStage: Partial<Record<Stage, number>> = {};
      for (const t of mine) byStage[t.stage] = (byStage[t.stage] ?? 0) + t.qty;
      return { staffId: r.staffId, name: r.name, pieces: r.pieces, wage: r.wage, rework: mine.filter((t) => t.rework).reduce((a, t) => a + t.qty, 0), byStage };
    })
    .sort((a, b) => b.wage - a.wage);
  const avg = one(`SELECT AVG(j.ready_at - j.created_at) AS ms FROM jobs j WHERE ${done} AND j.ready_at IS NOT NULL`, from, to).ms as number | null;
  const ontime = one(
    `SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN j.ready_at <= j.promised_at THEN 1 ELSE 0 END),0) AS ok FROM jobs j WHERE ${done} AND j.promised_at IS NOT NULL AND j.ready_at IS NOT NULL`,
    from,
    to,
  );
  const fit = one(
    `SELECT COUNT(*) AS n, COALESCE(SUM((SELECT COUNT(*) FROM job_fittings f WHERE f.job_id = j.id AND f.done_at IS NOT NULL)),0) AS f FROM jobs j WHERE ${done} AND j.kind = 'tailor'`,
    from,
    to,
  );
  const alterAfterFitting = one("SELECT COUNT(*) AS n FROM job_fittings f JOIN jobs j ON j.id = f.job_id WHERE f.result = 'alter' AND j.day >= ? AND j.day <= ?", from, to).n as number;
  const qcFailed = one(
    "SELECT COUNT(*) AS n FROM job_events e JOIN jobs j ON j.id = e.job_id WHERE e.kind = 'qc' AND json_extract(e.meta_json, '$.pass') = 0 AND j.day >= ? AND j.day <= ?",
    from,
    to,
  ).n as number;
  const topGarments = q(
    `SELECT l.name, SUM(l.qty) AS qty, SUM(l.amount - l.discount_share) AS amount FROM job_lines l JOIN jobs j ON j.id = l.job_id
     WHERE ${done} AND l.state = 'approved' AND l.kind IN ('garment','alter') GROUP BY l.name ORDER BY amount DESC LIMIT 20`,
    from,
    to,
  ).map((r) => ({ name: r.name as string, qty: r2(r.qty), amount: r.amount as number }));
  // Vải, phụ liệu đã dùng cho các đơn trả trong kỳ
  const fabricUsage = q(
    `SELECT m.name, m.unit, SUM(l.issued_qty) AS qty, SUM(l.cost) AS cost FROM job_lines l JOIN jobs j ON j.id = l.job_id JOIN materials m ON m.id = l.material_id
     WHERE ${done} AND l.kind = 'material' AND l.issued_qty > 0 GROUP BY m.id ORDER BY qty DESC LIMIT 20`,
    from,
    to,
  ).map((r) => ({ name: r.name as string, unit: r.unit as string, qty: r2(r.qty), cost: r.cost as number }));
  const lowStock = q('SELECT id, name, unit, stock, min_stock FROM materials WHERE active = 1 AND stock <= min_stock ORDER BY stock - min_stock, name LIMIT 30').map((r) => ({
    id: r.id as string,
    name: r.name as string,
    unit: r.unit as string,
    stock: r2(r.stock),
    minStock: r.min_stock as number,
  }));
  const orderProfit = q(
    `SELECT j.id, j.code, c.name AS customer, j.due AS revenue, COALESCE((SELECT SUM(cost) FROM job_lines l WHERE l.job_id = j.id),0) AS cost,
      COALESCE((SELECT SUM(amount) FROM job_tasks t WHERE t.job_id = j.id AND t.status = 'done'),0) AS wage
     FROM jobs j JOIN customers c ON c.id = j.customer_id WHERE ${done} ORDER BY j.delivered_at DESC LIMIT 200`,
    from,
    to,
  ).map((r) => ({ id: r.id as string, code: r.code as string, customer: r.customer as string, revenue: r.revenue as number, materialCost: r.cost as number, wage: r.wage as number, profit: r.revenue - r.cost - r.wage }));
  const work = WORK_STATUSES.map((s) => `'${s}'`).join(',');
  const overdue = q(
    `SELECT j.id, j.code, c.name AS customer, j.promised_at, j.status FROM jobs j JOIN customers c ON c.id = j.customer_id WHERE j.status IN (${work}) AND j.promised_at < ? ORDER BY j.promised_at LIMIT 50`,
    ctx.now(),
  ).map((r) => ({ id: r.id as string, code: r.code as string, customer: r.customer as string, promisedAt: r.promised_at as number, status: r.status as JobStatus }));
  const { overdue: _o, ...wip } = statusCounts(ctx);
  void _o;
  const cash = q('SELECT kind, category, SUM(amount) AS amount FROM cash_entries WHERE deleted_at IS NULL AND day >= ? AND day <= ? GROUP BY kind, category ORDER BY kind, amount DESC', from, to).map((r) => ({
    kind: r.kind as 'in' | 'out',
    category: r.category as string,
    amount: r.amount as number,
  }));
  const cashIn = cash.filter((c) => c.kind === 'in').reduce((a, c) => a + c.amount, 0);
  const cashOut = cash.filter((c) => c.kind === 'out').reduce((a, c) => a + c.amount, 0);
  const newCustomers = one('SELECT COUNT(*) AS n FROM customers c WHERE (SELECT MIN(j.day) FROM jobs j WHERE j.customer_id = c.id) BETWEEN ? AND ?', from, to).n as number;
  const grossProfit = tot.revenue - lines.cost - refunds;
  return {
    from,
    to,
    received,
    delivered: tot.n,
    cancelled,
    pieces: r2(lines.pieces),
    revenue: tot.revenue,
    byKind,
    sewingRevenue: lines.sewing,
    materialRevenue: lines.material,
    discount: tot.discount,
    materialCost: lines.cost,
    wages: pay.total.wage,
    grossProfit,
    refunds,
    byMethod,
    byDay: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    byStaff,
    avgLeadDays: avg ? Math.round(avg / 8_640_000) / 10 : 0,
    onTimeRate: ontime.n ? Math.round((ontime.ok * 1000) / ontime.n) / 1000 : null,
    avgFittings: fit.n ? Math.round((fit.f * 10) / fit.n) / 10 : 0,
    alterAfterFitting,
    qcFailed,
    topGarments,
    fabricUsage,
    lowStock,
    orderProfit,
    overdue,
    wip,
    cash,
    cashIn,
    cashOut,
    profit: grossProfit - pay.total.wage + cashIn - cashOut,
    newCustomers,
  };
}

// ---------- Excel
const MONEY = '#,##0';

function sheet(wb: ExcelJS.Workbook, name: string, title: string, head: string[], rows: (string | number)[][], moneyCols: number[]) {
  const ws = wb.addWorksheet(name.slice(0, 31));
  ws.addRow([title]).font = { bold: true, size: 13 };
  ws.addRow([]);
  const h = ws.addRow(head);
  h.font = { bold: true };
  h.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  });
  for (const r of rows) ws.addRow(r);
  ws.columns.forEach((c, i) => {
    c.width = i === 0 ? 24 : 15;
    if (moneyCols.includes(i)) c.numFmt = MONEY;
  });
  return ws;
}

export async function reportXlsx(ctx: AppContext, actor: Actor, from: string, to: string, lang: Lang): Promise<Buffer> {
  const r = report(ctx, actor, from, to);
  const tr = (s: string) => translate(lang, s);
  const shop = getShop(ctx).name;
  const range = `${shop} · ${from} → ${to}`;
  const wb = new ExcelJS.Workbook();
  sheet(
    wb,
    tr('Tổng quan'),
    `${tr('Báo cáo')} ${range}`,
    [tr('Chỉ tiêu'), tr('Giá trị')],
    [
      [tr('Đơn nhận'), r.received],
      [tr('Đơn đã trả'), r.delivered],
      [tr('Đơn đã hủy'), r.cancelled],
      [tr('Sản phẩm đã giao'), r.pieces],
      [tr('Doanh thu'), r.revenue],
      ...JOB_KINDS.map((k) => [tr(JOB_KIND_LABELS[k]), r.byKind[k].revenue] as [string, number]),
      [tr('Tiền may, sửa'), r.sewingRevenue],
      [tr('Tiền vải, phụ liệu'), r.materialRevenue],
      [tr('Giảm giá'), r.discount],
      [tr('Giá vốn vải, phụ liệu'), r.materialCost],
      [tr('Hoàn tiền'), r.refunds],
      [tr('Lãi gộp'), r.grossProfit],
      [tr('Tiền công thợ'), r.wages],
      ...PAY_METHODS.map((m) => [tr(PAY_METHOD_LABELS[m]), r.byMethod[m]] as [string, number]),
      [tr('Thu khác'), r.cashIn],
      [tr('Chi'), r.cashOut],
      [tr('Lãi lỗ'), r.profit],
      [tr('Số ngày làm trung bình'), r.avgLeadDays],
      [tr('Lần thử trung bình'), r.avgFittings],
      [tr('Sửa sau thử'), r.alterAfterFitting],
      [tr('Kiểm tra không đạt'), r.qcFailed],
      [tr('Khách mới'), r.newCustomers],
    ],
    [1],
  );
  sheet(wb, tr('Theo ngày'), range, [tr('Ngày'), tr('Đơn nhận'), tr('Đơn đã trả'), tr('Doanh thu')], r.byDay.map((d) => [d.day, d.received, d.delivered, d.revenue]), [3]);
  sheet(
    wb,
    tr('Theo thợ'),
    range,
    [tr('Thợ'), tr('Sản phẩm-công đoạn'), tr('Tiền công'), tr('Làm lại'), tr('Chi tiết')],
    r.byStaff.map((s) => [s.name, s.pieces, s.wage, s.rework, Object.entries(s.byStage).map(([k, v]) => `${tr(STAGE_LABELS[k as Stage])} ${v}`).join(', ')]),
    [2],
  );
  sheet(
    wb,
    tr('Lãi từng đơn'),
    range,
    [tr('Mã đơn'), tr('Khách'), tr('Doanh thu'), tr('Vải, phụ liệu'), tr('Tiền công'), tr('Lãi')],
    r.orderProfit.map((o) => [o.code, o.customer, o.revenue, o.materialCost, o.wage, o.profit]),
    [2, 3, 4, 5],
  );
  sheet(wb, tr('Sản phẩm'), range, [tr('Sản phẩm'), tr('Số lượng'), tr('Doanh thu')], r.topGarments.map((s) => [s.name, s.qty, s.amount]), [2]);
  sheet(wb, tr('Vải đã dùng'), range, [tr('Vải, phụ liệu'), tr('Đơn vị'), tr('Số lượng'), tr('Giá vốn')], r.fabricUsage.map((s) => [s.name, s.unit, s.qty, s.cost]), [3]);
  sheet(wb, tr('Tồn thấp'), range, [tr('Vải, phụ liệu'), tr('Tồn'), tr('Tồn tối thiểu')], r.lowStock.map((s) => [s.name, s.stock, s.minStock]), []);
  sheet(wb, tr('Thu chi'), range, [tr('Nhóm'), tr('Loại'), tr('Số tiền')], r.cash.map((c) => [c.category, tr(c.kind === 'in' ? 'Thu' : 'Chi'), c.amount]), [2]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Danh sách phiếu theo bộ lọc (xuất Excel). */
export async function jobsXlsx(ctx: AppContext, actor: Actor, list: JobListItemDto[], lang: Lang): Promise<Buffer> {
  requirePerm(actor, 'job.view');
  const tr = (x: string) => translate(lang, x);
  const wb = new ExcelJS.Workbook();
  const dt = (ms: number | null) => (ms ? shopTime(ctx, ms) : '');
  sheet(
    wb,
    tr('Đơn may'),
    `${tr('Đơn may')} ${getShop(ctx).name}`,
    [tr('Mã đơn'), tr('Ngày nhận'), tr('Loại'), tr('Khách'), tr('Số điện thoại'), tr('Đơn vị'), tr('Sản phẩm'), tr('Trạng thái'), tr('Hẹn thử'), tr('Hẹn trả'), tr('Phải trả'), tr('Đã trả')],
    list.map((j) => [
      j.code,
      shopDay(ctx, j.createdAt),
      tr(JOB_KIND_LABELS[j.kind]),
      j.customerName,
      j.customerPhone,
      j.organization,
      j.summary,
      tr(JOB_STATUS_LABELS[j.status]),
      dt(j.nextFittingAt),
      dt(j.promisedAt),
      j.due,
      j.paid,
    ]),
    [10, 11],
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function payrollXlsx(ctx: AppContext, actor: Actor, from: string, to: string, lang: Lang): Promise<Buffer> {
  const p = payroll(ctx, actor, from, to);
  const tr = (s: string) => translate(lang, s);
  const wb = new ExcelJS.Workbook();
  const head = [tr('Nhân viên'), tr('Sản phẩm-công đoạn'), tr('Tiền công'), tr('Thưởng'), tr('Lương cứng'), tr('Phạt'), tr('Tạm ứng'), tr('Còn nhận')];
  const line = (n: string, r: Omit<(typeof p.rows)[number], 'staffId' | 'name'>) => [n, r.pieces, r.wage, r.bonus, r.salary, r.penalty, r.advance, r.net];
  const ws = sheet(wb, tr('Tiền công'), `${tr('Bảng tiền công')} ${getShop(ctx).name} · ${from} → ${to}`, head, [...p.rows.map((r) => line(r.name, r)), line(tr('Tổng'), p.total)], [2, 3, 4, 5, 6, 7]);
  ws.lastRow!.font = { bold: true };
  sheet(
    wb,
    tr('Khoản điều chỉnh'),
    `${from} → ${to}`,
    [tr('Ngày'), tr('Nhân viên'), tr('Loại'), tr('Số tiền'), tr('Ghi chú')],
    p.items.map((i) => [i.day, i.staffName, tr({ bonus: 'Thưởng', penalty: 'Phạt', advance: 'Tạm ứng', salary: 'Lương cứng' }[i.kind]), i.amount, i.note]),
    [3],
  );
  const names = new Map(p.rows.map((r) => [r.staffId, r.name]));
  sheet(
    wb,
    tr('Công đoạn'),
    `${from} → ${to}`,
    [tr('Ngày'), tr('Thợ'), tr('Mã đơn'), tr('Sản phẩm'), tr('Công đoạn'), tr('Số lượng'), tr('Đơn giá'), tr('Thành tiền')],
    p.tasks.map((t) => [t.day, names.get(t.staffId) ?? '', t.jobCode, t.lineName, tr(STAGE_LABELS[t.stage]) + (t.rework ? ` (${tr('làm lại')})` : ''), t.qty, t.rate, t.amount]),
    [6, 7],
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}
