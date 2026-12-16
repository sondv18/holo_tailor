// SPDX-License-Identifier: GPL-3.0-or-later
// Vai trò và quyền của tiệm may (docs/02-dac-ta.md mục 9).

export type SystemRole = 'owner' | 'manager' | 'cashier' | 'tailor' | 'storekeeper';
export const SYSTEM_ROLES: SystemRole[] = ['owner', 'manager', 'cashier', 'tailor', 'storekeeper'];

export const ROLE_LABELS: Record<SystemRole, string> = {
  owner: 'Chủ tiệm',
  manager: 'Quản lý',
  cashier: 'Tiếp khách, thu ngân',
  tailor: 'Thợ may',
  storekeeper: 'Thủ kho vải',
};

export type Permission =
  | 'job.view' // xem đơn, bảng việc
  | 'job.create' // nhận đơn, sửa thông tin đơn, danh sách đồng phục
  | 'job.work' // báo xong công đoạn, chuyển tiến độ, ghi kết quả thử
  | 'job.assign' // giao công đoạn cho thợ, thêm công đoạn làm lại
  | 'job.approve' // lập phát sinh, ghi nhận khách duyệt / từ chối
  | 'job.qc' // kiểm tra chất lượng trước khi chờ trả
  | 'job.deliver' // giao hàng, thu tiền, cọc
  | 'job.price' // sửa giá khác bảng giá, giảm giá
  | 'job.cancel' // hủy đơn, hoàn tiền
  | 'measure.edit' // đo, chỉnh số đo khách
  | 'material.issue' // xuất / hoàn vải, phụ liệu theo đơn
  | 'stock.manage' // danh mục vải, nhập kho, kiểm kê
  | 'cash.manage' // thu chi, kiểm két
  | 'payroll.view_all'
  | 'payroll.manage'
  | 'payroll.close'
  | 'report.view'
  | 'customer.manage'
  | 'catalog.manage' // bảng giá mẫu, hạng mục sửa, nhân viên
  | 'settings.manage'
  | 'users.manage';

const MATRIX: Record<SystemRole, Permission[]> = {
  owner: [
    'job.view',
    'job.create',
    'job.work',
    'job.assign',
    'job.approve',
    'job.qc',
    'job.deliver',
    'job.price',
    'job.cancel',
    'measure.edit',
    'material.issue',
    'stock.manage',
    'cash.manage',
    'payroll.view_all',
    'payroll.manage',
    'payroll.close',
    'report.view',
    'customer.manage',
    'catalog.manage',
    'settings.manage',
    'users.manage',
  ],
  manager: [
    'job.view',
    'job.create',
    'job.work',
    'job.assign',
    'job.approve',
    'job.qc',
    'job.deliver',
    'job.price',
    'job.cancel',
    'measure.edit',
    'material.issue',
    'stock.manage',
    'cash.manage',
    'payroll.view_all',
    'payroll.manage',
    'report.view',
    'customer.manage',
  ],
  cashier: ['job.view', 'job.create', 'job.approve', 'job.deliver', 'measure.edit', 'customer.manage'],
  tailor: ['job.view', 'job.work', 'measure.edit', 'material.issue'],
  storekeeper: ['job.view', 'material.issue', 'stock.manage'],
};

export function roleCan(role: SystemRole, p: Permission): boolean {
  return MATRIX[role]?.includes(p) ?? false;
}

export function permissionsOf(role: SystemRole): Permission[] {
  return [...(MATRIX[role] ?? [])];
}

export const isOwner = (r: SystemRole) => r === 'owner';
