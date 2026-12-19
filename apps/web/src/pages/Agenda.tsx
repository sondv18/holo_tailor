// SPDX-License-Identifier: GPL-3.0-or-later
// Lịch hẹn: hẹn thử và hẹn trả của các đơn đang mở theo từng ngày; hẹn đã qua mà chưa xong xếp đầu, tô đỏ (BR-15, BR-16).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, PackageCheck, Shirt } from 'lucide-react';
import type { JobStatus } from '@tailor/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, loc } from '../lib/format.ts';
import { Button, Card, Empty, Loading, PageHeader, cx } from '../components/ui.tsx';
import { StatusBadge } from '../components/JobBits.tsx';

interface AgendaItem {
  type: 'fitting' | 'pickup';
  at: number;
  no: number;
  jobId: string;
  code: string;
  status: JobStatus;
  customer: string;
  late: boolean;
}

const DAY = 86_400_000;
const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export default function Agenda() {
  const [from, setFrom] = useState(() => startOfDay(Date.now()));
  const days = 7;
  const to = from + days * DAY;
  const q = useQuery({ queryKey: ['jobs', 'agenda', from], queryFn: () => api.get<AgendaItem[]>(`/agenda?from=${from}&to=${to}`) });
  const late = (q.data ?? []).filter((x) => x.at < from && x.late);
  const byDay = Array.from({ length: days }, (_, i) => {
    const d0 = from + i * DAY;
    // Ngày có giờ đổi (nếu có) vẫn lấy theo nửa đêm của ngày đó
    const s = startOfDay(d0 + DAY / 2);
    const e = startOfDay(s + DAY + DAY / 2);
    return { s, items: (q.data ?? []).filter((x) => x.at >= s && x.at < e) };
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Lịch hẹn')}
        subtitle={t('Hẹn thử và hẹn trả của đơn đang làm trong 7 ngày')}
        actions={
          <div data-tour="agenda-nav" className="flex gap-1">
            <Button variant="outline" size="sm" onClick={() => setFrom(startOfDay(from - days * DAY + DAY / 2))} aria-label={t('Tuần trước')}>
              <ChevronLeft size={16} />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setFrom(startOfDay(Date.now()))}>
              {t('Hôm nay')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setFrom(startOfDay(to + DAY / 2))} aria-label={t('Tuần sau')}>
              <ChevronRight size={16} />
            </Button>
          </div>
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : (
        <>
          {late.length > 0 && (
            <Card title={t('Quá hẹn, chưa xong')} className="border-red-200">
              <Items items={late} showDate />
            </Card>
          )}
          <div data-tour="agenda-days" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {byDay.map(({ s, items }) => (
              <Card key={s} title={new Date(s).toLocaleDateString(loc(), { weekday: 'long', day: '2-digit', month: '2-digit' })}>
                {items.length ? <Items items={items} /> : <Empty title={t('Không có hẹn')} />}
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Items({ items, showDate }: { items: AgendaItem[]; showDate?: boolean }) {
  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {items.map((x) => (
        <li key={`${x.type}-${x.jobId}-${x.no}`}>
          <Link to={`/jobs/${x.jobId}`} className="flex items-center gap-2 py-1.5 hover:bg-slate-50">
            <span className={cx('w-24 shrink-0 tabular', x.late ? 'font-semibold text-red-600' : 'text-slate-500')}>
              {showDate ? fmtDateTime(x.at) : new Date(x.at).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' })}
            </span>
            {x.type === 'fitting' ? <Shirt size={14} className="shrink-0 text-violet-600" /> : <PackageCheck size={14} className="shrink-0 text-emerald-600" />}
            <span className="min-w-0 flex-1 truncate">
              {x.type === 'fitting' ? t('Thử lần {n}', { n: x.no }) : t('Hẹn trả')} · <b className="font-semibold">{x.code}</b> · {x.customer}
            </span>
            <StatusBadge status={x.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
