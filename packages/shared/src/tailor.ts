// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ tiệm may, sửa quần áo (docs/02-dac-ta.md): bảng giá mẫu và hạng mục sửa, nhân viên, vải và phụ liệu,
// SỐ ĐO theo bộ có lịch sử, ĐƠN MAY nhiều trạng thái với công đoạn, hẹn thử, phát sinh, giao từng món.
// Tiền là số nguyên đồng, thời gian là mili-giây UTC. Số mét vải làm tròn 2 chữ số thập phân.
import { z } from 'zod';

const str = (max: number) => z.string().trim().max(max);
const money = z.number().int().min(0).max(1_000_000_000);
const id = z.string().min(1).max(64);
const optId = z
  .string()
  .max(64)
  .nullish()
  .transform((v) => v || null);
const clientKey = z.string().min(8).max(64);
/** Số lượng vải (mét) hoặc phụ liệu: tối đa 2 chữ số thập phân. */
const qty2 = z
  .number()
  .min(0.01)
  .max(100000)
  .transform((v) => r2(v));

/** Làm tròn 2 chữ số thập phân (mét vải), tránh sai số cộng trừ số thực. */
export const r2 = (v: number) => Math.round(v * 100) / 100;

// ---------- công đoạn
export const STAGES = ['cut', 'sew', 'overlock', 'button', 'press', 'alter'] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABELS: Record<Stage, string> = {
  cut: 'Cắt',
  sew: 'May',
  overlock: 'Vắt sổ',
  button: 'Đính cúc',
  press: 'Là',
  alter: 'Sửa đồ',
};
/** Công đoạn của hàng may đo (sửa nhanh chỉ có công đoạn Sửa). */
export const TAILOR_STAGES: Stage[] = ['cut', 'sew', 'overlock', 'button', 'press'];

// ---------- loại sản phẩm và bộ số đo
export const GARMENT_TYPES = ['shirt', 'pants', 'dress', 'aodai', 'vest', 'other'] as const;
export type GarmentType = (typeof GARMENT_TYPES)[number];
export const GARMENT_TYPE_LABELS: Record<GarmentType, string> = {
  shirt: 'Áo',
  pants: 'Quần',
  dress: 'Váy',
  aodai: 'Áo dài',
  vest: 'Vest',
  other: 'Khác',
};
/** Bộ số đo lưu theo loại (khác: không có bộ số đo). */
export const MEASURE_KINDS = ['shirt', 'pants', 'dress', 'aodai', 'vest'] as const;
export type MeasureKind = (typeof MEASURE_KINDS)[number];
export const MEASURE_FIELD_LABELS: Record<string, string> = {
  neck: 'Vòng cổ',
  shoulder: 'Rộng vai',
  chest: 'Vòng ngực',
  bust: 'Vòng ngực',
  waist: 'Vòng eo',
  hip: 'Vòng mông',
  armhole: 'Vòng nách',
  bicep: 'Bắp tay',
  sleeve: 'Dài tay',
  length: 'Dài',
  thigh: 'Vòng đùi',
  knee: 'Vòng gối',
  hem: 'Rộng ống',
  crotch: 'Vòng đáy',
  bustHeight: 'Hạ ngực',
  waistHeight: 'Hạ eo',
};
export const MEASURE_FIELDS: Record<MeasureKind, string[]> = {
  shirt: ['neck', 'shoulder', 'chest', 'waist', 'hip', 'armhole', 'bicep', 'sleeve', 'length'],
  pants: ['waist', 'hip', 'thigh', 'knee', 'hem', 'crotch', 'length'],
  dress: ['shoulder', 'bust', 'waist', 'hip', 'armhole', 'sleeve', 'length'],
  aodai: ['neck', 'shoulder', 'bust', 'waist', 'hip', 'armhole', 'sleeve', 'bustHeight', 'waistHeight', 'length'],
  vest: ['neck', 'shoulder', 'chest', 'waist', 'hip', 'armhole', 'sleeve', 'length'],
};
export const isMeasureKind = (g: string): g is MeasureKind => (MEASURE_KINDS as readonly string[]).includes(g);

/** Số đo một bộ: tên số đo → cm (0 < x ≤ 300, 1 chữ số thập phân). */
export const MeasureValues = z.record(
  z.string().max(30),
  z
    .number()
    .min(0)
    .max(300)
    .transform((v) => Math.round(v * 10) / 10),
);
export type MeasureValuesT = Record<string, number>;
export const MeasureInput = z.object({
  kind: z.enum(MEASURE_KINDS),
  values: MeasureValues,
  note: str(300).default(''),
});
export interface MeasureSetDto {
  id: string;
  customerId: string;
  kind: MeasureKind;
  version: number;
  values: MeasureValuesT;
  note: string;
  /** Đơn và lần thử đã chỉnh số đo (nếu có). */
  jobCode: string | null;
  by: string | null;
  at: number;
}
/** Số đo khác nhau giữa hai phiên bản (lịch sử thay đổi). */
export function measureDiff(before: MeasureValuesT | null, after: MeasureValuesT): { field: string; before: number | null; after: number | null }[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after)]);
  const out: { field: string; before: number | null; after: number | null }[] = [];
  for (const k of keys) {
    const b = before?.[k] ?? null;
    const a = after[k] ?? null;
    if (b !== a) out.push({ field: k, before: b, after: a });
  }
  return out;
}

// ---------- bảng giá: mẫu may đo và hạng mục sửa nhanh
export const SERVICE_KINDS = ['tailor', 'alter'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];
export const SERVICE_KIND_LABELS: Record<ServiceKind, string> = { tailor: 'May đo', alter: 'Sửa quần áo' };
export const StageRates = z.object(Object.fromEntries(STAGES.map((s) => [s, money.default(0)])) as Record<Stage, z.ZodDefault<typeof money>>);
export type StageRatesT = Record<Stage, number>;

export const ServiceInput = z.object({
  name: str(120).min(1, 'Nhập tên mẫu hoặc hạng mục'),
  kind: z.enum(SERVICE_KINDS).default('tailor'),
  garmentType: z.enum(GARMENT_TYPES).default('other'),
  groupName: str(60).default(''),
  /** Giá may (tiền công may cho khách, chưa gồm vải tiệm) hoặc giá sửa một món. */
  price: money,
  /** Tiền công thợ mỗi sản phẩm theo công đoạn (TC-01); 0 = mẫu này không có công đoạn đó. */
  stageRates: StageRates.default(Object.fromEntries(STAGES.map((s) => [s, 0])) as StageRatesT),
  /** Số mét vải dự kiến một sản phẩm (gợi ý khi lấy vải tiệm). */
  fabricMeters: z.number().min(0).max(100).default(0),
  sort: z.number().int().min(0).max(100000).default(0),
  active: z.boolean().default(true),
});
export interface ServiceDto extends z.infer<typeof ServiceInput> {
  id: string;
}

// ---------- nhân viên
export const StaffInput = z.object({
  name: str(80).min(1, 'Nhập tên nhân viên'),
  phone: str(30).default(''),
  /** Tài khoản đăng nhập của chính nhân viên (không bắt buộc): để thợ thấy việc của mình, tiền công của mình. */
  userId: optId,
  sort: z.number().int().min(0).max(100000).default(0),
  active: z.boolean().default(true),
  /** Thợ may: được giao công đoạn. Không phải thợ: chỉ để tính lương cứng. */
  isTech: z.boolean().default(true),
});
export interface StaffDto extends z.infer<typeof StaffInput> {
  id: string;
}

// ---------- vải và phụ liệu
export const MATERIAL_KINDS = ['fabric', 'notion'] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];
export const MATERIAL_KIND_LABELS: Record<MaterialKind, string> = { fabric: 'Vải', notion: 'Phụ liệu' };
export const MaterialInput = z.object({
  sku: str(40).default(''),
  name: str(160).min(1, 'Nhập tên vải hoặc phụ liệu'),
  kind: z.enum(MATERIAL_KINDS).default('fabric'),
  color: str(60).default(''),
  /** Vải tính theo mét; phụ liệu theo cái, cuộn, bộ… */
  unit: str(20).default('m'),
  /** Giá bán cho khách mỗi đơn vị. */
  price: money,
  minStock: z.number().min(0).max(1_000_000).default(0),
  active: z.boolean().default(true),
});
export interface MaterialDto extends z.infer<typeof MaterialInput> {
  id: string;
  stock: number;
  /** Giá vốn bình quân hiện tại (BR-13). */
  cost: number;
  /** Đã ghi trên đơn đang mở mà chưa xuất kho. */
  reserved: number;
}
export const StockInInput = z.object({
  clientKey,
  materialId: id,
  qty: qty2,
  unitCost: money,
  supplier: str(120).default(''),
  note: str(300).default(''),
});
export const StockAdjustInput = z.object({
  materialId: id,
  /** Số lượng thực tế sau kiểm kê. */
  counted: z
    .number()
    .min(0)
    .max(1_000_000)
    .transform((v) => r2(v)),
  reason: str(300).min(1, 'Nhập lý do điều chỉnh'),
});
export type StockMoveKind = 'in' | 'issue' | 'return' | 'adjust';
export interface StockMoveDto {
  id: string;
  materialId: string;
  materialName: string;
  kind: StockMoveKind;
  qty: number;
  unitCost: number;
  jobId: string | null;
  jobCode: string | null;
  note: string;
  by: string | null;
  at: number;
}

// ---------- đơn may
export const JOB_KINDS = ['tailor', 'alter', 'uniform'] as const;
export type JobKind = (typeof JOB_KINDS)[number];
export const JOB_KIND_LABELS: Record<JobKind, string> = { tailor: 'May đo', alter: 'Sửa nhanh', uniform: 'Đồng phục' };

export const JOB_STATUSES = ['received', 'sewing', 'fitting', 'altering', 'qc', 'ready', 'delivered', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  received: 'Đã nhận',
  sewing: 'Đang may',
  fitting: 'Chờ thử',
  altering: 'Sửa sau thử',
  qc: 'Kiểm tra',
  ready: 'Chờ trả',
  delivered: 'Đã trả',
  cancelled: 'Đã hủy',
};
export const JOB_STATUS_COLORS: Record<JobStatus, string> = {
  received: 'slate',
  sewing: 'blue',
  fitting: 'amber',
  altering: 'violet',
  qc: 'teal',
  ready: 'emerald',
  delivered: 'slate',
  cancelled: 'red',
};
/** Đơn còn trong tiệm (chưa trả, chưa hủy). */
export const OPEN_STATUSES: JobStatus[] = ['received', 'sewing', 'fitting', 'altering', 'qc', 'ready'];
/** Đơn chưa xong (trễ hẹn tính trên nhóm này). */
export const WORK_STATUSES: JobStatus[] = ['received', 'sewing', 'fitting', 'altering', 'qc'];
export const isFinal = (s: JobStatus) => s === 'delivered' || s === 'cancelled';

/**
 * Chuyển trạng thái bằng tay (BR-06). Các bước khác đi qua thao tác riêng:
 * ghi kết quả thử → altering / sewing / qc; kiểm tra chất lượng → ready / altering; trả → delivered; hủy → cancelled.
 */
export const JOB_FLOW: Record<JobStatus, JobStatus[]> = {
  received: ['sewing'],
  sewing: ['fitting', 'qc'],
  fitting: ['sewing'],
  altering: ['fitting', 'qc'],
  qc: [],
  ready: ['altering'],
  delivered: [],
  cancelled: [],
};

export const PAY_METHODS = ['cash', 'transfer', 'card'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const PAY_METHOD_LABELS: Record<PayMethod, string> = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', card: 'Thẻ' };

export const APPROVAL_CHANNELS = ['in_store', 'phone', 'message'] as const;
export type ApprovalChannel = (typeof APPROVAL_CHANNELS)[number];
export const APPROVAL_CHANNEL_LABELS: Record<ApprovalChannel, string> = { in_store: 'Tại tiệm', phone: 'Gọi điện', message: 'Tin nhắn' };

export const FABRIC_SOURCES = ['none', 'customer', 'shop'] as const;
export type FabricSource = (typeof FABRIC_SOURCES)[number];
export const FABRIC_SOURCE_LABELS: Record<FabricSource, string> = { none: 'Không dùng vải', customer: 'Vải khách mang', shop: 'Vải tiệm' };

export const LINE_KINDS = ['garment', 'alter', 'material', 'extra'] as const;
export type LineKind = (typeof LINE_KINDS)[number];
export const LINE_KIND_LABELS: Record<LineKind, string> = { garment: 'Sản phẩm may', alter: 'Hạng mục sửa', material: 'Vải, phụ liệu', extra: 'Phát sinh' };
export type LineState = 'pending' | 'approved' | 'declined';

const promised = z.number().int().min(0).nullish().transform((v) => v || null);

export const LineInput = z.object({
  kind: z.enum(LINE_KINDS),
  /** Mẫu may (garment) hoặc hạng mục sửa (alter). */
  serviceId: optId,
  /** Vải hoặc phụ liệu của tiệm (material). */
  materialId: optId,
  /** Tên tự nhập (phát sinh, hoặc ghi rõ kiểu dáng). */
  name: str(160).default(''),
  /** Kiểu dáng, yêu cầu riêng của sản phẩm (cổ, túi, xẻ tà…). */
  style: str(500).default(''),
  /** Số lượng: sản phẩm, món sửa; mét vải hoặc số phụ liệu. */
  qty: z
    .number()
    .min(0.01)
    .max(10000)
    .transform((v) => r2(v))
    .default(1),
  /** Giá bán; bỏ trống = giá danh mục. Khác danh mục cần quyền sửa giá (BR-08). */
  price: money.optional(),
  /** Vải cho sản phẩm may (BR-11). */
  fabricSource: z.enum(FABRIC_SOURCES).default('none'),
  /** Vải khách mang: mô tả và số mét nhận. */
  fabricNote: str(200).default(''),
  fabricMeters: z.number().min(0).max(1000).default(0),
  /** Dòng vải tiệm gắn với sản phẩm nào (thứ tự dòng trong cùng yêu cầu, hoặc id dòng đã có). */
  forLine: z.union([z.number().int().min(0).max(100), id]).nullish(),
});
export type LineInputT = z.infer<typeof LineInput>;

export const UniformPersonInput = z.object({
  name: str(80).min(1, 'Nhập tên người mặc'),
  size: str(20).default(''),
  note: str(200).default(''),
});

export const JobCreateInput = z.object({
  /** Chống tạo trùng khi bấm hai lần hoặc mạng gửi lại (BR-03). */
  clientKey,
  kind: z.enum(JOB_KINDS).default('tailor'),
  /** Khách cũ (id) hoặc khách mới (tên, số điện thoại) (BR-01). */
  customerId: optId,
  customerName: str(80).default(''),
  customerPhone: str(20)
    .default('')
    .transform((v) => v.replace(/[^\d+]/g, '')),
  /** Đơn đồng phục: tên cơ quan, lớp, công ty. */
  organization: str(120).default(''),
  /** Yêu cầu chung, kiểu dáng, ghi chú cho thợ. */
  request: str(1000).default(''),
  intakeNote: str(500).default(''),
  /** Hẹn trả (BR-15). */
  promisedAt: promised,
  /** Hẹn thử lần 1 (không bắt buộc, BR-16). */
  fittingAt: promised,
  lines: z.array(LineInput).min(1, 'Thêm ít nhất một sản phẩm hoặc hạng mục').max(60),
  /** Đơn đồng phục: danh sách người mặc theo thứ tự dòng sản phẩm (BR-22). */
  people: z
    .array(z.object({ line: z.number().int().min(0).max(100), list: z.array(UniformPersonInput).max(1000) }))
    .max(30)
    .default([]),
  discount: money.default(0),
  discountReason: str(300).default(''),
  /** Cọc lúc nhận đơn (BR-17). */
  deposit: z.object({ method: z.enum(PAY_METHODS), amount: money }).nullish(),
});
export const JobEditInput = z.object({
  customerId: optId,
  customerName: str(80).default(''),
  customerPhone: str(20)
    .default('')
    .transform((v) => v.replace(/[^\d+]/g, '')),
  organization: str(120).default(''),
  request: str(1000).default(''),
  intakeNote: str(500).default(''),
  promisedAt: promised,
  reason: str(300).min(1, 'Nhập lý do sửa đơn'),
});
export const JobStatusInput = z.object({
  /** Trạng thái người dùng đang thấy: khác trạng thái thật thì báo xung đột (BR-06). */
  from: z.enum(JOB_STATUSES),
  to: z.enum(JOB_STATUSES),
  note: str(500).default(''),
});
/** Phát sinh sau khi nhận đơn: chờ khách duyệt (BR-09). */
export const ExtrasInput = z.object({ lines: z.array(LineInput).min(1).max(20), note: str(300).default('') });
export const ApproveInput = z.object({
  approve: z.array(id).max(60).default([]),
  decline: z.array(id).max(60).default([]),
  channel: z.enum(APPROVAL_CHANNELS).default('in_store'),
  note: str(300).default(''),
});
export const DiscountInput = z.object({ discount: money, reason: str(300).default('') });
export const LineMeasureInput = z.object({ lineId: id, measureSetId: optId });

// công đoạn
export const TaskAssignInput = z.object({ taskIds: z.array(id).min(1).max(200), staffId: id, note: str(300).default('') });
export const TaskDoneInput = z.object({
  clientKey,
  /** Số sản phẩm làm xong lần này (đồng phục làm dần); bỏ trống = làm hết phần còn lại. */
  qty: z.number().int().min(1).max(10000).optional(),
});
export const TaskUndoInput = z.object({ reason: str(300).min(1, 'Nhập lý do') });
export const TaskAddInput = z.object({
  lineId: id,
  stage: z.enum(STAGES),
  qty: z.number().int().min(1).max(10000).default(1),
  /** Bỏ trống = đơn giá công đoạn của mẫu (sửa sau thử: đơn giá Sửa). */
  rate: money.optional(),
  staffId: optId,
  /** Làm lại do thử chưa vừa hoặc kiểm tra không đạt. */
  rework: z.boolean().default(true),
  note: str(300).default(''),
});

// hẹn thử
export const FittingInput = z.object({ scheduledAt: z.number().int().min(0), note: str(300).default('') });
export const FittingResultInput = z.object({
  from: z.literal('fitting'),
  result: z.enum(['ok', 'alter']),
  note: str(500).default(''),
  /** Chỉnh số đo sau khi thử: tạo phiên bản số đo mới cho khách và gắn vào sản phẩm (BR-05). */
  adjust: z.array(z.object({ lineId: id, values: MeasureValues })).max(20).default([]),
  /** Hẹn thử lần sau (khi còn phải sửa). */
  nextFittingAt: promised,
});
export const QcInput = z.object({ from: z.literal('qc'), pass: z.boolean(), note: str(500).default('') });

export const PeopleInput = z.object({ lineId: id, people: z.array(UniformPersonInput.extend({ id: optId })).max(1000) });

export const IssueInput = z.object({ clientKey, lineId: id, qty: qty2 });
export const ReturnInput = z.object({ lineId: id, qty: qty2, reason: str(300).min(1, 'Nhập lý do hoàn kho') });
export const PaymentInput = z.object({ clientKey, method: z.enum(PAY_METHODS), amount: money.min(1, 'Nhập số tiền'), note: str(300).default('') });
export const RefundInput = z.object({ clientKey, method: z.enum(PAY_METHODS), amount: money.min(1, 'Nhập số tiền'), reason: str(300).min(1, 'Nhập lý do hoàn tiền') });
/** Giao từng món trước khi xong cả đơn (BR-19). */
export const HandoverInput = z.object({
  clientKey,
  items: z.array(z.object({ lineId: id, qty: z.number().int().min(1).max(10000) })).max(60).default([]),
  /** Đồng phục: giao theo người. */
  personIds: z.array(id).max(1000).default([]),
  receiverName: str(80).min(1, 'Nhập tên người nhận'),
  payments: z.array(z.object({ method: z.enum(PAY_METHODS), amount: money })).max(3).default([]),
  note: str(300).default(''),
});
export const DeliverInput = z.object({
  clientKey,
  from: z.literal('ready'),
  /** Thu nốt khi trả; tổng phải bằng số còn phải trả (BR-18). */
  payments: z.array(z.object({ method: z.enum(PAY_METHODS), amount: money })).max(3).default([]),
  refundMethod: z.enum(PAY_METHODS).default('cash'),
  receiverName: str(80).min(1, 'Nhập tên người nhận'),
  receiverPhone: str(20).default(''),
  note: str(300).default(''),
});
export const JobCancelInput = z.object({
  reason: str(300).min(1, 'Nhập lý do hủy đơn'),
  refundMethod: z.enum(PAY_METHODS).default('cash'),
});
export const NoteInput = z.object({ note: str(1000).min(1, 'Nhập ghi chú') });
export const PHOTO_KINDS = ['sample', 'fabric', 'fitting', 'delivery'] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];
export const PHOTO_KIND_LABELS: Record<PhotoKind, string> = { sample: 'Ảnh mẫu', fabric: 'Ảnh vải', fitting: 'Ảnh thử', delivery: 'Ảnh giao' };
export const PhotoInput = z.object({
  kind: z.enum(PHOTO_KINDS).default('sample'),
  /** data:image/jpeg;base64,… đã thu nhỏ ở máy khách (BR-04). */
  dataUrl: z.string().max(2_200_000),
  caption: str(120).default(''),
});

export const JOB_FILTERS = ['open', 'mine', 'overdue', 'fitting_today', 'ready', 'pending', 'done', 'cancelled', 'all'] as const;
export type JobFilter = (typeof JOB_FILTERS)[number];
export const JobListQuery = z.object({
  q: str(80).default(''),
  filter: z.enum(JOB_FILTERS).default('open'),
  status: z.enum(JOB_STATUSES).optional(),
  kind: z.enum(JOB_KINDS).optional(),
  staff: z.string().max(64).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export interface JobLineDto {
  id: string;
  kind: LineKind;
  serviceId: string | null;
  materialId: string | null;
  name: string;
  style: string;
  garmentType: GarmentType;
  qty: number;
  price: number;
  amount: number;
  state: LineState;
  round: number;
  fabricSource: FabricSource;
  fabricNote: string;
  fabricMeters: number;
  /** Dòng vải tiệm thuộc sản phẩm nào. */
  forLineId: string | null;
  measureSetId: string | null;
  measureVersion: number | null;
  issuedQty: number;
  /** Giá vốn vải, phụ liệu đã xuất (tổng). */
  cost: number;
  deliveredQty: number;
  decidedAt: number | null;
}
export interface JobTaskDto {
  id: string;
  lineId: string;
  lineName: string;
  stage: Stage;
  qty: number;
  rate: number;
  amount: number;
  staffId: string | null;
  staffName: string;
  status: 'todo' | 'done';
  rework: boolean;
  note: string;
  doneAt: number | null;
  doneDay: string | null;
}
export interface JobFittingDto {
  id: string;
  no: number;
  scheduledAt: number;
  doneAt: number | null;
  result: 'ok' | 'alter' | null;
  note: string;
  by: string | null;
}
export interface UniformPersonDto {
  id: string;
  lineId: string;
  name: string;
  size: string;
  note: string;
  deliveredAt: number | null;
}
export interface JobPaymentDto {
  id: string;
  kind: 'deposit' | 'payment' | 'refund';
  method: PayMethod;
  amount: number;
  note: string;
  day: string;
  by: string | null;
  at: number;
}
export type JobEventKind =
  | 'create'
  | 'status'
  | 'extra'
  | 'approve'
  | 'discount'
  | 'assign'
  | 'task'
  | 'task_undo'
  | 'fitting'
  | 'fitting_result'
  | 'measure'
  | 'qc'
  | 'people'
  | 'issue'
  | 'return'
  | 'payment'
  | 'refund'
  | 'handover'
  | 'deliver'
  | 'cancel'
  | 'edit'
  | 'note'
  | 'photo';
export interface JobEventDto {
  id: string;
  kind: JobEventKind;
  fromStatus: JobStatus | null;
  toStatus: JobStatus | null;
  note: string;
  by: string | null;
  at: number;
}
export interface JobListItemDto {
  id: string;
  code: string;
  kind: JobKind;
  status: JobStatus;
  customerName: string;
  customerPhone: string;
  organization: string;
  /** Tóm tắt sản phẩm: "Áo dài × 2, Quần âu × 1". */
  summary: string;
  pieces: number;
  promisedAt: number | null;
  /** Lần hẹn thử sắp tới chưa ghi kết quả. */
  nextFittingAt: number | null;
  overdue: boolean;
  fittingOverdue: boolean;
  tasksDone: number;
  tasksTotal: number;
  hasPending: boolean;
  due: number;
  paid: number;
  createdAt: number;
  statusAt: number;
  deliveredAt: number | null;
}
export interface JobDto extends JobListItemDto {
  day: string;
  customerId: string;
  request: string;
  intakeNote: string;
  discount: number;
  discountReason: string;
  approvedAmount: number;
  pendingAmount: number;
  balance: number;
  /** Giá vốn vải, phụ liệu đã xuất; tiền công công đoạn đã làm; lãi tạm tính của đơn (BR-25). */
  materialCost: number;
  laborCost: number;
  profit: number;
  receiverName: string;
  receiverPhone: string;
  cancelReason: string | null;
  createdBy: string | null;
  lines: JobLineDto[];
  tasks: JobTaskDto[];
  fittings: JobFittingDto[];
  people: UniformPersonDto[];
  payments: JobPaymentDto[];
  events: JobEventDto[];
  photos: { id: string; kind: PhotoKind; caption: string; at: number }[];
  /** Số đo khách đang gắn với từng sản phẩm (để in phiếu cho thợ). */
  measures: MeasureSetDto[];
}
export interface JobCreateResultDto {
  job: JobDto;
  /** Cảnh báo không chặn: cọc thấp hơn mức tối thiểu, chưa có số đo… */
  warnings: string[];
}

/** Tiền phải trả = tổng dòng đã duyệt − giảm giá. */
export function jobDue(approvedAmount: number, discount: number): number {
  return Math.max(0, approvedAmount - discount);
}

/** Tiền một dòng: số lượng × đơn giá, làm tròn đồng (vải tính theo mét lẻ). */
export const lineAmount = (qty: number, price: number) => Math.round(qty * price);

/** Ngày yyyy-mm-dd theo múi giờ (không phụ thuộc múi giờ của máy). */
export function dayOf(ms: number, timeZone?: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const get = (k: string) => p.find((x) => x.type === k)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Chia giảm giá cho các dòng theo tỷ lệ tiền, tổng khớp từng đồng. */
export function splitDiscount(amounts: number[], discount: number): number[] {
  const total = amounts.reduce((a, b) => a + b, 0);
  if (!total || !discount) return amounts.map(() => 0);
  const parts = amounts.map((a) => Math.floor((a * discount) / total));
  let rest = discount - parts.reduce((a, b) => a + b, 0);
  const order = amounts.map((a, i) => [a, i] as const).sort((x, y) => y[0] - x[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) {
    const i = order[k]![1];
    parts[i] = parts[i]! + 1;
  }
  return parts;
}

/** Giá vốn bình quân gia quyền sau khi nhập thêm (BR-13), làm tròn đồng. */
export function movingAverageCost(stock: number, cost: number, inQty: number, inCost: number): number {
  const base = Math.max(stock, 0);
  if (base + inQty <= 0) return inCost;
  return Math.round((base * cost + inQty * inCost) / (base + inQty));
}

/** Số tiền tối thiểu phải thu khi giao trước một phần (BR-19): phần tiền của các món giao, trừ số đã trả dư. */
export function minHandoverPay(due: number, paid: number, handedAmount: number, deliveredBefore: number): number {
  return Math.max(0, Math.min(due, deliveredBefore + handedAmount) - paid);
}

/** Tóm tắt cỡ: { 'M': 12, 'L': 8 }. */
export function sizeSummary(people: { size: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of people) {
    const k = p.size.trim().toUpperCase() || '?';
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}
