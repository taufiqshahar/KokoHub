// Form validation mirroring the database CHECK constraints, so users get
// precise Malay messages before a round-trip, and the DB remains the final guard.

import type { MeetingInput, ProgramInput } from './types';
import { FIELD_LIMITS } from './constants';
import { parseISODate } from './format';

export type Errors<T> = Partial<Record<keyof T | string, string>>;

const blank = (s?: string) => !s || s.trim() === '';

export function validateMeeting(m: MeetingInput, existingNos: readonly number[] = []): Errors<MeetingInput> {
  const e: Errors<MeetingInput> = {};
  if (blank(m.unitId)) e.unitId = 'Pilih unit.';
  if (!Number.isInteger(m.meetingNo) || m.meetingNo < 1 || m.meetingNo > 60) e.meetingNo = 'Kali perjumpaan 1–60.';
  else if (existingNos.includes(m.meetingNo)) e.meetingNo = `Laporan kali ke-${m.meetingNo} sudah wujud bagi unit ini.`;
  if (!parseISODate(m.date)) e.date = 'Tarikh tidak sah.';
  if (m.startTime && m.endTime && m.endTime <= m.startTime) e.endTime = 'Masa tamat mesti selepas masa mula.';
  if (blank(m.objective) || m.objective.trim().length < 3) e.objective = 'Aktiviti utama / objektif wajib diisi.';
  else if (m.objective.length > FIELD_LIMITS.objective) e.objective = `Maksimum ${FIELD_LIMITS.objective} aksara.`;
  m.activities.forEach((a, i) => {
    if (a.length > FIELD_LIMITS.activity) e[`activities.${i}`] = `Maksimum ${FIELD_LIMITS.activity} aksara.`;
  });
  if (m.activities.filter((a) => a.trim()).length === 0) e.activities = 'Isi sekurang-kurangnya satu aktiviti.';
  if (blank(m.reflection) || m.reflection.trim().length < 3) e.reflection = 'Refleksi / rumusan wajib diisi.';
  else if (m.reflection.length > FIELD_LIMITS.reflection) e.reflection = `Maksimum ${FIELD_LIMITS.reflection} aksara.`;
  if (blank(m.preparedByName)) e.preparedByName = 'Nama penyedia wajib.';
  if (blank(m.preparedByTitle)) e.preparedByTitle = 'Jawatan penyedia wajib.';
  if (m.status !== 'draf' && blank(m.verifiedByName)) e.verifiedByName = 'Nama penyemak wajib sebelum dihantar.';
  if (m.photos.length > FIELD_LIMITS.meetingPhotos) e.photos = `Maksimum ${FIELD_LIMITS.meetingPhotos} gambar.`;
  if (m.status !== 'draf' && m.attendance.length === 0) e.attendance = 'Tiada ahli untuk ditanda kehadiran.';
  return e;
}

export function validateProgram(p: ProgramInput): Errors<ProgramInput> {
  const e: Errors<ProgramInput> = {};
  if (blank(p.name) || p.name.trim().length < 3) e.name = 'Nama program wajib diisi.';
  if (!parseISODate(p.startDate)) e.startDate = 'Tarikh mula tidak sah.';
  if (p.endDate && !parseISODate(p.endDate)) e.endDate = 'Tarikh tamat tidak sah.';
  else if (p.endDate && p.endDate < p.startDate) e.endDate = 'Tarikh tamat sebelum tarikh mula.';
  if (p.startTime && p.endTime && (!p.endDate || p.endDate === p.startDate) && p.endTime <= p.startTime) {
    e.endTime = 'Masa tamat mesti selepas masa mula.';
  }
  if (blank(p.venue)) e.venue = 'Tempat wajib diisi.';
  if (blank(p.preparedByName)) e.preparedByName = 'Nama penyedia wajib.';
  if (p.photos.length > FIELD_LIMITS.programPhotos) e.photos = `Maksimum ${FIELD_LIMITS.programPhotos} gambar.`;
  if ((p.summary ?? '').length > FIELD_LIMITS.programSummary) e.summary = `Maksimum ${FIELD_LIMITS.programSummary} aksara.`;
  p.achievements.forEach((a, i) => {
    if (a.studentIds.length === 0) e[`achievements.${i}`] = 'Pilih sekurang-kurangnya seorang murid.';
    else if (a.kind === 'individu' && a.studentIds.length > 1) e[`achievements.${i}`] = 'Pencapaian individu hanya seorang murid.';
  });
  return e;
}

export const hasErrors = (e: object) => Object.keys(e).length > 0;
