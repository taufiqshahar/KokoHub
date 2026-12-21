import { describe, expect, it } from 'vitest';
import { AppError, toAppError } from './repo';

const pg = (code: string, message: string) => ({ code, message, details: null, hint: null });

describe('toAppError', () => {
  it('keeps AppError as is', () => {
    const e = new AppError('x', 'y');
    expect(toAppError(e)).toBe(e);
  });

  it('hides raw English check-constraint messages', () => {
    const e = toAppError(pg('23514', 'new row for relation "meetings" violates check constraint "meetings_objective_check"'));
    expect(e.code).toBe('23514');
    expect(e.message).not.toMatch(/violates|meetings_objective/);
    expect(e.message).toMatch(/tidak sah/);
  });

  it('passes our own Malay check_violation messages through', () => {
    const msg = 'Had 3 sekolah bagi setiap akaun telah dicapai.';
    expect(toAppError(pg('23514', msg)).message).toBe(msg);
  });

  it.each([
    ['23502', 'null value in column "name" of relation "students" violates not-null constraint', /wajib/],
    ['22001', 'value too long for type character varying(40)', /terlalu panjang/],
    ['23505', 'duplicate key value violates unique constraint "meetings_unit_id_year_meeting_no_key"', /Nombor perjumpaan/],
    ['23505', 'duplicate key value violates unique constraint "student_identities_school_id_ic_no_key"', /No\. KP/],
    ['42501', 'new row violates row-level security policy for table "units"', /kebenaran/],
    ['23503', 'insert or update on table "x" violates foreign key constraint', /rujukan/],
  ])('maps %s to Malay', (code, message, want) => {
    const e = toAppError(pg(code, message));
    expect(e.code).toBe(code);
    expect(e.message).toMatch(want);
  });

  it('maps network failures', () => {
    expect(toAppError(new TypeError('Failed to fetch')).code).toBe('network');
  });

  it('maps a subscription lapse to its own code', () => {
    expect(toAppError(pg('KH402', 'Langganan tamat.')).code).toBe('subscription');
  });
});
