// SPDX-License-Identifier: GPL-3.0-or-later
// Nhận đơn (BR-01 đến BR-05, BR-11, BR-17, BR-22): may đo, sửa nhanh hoặc đồng phục; khách, số đo, mẫu, vải, phụ liệu,
// ảnh mẫu, hẹn thử, hẹn trả, cọc, danh sách người mặc.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Camera, Plus, Trash2 } from 'lucide-react';
import {
  FABRIC_SOURCES,
  FABRIC_SOURCE_LABELS,
  JOB_KINDS,
  JOB_KIND_LABELS,
  MEASURE_FIELDS,
  MEASURE_FIELD_LABELS,
  PAY_METHOD_LABELS,
  PAY_METHODS,
  isMeasureKind,
  lineAmount,
  sizeSummary,
  type CustomerDetailDto,
  type CustomerDto,
  type FabricSource,
  type JobCreateResultDto,
  type JobKind,
  type MaterialDto,
  type MeasureKind,
  type MeasureSetDto,
  type MeasureValuesT,
  type PayMethod,
  type ServiceDto,
  type ShopDto,
} from '@tailor/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtVnd, fromLocal, loc, toLocal } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { useAct } from '../lib/act.ts';
import { newKey } from '../lib/live.ts';
import { printJob } from '../lib/print.ts';
import { shrinkImage } from '../lib/image.ts';
import { Button, Card, Field, Input, PageHeader, Select, Tabs, Textarea } from '../components/ui.tsx';
import { MeasureGrid } from '../components/JobBits.tsx';

interface Row {
  serviceId: string;
  name: string;
  style: string;
  qty: number;
  price: number | null;
  fabricSource: FabricSource;
  fabricNote: string;
  fabricMeters: number;
  materialId: string;
  people: string;
}
const emptyRow = (): Row => ({ serviceId: '', name: '', style: '', qty: 1, price: null, fabricSource: 'none', fabricNote: '', fabricMeters: 0, materialId: '', people: '' });
interface Notion {
  materialId: string;
  qty: number;
}

/** "Nguyễn An, M" mỗi dòng một người → danh sách người + cỡ. */
export const parsePeople = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name, size = '', ...rest] = l.split(/[,;\t]/).map((x) => x.trim());
      return { name: name!, size, note: rest.join(', ') };
    });

const atDays = (days: number, hour = 17) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};

export default function JobNew() {
  const nav = useNavigate();
  const can = useApp((s) => s.can);
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const services = useQuery({ queryKey: ['services'], queryFn: () => api.get<ServiceDto[]>('/services') });
  const materials = useQuery({ queryKey: ['materials'], queryFn: () => api.get<MaterialDto[]>('/materials') });
  const [key] = useState(newKey);
  const [kind, setKind] = useState<JobKind>('tailor');
  const [c, setC] = useState({ id: null as string | null, name: '', phone: '' });
  const [organization, setOrganization] = useState('');
  const [request, setRequest] = useState('');
  const [intakeNote, setIntakeNote] = useState('');
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [notions, setNotions] = useState<Notion[]>([]);
  const [promisedAt, setPromisedAt] = useState<number | null>(null);
  const [fittingAt, setFittingAt] = useState<number | null>(null);
  const [deposit, setDeposit] = useState<{ method: PayMethod; amount: number }>({ method: 'cash', amount: 0 });
  const [discount, setDiscount] = useState({ amount: 0, reason: '' });
  const [measures, setMeasures] = useState<Partial<Record<MeasureKind, MeasureValuesT>>>({});
  const [photos, setPhotos] = useState<{ kind: 'sample' | 'fabric'; data: string }[]>([]);
  const [print, setPrint] = useState<boolean | null>(null);
  const { busy, run } = useAct([['jobs'], ['job-counts'], ['customers'], ['customer']]);
  const found = useQuery({
    queryKey: ['customers', c.phone],
    queryFn: () => api.get<CustomerDto[]>(`/customers?q=${encodeURIComponent(c.phone)}`),
    enabled: can('customer.manage') && c.phone.replace(/\D/g, '').length >= 4 && !c.id,
  });
  const detail = useQuery({ queryKey: ['customer', c.id], queryFn: () => api.get<CustomerDetailDto>(`/customers/${c.id}`), enabled: !!c.id && can('customer.manage') });

  const svcs = (services.data ?? []).filter((s) => s.active && s.kind === (kind === 'alter' ? 'alter' : 'tailor'));
  const fabrics = (materials.data ?? []).filter((m) => m.active && m.kind === 'fabric');
  const notionList = (materials.data ?? []).filter((m) => m.active && m.kind === 'notion');
  const svcOf = (id: string) => services.data?.find((s) => s.id === id);
  const matOf = (id: string) => materials.data?.find((m) => m.id === id);
  const rowPrice = (r: Row) => r.price ?? svcOf(r.serviceId)?.price ?? 0;
  const rowKind = (r: Row) => (r.serviceId ? svcOf(r.serviceId)?.garmentType : undefined) ?? 'other';
  const fabricAmount = (r: Row) => (r.fabricSource === 'shop' && r.materialId ? lineAmount(r.fabricMeters, matOf(r.materialId)?.price ?? 0) : 0);
  const total =
    rows.reduce((a, r) => a + lineAmount(r.qty, rowPrice(r)) + fabricAmount(r), 0) + notions.reduce((a, n) => a + (n.materialId ? lineAmount(n.qty, matOf(n.materialId)?.price ?? 0) : 0), 0);
  const due = Math.max(0, total - discount.amount);
  const minDeposit = kind !== 'alter' && shop.data ? Math.ceil((due * shop.data.minDepositPct) / 100) : 0;
  const neededKinds = kind === 'tailor' ? [...new Set(rows.map(rowKind).filter(isMeasureKind))] : [];
  const latest = (k: MeasureKind): MeasureSetDto | undefined => detail.data?.measures.find((m) => m.kind === k);
  const autoPrint = print ?? shop.data?.autoPrint ?? false;

  const setRow = (k: number, p: Partial<Row>) => setRows(rows.map((r, i) => (i === k ? { ...r, ...p } : r)));
  const switchKind = (k: JobKind) => {
    setKind(k);
    setRows([emptyRow()]);
    if (shop.data) setPromisedAt(atDays(k === 'alter' ? shop.data.alterDays : shop.data.tailorDays));
  };
  if (shop.data && promisedAt === null) setPromisedAt(atDays(shop.data.tailorDays));

  const valid =
    (c.name.trim() || c.phone.trim()) &&
    rows.length > 0 &&
    rows.every((r) => (r.serviceId || (r.name.trim() && r.price !== null)) && r.qty >= 1) &&
    (kind !== 'uniform' || organization.trim());

  const save = async () => {
    const lines: Record<string, unknown>[] = [];
    const people: { line: number; list: ReturnType<typeof parsePeople> }[] = [];
    rows.forEach((r) => {
      const idx = lines.length;
      lines.push({
        kind: kind === 'alter' ? 'alter' : 'garment',
        serviceId: r.serviceId || null,
        name: r.name,
        style: r.style,
        qty: r.qty,
        ...(r.price !== null ? { price: r.price } : {}),
        fabricSource: kind === 'alter' ? 'none' : r.fabricSource,
        fabricNote: r.fabricNote,
        fabricMeters: r.fabricSource === 'customer' ? r.fabricMeters : 0,
      });
      if (kind !== 'alter' && r.fabricSource === 'shop' && r.materialId) lines.push({ kind: 'material', materialId: r.materialId, qty: r.fabricMeters || 0.1, forLine: idx });
      if (kind === 'uniform' && r.people.trim()) people.push({ line: idx, list: parsePeople(r.people) });
    });
    for (const n of notions) if (n.materialId) lines.push({ kind: 'material', materialId: n.materialId, qty: n.qty });
    const r = await run('save', async () => {
      // Số đo đo mới lúc nhận đơn: lưu vào hồ sơ khách trước để sản phẩm gắn bản mới nhất
      let customerId = c.id;
      const toSave = Object.entries(measures).filter(([, v]) => v && Object.values(v).some((x) => x > 0)) as [MeasureKind, MeasureValuesT][];
      if (toSave.length && !customerId) customerId = (await api.post<CustomerDto>('/customers', { name: c.name, phone: c.phone })).id;
      for (const [k, v] of toSave) await api.post(`/customers/${customerId}/measures`, { kind: k, values: v, note: t('Đo khi nhận đơn') });
      return api.post<JobCreateResultDto>('/jobs', {
        clientKey: key,
        kind,
        customerId,
        customerName: c.name,
        customerPhone: c.phone,
        organization,
        request,
        intakeNote,
        promisedAt,
        fittingAt: kind === 'alter' ? null : fittingAt,
        lines,
        people,
        discount: discount.amount,
        discountReason: discount.reason,
        deposit: deposit.amount > 0 ? deposit : null,
      });
    });
    if (!r) return;
    for (const w of r.warnings) toast(w, 'info');
    for (const p of photos) await api.post(`/jobs/${r.job.id}/photos`, { kind: p.kind, dataUrl: p.data }).catch(() => toast(t('Một ảnh chưa lưu được, thêm lại ở chi tiết đơn'), 'error'));
    toast(t('Đã nhận đơn {code}', { code: r.job.code }));
    if (autoPrint) void printJob(r.job.id, 'receipt');
    nav(`/jobs/${r.job.id}`, { replace: true });
  };
  const addPhotos = async (files: FileList | null, k: 'sample' | 'fabric') => {
    const out: { kind: 'sample' | 'fabric'; data: string }[] = [];
    for (const file of [...(files ?? [])].slice(0, 12 - photos.length)) out.push({ kind: k, data: await shrinkImage(file) });
    setPhotos([...photos, ...out]);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Nhận đơn')}
        subtitle={t('Ghi đủ số đo, mẫu, vải và hẹn thử để thợ làm đúng ngay từ đầu.')}
        actions={
          <>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={autoPrint} onChange={(e) => setPrint(e.target.checked)} /> {t('In biên nhận')}
            </label>
            <Button data-tour="intake-save" onClick={() => void save()} loading={busy === 'save'} disabled={!valid}>
              {t('Lưu đơn')}
            </Button>
          </>
        }
      />
      <div data-tour="intake-kind">
        <Tabs value={kind} onChange={switchKind} items={JOB_KINDS.map((k) => ({ id: k, label: t(JOB_KIND_LABELS[k]) }))} />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card tour="intake-customer" title={t('Khách hàng')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Số điện thoại')}>
              <Input value={c.phone} onChange={(e) => setC({ id: null, name: c.name, phone: e.target.value })} inputMode="tel" autoFocus />
            </Field>
            <Field label={kind === 'uniform' ? t('Người liên hệ') : t('Tên khách')}>
              <Input value={c.name} onChange={(e) => setC({ ...c, id: null, name: e.target.value })} />
            </Field>
            {kind === 'uniform' && (
              <Field label={t('Đơn vị đặt (công ty, trường, lớp)')} className="sm:col-span-2">
                <Input value={organization} onChange={(e) => setOrganization(e.target.value)} />
              </Field>
            )}
          </div>
          {found.data && found.data.length > 0 && (
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
              {found.data.slice(0, 4).map((x) => (
                <li key={x.id}>
                  <button className="flex w-full gap-2 px-3 py-1.5 text-left hover:bg-slate-50" onClick={() => setC({ id: x.id, name: x.name, phone: x.phone })}>
                    <span className="flex-1 font-medium">{x.name || t('(chưa có tên)')}</span>
                    <span className="text-slate-500">
                      {x.phone} · {t('{n} đơn', { n: x.visits })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {c.id && <p className="mt-2 text-xs text-emerald-700">{t('Khách cũ: đơn và số đo gắn vào hồ sơ có sẵn.')}</p>}
        </Card>

        <Card tour="intake-promise" title={t('Hẹn thử, hẹn trả, cọc')}>
          <div className="grid gap-3 sm:grid-cols-2">
            {kind !== 'alter' && (
              <Field label={t('Hẹn thử lần 1')}>
                <Input type="datetime-local" value={toLocal(fittingAt)} onChange={(e) => setFittingAt(fromLocal(e.target.value))} />
                <div className="mt-1 flex gap-1">
                  {[3, 5, 7].map((d) => (
                    <Button key={d} size="xs" variant="outline" onClick={() => setFittingAt(atDays(d, 18))}>
                      {t('{n} ngày', { n: d })}
                    </Button>
                  ))}
                </div>
              </Field>
            )}
            <Field label={t('Hẹn trả')}>
              <Input type="datetime-local" value={toLocal(promisedAt)} onChange={(e) => setPromisedAt(fromLocal(e.target.value))} />
              <div className="mt-1 flex gap-1">
                {(kind === 'alter' ? [0, 1, 2] : [7, 10, 14]).map((d) => (
                  <Button key={d} size="xs" variant="outline" onClick={() => setPromisedAt(atDays(d))}>
                    {d === 0 ? t('Trong ngày') : t('{n} ngày', { n: d })}
                  </Button>
                ))}
              </div>
            </Field>
            {can('job.deliver') && (
              <Field label={t('Đặt cọc')} hint={minDeposit > 0 ? t('Cọc tối thiểu {a}', { a: fmtVnd(minDeposit) }) : undefined}>
                <div className="flex gap-2">
                  <Input type="number" min={0} step={10000} value={deposit.amount || ''} onChange={(e) => setDeposit({ ...deposit, amount: Math.max(0, Number(e.target.value) || 0) })} />
                  <Select className="w-36!" value={deposit.method} onChange={(e) => setDeposit({ ...deposit, method: e.target.value as PayMethod })}>
                    {PAY_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {t(PAY_METHOD_LABELS[m])}
                      </option>
                    ))}
                  </Select>
                </div>
                {minDeposit > 0 && (
                  <Button size="xs" variant="outline" className="mt-1" onClick={() => setDeposit({ ...deposit, amount: minDeposit })}>
                    {t('Cọc {p}%', { p: shop.data!.minDepositPct })}
                  </Button>
                )}
              </Field>
            )}
            {can('job.price') && (
              <Field label={t('Giảm giá')}>
                <Input type="number" min={0} step={10000} value={discount.amount || ''} onChange={(e) => setDiscount({ ...discount, amount: Math.max(0, Number(e.target.value) || 0) })} />
                {discount.amount > 0 && <Input className="mt-1" placeholder={t('Lý do giảm giá')} value={discount.reason} onChange={(e) => setDiscount({ ...discount, reason: e.target.value })} />}
              </Field>
            )}
          </div>
          <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
            <span className="text-sm text-slate-600">{t('Tổng tiền đơn')}</span>
            <span className="text-lg font-bold">{fmtVnd(due)}</span>
          </div>
        </Card>
      </div>

      <Card
        tour="intake-lines"
        title={kind === 'alter' ? t('Hạng mục sửa') : t('Sản phẩm')}
        actions={
          <Button size="sm" variant="secondary" onClick={() => setRows([...rows, emptyRow()])}>
            <Plus size={14} /> {kind === 'alter' ? t('Thêm hạng mục') : t('Thêm sản phẩm')}
          </Button>
        }
      >
        <div className="space-y-3">
          {rows.map((r, k) => {
            const sv = svcOf(r.serviceId);
            return (
              <div key={k} className="rounded-lg border border-slate-200 p-3">
                <div className="grid gap-2 sm:grid-cols-12">
                  <Field label={kind === 'alter' ? t('Hạng mục') : t('Mẫu')} className="sm:col-span-4">
                    <Select
                      value={r.serviceId}
                      onChange={(e) => {
                        const s = svcOf(e.target.value);
                        setRow(k, { serviceId: e.target.value, price: null, fabricMeters: r.fabricMeters || s?.fabricMeters || 0 });
                      }}
                    >
                      <option value="">{t('Tự nhập')}</option>
                      {svcs.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} · {fmtVnd(s.price)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={sv ? t('Tên in trên đơn (bỏ trống = tên mẫu)') : t('Tên sản phẩm')} className="sm:col-span-4">
                    <Input value={r.name} onChange={(e) => setRow(k, { name: e.target.value })} placeholder={sv?.name} />
                  </Field>
                  <Field label={kind === 'uniform' ? t('Số lượng') : t('SL')} className="sm:col-span-1">
                    <Input type="number" min={1} value={r.qty} onChange={(e) => setRow(k, { qty: Math.max(1, Math.round(Number(e.target.value) || 1)) })} />
                  </Field>
                  <Field label={t('Đơn giá')} className="sm:col-span-2">
                    <Input
                      type="number"
                      min={0}
                      step={10000}
                      disabled={!!sv && !can('job.price')}
                      value={r.price ?? sv?.price ?? ''}
                      onChange={(e) => setRow(k, { price: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </Field>
                  <div className="flex items-end justify-end sm:col-span-1">
                    {rows.length > 1 && (
                      <Button size="sm" variant="ghost" onClick={() => setRows(rows.filter((_, i) => i !== k))} aria-label={t('Bỏ dòng')}>
                        <Trash2 size={16} />
                      </Button>
                    )}
                  </div>
                  <Field label={kind === 'alter' ? t('Mô tả cần sửa') : t('Kiểu dáng, yêu cầu riêng')} className="sm:col-span-12">
                    <Input value={r.style} onChange={(e) => setRow(k, { style: e.target.value })} placeholder={kind === 'alter' ? t('Lên gấu 3 cm, bóp eo 2 cm…') : t('Cổ đức, tay dài, 2 túi, xẻ tà…')} />
                  </Field>
                  {kind !== 'alter' && (
                    <>
                      <Field label={t('Vải')} className="sm:col-span-3">
                        <Select value={r.fabricSource} onChange={(e) => setRow(k, { fabricSource: e.target.value as FabricSource })}>
                          {FABRIC_SOURCES.map((s) => (
                            <option key={s} value={s}>
                              {t(FABRIC_SOURCE_LABELS[s])}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      {r.fabricSource === 'customer' && (
                        <>
                          <Field label={t('Mô tả vải khách mang')} className="sm:col-span-6">
                            <Input value={r.fabricNote} onChange={(e) => setRow(k, { fabricNote: e.target.value })} placeholder={t('Lụa tơ tằm xanh ngọc, có hoa văn')} />
                          </Field>
                          <Field label={t('Số mét nhận')} className="sm:col-span-3">
                            <Input type="number" min={0} step={0.1} value={r.fabricMeters || ''} onChange={(e) => setRow(k, { fabricMeters: Math.max(0, Number(e.target.value) || 0) })} />
                          </Field>
                        </>
                      )}
                      {r.fabricSource === 'shop' && (
                        <>
                          <Field label={t('Vải tiệm')} className="sm:col-span-6">
                            <Select value={r.materialId} onChange={(e) => setRow(k, { materialId: e.target.value })}>
                              <option value="">{t('Chọn vải')}</option>
                              {fabrics.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                  {m.color ? ` (${m.color})` : ''} · {fmtVnd(m.price)}/{m.unit} · {t('tồn {n}', { n: m.stock })}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field label={t('Số mét (tổng)')} className="sm:col-span-3">
                            <Input type="number" min={0.1} step={0.1} value={r.fabricMeters || ''} onChange={(e) => setRow(k, { fabricMeters: Math.max(0, Number(e.target.value) || 0) })} />
                          </Field>
                        </>
                      )}
                    </>
                  )}
                  {kind === 'uniform' && (
                    <Field
                      label={t('Danh sách người mặc (mỗi dòng: tên, cỡ)')}
                      className="sm:col-span-12"
                      hint={
                        r.people.trim()
                          ? `${parsePeople(r.people).length}/${r.qty} · ` +
                            Object.entries(sizeSummary(parsePeople(r.people)))
                              .map(([s, n]) => `${s}: ${n}`)
                              .join(', ')
                          : t('Có thể dán từ Excel. Bỏ trống nếu chưa có, nhập sau ở chi tiết đơn.')
                      }
                    >
                      <Textarea rows={3} value={r.people} onChange={(e) => setRow(k, { people: e.target.value })} placeholder={'Nguyễn Văn An, M\nTrần Thị Bình, S'} />
                    </Field>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {kind !== 'alter' && (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">{t('Phụ liệu tiệm cấp')}</span>
              <Button size="xs" variant="outline" onClick={() => setNotions([...notions, { materialId: '', qty: 1 }])} disabled={!notionList.length}>
                <Plus size={12} /> {t('Thêm phụ liệu')}
              </Button>
            </div>
            {notions.map((n, k) => (
              <div key={k} className="mt-1 flex gap-2">
                <Select value={n.materialId} onChange={(e) => setNotions(notions.map((x, i) => (i === k ? { ...x, materialId: e.target.value } : x)))}>
                  <option value="">{t('Chọn phụ liệu')}</option>
                  {notionList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · {fmtVnd(m.price)}/{m.unit}
                    </option>
                  ))}
                </Select>
                <Input className="w-24!" type="number" min={1} value={n.qty} onChange={(e) => setNotions(notions.map((x, i) => (i === k ? { ...x, qty: Math.max(0.01, Number(e.target.value) || 1) } : x)))} />
                <Button size="sm" variant="ghost" onClick={() => setNotions(notions.filter((_, i) => i !== k))} aria-label={t('Bỏ dòng')}>
                  <Trash2 size={16} />
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        {kind === 'tailor' && (
          <Card tour="intake-measures" title={t('Số đo')}>
            {!neededKinds.length ? (
              <p className="text-sm text-slate-500">{t('Chọn mẫu áo, quần, váy, áo dài hoặc vest để nhập số đo.')}</p>
            ) : (
              <div className="space-y-4">
                {neededKinds.map((mk) => {
                  const last = latest(mk);
                  const cur = measures[mk] ?? {};
                  return (
                    <div key={mk}>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="font-semibold">{t(MEASURE_TITLE[mk])}</span>
                        {last && (
                          <span className="text-xs text-slate-500">
                            {t('Bản {v}, đo {d}', { v: last.version, d: new Date(last.at).toLocaleDateString(loc()) })}
                            <Button size="xs" variant="outline" className="ml-2" onClick={() => setMeasures({ ...measures, [mk]: { ...last.values } })}>
                              {t('Đo lại từ bản này')}
                            </Button>
                          </span>
                        )}
                      </div>
                      {last && !measures[mk] ? (
                        <MeasureGrid kind={mk} values={last.values} />
                      ) : (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {MEASURE_FIELDS[mk].map((fl) => (
                            <Field key={fl} label={`${t(MEASURE_FIELD_LABELS[fl]!)} (cm)`}>
                              <Input
                                type="number"
                                min={0}
                                step={0.5}
                                value={cur[fl] ?? ''}
                                onChange={(e) => setMeasures({ ...measures, [mk]: { ...cur, [fl]: Math.max(0, Number(e.target.value) || 0) } })}
                              />
                            </Field>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}
        <Card tour="intake-notes" title={t('Yêu cầu, ảnh mẫu')}>
          <div className="space-y-3">
            <Field label={t('Yêu cầu chung cho thợ')}>
              <Textarea rows={2} value={request} onChange={(e) => setRequest(e.target.value)} />
            </Field>
            <Field label={t('Ghi chú nội bộ')}>
              <Input value={intakeNote} onChange={(e) => setIntakeNote(e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              {(['sample', 'fabric'] as const).map((pk) => (
                <label key={pk} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-slate-50">
                  <Camera size={14} /> {pk === 'sample' ? t('Ảnh mẫu') : t('Ảnh vải')}
                  <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void addPhotos(e.target.files, pk)} />
                </label>
              ))}
            </div>
            {photos.length > 0 && (
              <div className="grid grid-cols-4 gap-2">
                {photos.map((p, k) => (
                  <button key={k} className="aspect-square overflow-hidden rounded-lg border border-slate-200" onClick={() => setPhotos(photos.filter((_, i) => i !== k))} title={t('Bấm để bỏ ảnh')}>
                    <img src={p.data} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

export const MEASURE_TITLE: Record<MeasureKind, string> = { shirt: 'Số đo áo', pants: 'Số đo quần', dress: 'Số đo váy', aodai: 'Số đo áo dài', vest: 'Số đo vest' };
