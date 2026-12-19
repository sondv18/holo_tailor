// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ kiện cho checklist người mới, đọc từ API có sẵn của HOLO Tailor (chỉ GET, không sửa server).
// Mỗi dữ kiện đọc riêng: lỗi/thiếu quyền => undefined (coi như chưa biết, việc đó chưa đánh dấu).
import { apiGet } from './adapter.ts';
import type { Facts, Viewer } from './types.ts';

async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

export async function loadFacts(v: Viewer): Promise<Facts> {
  const has = (p: string) => v.permissions.includes(p);
  const [shop, services, staff, jobs, done] = await Promise.all([
    safe(() => apiGet<{ phone?: string | null; address?: string | null }>('/shop')),
    safe(() => apiGet<unknown[]>('/services')),
    safe(() => apiGet<{ active: boolean; isTech: boolean }[]>('/staff')),
    has('job.view') ? safe(() => apiGet<unknown[]>('/jobs?filter=all')) : undefined,
    has('job.view') ? safe(() => apiGet<unknown[]>('/jobs?filter=done')) : undefined,
  ]);
  return {
    shopInfo: shop ? !!(shop.phone?.trim() || shop.address?.trim()) : undefined,
    hasService: Array.isArray(services) ? services.length > 0 : undefined,
    hasTailor: Array.isArray(staff) ? staff.some((s) => s.active && s.isTech) : undefined,
    hasJob: Array.isArray(jobs) ? jobs.length > 0 : undefined,
    hasDelivered: Array.isArray(done) ? done.length > 0 : undefined,
  };
}
