// SPDX-License-Identifier: GPL-3.0-or-later
// Không còn chữ của khuôn gốc (HOLO Salon: tiệm tóc; HOLO Repair: tiệm sửa máy) trong bản dịch, giao diện và tài liệu người dùng.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EN } from '../packages/shared/src/i18n/en.ts';

const EN_OTHER = /\b(barbers?|salons?|haircuts?|hair|stylists?|rotation|walk-ins?|technicians?|IMEI|spare parts?|warranty claims?|device repair)\b/i;
const VI_OTHER = /(xoay tua|cắt tóc|tiệm tóc|kỹ thuật viên|linh kiện|\bIMEI\b|tiệm sửa (máy|chữa)|nhận máy|trả máy|phiếu sửa|mật khẩu máy)/;

function files(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p, ext));
    else if (ext.test(e.name)) out.push(p);
  }
  return out;
}

describe('chữ ngành khác sót từ khuôn', () => {
  it('en.ts: khóa và bản dịch đúng ngành may', () => {
    expect(Object.entries(EN).filter(([k, v]) => EN_OTHER.test(v) || VI_OTHER.test(k))).toEqual([]);
  });
  it('giao diện, máy chủ và hướng dẫn nhanh không có chữ tiệm tóc / tiệm sửa máy', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const list = [...files(path.join(root, 'apps/web/src'), /\.tsx?$/), ...files(path.join(root, 'apps/server/src'), /\.ts$/), path.join(root, 'docs/HUONG-DAN-NHANH.txt')];
    const bad = list.filter((f) => VI_OTHER.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
    expect(bad).toEqual([]);
  });
});
