// SPDX-License-Identifier: GPL-3.0-or-later
// Mảnh giao diện dùng chung cho đơn may: nhãn trạng thái, loại đơn, bảng số đo.
import { JOB_KIND_LABELS, JOB_STATUS_COLORS, JOB_STATUS_LABELS, MEASURE_FIELDS, MEASURE_FIELD_LABELS, type JobKind, type JobStatus, type MeasureKind, type MeasureValuesT } from '@tailor/shared';
import { t } from '../lib/i18n.ts';
import { Badge } from './ui.tsx';

export function StatusBadge({ status }: { status: JobStatus }) {
  return <Badge color={JOB_STATUS_COLORS[status]}>{t(JOB_STATUS_LABELS[status])}</Badge>;
}

const KIND_COLORS: Record<JobKind, string> = { tailor: 'blue', alter: 'amber', uniform: 'violet' };
export function KindBadge({ kind }: { kind: JobKind }) {
  return <Badge color={KIND_COLORS[kind]}>{t(JOB_KIND_LABELS[kind])}</Badge>;
}

/** Bảng số đo gọn: "Vòng ngực 88 · Eo 70 …"; có bản trước thì tô số đã đổi. */
export function MeasureGrid({ kind, values, before }: { kind: MeasureKind; values: MeasureValuesT; before?: MeasureValuesT | null }) {
  const fields = MEASURE_FIELDS[kind].filter((f) => values[f] !== undefined || before?.[f] !== undefined);
  if (!fields.length) return <span className="text-sm text-slate-400">{t('Chưa có số đo')}</span>;
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm sm:grid-cols-3">
      {fields.map((f) => {
        const changed = before && before[f] !== values[f];
        return (
          <div key={f} className="flex justify-between gap-2">
            <span className="text-slate-500">{t(MEASURE_FIELD_LABELS[f] ?? f)}</span>
            <span className={changed ? 'font-semibold text-amber-700' : 'font-medium'}>
              {values[f] ?? '—'}
              {changed && before?.[f] !== undefined && <span className="ml-1 text-xs font-normal text-slate-400 line-through">{before[f]}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
