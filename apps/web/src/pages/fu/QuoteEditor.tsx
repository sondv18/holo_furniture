// SPDX-License-Identifier: GPL-3.0-or-later
// Soạn báo giá: mỗi dòng một hạng mục với kích thước, cách tính (cái / m² / mét dài), đơn giá, giá vốn, nguồn hàng, bảo hành.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { billableQty, parseQty, quoteTotals, type PriceBasis, type SupplyKind } from '@furniture/shared';
import { api, errMsg } from '../../lib/api.ts';
import { money, qty } from '../../lib/format.ts';
import { toast, useApp } from '../../lib/store.ts';
import { t } from '../../lib/i18n.ts';
import { Button, Checkbox, Field, Input, Modal, MoneyInput, Select, Textarea } from '../../components/ui.tsx';
import { basisLabel, fromLocalDate, supplyLabel, toLocalDate, type QuoteItem, type QuoteRow } from './common.tsx';
import type { Measurement } from './ProjectDetail.tsx';

const blank = (warrantyMonths = 12): QuoteItem => ({
  name: '',
  widthMm: 0,
  heightMm: 0,
  depthMm: 0,
  qtyMilli: 1000,
  priceBasis: 'unit',
  unitName: 'Cái',
  unitPriceMinor: 0,
  unitCostMinor: 0,
  supplyKind: 'production',
  needsInstall: true,
  warrantyMonths,
});

/** Lập dòng báo giá từ số đo (rộng + cao → m²; chỉ rộng → mét dài; không kích thước → cái). */
export function itemsFromMeasurements(ms: Measurement[]): QuoteItem[] {
  return ms.map((m) => {
    const basis: PriceBasis = m.widthMm > 0 && m.heightMm > 0 ? 'm2' : m.widthMm > 0 ? 'm' : 'unit';
    return {
      ...blank(),
      name: m.itemName,
      area: m.area,
      model: m.model,
      material: m.material,
      color: m.color,
      widthMm: m.widthMm,
      heightMm: m.heightMm,
      depthMm: m.depthMm,
      qtyMilli: m.qtyMilli,
      priceBasis: basis,
      unitName: basis === 'm2' ? 'm²' : basis === 'm' ? 'Mét' : 'Cái',
    };
  });
}

const mm = (v: string) => Math.min(100_000, Number(v.replace(/[^\d]/g, '')) || 0);

export function QuoteEditor({ projectId, quote, seed, onClose, onSaved }: { projectId: string; quote: QuoteRow | null; seed?: QuoteItem[]; onClose: () => void; onSaved: (id: string) => void }) {
  const can = useApp((s) => s.can);
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<{ defaultWarrantyMonths?: number }>('/settings'), staleTime: 60_000 });
  const wm = settings.data?.defaultWarrantyMonths ?? 12;
  const [items, setItems] = useState<QuoteItem[]>(() => (quote?.items?.length ? quote.items.map((x) => ({ ...x })) : seed?.length ? seed : [blank()]));
  const [qtyText, setQtyText] = useState<string[]>(() => items.map((i) => String(i.qtyMilli / 1000).replace('.', ',')));
  const [discount, setDiscount] = useState<number | null>(quote?.discountMinor ?? 0);
  const [valid, setValid] = useState(quote?.validUntil ? toLocalDate(quote.validUntil) : toLocalDate(Date.now() + 30 * 86_400_000));
  const [designNote, setDesignNote] = useState(quote?.designNote ?? '');
  const [note, setNote] = useState(quote?.note ?? '');
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<QuoteItem>) => setItems((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const totals = quoteTotals(
    items.map((x) => ({ basis: x.priceBasis, widthMm: x.widthMm, heightMm: x.heightMm, qtyMilli: x.qtyMilli, unitPriceMinor: x.unitPriceMinor, unitCostMinor: x.unitCostMinor })),
    discount ?? 0,
  );
  const save = async () => {
    setBusy(true);
    try {
      const body = {
        items: items.map((x) => ({
          name: x.name,
          productId: x.productId ?? null,
          area: x.area || null,
          model: x.model || null,
          material: x.material || null,
          color: x.color || null,
          widthMm: x.widthMm,
          heightMm: x.heightMm,
          depthMm: x.depthMm,
          qtyMilli: x.qtyMilli,
          priceBasis: x.priceBasis,
          unitName: x.unitName || 'Cái',
          unitPriceMinor: x.unitPriceMinor,
          unitCostMinor: x.unitCostMinor,
          supplyKind: x.supplyKind,
          needsInstall: x.needsInstall,
          warrantyMonths: x.warrantyMonths,
          note: x.note || null,
        })),
        discountMinor: discount ?? 0,
        validUntil: valid ? (fromLocalDate(valid) ?? 0) + 86_400_000 - 1 : null,
        designNote: designNote || null,
        note: note || null,
      };
      let id = quote?.id;
      if (id) await api.put(`/fu/quotes/${id}`, body);
      else id = (await api.post<{ id: string }>(`/fu/projects/${projectId}/quotes`, body)).id;
      toast(t('Đã lưu báo giá'));
      onSaved(id!);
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
      size="xl"
      onClose={onClose}
      closeOnEsc={false}
      title={quote ? t('Sửa báo giá {code}', { code: quote.code }) : t('Báo giá mới')}
      footer={
        <Button loading={busy} onClick={() => void save()} disabled={!items.length || items.some((x) => !x.name.trim())}>
          {t('Lưu báo giá')}
        </Button>
      }
    >
      <div className="space-y-3">
        {items.map((it, i) => {
          const b = billableQty(it.priceBasis, it.widthMm, it.heightMm, it.qtyMilli);
          return (
            <div key={i} className="rounded-lg border border-slate-200 p-3">
              <div className="grid gap-2 md:grid-cols-6">
                <Field label={t('Hạng mục *')} className="md:col-span-2">
                  <Input value={it.name} onChange={(e) => set(i, { name: e.target.value })} />
                </Field>
                <Field label={t('Vị trí / phòng')}>
                  <Input value={it.area ?? ''} onChange={(e) => set(i, { area: e.target.value })} />
                </Field>
                <Field label={t('Chất liệu')}>
                  <Input value={it.material ?? ''} onChange={(e) => set(i, { material: e.target.value })} />
                </Field>
                <Field label={t('Màu')}>
                  <Input value={it.color ?? ''} onChange={(e) => set(i, { color: e.target.value })} />
                </Field>
                <Field label={t('Mẫu')}>
                  <Input value={it.model ?? ''} onChange={(e) => set(i, { model: e.target.value })} />
                </Field>
                <Field label={t('Rộng (mm)')}>
                  <Input inputMode="numeric" value={it.widthMm || ''} onChange={(e) => set(i, { widthMm: mm(e.target.value) })} />
                </Field>
                <Field label={t('Cao (mm)')}>
                  <Input inputMode="numeric" value={it.heightMm || ''} onChange={(e) => set(i, { heightMm: mm(e.target.value) })} />
                </Field>
                <Field label={t('Sâu (mm)')}>
                  <Input inputMode="numeric" value={it.depthMm || ''} onChange={(e) => set(i, { depthMm: mm(e.target.value) })} />
                </Field>
                <Field label={t('Số lượng')}>
                  <Input
                    inputMode="decimal"
                    value={qtyText[i] ?? ''}
                    onChange={(e) => {
                      const v = e.target.value;
                      setQtyText((xs) => xs.map((x, k) => (k === i ? v : x)));
                      const n = parseQty(v);
                      if (n && n > 0) set(i, { qtyMilli: n });
                    }}
                  />
                </Field>
                <Field label={t('Cách tính giá')}>
                  <Select
                    value={it.priceBasis}
                    onChange={(e) => {
                      const pb = e.target.value as PriceBasis;
                      set(i, { priceBasis: pb, unitName: pb === 'm2' ? 'm²' : pb === 'm' ? 'Mét' : it.unitName === 'm²' || it.unitName === 'Mét' ? 'Cái' : it.unitName });
                    }}
                  >
                    {(['unit', 'm2', 'm'] as PriceBasis[]).map((x) => (
                      <option key={x} value={x}>
                        {basisLabel(x)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('Đơn vị tính')}>
                  <Input value={it.unitName} onChange={(e) => set(i, { unitName: e.target.value })} />
                </Field>
                <Field label={t('Đơn giá')}>
                  <MoneyInput value={it.unitPriceMinor} onChange={(v) => set(i, { unitPriceMinor: v ?? 0 })} />
                </Field>
                {can('reports.view') && (
                  <Field label={t('Giá vốn dự kiến / đơn vị')}>
                    <MoneyInput value={it.unitCostMinor} onChange={(v) => set(i, { unitCostMinor: v ?? 0 })} />
                  </Field>
                )}
                <Field label={t('Nguồn hàng')}>
                  <Select value={it.supplyKind} onChange={(e) => set(i, { supplyKind: e.target.value as SupplyKind })}>
                    {(['production', 'supplier', 'stock'] as SupplyKind[]).map((x) => (
                      <option key={x} value={x}>
                        {supplyLabel(x)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('Bảo hành (tháng)')}>
                  <Input inputMode="numeric" value={String(it.warrantyMonths)} onChange={(e) => set(i, { warrantyMonths: Math.min(120, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
                </Field>
                <div className="flex items-end pb-2">
                  <Checkbox checked={it.needsInstall} onChange={(v) => set(i, { needsInstall: v })} label={t('Cần lắp đặt')} />
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between text-sm">
                <span className="text-slate-500">
                  {t('Khối lượng tính tiền')}: <b className="tabular">{qty(b)}</b> {it.unitName} · {t('Thành tiền')}: <b className="tabular">{money(Math.round((b * it.unitPriceMinor) / 1000))}</b>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setItems((xs) => xs.filter((_, k) => k !== i));
                    setQtyText((xs) => xs.filter((_, k) => k !== i));
                  }}
                >
                  <Trash2 size={14} /> {t('Bỏ dòng')}
                </Button>
              </div>
            </div>
          );
        })}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setItems((xs) => [...xs, blank(wm)]);
            setQtyText((xs) => [...xs, '1']);
          }}
        >
          <Plus size={14} /> {t('Thêm hạng mục')}
        </Button>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label={t('Chiết khấu cả báo giá')}>
            <MoneyInput value={discount} onChange={setDiscount} />
          </Field>
          <Field label={t('Hiệu lực đến ngày')}>
            <Input type="date" value={valid} onChange={(e) => setValid(e.target.value)} />
          </Field>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">{t('Tạm tính')}</span>
              <span className="tabular">{money(totals.subtotalMinor)}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>{t('Tổng báo giá')}</span>
              <span className="tabular">{money(totals.totalMinor)}</span>
            </div>
            {can('reports.view') && (
              <div className="flex justify-between text-slate-500">
                <span>{t('Lãi dự kiến')}</span>
                <span className="tabular">{money(totals.marginMinor)}</span>
              </div>
            )}
          </div>
          <Field label={t('Ghi chú thiết kế')} className="md:col-span-3">
            <Textarea rows={2} value={designNote} onChange={(e) => setDesignNote(e.target.value)} />
          </Field>
          <Field label={t('Ghi chú cho khách')} className="md:col-span-3">
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
