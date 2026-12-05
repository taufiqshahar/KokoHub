// Parses a student table pasted from IDME / Excel / Google Sheets (TSV) or a CSV
// file. Columns are detected by header name, so column order does not matter.

import type { Component, Gender, ImportRow } from './types';
import { normalizeName } from './format';

export type ImportField = 'name' | 'icNo' | 'gender' | 'grade' | 'className' | Component;

export const FIELD_LABEL: Record<ImportField, string> = {
  name: 'Nama Murid',
  icNo: 'No. KP',
  gender: 'Jantina',
  grade: 'Darjah / Tingkatan',
  className: 'Kelas',
  PBB: 'Badan Beruniform',
  KP: 'Kelab & Persatuan',
  SP: 'Sukan & Permainan',
  RS: 'Rumah Sukan',
};

const REQUIRED: readonly ImportField[] = ['name', 'className'];

const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

// Exact (normalised) header synonyms, checked first.
const SYNONYMS: Record<ImportField, string[]> = {
  name: ['NAMA', 'NAMAMURID', 'NAMAPENUH', 'NAMAPELAJAR', 'NAME', 'STUDENTNAME'],
  icNo: ['NOKP', 'NOKADPENGENALAN', 'KADPENGENALAN', 'MYKID', 'NOMYKID', 'IC', 'NOIC', 'MYKAD', 'NOMYKAD'],
  gender: ['JANTINA', 'GENDER', 'SEX'],
  grade: ['TINGKATAN', 'DARJAH', 'DARJAHTINGKATAN', 'TAHUN', 'TING', 'GRADE', 'FORM'],
  className: ['KELAS', 'NAMAKELAS', 'CLASS'],
  PBB: ['BADANBERUNIFORM', 'PASUKANBADANBERUNIFORM', 'UNITBERUNIFORM', 'PBB', 'BERUNIFORM'],
  KP: ['KELABPERSATUAN', 'KELABDANPERSATUAN', 'KELAB', 'PERSATUAN', 'KP'],
  SP: ['SUKANPERMAINAN', 'SUKANDANPERMAINAN', 'SUKAN', 'PERMAINAN', 'SP', 'KELABSUKAN'],
  RS: ['RUMAHSUKAN', 'RUMAH', 'RS', 'HOUSE'],
};

// Fallback keyword rules (substring), in priority order.
const KEYWORDS: Array<[ImportField, RegExp]> = [
  ['RS', /RUMAH/],
  ['PBB', /BERUNIFORM|UNIFORM/],
  ['SP', /SUKAN|PERMAINAN/],
  ['KP', /KELAB|PERSATUAN/],
  ['icNo', /KP$|PENGENALAN|MYKID|MYKAD/],
  ['gender', /JANTINA/],
  ['grade', /TINGKATAN|DARJAH/],
  ['className', /KELAS/],
  ['name', /NAMA/],
];

export function detectDelimiter(headerLine: string): string {
  if (headerLine.includes('\t')) return '\t';
  const semi = (headerLine.match(/;/g) ?? []).length;
  const comma = (headerLine.match(/,/g) ?? []).length;
  return semi > comma ? ';' : ',';
}

/** RFC-4180-ish splitter supporting quoted fields, embedded delimiters and newlines. */
export function splitRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export function detectColumns(header: readonly string[]): Partial<Record<ImportField, number>> {
  const cols: Partial<Record<ImportField, number>> = {};
  const used = new Set<number>();
  const keys = header.map(key);
  // pass 1: exact synonyms
  (Object.keys(SYNONYMS) as ImportField[]).forEach((field) => {
    const idx = keys.findIndex((k, i) => !used.has(i) && SYNONYMS[field].includes(k));
    if (idx !== -1) { cols[field] = idx; used.add(idx); }
  });
  // pass 2: keyword fallback for still-missing fields
  for (const [field, re] of KEYWORDS) {
    if (cols[field] !== undefined) continue;
    const idx = keys.findIndex((k, i) => !used.has(i) && re.test(k));
    if (idx !== -1) { cols[field] = idx; used.add(idx); }
  }
  return cols;
}

export function parseGender(raw: string | undefined, icNo?: string): Gender | undefined {
  const v = (raw ?? '').trim().toUpperCase();
  if (['L', 'LELAKI', 'M', 'MALE'].includes(v)) return 'L';
  if (['P', 'PEREMPUAN', 'F', 'FEMALE'].includes(v)) return 'P';
  if (icNo && /^\d{12}$/.test(icNo)) return Number(icNo[11]) % 2 === 1 ? 'L' : 'P';
  return undefined;
}

export function parseIc(raw: string | undefined): { value?: string; invalid: boolean } {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (digits === '') return { invalid: false };
  return /^\d{12}$/.test(digits) ? { value: digits, invalid: false } : { invalid: true };
}

/** Grade from its own column, else the leading digit of the class name ("4 BESTARI"). */
export function parseGrade(raw: string | undefined, className: string): number | undefined {
  const fromCell = (raw ?? '').match(/\d+/)?.[0];
  if (fromCell !== undefined) return Number(fromCell);
  if (/^\s*PERALIHAN/i.test(raw ?? '') || /^\s*PERALIHAN/i.test(className)) return 0;
  const fromClass = className.match(/^\s*(\d)/)?.[1];
  return fromClass !== undefined ? Number(fromClass) : undefined;
}

export interface ParsedRow {
  line: number; // 1-based line in the pasted text (header = 1)
  row: ImportRow;
  errors: string[];
  warnings: string[];
}

export interface ParseResult {
  header: string[];
  columns: Partial<Record<ImportField, number>>;
  missingRequired: ImportField[];
  rows: ParsedRow[];
  valid: ImportRow[];
  errorCount: number;
  warningCount: number;
}

export function parseStudentTable(text: string, maxGrade = 6): ParseResult {
  const trimmed = text.replace(/^﻿/, '').trim();
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  const table = splitRows(trimmed, detectDelimiter(firstLine));
  const header = (table[0] ?? []).map((h) => h.trim());
  const columns = detectColumns(header);
  const missingRequired = REQUIRED.filter((f) => columns[f] === undefined);

  const cell = (r: string[], f: ImportField) => {
    const idx = columns[f];
    return idx === undefined ? undefined : (r[idx] ?? '').trim();
  };

  const seenIc = new Map<string, number>();
  const seenNameClass = new Map<string, number>();
  const rows: ParsedRow[] = [];

  if (missingRequired.length === 0) {
    table.slice(1).forEach((r, i) => {
      const line = i + 2;
      const errors: string[] = [];
      const warnings: string[] = [];
      const name = normalizeName(cell(r, 'name') ?? '');
      const className = normalizeName(cell(r, 'className') ?? '');
      const ic = parseIc(cell(r, 'icNo'));
      if (ic.invalid) warnings.push('No. KP bukan 12 digit — diabaikan');
      const grade = parseGrade(cell(r, 'grade'), className);

      if (name.length < 2) errors.push('Nama kosong');
      if (!className) errors.push('Kelas kosong');
      if (grade === undefined) errors.push('Darjah/Tingkatan tidak dikenal pasti');
      else if (grade < 0 || grade > maxGrade) errors.push(`Darjah/Tingkatan ${grade} di luar julat`);

      if (ic.value) {
        const prev = seenIc.get(ic.value);
        if (prev) errors.push(`No. KP sama dengan baris ${prev}`);
        else seenIc.set(ic.value, line);
      }
      const nk = `${name}|${className}`;
      const prevName = seenNameClass.get(nk);
      if (prevName) warnings.push(`Nama & kelas sama dengan baris ${prevName}`);
      else seenNameClass.set(nk, line);

      const units: Partial<Record<Component, string>> = {};
      (['PBB', 'KP', 'SP', 'RS'] as const).forEach((c) => {
        const v = normalizeName(cell(r, c) ?? '');
        if (v && v !== '-' && v !== 'TIADA') units[c] = v;
      });

      rows.push({
        line,
        errors,
        warnings,
        row: {
          name,
          className,
          grade: grade ?? 0,
          icNo: ic.value,
          gender: parseGender(cell(r, 'gender'), ic.value),
          units,
        },
      });
    });
  }

  const valid = rows.filter((r) => r.errors.length === 0).map((r) => r.row);
  return {
    header,
    columns,
    missingRequired,
    rows,
    valid,
    errorCount: rows.filter((r) => r.errors.length > 0).length,
    warningCount: rows.filter((r) => r.warnings.length > 0).length,
  };
}

export const IMPORT_TEMPLATE_HEADER = [
  'NAMA MURID', 'NO. KP', 'JANTINA', 'TINGKATAN', 'KELAS',
  'BADAN BERUNIFORM', 'KELAB & PERSATUAN', 'SUKAN & PERMAINAN', 'RUMAH SUKAN',
];
