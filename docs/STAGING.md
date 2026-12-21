# Staging dan pelancaran (`deploy.yml`)

Setiap perubahan yang digabung ke `main` dan lulus CI dilancarkan **automatik ke staging**. Production hanya dilancarkan **dengan tangan**, selepas anda sendiri meluluskannya. Kalau staging rosak, tiada sekolah yang terjejas.

```
PR digabung ke main ─▶ ci (semua ujian) ─lulus─▶ deploy → staging ─▶ anda uji
                                                         │
                     Actions → deploy → Run workflow → production ─▶ anda luluskan ─▶ production
```

Setiap pelancaran ikut urutan yang sama:

| Langkah | Apa berlaku | Jika gagal |
|---|---|---|
| 1. Semak tetapan | Semua pemboleh ubah wujud, URL `https`, hanya dari `main` | Berhenti, tiada apa diubah |
| 2. Migrasi pangkalan data | `scripts/db/migrate.sh --platform`: hanya fail baharu, satu transaksi setiap fail | Fail itu dibatalkan sepenuhnya; Worker dan aplikasi lama terus berjalan |
| 3. Worker | `kokohub-auth`, `kokohub-media`, `kokohub-notify` (kod dan binding sahaja) | Versi lama kekal untuk Worker yang belum dilancar |
| 4. Aplikasi | Bina dengan URL persekitaran itu, kemudian lancarkan `kokohub-app` | Versi lama kekal |
| 5. Ujian asap | `scripts/deploy/smoke.sh`: baca sahaja (lihat di bawah) | Kerja ditanda merah. Lihat log, kemudian rollback jika perlu |

## Peraturan staging

- **Data sintetik sahaja.** Jangan salin data sekolah sebenar ke staging. Ini termasuk nama murid, No. KP dan e-mel guru. Data itu dilindungi PDPA 2010, dan staging diakses oleh lebih ramai orang serta kurang dikawal.
- **Pangkalan data berasingan.** Buat projek Neon kedua untuk staging. Jangan guna *branch* daripada production, kerana branch Neon menyalin semua data production.
- **Sumber berasingan.** Staging guna bucket R2 `kokohub-media-staging` dan queue `kokohub-digests-staging`, jadi gambar ujian tidak bercampur dengan gambar sebenar.
- **Tiada e-mel automatik.** `kokohub-notify-staging` dilancarkan tanpa jadual cron, jadi ia tidak menghantar peringatan kepada sesiapa. Untuk menguji e-mel, jalankannya dari dashboard dengan alamat anda sendiri.
- **Domain sendiri untuk log masuk.** Contohnya `staging.kokohub.my` untuk aplikasi dan `auth-staging.kokohub.my` untuk Worker auth. Jangan bergantung pada `*.workers.dev` untuk log masuk: pelayar mungkin menganggapnya tapak berlainan dan menyekat cookie (docs/AUTH.md, langkah 4). Cookie sesi terikat pada hos tepat, jadi sesi staging dan production tidak bercampur.

## Persediaan (sekali sahaja)

Buat langkah-langkah ini untuk staging dahulu. Kemudian ulang untuk production, dengan nama tanpa `-staging` dan secret yang berlainan. Semuanya boleh dibuat dari pelayar, termasuk di telefon.

### 1. Neon

Buat projek baharu bernama `kokohub-staging` (rantau Singapore), kemudian hidupkan **Data API**. Jangan cipta jadual sendiri: workflow yang menciptanya.

### 2. Cloudflare

| Sumber | Nama (staging) | Di mana |
|---|---|---|
| Bucket R2 | `kokohub-media-staging` | R2 → Create bucket |
| Queue | `kokohub-digests-staging` dan `kokohub-digests-staging-dlq` | Queues → Create |
| Token API | `github-deploy` | My Profile → API Tokens → templat **Edit Cloudflare Workers**. Hadkan kepada akaun KokoHub sahaja. Jika pelancaran ditolak kerana queue atau Hyperdrive, tambah *Queues: Edit* dan *Hyperdrive: Read*. |

### 3. GitHub

Buka **Settings → Environments → New environment**, kemudian buat `staging`. Persekitaran `production` dibuat kemudian, dengan nama yang sama untuk setiap tetapan.

| Nama | Jenis | Contoh / nota |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Secret | token daripada langkah 2 |
| `DATABASE_URL` | Secret | sambungan **pemilik** Neon (`...?sslmode=require`), untuk migrasi |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Workers → Account ID |
| `APP_URL` | Variable | `https://staging.kokohub.my` |
| `AUTH_URL` | Variable | `https://auth-staging.kokohub.my` |
| `DB_REST_URL` | Variable | URL Data API Neon (`.../rest/v1`) |
| `MEDIA_URL` | Variable | `https://media-staging.kokohub.my` (kosong bermaksud tiada gambar) |
| `FUNCTIONS_URL` | Variable | kosong buat masa ini (pembayaran dipindah dalam fasa kemudian) |
| `HYPERDRIVE_ID` | Variable | belum ada: diisi dalam langkah 4 |

Kemudian buka **Actions → deploy → Run workflow → staging**. Migrasi akan mencipta skema, dan kerja itu **berhenti dengan sengaja** dengan mesej *Database ready…*.

### 4. Peranan log masuk dan Hyperdrive

1. Dalam Neon, buka **SQL Editor**. Jalankan `alter role kokohub_auth with login password '<kata laluan rawak, 32+ aksara>';`. Jangan simpan kata laluan itu di tempat lain.
2. Dalam Cloudflare, buka **Hyperdrive → Create** dan isi `kokohub-auth-staging`. Guna sambungan `kokohub_auth` itu, dan **matikan caching** (docs/AUTH.md, langkah 2).
3. Salin ID Hyperdrive (32 aksara) ke pemboleh ubah GitHub `HYPERDRIVE_ID`, dan jalankan workflow sekali lagi. Kali ini ia mencipta Worker, tetapi ujian asap masih gagal kerana tetapan Worker belum diisi.

### 5. Tetapan dan secret Worker

Tetapan dan secret Worker disimpan di Cloudflare, bukan di GitHub. Bukanya di **Workers → *nama Worker* → Settings → Variables and Secrets**. Workflow tidak menyentuhnya (`keep_vars`). Ujian asap pula menyemak sama ada nilainya sepadan dengan persekitaran.

| Worker | Tetapan (Text) | Secret |
|---|---|---|
| `kokohub-auth-staging` | `AUTH_URL`, `APP_URL`, `EMAIL_FROM`, `APP_ORIGINS` (pilihan), `GOOGLE_CLIENT_ID` (pilihan) | `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `GOOGLE_CLIENT_SECRET` (pilihan) |
| `kokohub-media-staging` | `DB_REST_URL`, `APP_ORIGINS`, `DB_ANON_KEY` (jika perlu) | `MEDIA_SIGNING_KEY` |
| `kokohub-notify-staging` | `DB_REST_URL`, `APP_URL`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | `DB_SERVICE_KEY`, `RESEND_API_KEY` |

Gunakan secret **yang berbeza** untuk staging dan production, terutamanya `BETTER_AUTH_SECRET` dan `MEDIA_SIGNING_KEY`. Jika staging bocor, production kekal selamat.

Pasang domain sendiri pada setiap Worker: **Settings → Domains & Routes → Custom Domain**. Pasang `staging.<domain>` pada `kokohub-app-staging`, `auth-staging.<domain>` pada `kokohub-auth-staging`, dan `media-staging.<domain>` pada `kokohub-media-staging`. Kemudian, dalam Neon Data API, tetapkan JWKS kepada `https://auth-staging.<domain>/api/auth/jwks` (docs/AUTH.md, langkah 6).

### 6. Hidupkan pelancaran automatik

1. Jalankan workflow sekali lagi. Semua langkah sepatutnya hijau, termasuk ujian asap.
2. Buka **Settings → Secrets and variables → Actions → Variables**. Pada peringkat repositori, bukan environment, tambah `STAGING_ENABLED` = `true`. Sebelum itu, workflow tidak berjalan sendiri dan tidak menjadi merah.
3. Untuk `production`, ulang langkah 1 hingga 5. Kemudian, dalam environment `production`, tetapkan dua perkara:
   - **Required reviewers**: diri anda. Setiap pelancaran production menunggu kelulusan anda.
   - **Deployment branches**: `main` sahaja.

## Ujian asap (`scripts/deploy/smoke.sh`)

Skrip ini hanya membaca: ia tidak log masuk sesiapa dan tidak menghantar e-mel. Semakannya:

- Aplikasi dihidangkan dengan `Content-Security-Policy`, HSTS dan `nosniff`, dan polisi itu membenarkan Worker auth persekitaran ini. Jika aplikasi dibina dengan URL salah, semakan ini gagal.
- Fail aset dicache selama-lamanya, dan `_headers` sendiri tidak didedahkan.
- Worker auth hidup, menerbitkan kunci awam JWKS (tanpa bahagian peribadi), menjawab origin aplikasi dan **menolak origin lain**.
- **Pelawat tanpa log masuk tidak nampak sebarang sekolah** di Data API.
- Worker gambar menjawab origin aplikasi, dan menolak permintaan tanpa log masuk.

Skrip ini sendiri diuji dalam CI (`npm run test:deploy`). Aplikasi dihidangkan oleh runtime Cloudflare sebenar (`wrangler dev`). Ujian itu memastikan pelancaran yang betul lulus, dan pangkalan data yang membocorkan data atau binaan yang salah **ditolak**.

## Header keselamatan aplikasi

`npm run build` menulis `dist/_headers` daripada tetapan `VITE_*` yang sama digunakan untuk membina aplikasi (`scripts/build/securityHeaders.ts`):

- `script-src 'self'`: tiada skrip sebaris dan tiada skrip dari pelayan lain. Jika berlaku XSS, skrip yang disuntik tidak akan berjalan.
- `connect-src`: hanya pelayan data, auth, media dan pembayaran persekitaran itu.
- `frame-ancestors 'none'`: aplikasi tidak boleh dibenamkan dalam laman lain (clickjacking).

Semua suite E2E berjalan di bawah polisi yang sama (`vite preview`). Jadi perubahan yang memerlukan sumber luar baharu akan gagal dalam CI dahulu, bukan di depan pengguna. Untuk menambah sumber luar, tambah pemboleh ubahnya dalam `securityHeaders.ts`, bersama ujiannya.

## Migrasi pangkalan data

| Peraturan | Sebab |
|---|---|
| Jangan ubah fail migrasi yang sudah dilancarkan. Tambah fail baharu. | Runner menyimpan checksum setiap fail, dan **enggan berjalan** jika fail lama berubah |
| Tambah dahulu, buang kemudian (*expand → contract*) | Migrasi berjalan **sebelum** kod baharu. Kod lama mesti masih berfungsi dengan skema baharu. Contohnya: tambah lajur baharu dalam satu pelancaran, dan buang lajur lama hanya dalam pelancaran seterusnya. |
| Elakkan kunci jadual yang lama | `lock_timeout` 10 saat: migrasi gagal dengan cepat dan tidak menahan semua pengguna |
| Uji di staging dahulu | Staging dan production menjalankan fail yang sama, dalam urutan yang sama |

```bash
DATABASE_URL=... scripts/db/migrate.sh --platform --status   # lihat: applied / pending / CHANGED
DATABASE_URL=... scripts/db/migrate.sh --platform             # laksana yang tertunggak
DATABASE_URL=... scripts/db/migrate.sh --baseline             # pangkalan sedia ada (cth. Supabase): rekod sahaja, sekali
```

Untuk pangkalan Supabase sedia ada, jalankan `--baseline` tanpa `--platform`. Fail platform ialah pengganti Supabase untuk Neon, dan **jangan sekali-kali** dijalankan pada Supabase.

## Rollback

| Bahagian | Cara |
|---|---|
| Aplikasi / Worker | Dashboard → Workers → *nama* → Deployments → pilih versi lama → **Rollback**. Atau `npx wrangler@4 rollback --env staging` dari folder Worker. Ia serta-merta, dan tiada binaan semula. |
| Pangkalan data | Tiada "undo" automatik. Tulis migrasi baharu yang membetulkannya. Untuk kerosakan data, pulihkan daripada Neon (*restore* ke masa tertentu) atau daripada backup harian (docs/BACKUP.md). |

Sebelum migrasi production yang berisiko, jalankan workflow **backup** dengan tangan dahulu.

## Belum disahkan (Fasa 0, perlukan akaun Neon)

Perkara berikut bergantung pada kelakuan Neon sebenar, dan akan disahkan semasa spike Fasa 0 sebelum staging pertama:

- **Bootstrap pada Neon:** sama ada `00_bootstrap.sql` boleh mencipta peranan `anon`/`authenticated` di Neon, atau perlu disesuaikan dengan peranan yang Neon Data API sendiri cipta.
- **Neon Data API dan JWKS kita:** sama ada ia menerima URL JWKS luaran dengan ES256, `aud` = `authenticated`, dan pertukaran peranan daripada tuntutan `role`.
- **Pelawat tanpa log masuk:** peranan apa yang digunakan Data API. Ujian asap menerima sama ada jawapan 401, atau 200 dengan senarai kosong.
- **`kokohub-notify` di Neon:** apa yang menggantikan *service key* Supabase. Contohnya, peranan khas dengan hanya hak `EXECUTE` pada RPC notifikasi.

## Kos

| Perkara | Kos |
|---|---|
| Hosting aplikasi (Workers static assets) | Percuma. Fail statik tidak dikira sebagai permintaan Worker |
| Worker staging | Dalam pelan Workers anda yang sedia ada |
| Neon staging | Pelan percuma (projek kedua) |
| GitHub Actions | Percuma untuk repositori awam |
| Domain | Guna domain sedia ada (subdomain staging) |
