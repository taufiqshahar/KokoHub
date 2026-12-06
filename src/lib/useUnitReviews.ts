import { useCallback, useEffect, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import type { UnitReview } from '../domain/annual';
import { errMsg } from '../ui/kit';

/** Advisors' annual reviews for the selected year, keyed by unit. Loaded on demand (year-end screens only). */
export function useUnitReviews() {
  const { school, year } = useSchool();
  const [reviews, setReviews] = useState<Map<string, UnitReview> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setError(null);
      const list = await repo.listUnitReviews(school.id, year);
      setReviews(new Map(list.map((r) => [r.unitId, r])));
    } catch (e) {
      setError(errMsg(e));
    }
  }, [school.id, year]);

  useEffect(() => { void reload(); }, [reload]);
  return { reviews, error, reload };
}
