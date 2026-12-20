// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Giờ hẹn nhanh ở màn Nhận đơn: `hour` giờ của ngày sau `days` ngày.
 * Không bao giờ trả giờ đã qua: hẹn "Trong ngày" sau 17:00 thì lấy tròn giờ, ít nhất 1 tiếng sau
 * (trước đây đơn vừa nhận đã bị tính trễ hẹn).
 */
export function quickAt(nowMs: number, days: number, hour = 17): number {
  const d = new Date(nowMs);
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  if (d.getTime() - nowMs < 60 * 60_000) {
    d.setTime(nowMs + 60 * 60_000);
    if (d.getMinutes() || d.getSeconds() || d.getMilliseconds()) d.setHours(d.getHours() + 1, 0, 0, 0);
  }
  return d.getTime();
}
