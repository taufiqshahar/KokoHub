import { describe, expect, it } from 'vitest';
import {
  certificateWording, isCertificateToken, pendingCertificates, plannedCertificates, verifyUrl, type Certificate,
} from './certificates';
import type { Program } from './types';

const prog: Pick<Program, 'participantIds' | 'achievements'> = {
  participantIds: ['aina', 'badrul', 'chandra'],
  achievements: [
    { placement: 'johan', kind: 'individu', category: 'B15', event: 'Catur Kilat', studentIds: ['aina'] },
    { placement: 'ketiga', kind: 'individu', category: 'B15', event: 'Catur Rapid', studentIds: ['aina'] },
    { placement: 'naib_johan', kind: 'berkumpulan', event: 'Berpasukan', studentIds: ['badrul'] },
    { placement: 'penyertaan', kind: 'berkumpulan', studentIds: ['chandra'] },
  ],
};

const cert = (over: Partial<Certificate>): Certificate => ({
  id: 'c', kind: 'penyertaan', serial: 'SJL-2026-0001', token: 'a'.repeat(32), schoolName: 'SMK', studentName: 'X',
  className: '1A', programName: 'P', programLevel: 'daerah', startDate: '2026-10-10', venue: 'V', issuedAt: '', ...over,
});

describe('plannedCertificates (mirrors issue_certificates)', () => {
  it('one per placement for winners, participation for the rest, "penyertaan" placements ignored', () => {
    expect(plannedCertificates(prog).map((p) => `${p.studentId}:${p.kind}:${p.placement ?? ''}`)).toEqual([
      'aina:pencapaian:johan', 'aina:pencapaian:ketiga', 'badrul:pencapaian:naib_johan', 'chandra:penyertaan:',
    ]);
  });
  it('winners not listed as participants still get their certificate; duplicates collapse', () => {
    const p = { participantIds: [], achievements: [
      { placement: 'johan' as const, kind: 'individu' as const, event: 'X', studentIds: ['z', 'z'] },
    ] };
    expect(plannedCertificates(p)).toHaveLength(1);
  });
  it('pending excludes valid certificates but not revoked ones', () => {
    const issued = [
      cert({ studentId: 'chandra', kind: 'penyertaan' }),
      cert({ studentId: 'aina', kind: 'pencapaian', placement: 'johan', category: 'B15', event: 'Catur Kilat' }),
      cert({ studentId: 'badrul', kind: 'pencapaian', placement: 'naib_johan', event: 'Berpasukan', revokedAt: '2026-11-01' }),
    ];
    expect(pendingCertificates(prog, issued).map((p) => `${p.studentId}:${p.placement}`)).toEqual(['aina:ketiga', 'badrul:naib_johan']);
  });
});

describe('certificateWording', () => {
  it('achievement: placement highlighted with event and category', () => {
    const w = certificateWording({ kind: 'pencapaian', placement: 'naib_johan', event: 'Catur Kilat', category: 'B15', programLevel: 'negeri', startDate: '2026-10-10', endDate: '2026-10-11' });
    expect(w).toEqual({
      title: 'SIJIL PENCAPAIAN', lead: 'telah dianugerahkan', highlight: 'NAIB JOHAN', detail: 'CATUR KILAT · B15',
      level: 'PERINGKAT NEGERI', dates: '10 OKTOBER 2026 – 11 OKTOBER 2026',
    });
  });
  it('participation: no highlight; single-day date', () => {
    const w = certificateWording({ kind: 'penyertaan', programLevel: 'sekolah', startDate: '2026-03-01', endDate: '2026-03-01' });
    expect([w.title, w.highlight, w.dates]).toEqual(['SIJIL PENYERTAAN', undefined, '1 MAC 2026']);
  });
});

describe('verification link', () => {
  it('builds a hash route and validates tokens strictly', () => {
    expect(verifyUrl('https://app.kokohub.my/#/opr', 'f'.repeat(32))).toBe(`https://app.kokohub.my/#/sahkan/${'f'.repeat(32)}`);
    expect(verifyUrl('https://app.kokohub.my/?demo', 'a'.repeat(32))).toBe(`https://app.kokohub.my/?demo#/sahkan/${'a'.repeat(32)}`);
    expect(isCertificateToken('0123456789abcdef0123456789abcdef')).toBe(true);
    expect(isCertificateToken('0123456789ABCDEF0123456789ABCDEF')).toBe(false);
    expect(isCertificateToken("x' or 1=1")).toBe(false);
  });
});
