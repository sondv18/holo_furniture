// SPDX-License-Identifier: GPL-3.0-or-later
// In báo giá nội thất (một phiên bản): hạng mục, kích thước, chất liệu/màu, khối lượng tính tiền, cọc tối thiểu.
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { dt, money, qty } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { PrintA4 } from './PrintA4.tsx';
import { basisLabel, dims, type QuoteRow } from '../pages/fu/common.tsx';

export default function PrintFuQuote() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['print-fu-quote', id], queryFn: () => api.get<QuoteRow>(`/fu/quotes/${id}`) });
  const d = q.data;
  return (
    <PrintA4 ready={!!d} title={t('BÁO GIÁ NỘI THẤT')} sub={d ? `${d.code} · ${t('Phiên bản {n}', { n: d.versionNo })} · ${dt(d.createdAt)}` : ''}>
      {d && (
        <>
          <div className="meta">
            <div>{t('Kính gửi: {name}', { name: d.customerName })}</div>
            <div>{t('Công trình: {name}', { name: d.projectName })}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{t('Hạng mục')}</th>
                <th>{t('Kích thước (mm)')}</th>
                <th className="r">{t('Khối lượng')}</th>
                <th className="r">{t('Đơn giá')}</th>
                <th className="r">{t('Thành tiền')}</th>
              </tr>
            </thead>
            <tbody>
              {(d.items ?? []).map((i, idx) => (
                <tr key={i.id ?? idx}>
                  <td className="c">{idx + 1}</td>
                  <td>
                    <b>{i.name}</b>
                    <div>{[i.area, i.model, i.material, i.color].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td>{dims(i.widthMm, i.heightMm, i.depthMm)}</td>
                  <td className="r">
                    {qty(i.billableMilli ?? i.qtyMilli)} {i.unitName}
                    <div>{basisLabel(i.priceBasis)}</div>
                  </td>
                  <td className="r">{money(i.unitPriceMinor)}</td>
                  <td className="r">{money(i.lineTotalMinor ?? 0)}</td>
                </tr>
              ))}
              {d.discountMinor > 0 && (
                <tr>
                  <td colSpan={5}>{t('Chiết khấu')}</td>
                  <td className="r">-{money(d.discountMinor)}</td>
                </tr>
              )}
              <tr className="b">
                <td colSpan={5}>{t('Tổng cộng')}</td>
                <td className="r">{money(d.totalMinor)}</td>
              </tr>
              <tr>
                <td colSpan={5}>{t('Đặt cọc tối thiểu')}</td>
                <td className="r">{money(d.depositRequiredMinor)}</td>
              </tr>
            </tbody>
          </table>
          {d.designNote && <p>{t('Ghi chú thiết kế: {note}', { note: d.designNote })}</p>}
          {d.note && <p>{d.note}</p>}
          <p>
            {d.validUntil ? t('Báo giá có hiệu lực đến {d}.', { d: dt(d.validUntil) }) : ''} {t('Kích thước được xác nhận lại khi đo thực tế; thay đổi sau khi chốt lập phiếu phát sinh.')}
          </p>
          <div className="sign">
            <div>
              <b>{t('Khách hàng xác nhận')}</b>
              <div>{t('(ký, ghi rõ họ tên)')}</div>
            </div>
            <div>
              <b>{t('Người báo giá')}</b>
              <div>{t('(ký, ghi rõ họ tên)')}</div>
            </div>
          </div>
        </>
      )}
    </PrintA4>
  );
}
