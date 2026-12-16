// SPDX-License-Identifier: GPL-3.0-or-later
// Vải (theo mét) và phụ liệu (docs/02-dac-ta.md mục 2.5): nhập kho có giá vốn bình quân (BR-13), kiểm kê điều chỉnh có lý do,
// xuất / hoàn theo đơn nằm ở jobs.ts (BR-12). Tồn kho không bao giờ âm, số lượng làm tròn 2 chữ số thập phân.
import type { z } from 'zod';
import { movingAverageCost, r2, type MaterialDto, type MaterialInput, type StockAdjustInput, type StockInInput, type StockMoveDto } from '@tailor/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';

const SELECT = `SELECT m.*, COALESCE((SELECT SUM(l.qty - l.issued_qty) FROM job_lines l JOIN jobs j ON j.id = l.job_id
  WHERE l.material_id = m.id AND l.state = 'approved' AND j.status NOT IN ('delivered','cancelled')), 0) AS reserved FROM materials m`;

function dto(r: Row): MaterialDto {
  return {
    id: r.id,
    sku: r.sku,
    name: r.name,
    kind: r.kind,
    color: r.color,
    unit: r.unit,
    price: r.price,
    minStock: r.min_stock,
    active: !!r.active,
    stock: r2(r.stock),
    cost: r.cost,
    reserved: r2(r.reserved ?? 0),
  };
}

/** Ai đăng nhập cũng xem được (để lập đơn); giá vốn chỉ trả cho người quản kho. */
export function listMaterials(ctx: AppContext, actor: Actor): MaterialDto[] {
  const showCost = actor.role === 'owner' || actor.role === 'manager' || actor.role === 'storekeeper';
  return ctx.db.all<Row>(`${SELECT} ORDER BY m.active DESC, m.kind, m.name COLLATE NOCASE`).map((r) => ({ ...dto(r), cost: showCost ? r.cost : 0 }));
}

export function saveMaterial(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof MaterialInput>): MaterialDto {
  requirePerm(actor, 'stock.manage');
  if (i.sku && ctx.db.get('SELECT 1 FROM materials WHERE sku = ? AND id <> ?', i.sku, id ?? '')) throw badRequest('Mã vải đã có');
  const now = ctx.now();
  const mid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (id) {
      const r = ctx.db.run(
        'UPDATE materials SET sku=?, name=?, kind=?, color=?, unit=?, price=?, min_stock=?, active=?, updated_at=? WHERE id=?',
        i.sku,
        i.name,
        i.kind,
        i.color,
        i.unit,
        i.price,
        i.minStock,
        i.active ? 1 : 0,
        now,
        id,
      );
      if (!r.changes) throw notFound('Vải, phụ liệu');
    } else {
      ctx.db.run(
        'INSERT INTO materials(id, sku, name, kind, color, unit, price, min_stock, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        mid,
        i.sku,
        i.name,
        i.kind,
        i.color,
        i.unit,
        i.price,
        i.minStock,
        i.active ? 1 : 0,
        now,
        now,
      );
    }
    ctx.audit(actor, id ? 'material.update' : 'material.create', 'material', mid, i);
  });
  ctx.notify('stock');
  return dto(ctx.db.get<Row>(`${SELECT} WHERE m.id = ?`, mid)!);
}

/** BR-13: nhập kho, giá vốn bình quân gia quyền. Gửi lại cùng clientKey không nhập hai lần (BR-03). */
export function stockIn(ctx: AppContext, actor: Actor, i: z.infer<typeof StockInInput>): MaterialDto {
  requirePerm(actor, 'stock.manage');
  if (!ctx.db.get('SELECT 1 FROM stock_moves WHERE client_key = ?', i.clientKey)) {
    ctx.db.tx(() => {
      const m = ctx.db.get<Row>('SELECT * FROM materials WHERE id = ?', i.materialId);
      if (!m) throw notFound('Vải, phụ liệu');
      const now = ctx.now();
      ctx.db.run('UPDATE materials SET stock = ?, cost = ?, updated_at = ? WHERE id = ?', r2(m.stock + i.qty), movingAverageCost(m.stock, m.cost, i.qty, i.unitCost), now, m.id);
      ctx.db.run(
        "INSERT INTO stock_moves(id, material_id, kind, qty, unit_cost, supplier, note, client_key, created_by, created_at) VALUES (?,?,'in',?,?,?,?,?,?,?)",
        uuidv7(),
        m.id,
        i.qty,
        i.unitCost,
        i.supplier,
        i.note,
        i.clientKey,
        actor.userId,
        now,
      );
      ctx.audit(actor, 'stock.in', 'material', m.id, i);
    });
    ctx.notify('stock', 'jobs');
  }
  return dto(ctx.db.get<Row>(`${SELECT} WHERE m.id = ?`, i.materialId)!);
}

/** Kiểm kê: đặt tồn thực tế, ghi phiếu điều chỉnh chênh lệch kèm lý do. */
export function adjustStock(ctx: AppContext, actor: Actor, i: z.infer<typeof StockAdjustInput>): MaterialDto {
  requirePerm(actor, 'stock.manage');
  ctx.db.tx(() => {
    const m = ctx.db.get<Row>('SELECT * FROM materials WHERE id = ?', i.materialId);
    if (!m) throw notFound('Vải, phụ liệu');
    const diff = r2(i.counted - (m.stock as number));
    if (!diff) return;
    const now = ctx.now();
    ctx.db.run('UPDATE materials SET stock = ?, updated_at = ? WHERE id = ?', i.counted, now, m.id);
    ctx.db.run(
      "INSERT INTO stock_moves(id, material_id, kind, qty, unit_cost, note, created_by, created_at) VALUES (?,?,'adjust',?,?,?,?,?)",
      uuidv7(),
      m.id,
      diff,
      m.cost,
      i.reason,
      actor.userId,
      now,
    );
    ctx.audit(actor, 'stock.adjust', 'material', m.id, { before: m.stock, after: i.counted, reason: i.reason });
  });
  ctx.notify('stock');
  return dto(ctx.db.get<Row>(`${SELECT} WHERE m.id = ?`, i.materialId)!);
}

export function listMoves(ctx: AppContext, actor: Actor, materialId: string | null, limit = 200): StockMoveDto[] {
  requirePerm(actor, 'stock.manage');
  return ctx.db
    .all<Row>(
      `SELECT s.*, m.name AS material_name, j.code AS job_code, u.full_name AS user_name FROM stock_moves s JOIN materials m ON m.id = s.material_id
       LEFT JOIN jobs j ON j.id = s.job_id LEFT JOIN users u ON u.id = s.created_by ${materialId ? 'WHERE s.material_id = ?' : ''} ORDER BY s.created_at DESC LIMIT ?`,
      ...(materialId ? [materialId] : []),
      limit,
    )
    .map((r) => ({
      id: r.id,
      materialId: r.material_id,
      materialName: r.material_name,
      kind: r.kind,
      qty: r2(r.qty),
      unitCost: r.unit_cost,
      jobId: r.job_id ?? null,
      jobCode: r.job_code ?? null,
      note: r.supplier ? `${r.supplier}${r.note ? ' · ' + r.note : ''}` : r.note,
      by: r.user_name ?? null,
      at: r.created_at,
    }));
}
