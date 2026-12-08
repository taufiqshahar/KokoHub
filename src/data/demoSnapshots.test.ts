import { describe, expect, it } from 'vitest';
import { buildDemoDB } from './seed';
import { demoSnapshots } from './demoSnapshots';

describe('demoSnapshots', () => {
  const db = buildDemoDB();
  const year = new Date().getFullYear();

  it('covers March–November, never past the current month', () => {
    expect(demoSnapshots(db, year, new Date(year, 11, 8)).map((s) => s.month))
      .toEqual(['03', '04', '05', '06', '07', '08', '09', '10', '11'].map((m) => `${year}-${m}`));
    expect(demoSnapshots(db, year, new Date(year, 4, 2)).map((s) => s.month)).toEqual([`${year}-03`, `${year}-04`, `${year}-05`]);
    expect(demoSnapshots(db, year, new Date(year, 1, 20))).toEqual([]);
  });

  it('builds up over the year as records are entered', () => {
    const s = demoSnapshots(db, year, new Date(year, 11, 8));
    const avg = (i: number) => {
      const v = Object.values(s[i]!.data.grades);
      return v.reduce((t, [f]) => t + f, 0) / v.length;
    };
    expect(Object.keys(s[0]!.data.grades).length).toBeGreaterThan(0);
    expect(avg(s.length - 1)).toBeGreaterThan(avg(0));
  });
});
