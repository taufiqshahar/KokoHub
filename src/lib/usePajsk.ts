import { useCallback, useEffect, useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { computePajsk, rubricForYear, type PajskAssessment, type PajskRubricRow } from '../domain/pajsk';
import { errMsg } from '../ui/kit';

/**
 * Loads the two PAJSK inputs the snapshot lacks (rubric, hand assessments) and
 * computes every active student's score from the in-memory school snapshot.
 */
export function usePajsk() {
  const { school, year, data } = useSchool();
  const [rubrics, setRubrics] = useState<PajskRubricRow[] | null>(null);
  const [assessments, setAssessments] = useState<PajskAssessment[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setError(null);
      const [r, a] = await Promise.all([repo.listPajskRubrics(school.id), repo.listPajskAssessments(school.id, year)]);
      setRubrics(r);
      setAssessments(a);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [school.id, year]);
  useEffect(() => { void reload(); }, [reload]);

  const rubric = useMemo(() => (rubrics ? rubricForYear(rubrics, year) : null), [rubrics, year]);

  const results = useMemo(() => {
    if (!rubric || !assessments || !data) return null;
    return computePajsk({
      rubric: rubric.rubric,
      studentIds: data.students.filter((s) => s.status === 'aktif').map((s) => s.id),
      units: data.units,
      memberships: data.memberships,
      attendance: data.attendance,
      programs: data.programs,
      assessments,
    });
  }, [rubric, assessments, data]);

  return { rubric, rubrics, assessments, results, error, reload };
}
