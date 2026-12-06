import { useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { STATUS_LABEL } from '../domain/constants';
import { REVIEW_MAX, annualReadiness, buildAnnualReport, validateReview } from '../domain/annual';
import { formatDateShort } from '../domain/format';
import type { ReportStatus, Unit } from '../domain/types';
import { Badge, Button, Field, LinkButton, Spinner, Textarea, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { useUnitReviews } from '../lib/useUnitReviews';
import { LEVEL_META } from './AnnualReports';

const FIELDS = [
  { key: 'strengths', label: 'Kekuatan & kejayaan unit', hint: 'Cth. pencapaian, penglibatan ahli, aktiviti yang berjaya.' },
  { key: 'challenges', label: 'Kekangan & masalah', hint: 'Cth. peralatan, masa latihan, kehadiran, kewangan.' },
  { key: 'plans', label: 'Cadangan penambahbaikan tahun hadapan', hint: 'Tindakan konkrit yang boleh diukur.' },
] as const;
type Key = (typeof FIELDS)[number]['key'];
type Draft = Record<Key, string>;

export function AnnualReviewPanel({ unit }: { unit: Unit }) {
  const { data, year, school, isStaff, canManageUnit } = useSchool();
  const toast = useToast();
  const { reviews, error, reload } = useUnitReviews();
  const review = reviews?.get(unit.id);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<ReportStatus | null>(null);

  const readiness = useMemo(() => {
    const d = data!;
    const report = buildAnnualReport(unit, year, d, school.lowAttendanceThreshold);
    return annualReadiness(report, d.advisors.filter((a) => a.unitId === unit.id).length, review);
  }, [data, unit, year, school.lowAttendanceThreshold, review]);

  if (error) return <p className="field-error">{error}</p>;
  if (!reviews) return <Spinner />;

  const current: Draft = draft ?? { strengths: review?.strengths ?? '', challenges: review?.challenges ?? '', plans: review?.plans ?? '' };
  const frozen = review?.status === 'disahkan' && !isStaff;
  const canEdit = canManageUnit(unit.id) && !frozen;

  async function save(status: ReportStatus) {
    const invalid = validateReview({ ...current, status });
    if (invalid) { toast('err', invalid); return; }
    setBusy(status);
    try {
      await repo.saveUnitReview(school.id, { unitId: unit.id, year, ...current, status });
      await reload();
      setDraft(null);
      toast('ok', {
        draf: review?.status === 'disahkan' ? 'Dibuka semula sebagai draf.' : 'Draf disimpan.',
        dihantar: review?.status === 'disahkan' ? 'Dibuka semula — guru penasihat boleh meminda.' : 'Ulasan dihantar kepada PK untuk pengesahan.',
        disahkan: 'Laporan tahunan disahkan.',
      }[status]);
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="annual-panel">
      <div className="stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row">
            <strong>Ulasan guru penasihat {year}</strong>
            {review ? <Badge color={review.status === 'disahkan' ? '#059669' : review.status === 'dihantar' ? '#2563eb' : '#64748b'}>{STATUS_LABEL[review.status]}</Badge> : <Badge color="#64748b">Belum diisi</Badge>}
            {review?.verifiedAt && <small className="muted">disahkan {formatDateShort(review.verifiedAt.slice(0, 10))}</small>}
          </div>
          <LinkButton href={`#/laporan-tahunan/cetak?unit=${unit.id}`} icon="printer">Cetak laporan tahunan</LinkButton>
        </div>
        {frozen && <p className="hint" style={{ margin: 0 }}><Icon name="shield" size={14} /> Telah disahkan oleh PK. Minta PK membuka semula jika perlu dipinda.</p>}
        {FIELDS.map((f) => (
          <Field key={f.key} label={f.label} hint={f.hint} count={[current[f.key].length, REVIEW_MAX]}>
            {(id) => <Textarea id={id} rows={4} maxLength={REVIEW_MAX} value={current[f.key]} disabled={!canEdit}
              onChange={(e) => setDraft({ ...current, [f.key]: e.target.value })} />}
          </Field>
        ))}
        {canEdit && (
          <div className="row">
            {review?.status === 'disahkan' ? (
              <>
                <Button loading={busy === 'disahkan'} icon="check" onClick={() => void save('disahkan')} disabled={!draft}>Simpan pindaan</Button>
                <Button variant="secondary" loading={busy === 'dihantar'} onClick={() => void save('dihantar')}>Buka semula</Button>
              </>
            ) : (
              <>
                <Button variant="secondary" loading={busy === 'draf'} onClick={() => void save('draf')}>Simpan draf</Button>
                <Button loading={busy === 'dihantar'} icon="check" onClick={() => void save('dihantar')}>Hantar kepada PK</Button>
                {isStaff && <Button variant="secondary" loading={busy === 'disahkan'} icon="shield" onClick={() => void save('disahkan')}>Sahkan</Button>}
              </>
            )}
          </div>
        )}
      </div>

      <aside className="readiness" aria-label="Kelengkapan laporan tahunan">
        <strong>Kelengkapan {readiness.done}/{readiness.total}</strong>
        <ul>
          {readiness.items.map((i) => (
            <li key={i.key}>
              <span style={{ color: LEVEL_META[i.level].color }}><Icon name={LEVEL_META[i.level].icon} size={16} /></span>
              <div><b>{i.label}</b><small>{i.note}</small></div>
            </li>
          ))}
        </ul>
        <small className="muted">Keahlian, kehadiran, perjumpaan, program dan pencapaian diambil terus daripada rekod — tiada taip semula.</small>
      </aside>
    </div>
  );
}
