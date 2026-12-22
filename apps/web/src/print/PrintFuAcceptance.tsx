// SPDX-License-Identifier: GPL-3.0-or-later
// In biên bản nghiệm thu hạng mục nội thất (theo đơn, chọn biên bản bằng ?a=).
import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { dt } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { PrintA4 } from './PrintA4.tsx';

interface Acc {
  id: string;
  code: string;
  signerName: string;
  signerPhone: string | null;
  passed: boolean;
  note: string | null;
  createdAt: number;
  items: { orderItemId: string; name: string; ok: boolean; note: string | null }[];
}

export default function PrintFuAcceptance() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const q = useQuery({
    queryKey: ['print-fu-acc', id],
    queryFn: () => api.get<{ code: string; projectName: string; customerName: string; projectAddress?: string | null; acceptances: Acc[] }>(`/fu/orders/${id}`),
  });
  const o = q.data;
  const a = o?.acceptances.find((x) => x.id === sp.get('a')) ?? o?.acceptances[o.acceptances.length - 1];
  return (
    <PrintA4 ready={!!o} title={t('BIÊN BẢN NGHIỆM THU')} sub={a ? `${a.code} · ${dt(a.createdAt)}` : ''}>
      {o && a && (
        <>
          <div className="meta">
            <div>{t('Đơn: {code}', { code: o.code })}</div>
            <div>{t('Công trình: {name}', { name: o.projectName })}</div>
            <div>{t('Khách hàng: {name}', { name: o.customerName })}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{t('Hạng mục')}</th>
                <th>{t('Kết quả')}</th>
                <th>{t('Ghi chú')}</th>
              </tr>
            </thead>
            <tbody>
              {a.items.map((i, idx) => (
                <tr key={i.orderItemId}>
                  <td className="c">{idx + 1}</td>
                  <td>{i.name}</td>
                  <td>{i.ok ? t('Đạt') : t('Có lỗi')}</td>
                  <td>{i.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>{a.passed ? t('Các hạng mục trên đã được lắp đặt và bàn giao đạt yêu cầu. Thời hạn bảo hành tính từ ngày nghiệm thu.') : t('Các hạng mục có lỗi sẽ được sửa lại và nghiệm thu bổ sung.')}</p>
          {a.note && <p>{a.note}</p>}
          <div className="sign">
            <div>
              <b>{t('Đại diện khách hàng')}</b>
              <div>{a.signerName}</div>
            </div>
            <div>
              <b>{t('Đại diện cửa hàng')}</b>
              <div>{t('(ký, ghi rõ họ tên)')}</div>
            </div>
          </div>
        </>
      )}
    </PrintA4>
  );
}
