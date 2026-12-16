// SPDX-License-Identifier: GPL-3.0-or-later
// Khách hàng: tên, số điện thoại, ghi chú, lịch sử đơn, tổng chi tiêu, số đo (measures.ts).
import type { z } from 'zod';
import type { CustomerDetailDto, CustomerDto, CustomerInput, JobListItemDto } from '@tailor/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { jobsOfCustomer } from './jobs.ts';
import { listMeasures } from './measures.ts';

const SELECT = `SELECT c.*,
  (SELECT COUNT(*) FROM jobs j WHERE j.customer_id = c.id AND j.status <> 'cancelled') AS visits,
  (SELECT COALESCE(SUM(j.due), 0) FROM jobs j WHERE j.customer_id = c.id AND j.status = 'delivered') AS spent,
  (SELECT MAX(j.created_at) FROM jobs j WHERE j.customer_id = c.id) AS last_at
  FROM customers c`;

function dto(r: Row): CustomerDto {
  return { id: r.id, name: r.name, phone: r.phone, note: r.note, visits: r.visits ?? 0, spent: r.spent ?? 0, lastVisitAt: r.last_at ?? null, createdAt: r.created_at };
}

/** Tìm theo số điện thoại (bỏ ký tự khác số) hoặc tên. Trống: khách đặt đơn gần nhất. */
export function listCustomers(ctx: AppContext, actor: Actor, q: string): CustomerDto[] {
  requirePerm(actor, 'customer.manage');
  const s = q.trim();
  if (!s) return ctx.db.all<Row>(`${SELECT} ORDER BY COALESCE(last_at, c.created_at) DESC LIMIT 100`).map(dto);
  const digits = s.replace(/\D/g, '');
  return ctx.db
    .all<Row>(`${SELECT} WHERE ${digits.length >= 3 ? 'c.phone LIKE ? OR ' : ''}c.name LIKE ? COLLATE NOCASE ORDER BY COALESCE(last_at, c.created_at) DESC LIMIT 50`, ...(digits.length >= 3 ? [`%${digits}%`] : []), `%${s}%`)
    .map(dto);
}

export function getCustomer(ctx: AppContext, actor: Actor, id: string): CustomerDetailDto & { jobs: JobListItemDto[] } {
  requirePerm(actor, 'customer.manage');
  const r = ctx.db.get<Row>(`${SELECT} WHERE c.id = ?`, id);
  if (!r) throw notFound('Khách hàng');
  return { ...dto(r), jobs: jobsOfCustomer(ctx, id), measures: listMeasures(ctx, id) };
}

export function saveCustomer(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof CustomerInput>): CustomerDto {
  requirePerm(actor, 'customer.manage');
  if (!i.name && !i.phone) throw badRequest('Nhập tên hoặc số điện thoại khách');
  if (i.phone) {
    const dup = ctx.db.get<Row>('SELECT id, name FROM customers WHERE phone = ? AND id <> ?', i.phone, id ?? '');
    if (dup) throw conflict('PHONE_TAKEN', `Số điện thoại đã có ở khách ${dup.name || dup.id}`);
  }
  const now = ctx.now();
  const cid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (id) {
      if (!ctx.db.run('UPDATE customers SET name=?, phone=?, note=?, updated_at=? WHERE id=?', i.name, i.phone, i.note, now, id).changes) throw notFound('Khách hàng');
    } else {
      ctx.db.run('INSERT INTO customers(id, name, phone, note, created_at, updated_at) VALUES (?,?,?,?,?,?)', cid, i.name, i.phone, i.note, now, now);
    }
    ctx.audit(actor, id ? 'customer.update' : 'customer.create', 'customer', cid, i);
  });
  return dto(ctx.db.get<Row>(`${SELECT} WHERE c.id = ?`, cid)!);
}
