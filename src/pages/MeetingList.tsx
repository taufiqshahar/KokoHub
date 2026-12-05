import { useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { COMPONENT_META, COMPONENTS, STATUS_LABEL } from '../domain/constants';
import { formatDateShort, formatPct } from '../domain/format';
import type { Component, ReportStatus } from '../domain/types';
import { downloadCsv } from '../lib/csv';
import { Badge, Button, Card, Empty, Input, LinkButton, PageHeader, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

const STATUS_CLASS: Record<ReportStatus, string> = { draf: 'warn', dihantar: '', disahkan: 'ok' };

export function MeetingList() {
  const { data, unitById, canManageUnit, isStaff, school, year, reload, myUnitIds } = useSchool();
  const d = data!;
  const toast = useToast();
  const [comp, setComp] = useState<'' | Component>('');
  const [unit, setUnit] = useState('');
  const [status, setStatus] = useState<'' | ReportStatus>('');
  const [mine, setMine] = useState(!isStaff && myUnitIds.size > 0);
  const [q, setQ] = useState('');

  const rows = useMemo(() => d.meetings.filter((m) => {
    const u = unitById.get(m.unitId);
    if (!u) return false;
    if (comp && u.component !== comp) return false;
    if (unit && m.unitId !== unit) return false;
    if (status && m.status !== status) return false;
    if (mine && !myUnitIds.has(m.unitId)) return false;
    if (q && !`${u.name} ${m.objective} ${m.preparedByName}`.toUpperCase().includes(q.toUpperCase())) return false;
    return true;
  }), [d.meetings, unitById, comp, unit, status, mine, q, myUnitIds]);

  async function remove(id: string) {
    if (!confirm('Padam laporan ini? Kehadiran berkaitan juga akan dipadam.')) return;
    try {
      await repo.deleteMeeting(id);
      await reload('meetings', 'attendance');
      toast('ok', 'Laporan dipadam.');
    } catch (e) {
      toast('err', errMsg(e));
    }
  }

  function exportCsv() {
    downloadCsv(`laporan-perjumpaan-${year}.csv`,
      ['Tarikh', 'Komponen', 'Unit', 'Kali', 'Aktiviti utama', 'Hadir', 'Jumlah', 'Peratus', 'Status', 'Disediakan oleh'],
      rows.map((m) => {
        const u = unitById.get(m.unitId)!;
        return [m.date, COMPONENT_META[u.component].label, u.name, m.meetingNo, m.objective, m.present, m.total,
          m.total ? ((m.present / m.total) * 100).toFixed(1) : '', STATUS_LABEL[m.status], m.preparedByName];
      }));
  }

  return (
    <div className="stack">
      <PageHeader title="Rekod Laporan" subtitle={`Semua laporan perjumpaan ${year} — buka PDF, cetak kehadiran, edit`}
        actions={<>
          <Button variant="secondary" icon="file" onClick={exportCsv} disabled={!rows.length}>Eksport CSV</Button>
          <LinkButton href="#/laporan/baru" variant="primary" icon="plus">Laporan baharu</LinkButton>
        </>} />
      <Card>
        <div className="grid g4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <Input placeholder="Cari unit / aktiviti / guru" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Carian" />
          <select className="input" value={comp} onChange={(e) => { setComp(e.target.value as Component | ''); setUnit(''); }} aria-label="Komponen">
            <option value="">Semua komponen</option>{COMPONENTS.map((c) => <option key={c} value={c}>{COMPONENT_META[c].label}</option>)}
          </select>
          <select className="input" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unit">
            <option value="">Semua unit</option>
            {d.units.filter((u) => !comp || u.component === comp).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as ReportStatus | '')} aria-label="Status">
            <option value="">Semua status</option>{(Object.keys(STATUS_LABEL) as ReportStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </div>
        {myUnitIds.size > 0 && (
          <label className="check" style={{ marginTop: 10 }}><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Unit saya sahaja</label>
        )}
      </Card>
      <Card pad={false}>
        {rows.length === 0 ? <Empty title="Tiada laporan sepadan">Ubah tapisan atau isi laporan baharu.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Tarikh</th><th>Unit</th><th>Kali</th><th>Aktiviti utama</th><th>Kehadiran</th><th>Status</th><th style={{ textAlign: 'right' }}>Tindakan</th></tr></thead>
              <tbody>
                {rows.map((m) => {
                  const u = unitById.get(m.unitId)!;
                  const pct = m.total ? (m.present / m.total) * 100 : null;
                  const editable = canManageUnit(m.unitId);
                  return (
                    <tr key={m.id}>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>{formatDateShort(m.date)}</td>
                      <td><span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><span className="dot-c" style={{ ['--c' as string]: COMPONENT_META[u.component].color }} />{u.name}</span></td>
                      <td>K{m.meetingNo}</td>
                      <td style={{ maxWidth: 280 }}>{m.objective}<small className="muted" style={{ display: 'block' }}>{m.preparedByName}</small></td>
                      <td className="mono">{m.present}/{m.total} <Badge color={pct !== null && pct < school.lowAttendanceThreshold ? '#b45309' : '#047857'}>{formatPct(pct, 0)}</Badge></td>
                      <td><span className={`badge ${STATUS_CLASS[m.status]}`}>{STATUS_LABEL[m.status]}</span></td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <a className="icon-btn" href={`#/laporan/${m.id}/cetak`} title="PDF laporan" aria-label="PDF laporan"><Icon name="printer" size={16} /></a>
                        <a className="icon-btn" href={`#/laporan/${m.id}/kehadiran`} title="Cetak senarai kehadiran" aria-label="Senarai kehadiran"><Icon name="list" size={16} /></a>
                        {editable && <a className="icon-btn" href={`#/laporan/${m.id}/edit`} title="Edit" aria-label="Edit"><Icon name="edit" size={16} /></a>}
                        {(isStaff || (editable && m.status === 'draf')) && (
                          <button className="icon-btn" title="Padam" aria-label="Padam" onClick={() => void remove(m.id)}><Icon name="trash" size={16} /></button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
