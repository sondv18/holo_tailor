// SPDX-License-Identifier: GPL-3.0-or-later
// SỐ ĐO khách theo bộ (áo, quần, váy, áo dài, vest), mỗi lần đo hoặc chỉnh là một phiên bản mới (BR-05).
import type { z } from 'zod';
import { MEASURE_FIELDS, measureDiff, type MeasureInput, type MeasureKind, type MeasureSetDto, type MeasureValuesT } from '@tailor/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';

export function measureDto(ctx: AppContext, r: Row): MeasureSetDto {
  const by = r.created_by ? (ctx.db.get<Row>('SELECT full_name FROM users WHERE id = ?', r.created_by)?.full_name as string) : null;
  const job = r.job_id ? (ctx.db.get<Row>('SELECT code FROM jobs WHERE id = ?', r.job_id)?.code as string) : null;
  return { id: r.id, customerId: r.customer_id, kind: r.kind, version: r.version, values: JSON.parse(r.values_json), note: r.note, jobCode: job ?? null, by: by ?? null, at: r.created_at };
}

/** Toàn bộ lịch sử số đo của khách, mới nhất trước. */
export function listMeasures(ctx: AppContext, customerId: string): MeasureSetDto[] {
  return ctx.db.all<Row>('SELECT * FROM measure_sets WHERE customer_id = ? ORDER BY kind, version DESC', customerId).map((r) => measureDto(ctx, r));
}

export function latestMeasure(ctx: AppContext, customerId: string, kind: MeasureKind): Row | undefined {
  return ctx.db.get<Row>('SELECT * FROM measure_sets WHERE customer_id = ? AND kind = ? ORDER BY version DESC LIMIT 1', customerId, kind);
}

/** Chỉ giữ số đo thuộc bộ, bỏ số 0 (chưa đo). */
function clean(kind: MeasureKind, v: MeasureValuesT): MeasureValuesT {
  const out: MeasureValuesT = {};
  for (const f of MEASURE_FIELDS[kind]) if (v[f] && v[f] > 0) out[f] = v[f];
  return out;
}

/**
 * Ghi phiên bản số đo mới (không sửa phiên bản cũ). Không có gì thay đổi so với bản mới nhất thì trả lại bản đó.
 * Gọi trong transaction của người gọi (đo lúc nhận đơn, chỉnh sau thử) hoặc độc lập (màn khách hàng).
 */
export function writeMeasure(ctx: AppContext, actor: Actor, customerId: string, i: z.infer<typeof MeasureInput>, jobId: string | null = null): { row: Row; changed: { field: string; before: number | null; after: number | null }[] } {
  const values = clean(i.kind, i.values);
  if (!Object.keys(values).length) throw badRequest('Nhập ít nhất một số đo');
  const last = latestMeasure(ctx, customerId, i.kind);
  const before = last ? (JSON.parse(last.values_json) as MeasureValuesT) : null;
  const changed = measureDiff(before, values);
  if (last && !changed.length) return { row: last, changed };
  const id = uuidv7();
  ctx.db.run(
    'INSERT INTO measure_sets(id, customer_id, kind, version, values_json, note, job_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    id,
    customerId,
    i.kind,
    ((last?.version as number) ?? 0) + 1,
    JSON.stringify(values),
    i.note,
    jobId,
    actor.userId,
    ctx.now(),
  );
  ctx.audit(actor, 'measure.save', 'customer', customerId, { kind: i.kind, changed });
  return { row: ctx.db.get<Row>('SELECT * FROM measure_sets WHERE id = ?', id)!, changed };
}

export function saveMeasure(ctx: AppContext, actor: Actor, customerId: string, i: z.infer<typeof MeasureInput>): MeasureSetDto {
  requirePerm(actor, 'measure.edit');
  if (!ctx.db.get('SELECT 1 FROM customers WHERE id = ?', customerId)) throw notFound('Khách hàng');
  let row: Row | undefined;
  ctx.db.tx(() => {
    row = writeMeasure(ctx, actor, customerId, i).row;
  });
  ctx.notify('jobs');
  return measureDto(ctx, row!);
}

export function getMeasures(ctx: AppContext, actor: Actor, customerId: string): MeasureSetDto[] {
  requirePerm(actor, 'job.view');
  return listMeasures(ctx, customerId);
}
