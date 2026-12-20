// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { fmtDay, fmtNum, fmtVnd } from './format.ts';

describe('định dạng số', () => {
  it('tiền bằng 0 không mang dấu âm', () => {
    for (const n of [-0, -0.4, 0]) expect(fmtVnd(n)).not.toMatch(/^[-−]/);
    expect(fmtVnd(-0.6)).toMatch(/^[-−]1/);
    expect(fmtVnd(-5000)).toMatch(/^[-−]5/);
  });
  it('số lượng bằng 0 không mang dấu âm', () => {
    expect(fmtNum(-0)).toBe('0');
    expect(fmtNum(-0.0001)).toBe('0');
    expect(fmtNum(-2)).toMatch(/^[-−]2/);
  });
});

describe('ngày của một thời điểm', () => {
  it('theo giờ máy, dạng dd/mm/yyyy (không phải chuỗi ISO UTC)', () => {
    expect(fmtDay(new Date(2026, 11, 20, 0, 30).getTime())).toBe('20/12/2026');
    expect(fmtDay(new Date(2026, 11, 20, 23, 59).getTime())).toBe('20/12/2026');
    expect(fmtDay(null)).toBe('');
  });
});
