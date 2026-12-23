// SPDX-License-Identifier: GPL-3.0-or-later
// ĐƠN MAY nhiều trạng thái (docs/02-dac-ta.md mục 1–2): nhận đơn (số đo, mẫu, vải, cọc, hẹn thử, hẹn trả) → may theo
// công đoạn giao thợ → thử (lần 1, lần 2…) → sửa sau thử → kiểm tra chất lượng → chờ trả → giao từng món / trả hết.
// Mọi thay đổi ghi job_events (BR-07). Lõi lấy từ khuôn phiếu việc nhiều trạng thái.
import type { z } from 'zod';
import {
  JOB_FLOW,
  JOB_STATUS_LABELS,
  OPEN_STATUSES,
  STAGE_LABELS,
  WORK_STATUSES,
  dayOf,
  isMeasureKind,
  jobDue,
  lineAmount,
  r2,
  roleCan,
  splitDiscount,
  type ApproveInput,
  type DeliverInput,
  type DiscountInput,
  type ExtrasInput,
  type FittingInput,
  type FittingResultInput,
  type HandoverInput,
  type IssueInput,
  type JobCancelInput,
  type JobCreateInput,
  type JobCreateResultDto,
  type JobDto,
  type JobEditInput,
  type JobEventKind,
  type JobKind,
  type JobListItemDto,
  type JobListQuery,
  type JobStatus,
  type JobStatusInput,
  type LineInputT,
  type LineMeasureInput,
  type MeasureKind,
  type MeasureValuesT,
  type NoteInput,
  type PaymentInput,
  type PeopleInput,
  type PhotoInput,
  type QcInput,
  type RefundInput,
  type ReturnInput,
  type Stage,
  type StageRatesT,
  type TaskAddInput,
  type TaskAssignInput,
  type TaskDoneInput,
  type TaskUndoInput,
} from '@tailor/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, forbidden, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { getShop, shopDay } from './shop.ts';
import { assertOpen } from './payroll.ts';
import { latestMeasure, measureDto, writeMeasure } from './measures.ts';

const MAX_PHOTOS = 12;
const MAX_PHOTO_BYTES = 1_500_000;
const PIECE_KINDS = "('garment','alter')";

// ---------- tiện ích
function load(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM jobs WHERE id = ?', id);
  if (!r) throw notFound('Đơn');
  return r;
}

/** BR-06: người dùng thao tác trên trạng thái cũ (máy khác vừa đổi) thì báo xung đột, không ghi đè. */
function expectStatus(job: Row, from: JobStatus): void {
  if (job.status !== from) throw conflict('STALE', `Đơn đang ở trạng thái ${JOB_STATUS_LABELS[job.status as JobStatus]}, tải lại để xem`);
}
function assertNotFinal(job: Row): void {
  if (job.status === 'delivered') throw conflict('DELIVERED', 'Đơn đã trả hàng, điều chỉnh bằng chứng từ hoàn tiền');
  if (job.status === 'cancelled') throw conflict('CANCELLED', 'Đơn đã hủy');
}
function requireAny(actor: Actor, ...ps: Parameters<typeof roleCan>[1][]): void {
  if (!ps.some((p) => roleCan(actor.role, p))) throw forbidden();
}

function event(ctx: AppContext, actor: Actor, jobId: string, kind: JobEventKind, from: string | null, to: string | null, note = '', meta?: unknown): void {
  ctx.db.run(
    'INSERT INTO job_events(id, job_id, kind, from_status, to_status, note, meta_json, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    uuidv7(),
    jobId,
    kind,
    from,
    to,
    note,
    meta === undefined ? null : JSON.stringify(meta),
    actor.userId,
    ctx.now(),
  );
}

function setStatus(ctx: AppContext, actor: Actor, job: Row, to: JobStatus, kind: JobEventKind, note = '', meta?: unknown): void {
  const now = ctx.now();
  ctx.db.run(
    "UPDATE jobs SET status = ?, status_at = ?, ready_at = CASE WHEN ? = 'ready' THEN ? ELSE ready_at END, updated_by = ?, updated_at = ? WHERE id = ?",
    to,
    now,
    to,
    now,
    actor.userId,
    now,
    job.id,
  );
  event(ctx, actor, job.id, kind, job.status, to, note, meta);
  job.status = to;
}

function money(ctx: AppContext, jobId: string) {
  const s = ctx.db.get<Row>(
    `SELECT
      COALESCE((SELECT SUM(amount) FROM job_lines WHERE job_id = ? AND state = 'approved'), 0) AS approved,
      COALESCE((SELECT SUM(amount) FROM job_lines WHERE job_id = ? AND state = 'pending'), 0) AS pending,
      COALESCE((SELECT SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) FROM job_payments WHERE job_id = ?), 0) AS paid,
      COALESCE((SELECT SUM(cost) FROM job_lines WHERE job_id = ?), 0) AS cost,
      COALESCE((SELECT SUM(amount) FROM job_tasks WHERE job_id = ? AND status = 'done'), 0) AS labor`,
    jobId,
    jobId,
    jobId,
    jobId,
    jobId,
  )!;
  return { approved: s.approved as number, pending: s.pending as number, paid: s.paid as number, cost: s.cost as number, labor: s.labor as number };
}

function dueOf(ctx: AppContext, job: Row): number {
  if (job.status === 'delivered') return job.due as number;
  if (job.status === 'cancelled') return 0;
  return jobDue(money(ctx, job.id).approved, job.discount);
}

function tailorStaff(ctx: AppContext, id: string): Row {
  const s = ctx.db.get<Row>('SELECT * FROM staff WHERE id = ?', id);
  if (!s) throw notFound('Thợ may');
  if (!s.is_tech || !s.active) throw badRequest(`${s.name} không phải thợ may đang làm`);
  return s;
}
const myStaffId = (ctx: AppContext, actor: Actor) => (ctx.db.get<Row>('SELECT id FROM staff WHERE user_id = ?', actor.userId)?.id as string) ?? null;

/** BR-02: mã đơn theo ngày của tiệm DM-yyMMdd-NNN. */
function nextCode(ctx: AppContext, day: string): string {
  const prefix = `DM-${day.slice(2, 4)}${day.slice(5, 7)}${day.slice(8, 10)}-`;
  const last = ctx.db.get<Row>('SELECT code FROM jobs WHERE code LIKE ? ORDER BY code DESC LIMIT 1', prefix + '%');
  const n = last ? Number(String(last.code).slice(prefix.length)) + 1 : 1;
  return prefix + String(n).padStart(3, '0');
}

const LIST_SQL = `SELECT j.*, c.name AS c_name, c.phone AS c_phone,
  COALESCE((SELECT SUM(amount) FROM job_lines l WHERE l.job_id = j.id AND l.state = 'approved'), 0) AS approved_sum,
  (SELECT COUNT(*) FROM job_lines l WHERE l.job_id = j.id AND l.state = 'pending') AS pending_n,
  COALESCE((SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END) FROM job_payments p WHERE p.job_id = j.id), 0) AS paid_sum,
  (SELECT COUNT(*) FROM job_tasks t WHERE t.job_id = j.id) AS tasks_n,
  (SELECT COUNT(*) FROM job_tasks t WHERE t.job_id = j.id AND t.status = 'done') AS tasks_done,
  (SELECT MIN(f.scheduled_at) FROM job_fittings f WHERE f.job_id = j.id AND f.done_at IS NULL) AS next_fitting,
  (SELECT GROUP_CONCAT(x, ', ') FROM (SELECT l.name || ' × ' || CAST(l.qty AS INTEGER) AS x FROM job_lines l WHERE l.job_id = j.id AND l.kind IN ${PIECE_KINDS} AND l.state <> 'declined' ORDER BY l.sort)) AS summary,
  COALESCE((SELECT SUM(l.qty) FROM job_lines l WHERE l.job_id = j.id AND l.kind IN ${PIECE_KINDS} AND l.state = 'approved'), 0) AS pieces
  FROM jobs j JOIN customers c ON c.id = j.customer_id`;

function listItem(ctx: AppContext, r: Row): JobListItemDto {
  const due = r.status === 'delivered' ? r.due : r.status === 'cancelled' ? 0 : jobDue(r.approved_sum, r.discount);
  const now = ctx.now();
  const open = OPEN_STATUSES.includes(r.status);
  return {
    id: r.id,
    code: r.code,
    kind: r.kind,
    status: r.status,
    customerName: r.c_name,
    customerPhone: r.c_phone,
    organization: r.organization,
    summary: r.summary ?? '',
    pieces: r.pieces,
    promisedAt: r.promised_at ?? null,
    nextFittingAt: open ? (r.next_fitting ?? null) : null,
    // BR-15: quá hẹn trả mà hàng chưa xong
    overdue: !!r.promised_at && r.promised_at < now && WORK_STATUSES.includes(r.status),
    fittingOverdue: open && !!r.next_fitting && r.next_fitting < now,
    tasksDone: r.tasks_done,
    tasksTotal: r.tasks_n,
    hasPending: r.pending_n > 0,
    due,
    paid: r.paid_sum,
    createdAt: r.created_at,
    statusAt: r.status_at,
    deliveredAt: r.delivered_at ?? null,
  };
}

function userNames(ctx: AppContext): Map<string, string> {
  return new Map(ctx.db.all<Row>('SELECT id, full_name FROM users').map((u) => [u.id as string, u.full_name as string]));
}

export function jobDto(ctx: AppContext, id: string): JobDto {
  const r = ctx.db.get<Row>(`${LIST_SQL} WHERE j.id = ?`, id);
  if (!r) throw notFound('Đơn');
  const base = listItem(ctx, r);
  const users = userNames(ctx);
  const uname = (u: string | null) => (u ? (users.get(u) ?? null) : null);
  const staffNames = new Map(ctx.db.all<Row>('SELECT id, name FROM staff').map((s) => [s.id as string, s.name as string]));
  const m = money(ctx, id);
  const lines = ctx.db.all<Row>('SELECT * FROM job_lines WHERE job_id = ? ORDER BY round, sort, created_at', id);
  const lineName = new Map(lines.map((l) => [l.id as string, l.name as string]));
  const setIds = [...new Set(lines.map((l) => l.measure_set_id as string | null).filter((x): x is string => !!x))];
  const sets = setIds.map((s) => ctx.db.get<Row>('SELECT * FROM measure_sets WHERE id = ?', s)!).filter(Boolean);
  const version = new Map(sets.map((s) => [s.id as string, s.version as number]));
  return {
    ...base,
    day: r.day,
    customerId: r.customer_id,
    request: r.request,
    intakeNote: r.intake_note,
    discount: r.discount,
    discountReason: r.discount_reason,
    approvedAmount: m.approved,
    pendingAmount: m.pending,
    balance: base.due - m.paid,
    materialCost: m.cost,
    laborCost: m.labor,
    profit: base.due - m.cost - m.labor,
    receiverName: r.receiver_name,
    receiverPhone: r.receiver_phone,
    cancelReason: r.cancel_reason ?? null,
    createdBy: uname(r.created_by),
    lines: lines.map((l) => ({
      id: l.id,
      kind: l.kind,
      serviceId: l.service_id ?? null,
      materialId: l.material_id ?? null,
      name: l.name,
      style: l.style,
      garmentType: l.garment_type,
      qty: r2(l.qty),
      price: l.price,
      amount: l.amount,
      state: l.state,
      round: l.round,
      fabricSource: l.fabric_source,
      fabricNote: l.fabric_note,
      fabricMeters: l.fabric_meters,
      forLineId: l.for_line_id ?? null,
      measureSetId: l.measure_set_id ?? null,
      measureVersion: l.measure_set_id ? (version.get(l.measure_set_id) ?? null) : null,
      issuedQty: r2(l.issued_qty),
      cost: l.cost,
      deliveredQty: l.delivered_qty,
      decidedAt: l.decided_at ?? null,
    })),
    tasks: ctx.db.all<Row>('SELECT * FROM job_tasks WHERE job_id = ? ORDER BY created_at, id', id).map((t) => ({
      id: t.id,
      lineId: t.line_id,
      lineName: lineName.get(t.line_id) ?? '',
      stage: t.stage,
      qty: t.qty,
      rate: t.rate,
      amount: t.status === 'done' ? t.amount : t.rate * t.qty,
      staffId: t.staff_id ?? null,
      staffName: t.staff_id ? (staffNames.get(t.staff_id) ?? '') : '',
      status: t.status,
      rework: !!t.rework,
      note: t.note,
      doneAt: t.done_at ?? null,
      doneDay: t.done_day ?? null,
    })),
    fittings: ctx.db.all<Row>('SELECT * FROM job_fittings WHERE job_id = ? ORDER BY no', id).map((f) => ({
      id: f.id,
      no: f.no,
      scheduledAt: f.scheduled_at,
      doneAt: f.done_at ?? null,
      result: f.result ?? null,
      note: f.note,
      by: uname(f.done_by ?? f.created_by),
    })),
    people: ctx.db.all<Row>('SELECT * FROM job_people WHERE job_id = ? ORDER BY line_id, sort', id).map((p) => ({
      id: p.id,
      lineId: p.line_id,
      name: p.name,
      size: p.size,
      note: p.note,
      deliveredAt: p.delivered_at ?? null,
    })),
    payments: ctx.db.all<Row>('SELECT * FROM job_payments WHERE job_id = ? ORDER BY created_at', id).map((p) => ({
      id: p.id,
      kind: p.kind,
      method: p.method,
      amount: p.amount,
      note: p.note,
      day: p.day,
      by: uname(p.created_by),
      at: p.created_at,
    })),
    events: ctx.db.all<Row>('SELECT * FROM job_events WHERE job_id = ? ORDER BY created_at, id', id).map((e) => ({
      id: e.id,
      kind: e.kind,
      fromStatus: e.from_status ?? null,
      toStatus: e.to_status ?? null,
      note: e.note,
      by: uname(e.created_by),
      at: e.created_at,
    })),
    photos: ctx.db.all<Row>('SELECT id, kind, caption, created_at FROM job_photos WHERE job_id = ? ORDER BY created_at', id).map((p) => ({ id: p.id, kind: p.kind, caption: p.caption, at: p.created_at })),
    measures: sets.map((s) => measureDto(ctx, s)),
  };
}

export function getJob(ctx: AppContext, actor: Actor, id: string): JobDto {
  requirePerm(actor, 'job.view');
  return jobDto(ctx, id);
}

// ---------- danh sách, tìm kiếm, lọc
export function listJobs(ctx: AppContext, actor: Actor, q: z.infer<typeof JobListQuery>): JobListItemDto[] {
  requirePerm(actor, 'job.view');
  const where: string[] = [];
  const params: (string | number)[] = [];
  const open = OPEN_STATUSES.map((s) => `'${s}'`).join(',');
  const work = WORK_STATUSES.map((s) => `'${s}'`).join(',');
  let todayOnly = false;
  switch (q.filter) {
    case 'open':
      where.push(`j.status IN (${open})`);
      break;
    case 'mine':
      where.push(`j.status IN (${open})`, "EXISTS (SELECT 1 FROM job_tasks t WHERE t.job_id = j.id AND t.status = 'todo' AND t.staff_id = ?)");
      params.push(myStaffId(ctx, actor) ?? '-');
      break;
    case 'overdue':
      where.push(`j.status IN (${work})`, 'j.promised_at IS NOT NULL', 'j.promised_at < ?');
      params.push(ctx.now());
      break;
    case 'fitting_today':
      // Hẹn thử đến hết hôm nay (gồm hẹn đã qua chưa ghi kết quả), lọc theo ngày của tiệm bên dưới
      where.push(`j.status IN (${open})`, 'EXISTS (SELECT 1 FROM job_fittings f WHERE f.job_id = j.id AND f.done_at IS NULL AND f.scheduled_at < ?)');
      params.push(ctx.now() + 2 * 86_400_000);
      todayOnly = true;
      break;
    case 'ready':
      where.push("j.status = 'ready'");
      break;
    case 'pending':
      where.push(`j.status IN (${open})`, "EXISTS (SELECT 1 FROM job_lines l WHERE l.job_id = j.id AND l.state = 'pending')");
      break;
    case 'done':
      where.push("j.status = 'delivered'");
      break;
    case 'cancelled':
      where.push("j.status = 'cancelled'");
      break;
    default:
      break;
  }
  if (q.status) {
    where.push('j.status = ?');
    params.push(q.status);
  }
  if (q.kind) {
    where.push('j.kind = ?');
    params.push(q.kind);
  }
  if (q.staff) {
    where.push('EXISTS (SELECT 1 FROM job_tasks t WHERE t.job_id = j.id AND t.staff_id = ?)');
    params.push(q.staff);
  }
  if (q.from) {
    where.push('j.day >= ?');
    params.push(q.from);
  }
  if (q.to) {
    where.push('j.day <= ?');
    params.push(q.to);
  }
  const s = q.q.trim();
  if (s) {
    const digits = s.replace(/\D/g, '');
    const like = `%${s}%`;
    const parts = [
      'j.code LIKE ? COLLATE NOCASE',
      'c.name LIKE ? COLLATE NOCASE',
      'j.organization LIKE ? COLLATE NOCASE',
      "EXISTS (SELECT 1 FROM job_lines l WHERE l.job_id = j.id AND l.name LIKE ? COLLATE NOCASE)",
      'EXISTS (SELECT 1 FROM job_people p WHERE p.job_id = j.id AND p.name LIKE ? COLLATE NOCASE)',
    ];
    params.push(like, like, like, like, like);
    if (digits.length >= 3) {
      parts.push('c.phone LIKE ?');
      params.push(`%${digits}%`);
    }
    where.push(`(${parts.join(' OR ')})`);
  }
  const order = q.filter === 'fitting_today' ? 'next_fitting' : q.filter === 'overdue' ? 'j.promised_at' : 'j.created_at DESC';
  const sql = `${LIST_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`;
  let list = ctx.db.all<Row>(sql, ...params, q.limit).map((r) => listItem(ctx, r));
  if (todayOnly) {
    const tz = getShop(ctx).timezone || undefined;
    const today = shopDay(ctx);
    list = list.filter((j) => j.nextFittingAt !== null && dayOf(j.nextFittingAt, tz) <= today);
  }
  return list;
}

/** Số đơn theo trạng thái (bảng việc, tổng quan). */
export function statusCounts(ctx: AppContext): Record<JobStatus, number> & { overdue: number } {
  const out: Record<string, number> = {};
  for (const r of ctx.db.all<Row>('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status')) out[r.status] = r.n;
  const work = WORK_STATUSES.map((s) => `'${s}'`).join(',');
  const overdue = ctx.db.get<Row>(`SELECT COUNT(*) AS n FROM jobs WHERE status IN (${work}) AND promised_at IS NOT NULL AND promised_at < ?`, ctx.now())!.n as number;
  return { received: 0, sewing: 0, fitting: 0, altering: 0, qc: 0, ready: 0, delivered: 0, cancelled: 0, ...out, overdue } as Record<JobStatus, number> & { overdue: number };
}

// ---------- khách
function resolveCustomer(ctx: AppContext, i: { customerId: string | null; customerName: string; customerPhone: string }): string {
  if (i.customerId) {
    if (!ctx.db.get('SELECT 1 FROM customers WHERE id = ?', i.customerId)) throw notFound('Khách hàng');
    return i.customerId;
  }
  if (!i.customerName && !i.customerPhone) throw badRequest('Nhập tên hoặc số điện thoại khách');
  if (i.customerPhone) {
    const ex = ctx.db.get<Row>('SELECT id, name FROM customers WHERE phone = ?', i.customerPhone);
    if (ex) {
      if (!ex.name && i.customerName) ctx.db.run('UPDATE customers SET name = ?, updated_at = ? WHERE id = ?', i.customerName, ctx.now(), ex.id);
      return ex.id as string;
    }
  }
  const id = uuidv7();
  ctx.db.run('INSERT INTO customers(id, name, phone, note, created_at, updated_at) VALUES (?,?,?,?,?,?)', id, i.customerName, i.customerPhone, '', ctx.now(), ctx.now());
  return id;
}

// ---------- dòng đơn (BR-08 đến BR-11)
interface PricedLine {
  input: LineInputT;
  kind: LineInputT['kind'];
  serviceId: string | null;
  materialId: string | null;
  name: string;
  garmentType: string;
  price: number;
  qty: number;
  amount: number;
  rates: StageRatesT | null;
  materialKind: string | null;
}

function priceLines(ctx: AppContext, actor: Actor, jobKind: JobKind, lines: LineInputT[]): PricedLine[] {
  const canPrice = roleCan(actor.role, 'job.price');
  return lines.map((l) => {
    let name = l.name;
    let catalogPrice: number | null = null;
    let garmentType = 'other';
    let rates: StageRatesT | null = null;
    let materialKind: string | null = null;
    if (l.kind === 'garment' || l.kind === 'alter') {
      if (!Number.isInteger(l.qty)) throw badRequest('Số lượng sản phẩm phải là số nguyên');
      if (jobKind === 'alter' && l.kind === 'garment') throw badRequest('Đơn sửa nhanh chỉ gồm hạng mục sửa');
      if (l.serviceId) {
        const sv = ctx.db.get<Row>('SELECT * FROM services WHERE id = ?', l.serviceId);
        if (!sv) throw notFound('Mẫu may');
        if (!sv.active) throw badRequest(`${sv.name} đã ngừng nhận`);
        if ((sv.kind === 'alter') !== (l.kind === 'alter')) throw badRequest(`${sv.name} không phải ${l.kind === 'alter' ? 'hạng mục sửa' : 'mẫu may đo'}`);
        name = l.name || sv.name;
        catalogPrice = sv.price;
        garmentType = sv.garment_type;
        rates = JSON.parse(sv.stage_rates_json || '{}') as StageRatesT;
      } else {
        if (!name) throw badRequest('Chọn mẫu từ bảng giá hoặc nhập tên sản phẩm');
        if (l.price === undefined) throw badRequest(`Nhập giá cho ${name}`);
      }
      if (l.kind === 'garment') {
        // BR-11: vải khách mang phải ghi mô tả; vải tiệm đi kèm dòng vải
        if (l.fabricSource === 'customer' && !l.fabricNote) throw badRequest(`Ghi mô tả vải khách mang cho ${name}`);
      }
    } else if (l.kind === 'material') {
      if (!l.materialId) throw badRequest('Chọn vải hoặc phụ liệu trong kho');
      const m = ctx.db.get<Row>('SELECT * FROM materials WHERE id = ?', l.materialId);
      if (!m) throw notFound('Vải, phụ liệu');
      if (!m.active) throw badRequest(`${m.name} đã ngừng dùng`);
      name = m.color ? `${m.name} (${m.color})` : m.name;
      catalogPrice = m.price;
      materialKind = m.kind;
    } else {
      if (!name) throw badRequest('Nhập nội dung phát sinh');
      if (l.price === undefined) throw badRequest(`Nhập giá cho ${name}`);
    }
    const price = l.price ?? catalogPrice ?? 0;
    if (catalogPrice !== null && price !== catalogPrice && !canPrice) throw forbidden('Bạn không có quyền sửa giá khác bảng giá');
    return {
      input: l,
      kind: l.kind,
      serviceId: l.kind === 'garment' || l.kind === 'alter' ? l.serviceId : null,
      materialId: l.kind === 'material' ? l.materialId : null,
      name,
      garmentType,
      price,
      qty: l.qty,
      amount: lineAmount(l.qty, price),
      rates,
      materialKind,
    };
  });
}

/** Ghi các dòng; vải tiệm gắn với sản phẩm (forLine theo thứ tự trong yêu cầu hoặc id dòng đã có). */
function insertLines(ctx: AppContext, actor: Actor, job: Row, priced: PricedLine[], state: 'approved' | 'pending', round: number): string[] {
  const now = ctx.now();
  const ids = priced.map(() => uuidv7());
  const sortBase = (ctx.db.get<Row>('SELECT COALESCE(MAX(sort), -1) AS s FROM job_lines WHERE job_id = ?', job.id)!.s as number) + 1;
  // BR-11: sản phẩm dùng vải tiệm phải có dòng vải gắn với nó
  priced.forEach((p, k) => {
    if (p.kind === 'garment' && p.input.fabricSource === 'shop' && !priced.some((x) => x.kind === 'material' && x.materialKind === 'fabric' && x.input.forLine === k))
      throw badRequest(`Chọn vải tiệm cho ${p.name}`);
  });
  priced.forEach((p, k) => {
    let forLine: string | null = null;
    if (p.kind === 'material' && p.input.forLine !== null && p.input.forLine !== undefined) {
      if (typeof p.input.forLine === 'number') {
        if (!priced[p.input.forLine] || priced[p.input.forLine]!.kind !== 'garment') throw badRequest('Dòng vải gắn với sản phẩm không hợp lệ');
        forLine = ids[p.input.forLine]!;
      } else {
        if (!ctx.db.get("SELECT 1 FROM job_lines WHERE id = ? AND job_id = ? AND kind = 'garment'", p.input.forLine, job.id)) throw notFound('Sản phẩm của dòng vải');
        forLine = p.input.forLine;
      }
    }
    let measureId: string | null = null;
    if (p.kind === 'garment' && isMeasureKind(p.garmentType)) measureId = (latestMeasure(ctx, job.customer_id, p.garmentType)?.id as string) ?? null;
    ctx.db.run(
      `INSERT INTO job_lines(id, job_id, kind, service_id, material_id, name, style, garment_type, qty, price, amount, state, round, fabric_source, fabric_note, fabric_meters,
        for_line_id, measure_set_id, decided_by, decided_at, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ids[k]!,
      job.id,
      p.kind,
      p.serviceId,
      p.materialId,
      p.name,
      p.input.style,
      p.garmentType,
      p.qty,
      p.price,
      p.amount,
      state,
      round,
      p.kind === 'garment' ? p.input.fabricSource : 'none',
      p.kind === 'garment' ? p.input.fabricNote : '',
      p.kind === 'garment' ? p.input.fabricMeters : 0,
      forLine,
      measureId,
      state === 'approved' ? actor.userId : null,
      state === 'approved' ? now : null,
      sortBase + k,
      now,
    );
    if (state === 'approved') createTasks(ctx, job.id, ids[k]!);
  });
  return ids;
}

/** Công đoạn theo bảng giá của mẫu, tạo khi dòng được duyệt (TC-01). */
function createTasks(ctx: AppContext, jobId: string, lineId: string): void {
  const l = ctx.db.get<Row>('SELECT * FROM job_lines WHERE id = ?', lineId)!;
  if (l.kind !== 'garment' && l.kind !== 'alter') return;
  const sv = l.service_id ? ctx.db.get<Row>('SELECT * FROM services WHERE id = ?', l.service_id) : null;
  const rates = sv ? (JSON.parse(sv.stage_rates_json || '{}') as Partial<StageRatesT>) : {};
  const stages = (Object.keys(STAGE_LABELS) as Stage[]).filter((s) => (rates[s] ?? 0) > 0);
  // Sản phẩm tự nhập (không có bảng giá): một công đoạn chung, đơn giá 0, chủ tiệm sửa đơn giá khi giao
  if (!stages.length) stages.push(l.kind === 'alter' ? 'alter' : 'sew');
  for (const s of stages)
    ctx.db.run(
      'INSERT INTO job_tasks(id, job_id, line_id, stage, qty, rate, amount, created_at) VALUES (?,?,?,?,?,?,0,?)',
      uuidv7(),
      jobId,
      lineId,
      s,
      Math.round(l.qty),
      rates[s] ?? 0,
      ctx.now(),
    );
}

function savePeople(ctx: AppContext, jobId: string, lineId: string, list: { id?: string | null; name: string; size: string; note: string }[]): void {
  list.forEach((p, k) =>
    ctx.db.run('INSERT INTO job_people(id, job_id, line_id, name, size, note, sort) VALUES (?,?,?,?,?,?,?)', p.id || uuidv7(), jobId, lineId, p.name, p.size.toUpperCase(), p.note, k),
  );
}

function addFitting(ctx: AppContext, actor: Actor, jobId: string, at: number, note = ''): number {
  const no = ((ctx.db.get<Row>('SELECT MAX(no) AS n FROM job_fittings WHERE job_id = ?', jobId)!.n as number) ?? 0) + 1;
  ctx.db.run('INSERT INTO job_fittings(id, job_id, no, scheduled_at, note, created_by, created_at) VALUES (?,?,?,?,?,?,?)', uuidv7(), jobId, no, at, note, actor.userId, ctx.now());
  return no;
}

// ---------- nhận đơn (BR-01 đến BR-05, BR-17)
export function createJob(ctx: AppContext, actor: Actor, i: z.infer<typeof JobCreateInput>): JobCreateResultDto {
  requirePerm(actor, 'job.create');
  // BR-03: bấm Lưu hai lần hoặc mạng gửi lại không tạo đơn thứ hai
  const dup = ctx.db.get<Row>('SELECT id FROM jobs WHERE client_key = ?', i.clientKey);
  if (dup) return { job: jobDto(ctx, dup.id), warnings: ['Đơn này đã được lưu trước đó'] };
  if (i.deposit && i.deposit.amount > 0) requirePerm(actor, 'job.deliver');
  if (i.kind === 'uniform' && !i.organization) throw badRequest('Nhập tên đơn vị đặt đồng phục');
  if (!i.lines.some((l) => l.kind === 'garment' || l.kind === 'alter')) throw badRequest('Thêm ít nhất một sản phẩm hoặc hạng mục');
  const priced = priceLines(ctx, actor, i.kind, i.lines);
  const total = priced.reduce((a, p) => a + p.amount, 0);
  if (i.discount > 0) {
    requirePerm(actor, 'job.price');
    if (!i.discountReason) throw badRequest('Nhập lý do giảm giá');
    if (i.discount > total) throw badRequest('Giảm giá lớn hơn tiền đơn');
  }
  const due = jobDue(total, i.discount);
  if (i.deposit && i.deposit.amount > due) throw badRequest('Tiền cọc lớn hơn tiền đơn');
  const warnings: string[] = [];
  const shop = getShop(ctx);
  const deposit = i.deposit?.amount ?? 0;
  if (i.kind !== 'alter' && shop.minDepositPct > 0 && deposit * 100 < due * shop.minDepositPct)
    warnings.push(`Tiền cọc thấp hơn mức tối thiểu ${shop.minDepositPct}% (${(Math.ceil((due * shop.minDepositPct) / 100)).toLocaleString('vi-VN')} đ)`);
  const id = uuidv7();
  const now = ctx.now();
  ctx.db.tx(() => {
    const customerId = resolveCustomer(ctx, i);
    const day = shopDay(ctx, now);
    ctx.db.run(
      `INSERT INTO jobs(id, code, day, kind, status, status_at, customer_id, organization, request, intake_note, promised_at, discount, discount_reason,
        client_key, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,'received',?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      nextCode(ctx, day),
      day,
      i.kind,
      now,
      customerId,
      i.organization,
      i.request,
      i.intakeNote,
      i.promisedAt,
      i.discount,
      i.discountReason,
      i.clientKey,
      actor.userId,
      now,
      actor.userId,
      now,
    );
    const job = load(ctx, id);
    const ids = insertLines(ctx, actor, job, priced, 'approved', 1);
    event(ctx, actor, id, 'create', null, 'received', i.request);
    // Thiếu số đo (may đo): cảnh báo để đo trước khi cắt
    if (i.kind === 'tailor')
      for (const p of priced)
        if (p.kind === 'garment' && isMeasureKind(p.garmentType) && !latestMeasure(ctx, customerId, p.garmentType)) warnings.push(`Khách chưa có số đo ${p.name}`);
    // BR-22: đồng phục theo danh sách người + cỡ
    for (const g of i.people) {
      const lineId = ids[g.line];
      if (!lineId || priced[g.line]!.kind !== 'garment') throw badRequest('Danh sách người mặc phải gắn với dòng sản phẩm');
      if (g.list.length > priced[g.line]!.qty) throw badRequest(`Danh sách ${g.list.length} người nhiều hơn số lượng ${priced[g.line]!.qty} của ${priced[g.line]!.name}`);
      savePeople(ctx, id, lineId, g.list);
      if (g.list.length < priced[g.line]!.qty) warnings.push(`${priced[g.line]!.name}: mới có ${g.list.length}/${priced[g.line]!.qty} người trong danh sách`);
    }
    if (i.fittingAt) {
      addFitting(ctx, actor, id, i.fittingAt);
      event(ctx, actor, id, 'fitting', null, null, 'Hẹn thử lần 1', { at: i.fittingAt });
    }
    if (deposit > 0) {
      ctx.db.run(
        "INSERT INTO job_payments(id, job_id, kind, method, amount, note, day, client_key, created_by, created_at) VALUES (?,?,'deposit',?,?,?,?,?,?,?)",
        uuidv7(),
        id,
        i.deposit!.method,
        deposit,
        'Cọc khi nhận đơn',
        day,
        `${i.clientKey}:dep`,
        actor.userId,
        now,
      );
      event(ctx, actor, id, 'payment', null, null, 'Cọc khi nhận đơn', { amount: deposit, method: i.deposit!.method });
    }
    if (i.discount > 0) ctx.audit(actor, 'job.discount', 'job', id, { before: 0, after: i.discount, reason: i.discountReason });
    ctx.audit(actor, 'job.create', 'job', id, { kind: i.kind, total, deposit });
  });
  ctx.notify('jobs');
  return { job: jobDto(ctx, id), warnings };
}

/** Sửa thông tin đơn (chưa trả), bắt buộc lý do, lưu bản trước khi sửa (kiểm soát chung). */
export function updateJob(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof JobEditInput>): JobDto {
  requirePerm(actor, 'job.create');
  const job = load(ctx, id);
  assertNotFinal(job);
  ctx.db.tx(() => {
    const customerId = resolveCustomer(ctx, i);
    const before = { customer_id: job.customer_id, organization: job.organization, request: job.request, intake_note: job.intake_note, promised_at: job.promised_at };
    ctx.db.run(
      'UPDATE jobs SET customer_id=?, organization=?, request=?, intake_note=?, promised_at=?, updated_by=?, updated_at=? WHERE id=?',
      customerId,
      i.organization,
      i.request,
      i.intakeNote,
      i.promisedAt,
      actor.userId,
      ctx.now(),
      id,
    );
    event(ctx, actor, id, 'edit', null, null, i.reason, { before });
    ctx.audit(actor, 'job.update', 'job', id, { reason: i.reason, before });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

// ---------- tiến độ (BR-06)
const todoTasks = (ctx: AppContext, id: string) => ctx.db.get<Row>("SELECT COUNT(*) AS n FROM job_tasks WHERE job_id = ? AND status = 'todo'", id)!.n as number;

export function changeStatus(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof JobStatusInput>): JobDto {
  requirePerm(actor, 'job.work');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    expectStatus(job, i.from);
    if (!JOB_FLOW[i.from].includes(i.to)) throw badRequest(`Không chuyển được từ ${JOB_STATUS_LABELS[i.from]} sang ${JOB_STATUS_LABELS[i.to]}`);
    if (i.to === 'qc' && todoTasks(ctx, id)) throw badRequest('Còn công đoạn chưa làm xong');
    if (i.to === 'fitting' && !ctx.db.get('SELECT 1 FROM job_fittings WHERE job_id = ? AND done_at IS NULL', id)) throw badRequest('Hẹn lịch thử trước');
    if (i.from === 'ready' && !i.note) throw badRequest('Nhập lý do mở lại để sửa');
    setStatus(ctx, actor, job, i.to, 'status', i.note);
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

// ---------- phát sinh, khách duyệt (BR-09), giảm giá (BR-21)
export function addExtras(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof ExtrasInput>): JobDto {
  requirePerm(actor, 'job.approve');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const priced = priceLines(ctx, actor, job.kind, i.lines);
    const round = (job.extra_round as number) + 1;
    ctx.db.run('UPDATE jobs SET extra_round = ?, updated_by = ?, updated_at = ? WHERE id = ?', round, actor.userId, ctx.now(), id);
    insertLines(ctx, actor, job, priced, 'pending', round);
    event(ctx, actor, id, 'extra', job.status, job.status, i.note || `Phát sinh lần ${round - 1}: ${priced.reduce((a, x) => a + x.amount, 0).toLocaleString('vi-VN')} đ`, { lines: priced.length });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

export function approve(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof ApproveInput>): JobDto {
  requirePerm(actor, 'job.approve');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const pending = ctx.db.all<Row>("SELECT id FROM job_lines WHERE job_id = ? AND state = 'pending'", id).map((r) => r.id as string);
    if (!pending.length) throw badRequest('Không có phát sinh chờ duyệt');
    const decided = new Set([...i.approve, ...i.decline]);
    if (i.approve.some((x) => i.decline.includes(x))) throw badRequest('Một hạng mục không thể vừa duyệt vừa từ chối');
    for (const x of decided) if (!pending.includes(x)) throw notFound('Hạng mục chờ duyệt');
    if (pending.some((x) => !decided.has(x))) throw badRequest('Ghi nhận duyệt hoặc từ chối cho mọi hạng mục');
    const now = ctx.now();
    for (const x of i.approve) {
      ctx.db.run("UPDATE job_lines SET state = 'approved', decided_by = ?, decided_at = ? WHERE id = ?", actor.userId, now, x);
      createTasks(ctx, id, x);
    }
    for (const x of i.decline) ctx.db.run("UPDATE job_lines SET state = 'declined', decided_by = ?, decided_at = ? WHERE id = ?", actor.userId, now, x);
    // Vải tiệm của sản phẩm bị từ chối cũng bị từ chối
    ctx.db.run(
      "UPDATE job_lines SET state = 'declined', decided_by = ?, decided_at = ? WHERE job_id = ? AND state = 'approved' AND for_line_id IN (SELECT id FROM job_lines WHERE job_id = ? AND state = 'declined') AND issued_qty = 0",
      actor.userId,
      now,
      id,
      id,
    );
    const m = money(ctx, id);
    if (job.discount > m.approved) ctx.db.run('UPDATE jobs SET discount = ? WHERE id = ?', m.approved, id);
    event(ctx, actor, id, 'approve', null, null, i.note || `Duyệt ${i.approve.length}, từ chối ${i.decline.length}`, { channel: i.channel, approved: i.approve.length, declined: i.decline.length });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

export function setDiscount(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof DiscountInput>): JobDto {
  requirePerm(actor, 'job.price');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    if (i.discount > 0 && !i.reason) throw badRequest('Nhập lý do giảm giá');
    if (i.discount > money(ctx, id).approved) throw badRequest('Giảm giá lớn hơn tiền đơn');
    ctx.db.run('UPDATE jobs SET discount = ?, discount_reason = ?, updated_by = ?, updated_at = ? WHERE id = ?', i.discount, i.reason, actor.userId, ctx.now(), id);
    event(ctx, actor, id, 'discount', null, null, i.reason, { before: job.discount, after: i.discount });
    ctx.audit(actor, 'job.discount', 'job', id, { before: job.discount, after: i.discount, reason: i.reason });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

/** Gắn phiên bản số đo khác cho sản phẩm (đo lại tại tiệm). */
export function setLineMeasure(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof LineMeasureInput>): JobDto {
  requirePerm(actor, 'measure.edit');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const line = ctx.db.get<Row>("SELECT * FROM job_lines WHERE id = ? AND job_id = ? AND kind = 'garment'", i.lineId, id);
    if (!line) throw notFound('Sản phẩm');
    if (i.measureSetId) {
      const s = ctx.db.get<Row>('SELECT * FROM measure_sets WHERE id = ?', i.measureSetId);
      if (!s || s.customer_id !== job.customer_id || s.kind !== line.garment_type) throw badRequest('Bộ số đo không thuộc khách hoặc khác loại sản phẩm');
    }
    ctx.db.run('UPDATE job_lines SET measure_set_id = ? WHERE id = ?', i.measureSetId, line.id);
    event(ctx, actor, id, 'measure', null, null, line.name, { lineId: line.id, measureSetId: i.measureSetId });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

// ---------- công đoạn (BR-12, TC-01, TC-02)
export function assignTasks(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof TaskAssignInput>): JobDto {
  requirePerm(actor, 'job.assign');
  const s = tailorStaff(ctx, i.staffId);
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const names: string[] = [];
    for (const tid of i.taskIds) {
      const t = ctx.db.get<Row>('SELECT * FROM job_tasks WHERE id = ? AND job_id = ?', tid, id);
      if (!t) throw notFound('Công đoạn');
      if (t.status === 'done') throw badRequest('Công đoạn đã làm xong, không đổi thợ');
      ctx.db.run('UPDATE job_tasks SET staff_id = ? WHERE id = ?', s.id, tid);
      names.push(STAGE_LABELS[t.stage as Stage]);
    }
    event(ctx, actor, id, 'assign', null, null, `${s.name}: ${names.join(', ')}${i.note ? ' · ' + i.note : ''}`, { staffId: s.id, tasks: i.taskIds });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

/** Thợ báo xong công đoạn: tiền công = đơn giá × số lượng, ghi vào ngày làm (TC-02). Làm dần thì tách công đoạn. */
export function taskDone(ctx: AppContext, actor: Actor, id: string, taskId: string, i: z.infer<typeof TaskDoneInput>): JobDto {
  requirePerm(actor, 'job.work');
  if (ctx.db.get('SELECT 1 FROM job_tasks WHERE client_key = ?', i.clientKey)) return jobDto(ctx, id);
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const t = ctx.db.get<Row>('SELECT * FROM job_tasks WHERE id = ? AND job_id = ?', taskId, id);
    if (!t) throw notFound('Công đoạn');
    if (t.status === 'done') throw conflict('STALE', 'Công đoạn đã được báo xong');
    const me = myStaffId(ctx, actor);
    let staffId = t.staff_id as string | null;
    if (!roleCan(actor.role, 'job.assign')) {
      // Thợ chỉ báo xong việc của mình; việc chưa giao thì nhận về mình
      if (!me) throw forbidden('Tài khoản chưa gắn với thợ may nào');
      if (staffId && staffId !== me) throw forbidden('Công đoạn này đã giao cho thợ khác');
      staffId = me;
    }
    if (!staffId) throw badRequest('Giao công đoạn cho thợ trước khi báo xong');
    const now = ctx.now();
    const day = shopDay(ctx, now);
    assertOpen(ctx, day);
    const qty = i.qty ?? (t.qty as number);
    if (qty > t.qty) throw badRequest(`Công đoạn chỉ còn ${t.qty} sản phẩm`);
    if (qty < t.qty) {
      // Làm dần (đồng phục): tách phần còn lại thành công đoạn mới chưa làm
      ctx.db.run(
        'INSERT INTO job_tasks(id, job_id, line_id, stage, qty, rate, amount, staff_id, rework, note, created_at) VALUES (?,?,?,?,?,?,0,?,?,?,?)',
        uuidv7(),
        id,
        t.line_id,
        t.stage,
        t.qty - qty,
        t.rate,
        t.staff_id,
        t.rework,
        t.note,
        now,
      );
    }
    ctx.db.run(
      "UPDATE job_tasks SET qty = ?, staff_id = ?, status = 'done', amount = ?, done_at = ?, done_day = ?, done_by = ?, client_key = ? WHERE id = ?",
      qty,
      staffId,
      qty * t.rate,
      now,
      day,
      actor.userId,
      i.clientKey,
      t.id,
    );
    const line = ctx.db.get<Row>('SELECT name FROM job_lines WHERE id = ?', t.line_id)!;
    event(ctx, actor, id, 'task', null, null, `${STAGE_LABELS[t.stage as Stage]} ${line.name} × ${qty}`, { taskId: t.id, staffId, qty, amount: qty * t.rate });
    // Bắt tay làm thì đơn tự sang Đang may
    if (job.status === 'received') setStatus(ctx, actor, job, 'sewing', 'status', 'Bắt đầu may');
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

export function taskUndo(ctx: AppContext, actor: Actor, id: string, taskId: string, i: z.infer<typeof TaskUndoInput>): JobDto {
  requirePerm(actor, 'job.assign');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const t = ctx.db.get<Row>('SELECT * FROM job_tasks WHERE id = ? AND job_id = ?', taskId, id);
    if (!t) throw notFound('Công đoạn');
    if (t.status !== 'done') throw badRequest('Công đoạn chưa làm xong');
    assertOpen(ctx, t.done_day);
    ctx.db.run("UPDATE job_tasks SET status = 'todo', amount = 0, done_at = NULL, done_day = NULL, done_by = NULL, client_key = NULL WHERE id = ?", t.id);
    event(ctx, actor, id, 'task_undo', null, null, `${STAGE_LABELS[t.stage as Stage]}: ${i.reason}`, { taskId: t.id });
    ctx.audit(actor, 'task.undo', 'job', id, { taskId: t.id, reason: i.reason, amount: t.amount });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

/** Thêm công đoạn (sửa sau thử, làm lại khi kiểm tra không đạt, công đoạn thiếu). */
export function addTask(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof TaskAddInput>): JobDto {
  requirePerm(actor, 'job.assign');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const line = ctx.db.get<Row>("SELECT * FROM job_lines WHERE id = ? AND job_id = ? AND state = 'approved' AND kind IN ('garment','alter','extra')", i.lineId, id);
    if (!line) throw notFound('Sản phẩm đã duyệt');
    const sv = line.service_id ? ctx.db.get<Row>('SELECT stage_rates_json FROM services WHERE id = ?', line.service_id) : null;
    const catalog = sv ? ((JSON.parse(sv.stage_rates_json || '{}') as Partial<StageRatesT>)[i.stage] ?? 0) : 0;
    const rate = i.rate ?? catalog;
    if (rate !== catalog && !roleCan(actor.role, 'job.price')) throw forbidden('Bạn không có quyền đặt đơn giá công khác bảng giá');
    if (i.staffId) tailorStaff(ctx, i.staffId);
    ctx.db.run(
      'INSERT INTO job_tasks(id, job_id, line_id, stage, qty, rate, amount, staff_id, rework, note, created_at) VALUES (?,?,?,?,?,?,0,?,?,?,?)',
      uuidv7(),
      id,
      line.id,
      i.stage,
      i.qty,
      rate,
      i.staffId,
      i.rework ? 1 : 0,
      i.note,
      ctx.now(),
    );
    event(ctx, actor, id, 'assign', null, null, `Thêm công đoạn ${STAGE_LABELS[i.stage]} ${line.name}${i.note ? ': ' + i.note : ''}`, { stage: i.stage, rate, rework: i.rework });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

// ---------- hẹn thử (BR-16), sửa sau thử, chỉnh số đo (BR-05)
export function scheduleFitting(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof FittingInput>): JobDto {
  requireAny(actor, 'job.create', 'job.work');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    if (job.status === 'ready') throw badRequest('Hàng đã chờ trả, mở lại để sửa trước khi hẹn thử');
    const open = ctx.db.get<Row>('SELECT * FROM job_fittings WHERE job_id = ? AND done_at IS NULL', id);
    if (open) {
      ctx.db.run('UPDATE job_fittings SET scheduled_at = ?, note = ? WHERE id = ?', i.scheduledAt, i.note || open.note, open.id);
      event(ctx, actor, id, 'fitting', null, null, `Dời hẹn thử lần ${open.no}`, { at: i.scheduledAt, before: open.scheduled_at });
    } else {
      const no = addFitting(ctx, actor, id, i.scheduledAt, i.note);
      event(ctx, actor, id, 'fitting', null, null, `Hẹn thử lần ${no}`, { at: i.scheduledAt });
    }
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

export function fittingResult(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof FittingResultInput>): JobDto {
  // Người tiếp khách hoặc thợ đều ghi được kết quả thử
  requireAny(actor, 'job.create', 'job.work');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    expectStatus(job, 'fitting');
    const f = ctx.db.get<Row>('SELECT * FROM job_fittings WHERE job_id = ? AND done_at IS NULL ORDER BY no LIMIT 1', id);
    if (!f) throw badRequest('Không có lịch thử đang chờ');
    if (i.result === 'alter' && !i.note && !i.adjust.length) throw badRequest('Ghi chỗ cần sửa sau khi thử');
    const now = ctx.now();
    ctx.db.run('UPDATE job_fittings SET done_at = ?, result = ?, note = ?, done_by = ? WHERE id = ?', now, i.result, i.note, actor.userId, f.id);
    // Chỉnh số đo: phiên bản mới cho khách, sản phẩm dùng bản mới
    for (const a of i.adjust) {
      requirePerm(actor, 'measure.edit');
      const line = ctx.db.get<Row>("SELECT * FROM job_lines WHERE id = ? AND job_id = ? AND kind = 'garment'", a.lineId, id);
      if (!line) throw notFound('Sản phẩm');
      if (!isMeasureKind(line.garment_type)) throw badRequest(`${line.name} không có bộ số đo`);
      const cur = line.measure_set_id ? ctx.db.get<Row>('SELECT values_json FROM measure_sets WHERE id = ?', line.measure_set_id) : latestMeasure(ctx, job.customer_id, line.garment_type);
      const merged: MeasureValuesT = { ...(cur ? (JSON.parse(cur.values_json) as MeasureValuesT) : {}), ...a.values };
      const w = writeMeasure(ctx, actor, job.customer_id, { kind: line.garment_type as MeasureKind, values: merged, note: `Chỉnh sau thử lần ${f.no} (${job.code})` }, id);
      ctx.db.run('UPDATE job_lines SET measure_set_id = ? WHERE id = ?', w.row.id, line.id);
      event(ctx, actor, id, 'measure', null, null, `${line.name}: số đo phiên bản ${w.row.version}`, { lineId: line.id, changed: w.changed });
    }
    const to: JobStatus = i.result === 'alter' ? 'altering' : todoTasks(ctx, id) ? 'sewing' : 'qc';
    setStatus(ctx, actor, job, to, 'fitting_result', `Thử lần ${f.no}: ${i.result === 'ok' ? 'vừa' : 'cần sửa'}${i.note ? ' · ' + i.note : ''}`, { fitting: f.no, result: i.result });
    if (i.nextFittingAt) {
      const no = addFitting(ctx, actor, id, i.nextFittingAt);
      event(ctx, actor, id, 'fitting', null, null, `Hẹn thử lần ${no}`, { at: i.nextFittingAt });
    }
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

// ---------- kiểm tra chất lượng (BR-13)
export function qc(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof QcInput>): JobDto {
  requirePerm(actor, 'job.qc');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    expectStatus(job, 'qc');
    if (!i.pass) {
      if (!i.note) throw badRequest('Ghi lỗi cần sửa');
      setStatus(ctx, actor, job, 'altering', 'qc', `Không đạt: ${i.note}`, { pass: false });
      return;
    }
    if (todoTasks(ctx, id)) throw badRequest('Còn công đoạn chưa làm xong');
    if (ctx.db.get("SELECT 1 FROM job_lines WHERE job_id = ? AND state = 'pending'", id)) throw badRequest('Còn phát sinh chờ khách duyệt');
    const short = ctx.db.get<Row>("SELECT name FROM job_lines WHERE job_id = ? AND state = 'approved' AND kind = 'material' AND issued_qty < qty LIMIT 1", id);
    if (short) throw badRequest(`${short.name} chưa xuất đủ kho`);
    if (job.kind === 'uniform') {
      const miss = ctx.db.get<Row>(
        "SELECT l.name, l.qty, (SELECT COUNT(*) FROM job_people p WHERE p.line_id = l.id) AS n FROM job_lines l WHERE l.job_id = ? AND l.kind = 'garment' AND l.state = 'approved' AND (SELECT COUNT(*) FROM job_people p WHERE p.line_id = l.id) <> l.qty LIMIT 1",
        id,
      );
      if (miss) throw badRequest(`${miss.name}: danh sách ${miss.n} người, số lượng ${miss.qty}`);
    }
    setStatus(ctx, actor, job, 'ready', 'qc', i.note || 'Đạt', { pass: true });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

// ---------- đồng phục: danh sách người + cỡ (BR-22)
export function setPeople(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof PeopleInput>): JobDto {
  requirePerm(actor, 'job.create');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    if (job.kind !== 'uniform') throw badRequest('Chỉ đơn đồng phục có danh sách người mặc');
    const line = ctx.db.get<Row>("SELECT * FROM job_lines WHERE id = ? AND job_id = ? AND kind = 'garment'", i.lineId, id);
    if (!line) throw notFound('Sản phẩm');
    if (i.people.length > line.qty) throw badRequest(`Danh sách ${i.people.length} người nhiều hơn số lượng ${line.qty} của ${line.name}`);
    const delivered = ctx.db.all<Row>('SELECT id FROM job_people WHERE line_id = ? AND delivered_at IS NOT NULL', line.id).map((r) => r.id as string);
    const keep = new Set(i.people.map((p) => p.id).filter(Boolean));
    if (delivered.some((d) => !keep.has(d))) throw badRequest('Không xóa người đã nhận hàng khỏi danh sách');
    ctx.db.run('DELETE FROM job_people WHERE line_id = ? AND delivered_at IS NULL', line.id);
    savePeople(
      ctx,
      id,
      line.id,
      i.people.filter((p) => !p.id || !delivered.includes(p.id)),
    );
    ctx.db.run('UPDATE job_people SET sort = -1 WHERE line_id = ? AND delivered_at IS NOT NULL', line.id);
    event(ctx, actor, id, 'people', null, null, `${line.name}: ${i.people.length} người`, { lineId: line.id, count: i.people.length });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

// ---------- vải, phụ liệu theo đơn (BR-12)
export function issueMaterial(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof IssueInput>): JobDto {
  requirePerm(actor, 'material.issue');
  if (ctx.db.get('SELECT 1 FROM stock_moves WHERE client_key = ?', i.clientKey)) return jobDto(ctx, id);
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const line = ctx.db.get<Row>('SELECT * FROM job_lines WHERE id = ? AND job_id = ?', i.lineId, id);
    if (!line || line.kind !== 'material') throw notFound('Dòng vải, phụ liệu');
    if (line.state !== 'approved') throw badRequest('Hạng mục chưa được khách duyệt');
    const left = r2(line.qty - line.issued_qty);
    if (i.qty > left) throw badRequest(`Chỉ còn ${left} cần xuất cho ${line.name}`);
    const m = ctx.db.get<Row>('SELECT * FROM materials WHERE id = ?', line.material_id)!;
    if (m.stock < i.qty) throw conflict('OUT_OF_STOCK', `Không đủ tồn kho ${m.name}: còn ${r2(m.stock)} ${m.unit}`);
    const now = ctx.now();
    const cost = Math.round(i.qty * m.cost);
    ctx.db.run('UPDATE materials SET stock = ?, updated_at = ? WHERE id = ?', r2(m.stock - i.qty), now, m.id);
    ctx.db.run('UPDATE job_lines SET issued_qty = ?, cost = cost + ? WHERE id = ?', r2(line.issued_qty + i.qty), cost, line.id);
    ctx.db.run(
      "INSERT INTO stock_moves(id, material_id, kind, qty, unit_cost, job_id, line_id, note, client_key, created_by, created_at) VALUES (?,?,'issue',?,?,?,?,?,?,?,?)",
      uuidv7(),
      m.id,
      -i.qty,
      m.cost,
      id,
      line.id,
      job.code,
      i.clientKey,
      actor.userId,
      now,
    );
    event(ctx, actor, id, 'issue', null, null, `${m.name} × ${i.qty} ${m.unit}`, { materialId: m.id, qty: i.qty, cost: m.cost });
  });
  ctx.notify('jobs', 'stock');
  return jobDto(ctx, id);
}

function returnLine(ctx: AppContext, actor: Actor, job: Row, line: Row, qty: number, reason: string): void {
  const m = ctx.db.get<Row>('SELECT * FROM materials WHERE id = ?', line.material_id)!;
  const back = Math.round((line.cost * qty) / line.issued_qty);
  const unit = Math.round(back / qty);
  const now = ctx.now();
  ctx.db.run('UPDATE materials SET stock = ?, cost = ?, updated_at = ? WHERE id = ?', r2(m.stock + qty), m.stock + qty > 0 ? Math.round((m.stock * m.cost + back) / (m.stock + qty)) : unit, now, m.id);
  ctx.db.run('UPDATE job_lines SET issued_qty = ?, cost = cost - ? WHERE id = ?', r2(line.issued_qty - qty), back, line.id);
  ctx.db.run(
    "INSERT INTO stock_moves(id, material_id, kind, qty, unit_cost, job_id, line_id, note, created_by, created_at) VALUES (?,?,'return',?,?,?,?,?,?,?)",
    uuidv7(),
    m.id,
    qty,
    unit,
    job.id,
    line.id,
    `${job.code}: ${reason}`,
    actor.userId,
    now,
  );
  event(ctx, actor, job.id, 'return', null, null, `${m.name} × ${qty} ${m.unit}: ${reason}`, { materialId: m.id, qty });
}

export function returnMaterial(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof ReturnInput>): JobDto {
  requirePerm(actor, 'material.issue');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const line = ctx.db.get<Row>('SELECT * FROM job_lines WHERE id = ? AND job_id = ?', i.lineId, id);
    if (!line || line.kind !== 'material') throw notFound('Dòng vải, phụ liệu');
    if (i.qty > line.issued_qty) throw badRequest(`Dòng này mới xuất ${r2(line.issued_qty)}`);
    returnLine(ctx, actor, job, line, i.qty, i.reason);
  });
  ctx.notify('jobs', 'stock');
  return jobDto(ctx, id);
}

// ---------- tiền (BR-17, BR-18, BR-19, BR-20)
export function addPayment(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof PaymentInput>): JobDto {
  requirePerm(actor, 'job.deliver');
  if (ctx.db.get('SELECT 1 FROM job_payments WHERE client_key = ?', i.clientKey)) return jobDto(ctx, id);
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    if (money(ctx, id).paid + i.amount > dueOf(ctx, job)) throw badRequest('Tiền thu vượt số phải trả');
    ctx.db.run(
      "INSERT INTO job_payments(id, job_id, kind, method, amount, note, day, client_key, created_by, created_at) VALUES (?,?,'deposit',?,?,?,?,?,?,?)",
      uuidv7(),
      id,
      i.method,
      i.amount,
      i.note,
      shopDay(ctx),
      i.clientKey,
      actor.userId,
      ctx.now(),
    );
    event(ctx, actor, id, 'payment', null, null, i.note || 'Thu thêm cọc', { amount: i.amount, method: i.method });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

/** Hoàn tiền: chứng từ điều chỉnh liên kết đơn, cả với đơn đã trả hàng (BR-20). */
export function refund(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof RefundInput>): JobDto {
  requirePerm(actor, 'job.cancel');
  if (ctx.db.get('SELECT 1 FROM job_payments WHERE client_key = ?', i.clientKey)) return jobDto(ctx, id);
  ctx.db.tx(() => {
    const job = load(ctx, id);
    if (job.status === 'cancelled') throw conflict('CANCELLED', 'Đơn đã hủy');
    const day = shopDay(ctx);
    assertOpen(ctx, day);
    if (i.amount > money(ctx, id).paid) throw badRequest('Số tiền hoàn lớn hơn số khách đã trả');
    insertRefund(ctx, actor, id, i.method, i.amount, i.reason, day, i.clientKey);
    ctx.audit(actor, 'job.refund', 'job', id, { amount: i.amount, reason: i.reason });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

function insertRefund(ctx: AppContext, actor: Actor, jobId: string, method: string, amount: number, reason: string, day: string, key: string | null): void {
  ctx.db.run(
    "INSERT INTO job_payments(id, job_id, kind, method, amount, note, day, client_key, created_by, created_at) VALUES (?,?,'refund',?,?,?,?,?,?,?)",
    uuidv7(),
    jobId,
    method,
    amount,
    reason,
    day,
    key,
    actor.userId,
    ctx.now(),
  );
  event(ctx, actor, jobId, 'refund', null, null, reason, { amount, method });
}

function insertPayments(ctx: AppContext, actor: Actor, jobId: string, payments: { method: string; amount: number }[], note: string, day: string): void {
  for (const p of payments.filter((x) => x.amount > 0))
    ctx.db.run(
      "INSERT INTO job_payments(id, job_id, kind, method, amount, note, day, created_by, created_at) VALUES (?,?,'payment',?,?,?,?,?,?)",
      uuidv7(),
      jobId,
      p.method,
      p.amount,
      note,
      day,
      actor.userId,
      ctx.now(),
    );
}

/** Số sản phẩm của dòng đã làm xong mọi công đoạn (công đoạn làm dần thì lấy công đoạn ít nhất). */
function finishedQty(ctx: AppContext, line: Row): number {
  const rows = ctx.db.all<Row>("SELECT stage, SUM(CASE WHEN status = 'done' THEN qty ELSE 0 END) AS done FROM job_tasks WHERE line_id = ? AND rework = 0 GROUP BY stage", line.id);
  const rework = ctx.db.get<Row>("SELECT COUNT(*) AS n FROM job_tasks WHERE line_id = ? AND rework = 1 AND status = 'todo'", line.id)!.n as number;
  if (rework) return 0;
  if (!rows.length) return Math.round(line.qty);
  return Math.min(...rows.map((r) => r.done as number));
}

/**
 * BR-19: giao từng món trước khi xong cả đơn (đồng phục giao theo người). Món giao phải làm xong mọi công đoạn;
 * thu ít nhất phần tiền tương ứng số món đã giao (theo tỉ lệ sản phẩm) trừ số khách đã trả.
 */
export function handover(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof HandoverInput>): JobDto {
  requirePerm(actor, 'job.deliver');
  if (ctx.db.get("SELECT 1 FROM job_events WHERE job_id = ? AND kind = 'handover' AND json_extract(meta_json, '$.clientKey') = ?", id, i.clientKey)) return jobDto(ctx, id);
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    const now = ctx.now();
    const day = shopDay(ctx, now);
    assertOpen(ctx, day);
    const add = new Map<string, number>();
    for (const it of i.items) add.set(it.lineId, (add.get(it.lineId) ?? 0) + it.qty);
    for (const pid of i.personIds) {
      const p = ctx.db.get<Row>('SELECT * FROM job_people WHERE id = ? AND job_id = ?', pid, id);
      if (!p) throw notFound('Người mặc');
      if (p.delivered_at) throw badRequest(`${p.name} đã nhận hàng`);
      add.set(p.line_id, (add.get(p.line_id) ?? 0) + 1);
    }
    if (!add.size) throw badRequest('Chọn món giao');
    const names: string[] = [];
    for (const [lineId, n] of add) {
      const line = ctx.db.get<Row>(`SELECT * FROM job_lines WHERE id = ? AND job_id = ? AND state = 'approved' AND kind IN ${PIECE_KINDS}`, lineId, id);
      if (!line) throw notFound('Sản phẩm đã duyệt');
      if (line.delivered_qty + n > line.qty) throw badRequest(`${line.name} chỉ còn ${line.qty - line.delivered_qty} chưa giao`);
      if (line.delivered_qty + n > finishedQty(ctx, line)) throw badRequest(`${line.name} chưa làm xong đủ ${line.delivered_qty + n} sản phẩm`);
      names.push(`${line.name} × ${n}`);
    }
    const total = ctx.db.get<Row>(`SELECT SUM(qty) AS q, SUM(delivered_qty) AS d FROM job_lines WHERE job_id = ? AND state = 'approved' AND kind IN ${PIECE_KINDS}`, id)!;
    const after = (total.d as number) + [...add.values()].reduce((a, b) => a + b, 0);
    if (after >= total.q) throw badRequest('Giao hết thì dùng Trả hàng sau khi kiểm tra');
    const m = money(ctx, id);
    const due = jobDue(m.approved, job.discount);
    const need = Math.max(0, Math.round((due * after) / (total.q as number)) - m.paid);
    const paying = i.payments.reduce((a, p) => a + p.amount, 0);
    if (paying < need) throw badRequest(`Thu ít nhất ${need.toLocaleString('vi-VN')} đ cho phần hàng giao`);
    if (m.paid + paying > due) throw badRequest('Tiền thu vượt số phải trả');
    insertPayments(ctx, actor, id, i.payments, 'Thu khi giao từng món', day);
    for (const [lineId, n] of add) ctx.db.run('UPDATE job_lines SET delivered_qty = delivered_qty + ? WHERE id = ?', n, lineId);
    for (const pid of i.personIds) ctx.db.run('UPDATE job_people SET delivered_at = ? WHERE id = ?', now, pid);
    event(ctx, actor, id, 'handover', null, null, `${i.receiverName}: ${names.join(', ')}${i.note ? ' · ' + i.note : ''}`, { clientKey: i.clientKey, paid: paying });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

/** BR-18: trả hàng có xác nhận người nhận, thu đủ phần còn lại, chốt giảm giá phân bổ. */
export function deliver(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof DeliverInput>): JobDto {
  requirePerm(actor, 'job.deliver');
  if (ctx.db.get("SELECT 1 FROM job_events WHERE job_id = ? AND kind = 'deliver' AND json_extract(meta_json, '$.clientKey') = ?", id, i.clientKey)) return jobDto(ctx, id);
  ctx.db.tx(() => {
    const job = load(ctx, id);
    expectStatus(job, 'ready');
    if (ctx.db.get("SELECT 1 FROM job_lines WHERE job_id = ? AND state = 'pending'", id)) throw badRequest('Còn phát sinh chờ khách duyệt');
    const now = ctx.now();
    const day = shopDay(ctx, now);
    assertOpen(ctx, day);
    const m = money(ctx, id);
    const due = jobDue(m.approved, job.discount);
    const balance = due - m.paid;
    const paying = i.payments.reduce((a, p) => a + p.amount, 0);
    if (paying !== Math.max(balance, 0)) throw badRequest(`Tiền thu phải bằng số còn phải trả: ${Math.max(balance, 0).toLocaleString('vi-VN')} đ`);
    insertPayments(ctx, actor, id, i.payments, 'Thu khi trả hàng', day);
    if (balance < 0) insertRefund(ctx, actor, id, i.refundMethod, -balance, 'Trả lại tiền thừa khi trả hàng', day, null);
    const lines = ctx.db.all<Row>("SELECT * FROM job_lines WHERE job_id = ? AND state = 'approved' ORDER BY round, sort", id);
    const shares = splitDiscount(
      lines.map((l) => l.amount as number),
      job.discount,
    );
    lines.forEach((l, k) => ctx.db.run('UPDATE job_lines SET discount_share = ?, delivered_qty = CASE WHEN kind IN (\'garment\',\'alter\') THEN CAST(qty AS INTEGER) ELSE delivered_qty END WHERE id = ?', shares[k]!, l.id));
    ctx.db.run('UPDATE job_people SET delivered_at = ? WHERE job_id = ? AND delivered_at IS NULL', now, id);
    ctx.db.run(
      `UPDATE jobs SET status = 'delivered', status_at = ?, due = ?, delivered_at = ?, delivered_day = ?, delivered_by = ?, receiver_name = ?, receiver_phone = ?,
       updated_by = ?, updated_at = ? WHERE id = ?`,
      now,
      due,
      now,
      day,
      actor.userId,
      i.receiverName,
      i.receiverPhone,
      actor.userId,
      now,
      id,
    );
    event(ctx, actor, id, 'deliver', 'ready', 'delivered', i.note || `Người nhận: ${i.receiverName}`, { clientKey: i.clientKey, due, paid: m.paid + paying });
    ctx.audit(actor, 'job.deliver', 'job', id, { due });
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

/** Hủy đơn trước khi trả hàng: tự hoàn vải đã xuất, hoàn tiền đã thu (BR-20). */
export function cancelJob(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof JobCancelInput>): JobDto {
  requirePerm(actor, 'job.cancel');
  ctx.db.tx(() => {
    const job = load(ctx, id);
    assertNotFinal(job);
    if (ctx.db.get('SELECT 1 FROM job_lines WHERE job_id = ? AND delivered_qty > 0', id)) throw badRequest('Đơn đã giao một phần, không hủy được; hoàn tiền phần chưa giao');
    for (const l of ctx.db.all<Row>('SELECT * FROM job_lines WHERE job_id = ? AND issued_qty > 0', id)) returnLine(ctx, actor, job, l, l.issued_qty, 'Hủy đơn');
    const paid = money(ctx, id).paid;
    if (paid > 0) {
      const day = shopDay(ctx);
      assertOpen(ctx, day);
      insertRefund(ctx, actor, id, i.refundMethod, paid, `Hủy đơn: ${i.reason}`, day, null);
    }
    const now = ctx.now();
    ctx.db.run(
      "UPDATE jobs SET status = 'cancelled', status_at = ?, cancelled_by = ?, cancelled_at = ?, cancel_reason = ?, updated_by = ?, updated_at = ? WHERE id = ?",
      now,
      actor.userId,
      now,
      i.reason,
      actor.userId,
      now,
      id,
    );
    event(ctx, actor, id, 'cancel', job.status, 'cancelled', i.reason, { refunded: paid });
    ctx.audit(actor, 'job.cancel', 'job', id, { reason: i.reason, refunded: paid });
  });
  ctx.notify('jobs', 'stock');
  return jobDto(ctx, id);
}

export function addNote(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof NoteInput>): JobDto {
  requirePerm(actor, 'job.view');
  load(ctx, id);
  ctx.db.tx(() => event(ctx, actor, id, 'note', null, null, i.note));
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

// ---------- ảnh mẫu, vải, lần thử (BR-04)
export function addPhoto(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof PhotoInput>): JobDto {
  requirePerm(actor, 'job.view');
  const job = load(ctx, id);
  if (job.status === 'cancelled') throw conflict('CANCELLED', 'Đơn đã hủy');
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(i.dataUrl);
  if (!m) throw badRequest('Ảnh phải là JPEG, PNG hoặc WebP');
  const buf = Buffer.from(m[2]!, 'base64');
  if (buf.length > MAX_PHOTO_BYTES) throw badRequest('Ảnh quá lớn');
  const n = ctx.db.get<Row>('SELECT COUNT(*) AS n FROM job_photos WHERE job_id = ?', id)!.n as number;
  if (n >= MAX_PHOTOS) throw badRequest(`Mỗi đơn tối đa ${MAX_PHOTOS} ảnh`);
  ctx.db.tx(() => {
    ctx.db.run('INSERT INTO job_photos(id, job_id, kind, mime, data, caption, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)', uuidv7(), id, i.kind, m[1]!, buf, i.caption, actor.userId, ctx.now());
    event(ctx, actor, id, 'photo', null, null, i.caption);
  });
  ctx.notify('jobs');
  return jobDto(ctx, id);
}

export function getPhoto(ctx: AppContext, actor: Actor, jobId: string, photoId: string): { mime: string; data: Buffer } {
  requirePerm(actor, 'job.view');
  const r = ctx.db.get<Row>('SELECT mime, data FROM job_photos WHERE id = ? AND job_id = ?', photoId, jobId);
  if (!r) throw notFound('Ảnh');
  return { mime: r.mime, data: Buffer.from(r.data as Uint8Array) };
}

/** Đơn của một khách (lịch sử). */
export function jobsOfCustomer(ctx: AppContext, customerId: string): JobListItemDto[] {
  return ctx.db.all<Row>(`${LIST_SQL} WHERE j.customer_id = ? ORDER BY j.created_at DESC LIMIT 100`, customerId).map((r) => listItem(ctx, r));
}

/** Lịch hẹn thử và hẹn trả trong khoảng thời gian (bảng việc, tổng quan). */
export function agenda(ctx: AppContext, actor: Actor, from: number, to: number) {
  requirePerm(actor, 'job.view');
  const open = OPEN_STATUSES.map((s) => `'${s}'`).join(',');
  const fittings = ctx.db
    .all<Row>(
      `SELECT f.scheduled_at AS at, f.no, j.id, j.code, j.status, c.name AS customer FROM job_fittings f JOIN jobs j ON j.id = f.job_id JOIN customers c ON c.id = j.customer_id
       WHERE f.done_at IS NULL AND j.status IN (${open}) AND f.scheduled_at < ? ORDER BY f.scheduled_at`,
      to,
    )
    .map((r) => ({ type: 'fitting' as const, at: r.at as number, no: r.no as number, jobId: r.id as string, code: r.code as string, status: r.status as JobStatus, customer: r.customer as string, late: (r.at as number) < from }));
  const pickups = ctx.db
    .all<Row>(
      `SELECT j.promised_at AS at, j.id, j.code, j.status, c.name AS customer FROM jobs j JOIN customers c ON c.id = j.customer_id
       WHERE j.status IN (${open}) AND j.promised_at IS NOT NULL AND j.promised_at < ? ORDER BY j.promised_at`,
      to,
    )
    .map((r) => ({ type: 'pickup' as const, at: r.at as number, no: 0, jobId: r.id as string, code: r.code as string, status: r.status as JobStatus, customer: r.customer as string, late: (r.at as number) < from && r.status !== 'ready' }));
  return [...fittings, ...pickups].sort((a, b) => a.at - b.at);
}
