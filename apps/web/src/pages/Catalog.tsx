// SPDX-License-Identifier: GPL-3.0-or-later
// Bảng giá: mẫu may đo (giá may + đơn giá công từng công đoạn cho thợ) và hạng mục sửa quần áo (lên gấu, bóp eo…).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import {
  GARMENT_TYPES,
  GARMENT_TYPE_LABELS,
  SERVICE_KIND_LABELS,
  STAGES,
  STAGE_LABELS,
  TAILOR_STAGES,
  type GarmentType,
  type ServiceDto,
  type ServiceKind,
  type StageRatesT,
} from '@tailor/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtVnd } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Switch, Tabs, cx } from '../components/ui.tsx';

const zeroRates = () => Object.fromEntries(STAGES.map((s) => [s, 0])) as StageRatesT;

export default function Catalog() {
  const can = useApp((s) => s.can);
  const [tab, setTab] = useState<ServiceKind>('tailor');
  const [edit, setEdit] = useState<ServiceDto | 'new' | null>(null);
  const q = useQuery({ queryKey: ['services'], queryFn: () => api.get<ServiceDto[]>('/services') });
  const qc = useQueryClient();
  const manage = can('catalog.manage');
  const toggle = async (s: ServiceDto, active: boolean) => {
    qc.setQueryData<ServiceDto[]>(['services'], (old) => old?.map((x) => (x.id === s.id ? { ...x, active } : x)));
    try {
      const { id: _id, ...body } = s;
      await api.put(`/services/${s.id}`, { ...body, active });
      toast(active ? t('Đã bật {name}', { name: s.name }) : t('Đã tắt {name}', { name: s.name }));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
    void qc.invalidateQueries({ queryKey: ['services'] });
  };
  const list = (q.data ?? []).filter((s) => s.kind === tab).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'vi'));
  const stages = tab === 'alter' ? (['alter'] as const) : TAILOR_STAGES;
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Bảng giá')}
        subtitle={t('Giá cho khách và tiền công thợ theo công đoạn mỗi sản phẩm')}
        actions={
          manage && (
            <Button data-tour="catalog-add" onClick={() => setEdit('new')}>
              <Plus size={16} /> {tab === 'alter' ? t('Thêm hạng mục sửa') : t('Thêm mẫu may')}
            </Button>
          )
        }
      />
      <div data-tour="catalog-tabs">
      <Tabs value={tab} onChange={setTab} items={(['tailor', 'alter'] as const).map((k) => ({ id: k, label: t(SERVICE_KIND_LABELS[k]) }))} />
      </div>
      <Card tour="catalog-list">
        {!q.data ? (
          <Loading />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="py-1 pr-3">{tab === 'alter' ? t('Hạng mục') : t('Mẫu')}</th>
                  {tab === 'tailor' && <th className="py-1 pr-3">{t('Loại')}</th>}
                  <th className="py-1 pr-3 text-right">{t('Giá khách')}</th>
                  {stages.map((s) => (
                    <th key={s} className="py-1 pr-3 text-right">
                      {t(STAGE_LABELS[s])}
                    </th>
                  ))}
                  <th className="py-1 pr-3 text-right">{t('Tổng công')}</th>
                  {manage && <th className="py-1" />}
                </tr>
              </thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id} className={cx('border-t border-slate-100', !s.active && 'text-slate-400')}>
                    <td className="py-1.5 pr-3">
                      <button className="font-medium hover:underline disabled:no-underline" disabled={!manage} onClick={() => setEdit(s)}>
                        {s.name}
                      </button>
                      {s.groupName && <div className="text-xs text-slate-500">{s.groupName}</div>}
                    </td>
                    {tab === 'tailor' && <td className="py-1.5 pr-3">{t(GARMENT_TYPE_LABELS[s.garmentType])}</td>}
                    <td className="py-1.5 pr-3 text-right font-semibold">{fmtVnd(s.price)}</td>
                    {stages.map((st) => (
                      <td key={st} className="py-1.5 pr-3 text-right">
                        {s.stageRates[st] ? fmtVnd(s.stageRates[st]) : '—'}
                      </td>
                    ))}
                    <td className="py-1.5 pr-3 text-right">{fmtVnd(STAGES.reduce((a, st) => a + s.stageRates[st], 0))}</td>
                    {manage && (
                      <td className="py-1.5 text-right">
                        <Switch checked={s.active} onChange={(v) => void toggle(s, v)} />
                      </td>
                    )}
                  </tr>
                ))}
                {!list.length && (
                  <tr>
                    <td colSpan={9} className="py-6 text-center text-slate-400">
                      {t('Chưa có mục nào')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {edit && <ServiceDialog kind={tab} value={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ServiceDialog({ kind, value, onClose }: { kind: ServiceKind; value: ServiceDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState(
    value ?? { name: '', kind, garmentType: (kind === 'alter' ? 'other' : 'shirt') as GarmentType, groupName: '', price: 0, stageRates: zeroRates(), fabricMeters: 0, sort: 0, active: true },
  );
  const [busy, setBusy] = useState(false);
  const stages = f.kind === 'alter' ? (['alter'] as const) : TAILOR_STAGES;
  const save = async () => {
    setBusy(true);
    try {
      const { id: _id, ...body } = f as ServiceDto;
      if (value) await api.put(`/services/${value.id}`, body);
      else await api.post('/services', body);
      toast(t('Đã lưu'));
      void qc.invalidateQueries({ queryKey: ['services'] });
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={value ? value.name : f.kind === 'alter' ? t('Thêm hạng mục sửa') : t('Thêm mẫu may')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={() => void save()} loading={busy} disabled={!f.name.trim()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tên')}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </Field>
        <Field label={t('Nhóm')}>
          <Input value={f.groupName} onChange={(e) => setF({ ...f, groupName: e.target.value })} />
        </Field>
        {f.kind === 'tailor' && (
          <Field label={t('Loại sản phẩm (bộ số đo)')}>
            <Select value={f.garmentType} onChange={(e) => setF({ ...f, garmentType: e.target.value as GarmentType })}>
              {GARMENT_TYPES.map((g) => (
                <option key={g} value={g}>
                  {t(GARMENT_TYPE_LABELS[g])}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={f.kind === 'alter' ? t('Giá sửa một món (đồng)') : t('Giá may một sản phẩm, chưa gồm vải (đồng)')}>
          <Input type="number" min={0} step={10000} value={f.price} onChange={(e) => setF({ ...f, price: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
        {f.kind === 'tailor' && (
          <Field label={t('Vải dự kiến mỗi sản phẩm (m)')}>
            <Input type="number" min={0} step={0.1} value={f.fabricMeters} onChange={(e) => setF({ ...f, fabricMeters: Math.max(0, Number(e.target.value) || 0) })} />
          </Field>
        )}
        <Field label={t('Thứ tự')}>
          <Input type="number" min={0} value={f.sort} onChange={(e) => setF({ ...f, sort: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
      </div>
      <div className="mt-4">
        <div className="mb-1 text-sm font-semibold">{t('Tiền công thợ mỗi sản phẩm theo công đoạn (0 = không có công đoạn)')}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {stages.map((s) => (
            <Field key={s} label={t(STAGE_LABELS[s])}>
              <Input type="number" min={0} step={1000} value={f.stageRates[s]} onChange={(e) => setF({ ...f, stageRates: { ...f.stageRates, [s]: Math.max(0, Number(e.target.value) || 0) } })} />
            </Field>
          ))}
        </div>
      </div>
    </Modal>
  );
}
