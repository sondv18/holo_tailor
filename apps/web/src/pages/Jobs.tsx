// SPDX-License-Identifier: GPL-3.0-or-later
// Danh sách đơn may: lọc theo nhóm trạng thái, loại đơn, thợ; tìm theo mã đơn, tên khách, số điện thoại, đơn vị, tên sản phẩm.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { FileSpreadsheet, Plus, Scissors, Search } from 'lucide-react';
import { JOB_FILTERS, JOB_KINDS, JOB_KIND_LABELS, type JobFilter, type JobKind, type JobListItemDto, type JobStatus, type StaffDto } from '@tailor/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtVnd } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Button, Card, Empty, Input, Loading, PageHeader, Select, cx } from '../components/ui.tsx';
import { KindBadge, StatusBadge } from '../components/JobBits.tsx';

const FILTER_LABELS: Record<JobFilter, string> = {
  open: 'Đang làm',
  mine: 'Việc của tôi',
  overdue: 'Trễ hẹn',
  fitting_today: 'Hẹn thử hôm nay',
  ready: 'Chờ trả',
  pending: 'Phát sinh chờ duyệt',
  done: 'Đã trả',
  cancelled: 'Đã hủy',
  all: 'Tất cả',
};

type Counts = Record<JobStatus, number> & { overdue: number };

export function useDebounced<T>(v: T, ms = 300): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const h = setTimeout(() => setD(v), ms);
    return () => clearTimeout(h);
  }, [v, ms]);
  return d;
}

export default function Jobs() {
  const can = useApp((s) => s.can);
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const filter = (JOB_FILTERS as readonly string[]).includes(sp.get('f') ?? '') ? (sp.get('f') as JobFilter) : 'open';
  const [q, setQ] = useState('');
  const [staffId, setStaffId] = useState('');
  const [kind, setKind] = useState<JobKind | ''>('');
  const dq = useDebounced(q.trim());
  const params = new URLSearchParams({ filter, q: dq, ...(staffId ? { staff: staffId } : {}), ...(kind ? { kind } : {}) }).toString();
  const list = useQuery({ queryKey: ['jobs', params], queryFn: () => api.get<JobListItemDto[]>(`/jobs?${params}`) });
  const counts = useQuery({ queryKey: ['job-counts'], queryFn: () => api.get<Counts>('/jobs/counts') });
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api.get<StaffDto[]>('/staff') });
  const tailors = (staff.data ?? []).filter((s) => s.isTech && s.active);
  const c = counts.data;
  const countOf: Partial<Record<JobFilter, number>> = c
    ? { open: c.received + c.sewing + c.fitting + c.altering + c.qc + c.ready, overdue: c.overdue, ready: c.ready }
    : {};
  const filters = JOB_FILTERS.filter((f) => f !== 'mine' || !can('job.assign'));

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Đơn may')}
        subtitle={t('Tìm theo mã đơn, tên khách, số điện thoại, đơn vị, người mặc hoặc tên sản phẩm')}
        actions={
          <>
            {can('report.view') && (
              <Button variant="secondary" onClick={() => void download(`/jobs/export?${params}`, 'don-may.xlsx').catch((e) => toast(errMsg(e), 'error'))}>
                <FileSpreadsheet size={16} /> {t('Xuất Excel')}
              </Button>
            )}
            {can('job.create') && (
              <Button data-tour="jobs-new" onClick={() => nav('/jobs/new')}>
                <Plus size={16} /> {t('Nhận đơn')}
              </Button>
            )}
          </>
        }
      />
      <div data-tour="jobs-filters" className="flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <button
            key={f}
            onClick={() => setSp(f === 'open' ? {} : { f }, { replace: true })}
            className={cx(
              'rounded-full border px-3 py-1 text-sm',
              filter === f ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300',
              f === 'overdue' && filter !== f && (countOf.overdue ?? 0) > 0 && 'border-red-300 text-red-700',
            )}
          >
            {t(FILTER_LABELS[f])}
            {countOf[f] !== undefined && <span className="ml-1.5 opacity-75">{countOf[f]}</span>}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <div data-tour="jobs-search" className="relative min-w-64 flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder={t('Mã đơn, tên, số điện thoại, đơn vị…')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
        <Select className="w-40!" value={kind} onChange={(e) => setKind(e.target.value as JobKind | '')}>
          <option value="">{t('Mọi loại đơn')}</option>
          {JOB_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(JOB_KIND_LABELS[k])}
            </option>
          ))}
        </Select>
        {can('job.assign') && tailors.length > 0 && (
          <Select className="w-44!" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">{t('Mọi thợ may')}</option>
            {tailors.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <Card tour="jobs-list">
        {list.isLoading ? (
          <Loading />
        ) : !list.data?.length ? (
          <Empty icon={<Scissors size={28} />} title={t('Không có đơn nào')}>
            {can('job.create') && filter === 'open' && !dq && t('Bấm Nhận đơn khi khách đặt may hoặc mang đồ tới sửa.')}
          </Empty>
        ) : (
          <JobTable rows={list.data} />
        )}
      </Card>
    </div>
  );
}

export function JobTable({ rows, compact }: { rows: JobListItemDto[]; compact?: boolean }) {
  const can = useApp((s) => s.can);
  const money = can('job.price') || can('job.deliver');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr>
            <th className="py-1 pr-3">{t('Mã đơn')}</th>
            <th className="py-1 pr-3">{t('Khách')}</th>
            <th className="py-1 pr-3">{t('Sản phẩm')}</th>
            <th className="py-1 pr-3">{t('Trạng thái')}</th>
            {!compact && <th className="py-1 pr-3">{t('Công đoạn')}</th>}
            <th className="py-1 pr-3">{t('Hẹn thử')}</th>
            <th className="py-1 pr-3">{t('Hẹn trả')}</th>
            {money && <th className="py-1 pr-3 text-right">{t('Phải trả')}</th>}
            {money && !compact && <th className="py-1 text-right">{t('Đã thu')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((j) => (
            <tr key={j.id} className="border-t border-slate-100 hover:bg-slate-50">
              <td className="py-2 pr-3 whitespace-nowrap">
                <Link to={`/jobs/${j.id}`} className="font-semibold text-brand-700 hover:underline">
                  {j.code}
                </Link>
                <div className="mt-0.5">
                  <KindBadge kind={j.kind} />
                </div>
              </td>
              <td className="py-2 pr-3">
                <div>{j.organization || j.customerName || '—'}</div>
                <div className="text-xs text-slate-500">
                  {j.organization ? `${j.customerName} ` : ''}
                  {j.customerPhone}
                </div>
              </td>
              <td className="max-w-72 py-2 pr-3" title={j.summary}>
                <div className="truncate">{j.summary}</div>
                {j.hasPending && <div className="text-xs text-amber-700">{t('Có phát sinh chờ duyệt')}</div>}
              </td>
              <td className="py-2 pr-3">
                <StatusBadge status={j.status} />
              </td>
              {!compact && (
                <td className="py-2 pr-3 whitespace-nowrap text-slate-600">
                  {j.tasksTotal ? `${j.tasksDone}/${j.tasksTotal}` : '—'}
                </td>
              )}
              <td className={cx('py-2 pr-3 whitespace-nowrap', j.fittingOverdue && 'font-semibold text-amber-700')}>{j.nextFittingAt ? fmtDateTime(j.nextFittingAt) : '—'}</td>
              <td className={cx('py-2 pr-3 whitespace-nowrap', j.overdue && 'font-semibold text-red-600')}>
                {j.deliveredAt ? fmtDate(new Date(j.deliveredAt).toISOString()) : j.promisedAt ? fmtDateTime(j.promisedAt) : '—'}
                {j.overdue && <div className="text-xs">{t('Trễ hẹn')}</div>}
              </td>
              {money && <td className="py-2 pr-3 text-right">{j.due ? fmtVnd(j.due) : '—'}</td>}
              {money && !compact && <td className="py-2 text-right">{j.paid ? fmtVnd(j.paid) : '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
