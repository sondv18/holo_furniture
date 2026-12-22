// SPDX-License-Identifier: GPL-3.0-or-later
// Xe giao hàng và tài xế.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Badge, Button, Card, Checkbox, Field, Input, Modal, PageHeader, Table } from '../components/ui.tsx';

export default function Fleet() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const vehicles = useQuery({ queryKey: ['vehicles'], queryFn: () => api.get<any[]>('/vehicles') });
  const drivers = useQuery({ queryKey: ['drivers'], queryFn: () => api.get<any[]>('/drivers') });
  const [veh, setVeh] = useState<any | null>(null);
  const [drv, setDrv] = useState<any | null>(null);
  const write = can('fleet.manage');

  const saveVeh = async () => {
    try {
      const body = { plate: veh.plate, name: veh.name, capacityNote: veh.capacityNote || null, active: veh.active ?? true };
      if (veh.id) await api.put(`/vehicles/${veh.id}`, body);
      else await api.post('/vehicles', body);
      toast(t('Đã lưu xe'));
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
      setVeh(null);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const saveDrv = async () => {
    try {
      const body = { name: drv.name, phone: drv.phone || null, active: drv.active ?? true };
      if (drv.id) await api.put(`/drivers/${drv.id}`, body);
      else await api.post('/drivers', body);
      toast(t('Đã lưu tài xế'));
      void qc.invalidateQueries({ queryKey: ['drivers'] });
      setDrv(null);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  return (
    <div>
      <PageHeader title={t('Xe & tài xế')} />
      <div data-tour="fleet-cards" className="grid gap-4 lg:grid-cols-2">
        <Card
          title={t('Xe giao hàng')}
          actions={
            write && (
              <Button size="sm" onClick={() => setVeh({ plate: '', name: '', active: true })}>
                <Plus size={14} /> {t('Thêm xe')}
              </Button>
            )
          }
        >
          <Table
            rows={vehicles.data ?? []}
            rowKey={(r) => r.id}
            onRow={write ? (r) => setVeh(r) : undefined}
            columns={[
              { key: 'p', header: t('Biển số'), primary: true, render: (r) => <span className="font-mono">{r.plate}</span> },
              { key: 'n', header: t('Loại xe'), render: (r) => r.name },
              { key: 'c', header: t('Tải trọng'), render: (r) => r.capacityNote ?? '' },
              { key: 's', header: '', render: (r) => (!r.active ? <Badge>{t('Ngừng')}</Badge> : null) },
            ]}
          />
        </Card>
        <Card
          title={t('Tài xế')}
          actions={
            write && (
              <Button size="sm" onClick={() => setDrv({ name: '', active: true })}>
                <Plus size={14} /> {t('Thêm tài xế')}
              </Button>
            )
          }
        >
          <Table
            rows={drivers.data ?? []}
            rowKey={(r) => r.id}
            onRow={write ? (r) => setDrv(r) : undefined}
            columns={[
              { key: 'n', header: t('Họ tên'), primary: true, render: (r) => r.name },
              { key: 'p', header: t('SĐT'), render: (r) => r.phone ?? '' },
              { key: 's', header: '', render: (r) => (!r.active ? <Badge>{t('Ngừng')}</Badge> : null) },
            ]}
          />
        </Card>
      </div>
      {veh && (
        <Modal open onClose={() => setVeh(null)} title={veh.id ? t('Sửa xe') : t('Thêm xe')} footer={<Button onClick={() => void saveVeh()} disabled={!veh.plate?.trim() || !veh.name?.trim()}>{t('Lưu')}</Button>}>
          <div className="space-y-3">
            <Field label={t('Biển số *')}>
              <Input autoFocus value={veh.plate ?? ''} onChange={(e) => setVeh({ ...veh, plate: e.target.value })} />
            </Field>
            <Field label={t('Loại xe *')}>
              <Input value={veh.name ?? ''} onChange={(e) => setVeh({ ...veh, name: e.target.value })} />
            </Field>
            <Field label={t('Tải trọng / ghi chú')}>
              <Input value={veh.capacityNote ?? ''} onChange={(e) => setVeh({ ...veh, capacityNote: e.target.value })} />
            </Field>
            {veh.id && <Checkbox checked={veh.active} onChange={(v) => setVeh({ ...veh, active: v })} label={t('Đang dùng')} />}
          </div>
        </Modal>
      )}
      {drv && (
        <Modal open onClose={() => setDrv(null)} title={drv.id ? t('Sửa tài xế') : t('Thêm tài xế')} footer={<Button onClick={() => void saveDrv()} disabled={!drv.name?.trim()}>{t('Lưu')}</Button>}>
          <div className="space-y-3">
            <Field label={t('Họ tên *')}>
              <Input autoFocus value={drv.name ?? ''} onChange={(e) => setDrv({ ...drv, name: e.target.value })} />
            </Field>
            <Field label={t('Số điện thoại')}>
              <Input value={drv.phone ?? ''} onChange={(e) => setDrv({ ...drv, phone: e.target.value })} />
            </Field>
            {drv.id && <Checkbox checked={drv.active} onChange={(v) => setDrv({ ...drv, active: v })} label={t('Đang làm')} />}
          </div>
        </Modal>
      )}
    </div>
  );
}
