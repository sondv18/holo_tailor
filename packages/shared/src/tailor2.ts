// SPDX-License-Identifier: GPL-3.0-or-later
// Khách hàng, thu chi, tiền công, báo cáo (docs/02-dac-ta.md mục 6–8). Tiền là số nguyên đồng.
import { z } from 'zod';
import { type JobKind, type JobStatus, type MeasureSetDto, type PayMethod, PAY_METHODS, type Stage } from './tailor.ts';

const str = (max: number) => z.string().trim().max(max);
const money = z.number().int().min(0).max(1_000_000_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ');

// ---------- khách hàng
export const CustomerInput = z.object({
  name: str(80).default(''),
  phone: str(20)
    .default('')
    .transform((v) => v.replace(/[^\d+]/g, '')),
  note: str(500).default(''),
});
export interface CustomerDto {
  id: string;
  name: string;
  phone: string;
  note: string;
  /** Số đơn (không tính đơn hủy) và tổng tiền các đơn đã trả. */
  visits: number;
  spent: number;
  lastVisitAt: number | null;
  createdAt: number;
}

// ---------- thu chi
export const CASH_KINDS = ['in', 'out'] as const;
export type CashKind = (typeof CASH_KINDS)[number];
/** Nhóm gợi ý; người dùng gõ nhóm khác được. */
export const CASH_CATEGORIES: Record<CashKind, string[]> = {
  in: ['Bán vải lẻ', 'Thu khác'],
  out: ['Mặt bằng', 'Điện nước', 'Kim chỉ, dụng cụ', 'Sửa máy may', 'Lương', 'Tạm ứng', 'Nộp ngân hàng', 'Chi khác'],
};
export const CashEntryInput = z.object({
  kind: z.enum(CASH_KINDS),
  category: str(60).min(1, 'Chọn nhóm thu chi'),
  amount: money.min(1, 'Nhập số tiền'),
  method: z.enum(PAY_METHODS).default('cash'),
  note: str(300).default(''),
  day: day.optional(),
});
export interface CashEntryDto {
  id: string;
  day: string;
  kind: CashKind;
  category: string;
  amount: number;
  method: PayMethod;
  note: string;
  createdBy: string | null;
  createdAt: number;
}
export const CashCountInput = z.object({ day, counted: money, note: str(300).default('') });
export interface CashBookDto {
  day: string;
  /** Tồn đầu ngày = số kiểm két gần nhất trước ngày này (0 nếu chưa kiểm lần nào). */
  opening: number;
  openingFrom: string | null;
  /** Tiền mặt thu của đơn may (cọc, thu khi giao) trừ tiền mặt hoàn lại. */
  ticketCash: number;
  cashIn: number;
  cashOut: number;
  expected: number;
  count: { counted: number; expected: number; diff: number; note: string; by: string | null; at: number } | null;
  entries: CashEntryDto[];
  /** Ngoài tiền mặt: chuyển khoản, thẻ của đơn trong ngày (để đối chiếu sao kê). */
  ticketTransfer: number;
  ticketCard: number;
}

// ---------- tiền công
export const PAYROLL_KINDS = ['bonus', 'penalty', 'advance', 'salary'] as const;
export type PayrollKind = (typeof PAYROLL_KINDS)[number];
export const PAYROLL_KIND_LABELS: Record<PayrollKind, string> = { bonus: 'Thưởng', penalty: 'Phạt', advance: 'Tạm ứng', salary: 'Lương cứng' };
/** Lương cứng mỗi tháng của thợ, áp dụng từ ngày `from`. Bảng tiền công chia theo số ngày của kỳ trong tháng. */
export const StaffSalaryInput = z.object({ amount: money, from: day });
export interface StaffSalaryDto {
  /** Mức đang áp dụng hôm nay (0 = không có lương cứng). */
  amount: number;
  history: { from: string; amount: number; by: string | null }[];
}

export const PayrollItemInput = z.object({
  staffId: z.string().min(1).max(64),
  day,
  kind: z.enum(PAYROLL_KINDS),
  amount: money.min(1, 'Nhập số tiền'),
  note: str(300).default(''),
});
export interface PayrollItemDto {
  id: string;
  staffId: string;
  staffName: string;
  day: string;
  kind: PayrollKind;
  amount: number;
  note: string;
  createdBy: string | null;
  createdAt: number;
}
export interface PayrollRowDto {
  staffId: string;
  name: string;
  /** Số sản phẩm-công đoạn đã làm xong trong kỳ. */
  pieces: number;
  /** Tiền công công đoạn (TC-02): đơn giá × số lượng, ghi lúc báo xong. */
  wage: number;
  bonus: number;
  penalty: number;
  advance: number;
  salary: number;
  /** Còn nhận = tiền công + thưởng + lương cứng − phạt − tạm ứng. */
  net: number;
}
export interface PayrollDto {
  from: string;
  to: string;
  rows: PayrollRowDto[];
  total: Omit<PayrollRowDto, 'staffId' | 'name'>;
  items: PayrollItemDto[];
  /** Công đoạn đã làm trong kỳ (chi tiết tiền công). */
  tasks: { id: string; staffId: string; day: string; jobCode: string; lineName: string; stage: Stage; qty: number; rate: number; amount: number; rework: boolean }[];
  /** Kỳ đã chốt giao với khoảng đang xem. */
  closed: PayrollPeriodDto[];
}
export const PeriodInput = z.object({ from: day, to: day }).refine((p) => p.from <= p.to, { message: 'Ngày bắt đầu phải trước ngày kết thúc' });
export const ReopenInput = z.object({ reason: str(300).min(1, 'Nhập lý do mở chốt') });
export interface PayrollPeriodDto {
  id: string;
  from: string;
  to: string;
  status: 'closed' | 'reopened';
  closedBy: string | null;
  closedAt: number;
  reopenedBy: string | null;
  reopenedAt: number | null;
  reopenReason: string | null;
}

export function payrollNet(r: Pick<PayrollRowDto, 'wage' | 'bonus' | 'salary' | 'penalty' | 'advance'>): number {
  return r.wage + r.bonus + r.salary - r.penalty - r.advance;
}

// ---------- báo cáo (BR-25)
export interface ReportDto {
  from: string;
  to: string;
  /** Đơn nhận trong kỳ, đơn trả trong kỳ, đơn hủy trong kỳ. */
  received: number;
  delivered: number;
  cancelled: number;
  /** Sản phẩm (món) đã giao trong kỳ. */
  pieces: number;
  /** Doanh thu = tiền phải trả của đơn đã trả trong kỳ (sau giảm giá). */
  revenue: number;
  byKind: Record<JobKind, { jobs: number; revenue: number }>;
  /** Tiền may, sửa, phát sinh và tiền vải phụ liệu (sau giảm giá phân bổ). */
  sewingRevenue: number;
  materialRevenue: number;
  discount: number;
  /** Giá vốn vải, phụ liệu của đơn trả trong kỳ. */
  materialCost: number;
  /** Tiền công công đoạn làm trong kỳ. */
  wages: number;
  grossProfit: number;
  refunds: number;
  byMethod: Record<PayMethod, number>;
  byDay: { day: string; received: number; delivered: number; revenue: number }[];
  byStaff: { staffId: string; name: string; pieces: number; wage: number; rework: number; byStage: Partial<Record<Stage, number>> }[];
  /** Số ngày trung bình từ nhận đơn đến Chờ trả. */
  avgLeadDays: number;
  onTimeRate: number | null;
  /** Lần thử trung bình mỗi đơn may đo đã trả, số lần sửa sau thử, kiểm tra không đạt. */
  avgFittings: number;
  alterAfterFitting: number;
  qcFailed: number;
  topGarments: { name: string; qty: number; amount: number }[];
  fabricUsage: { name: string; unit: string; qty: number; cost: number }[];
  lowStock: { id: string; name: string; unit: string; stock: number; minStock: number }[];
  /** Lãi từng đơn đã trả trong kỳ: doanh thu − vải phụ liệu − tiền công. */
  orderProfit: { id: string; code: string; customer: string; revenue: number; materialCost: number; wage: number; profit: number }[];
  overdue: { id: string; code: string; customer: string; promisedAt: number; status: JobStatus }[];
  wip: Record<JobStatus, number>;
  cash: { kind: CashKind; category: string; amount: number }[];
  cashIn: number;
  cashOut: number;
  /** Lãi lỗ đơn giản = lãi gộp − tiền công + thu khác − chi. */
  profit: number;
  newCustomers: number;
}

export interface CustomerDetailDto extends CustomerDto {
  /** Bộ số đo mới nhất theo loại và toàn bộ lịch sử. */
  measures: MeasureSetDto[];
}
