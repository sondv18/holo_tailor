// SPDX-License-Identifier: GPL-3.0-or-later
// Tổng quan: số đơn theo trạng thái, đơn trễ hẹn, hẹn thử hôm nay; người xem được báo cáo thấy luôn báo cáo kỳ.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Download, Printer } from 'lucide-react';
import { JOB_KINDS, JOB_KIND_LABELS, JOB_STATUS_LABELS, OPEN_STATUSES, PAY_METHOD_LABELS, PAY_METHODS, ROLE_LABELS, STAGES, STAGE_LABELS, type JobListItemDto, type JobStatus, type ReportDto, type ShopDto } from '@tailor/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtNum, fmtVnd } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { PeriodPicker, presets, type Period } from '../components/PeriodPicker.tsx';
import { Button, Card, Loading, PageHeader, cx } from '../components/ui.tsx';
import { OnboardingChecklist } from '../onboarding/index.ts';
import { JobTable } from './Jobs.tsx';

type Counts = Record<JobStatus, number> & { overdue: number };

export default function Dashboard() {
  const me = useApp((s) => s.me)!;
  const can = useApp((s) => s.can);
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const view = can('job.view');
  const counts = useQuery({ queryKey: ['job-counts'], queryFn: () => api.get<Counts>('/jobs/counts'), enabled: view });
  const overdue = useQuery({ queryKey: ['jobs', 'dash-overdue'], queryFn: () => api.get<JobListItemDto[]>('/jobs?filter=overdue&limit=10'), enabled: view });
  const fitToday = useQuery({ queryKey: ['jobs', 'dash-fitting'], queryFn: () => api.get<JobListItemDto[]>('/jobs?filter=fitting_today&limit=20'), enabled: view });
  const c = counts.data;
  return (
    <div className="space-y-4">
      <PageHeader title={shop.data?.name ?? 'HOLO Tailor'} subtitle={`${me.fullName} · ${t(ROLE_LABELS[me.role])}`} />
      <OnboardingChecklist />
      {view && (
        <div data-tour="dash-status" className="grid min-h-16 grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8 print:hidden">
          {c && (
            <>
          {OPEN_STATUSES.map((s) => (
            <Link key={s} to={`/jobs?f=${s === 'ready' ? 'ready' : s === 'fitting' ? 'fitting_today' : 'open'}`} className="rounded-xl border border-slate-200 bg-white px-3 py-2 hover:border-brand-300">
              <div className="truncate text-xs text-slate-500">{t(JOB_STATUS_LABELS[s])}</div>
              <div className="text-xl font-bold tabular">{c[s]}</div>
            </Link>
          ))}
          <Link to="/jobs?f=overdue" className={cx('rounded-xl border px-3 py-2', c.overdue ? 'border-red-300 bg-red-50 text-red-700' : 'border-slate-200 bg-white')}>
            <div className="truncate text-xs">{t('Trễ hẹn')}</div>
            <div className="text-xl font-bold tabular">{c.overdue}</div>
          </Link>
            </>
          )}
        </div>
      )}
      {view && fitToday.isPending && <div data-tour="dash-fittings" className="min-h-16 print:hidden" />}
      {view && !!fitToday.data?.length && (
        <Card tour="dash-fittings" title={t('Hẹn thử hôm nay')} className="print:hidden">
          <JobTable rows={fitToday.data} compact />
        </Card>
      )}
      {view && !!overdue.data?.length && (
        <Card title={t('Đơn trễ hẹn trả')} className="print:hidden">
          <JobTable rows={overdue.data} compact />
        </Card>
      )}
      {can('report.view') ? (
        <ReportSection />
      ) : (
        <Card title={t('Quy trình một đơn may')}>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>{t('Nhận đơn: đo khách, chọn mẫu và vải, đặt cọc, hẹn thử, in biên nhận.')}</li>
            <li>{t('Giao công đoạn cắt, may, vắt sổ, đính cúc, là cho thợ; thợ báo xong từng công đoạn.')}</li>
            <li>{t('Khách thử: đạt thì kiểm tra hoàn thiện, chưa đạt thì ghi chỉnh số đo và sửa sau thử.')}</li>
            <li>{t('Trả hàng, thu nốt tiền; tiền công thợ tính theo công đoạn đã làm.')}</li>
          </ol>
        </Card>
      )}
    </div>
  );
}

/** Khối báo cáo: chọn kỳ, In, Excel và các bảng số liệu (BR-25). */
function ReportSection() {
  const [p, setP] = useState<Period>(() => presets()[2]!.p);
  const q = useQuery({ queryKey: ['report', p.from, p.to], queryFn: () => api.get<ReportDto>(`/reports?from=${p.from}&to=${p.to}`) });
  const r = q.data;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div data-tour="reports-period">
          <PeriodPicker value={p} onChange={setP} />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer size={16} /> {t('In')}
          </Button>
          <Button data-tour="reports-export" variant="outline" onClick={() => void download(`/reports/export?from=${p.from}&to=${p.to}`, 'bao-cao.xlsx').catch((e) => toast(errMsg(e), 'error'))}>
            <Download size={16} /> {t('Excel')}
          </Button>
        </div>
      </div>
      <div className="mb-3 hidden text-sm print:block">
        {fmtDate(p.from)} → {fmtDate(p.to)}
      </div>
      {!r ? (
        // Khung data-tour có ngay từ lúc vào màn: bấm ❓ lúc đang tải không bỏ bước của Hướng dẫn
        <div className="space-y-4">
          <div data-tour="reports-stats" className="min-h-16">
            <Loading />
          </div>
          <div data-tour="reports-profit" className="min-h-16" />
        </div>
      ) : (
        <div className="space-y-4">
          <div data-tour="reports-stats" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label={t('Doanh thu')} value={fmtVnd(r.revenue)} sub={r.discount ? t('đã trừ giảm giá {n}', { n: fmtVnd(r.discount) }) : undefined} strong />
            <Tile label={t('Lãi gộp')} value={fmtVnd(r.grossProfit)} sub={t('doanh thu − giá vốn vải, phụ liệu − hoàn tiền')} tone={r.grossProfit < 0 ? 'red' : undefined} />
            <Tile label={t('Đơn đã trả')} value={fmtNum(r.delivered)} sub={t('{p} món · nhận {a} · hủy {b}', { p: fmtNum(r.pieces), a: r.received, b: r.cancelled })} />
            <Tile
              label={t('Đúng hẹn')}
              value={r.onTimeRate === null ? '—' : `${Math.round(r.onTimeRate * 100)}%`}
              sub={t('trung bình {n} ngày một đơn', { n: fmtNum(Math.round(r.avgLeadDays * 10) / 10) })}
            />
          </div>

          <Card title={t('Doanh thu theo ngày')}>
            <DayBars data={r.byDay} from={r.from} to={r.to} />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={t('Năng suất thợ')}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm tabular">
                  <thead className="text-right text-xs text-slate-500">
                    <tr>
                      <th className="py-1 pr-3 text-left">{t('Thợ')}</th>
                      {STAGES.map((st) => (
                        <th key={st} className="pr-2">
                          {t(STAGE_LABELS[st])}
                        </th>
                      ))}
                      <th className="pr-2">{t('Làm lại')}</th>
                      <th>{t('Tiền công')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-right">
                    {r.byStaff.map((s) => (
                      <tr key={s.staffId}>
                        <td className="py-1.5 pr-3 text-left font-medium">{s.name}</td>
                        {STAGES.map((st) => (
                          <td key={st} className="pr-2">
                            {s.byStage[st] ? fmtNum(s.byStage[st]) : ''}
                          </td>
                        ))}
                        <td className={cx('pr-2', s.rework > 0 && 'text-amber-700')}>{s.rework || ''}</td>
                        <td className="font-semibold">{fmtVnd(s.wage)}</td>
                      </tr>
                    ))}
                    {r.byStaff.length === 0 && (
                      <tr>
                        <td colSpan={STAGES.length + 3} className="py-3 text-left text-slate-500">
                          {t('Chưa có công đoạn nào làm xong trong kỳ.')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card title={t('Cơ cấu doanh thu')}>
              <dl className="space-y-1.5 text-sm tabular">
                {JOB_KINDS.map((k) => (
                  <Line key={k} label={`${t(JOB_KIND_LABELS[k])} (${r.byKind[k].jobs})`} value={fmtVnd(r.byKind[k].revenue)} muted />
                ))}
                <div className="border-t border-slate-200 pt-1.5" />
                <Line label={t('Tiền may, sửa')} value={fmtVnd(r.sewingRevenue)} />
                <Line label={t('Vải, phụ liệu')} value={fmtVnd(r.materialRevenue)} />
                <Line label={`− ${t('Giá vốn vải, phụ liệu')}`} value={`−${fmtVnd(r.materialCost)}`} muted />
                {r.refunds > 0 && <Line label={`− ${t('Hoàn tiền')}`} value={`−${fmtVnd(r.refunds)}`} muted />}
                <div className="border-t border-slate-200 pt-1.5">
                  <Line label={t('Lãi gộp')} value={fmtVnd(r.grossProfit)} strong />
                </div>
              </dl>
            </Card>
            <Card title={t('Sản phẩm may nhiều')}>
              <Bars rows={r.topGarments.slice(0, 10).map((s) => ({ label: s.name, value: s.amount, note: `×${fmtNum(s.qty)}` }))} empty={t('Không có số liệu.')} />
            </Card>
            <Card title={t('Vải, phụ liệu đã dùng')}>
              <Bars rows={r.fabricUsage.slice(0, 10).map((s) => ({ label: s.name, value: s.cost, note: `${fmtNum(s.qty)} ${s.unit}` }))} empty={t('Không có số liệu.')} />
            </Card>
            <Card title={t('Chất lượng')}>
              <dl className="space-y-1.5 text-sm tabular">
                <Line label={t('Số lần thử trung bình một đơn may đo')} value={fmtNum(Math.round(r.avgFittings * 10) / 10)} />
                <Line label={t('Lần phải sửa sau thử')} value={fmtNum(r.alterAfterFitting)} />
                <Line label={t('Lần kiểm tra không đạt')} value={fmtNum(r.qcFailed)} />
              </dl>
            </Card>
            <Card title={t('Theo cách thanh toán')}>
              <Bars rows={PAY_METHODS.map((m) => ({ label: t(PAY_METHOD_LABELS[m]), value: r.byMethod[m] }))} empty="" />
            </Card>
            <Card tour="reports-profit" title={t('Lãi từng đơn')}>
              {r.orderProfit.length ? (
                <div className="max-h-80 overflow-y-auto">
                  <table className="w-full text-sm tabular">
                    <thead className="text-right text-xs text-slate-500">
                      <tr>
                        <th className="py-1 pr-3 text-left">{t('Đơn')}</th>
                        <th className="pr-3">{t('Doanh thu')}</th>
                        <th className="pr-3">{t('Vải')}</th>
                        <th className="pr-3">{t('Công')}</th>
                        <th>{t('Lãi')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-right">
                      {r.orderProfit.map((o) => (
                        <tr key={o.id}>
                          <td className="py-1.5 pr-3 text-left">
                            <Link to={`/jobs/${o.id}`} className="font-medium text-brand-700 hover:underline">
                              {o.code}
                            </Link>{' '}
                            <span className="text-xs text-slate-500">{o.customer}</span>
                          </td>
                          <td className="pr-3">{fmtVnd(o.revenue)}</td>
                          <td className="pr-3">{fmtVnd(o.materialCost)}</td>
                          <td className="pr-3">{fmtVnd(o.wage)}</td>
                          <td className={cx('font-semibold', o.profit < 0 && 'text-red-600')}>{fmtVnd(o.profit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">{t('Không có số liệu.')}</p>
              )}
            </Card>
            <Card title={t('Thu chi và lãi lỗ')}>
              <dl className="space-y-1.5 text-sm tabular">
                <Line label={t('Lãi gộp đơn may')} value={fmtVnd(r.grossProfit)} />
                <Line label={`− ${t('Tiền công thợ')}`} value={`−${fmtVnd(r.wages)}`} muted />
                {r.cash
                  .filter((x) => x.kind === 'in')
                  .map((x) => (
                    <Line key={'i' + x.category} label={`+ ${x.category}`} value={fmtVnd(x.amount)} muted />
                  ))}
                {r.cash
                  .filter((x) => x.kind === 'out')
                  .map((x) => (
                    <Line key={'o' + x.category} label={`− ${x.category}`} value={`−${fmtVnd(x.amount)}`} muted />
                  ))}
                <div className="border-t border-slate-200 pt-1.5">
                  <Line label={t('Lãi lỗ')} value={fmtVnd(r.profit)} strong />
                </div>
              </dl>
              {r.newCustomers > 0 && <p className="mt-3 text-xs text-slate-500">{t('Khách mới: {n}.', { n: r.newCustomers })}</p>}
            </Card>
            <Card title={t('Vải, phụ liệu sắp hết')} actions={<Link to="/materials" className="text-sm text-brand-700 hover:underline">{t('Kho vải')}</Link>}>
              {r.lowStock.length ? (
                <ul className="divide-y divide-slate-100 text-sm">
                  {r.lowStock.map((x) => (
                    <li key={x.id} className="flex justify-between py-1.5">
                      <span>{x.name}</span>
                      <span className="font-semibold text-red-600 tabular">
                        {fmtNum(x.stock)} / {fmtNum(x.minStock)} {x.unit}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">{t('Không có vải, phụ liệu nào dưới mức tối thiểu.')}</p>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub, strong, tone }: { label: string; value: string; sub?: string; strong?: boolean; tone?: 'red' }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cx('mt-0.5 font-bold tabular', strong ? 'text-2xl text-brand-700' : 'text-xl text-slate-900', tone === 'red' && 'text-red-600')}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function Line({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className={muted ? 'text-slate-500' : 'text-slate-700'}>{label}</dt>
      <dd className={strong ? 'text-base font-bold' : 'font-semibold'}>{value}</dd>
    </div>
  );
}

/** Thanh ngang so sánh (một chuỗi, một màu). */
function Bars({ rows, empty }: { rows: { label: string; value: number; note?: string }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length || rows.every((r) => !r.value)) return <p className="text-sm text-slate-500">{empty || t('Không có số liệu.')}</p>;
  return (
    <ul className="space-y-2 text-sm">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${fmtVnd(r.value)}`}>
          <div className="mb-0.5 flex justify-between gap-2">
            <span className="truncate">
              {r.label} {r.note && <span className="text-slate-400">{r.note}</span>}
            </span>
            <span className="font-semibold tabular">{fmtVnd(r.value)}</span>
          </div>
          <div className="h-2 rounded-r bg-slate-100">
            <div className="h-2 rounded-r bg-brand-500" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Cột doanh thu theo ngày, có chú thích khi rê chuột. */
function DayBars({ data: raw, from, to }: { data: ReportDto['byDay']; from: string; to: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!raw.length) return <p className="text-sm text-slate-500">{t('Không có số liệu.')}</p>;
  const days: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); days.length <= 92 && d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const byDay = new Map(raw.map((d) => [d.day, d]));
  const data = days.length <= 92 ? days.map((day) => byDay.get(day) ?? { day, received: 0, delivered: 0, revenue: 0 }) : raw;
  const max = Math.max(1, ...data.map((d) => d.revenue));
  const h = hover !== null ? data[hover]! : null;
  return (
    <div>
      <div className="mb-2 h-5 text-sm text-slate-600">
        {h ? `${fmtDate(h.day)} · ${fmtVnd(h.revenue)} · ${t('nhận {a} đơn, trả {b} đơn', { a: h.received, b: h.delivered })}` : t('Rê chuột vào cột để xem số liệu')}
      </div>
      <div className="flex h-40 items-end gap-[2px] border-b border-slate-200" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => (
          <div key={d.day} className="flex h-full min-w-0 flex-1 cursor-default items-end" onMouseEnter={() => setHover(i)}>
            {d.revenue > 0 && <div className={cx('mx-auto w-full max-w-10 rounded-t', hover === i ? 'bg-brand-700' : 'bg-brand-500')} style={{ height: `${Math.max(2, (d.revenue / max) * 100)}%` }} />}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-slate-400">
        <span>{fmtDate(data[0]!.day)}</span>
        {data.length > 1 && <span>{fmtDate(data[data.length - 1]!.day)}</span>}
      </div>
    </div>
  );
}
