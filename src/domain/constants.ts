import type { Component, Placement, ProgramLevel, ProgramType, ReportStatus, Role, SchoolLevel } from './types.ts';

export const COMPONENTS: readonly Component[] = ['PBB', 'KP', 'SP', 'RS'] as const;

export const COMPONENT_META: Record<Component, { label: string; short: string; color: string; soft: string }> = {
  PBB: { label: 'Badan Beruniform', short: 'PBB', color: '#2563eb', soft: '#dbeafe' },
  KP: { label: 'Kelab & Persatuan', short: 'KP', color: '#059669', soft: '#d1fae5' },
  SP: { label: 'Sukan & Permainan', short: 'SP', color: '#d97706', soft: '#fef3c7' },
  RS: { label: 'Rumah Sukan', short: 'RS', color: '#db2777', soft: '#fce7f3' },
};

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Pentadbir',
  pk: 'PK Kokurikulum',
  teacher: 'Guru Penasihat',
};

export const STATUS_LABEL: Record<ReportStatus, string> = {
  draf: 'Draf',
  dihantar: 'Dihantar',
  disahkan: 'Disahkan',
};

export const PROGRAM_TYPE_LABEL: Record<ProgramType, string> = {
  kejohanan: 'Kejohanan',
  pertandingan: 'Pertandingan',
  program: 'Program',
  lain: 'Lain-lain',
};

export const PROGRAM_LEVELS: readonly ProgramLevel[] = [
  'sekolah', 'zon', 'daerah', 'bahagian', 'negeri', 'kebangsaan', 'antarabangsa',
];
export const PROGRAM_LEVEL_LABEL: Record<ProgramLevel, string> = {
  sekolah: 'Sekolah', zon: 'Zon', daerah: 'Daerah', bahagian: 'Bahagian',
  negeri: 'Negeri', kebangsaan: 'Kebangsaan', antarabangsa: 'Antarabangsa',
};

export const PLACEMENTS: readonly Placement[] = ['johan', 'naib_johan', 'ketiga', 'keempat', 'kelima', 'penyertaan'];
export const PLACEMENT_LABEL: Record<Placement, string> = {
  johan: 'Johan', naib_johan: 'Naib Johan', ketiga: 'Ketiga',
  keempat: 'Keempat', kelima: 'Kelima', penyertaan: 'Penyertaan',
};

export function gradeLabel(level: SchoolLevel, grade: number): string {
  if (grade === 0) return 'Peralihan';
  return `${level === 'rendah' ? 'Darjah' : 'Tingkatan'} ${grade}`;
}

export const MAX_GRADE: Record<SchoolLevel, number> = { rendah: 6, menengah: 6 };

// Suggestions only — forms accept free text so a school can follow its own
// state/district guideline without waiting for a software update.
export const CIVIC_SUGGESTIONS = [
  'KASIH SAYANG',
  'HORMAT-MENGHORMATI',
  'BERTANGGUNGJAWAB',
  'KEGEMBIRAAN',
  'HORMAT-MENGHORMATI : KEBUDAYAAN',
  'BERTANGGUNGJAWAB : KENEGARAAN',
  'KASIH SAYANG : KEKELUARGAAN',
  'KEGEMBIRAAN : SOSIAL',
];

export const KBAT_SUGGESTIONS = [
  'MENGAPLIKASI',
  'MENGANALISIS',
  'MENILAI',
  'MENCIPTA',
  'MENYELESAIKAN MASALAH',
  'MEMBUAT KEPUTUSAN',
  'PEMIKIRAN KRITIS',
  'PEMIKIRAN KREATIF',
];

export const PIKEBM_SUGGESTIONS = ['TIADA SISIPAN', 'BINA KATA', 'BINA AYAT', 'KOSA KATA', 'PERIBAHASA', 'PENULISAN'];

export const POSITION_SUGGESTIONS = [
  'PENGERUSI', 'NAIB PENGERUSI', 'SETIAUSAHA', 'PENOLONG SETIAUSAHA', 'BENDAHARI',
  'KETUA', 'PENOLONG KETUA', 'KAPTEN', 'NAIB KAPTEN', 'AHLI JAWATANKUASA', 'AHLI',
];

/** Lower = more senior. Used to order the carta organisasi. */
export function positionRank(position: string): number {
  const p = position.trim().toUpperCase();
  if (p === '' || p === 'AHLI') return 99;
  const idx = POSITION_SUGGESTIONS.indexOf(p);
  return idx === -1 ? 50 : idx + 1;
}

export const FIELD_LIMITS = {
  objective: 150,
  activity: 75,
  maxActivities: 5,
  reflection: 600,
  meetingPhotos: 2,
  programPhotos: 8,
  programSummary: 1200,
} as const;
