# KokoHub

Sistem pengurusan dan pelaporan kokurikulum sekolah. Ia SaaS berbilang sekolah yang dibina atas Supabase dan React.

Fungsi teras:
- Laporan perjumpaan unit dengan kehadiran dan PDF A4.
- OPR program dan pencapaian.
- Dashboard pemantauan.
- Profil unit dan profil murid.
- Import murid dari IDME/Excel.
- Laporan Tahunan Unit (ulasan guru penasihat, pengesahan PK, cetak satu atau semua unit) dan Kad Keahlian murid.
- Sijil penyertaan & pencapaian dengan kod QR pengesahan awam (`#/sahkan/<token>`): dijana sekali per OPR, nombor siri `SJL-tahun-0001`, boleh dibatalkan & dijana semula. Penjana QR ditulis sendiri (tiada kebergantungan runtime; `jsqr` hanya untuk ujian).
- Markah PAJSK kokurikulum ikut **Garis Panduan PAJSK Sekolah Menengah KPM** (lihat [docs/PAJSK.md](docs/PAJSK.md)): jawatan (Jadual 3–6, ahli aktif 4 / berdaftar 2), penglibatan I/II/III per murid dalam OPR, kehadiran 3.33 setiap perjumpaan (40 pada ke-12) dan pencapaian dikira automatik; guru penasihat menilai komitmen & khidmat sumbangan; PK merekod ekstra kurikulum. Purata 2 komponen terbaik ÷ 110 × 100 + ekstra (maks. 10) → gred A–E/TL, slip A4 (2 murid sehelai), **peluang naik gred** (murid dalam 5 markah daripada gred seterusnya dan satu tindakan yang mencukupi; Pro), eksport rumusan CSV dan **eksport SPPB** (satu baris bagi setiap murid × tab SPPB, ikut susunan medan borang SPPB Modul PAJSK, untuk guru mengisi markah ke sistem KPM). Jadual markah ialah **rubrik per sekolah per tahun** yang mesti disahkan PK.
- Pelan Asas dan **Pelan Pro**: semua pelan boleh mengira, menilai dan mengeksport markah PAJSK; pengesahan rubrik dan slip tanpa tanda DRAF memerlukan Pro (atau tempoh percubaan). Dikuatkuasakan dalam pangkalan data (`app.pajsk_official_allowed`).
- **Laporan PAJSK bulanan melalui e-mel** kepada pentadbir dan PK, contohnya "12 murid boleh naik gred dengan satu tindakan". Dalam Pelan Pro, setiap guru penasihat juga menerima senarai murid unitnya sendiri dengan tindakan yang perlu diambil. Mulai bulan kedua, e-mel menunjukkan berapa murid telah naik gred sejak laporan lepas. Ia menggunakan enjin PAJSK yang sama dan boleh dimatikan di Tetapan.
- **Laporan Kemajuan PAJSK** (A4, staf, semua pelan): murid yang naik gred sepanjang tahun, taburan gred setiap bulan berbanding sekarang, dan unit paling aktif. Dibina daripada gambaran bulanan yang disimpan bersama e-mel. Untuk mesyuarat PK pada November, sebelum belanjawan dan pembaharuan langganan.
- Naik tahun dan arkib.

Analisis reka bentuk, perbandingan dengan sistem asal dan pelan fasa 2: [`docs/ANALYSIS.md`](docs/ANALYSIS.md).
Pengebilan (langganan, Billplz, sebut harga LO, konsol operator): [`docs/BILLING.md`](docs/BILLING.md).

## Mula pantas (mod demo, tanpa pelayan)

```bash
npm install
npm run dev
```

Buka http://localhost:5173. Tanpa pemboleh ubah persekitaran, aplikasi berjalan dalam **mod demo**:
- Data contoh sekolah rekaan disimpan dalam `localStorage`.
- Log masuk sebagai Setiausaha atau Guru Penasihat untuk melihat beza peranan.
- Tetapan → "Tetapkan semula data demo" memulihkan data asal.

Walaupun Supabase sudah dikonfigurasi, tambah `?demo` pada URL (cth. `https://app.anda.my/?demo`) untuk paksa mod demo. Ini berguna untuk demo jualan dan latihan.

## Persediaan Supabase (produksi)

1. Cipta projek di https://supabase.com. Untuk Malaysia, pilih rantau **Singapore**.
2. Jalankan migrasi mengikut urutan. Gunakan Supabase CLI (`supabase db push`) atau tampal setiap fail dalam SQL Editor:
   ```
   supabase/migrations/20261205000001_core_schema.sql
   supabase/migrations/20261205000002_security.sql
   supabase/migrations/20261205000003_rpc.sql
   supabase/migrations/20261205000004_storage.sql
   supabase/migrations/20261206000000_harden_schools.sql
   supabase/migrations/20261206000001_billing.sql
   supabase/migrations/20261206000002_billing_notifications.sql
   supabase/migrations/20261207000000_unit_annual_reviews.sql
   supabase/migrations/20261208000000_certificates.sql
   supabase/migrations/20261209000000_pajsk.sql
   supabase/migrations/20261210000000_pajsk_kpm.sql
   supabase/migrations/20261211000000_pajsk_digest.sql
   supabase/migrations/20261212000000_pajsk_digest_advisors.sql
   supabase/migrations/20261213000000_pajsk_digest_progress.sql
   supabase/migrations/20261214000000_pajsk_progress_report.sql
   supabase/migrations/20261215000000_pajsk_snapshot_always.sql
   supabase/migrations/20261216000000_rls_performance.sql
   supabase/migrations/20261217000000_media_access.sql
   ```
3. Konfigurasi di **Authentication**:
   - **URL Configuration**:
     - Tetapkan *Site URL* kepada domain aplikasi.
     - Tambah domain yang sama dalam *Redirect URLs*.
   - **Providers → Google**: aktifkan (untuk akaun DELIMa). Perlukan OAuth Client ID daripada Google Cloud Console.
   - **Providers → Email**: aktifkan untuk log masuk pautan e-mel (magic link).
4. Salin `.env.example` ke `.env.local` dan isi:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon / publishable key>
   ```
   Kunci anon selamat didedahkan kepada pelayar kerana semua akses dikawal oleh RLS. **Jangan** sekali-kali letak kunci `service_role` di frontend.
5. Pilihan (disyorkan untuk >1 GB gambar): simpan gambar di Cloudflare R2 dengan Worker `kokohub-media` dan tetapkan `VITE_MEDIA_URL`. Lihat [`docs/MEDIA.md`](docs/MEDIA.md).
   Tanpa Supabase (Neon + Worker log masuk `kokohub-auth`): tetapkan `VITE_DB_REST_URL` dan `VITE_AUTH_URL`. Lihat [`docs/AUTH.md`](docs/AUTH.md).
   Pelancaran ke staging dan production (Cloudflare + Neon, migrasi, ujian asap, rollback): [`docs/STAGING.md`](docs/STAGING.md).
6. Untuk menerima bayaran dan menghantar e-mel peringatan, ikut [`docs/BILLING.md`](docs/BILLING.md): Billplz, Resend, pg_cron dan butiran penjual.
7. `npm run build`. Folder `dist/` ialah laman statik. Hos yang disyorkan ialah Cloudflare (`wrangler.jsonc`, percuma), yang menggunakan header keselamatan dalam `dist/_headers`. Netlify juga membaca fail ini. Di hos lain, seperti Vercel atau Firebase, salin header itu ke dalam konfigurasi hos tersebut.

### Aliran pengguna

1. Pengguna pertama log masuk, kemudian **Daftar sekolah** dan menjadi Setiausaha (`admin`).
2. Admin import murid (Urus Murid & Guru → Import).
3. Admin tambah guru dengan e-mel dan tetapkan peranan.
4. Admin lantik guru penasihat dalam Profil Unit.
5. Guru log masuk dengan e-mel yang sama. Akaun dipautkan secara automatik (`accept_invites`).

## Peranan dan akses

| Peranan | Boleh |
|---------|-------|
| `admin` (Setiausaha) | Semua, termasuk tetapan, naik tahun dan urus peranan |
| `pk` (PK Kokurikulum) | Semua data sekolah, sahkan laporan, urus murid. Tidak boleh urus peranan atau tetapan. |
| `teacher` | Lihat data sekolah (tanpa No. KP). Isi atau ubah laporan dan OPR hanya bagi **unit yang dinasihati**. |

Semua peraturan dikuatkuasa di pangkalan data (Row Level Security), bukan hanya di UI.

## Skrip

| Arahan | Fungsi |
|--------|--------|
| `npm run dev` | Pelayan pembangunan |
| `npm run build` | Semakan jenis + build produksi |
| `npm run typecheck` | Semakan jenis TypeScript (aplikasi dan tiga Worker) |
| `npm test` | Ujian unit domain (Vitest) |
| `npm run test:db` | Ujian RLS/RPC/pengebilan/laporan tahunan terhadap Postgres sementara. Perlukan `postgres`, `initdb` dan `psql` dalam PATH. |
| `npm run bench:db` | Ujian beban: 100 sekolah × 1,000 murid (4.8 juta rekod kehadiran, ~1 GB). Gagal jika mana-mana pertanyaan satu sekolah melebihi 500 ms. Jalankan selepas mengubah polisi RLS, view atau indeks. |
| `npm run test:api` | Ujian integrasi: `PostgrestRepo`, Worker gambar dan Worker log masuk (pautan e-mel → JWT → RLS, keselamatan, pindah pengguna dari Supabase) terhadap **PostgREST sebenar** (pelayan yang sama digunakan Supabase) di atas Postgres sementara, dengan JWT sebenar. Perlukan binari `postgrest` dalam PATH atau `POSTGREST_BIN`. `bash supabase/tests/api.sh serve` membiarkan pelayan hidup untuk nyahpepijat. |
| `npm run test:backup` | Ujian kendiri skrip backup: dump → restore → banding manifest, dan pastikan bilangan salah, checksum salah, data rosak dan definisi diubah **ditolak**. Turut menguji penyulitan `age` jika dipasang. |
| `npm run test:migrate` | Ujian kendiri runner migrasi `scripts/db/migrate.sh`. Ia menguji skema yang sama dengan ujian, larian semula, fail baharu, fail diubah (**ditolak**), fail gagal (dibatalkan sepenuhnya), dua runner serentak, baseline dan jadual sibuk (`lock_timeout`). |
| `npm run test:deploy` | Ujian kendiri hosting dan ujian asap selepas pelancaran. Aplikasi dihidangkan oleh runtime Cloudflare (`wrangler dev`, tanpa akaun) dengan `_headers` sebenar. Pelancaran yang betul mesti lulus. Pangkalan data yang bocor dan binaan yang salah mesti **ditolak**. |
| `npm run e2e` | Suite E2E Playwright (8 aliran, mod demo): bina, `vite preview`, jalankan semua. `npm run e2e -- pajsk` untuk satu sahaja. Kali pertama: `npx playwright install chromium`. |
| `npm run test:functions` | Ujian Edge Functions pembayaran & e-mel (Deno, dimuat turun automatik melalui `npx`) |

## Struktur

```
src/
  domain/   logik tulen: jenis, format, statistik, parser import, validasi (+ ujian)
  data/     antara muka Repo + PostgrestRepo (+ penyesuai auth/media) + DemoRepo + data benih demo
  pages/    skrin aplikasi
  print/    templat cetak A4 (PDF melalui "Simpan sebagai PDF")
  ui/       kit komponen, ikon, carta SVG, layout
  lib/      router hash, pemprosesan imej, CSV
supabase/
  migrations/  skema, RLS, RPC, storan, pengebilan
  functions/   Edge Functions: Billplz (checkout, webhook), e-mel (billing-notify) + ujian Deno
  bench/       ujian beban 100 sekolah (npm run bench:db)
  platform/    pengganti platform Supabase untuk Neon/CI (peranan, auth.uid) + jadual Better Auth. Jangan dijalankan pada Supabase
  tests/       ujian SQL: RLS, pengebilan, e-mel, laporan tahunan, sijil, PAJSK, prestasi RLS, akses gambar
workers/
  notify/      Cloudflare Worker: peringatan, laporan PAJSK bulanan, outbox e-mel (docs/WORKERS.md)
  media/       Cloudflare Worker: gambar dalam R2 dengan URL bertandatangan (docs/MEDIA.md)
  auth/        Cloudflare Worker: log masuk Better Auth (pautan e-mel, Google), JWT untuk RLS (docs/AUTH.md)
e2e/           ujian E2E Playwright (npm run e2e)
scripts/
  backup/      backup harian: dump, semakan restore, ujian kendiri (docs/BACKUP.md)
  auth/        pindah pengguna dari Supabase Auth dengan ID yang sama (docs/AUTH.md)
  db/          runner migrasi: ledger, checksum, kunci, --status/--baseline (docs/STAGING.md)
  deploy/      ujian asap selepas pelancaran + ujian kendirinya
  build/       header keselamatan (CSP) yang ditulis ke dist/_headers semasa build
wrangler.jsonc  hosting aplikasi di Cloudflare (static assets), production + staging
.github/workflows/
  ci.yml       semakan automatik setiap push (lihat di bawah)
  backup.yml   backup harian tersulit ke Cloudflare R2
  deploy.yml   staging automatik selepas CI lulus di main; production dengan tangan + kelulusan (docs/STAGING.md)
```

## CI

`.github/workflows/ci.yml` berjalan pada setiap push dan pull request. Enam kerja berjalan serentak:

| Kerja | Menyemak |
|---|---|
| app | typecheck (aplikasi dan tiga Worker), ujian unit, build, bundle `wrangler --dry-run` bagi ketiga-tiga Worker (production dan staging), `test:deploy` |
| database | semua ujian SQL (RLS, RPC, pengebilan, PAJSK, akses gambar), `test:backup` dan `test:migrate` |
| api | `test:api` terhadap PostgREST v13 (imej Docker dipin dengan digest), termasuk aliran log masuk penuh |
| functions | ujian Edge Function (Deno) |
| e2e | 8 suite Playwright dalam mod demo, di bawah header keselamatan (CSP) production. Jika gagal, tangkapan skrin dimuat naik sebagai artifact |
| bench | ujian beban 100 sekolah, setiap Isnin dan atas permintaan (**Run workflow → bench**) |

Untuk menghalang kod yang gagal daripada digabungkan, hidupkan **Settings → Branches → Branch protection** pada `main` dengan *Require status checks to pass*.

## Prestasi pada skala

Diukur dengan `npm run bench:db` (100 sekolah × 1,000 murid, sebagai pengguna terikat RLS):

| Pertanyaan satu sekolah | Sebelum `rls_performance` | Selepas |
|---|---|---|
| Ringkasan kehadiran | 11–16 s | ~30 ms |
| Senarai perjumpaan | 10–15 s | ~20 ms |
| Keahlian, murid, unit, penasihat | 35–180 ms | < 2 ms |

Peraturan untuk polisi baharu (dikuatkuasakan oleh `supabase/tests/67_rls_performance_test.sql`):

- **Jangan guna `for all`.** Ia turut terpakai pada SELECT dan digabung dengan OR, jadi semakan tulis berjalan untuk setiap baris yang dibaca. Tulis polisi `insert`, `update` dan `delete` secara berasingan.
- **Polisi SELECT guna set, bukan fungsi setiap baris:** `school_id in (select app.my_school_ids())` (staf: `app.my_staff_school_ids()`). Fungsi tanpa argumen dibalut `(select ...)`.
- **Setiap jadual dengan `school_id` perlu indeks yang bermula dengan `school_id`.**

## Nota keselamatan

- No. KP disimpan dalam jadual `student_identities`, yang hanya boleh dibaca oleh staf (`admin`/`pk`).
- Gambar disimpan dalam bucket peribadi (`school-media` di Supabase, atau R2 melalui `kokohub-media` jika `VITE_MEDIA_URL` ditetapkan) dan hanya boleh diakses dengan URL bertandatangan yang tamat tempoh. Ahli sekolah lain tidak boleh membacanya. Jenis fail disemak dari bait sebenar. Lihat [docs/MEDIA.md](docs/MEDIA.md).
- Log masuk tanpa kata laluan (pautan e-mel sekali guna, Google). Dengan `kokohub-auth`: sesi dalam cookie `HttpOnly`, JWT 15 minit dalam memori, semakan CSRF/CORS/open-redirect dan had cubaan diuji. Lihat [docs/AUTH.md](docs/AUTH.md).
- Aplikasi dihidangkan dengan Content-Security-Policy yang ketat (`script-src 'self'`, tiada skrip sebaris, hanya pelayan persekitaran itu dalam `connect-src`, tidak boleh dibenamkan), HSTS dan `nosniff`. Polisi dijana daripada tetapan build, dan diuji oleh semua suite E2E. Lihat [docs/STAGING.md](docs/STAGING.md).
- Setiap perubahan pada jadual utama direkodkan dalam `audit_log`.
- Sistem menghalang sekolah daripada kehilangan admin terakhir.
- Pangkalan data dibackup setiap hari, disulitkan dengan kunci awam `age`, ke Cloudflare R2. Setiap backup dipulihkan dan disemak sebelum dimuat naik. Kunci peribadi disimpan di luar talian. Lihat [docs/BACKUP.md](docs/BACKUP.md).
