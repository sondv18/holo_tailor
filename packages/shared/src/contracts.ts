// SPDX-License-Identifier: GPL-3.0-or-later
// Schema dữ liệu vào (Zod) và kiểu dữ liệu trả về (DTO) dùng chung cho server và giao diện.
import { z } from 'zod';
import type { Permission, SystemRole } from './roles.ts';

const str = (max: number) => z.string().trim().max(max);

export interface ApiErrorDto {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

// ---------- xác thực
export const SetupInput = z.object({
  fullName: str(100).min(1),
  username: str(60).min(3).regex(/^[a-zA-Z0-9._@-]+$/, 'Tên đăng nhập chỉ gồm chữ không dấu, số và . _ @ -'),
  password: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(200),
  setupToken: z.string().max(200).optional(),
});
export const LoginInput = z.object({ username: str(60).min(1), password: z.string().min(1).max(200) });
export const ChangePasswordInput = z.object({ current: z.string().min(1), next: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(200) });

export interface MeDto {
  id: string;
  username: string;
  fullName: string;
  role: SystemRole;
  /** Quyền của vai trò, để giao diện ẩn/hiện chức năng (máy chủ vẫn kiểm lại). */
  permissions: Permission[];
  csrfToken: string;
}

// ---------- người dùng
export const UserInput = z.object({
  username: SetupInput.shape.username,
  fullName: str(100).min(1),
  role: z.enum(['manager', 'cashier', 'tailor', 'storekeeper']),
  password: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(200).optional(),
  active: z.boolean().default(true),
});
export interface UserDto {
  id: string;
  username: string;
  fullName: string;
  role: SystemRole;
  active: boolean;
  lastLoginAt: number | null;
  createdAt: number;
}

// ---------- thông tin tiệm
export const ShopInput = z.object({
  name: str(120).min(1, 'Nhập tên tiệm'),
  address: str(300).default(''),
  phone: str(30).default(''),
  /** Múi giờ tính ngày của phiếu; trống = múi giờ của máy chạy phần mềm. */
  timezone: str(60).default(''),
  /** Tài khoản nhận chuyển khoản (hiện mã VietQR trên phiếu). */
  bankBin: str(6).default(''),
  bankAccountNo: str(19).default(''),
  bankAccountName: str(60).default(''),
  /** Khổ giấy in biên nhận (máy in nhiệt) và có tự in sau khi tiếp nhận không. */
  paperWidth: z.enum(['80', '58']).default('80'),
  autoPrint: z.boolean().default(false),
  /** Lời cảm ơn cuối phiếu in. */
  receiptFooter: str(200).default(''),
  /** Cọc tối thiểu khuyến nghị cho đơn may đo, đồng phục, phần trăm tổng tiền (BR-17): cọc thấp hơn thì cảnh báo. */
  minDepositPct: z.number().int().min(0).max(100).default(30),
  /** Số ngày hẹn trả mặc định khi nhận đơn may đo / sửa nhanh. */
  tailorDays: z.number().int().min(0).max(365).default(7),
  alterDays: z.number().int().min(0).max(60).default(2),
  /** Điều khoản in trên biên nhận (thời hạn nhận hàng, vải khách mang…). */
  intakeTerms: str(1000).default(''),
});
export type ShopDto = z.infer<typeof ShopInput>;
