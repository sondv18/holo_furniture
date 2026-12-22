// SPDX-License-Identifier: GPL-3.0-or-later
// Hộp hỏi một dòng chữ (lý do, ghi chú) thay cho window.prompt.
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { t } from '../../lib/i18n.ts';
import { Button, Field, Modal, Textarea } from '../../components/ui.tsx';

interface Req {
  title: string;
  label: string;
  minLen: number;
  resolve: (v: string | null) => void;
}
const useAsk = create<{ req: Req | null }>(() => ({ req: null }));

/** Hỏi người dùng nhập chữ; minLen > 0 thì bắt buộc nhập đủ. Hủy trả null. */
export function askText(title: string, label: string, minLen = 3): Promise<string | null> {
  return new Promise((resolve) => useAsk.setState({ req: { title, label, minLen, resolve } }));
}

export function AskTextDialog() {
  const req = useAsk((s) => s.req);
  const [v, setV] = useState('');
  useEffect(() => setV(''), [req]);
  if (!req) return null;
  const close = (val: string | null) => {
    req.resolve(val);
    useAsk.setState({ req: null });
  };
  const ok = v.trim().length >= req.minLen;
  return (
    <Modal
      open
      size="sm"
      onClose={() => close(null)}
      title={req.title}
      footer={
        <>
          <Button variant="outline" onClick={() => close(null)}>
            {t('Hủy')}
          </Button>
          <Button disabled={!ok} onClick={() => close(v.trim())}>
            {t('Đồng ý')}
          </Button>
        </>
      }
    >
      <Field label={req.label} hint={req.minLen > 0 ? t('Ít nhất {n} ký tự', { n: req.minLen }) : undefined}>
        <Textarea autoFocus rows={3} value={v} onChange={(e) => setV(e.target.value)} />
      </Field>
    </Modal>
  );
}
