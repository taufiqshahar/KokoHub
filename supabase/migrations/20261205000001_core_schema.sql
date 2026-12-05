-- KokoHub — core multi-tenant schema
-- Tenant = school. Every tenant-owned row carries school_id, and child tables
-- reference parents through composite (school_id, id) foreign keys so a row can
-- never point at another school's data, even if application code is buggy.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.school_level   as enum ('rendah', 'menengah');
create type public.member_role    as enum ('admin', 'pk', 'teacher');
-- PBB = Badan Beruniform, KP = Kelab & Persatuan, SP = Sukan & Permainan, RS = Rumah Sukan
create type public.component      as enum ('PBB', 'KP', 'SP', 'RS');
create type public.student_status as enum ('aktif', 'pindah', 'tamat');
create type public.report_status  as enum ('draf', 'dihantar', 'disahkan');
create type public.program_type   as enum ('kejohanan', 'pertandingan', 'program', 'lain');
create type public.program_level  as enum ('sekolah', 'zon', 'daerah', 'bahagian', 'negeri', 'kebangsaan', 'antarabangsa');
create type public.placement      as enum ('johan', 'naib_johan', 'ketiga', 'keempat', 'kelima', 'penyertaan');
create type public.team_kind      as enum ('individu', 'berkumpulan');

-- Private schema for helpers: not exposed through the Data API.
create schema if not exists app;

-- ---------------------------------------------------------------------------
-- Generic updated_at trigger
-- ---------------------------------------------------------------------------
create function app.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Schools (tenants)
-- ---------------------------------------------------------------------------
create table public.schools (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(btrim(name)) between 3 and 120),
  code            text check (code ~ '^[A-Z]{3}[0-9]{4}$'),            -- kod sekolah KPM, e.g. TEA1234
  level           public.school_level not null,
  address         text check (char_length(address) <= 300),
  state           text check (char_length(state) <= 60),
  current_year    smallint not null check (current_year between 2020 and 2100),
  system_name     text not null default 'KokoHub' check (char_length(system_name) <= 40),
  logo_path       text,
  low_attendance_threshold smallint not null default 50 check (low_attendance_threshold between 0 and 100),
  plan            text not null default 'trial' check (plan in ('trial', 'basic', 'pro', 'ppd')),
  plan_expires_at timestamptz default (now() + interval '30 days'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index schools_code_key on public.schools (code) where code is not null;
create trigger schools_touch before update on public.schools
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Teachers (guru) — a teacher may or may not have a login yet (invite by email)
-- ---------------------------------------------------------------------------
create table public.teachers (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references public.schools (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 2 and 120),
  email      text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone      text check (char_length(phone) <= 20),
  title      text check (char_length(title) <= 80),            -- jawatan, e.g. "Guru Penasihat Pengakap"
  user_id    uuid,                                              -- auth.users.id once claimed
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_id, id)
);
create unique index teachers_email_key on public.teachers (school_id, lower(email)) where email is not null;
create unique index teachers_user_key  on public.teachers (school_id, user_id) where user_id is not null;

-- ---------------------------------------------------------------------------
-- Membership / RBAC — who can log into which school, with what role
-- ---------------------------------------------------------------------------
create table public.school_members (
  school_id  uuid not null references public.schools (id) on delete cascade,
  user_id    uuid not null,
  role       public.member_role not null default 'teacher',
  teacher_id uuid,
  created_at timestamptz not null default now(),
  primary key (school_id, user_id),
  foreign key (school_id, teacher_id) references public.teachers (school_id, id) on delete set null (teacher_id)
);
create index school_members_user_idx on public.school_members (user_id);

-- ---------------------------------------------------------------------------
-- Units (unit kokurikulum)
-- ---------------------------------------------------------------------------
create table public.units (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references public.schools (id) on delete cascade,
  component   public.component not null,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  max_members smallint not null default 0 check (max_members >= 0),   -- 0 = tiada had
  registration_open boolean not null default true,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (school_id, id),
  unique (school_id, component, id)
);
create unique index units_name_key on public.units (school_id, component, upper(btrim(name)));

create table public.unit_advisors (
  school_id  uuid not null,
  unit_id    uuid not null,
  teacher_id uuid not null,
  year       smallint not null check (year between 2020 and 2100),
  primary key (unit_id, teacher_id, year),
  foreign key (school_id, unit_id)    references public.units (school_id, id) on delete cascade,
  foreign key (school_id, teacher_id) references public.teachers (school_id, id) on delete cascade
);
create index unit_advisors_teacher_idx on public.unit_advisors (teacher_id);

-- ---------------------------------------------------------------------------
-- Students (murid). Identity numbers live in a separate admin-only table (PDPA).
-- ---------------------------------------------------------------------------
create table public.students (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references public.schools (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 2 and 120),
  gender     char(1) check (gender in ('L', 'P')),
  grade      smallint not null check (grade between 0 and 6),        -- 0 = Peralihan
  class_name text not null check (char_length(btrim(class_name)) between 1 and 40),
  status     public.student_status not null default 'aktif',
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, id)
);
create index students_school_class_idx on public.students (school_id, class_name);
create index students_name_idx on public.students (school_id, upper(name));
create trigger students_touch before update on public.students
  for each row execute function app.touch_updated_at();

create table public.student_identities (
  student_id uuid primary key,
  school_id  uuid not null,
  ic_no      text not null check (ic_no ~ '^[0-9]{12}$'),
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade,
  unique (school_id, ic_no)
);

-- One unit per component per year per student (e.g. one Badan Beruniform).
create table public.memberships (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null,
  year          smallint not null check (year between 2020 and 2100),
  student_id    uuid not null,
  unit_id       uuid not null,
  component     public.component not null,
  position      text not null default 'Ahli' check (char_length(position) <= 60),
  position_rank smallint not null default 99 check (position_rank between 1 and 99),
  created_at    timestamptz not null default now(),
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade,
  -- composite FK guarantees component matches the unit's component
  foreign key (school_id, component, unit_id) references public.units (school_id, component, id) on delete cascade,
  unique (student_id, year, component)
);
create index memberships_unit_idx on public.memberships (unit_id, year);

-- ---------------------------------------------------------------------------
-- Weekly meeting reports (Laporan Perjumpaan)
-- ---------------------------------------------------------------------------
create table public.meetings (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null,
  year              smallint not null check (year between 2020 and 2100),
  unit_id           uuid not null,
  meeting_no        smallint not null check (meeting_no between 1 and 60),
  date              date not null,
  start_time        time,
  end_time          time,
  venue             text check (char_length(venue) <= 120),
  civic_element     text check (char_length(civic_element) <= 120),
  kbat_element      text check (char_length(kbat_element) <= 120),
  pikebm            text check (char_length(pikebm) <= 120),
  objective         text not null check (char_length(btrim(objective)) between 3 and 150),
  activities        text[] not null default '{}' check (cardinality(activities) <= 5),
  reflection        text not null check (char_length(btrim(reflection)) between 3 and 600),
  prepared_by_name  text not null check (char_length(prepared_by_name) <= 120),
  prepared_by_title text not null check (char_length(prepared_by_title) <= 80),
  verified_by_name  text check (char_length(verified_by_name) <= 120),
  verified_by_title text check (char_length(verified_by_title) <= 80),
  photos            text[] not null default '{}' check (cardinality(photos) <= 2),
  status            public.report_status not null default 'dihantar',
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (end_time is null or start_time is null or end_time > start_time),
  unique (school_id, id),
  unique (unit_id, year, meeting_no),
  foreign key (school_id, unit_id) references public.units (school_id, id) on delete cascade
);
create index meetings_school_year_idx on public.meetings (school_id, year, date desc);
create trigger meetings_touch before update on public.meetings
  for each row execute function app.touch_updated_at();

create table public.meeting_teachers (
  school_id  uuid not null,
  meeting_id uuid not null,
  teacher_id uuid not null,
  primary key (meeting_id, teacher_id),
  foreign key (school_id, meeting_id) references public.meetings (school_id, id) on delete cascade,
  foreign key (school_id, teacher_id) references public.teachers (school_id, id) on delete cascade
);

create table public.attendance (
  school_id  uuid not null,
  meeting_id uuid not null,
  student_id uuid not null,
  present    boolean not null,
  primary key (meeting_id, student_id),
  foreign key (school_id, meeting_id) references public.meetings (school_id, id) on delete cascade,
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade
);
create index attendance_student_idx on public.attendance (student_id);

-- ---------------------------------------------------------------------------
-- Programmes / competitions (OPR — One Page Report)
-- ---------------------------------------------------------------------------
create table public.programs (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references public.schools (id) on delete cascade,
  year              smallint not null check (year between 2020 and 2100),
  type              public.program_type not null,
  name              text not null check (char_length(btrim(name)) between 3 and 150),
  level             public.program_level not null,
  pajsk_tier        smallint check (pajsk_tier between 1 and 10),     -- Tahap Pelibatan (PAJSK)
  start_date        date not null,
  end_date          date,
  start_time        time,
  end_time          time,
  venue             text not null check (char_length(btrim(venue)) between 2 and 150),
  organizer         text check (char_length(organizer) <= 150),
  component         public.component,
  unit_id           uuid,
  summary           text check (char_length(summary) <= 1200),
  prepared_by_name  text not null check (char_length(prepared_by_name) <= 120),
  prepared_by_title text check (char_length(prepared_by_title) <= 80),
  photos            text[] not null default '{}' check (cardinality(photos) <= 8),
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  unique (school_id, id),
  foreign key (school_id, unit_id) references public.units (school_id, id) on delete set null (unit_id)
);
create index programs_school_year_idx on public.programs (school_id, year, start_date desc);
create trigger programs_touch before update on public.programs
  for each row execute function app.touch_updated_at();

create table public.program_teachers (
  school_id  uuid not null,
  program_id uuid not null,
  teacher_id uuid not null,
  primary key (program_id, teacher_id),
  foreign key (school_id, program_id) references public.programs (school_id, id) on delete cascade,
  foreign key (school_id, teacher_id) references public.teachers (school_id, id) on delete cascade
);

create table public.program_participants (
  school_id  uuid not null,
  program_id uuid not null,
  student_id uuid not null,
  primary key (program_id, student_id),
  foreign key (school_id, program_id) references public.programs (school_id, id) on delete cascade,
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade
);
create index program_participants_student_idx on public.program_participants (student_id);

create table public.achievements (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null,
  program_id uuid not null,
  placement  public.placement not null,
  kind       public.team_kind not null,
  category   text check (char_length(category) <= 80),   -- e.g. "Bawah 15 Tahun"
  event      text check (char_length(event) <= 80),      -- e.g. "Catur Individu"
  sort       smallint not null default 0,
  unique (school_id, id),
  foreign key (school_id, program_id) references public.programs (school_id, id) on delete cascade
);

create table public.achievement_students (
  school_id      uuid not null,
  achievement_id uuid not null,
  student_id     uuid not null,
  primary key (achievement_id, student_id),
  foreign key (school_id, achievement_id) references public.achievements (school_id, id) on delete cascade,
  foreign key (school_id, student_id)     references public.students (school_id, id) on delete cascade
);
create index achievement_students_student_idx on public.achievement_students (student_id);

-- ---------------------------------------------------------------------------
-- Audit log — who changed what (accountability the original lacks)
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id         bigint generated always as identity primary key,
  school_id  uuid not null references public.schools (id) on delete cascade,
  actor      uuid,
  action     text not null,           -- INSERT / UPDATE / DELETE
  entity     text not null,           -- table name
  entity_id  uuid,
  at         timestamptz not null default now()
);
create index audit_log_school_idx on public.audit_log (school_id, at desc);
