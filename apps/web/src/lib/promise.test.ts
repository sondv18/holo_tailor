// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { quickAt } from './promise.ts';

const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m).getTime();
const hm = (ms: number) => {
  const d = new Date(ms);
  return `${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};

describe('hẹn nhanh ở Nhận đơn', () => {
  it('trong ngày: 17:00, không bao giờ là giờ đã qua', () => {
    expect(hm(quickAt(at(9, 15), 0))).toBe('20 17:00');
    expect(hm(quickAt(at(16, 30), 0))).toBe('20 18:00');
    expect(hm(quickAt(at(18, 20), 0))).toBe('20 20:00');
    expect(hm(quickAt(at(19, 0), 0))).toBe('20 20:00');
    expect(hm(quickAt(at(23, 30), 0))).toBe('21 1:00');
    for (const h of [0, 8, 16, 17, 18, 21, 23]) expect(quickAt(at(h, 45), 0)).toBeGreaterThan(at(h, 45));
  });
  it('nhiều ngày: giờ cố định của ngày đó', () => {
    expect(hm(quickAt(at(20, 0), 1))).toBe('21 17:00');
    expect(hm(quickAt(at(9, 0), 7))).toBe('27 17:00');
    expect(hm(quickAt(at(9, 0), 3, 18))).toBe('23 18:00');
  });
});
