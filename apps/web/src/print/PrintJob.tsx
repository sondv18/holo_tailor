// SPDX-License-Identifier: GPL-3.0-or-later
// In khổ máy in nhiệt 80mm / 58mm: biên nhận đơn may (có mã QR tra đơn), phiếu cho thợ (số đo, mẫu, vải, công đoạn, không ghi giá), phiếu giao hàng.
import { useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FABRIC_SOURCE_LABELS, JOB_KIND_LABELS, MEASURE_FIELDS, MEASURE_FIELD_LABELS, PAY_METHOD_LABELS, STAGE_LABELS, sizeSummary, type JobDto, type ShopDto } from '@tailor/shared';
import { api } from '../lib/api.ts';
import { autoPrint } from '../lib/print.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtNum } from '../lib/format.ts';
import { QrImage } from '../components/QrImage.tsx';

const Line = ({ l, r, b }: { l: string; r: string; b?: boolean }) => (
  <div className={`row ${b ? 'b' : ''}`}>
    <span>{l}</span>
    <span>{r}</span>
  </div>
);
const dt = (ms: number) => fmtDateTime(ms);

export type PrintKind = 'receipt' | 'work' | 'delivery';

export default function PrintJob() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const kind = (sp.get('kind') as PrintKind) || 'receipt';
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const jq = useQuery({ queryKey: ['job', id], queryFn: () => api.get<JobDto>(`/jobs/${id}`) });
  const ready = !!shop.data && !!jq.data;
  useEffect(() => {
    if (ready) autoPrint();
  }, [ready]);
  if (!shop.data || !jq.data) return null;
  const s = shop.data;
  const j = jq.data;
  const w = s.paperWidth === '58' ? 58 : 80;
  const shown = j.lines.filter((l) => l.state !== 'declined');
  const products = shown.filter((l) => l.kind === 'garment' || l.kind === 'alter' || l.kind === 'extra');
  const openFittings = j.fittings.filter((f) => !f.doneAt);
  const title = kind === 'receipt' ? t('BIÊN NHẬN ĐƠN MAY') : kind === 'work' ? t('PHIẾU CHO THỢ') : t('PHIẾU GIAO HÀNG');
  return (
    <div className="receipt" style={{ width: `${w - 6}mm` }}>
      <style>{`
        @page { size: ${w}mm auto; margin: 0; }
        html, body, #root { height: auto; background: #fff; }
        body { margin: 0; }
        .receipt { margin: 0 auto; padding: 2mm 3mm; font-family: Arial, 'Segoe UI', sans-serif; font-size: ${w === 58 ? 10 : 12}px; color: #000; line-height: 1.3; }
        .receipt .c { text-align: center; }
        .receipt .b { font-weight: bold; }
        .receipt .big { font-size: ${w === 58 ? 13 : 16}px; font-weight: bold; }
        .receipt .code { font-size: ${w === 58 ? 16 : 20}px; font-weight: bold; letter-spacing: 1px; }
        .receipt hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
        .receipt .row { display: flex; justify-content: space-between; gap: 4px; }
        .receipt .muted { font-size: 0.9em; }
        .receipt .grid { display: grid; grid-template-columns: 1fr 1fr; column-gap: 8px; }
        @media screen { body { background: #e2e8f0; } .receipt { background: #fff; margin: 16px auto; box-shadow: 0 1px 4px rgba(0,0,0,.2); } }
      `}</style>
      {kind !== 'work' && (
        <div className="c">
          <div className="big">{s.name}</div>
          {s.address && <div>{s.address}</div>}
          {s.phone && <div>{t('ĐT: {phone}', { phone: s.phone })}</div>}
        </div>
      )}
      {kind !== 'work' && <hr />}
      <div className="c b">{title}</div>
      <div className="c code">{j.code}</div>
      <div className="c">{t(JOB_KIND_LABELS[j.kind])}</div>
      {j.status === 'cancelled' && <div className="c b">{t('ĐÃ HỦY')}</div>}
      <div>
        {t('Ngày nhận')}: {dt(j.createdAt)}
      </div>
      <div>
        {t('Khách')}: <b>{j.customerName}</b> {kind !== 'work' && j.customerPhone}
      </div>
      {j.organization && (
        <div>
          {t('Đơn vị')}: <b>{j.organization}</b>
        </div>
      )}
      {j.request && (
        <div>
          {t('Yêu cầu')}: {j.request}
        </div>
      )}
      <hr />

      {kind === 'work' ? (
        <WorkOrder j={j} />
      ) : (
        <>
          {(kind === 'delivery' ? shown.filter((l) => l.state === 'approved') : shown).map((l) => (
            <div key={l.id}>
              <div className="b">
                {l.name}
                {l.state === 'pending' ? ` (${t('chờ khách duyệt')})` : ''}
              </div>
              {l.style && <div className="muted">{l.style}</div>}
              {l.kind === 'garment' && l.fabricSource !== 'none' && (
                <div className="muted">
                  {t(FABRIC_SOURCE_LABELS[l.fabricSource])}
                  {l.fabricNote && `: ${l.fabricNote}`}
                </div>
              )}
              <Line l={`${fmtNum(l.qty)} × ${fmtNum(l.price)}`} r={fmtNum(l.amount)} />
              {kind === 'delivery' && l.kind !== 'material' && l.deliveredQty < l.qty && <div className="muted">{t('Đã giao {a}/{b}', { a: fmtNum(l.deliveredQty), b: fmtNum(l.qty) })}</div>}
            </div>
          ))}
          <hr />
          {j.discount > 0 && <Line l={t('Giảm giá')} r={`-${fmtNum(j.discount)}`} />}
          <Line l={t('Tổng cộng')} r={fmtNum(j.due)} b />
          {j.payments.map((p) => (
            <Line
              key={p.id}
              l={`${p.kind === 'refund' ? t('Hoàn lại') : p.kind === 'deposit' ? t('Đặt cọc') : t('Thanh toán')} (${t(PAY_METHOD_LABELS[p.method])})`}
              r={(p.kind === 'refund' ? '-' : '') + fmtNum(p.amount)}
            />
          ))}
          <Line l={t('Còn lại')} r={fmtNum(Math.max(0, j.balance))} b />
          {kind === 'receipt' && (
            <>
              {openFittings.map((f) => (
                <Line key={f.id} l={t('Hẹn thử lần {n}', { n: f.no })} r={dt(f.scheduledAt)} b />
              ))}
              {j.promisedAt && <Line l={t('Hẹn trả')} r={dt(j.promisedAt)} b />}
              {j.intakeNote && <div className="muted">{j.intakeNote}</div>}
              <hr />
              {s.intakeTerms && <div className="muted">{s.intakeTerms}</div>}
              <div className="row" style={{ marginTop: 18 }}>
                <span className="c" style={{ flex: 1 }}>
                  {t('Khách ký')}
                </span>
                <span className="c" style={{ flex: 1 }}>
                  {t('Người nhận đơn')}
                </span>
              </div>
              <div style={{ height: 36 }} />
            </>
          )}
          {kind === 'delivery' && (
            <>
              <div>
                {t('Người nhận hàng')}: {j.receiverName} {j.receiverPhone}
              </div>
              {j.deliveredAt && <div>{dt(j.deliveredAt)}</div>}
              <div className="muted">{t('Quý khách vui lòng kiểm tra sản phẩm khi nhận. Tiệm nhận sửa lại miễn phí lỗi đường may trong 7 ngày, mang theo phiếu này.')}</div>
            </>
          )}
          {products.length === 0 && <div className="muted">{t('Chưa có sản phẩm')}</div>}
        </>
      )}
      <hr />
      <div className="c" style={{ marginTop: 4 }}>
        <QrImage text={j.code} size={w === 58 ? 90 : 110} />
      </div>
      {kind !== 'work' && s.receiptFooter && <div className="c">{s.receiptFooter}</div>}
      <div className="c muted">HOLO Tailor</div>
    </div>
  );
}

/** Phiếu cho thợ: từng sản phẩm kèm mẫu, vải, số đo đang gắn và công đoạn đã giao; đồng phục kèm bảng cỡ. */
function WorkOrder({ j }: { j: JobDto }) {
  const lines = j.lines.filter((l) => l.state === 'approved' && l.kind !== 'material');
  return (
    <>
      {lines.map((l) => {
        const m = l.measureSetId ? j.measures.find((x) => x.id === l.measureSetId) : undefined;
        const tasks = j.tasks.filter((x) => x.lineId === l.id);
        const people = j.people.filter((p) => p.lineId === l.id);
        const sizes = sizeSummary(people);
        return (
          <div key={l.id} style={{ marginBottom: 6 }}>
            <div className="b">
              {l.name} × {fmtNum(l.qty)}
            </div>
            {l.style && (
              <div>
                {t('Mẫu')}: {l.style}
              </div>
            )}
            {l.fabricSource !== 'none' && (
              <div>
                {t(FABRIC_SOURCE_LABELS[l.fabricSource])}
                {l.fabricNote && `: ${l.fabricNote}`}
                {l.fabricMeters > 0 && ` · ${fmtNum(l.fabricMeters)} m`}
              </div>
            )}
            {m && (
              <>
                <div className="muted">{t('Số đo (bản {n}, cm)', { n: m.version })}</div>
                <div className="grid">
                  {MEASURE_FIELDS[m.kind]
                    .filter((f) => m.values[f] !== undefined)
                    .map((f) => (
                      <Line key={f} l={t(MEASURE_FIELD_LABELS[f] ?? f)} r={String(m.values[f])} />
                    ))}
                </div>
                {m.note && <div className="muted">{m.note}</div>}
              </>
            )}
            {Object.keys(sizes).length > 0 && (
              <div>
                {t('Cỡ')}:{' '}
                {Object.entries(sizes)
                  .map(([k, n]) => `${k}×${n}`)
                  .join(', ')}
              </div>
            )}
            {tasks.map((x) => (
              <div key={x.id} className="row">
                <span>
                  {x.status === 'done' ? '☑' : '☐'} {t(STAGE_LABELS[x.stage])} × {fmtNum(x.qty)}
                  {x.rework ? ` (${t('sửa')})` : ''}
                </span>
                <span>{x.staffName || '______'}</span>
              </div>
            ))}
            {tasks.some((x) => x.note) && <div className="muted">{tasks.filter((x) => x.note).map((x) => x.note).join('; ')}</div>}
            <hr />
          </div>
        );
      })}
      {j.fittings
        .filter((f) => f.note)
        .map((f) => (
          <div key={f.id} className="muted">
            {t('Thử lần {n}', { n: f.no })}: {f.note}
          </div>
        ))}
      {j.intakeNote && <div className="muted">{j.intakeNote}</div>}
      {j.nextFittingAt && <Line l={t('Hẹn thử')} r={dt(j.nextFittingAt)} b />}
      {j.promisedAt && <Line l={t('Hẹn trả')} r={dt(j.promisedAt)} b />}
    </>
  );
}
