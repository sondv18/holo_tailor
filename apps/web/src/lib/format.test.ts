// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { fmtNum, fmtVnd } from './format.ts';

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
