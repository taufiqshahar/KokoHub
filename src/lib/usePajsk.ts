import { useCallback, useEffect, useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { hasProFeatures } from '../domain/billing';
import { computePajsk, rubricForYear, type PajskAssessment, type PajskExtra, type PajskRubricRow } from '../domain/pajsk';
import { errMsg } from '../ui/kit';

/**
 * Loads the PAJSK inputs the snapshot lacks (rubric, hand assessments, ekstra
 * kurikulum) and computes every active student's score from the school snapshot.
 *
 * `official` is what the slip shows: a confirmed rubric on a plan with Pro
 * features. The database enforces the confirmation step itself.
 */
export function usePajsk() {
  const { school, year, data } = useSchool();
  const [rubrics, setRubrics] = useState<PajskRubricRow[] | null>(null);
  const [assessments, setAssessments] = useState<PajskAssessment[] | null>(null);
  const [extras, setExtras] = useState<PajskExtra[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setError(null);
      const [r, a, x] = await Promise.all([
        repo.listPajskRubrics(school.id), repo.listPajskAssessments(school.id, year), repo.listPajskExtras(school.id, year),
      ]);
      setRubrics(r);
      setAssessments(a);
      setExtras(x);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [school.id, year]);
  useEffect(() => { void reload(); }, [reload]);

  const rubric = useMemo(() => (rubrics ? rubricForYear(rubrics, year) : null), [rubrics, year]);
  const pro = hasProFeatures(school);

  const results = useMemo(() => {
    if (!rubric || !assessments || !extras || !data) return null;
    return computePajsk({
      rubric: rubric.rubric,
      studentIds: data.students.filter((s) => s.status === 'aktif').map((s) => s.id),
      units: data.units,
      memberships: data.memberships,
      attendance: data.attendance,
      programs: data.programs,
      assessments,
      extras,
    });
  }, [rubric, assessments, extras, data]);

  return { rubric, rubrics, assessments, extras, results, pro, official: !!rubric?.confirmed && pro, error, reload };
}
