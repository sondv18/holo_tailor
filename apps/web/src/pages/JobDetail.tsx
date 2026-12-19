// SPDX-License-Identifier: GPL-3.0-or-later
// Chi tiết một đơn may: sản phẩm, số đo, công đoạn giao thợ, hẹn thử, phát sinh, vải, tiền, ảnh, lịch sử; nút thao tác theo trạng thái và quyền.
import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Camera, CheckCircle2, PackageMinus, PackagePlus, Plus, Printer, Undo2 } from 'lucide-react';
import {
  APPROVAL_CHANNEL_LABELS,
  APPROVAL_CHANNELS,
  FABRIC_SOURCE_LABELS,
  JOB_STATUS_LABELS,
  LINE_KIND_LABELS,
  MEASURE_FIELDS,
  MEASURE_FIELD_LABELS,
  PAY_METHOD_LABELS,
  PAY_METHODS,
  PHOTO_KIND_LABELS,
  STAGES,
  STAGE_LABELS,
  isFinal,
  isMeasureKind,
  sizeSummary,
  type ApprovalChannel,
  type JobDto,
  type JobEventKind,
  type JobLineDto,
  type JobStatus,
  type JobTaskDto,
  type MaterialDto,
  type MeasureValuesT,
  type PayMethod,
  type PhotoKind,
  type ServiceDto,
  type Stage,
  type StaffDto,
} from '@tailor/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtNum, fmtVnd, fromLocal, loc, toLocal } from '../lib/format.ts';
import { useApp } from '../lib/store.ts';
import { useAct } from '../lib/act.ts';
import { newKey } from '../lib/live.ts';
import { printJob } from '../lib/print.ts';
import { shrinkImage } from '../lib/image.ts';
import { QrImage } from '../components/QrImage.tsx';
import { KindBadge, MeasureGrid, StatusBadge } from '../components/JobBits.tsx';
import { Badge, Button, Card, Field, Input, Loading, Modal, Select, Textarea, cx } from '../components/ui.tsx';
import { MEASURE_TITLE, parsePeople } from './JobNew.tsx';

const EVENT_LABELS: Record<JobEventKind, string> = {
  create: 'Nhận đơn',
  status: 'Đổi trạng thái',
  extra: 'Phát sinh',
  approve: 'Khách duyệt',
  discount: 'Giảm giá',
  assign: 'Giao việc',
  task: 'Xong công đoạn',
  task_undo: 'Bỏ báo xong',
  fitting: 'Hẹn thử',
  fitting_result: 'Kết quả thử',
  measure: 'Số đo',
  qc: 'Kiểm tra',
  people: 'Danh sách người mặc',
  issue: 'Xuất vải',
  return: 'Hoàn kho',
  payment: 'Thu tiền',
  refund: 'Hoàn tiền',
  handover: 'Giao từng món',
  deliver: 'Trả hàng',
  cancel: 'Hủy đơn',
  edit: 'Sửa thông tin',
  note: 'Ghi chú',
  photo: 'Thêm ảnh',
};
const LINE_STATE: Record<JobLineDto['state'], { label: string; color: string }> = {
  pending: { label: 'Chờ duyệt', color: 'amber' },
  approved: { label: 'Đã duyệt', color: 'emerald' },
  declined: { label: 'Từ chối', color: 'red' },
};

type Dialog = 'fitting' | 'fitResult' | 'qcFail' | 'reopen' | 'extras' | 'approve' | 'handover' | 'deliver' | 'cancel' | 'refund' | 'pay' | 'edit' | 'discount' | null;

export default function JobDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['job', id], queryFn: () => api.get<JobDto>(`/jobs/${id}`) });
  const { busy, run } = useAct();
  const [dlg, setDlg] = useState<Dialog>(null);
  const [note, setNote] = useState('');
  if (q.isError) return <div className="p-6 text-slate-500">{t('Không tìm thấy đơn')}</div>;
  if (!q.data) return <Loading />;
  const j = q.data;
  const set = (r: JobDto | undefined) => r && qc.setQueryData(['job', id], r);
  const act = async (name: string, fn: () => Promise<JobDto>, ok?: string) => set(await run(name, fn, ok));
  const status = (to: JobStatus, extra: Record<string, unknown> = {}) =>
    act(to, () => api.post<JobDto>(`/jobs/${id}/status`, { from: j.status, to, ...extra }), t('Đã chuyển sang {s}', { s: t(JOB_STATUS_LABELS[to]) }));
  const open = !isFinal(j.status);
  const work = can('job.work');
  const st = j.status;
  const todo = j.tasks.filter((x) => x.status === 'todo').length;
  const openFitting = j.fittings.find((f) => !f.doneAt);
  const pieces = j.lines.filter((l) => (l.kind === 'garment' || l.kind === 'alter') && l.state === 'approved').reduce((a, l) => a + l.qty, 0);
  const delivered = j.lines.reduce((a, l) => a + l.deliveredQty, 0);

  // Nút bước tiếp theo theo trạng thái (bảng chuyển ở docs/02-dac-ta.md mục 1)
  const next: ReactNode[] = [];
  const B = (k: string, label: string, onClick: () => void, variant: 'primary' | 'outline' | 'danger' = 'primary', disabled = false) => (
    <Button key={k} variant={variant} onClick={onClick} loading={busy === k} disabled={disabled}>
      {label}
    </Button>
  );
  if (work && st === 'received') next.push(B('sewing', t('Bắt đầu may'), () => void status('sewing')));
  if (work && (st === 'sewing' || st === 'altering')) {
    if (openFitting) next.push(B('fitting', t('Chuyển chờ thử'), () => void status('fitting'), todo ? 'primary' : 'outline'));
    next.push(B('qc', t('Xong, chuyển kiểm tra'), () => void status('qc'), todo ? 'outline' : 'primary', todo > 0));
  }
  if (work && st === 'fitting') {
    next.push(B('fitResult', t('Ghi kết quả thử'), () => setDlg('fitResult')));
    next.push(B('sewing', t('Chưa thử, may tiếp'), () => void status('sewing'), 'outline'));
  }
  if (can('job.qc') && st === 'qc') {
    next.push(B('qcPass', t('Kiểm tra đạt'), () => void act('qcPass', () => api.post<JobDto>(`/jobs/${id}/qc`, { from: 'qc', pass: true }), t('Đã chuyển sang {s}', { s: t('Chờ trả') }))));
    next.push(B('qcFail', t('Không đạt, sửa lại'), () => setDlg('qcFail'), 'outline'));
  }
  if (can('job.deliver') && st === 'ready') next.push(B('deliver', t('Trả hàng'), () => setDlg('deliver')));
  if (work && st === 'ready') next.push(B('reopen', t('Mở lại để sửa'), () => setDlg('reopen'), 'outline'));
  if ((can('job.create') || work) && open && st !== 'ready' && j.kind !== 'alter') next.push(B('fittingBtn', openFitting ? t('Dời hẹn thử') : t('Hẹn thử'), () => setDlg('fitting'), 'outline'));
  if (can('job.approve') && j.hasPending) next.push(B('approve', t('Ghi nhận khách duyệt'), () => setDlg('approve')));
  if (can('job.deliver') && open && st !== 'ready' && pieces > 1 && delivered < pieces) next.push(B('handover', t('Giao từng món'), () => setDlg('handover'), 'outline'));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button className="mb-1 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800" onClick={() => nav(-1)}>
            <ArrowLeft size={14} /> {t('Đơn may')}
          </button>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold text-slate-900">
            {j.code} <KindBadge kind={j.kind} /> <StatusBadge status={j.status} />
            {j.overdue && <Badge color="red">{t('Trễ hẹn')}</Badge>}
            {j.hasPending && <Badge color="amber">{t('Phát sinh chờ duyệt')}</Badge>}
          </h1>
          <div className="mt-1 text-sm text-slate-500">
            {j.organization && `${j.organization} · `}
            {j.customerName} {j.customerPhone} · {t('Nhận lúc {at}', { at: fmtDateTime(j.createdAt) })}
            {j.createdBy && ` · ${j.createdBy}`}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void printJob(j.id, 'receipt')}>
            <Printer size={14} /> {t('Biên nhận')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void printJob(j.id, 'work')}>
            <Printer size={14} /> {t('Phiếu cho thợ')}
          </Button>
          {(j.status === 'delivered' || delivered > 0) && (
            <Button variant="outline" size="sm" onClick={() => void printJob(j.id, 'delivery')}>
              <Printer size={14} /> {t('Phiếu giao hàng')}
            </Button>
          )}
        </div>
      </div>

      {open && (
        <Card tour="job-actions">
          <div className="flex flex-wrap items-center gap-2">
            {next}
            <span className="flex-1" />
            {can('job.approve') && (
              <Button variant="ghost" size="sm" onClick={() => setDlg('extras')}>
                {t('Phát sinh')}
              </Button>
            )}
            {can('job.deliver') && (
              <Button variant="ghost" size="sm" onClick={() => setDlg('pay')}>
                {t('Thu cọc')}
              </Button>
            )}
            {can('job.price') && (
              <Button variant="ghost" size="sm" onClick={() => setDlg('discount')}>
                {t('Giảm giá')}
              </Button>
            )}
            {can('job.create') && (
              <Button variant="ghost" size="sm" onClick={() => setDlg('edit')}>
                {t('Sửa thông tin')}
              </Button>
            )}
            {can('job.cancel') && (
              <Button variant="ghost" size="sm" className="text-red-600" onClick={() => setDlg('cancel')}>
                {t('Hủy đơn')}
              </Button>
            )}
          </div>
          {st === 'sewing' && todo > 0 && <p className="mt-2 text-xs text-slate-500">{t('Còn {n} công đoạn chưa xong; xong hết mới chuyển kiểm tra.', { n: todo })}</p>}
        </Card>
      )}
      {j.status === 'delivered' && (
        <Card>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-600">{t('Đã trả hàng cho {name} lúc {at}', { name: j.receiverName, at: fmtDateTime(j.deliveredAt) })}</span>
            <span className="flex-1" />
            {can('job.cancel') && j.paid > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setDlg('refund')}>
                {t('Hoàn tiền')}
              </Button>
            )}
          </div>
        </Card>
      )}
      {j.status === 'cancelled' && j.cancelReason && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          {t('Đã hủy')}: {j.cancelReason}
        </div>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-4">
          <Card title={t('Khách và đơn')}>
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              <Info k={t('Khách')} v={`${j.customerName} · ${j.customerPhone}`} />
              {j.organization && <Info k={t('Đơn vị')} v={j.organization} />}
              {j.request && <Info k={t('Yêu cầu')} v={j.request} />}
              {j.intakeNote && <Info k={t('Ghi chú nội bộ')} v={j.intakeNote} />}
              <Info k={t('Hẹn trả')} v={j.promisedAt ? fmtDateTime(j.promisedAt) : '—'} />
              <Info k={t('Đã giao')} v={`${delivered}/${pieces}`} />
            </dl>
          </Card>
          <Measures job={j} onChange={set} />
          <Fittings job={j} />
          {j.kind === 'uniform' && <People job={j} onChange={set} />}
          <Photos job={j} onChange={set} />
        </div>

        <div className="space-y-4">
          <Lines job={j} onChange={set} />
          <Tasks job={j} onChange={set} />
          <Money job={j} />
          <Card title={t('Lịch sử đơn')}>
            <ol className="space-y-2 text-sm">
              {[...j.events].reverse().map((e) => (
                <li key={e.id} className="flex gap-3">
                  <span className="w-32 shrink-0 text-xs text-slate-500">{fmtDateTime(e.at)}</span>
                  <span className="min-w-0 flex-1">
                    <b className="font-semibold">{t(EVENT_LABELS[e.kind] ?? e.kind)}</b>
                    {e.fromStatus && e.toStatus && e.fromStatus !== e.toStatus && (
                      <span className="text-slate-500">
                        {' '}
                        · {t(JOB_STATUS_LABELS[e.fromStatus])} → {t(JOB_STATUS_LABELS[e.toStatus])}
                      </span>
                    )}
                    {e.note && <span className="block text-slate-600">{e.note}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">{e.by}</span>
                </li>
              ))}
            </ol>
            <div className="mt-3 flex gap-2">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Thêm ghi chú (khách gọi, hẹn lại…)')} className="h-9" />
              <Button
                size="sm"
                disabled={!note.trim()}
                loading={busy === 'note'}
                onClick={async () => {
                  const r = await run('note', () => api.post<JobDto>(`/jobs/${id}/notes`, { note }));
                  if (r) {
                    set(r);
                    setNote('');
                  }
                }}
              >
                {t('Ghi')}
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {dlg === 'fitting' && <FittingDialog job={j} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'fitResult' && <FittingResultDialog job={j} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'extras' && <ExtrasDialog job={j} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'approve' && <ApproveDialog job={j} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'handover' && <HandoverDialog job={j} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'deliver' && <DeliverDialog job={j} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'pay' && <PayDialog job={j} refund={false} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'refund' && <PayDialog job={j} refund onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'cancel' && <CancelDialog job={j} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'edit' && <EditDialog job={j} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'discount' && <DiscountDialog job={j} onClose={() => setDlg(null)} onDone={set} />}
      {dlg === 'qcFail' && (
        <ReasonDialog
          title={t('Kiểm tra không đạt')}
          hint={t('Đơn chuyển sang Sửa sau thử. Thêm công đoạn làm lại cho thợ ở bảng công đoạn.')}
          label={t('Lỗi cần sửa')}
          onClose={() => setDlg(null)}
          onOk={async (reason) => {
            await act('qcFail', () => api.post<JobDto>(`/jobs/${id}/qc`, { from: 'qc', pass: false, note: reason }));
            setDlg(null);
          }}
        />
      )}
      {dlg === 'reopen' && (
        <ReasonDialog
          title={t('Mở lại để sửa')}
          onClose={() => setDlg(null)}
          onOk={async (reason) => {
            await status('altering', { note: reason });
            setDlg(null);
          }}
        />
      )}
    </div>
  );
}

const Info = ({ k, v }: { k: string; v: ReactNode }) => (
  <>
    <dt className="text-slate-500">{k}</dt>
    <dd className="min-w-0 break-words">{v}</dd>
  </>
);

// ---------- số đo gắn với sản phẩm
function Measures({ job: j }: { job: JobDto; onChange: (r: JobDto | undefined) => void }) {
  const garments = j.lines.filter((l) => l.kind === 'garment' && l.state !== 'declined' && isMeasureKind(l.garmentType));
  if (!garments.length || j.kind === 'uniform') return null;
  return (
    <Card title={t('Số đo theo sản phẩm')}>
      <div className="space-y-3">
        {garments.map((l) => {
          const m = j.measures.find((x) => x.id === l.measureSetId);
          return (
            <div key={l.id}>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="font-semibold">{l.name}</span>
                <span className="text-xs text-slate-500">{m ? t('Bản {v}, đo {d}', { v: m.version, d: new Date(m.at).toLocaleDateString(loc()) }) : t('Chưa có số đo')}</span>
              </div>
              {m ? <MeasureGrid kind={m.kind} values={m.values} /> : <p className="text-sm text-amber-700">{t('Đo cho khách ở màn Khách hàng rồi mở lại đơn.')}</p>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Fittings({ job: j }: { job: JobDto }) {
  if (j.kind === 'alter' && !j.fittings.length) return null;
  return (
    <Card tour="job-fittings" title={t('Lịch thử')}>
      {!j.fittings.length ? (
        <p className="text-sm text-slate-500">{t('Chưa hẹn thử.')}</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {j.fittings.map((f) => (
            <li key={f.id} className="flex gap-2">
              <span className="w-16 shrink-0 font-semibold">{t('Lần {n}', { n: f.no })}</span>
              <span className={cx('w-36 shrink-0', !f.doneAt && f.scheduledAt < Date.now() && 'font-semibold text-amber-700')}>{fmtDateTime(f.scheduledAt)}</span>
              <span className="flex-1">
                {f.result ? <Badge color={f.result === 'ok' ? 'emerald' : 'violet'}>{f.result === 'ok' ? t('Vừa') : t('Cần sửa')}</Badge> : <Badge color="amber">{t('Chờ thử')}</Badge>}
                {f.note && <span className="ml-2 text-slate-600">{f.note}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------- dòng đơn, vải
function Lines({ job: j, onChange }: { job: JobDto; onChange: (r: JobDto | undefined) => void }) {
  const can = useApp((s) => s.can);
  const { busy, run } = useAct();
  const [ret, setRet] = useState<JobLineDto | null>(null);
  const issueOk = can('material.issue') && !isFinal(j.status);
  const issue = async (l: JobLineDto) =>
    onChange(await run(`i${l.id}`, () => api.post<JobDto>(`/jobs/${j.id}/issue`, { clientKey: newKey(), lineId: l.id, qty: Math.round((l.qty - l.issuedQty) * 100) / 100 }), t('Đã xuất kho')));
  const rounds = [...new Set(j.lines.map((l) => l.round))];
  const nameOf = (id: string | null) => j.lines.find((x) => x.id === id)?.name;
  return (
    <Card tour="job-lines" title={t('Sản phẩm, vải, phát sinh')}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th className="py-1 pr-2">{t('Hạng mục')}</th>
              <th className="py-1 pr-2 text-right">{t('SL')}</th>
              <th className="py-1 pr-2 text-right">{t('Thành tiền')}</th>
              <th className="py-1 pr-2">{t('Trạng thái')}</th>
              <th className="py-1" />
            </tr>
          </thead>
          {rounds.map((r) => (
            <tbody key={r} className="border-t border-slate-100">
              {rounds.length > 1 && (
                <tr>
                  <td colSpan={5} className="pt-2 text-xs font-semibold text-slate-400">
                    {r === 1 ? t('Khi nhận đơn') : t('Phát sinh lần {n}', { n: r - 1 })}
                  </td>
                </tr>
              )}
              {j.lines
                .filter((l) => l.round === r)
                .map((l) => (
                  <tr key={l.id} className={cx('align-top', l.state === 'declined' && 'text-slate-400')}>
                    <td className="py-1.5 pr-2">
                      <div className={cx('font-medium', l.state === 'declined' && 'line-through')}>{l.name}</div>
                      <div className="text-xs text-slate-500">
                        {t(LINE_KIND_LABELS[l.kind])}
                        {l.style && ` · ${l.style}`}
                        {l.kind === 'garment' && l.fabricSource !== 'none' && ` · ${t(FABRIC_SOURCE_LABELS[l.fabricSource])}${l.fabricNote ? `: ${l.fabricNote}` : ''}${l.fabricMeters ? ` (${fmtNum(l.fabricMeters)} m)` : ''}`}
                        {l.forLineId && ` · ${t('cho {name}', { name: nameOf(l.forLineId) ?? '' })}`}
                        {l.kind === 'material' && l.state === 'approved' && ` · ${t('Đã xuất {a}/{b}', { a: fmtNum(l.issuedQty), b: fmtNum(l.qty) })}`}
                        {l.deliveredQty > 0 && l.kind !== 'material' && ` · ${t('Đã giao {a}/{b}', { a: l.deliveredQty, b: l.qty })}`}
                      </div>
                    </td>
                    <td className="py-1.5 pr-2 text-right">{fmtNum(l.qty)}</td>
                    <td className="py-1.5 pr-2 text-right font-semibold">{fmtVnd(l.amount)}</td>
                    <td className="py-1.5 pr-2">
                      <Badge color={LINE_STATE[l.state].color}>{t(LINE_STATE[l.state].label)}</Badge>
                    </td>
                    <td className="py-1.5 text-right whitespace-nowrap">
                      {issueOk && l.kind === 'material' && l.state === 'approved' && l.issuedQty < l.qty && (
                        <Button size="xs" onClick={() => void issue(l)} loading={busy === `i${l.id}`}>
                          <PackageMinus size={12} /> {t('Xuất kho')}
                        </Button>
                      )}
                      {issueOk && l.kind === 'material' && l.issuedQty > 0 && (
                        <Button size="xs" variant="ghost" onClick={() => setRet(l)}>
                          <PackagePlus size={12} /> {t('Hoàn kho')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      </div>
      {ret && <ReturnDialog job={j} line={ret} onClose={() => setRet(null)} onDone={onChange} />}
    </Card>
  );
}

function ReturnDialog({ job: j, line, onClose, onDone }: DlgProps & { line: JobLineDto }) {
  const [qty, setQty] = useState(line.issuedQty);
  const [reason, setReason] = useState('');
  const { busy, run } = useAct();
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Hoàn kho {name}', { name: line.name })}
      footer={
        <Foot
          onClose={onClose}
          busy={busy === 'r'}
          label={t('Hoàn kho')}
          disabled={!reason.trim() || qty <= 0 || qty > line.issuedQty}
          onOk={async () => {
            const r = await run('r', () => api.post<JobDto>(`/jobs/${j.id}/return`, { lineId: line.id, qty, reason }), t('Đã hoàn kho'));
            if (r) {
              onDone(r);
              onClose();
            }
          }}
        />
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Số lượng (đã xuất {n})', { n: line.issuedQty })}>
          <Input type="number" min={0.01} step={0.1} value={qty} onChange={(e) => setQty(Number(e.target.value) || 0)} />
        </Field>
        <Field label={t('Lý do')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('Vải thừa, cắt hỏng…')} />
        </Field>
      </div>
    </Modal>
  );
}

// ---------- công đoạn giao thợ (TC-01, TC-02)
function Tasks({ job: j, onChange }: { job: JobDto; onChange: (r: JobDto | undefined) => void }) {
  const can = useApp((s) => s.can);
  const me = useApp((s) => s.me);
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api.get<StaffDto[]>('/staff') });
  const tailors = (staff.data ?? []).filter((s) => s.isTech && s.active);
  const myStaff = staff.data?.find((s) => s.userId === me?.id)?.id;
  const { busy, run } = useAct();
  const [undo, setUndo] = useState<JobTaskDto | null>(null);
  const [add, setAdd] = useState(false);
  const [partial, setPartial] = useState<JobTaskDto | null>(null);
  const open = !isFinal(j.status);
  const showMoney = can('job.assign') || can('payroll.view_all');
  const assign = async (task: JobTaskDto, staffId: string) =>
    onChange(await run(`a${task.id}`, () => api.post<JobDto>(`/jobs/${j.id}/tasks/assign`, { taskIds: [task.id], staffId }), t('Đã giao việc')));
  const assignAll = async (staffId: string) => {
    const ids = j.tasks.filter((x) => x.status === 'todo' && !x.staffId).map((x) => x.id);
    if (ids.length) onChange(await run('aall', () => api.post<JobDto>(`/jobs/${j.id}/tasks/assign`, { taskIds: ids, staffId }), t('Đã giao việc')));
  };
  const done = async (task: JobTaskDto, qty?: number) =>
    onChange(await run(`d${task.id}`, () => api.post<JobDto>(`/jobs/${j.id}/tasks/${task.id}/done`, { clientKey: newKey(), ...(qty ? { qty } : {}) }), t('Đã báo xong')));
  const lineIds = [...new Set(j.tasks.map((x) => x.lineId))];
  const unassigned = j.tasks.filter((x) => x.status === 'todo' && !x.staffId).length;
  return (
    <Card
      tour="job-tasks"
      title={t('Công đoạn')}
      actions={
        open &&
        can('job.assign') && (
          <div className="flex items-center gap-2">
            {unassigned > 0 && (
              <Select className="h-8 w-44" value="" onChange={(e) => e.target.value && void assignAll(e.target.value)}>
                <option value="">{t('Giao {n} việc chưa giao cho…', { n: unassigned })}</option>
                {tailors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
            <Button size="sm" variant="secondary" onClick={() => setAdd(true)}>
              <Plus size={14} /> {t('Thêm công đoạn')}
            </Button>
          </div>
        )
      }
    >
      {!j.tasks.length ? (
        <p className="text-sm text-slate-500">{t('Chưa có công đoạn.')}</p>
      ) : (
        <div className="space-y-3">
          {lineIds.map((lid) => (
            <div key={lid}>
              <div className="mb-1 text-sm font-semibold">{j.tasks.find((x) => x.lineId === lid)!.lineName}</div>
              <table className="w-full text-sm">
                <tbody>
                  {j.tasks
                    .filter((x) => x.lineId === lid)
                    .map((x) => {
                      const mine = !x.staffId || x.staffId === myStaff;
                      const canDone = open && x.status === 'todo' && (can('job.assign') ? !!x.staffId : can('job.work') && mine && !!myStaff);
                      return (
                        <tr key={x.id} className="border-t border-slate-100">
                          <td className="py-1.5 pr-2 whitespace-nowrap">
                            {t(STAGE_LABELS[x.stage])}
                            {x.rework && (
                              <Badge color="violet" className="ml-1">
                                {t('làm lại')}
                              </Badge>
                            )}
                            {x.note && <div className="text-xs text-slate-500">{x.note}</div>}
                          </td>
                          <td className="py-1.5 pr-2 text-right whitespace-nowrap">× {x.qty}</td>
                          {showMoney && <td className="py-1.5 pr-2 text-right whitespace-nowrap text-slate-500">{fmtVnd(x.amount)}</td>}
                          <td className="py-1.5 pr-2">
                            {open && x.status === 'todo' && can('job.assign') ? (
                              <Select className="h-8 max-w-40" value={x.staffId ?? ''} onChange={(e) => e.target.value && void assign(x, e.target.value)}>
                                <option value="">{t('Chưa giao')}</option>
                                {tailors.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </Select>
                            ) : (
                              x.staffName || <span className="text-slate-400">{t('Chưa giao')}</span>
                            )}
                          </td>
                          <td className="py-1.5 text-right whitespace-nowrap">
                            {x.status === 'done' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 size={14} /> {x.doneAt ? fmtDateTime(x.doneAt) : ''}
                                {open && can('job.assign') && (
                                  <Button size="xs" variant="ghost" onClick={() => setUndo(x)} aria-label={t('Bỏ báo xong')}>
                                    <Undo2 size={12} />
                                  </Button>
                                )}
                              </span>
                            ) : (
                              canDone && (
                                <>
                                  {x.qty > 1 && (
                                    <Button size="xs" variant="ghost" onClick={() => setPartial(x)}>
                                      {t('Xong một phần')}
                                    </Button>
                                  )}
                                  <Button size="xs" onClick={() => void done(x)} loading={busy === `d${x.id}`}>
                                    {t('Báo xong')}
                                  </Button>
                                </>
                              )
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
      {undo && (
        <ReasonDialog
          title={t('Bỏ báo xong {s}', { s: t(STAGE_LABELS[undo.stage]) })}
          hint={t('Tiền công của công đoạn này bị trừ khỏi kỳ lương.')}
          onClose={() => setUndo(null)}
          onOk={async (reason) => {
            onChange(await run('u', () => api.post<JobDto>(`/jobs/${j.id}/tasks/${undo.id}/undo`, { reason })));
            setUndo(null);
          }}
        />
      )}
      {partial && <PartialDialog task={partial} onClose={() => setPartial(null)} onOk={async (n) => (await done(partial, n), setPartial(null))} />}
      {add && <AddTaskDialog job={j} tailors={tailors} onClose={() => setAdd(false)} onDone={onChange} />}
    </Card>
  );
}

function PartialDialog({ task, onClose, onOk }: { task: JobTaskDto; onClose: () => void; onOk: (n: number) => Promise<void> }) {
  const [n, setN] = useState(1);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Xong một phần')}
      footer={
        <Foot
          onClose={onClose}
          busy={busy}
          label={t('Báo xong')}
          disabled={n < 1 || n >= task.qty}
          onOk={async () => {
            setBusy(true);
            await onOk(n);
            setBusy(false);
          }}
        />
      }
    >
      <Field label={t('Số sản phẩm đã làm xong (trên {n})', { n: task.qty })}>
        <Input type="number" min={1} max={task.qty - 1} value={n} onChange={(e) => setN(Math.round(Number(e.target.value) || 0))} autoFocus />
      </Field>
    </Modal>
  );
}

function AddTaskDialog({ job: j, tailors, onClose, onDone }: DlgProps & { tailors: StaffDto[] }) {
  const can = useApp((s) => s.can);
  const services = useQuery({ queryKey: ['services'], queryFn: () => api.get<ServiceDto[]>('/services') });
  const lines = j.lines.filter((l) => l.state === 'approved' && l.kind !== 'material');
  const [f, setF] = useState({ lineId: lines[0]?.id ?? '', stage: 'alter' as Stage, qty: 1, rate: null as number | null, staffId: '', note: '', rework: true });
  const line = lines.find((l) => l.id === f.lineId);
  const catalog = services.data?.find((s) => s.id === line?.serviceId)?.stageRates[f.stage] ?? 0;
  const { busy, run } = useAct();
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Thêm công đoạn')}
      footer={
        <Foot
          onClose={onClose}
          busy={busy === 't'}
          label={t('Thêm')}
          disabled={!f.lineId}
          onOk={async () => {
            const r = await run('t', () => api.post<JobDto>(`/jobs/${j.id}/tasks`, { ...f, staffId: f.staffId || null, ...(f.rate !== null ? { rate: f.rate } : {}) }));
            if (r) {
              onDone(r);
              onClose();
            }
          }}
        />
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Sản phẩm')} className="sm:col-span-2">
          <Select value={f.lineId} onChange={(e) => setF({ ...f, lineId: e.target.value })}>
            {lines.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} × {fmtNum(l.qty)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Công đoạn')}>
          <Select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value as Stage, rate: null })}>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {t(STAGE_LABELS[s])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Số lượng')}>
          <Input type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: Math.max(1, Math.round(Number(e.target.value) || 1)) })} />
        </Field>
        <Field label={t('Đơn giá công (bảng giá {a})', { a: fmtVnd(catalog) })}>
          <Input
            type="number"
            min={0}
            step={1000}
            disabled={!can('job.price')}
            value={f.rate ?? catalog}
            onChange={(e) => setF({ ...f, rate: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) })}
          />
        </Field>
        <Field label={t('Thợ')}>
          <Select value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}>
            <option value="">{t('Giao sau')}</option>
            {tailors.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t('Bóp eo 1 cm, nới vai…')} />
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={f.rework} onChange={(e) => setF({ ...f, rework: e.target.checked })} /> {t('Làm lại sau thử hoặc kiểm tra')}
        </label>
      </div>
    </Modal>
  );
}

// ---------- đồng phục
function People({ job: j, onChange }: { job: JobDto; onChange: (r: JobDto | undefined) => void }) {
  const can = useApp((s) => s.can);
  const [edit, setEdit] = useState<JobLineDto | null>(null);
  const garments = j.lines.filter((l) => l.kind === 'garment' && l.state !== 'declined');
  return (
    <Card title={t('Danh sách người mặc')}>
      <div className="space-y-3">
        {garments.map((l) => {
          const list = j.people.filter((p) => p.lineId === l.id);
          const sum = sizeSummary(list);
          return (
            <div key={l.id}>
              <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold">
                  {l.name} <span className={cx('font-normal', list.length !== l.qty && 'text-amber-700')}>({list.length}/{l.qty})</span>
                </span>
                {can('job.create') && !isFinal(j.status) && (
                  <Button size="xs" variant="outline" onClick={() => setEdit(l)}>
                    {t('Sửa danh sách')}
                  </Button>
                )}
              </div>
              <div className="mb-1 flex flex-wrap gap-1">
                {Object.entries(sum).map(([s, n]) => (
                  <Badge key={s} color="blue">
                    {s}: {n}
                  </Badge>
                ))}
              </div>
              <div className="max-h-48 overflow-y-auto text-sm">
                {list.map((p) => (
                  <div key={p.id} className="flex gap-2 border-t border-slate-100 py-0.5">
                    <span className="flex-1">{p.name}</span>
                    <span className="w-12 font-semibold">{p.size}</span>
                    <span className="w-20 text-right text-xs text-emerald-700">{p.deliveredAt ? t('Đã nhận') : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {edit && <PeopleDialog job={j} line={edit} onClose={() => setEdit(null)} onDone={onChange} />}
    </Card>
  );
}

function PeopleDialog({ job: j, line, onClose, onDone }: DlgProps & { line: JobLineDto }) {
  const current = j.people.filter((p) => p.lineId === line.id);
  const delivered = current.filter((p) => p.deliveredAt);
  const [text, setText] = useState(
    current
      .filter((p) => !p.deliveredAt)
      .map((p) => [p.name, p.size, p.note].filter(Boolean).join(', '))
      .join('\n'),
  );
  const { busy, run } = useAct();
  const list = parsePeople(text);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Danh sách người mặc: {name}', { name: line.name })}
      footer={
        <Foot
          onClose={onClose}
          busy={busy === 'p'}
          label={t('Lưu')}
          disabled={list.length + delivered.length > line.qty}
          onOk={async () => {
            const r = await run('p', () => api.put<JobDto>(`/jobs/${j.id}/people`, { lineId: line.id, people: [...delivered.map((p) => ({ id: p.id, name: p.name, size: p.size, note: p.note })), ...list] }), t('Đã lưu'));
            if (r) {
              onDone(r);
              onClose();
            }
          }}
        />
      }
    >
      {delivered.length > 0 && <p className="mb-2 text-sm text-slate-500">{t('{n} người đã nhận hàng được giữ nguyên.', { n: delivered.length })}</p>}
      <Field
        label={t('Mỗi dòng: tên, cỡ, ghi chú')}
        hint={`${list.length + delivered.length}/${line.qty} · ${Object.entries(sizeSummary(list))
          .map(([s, n]) => `${s}: ${n}`)
          .join(', ')}`}
      >
        <Textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
    </Modal>
  );
}

// ---------- tiền
function Money({ job: j }: { job: JobDto }) {
  const can = useApp((s) => s.can);
  return (
    <Card tour="job-money" title={t('Tiền')}>
      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <Stat k={t('Tiền hàng')} v={fmtVnd(j.approvedAmount)} />
        <Stat k={t('Giảm giá')} v={fmtVnd(j.discount)} hint={j.discountReason} />
        <Stat k={t('Phải trả')} v={fmtVnd(j.due)} strong />
        <Stat k={j.balance >= 0 ? t('Còn lại') : t('Trả lại khách')} v={fmtVnd(Math.abs(j.balance))} strong />
      </div>
      {can('report.view') && (
        <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
          <Stat k={t('Vải, phụ liệu (giá vốn)')} v={fmtVnd(j.materialCost)} />
          <Stat k={t('Tiền công thợ')} v={fmtVnd(j.laborCost)} />
          <Stat k={t('Lãi tạm tính')} v={fmtVnd(j.profit)} strong />
        </div>
      )}
      {j.pendingAmount > 0 && <p className="mt-2 text-sm text-amber-700">{t('Phát sinh chờ khách duyệt: {n}', { n: fmtVnd(j.pendingAmount) })}</p>}
      {j.payments.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {j.payments.map((p) => (
            <li key={p.id} className="flex gap-3 py-1.5">
              <span className="w-32 text-xs text-slate-500">{fmtDateTime(p.at)}</span>
              <span className="flex-1">
                {p.kind === 'refund' ? t('Hoàn tiền') : p.kind === 'deposit' ? t('Đặt cọc') : t('Thu khi giao')} · {t(PAY_METHOD_LABELS[p.method])}
                {p.note && <span className="text-slate-500"> · {p.note}</span>}
              </span>
              <span className={cx('font-semibold', p.kind === 'refund' && 'text-red-600')}>
                {p.kind === 'refund' ? '−' : '+'}
                {fmtVnd(p.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
const Stat = ({ k, v, strong, hint }: { k: string; v: string; strong?: boolean; hint?: string }) => (
  <div className="rounded-lg bg-slate-50 p-2" title={hint}>
    <div className="text-xs text-slate-500">{k}</div>
    <div className={strong ? 'font-bold' : 'font-semibold'}>{v}</div>
  </div>
);

// ---------- ảnh
function Photos({ job: j, onChange }: { job: JobDto; onChange: (r: JobDto | undefined) => void }) {
  const { busy, run } = useAct();
  const [view, setView] = useState<string | null>(null);
  const [kind, setKind] = useState<PhotoKind>(j.status === 'fitting' || j.status === 'altering' ? 'fitting' : j.status === 'delivered' ? 'delivery' : 'sample');
  const add = async (files: FileList | null) => {
    for (const f of [...(files ?? [])]) {
      const dataUrl = await shrinkImage(f);
      onChange(await run('photo', () => api.post<JobDto>(`/jobs/${j.id}/photos`, { kind, dataUrl })));
    }
  };
  return (
    <Card
      title={t('Ảnh mẫu, vải, lần thử')}
      actions={
        j.status !== 'cancelled' &&
        j.photos.length < 12 && (
          <div className="flex items-center gap-2">
            <Select className="h-8 w-28" value={kind} onChange={(e) => setKind(e.target.value as PhotoKind)}>
              {(Object.keys(PHOTO_KIND_LABELS) as PhotoKind[]).map((k) => (
                <option key={k} value={k}>
                  {t(PHOTO_KIND_LABELS[k])}
                </option>
              ))}
            </Select>
            <label className={cx('inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-slate-50', busy && 'opacity-50')}>
              <Camera size={14} /> {t('Thêm ảnh')}
              <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void add(e.target.files)} />
            </label>
          </div>
        )
      }
    >
      {j.photos.length === 0 ? (
        <p className="text-sm text-slate-500">{t('Chụp ảnh mẫu khách muốn, vải, và lúc thử để thợ làm đúng.')}</p>
      ) : (
        <div className="grid grid-cols-4 gap-2">
          {j.photos.map((p) => (
            <button key={p.id} className="relative aspect-square overflow-hidden rounded-lg border border-slate-200" onClick={() => setView(p.id)}>
              <img src={`/api/v1/jobs/${j.id}/photos/${p.id}`} alt={p.caption} className="h-full w-full object-cover" loading="lazy" />
              <span className="absolute bottom-0 left-0 right-0 bg-black/50 px-1 text-[10px] text-white">{t(PHOTO_KIND_LABELS[p.kind])}</span>
            </button>
          ))}
        </div>
      )}
      {view && (
        <Modal open wide onClose={() => setView(null)} title={t('Ảnh')}>
          <img src={`/api/v1/jobs/${j.id}/photos/${view}`} alt="" className="mx-auto max-h-[70vh]" />
        </Modal>
      )}
    </Card>
  );
}

// ---------- hộp thoại
interface DlgProps {
  job: JobDto;
  onClose: () => void;
  onDone: (r: JobDto | undefined) => void;
}
const Foot = ({ onClose, onOk, busy, label, disabled, danger }: { onClose: () => void; onOk: () => void; busy: boolean; label: string; disabled?: boolean; danger?: boolean }) => (
  <>
    <Button variant="ghost" onClick={onClose}>
      {t('Đóng')}
    </Button>
    <Button variant={danger ? 'danger' : 'primary'} onClick={onOk} loading={busy} disabled={disabled}>
      {label}
    </Button>
  </>
);

function ReasonDialog({ title, hint, label, onClose, onOk }: { title: string; hint?: string; label?: string; onClose: () => void; onOk: (reason: string) => Promise<void> }) {
  const [r, setR] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <Foot
          onClose={onClose}
          busy={busy}
          label={t('Xác nhận')}
          disabled={!r.trim()}
          onOk={async () => {
            setBusy(true);
            await onOk(r.trim());
            setBusy(false);
          }}
        />
      }
    >
      {hint && <p className="mb-3 text-sm text-slate-600">{hint}</p>}
      <Field label={label ?? t('Lý do')}>
        <Input value={r} onChange={(e) => setR(e.target.value)} autoFocus />
      </Field>
    </Modal>
  );
}

function FittingDialog({ job: j, onClose, onDone }: DlgProps) {
  const cur = j.fittings.find((f) => !f.doneAt);
  const [at, setAt] = useState<number | null>(cur?.scheduledAt ?? null);
  const [note, setNote] = useState(cur?.note ?? '');
  const { busy, run } = useAct();
  return (
    <Modal
      open
      onClose={onClose}
      title={cur ? t('Dời hẹn thử lần {n}', { n: cur.no }) : t('Hẹn thử lần {n}', { n: j.fittings.length + 1 })}
      footer={
        <Foot
          onClose={onClose}
          busy={busy === 'f'}
          label={t('Lưu hẹn')}
          disabled={!at}
          onOk={async () => {
            const r = await run('f', () => api.post<JobDto>(`/jobs/${j.id}/fittings`, { scheduledAt: at, note }), t('Đã hẹn thử'));
            if (r) {
              onDone(r);
              onClose();
            }
          }}
        />
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Thời gian thử')}>
          <Input type="datetime-local" value={toLocal(at)} onChange={(e) => setAt(fromLocal(e.target.value))} autoFocus />
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/** Ghi kết quả thử: vừa hoặc cần sửa; chỉnh số đo thành phiên bản mới; hẹn lần thử sau (BR-16, BR-05). */
function FittingResultDialog({ job: j, onClose, onDone }: DlgProps) {
  const can = useApp((s) => s.can);
  const f = j.fittings.find((x) => !x.doneAt);
  const [result, setResult] = useState<'ok' | 'alter'>('ok');
  const [note, setNote] = useState('');
  const [next, setNext] = useState<number | null>(null);
  const [adjust, setAdjust] = useState<Record<string, MeasureValuesT>>({});
  const { busy, run } = useAct([['jobs'], ['job-counts'], ['customer']]);
  const garments = j.lines.filter((l) => l.kind === 'garment' && l.state === 'approved' && isMeasureKind(l.garmentType));
  const save = async () => {
    const r = await run(
      'fr',
      () =>
        api.post<JobDto>(`/jobs/${j.id}/fitting-result`, {
          from: 'fitting',
          result,
          note,
          nextFittingAt: next,
          adjust: Object.entries(adjust)
            .filter(([, v]) => Object.keys(v).length)
            .map(([lineId, values]) => ({ lineId, values })),
        }),
      t('Đã ghi kết quả thử'),
    );
    if (r) {
      onDone(r);
      onClose();
    }
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Kết quả thử lần {n}', { n: f?.no ?? 1 })}
      footer={<Foot onClose={onClose} onOk={() => void save()} busy={busy === 'fr'} label={t('Lưu kết quả')} disabled={result === 'alter' && !note.trim() && !Object.keys(adjust).length} />}
    >
      <div className="space-y-3">
        <div className="flex gap-2">
          <Button variant={result === 'ok' ? 'primary' : 'outline'} onClick={() => setResult('ok')}>
            {t('Vừa, may tiếp hoặc hoàn thiện')}
          </Button>
          <Button variant={result === 'alter' ? 'primary' : 'outline'} onClick={() => setResult('alter')}>
            {t('Cần sửa')}
          </Button>
        </div>
        <Field label={result === 'alter' ? t('Chỗ cần sửa') : t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={result === 'alter' ? t('Bóp eo 1 cm, hạ gấu 2 cm…') : ''} />
        </Field>
        {can('measure.edit') &&
          garments.map((l) => {
            const m = j.measures.find((x) => x.id === l.measureSetId);
            const kind = l.garmentType as keyof typeof MEASURE_TITLE;
            const cur = adjust[l.id] ?? {};
            return (
              <details key={l.id} className="rounded-lg border border-slate-200 p-2">
                <summary className="cursor-pointer text-sm font-semibold">
                  {t('Chỉnh số đo {name}', { name: l.name })} {Object.keys(cur).length > 0 && <Badge color="amber">{Object.keys(cur).length}</Badge>}
                </summary>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {MEASURE_FIELDS[kind].map((fl) => (
                    <Field key={fl} label={`${t(MEASURE_FIELD_LABELS[fl]!)}${m?.values[fl] !== undefined ? ` (${m.values[fl]})` : ''}`}>
                      <Input
                        type="number"
                        min={0}
                        step={0.5}
                        value={cur[fl] ?? ''}
                        onChange={(e) => {
                          const v = { ...cur };
                          if (e.target.value === '') delete v[fl];
                          else v[fl] = Math.max(0, Number(e.target.value) || 0);
                          setAdjust({ ...adjust, [l.id]: v });
                        }}
                      />
                    </Field>
                  ))}
                </div>
                <p className="mt-1 text-xs text-slate-500">{t('Chỉ nhập số đổi; lưu thành phiên bản số đo mới của khách.')}</p>
              </details>
            );
          })}
        {result === 'alter' && (
          <Field label={t('Hẹn thử lần sau (không bắt buộc)')}>
            <Input type="datetime-local" value={toLocal(next)} onChange={(e) => setNext(fromLocal(e.target.value))} />
          </Field>
        )}
        {result === 'alter' && <p className="text-xs text-slate-500">{t('Đơn chuyển sang Sửa sau thử. Thêm công đoạn Sửa cho thợ ở bảng công đoạn.')}</p>}
      </div>
    </Modal>
  );
}

interface DraftExtra {
  kind: 'extra' | 'garment' | 'alter' | 'material';
  serviceId: string;
  materialId: string;
  name: string;
  qty: number;
  price: number | null;
}

function ExtrasDialog({ job: j, onClose, onDone }: DlgProps) {
  const services = useQuery({ queryKey: ['services'], queryFn: () => api.get<ServiceDto[]>('/services') });
  const materials = useQuery({ queryKey: ['materials'], queryFn: () => api.get<MaterialDto[]>('/materials') });
  const [rows, setRows] = useState<DraftExtra[]>([{ kind: 'extra', serviceId: '', materialId: '', name: '', qty: 1, price: null }]);
  const [note, setNote] = useState('');
  const { busy, run } = useAct();
  const setRow = (k: number, p: Partial<DraftExtra>) => setRows(rows.map((r, i) => (i === k ? { ...r, ...p } : r)));
  const priceOf = (r: DraftExtra) =>
    r.price ?? (r.kind === 'material' ? (materials.data?.find((m) => m.id === r.materialId)?.price ?? 0) : (services.data?.find((s) => s.id === r.serviceId)?.price ?? 0));
  const valid = rows.every((r) => (r.kind === 'material' ? !!r.materialId : r.kind === 'extra' ? r.name.trim() && r.price !== null : r.serviceId || (r.name.trim() && r.price !== null)));
  const save = async () => {
    const r = await run(
      'x',
      () =>
        api.post<JobDto>(`/jobs/${j.id}/extras`, {
          note,
          lines: rows.map((x) => ({
            kind: x.kind,
            serviceId: x.serviceId || null,
            materialId: x.materialId || null,
            name: x.name,
            qty: x.qty,
            ...(x.price !== null ? { price: x.price } : {}),
          })),
        }),
      t('Đã ghi phát sinh, chờ khách duyệt'),
    );
    if (r) {
      onDone(r);
      onClose();
    }
  };
  return (
    <Modal open wide="xl" onClose={onClose} title={t('Phát sinh cho đơn {code}', { code: j.code })} footer={<Foot onClose={onClose} onOk={() => void save()} busy={busy === 'x'} label={t('Ghi phát sinh')} disabled={!valid} />}>
      <div className="space-y-2">
        {rows.map((r, k) => (
          <div key={k} className="grid gap-2 sm:grid-cols-12">
            <Select className="sm:col-span-2" value={r.kind} onChange={(e) => setRow(k, { kind: e.target.value as DraftExtra['kind'], serviceId: '', materialId: '', price: null })}>
              {(['extra', j.kind === 'alter' ? 'alter' : 'garment', 'material'] as const).map((x) => (
                <option key={x} value={x}>
                  {t(LINE_KIND_LABELS[x])}
                </option>
              ))}
            </Select>
            {r.kind === 'material' ? (
              <Select className="sm:col-span-5" value={r.materialId} onChange={(e) => setRow(k, { materialId: e.target.value })}>
                <option value="">{t('Chọn vải, phụ liệu')}</option>
                {(materials.data ?? [])
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · {fmtVnd(m.price)}/{m.unit}
                    </option>
                  ))}
              </Select>
            ) : r.kind === 'extra' ? (
              <Input className="sm:col-span-5" placeholder={t('Thêm ren, đổi kiểu cổ, may gấp…')} value={r.name} onChange={(e) => setRow(k, { name: e.target.value })} />
            ) : (
              <Select className="sm:col-span-5" value={r.serviceId} onChange={(e) => setRow(k, { serviceId: e.target.value })}>
                <option value="">{t('Chọn mẫu')}</option>
                {(services.data ?? [])
                  .filter((s) => s.active && s.kind === (r.kind === 'alter' ? 'alter' : 'tailor'))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {fmtVnd(s.price)}
                    </option>
                  ))}
              </Select>
            )}
            <Input className="sm:col-span-2" type="number" min={0.01} step={r.kind === 'material' ? 0.1 : 1} value={r.qty} onChange={(e) => setRow(k, { qty: Math.max(0.01, Number(e.target.value) || 1) })} />
            <Input className="sm:col-span-2" type="number" min={0} step={1000} value={r.price ?? priceOf(r)} onChange={(e) => setRow(k, { price: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) })} />
            <Button className="sm:col-span-1" variant="ghost" onClick={() => setRows(rows.filter((_, i) => i !== k))} disabled={rows.length === 1}>
              ×
            </Button>
          </div>
        ))}
        <Button size="sm" variant="secondary" onClick={() => setRows([...rows, { kind: 'extra', serviceId: '', materialId: '', name: '', qty: 1, price: null }])}>
          <Plus size={14} /> {t('Thêm dòng')}
        </Button>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="text-xs text-slate-500">{t('Phát sinh chỉ tính tiền và giao thợ sau khi khách đồng ý.')}</p>
      </div>
    </Modal>
  );
}

function ApproveDialog({ job: j, onClose, onDone }: DlgProps) {
  const pending = j.lines.filter((l) => l.state === 'pending');
  const [yes, setYes] = useState<Record<string, boolean>>(Object.fromEntries(pending.map((l) => [l.id, true])));
  const [channel, setChannel] = useState<ApprovalChannel>('in_store');
  const [note, setNote] = useState('');
  const { busy, run } = useAct();
  const sum = pending.filter((l) => yes[l.id]).reduce((a, l) => a + l.amount, 0);
  const save = async () => {
    const r = await run(
      'a',
      () =>
        api.post<JobDto>(`/jobs/${j.id}/approve`, {
          approve: pending.filter((l) => yes[l.id]).map((l) => l.id),
          decline: pending.filter((l) => !yes[l.id]).map((l) => l.id),
          channel,
          note,
        }),
      t('Đã ghi nhận'),
    );
    if (r) {
      onDone(r);
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} title={t('Khách duyệt phát sinh')} footer={<Foot onClose={onClose} onOk={() => void save()} busy={busy === 'a'} label={t('Ghi nhận')} />}>
      <ul className="space-y-1.5">
        {pending.map((l) => (
          <li key={l.id} className="flex items-center gap-3 text-sm">
            <label className="flex flex-1 items-center gap-2">
              <input type="checkbox" checked={!!yes[l.id]} onChange={(e) => setYes({ ...yes, [l.id]: e.target.checked })} />
              {l.name} × {fmtNum(l.qty)}
            </label>
            <span className="font-semibold">{fmtVnd(l.amount)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label={t('Khách xác nhận qua')}>
          <Select value={channel} onChange={(e) => setChannel(e.target.value as ApprovalChannel)}>
            {APPROVAL_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {t(APPROVAL_CHANNEL_LABELS[c])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <p className="mt-2 text-sm">{t('Khách đồng ý: {n}', { n: fmtVnd(sum) })}</p>
    </Modal>
  );
}

function PayLines({ value, onChange, total }: { value: { method: PayMethod; amount: number }[]; onChange: (v: { method: PayMethod; amount: number }[]) => void; total: number }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {PAY_METHODS.map((m) => (
          <Button key={m} size="sm" variant={value.length === 1 && value[0]!.method === m ? 'primary' : 'outline'} onClick={() => onChange([{ method: m, amount: total }])}>
            {t(PAY_METHOD_LABELS[m])}
          </Button>
        ))}
      </div>
      {value.map((p, k) => (
        <div key={k} className="flex items-center gap-2">
          <Select className="w-40!" value={p.method} onChange={(e) => onChange(value.map((x, i) => (i === k ? { ...x, method: e.target.value as PayMethod } : x)))}>
            {PAY_METHODS.map((m) => (
              <option key={m} value={m}>
                {t(PAY_METHOD_LABELS[m])}
              </option>
            ))}
          </Select>
          <Input type="number" min={0} step={1000} value={p.amount} onChange={(e) => onChange(value.map((x, i) => (i === k ? { ...x, amount: Math.max(0, Number(e.target.value) || 0) } : x)))} />
        </div>
      ))}
      {value.length < 3 && (
        <button className="text-sm text-brand-700" onClick={() => onChange([...value, { method: 'transfer', amount: Math.max(0, total - value.reduce((a, x) => a + x.amount, 0)) }])}>
          {t('+ Chia nhiều cách trả')}
        </button>
      )}
    </div>
  );
}

function VietQr({ amount, code }: { amount: number; code: string }) {
  const qr = useQuery({ queryKey: ['vietqr', amount, code], queryFn: () => api.get<{ payload: string | null }>(`/vietqr?amount=${amount}&code=${code}`), enabled: amount > 0 });
  if (!amount || !qr.data?.payload) return null;
  return (
    <div className="flex justify-center">
      <QrImage text={qr.data.payload} size={180} />
    </div>
  );
}

/** Giao từng món trước khi xong cả đơn; đồng phục giao theo người (BR-19). */
function HandoverDialog({ job: j, onClose, onDone }: DlgProps) {
  const lines = j.lines.filter((l) => (l.kind === 'garment' || l.kind === 'alter') && l.state === 'approved' && l.deliveredQty < l.qty);
  const usePeople = j.kind === 'uniform' && j.people.some((p) => !p.deliveredAt);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [people, setPeople] = useState<Record<string, boolean>>({});
  const [pays, setPays] = useState<{ method: PayMethod; amount: number }[]>([]);
  const [receiverName, setName] = useState(j.customerName);
  const [key] = useState(newKey);
  const { busy, run } = useAct([['jobs'], ['job-counts'], ['cash'], ['report']]);
  const pieces = lines.reduce((a, l) => a + l.qty, 0) + j.lines.reduce((a, l) => a + (l.kind !== 'material' ? l.deliveredQty : 0), 0);
  const deliveredBefore = j.lines.reduce((a, l) => a + l.deliveredQty, 0);
  const adding = Object.values(qty).reduce((a, b) => a + b, 0) + Object.values(people).filter(Boolean).length;
  const need = pieces ? Math.max(0, Math.round((j.due * (deliveredBefore + adding)) / pieces) - j.paid) : 0;
  const paying = pays.reduce((a, p) => a + p.amount, 0);
  const save = async () => {
    const r = await run(
      'h',
      () =>
        api.post<JobDto>(`/jobs/${j.id}/handover`, {
          clientKey: key,
          items: Object.entries(qty)
            .filter(([, n]) => n > 0)
            .map(([lineId, n]) => ({ lineId, qty: n })),
          personIds: Object.keys(people).filter((k) => people[k]),
          receiverName,
          payments: pays.filter((p) => p.amount > 0),
        }),
      t('Đã giao'),
    );
    if (r) {
      onDone(r);
      onClose();
    }
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Giao từng món')}
      footer={<Foot onClose={onClose} onOk={() => void save()} busy={busy === 'h'} label={t('Xác nhận giao')} disabled={!adding || paying < need || !receiverName.trim()} />}
    >
      <div className="space-y-3">
        {usePeople ? (
          <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 p-2 text-sm">
            {j.people
              .filter((p) => !p.deliveredAt)
              .map((p) => (
                <label key={p.id} className="flex items-center gap-2 py-0.5">
                  <input type="checkbox" checked={!!people[p.id]} onChange={(e) => setPeople({ ...people, [p.id]: e.target.checked })} />
                  <span className="flex-1">{p.name}</span>
                  <span className="font-semibold">{p.size}</span>
                  <span className="w-40 truncate text-xs text-slate-500">{j.lines.find((l) => l.id === p.lineId)?.name}</span>
                </label>
              ))}
          </div>
        ) : (
          lines.map((l) => (
            <div key={l.id} className="flex items-center gap-3 text-sm">
              <span className="flex-1">
                {l.name} <span className="text-slate-500">({t('còn {n}', { n: l.qty - l.deliveredQty })})</span>
              </span>
              <Input className="w-24!" type="number" min={0} max={l.qty - l.deliveredQty} value={qty[l.id] ?? 0} onChange={(e) => setQty({ ...qty, [l.id]: Math.max(0, Math.min(l.qty - l.deliveredQty, Math.round(Number(e.target.value) || 0))) })} />
            </div>
          ))
        )}
        <p className="text-sm">
          {t('Cần thu ít nhất')}: <b>{fmtVnd(need)}</b> <span className="text-xs text-slate-500">({t('theo tỉ lệ số món đã giao, trừ số đã trả')})</span>
        </p>
        <PayLines value={pays} onChange={setPays} total={need} />
        <VietQr amount={pays.find((p) => p.method === 'transfer')?.amount ?? 0} code={j.code} />
        <Field label={t('Người nhận')}>
          <Input value={receiverName} onChange={(e) => setName(e.target.value)} />
        </Field>
        <p className="text-xs text-slate-500">{t('Chỉ giao được món đã làm xong mọi công đoạn.')}</p>
      </div>
    </Modal>
  );
}

function DeliverDialog({ job: j, onClose, onDone }: DlgProps) {
  const left = Math.max(0, j.balance);
  const [pays, setPays] = useState<{ method: PayMethod; amount: number }[]>(left ? [{ method: 'cash', amount: left }] : []);
  const [receiverName, setName] = useState(j.customerName);
  const [receiverPhone, setPhone] = useState(j.customerPhone);
  const [refundMethod, setRefund] = useState<PayMethod>('cash');
  const [key] = useState(newKey);
  const { busy, run } = useAct([['jobs'], ['job-counts'], ['cash'], ['payroll'], ['report']]);
  const paying = pays.reduce((a, p) => a + p.amount, 0);
  const save = async () => {
    const r = await run('d', () => api.post<JobDto>(`/jobs/${j.id}/deliver`, { clientKey: key, from: 'ready', payments: pays.filter((p) => p.amount > 0), refundMethod, receiverName, receiverPhone }), t('Đã trả hàng'));
    if (r) {
      onDone(r);
      onClose();
      void printJob(r.id, 'delivery');
    }
  };
  return (
    <Modal open onClose={onClose} title={t('Trả hàng {code}', { code: j.code })} footer={<Foot onClose={onClose} onOk={() => void save()} busy={busy === 'd'} label={t('Xác nhận trả hàng')} disabled={paying !== left || !receiverName.trim()} />}>
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2 text-sm">
          <Stat k={t('Phải trả')} v={fmtVnd(j.due)} />
          <Stat k={t('Đã thu')} v={fmtVnd(j.paid)} />
          <Stat k={j.balance >= 0 ? t('Còn phải thu') : t('Trả lại khách')} v={fmtVnd(Math.abs(j.balance))} strong />
        </div>
        {left > 0 && <PayLines value={pays} onChange={setPays} total={left} />}
        {j.balance < 0 && (
          <Field label={t('Trả lại tiền thừa bằng')}>
            <Select value={refundMethod} onChange={(e) => setRefund(e.target.value as PayMethod)}>
              {PAY_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(PAY_METHOD_LABELS[m])}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <VietQr amount={pays.find((p) => p.method === 'transfer')?.amount ?? 0} code={j.code} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('Người nhận hàng')}>
            <Input value={receiverName} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t('Số điện thoại người nhận')}>
            <Input value={receiverPhone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">{t('Khách kiểm tra hàng trước khi nhận. Đơn đã trả không sửa được, điều chỉnh bằng hoàn tiền.')}</p>
      </div>
    </Modal>
  );
}

function PayDialog({ job: j, refund, onClose, onDone }: DlgProps & { refund: boolean }) {
  const [method, setMethod] = useState<PayMethod>('cash');
  const [amount, setAmount] = useState(refund ? 0 : Math.max(0, j.balance));
  const [note, setNote] = useState('');
  const [key] = useState(newKey);
  const { busy, run } = useAct([['jobs'], ['cash'], ['report']]);
  const save = async () => {
    const r = await run(
      'p',
      () => (refund ? api.post<JobDto>(`/jobs/${j.id}/refund`, { clientKey: key, method, amount, reason: note }) : api.post<JobDto>(`/jobs/${j.id}/payments`, { clientKey: key, method, amount, note })),
      t('Đã lưu'),
    );
    if (r) {
      onDone(r);
      onClose();
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={refund ? t('Hoàn tiền cho khách') : t('Thu cọc, thu trước')}
      footer={<Foot onClose={onClose} onOk={() => void save()} busy={busy === 'p'} label={refund ? t('Hoàn tiền') : t('Thu tiền')} disabled={!amount || (refund && !note.trim())} danger={refund} />}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Hình thức')}>
          <Select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
            {PAY_METHODS.map((m) => (
              <option key={m} value={m}>
                {t(PAY_METHOD_LABELS[m])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Số tiền')}>
          <Input type="number" min={0} step={1000} value={amount} onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))} autoFocus />
        </Field>
        <Field label={refund ? t('Lý do hoàn tiền') : t('Ghi chú')} className="sm:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      {!refund && method === 'transfer' && <VietQr amount={amount} code={j.code} />}
      {refund && <p className="mt-2 text-xs text-slate-500">{t('Đơn đã trả không sửa được nữa; hoàn tiền là chứng từ điều chỉnh liên kết với đơn.')}</p>}
    </Modal>
  );
}

function DiscountDialog({ job: j, onClose, onDone }: DlgProps) {
  const [amount, setAmount] = useState(j.discount);
  const [reason, setReason] = useState(j.discountReason);
  const { busy, run } = useAct();
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Giảm giá')}
      footer={
        <Foot
          onClose={onClose}
          busy={busy === 'g'}
          label={t('Lưu')}
          disabled={amount > j.approvedAmount || (amount > 0 && !reason.trim())}
          onOk={async () => {
            const r = await run('g', () => api.post<JobDto>(`/jobs/${j.id}/discount`, { discount: amount, reason }), t('Đã lưu'));
            if (r) {
              onDone(r);
              onClose();
            }
          }}
        />
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Số tiền giảm (tối đa {n})', { n: fmtVnd(j.approvedAmount) })}>
          <Input type="number" min={0} step={1000} value={amount} onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))} autoFocus />
        </Field>
        <Field label={t('Lý do giảm giá')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function CancelDialog({ job: j, onClose, onDone }: DlgProps) {
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<PayMethod>('cash');
  const { busy, run } = useAct([['jobs'], ['job-counts'], ['materials'], ['cash']]);
  const save = async () => {
    const r = await run('c', () => api.post<JobDto>(`/jobs/${j.id}/cancel`, { reason, refundMethod: method }), t('Đã hủy đơn'));
    if (r) {
      onDone(r);
      onClose();
    }
  };
  const issued = j.lines.some((l) => l.issuedQty > 0);
  return (
    <Modal open onClose={onClose} title={t('Hủy đơn {code}', { code: j.code })} footer={<Foot onClose={onClose} onOk={() => void save()} busy={busy === 'c'} label={t('Hủy đơn')} disabled={!reason.trim()} danger />}>
      <div className="space-y-3">
        {issued && <p className="text-sm text-amber-700">{t('Vải, phụ liệu đã xuất sẽ tự hoàn về kho.')}</p>}
        {j.paid > 0 && (
          <Field label={t('Hoàn lại {n} đã thu bằng', { n: fmtVnd(j.paid) })}>
            <Select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
              {PAY_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(PAY_METHOD_LABELS[m])}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t('Lý do hủy')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

function EditDialog({ job: j, onClose, onDone }: DlgProps) {
  const [f, setF] = useState({
    customerId: j.customerId,
    customerName: j.customerName,
    customerPhone: j.customerPhone,
    organization: j.organization,
    request: j.request,
    intakeNote: j.intakeNote,
    promisedAt: j.promisedAt,
    reason: '',
  });
  const { busy, run } = useAct();
  const save = async () => {
    const r = await run('e', () => api.put<JobDto>(`/jobs/${j.id}`, f), t('Đã lưu'));
    if (r) {
      onDone(r);
      onClose();
    }
  };
  const S = (k: 'organization' | 'request' | 'intakeNote' | 'reason') => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  return (
    <Modal open wide onClose={onClose} title={t('Sửa thông tin đơn')} footer={<Foot onClose={onClose} onOk={() => void save()} busy={busy === 'e'} label={t('Lưu')} disabled={!f.reason.trim()} />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tên khách')}>
          <Input value={f.customerName} onChange={(e) => setF({ ...f, customerId: null as unknown as string, customerName: e.target.value })} />
        </Field>
        <Field label={t('Số điện thoại')}>
          <Input value={f.customerPhone} onChange={(e) => setF({ ...f, customerId: null as unknown as string, customerPhone: e.target.value })} />
        </Field>
        {j.kind === 'uniform' && (
          <Field label={t('Đơn vị')}>
            <Input {...S('organization')} />
          </Field>
        )}
        <Field label={t('Hẹn trả')}>
          <Input type="datetime-local" value={toLocal(f.promisedAt)} onChange={(e) => setF({ ...f, promisedAt: fromLocal(e.target.value) })} />
        </Field>
        <Field label={t('Yêu cầu')} className="sm:col-span-2">
          <Textarea rows={2} {...S('request')} />
        </Field>
        <Field label={t('Ghi chú nội bộ')} className="sm:col-span-2">
          <Input {...S('intakeNote')} />
        </Field>
        <Field label={t('Lý do sửa')} className="sm:col-span-2">
          <Input {...S('reason')} />
        </Field>
      </div>
    </Modal>
  );
}
