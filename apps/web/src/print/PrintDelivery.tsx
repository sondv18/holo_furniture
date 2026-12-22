// SPDX-License-Identifier: GPL-3.0-or-later
// Phiếu giao hàng / biên bản giao nhận có chỗ ký nhận (BR-08).
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { formatFactor } from '@furniture/shared';
import { api } from '../lib/api.ts';
import { dt, money, qty } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { PrintA4 } from './PrintA4.tsx';

export default function PrintDelivery() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['print-delivery', id], queryFn: () => api.get<any>(`/deliveries/${id}`) });
  const d = q.data;
  return (
    <PrintA4 ready={!!d} title={t('PHIẾU GIAO HÀNG')} sub={d && t('Số: {no} · Đơn bán: {invoice}', { no: d.docNo, invoice: d.invoiceNo })}>
      {d && (
        <>
          <div className="meta">
            <div>{t('Khách hàng: {name}', { name: d.customerName ?? '' })}</div>
            <div>{t('Điện thoại: {phone}', { phone: d.customerPhone ?? '' })}</div>
            {d.projectName && <div>{t('Công trình: {name}', { name: d.projectName })}</div>}
            {d.contactName && <div>{t('Người nhận tại công trình: {name} {phone}', { name: d.contactName, phone: d.contactPhone ?? '' })}</div>}
            <div style={{ gridColumn: 'span 2' }}>{t('Địa chỉ giao: {address}', { address: d.address })}</div>
            <div>{t('Xe: {v}', { v: d.vehicle ?? '' })}</div>
            <div>{t('Tài xế: {name} {phone}', { name: d.driverName ?? '', phone: d.driverPhone ?? '' })}</div>
            <div>{t('Ngày giao: {at}', { at: dt(d.deliveredAt ?? d.scheduledAt ?? d.createdAt) })}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{t('Hàng hóa')}</th>
                <th>{t('ĐVT')}</th>
                <th className="r">{t('SL giao')}</th>
                <th className="r">{t('Quy đổi')}</th>
                <th className="r">{t('SL thực nhận')}</th>
                <th>{t('Ghi chú (thiếu/thừa/vỡ)')}</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((i: any, idx: number) => (
                <tr key={i.id}>
                  <td className="c">{idx + 1}</td>
                  <td>{i.name}</td>
                  <td>{i.unitName}</td>
                  <td className="r">{qty(i.plannedQtyMilli)}</td>
                  <td className="r">{i.factorMilli !== 1000 ? `${qty(i.baseQtyMilli)} ${i.baseUnitName} (×${formatFactor(i.factorMilli)})` : ''}</td>
                  <td className="r">{i.deliveredQtyMilli !== null ? qty(i.deliveredQtyMilli) : ''}</td>
                  <td>{i.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {d.shipFeeMinor + d.loadingFeeMinor > 0 && (
            <div>
              {t('Phí vận chuyển: {fee} · Phí bốc xếp: {loading}', { fee: money(d.shipFeeMinor), loading: money(d.loadingFeeMinor) })}
            </div>
          )}
          {d.note && <div>{t('Ghi chú: {note}', { note: d.note })}</div>}
          {d.status === 'delivered' && (
            <div>
              {t('Đã giao lúc {at}, người nhận {name}', { at: dt(d.deliveredAt), name: d.receiverName ?? '' })}
              {d.signed ? ` · ${t('đã ký nhận')}` : ''}
            </div>
          )}
          <div className="sign">
            <div>
              <b>{t('Người nhận hàng')}</b>
              <div>{t('(ký, ghi rõ họ tên)')}</div>
            </div>
            <div>
              <b>{t('Tài xế')}</b>
              <div>{t('(ký, ghi rõ họ tên)')}</div>
            </div>
            <div>
              <b>{t('Thủ kho')}</b>
              <div>{t('(ký, ghi rõ họ tên)')}</div>
            </div>
          </div>
        </>
      )}
    </PrintA4>
  );
}
