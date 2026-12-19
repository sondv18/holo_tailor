// SPDX-License-Identifier: GPL-3.0-or-later
// Bảng việc: các đơn may đang mở xếp cột theo trạng thái, đơn trễ hẹn trả tô đỏ, trễ hẹn thử tô cam; bấm thẻ để mở đơn.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { CalendarClock, Clock } from 'lucide-react';
import { JOB_STATUS_LABELS, OPEN_STATUSES, type JobListItemDto, type JobStatus } from '@tailor/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtAgo, fmtDateTime } from '../lib/format.ts';
import { useApp } from '../lib/store.ts';
import { Loading, PageHeader, Switch, cx } from '../components/ui.tsx';
import { KindBadge } from '../components/JobBits.tsx';

export default function Board() {
  const can = useApp((s) => s.can);
  const [mine, setMine] = useState(!can('job.assign'));
  const filter = mine ? 'mine' : 'open';
  const list = useQuery({ queryKey: ['jobs', `board:${filter}`], queryFn: () => api.get<JobListItemDto[]>(`/jobs?filter=${filter}&limit=500`) });
  const by = new Map<JobStatus, JobListItemDto[]>();
  for (const s of OPEN_STATUSES) by.set(s, []);
  for (const j of list.data ?? []) by.get(j.status)?.push(j);
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Bảng việc')}
        subtitle={t('Đơn đang làm theo từng bước; thẻ đỏ là quá hẹn trả, chữ cam là quá hẹn thử')}
        actions={can('job.assign') ? <label className="flex items-center gap-2 text-sm text-slate-600"><Switch checked={mine} onChange={setMine} label={t('Chỉ việc của tôi')} />{t('Chỉ việc của tôi')}</label> : undefined}
      />
      {list.isLoading ? (
        <Loading />
      ) : (
        <div data-tour="board-columns" className="flex gap-3 overflow-x-auto pb-2">
          {OPEN_STATUSES.map((s) => {
            const rows = by.get(s) ?? [];
            return (
              <div key={s} className="flex w-56 shrink-0 flex-col rounded-xl bg-slate-100 p-2">
                <div className="mb-2 flex items-center px-1 text-sm font-semibold text-slate-700">
                  {t(JOB_STATUS_LABELS[s])}
                  <span className="ml-auto rounded-full bg-white px-2 text-xs text-slate-500">{rows.length}</span>
                </div>
                <div className="space-y-2">
                  {rows.map((j) => (
                    <Link
                      key={j.id}
                      to={`/jobs/${j.id}`}
                      className={cx('block rounded-lg border bg-white p-2.5 text-sm shadow-sm hover:border-brand-300', j.overdue ? 'border-red-300' : 'border-slate-200')}
                    >
                      <div className="flex items-center gap-1">
                        <span className="font-semibold text-brand-700">{j.code}</span>
                        <KindBadge kind={j.kind} />
                        <span className="ml-auto text-xs text-slate-400" title={fmtDateTime(j.statusAt)}>
                          {fmtAgo(j.statusAt)}
                        </span>
                      </div>
                      <div className="mt-1 font-medium">{j.organization || j.customerName}</div>
                      <div className="line-clamp-2 text-xs text-slate-600">{j.summary}</div>
                      {j.nextFittingAt && (
                        <div className={cx('mt-1 flex items-center gap-0.5 text-xs', j.fittingOverdue ? 'font-semibold text-amber-700' : 'text-slate-500')}>
                          <CalendarClock size={12} /> {t('Thử')} {fmtDateTime(j.nextFittingAt)}
                        </div>
                      )}
                      <div className="mt-1.5 flex items-center gap-1 text-xs text-slate-500">
                        <span className="truncate">{t('Công đoạn {a}/{b}', { a: j.tasksDone, b: j.tasksTotal })}</span>
                        {j.promisedAt && (
                          <span className={cx('ml-auto flex shrink-0 items-center gap-0.5', j.overdue && 'font-semibold text-red-600')}>
                            <Clock size={12} />
                            {fmtDateTime(j.promisedAt)}
                          </span>
                        )}
                      </div>
                    </Link>
                  ))}
                  {!rows.length && <div className="px-1 py-3 text-center text-xs text-slate-400">{t('Trống')}</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
