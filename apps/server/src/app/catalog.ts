// SPDX-License-Identifier: GPL-3.0-or-later
// Bảng giá mẫu may đo, hạng mục sửa nhanh (đơn giá công đoạn cho thợ) và danh sách nhân viên.
import type { z } from 'zod';
import { STAGES, type ServiceDto, type ServiceInput, type StaffDto, type StaffInput, type StageRatesT } from '@tailor/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { shopDay } from './shop.ts';
import { setSalary } from './payroll.ts';

export function serviceDto(r: Row): ServiceDto {
  const rates = JSON.parse(r.stage_rates_json || '{}') as Partial<StageRatesT>;
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    garmentType: r.garment_type,
    groupName: r.group_name,
    price: r.price,
    stageRates: Object.fromEntries(STAGES.map((s) => [s, rates[s] ?? 0])) as StageRatesT,
    fabricMeters: r.fabric_meters,
    sort: r.sort,
    active: !!r.active,
  };
}

export function staffDto(r: Row): StaffDto {
  return { id: r.id, name: r.name, phone: r.phone, userId: r.user_id, sort: r.sort, active: !!r.active, isTech: !!r.is_tech };
}

/** Ai đăng nhập cũng xem được (để nhập phiếu, xem bảng); chỉ người có quyền mới sửa. */
export function listServices(ctx: AppContext): ServiceDto[] {
  return ctx.db.all<Row>('SELECT * FROM services ORDER BY active DESC, sort, name COLLATE NOCASE').map(serviceDto);
}

export function saveService(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof ServiceInput>): ServiceDto {
  requirePerm(actor, 'catalog.manage');
  // Hạng mục sửa nhanh chỉ có công đoạn Sửa; mẫu may đo không dùng công đoạn Sửa ở bảng giá (sửa sau thử thêm riêng)
  const rates = Object.fromEntries(STAGES.map((s) => [s, i.kind === 'alter' ? (s === 'alter' ? i.stageRates.alter : 0) : i.stageRates[s]])) as StageRatesT;
  const now = ctx.now();
  const sid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (id) {
      const r = ctx.db.run(
        'UPDATE services SET name=?, kind=?, garment_type=?, group_name=?, price=?, stage_rates_json=?, fabric_meters=?, sort=?, active=?, updated_at=? WHERE id=?',
        i.name,
        i.kind,
        i.garmentType,
        i.groupName,
        i.price,
        JSON.stringify(rates),
        i.fabricMeters,
        i.sort,
        i.active ? 1 : 0,
        now,
        id,
      );
      if (!r.changes) throw notFound('Mẫu may');
    } else {
      ctx.db.run(
        'INSERT INTO services(id, name, kind, garment_type, group_name, price, stage_rates_json, fabric_meters, sort, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        sid,
        i.name,
        i.kind,
        i.garmentType,
        i.groupName,
        i.price,
        JSON.stringify(rates),
        i.fabricMeters,
        i.sort,
        i.active ? 1 : 0,
        now,
        now,
      );
    }
    ctx.audit(actor, id ? 'service.update' : 'service.create', 'service', sid, i);
  });
  ctx.notify('catalog');
  return serviceDto(ctx.db.get<Row>('SELECT * FROM services WHERE id = ?', sid)!);
}

export function listStaff(ctx: AppContext): StaffDto[] {
  return ctx.db.all<Row>('SELECT * FROM staff ORDER BY active DESC, sort, name COLLATE NOCASE').map(staffDto);
}

export function saveStaff(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof StaffInput>): StaffDto {
  requirePerm(actor, 'catalog.manage');
  if (i.userId) {
    if (!ctx.db.get('SELECT 1 FROM users WHERE id = ?', i.userId)) throw badRequest('Tài khoản không tồn tại');
    if (ctx.db.get('SELECT 1 FROM staff WHERE user_id = ? AND id <> ?', i.userId, id ?? '')) throw badRequest('Tài khoản này đã gắn với nhân viên khác');
  }
  const now = ctx.now();
  const sid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (id) {
      const cur = ctx.db.get<Row>('SELECT * FROM staff WHERE id = ?', id);
      if (!cur) throw notFound('Nhân viên');
      ctx.db.run(
        'UPDATE staff SET name=?, phone=?, user_id=?, sort=?, active=?, is_tech=?, updated_at=? WHERE id=?',
        i.name,
        i.phone,
        i.userId,
        i.sort,
        i.active ? 1 : 0,
        i.isTech ? 1 : 0,
        now,
        id,
      );
      // Cho nghỉ việc: thôi tính lương cứng từ hôm nay
      if (!i.active && cur.active) setSalary(ctx, actor, id, shopDay(ctx), 0);
    } else {
      ctx.db.run(
        'INSERT INTO staff(id, name, phone, user_id, sort, active, is_tech, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        sid,
        i.name,
        i.phone,
        i.userId,
        i.sort,
        i.active ? 1 : 0,
        i.isTech ? 1 : 0,
        now,
        now,
      );
    }
    ctx.audit(actor, id ? 'staff.update' : 'staff.create', 'staff', sid, i);
  });
  ctx.notify('catalog');
  return staffDto(ctx.db.get<Row>('SELECT * FROM staff WHERE id = ?', sid)!);
}
