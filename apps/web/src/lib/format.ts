// SPDX-License-Identifier: GPL-3.0-or-later
import { getLang } from './i18n.ts';

export const loc = () => (getLang() === 'en' ? 'en-US' : 'vi-VN');

/** Bỏ dấu âm của số 0 (-0, hoặc số âm nhỏ làm tròn về 0) để không hiện "-0". */
const noNegZero = (n: number, digits = 0) => (Math.abs(n) < 0.5 * 10 ** -digits ? 0 : n);
export const fmtNum = (n: number) => new Intl.NumberFormat(loc()).format(noNegZero(n, 3));
/** Tiền đồng: 70.000 ₫ (lưu số nguyên đồng). */
export const fmtVnd = (n: number) => new Intl.NumberFormat(loc(), { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(noNegZero(n));
export const fmtUsd = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n < 1 ? 4 : 2 }).format(n);
export const fmtDateTime = (ms: number | null | undefined) =>
  ms ? new Intl.DateTimeFormat(loc(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ms) : '';
export const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

/** Ngày (dd/mm/yyyy) của một thời điểm theo giờ máy, không lệch sang UTC. */
export const fmtDay = (ms: number | null | undefined) => {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
};

/** "5 phút trước" */
export function fmtAgo(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000);
  const rtf = new Intl.RelativeTimeFormat(loc(), { numeric: 'auto' });
  if (s < 60) return rtf.format(-s, 'second');
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  if (s < 30 * 86400) return rtf.format(-Math.round(s / 86400), 'day');
  return fmtDateTime(ms);
}

/** Ngày hôm nay theo giờ máy, dạng yyyy-mm-dd. */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function monthStartMs(): number {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

/** datetime-local ↔ mili-giây UTC */
export const toLocal = (ms: number | null) => {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fromLocal = (v: string) => (v ? new Date(v).getTime() : null);
