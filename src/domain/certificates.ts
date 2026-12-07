// Sijil penyertaan / pencapaian. The database issues and stores certificates
// (issue_certificates); these helpers mirror its rules for previews and lay out the wording.

import { PLACEMENT_LABEL, PROGRAM_LEVEL_LABEL } from './constants';
import { formatDateLong } from './format';
import type { Placement, Program, ProgramLevel } from './types';

export type CertificateKind = 'penyertaan' | 'pencapaian';

export interface Certificate {
  id: string;
  programId?: string;
  studentId?: string;
  kind: CertificateKind;
  serial: string;
  token: string;
  schoolName: string;
  studentName: string;
  className: string;
  programName: string;
  programLevel: ProgramLevel;
  placement?: Placement;
  category?: string;
  event?: string;
  startDate: string;
  endDate?: string;
  venue: string;
  issuedAt: string;
  revokedAt?: string;
  revokedReason?: string;
}

/** What verify_certificate returns to anyone holding the QR: only what is printed. */
export type PublicCertificate = Omit<Certificate, 'id' | 'programId' | 'studentId' | 'token' | 'revokedReason'> & { revoked: boolean };

export interface PlannedCertificate {
  studentId: string;
  kind: CertificateKind;
  subjectKey: string;
  placement?: Placement;
}

const TOKEN = /^[0-9a-f]{32}$/;
export const isCertificateToken = (s: string) => TOKEN.test(s);

export function subjectKey(placement: Placement, category?: string, event?: string): string {
  return `A:${placement}|${category ?? ''}|${event ?? ''}`;
}

/** Mirrors issue_certificates: one per placement for winners, participation for everyone else. */
export function plannedCertificates(p: Pick<Program, 'participantIds' | 'achievements'>): PlannedCertificate[] {
  const out = new Map<string, PlannedCertificate>();
  const winners = new Set<string>();
  for (const a of p.achievements) {
    if (a.placement === 'penyertaan') continue;
    const key = subjectKey(a.placement, a.category, a.event);
    for (const studentId of a.studentIds) {
      winners.add(studentId);
      out.set(`${studentId}/${key}`, { studentId, kind: 'pencapaian', subjectKey: key, placement: a.placement });
    }
  }
  for (const studentId of p.participantIds) {
    if (!winners.has(studentId)) out.set(`${studentId}/penyertaan`, { studentId, kind: 'penyertaan', subjectKey: 'penyertaan' });
  }
  return [...out.values()];
}

export function certificateKey(c: Pick<Certificate, 'studentId' | 'kind' | 'placement' | 'category' | 'event'>): string {
  return `${c.studentId}/${c.kind === 'penyertaan' ? 'penyertaan' : subjectKey(c.placement!, c.category, c.event)}`;
}

/** Recipients still without a valid certificate (what "Jana sijil" would add). */
export function pendingCertificates(p: Pick<Program, 'participantIds' | 'achievements'>, issued: readonly Certificate[]): PlannedCertificate[] {
  const have = new Set(issued.filter((c) => !c.revokedAt).map(certificateKey));
  return plannedCertificates(p).filter((x) => !have.has(`${x.studentId}/${x.subjectKey}`));
}

export interface CertificateWording {
  title: string;
  lead: string;
  highlight?: string;
  detail?: string;
  level: string;
  dates: string;
}

export function certificateWording(c: Pick<PublicCertificate, 'kind' | 'placement' | 'category' | 'event' | 'programLevel' | 'startDate' | 'endDate'>): CertificateWording {
  const win = c.kind === 'pencapaian' && c.placement;
  const detail = [c.event, c.category].filter(Boolean).join(' · ').toUpperCase() || undefined;
  return {
    title: win ? 'SIJIL PENCAPAIAN' : 'SIJIL PENYERTAAN',
    lead: win ? 'telah dianugerahkan' : 'telah mengambil bahagian dalam',
    highlight: win ? PLACEMENT_LABEL[c.placement!].toUpperCase() : undefined,
    detail: win ? detail : undefined,
    level: `PERINGKAT ${PROGRAM_LEVEL_LABEL[c.programLevel].toUpperCase()}`,
    dates: c.endDate && c.endDate !== c.startDate ? `${formatDateLong(c.startDate)} – ${formatDateLong(c.endDate)}` : formatDateLong(c.startDate),
  };
}

/** Public verification link printed under the QR. */
export function verifyUrl(base: string, token: string): string {
  return `${base.replace(/#.*$/, '')}#/sahkan/${token}`;
}
