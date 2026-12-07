import { useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { PLACEMENT_LABEL, PROGRAM_LEVEL_LABEL, PROGRAM_LEVELS, PROGRAM_TYPE_LABEL } from '../domain/constants';
import { formatDateRange } from '../domain/format';
import type { ProgramLevel } from '../domain/types';
import { downloadCsv } from '../lib/csv';
import { Badge, Button, Card, Empty, Input, LinkButton, PageHeader, Photo, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

export function ProgramList() {
  const { data, year, studentById, isStaff, teacherId, reload } = useSchool();
  const d = data!;
  const toast = useToast();
  const [q, setQ] = useState('');
  const [level, setLevel] = useState<'' | ProgramLevel>('');

  const programs = d.programs.filter((p) =>
    (!level || p.level === level) && (!q || `${p.name} ${p.venue} ${p.organizer ?? ''}`.toUpperCase().includes(q.toUpperCase())));

  const summary = useMemo(() => {
    const rows = d.programs.flatMap((p) => p.achievements.map((a) => ({ p, a })));
    const byLevel = new Map<ProgramLevel, number>();
    rows.forEach(({ p }) => byLevel.set(p.level, (byLevel.get(p.level) ?? 0) + 1));
    return {
      rows,
      champions: rows.filter((r) => r.a.placement === 'johan').length,
      students: new Set(d.programs.flatMap((p) => p.participantIds)).size,
      byLevel,
    };
  }, [d.programs]);

  async function remove(id: string) {
    if (!confirm('Padam OPR ini? Rekod pencapaian murid berkaitan juga akan dipadam.')) return;
    try {
      await repo.deleteProgram(id);
      await reload('programs');
      toast('ok', 'OPR dipadam.');
    } catch (e) {
      toast('err', errMsg(e));
    }
  }

  function exportCsv() {
    downloadCsv(`pencapaian-${year}.csv`, ['Program', 'Peringkat', 'Tarikh', 'Pencapaian', 'Jenis', 'Kategori', 'Acara', 'Murid', 'Kelas'],
      summary.rows.flatMap(({ p, a }) => a.studentIds.map((sid) => {
        const s = studentById.get(sid);
        return [p.name, PROGRAM_LEVEL_LABEL[p.level], p.startDate, PLACEMENT_LABEL[a.placement], a.kind, a.category, a.event, s?.name, s?.className];
      })));
  }

  return (
    <div className="stack">
      <PageHeader title="OPR & Pencapaian" subtitle={`Program, kejohanan dan pencapaian murid ${year}`}
        actions={<>
          <Button variant="secondary" icon="file" onClick={exportCsv} disabled={!summary.rows.length}>Eksport pencapaian</Button>
          <LinkButton href="#/opr/baru" variant="primary" icon="plus">OPR baharu</LinkButton>
        </>} />

      <div className="grid g4">
        <div className="card stat"><div className="ico"><Icon name="trophy" /></div><div><small>Program</small><strong>{d.programs.length}</strong></div></div>
        <div className="card stat"><div className="ico"><Icon name="award" /></div><div><small>Pencapaian</small><strong>{summary.rows.length}</strong><span className="sub">{summary.champions} johan</span></div></div>
        <div className="card stat"><div className="ico"><Icon name="users" /></div><div><small>Murid terlibat</small><strong>{summary.students}</strong></div></div>
        <div className="card stat"><div className="ico"><Icon name="dashboard" /></div><div><small>Peringkat tertinggi</small>
          <strong style={{ fontSize: 18 }}>{[...PROGRAM_LEVELS].reverse().find((l) => d.programs.some((p) => p.level === l)) ? PROGRAM_LEVEL_LABEL[[...PROGRAM_LEVELS].reverse().find((l) => d.programs.some((p) => p.level === l))!] : '—'}</strong></div></div>
      </div>

      <Card>
        <div className="row">
          <Input placeholder="Cari program / tempat / penganjur" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} aria-label="Carian" />
          <div className="chips">
            <button className={`chip ${level === '' ? 'on' : ''}`} onClick={() => setLevel('')}>Semua</button>
            {PROGRAM_LEVELS.map((l) => <button key={l} className={`chip ${level === l ? 'on' : ''}`} onClick={() => setLevel(l)}>{PROGRAM_LEVEL_LABEL[l]}</button>)}
          </div>
        </div>
      </Card>

      {programs.length === 0 ? <Card><Empty icon="trophy" title="Tiada OPR">Rekod program, kejohanan atau pertandingan pertama anda.</Empty></Card> : (
        <div className="grid g3">
          {programs.map((p) => {
            const best = p.achievements.find((a) => a.placement === 'johan') ?? p.achievements[0];
            const canEdit = isStaff || (!!teacherId && p.teacherIds.includes(teacherId));
            return (
              <article key={p.id} className="card" style={{ overflow: 'hidden' }}>
                <div style={{ aspectRatio: '16 / 8', background: '#f1f5f9', overflow: 'hidden' }}>
                  {p.photos[0] && <Photo path={p.photos[0]} alt={p.name} className="cover" />}
                </div>
                <div className="card-body stack" style={{ gap: 8 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <Badge>{PROGRAM_TYPE_LABEL[p.type]}</Badge>
                    <Badge color="#0f766e">{PROGRAM_LEVEL_LABEL[p.level]}</Badge>
                    {best && <Badge color="#b45309">{PLACEMENT_LABEL[best.placement]}</Badge>}
                  </div>
                  <strong>{p.name}</strong>
                  <small className="muted">{formatDateRange(p.startDate, p.endDate)} · {p.venue}</small>
                  <small className="muted">{p.participantIds.length} murid · {p.achievements.length} pencapaian</small>
                  <div className="row" style={{ marginTop: 4 }}>
                    <LinkButton href={`#/opr/${p.id}/cetak`} variant="primary" icon="printer">PDF OPR</LinkButton>
                    {p.participantIds.length > 0 && <LinkButton href={`#/opr/${p.id}/sijil`} icon="award">Sijil</LinkButton>}
                    {canEdit && <a className="icon-btn" href={`#/opr/${p.id}/edit`} aria-label="Edit" title="Edit"><Icon name="edit" /></a>}
                    {isStaff && <button className="icon-btn" aria-label="Padam" title="Padam" onClick={() => void remove(p.id)}><Icon name="trash" /></button>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
