// SPDX-License-Identifier: GPL-3.0-or-later
import type { z } from 'zod';
import { dayOf, type ShopDto, type ShopInput } from '@tailor/shared';
import type { Actor, AppContext } from '../core/context.ts';
import { badRequest } from '../core/errors.ts';
import { requirePerm } from './perm.ts';

const KEY = 'shop';
const DEFAULT: ShopDto = { name: 'HOLO Tailor', address: '', phone: '', timezone: '', bankBin: '', bankAccountNo: '', bankAccountName: '', paperWidth: '80', autoPrint: false, receiptFooter: 'Cảm ơn quý khách!',
  minDepositPct: 30,
  tailorDays: 7,
  alterDays: 2,
  intakeTerms: 'Quý khách mang theo biên nhận khi thử và nhận hàng. Hàng quá hẹn 30 ngày không đến nhận, tiệm không chịu trách nhiệm bảo quản. Vải khách mang tiệm chỉ nhận theo số mét ghi trên biên nhận.',
};

export function getShop(ctx: AppContext): ShopDto {
  return { ...DEFAULT, ...ctx.getSetting<Partial<ShopDto>>(KEY, {}) };
}

/** Ngày làm việc (yyyy-mm-dd) theo múi giờ của tiệm. */
export function shopDay(ctx: AppContext, ms = ctx.now()): string {
  return dayOf(ms, getShop(ctx).timezone || undefined);
}

export function saveShop(ctx: AppContext, actor: Actor, input: z.infer<typeof ShopInput>): ShopDto {
  requirePerm(actor, 'settings.manage');
  if (input.timezone) {
    try {
      dayOf(0, input.timezone);
    } catch {
      throw badRequest('Múi giờ không hợp lệ');
    }
  }
  if (input.bankBin && !/^\d{6}$/.test(input.bankBin)) throw badRequest('Mã BIN ngân hàng phải gồm 6 chữ số');
  if (input.bankAccountNo && !/^[0-9A-Za-z]{1,19}$/.test(input.bankAccountNo)) throw badRequest('Số tài khoản không hợp lệ');
  ctx.db.tx(() => {
    ctx.setSetting(KEY, input);
    ctx.audit(actor, 'shop.update', 'settings', KEY, input);
  });
  ctx.notify('catalog');
  return getShop(ctx);
}
