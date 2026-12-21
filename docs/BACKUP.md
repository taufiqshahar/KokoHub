# Backup harian pangkalan data

Workflow `.github/workflows/backup.yml` berjalan setiap hari pada 03:17 waktu Malaysia.

| | |
|---|---|
| **Apa** | Skema `public` dan `app`: semua jadual, data, fungsi, polisi RLS, GRANT dan indeks. Juga data log masuk jika jadualnya wujud: `auth.users` dan `auth.identities` (Supabase), atau `auth.users`, `auth.accounts` dan `auth.jwks` (Worker `kokohub-auth` di Neon). |
| **Konsisten** | Satu snapshot: `pg_dump` dan bilangan baris dalam manifest dibaca dari transaksi yang sama. |
| **Disemak setiap hari** | Sebelum dimuat naik, backup dipulihkan ke PostgreSQL 17 yang kosong. Ia kemudian dibandingkan dengan manifest: bilangan baris **tepat** bagi setiap jadual, dan cap jari setiap definisi (fungsi, polisi, GRANT, kekangan, indeks, lajur, trigger, enum). Jika ada beza, tiada apa yang dimuat naik dan workflow gagal. |
| **Disulitkan** | Dengan kunci **awam** `age`. Kunci peribadi tidak pernah berada di GitHub atau Cloudflare. |
| **Disimpan** | Cloudflare R2. `daily/` disimpan 30 hari. `monthly/` (backup hari pertama setiap bulan) disimpan 365 hari. |
| **Disahkan selepas muat naik** | Fail dimuat turun semula dari R2 dan SHA-256 dibandingkan. |
| **Amaran** | Jika workflow berjadual gagal, GitHub menghantar e-mel kepada pemilik repositori. |

Ukuran dengan data ujian beban (100 sekolah × 1,000 murid, 5.3 juta baris):

| Pangkalan data | Fail backup | Masa backup | Masa restore + semak |
|---|---|---|---|
| 917 MB | 43 MB | 6 s | 14 s |

Data sebenar biasanya kurang termampat berbanding data sintetik. Anggap 50–150 MB bagi setiap backup. Jumlah 42 salinan (30 harian + 12 bulanan) ialah 2–6 GB, masih dalam 10 GB percuma R2. Selepas itu, kosnya US$0.015/GB sebulan, dan muat turun di R2 tiada caj egress.

## Apa yang TIDAK dibackup

- **Gambar di Supabase Storage.** Selepas gambar dipindahkan ke R2 ([MEDIA.md](MEDIA.md)) dan `R2_MEDIA_BUCKET` ditetapkan, workflow ini turut menyalin gambar baharu setiap hari ke `media/`. Sebelum itu, gambar di Supabase tiada backup.
- **Tetapan platform.** Ini termasuk tetapan Auth, rahsia Edge Function/Worker dan DNS. Simpan senarai tetapan ini dalam pengurus kata laluan.
- **Struktur skema `auth`.** Hanya datanya yang dibackup. Strukturnya datang dari platform: Supabase, atau `supabase/platform/10_better_auth.sql` di Neon.
- **Sesi log masuk, pautan e-mel dan kiraan had cubaan** (`auth.sessions`, `auth.verifications`, `auth.rate_limits`). Ini disengajakan.
  - Semuanya tamat dalam beberapa hari.
  - Memulihkan sesi lama boleh menghidupkan semula sesi yang sudah dilog keluar.
  - Selepas pemulihan, pengguna hanya perlu log masuk semula.

## Kenapa reka bentuk ini

| Pilihan | Kos | Kelemahan |
|---|---|---|
| Backup terurus Supabase Pro | US$25/bulan; PITR ialah add-on berbayar | Free tiada backup. Backup berada dalam akaun yang sama, jadi jika akaun dikunci, backup turut hilang |
| Sejarah Neon (Free) | Percuma | Hanya ~6 jam. Ia melindungi daripada kesilapan, bukan daripada kehilangan akaun |
| **Workflow ini** | **Percuma** (GitHub Actions + R2 10 GB) | Paling lama 24 jam data boleh hilang. Gunakan bersama sejarah Neon untuk kesilapan dalam hari yang sama |

Backup yang tidak pernah dipulihkan bukan backup. Sebab itu restore dijalankan **setiap hari**, bukan sekali-sekala.

## Persediaan (sekali sahaja)

### 1. Kunci `age`: di komputer anda, bukan di pelayan

```sh
age-keygen -o kokohub-backup.key     # mencetak: Public key: age1...
```

- Salin baris `age1...` itu. Itulah **kunci awam**, yang selamat dikongsi.
- Simpan `kokohub-backup.key` di **dua tempat luar talian**, contohnya pengurus kata laluan dan USB dalam laci berkunci.
- **Tanpa fail ini, tiada sesiapa boleh membuka backup, termasuk anda.** Jangan simpan fail ini dalam repositori, e-mel atau chat.

### 2. Bucket R2 dan peraturan simpanan

```sh
npx wrangler r2 bucket create kokohub-backups
npx wrangler r2 bucket lifecycle add kokohub-backups daily-30d daily/ --expire-days 30
npx wrangler r2 bucket lifecycle add kokohub-backups monthly-1y monthly/ --expire-days 365
```

Anda juga boleh menetapkannya melalui papan pemuka: **R2 → kokohub-backups → Settings → Object lifecycle rules**.

Pilihan tambahan: tambah **bucket lock** pada `daily/` dan `monthly/`. Dengan bucket lock, backup tidak boleh dipadam sebelum tempohnya, walaupun token R2 bocor. Semak sintaksnya dengan `npx wrangler r2 bucket lock --help`.

### 3. Token R2 yang terhad

Pergi ke **R2 → Manage API tokens → Create API token**:

- Kebenaran: **Object Read & Write**.
- Skop: **bucket `kokohub-backups` sahaja**.
- Catat *Access Key ID* dan *Secret Access Key*. Kedua-duanya hanya dipaparkan sekali.

### 4. Sambungan pangkalan data untuk backup

Peranan yang digunakan mesti mempunyai `BYPASSRLS`. Tanpanya, RLS akan menyembunyikan baris. `backup.sh` menolak peranan tanpa `BYPASSRLS` dengan mesej yang jelas, dan tidak menghasilkan backup separuh.

Semak peranan anda:

```sql
select rolname, rolsuper, rolbypassrls from pg_roles where rolname = current_user;
```

Lebih baik, gunakan peranan **baca sahaja** yang khusus untuk backup. Peranan ini tidak boleh mengubah data walaupun rahsianya bocor:

```sql
create role kokohub_backup login password '<kata laluan panjang rawak>' bypassrls;
grant usage on schema public, app to kokohub_backup;
grant select on all tables in schema public, app to kokohub_backup;
grant select on all sequences in schema public, app to kokohub_backup;
alter default privileges in schema public, app grant select on tables to kokohub_backup;
alter default privileges in schema public, app grant select on sequences to kokohub_backup;
```

Hanya peranan yang sendiri mempunyai `BYPASSRLS` (atau superuser) boleh mencipta peranan `bypassrls`. Jika arahan ini ditolak, gunakan peranan pemilik yang dicipta oleh konsol.

Jenis sambungan:

| Platform | Gunakan | Jangan gunakan |
|---|---|---|
| Neon | Rentetan sambungan **tanpa** `-pooler` dalam nama hos | Sambungan pooled (PgBouncer mod transaksi tidak menyimpan snapshot) |
| Supabase | **Session pooler** (port 5432). Runner GitHub hanya IPv4, dan sambungan terus Supabase ialah IPv6 | Transaction pooler (port 6543) |

Tambah `?sslmode=require` di hujung URL.

### 5. Tetapan GitHub

Pergi ke **Settings → Secrets and variables → Actions**.

| Jenis | Nama | Nilai |
|---|---|---|
| Secret | `BACKUP_DATABASE_URL` | URL dari langkah 4 |
| Secret | `R2_ACCESS_KEY_ID` | dari langkah 3 |
| Secret | `R2_SECRET_ACCESS_KEY` | dari langkah 3 |
| Variable | `R2_ACCOUNT_ID` | ID akaun Cloudflare |
| Variable | `R2_BUCKET` | `kokohub-backups` |
| Variable | `BACKUP_AGE_RECIPIENT` | kunci awam `age1...` dari langkah 1 |
| Variable (pilihan) | `R2_MEDIA_BUCKET` | `kokohub-media`: gambar turut disalin ke `media/` ([MEDIA.md](MEDIA.md)). Token R2 perlu akses baca pada bucket ini |

Workflow menyemak semua tetapan ini dahulu. Jika ada yang tiada, ia gagal dengan senarai nama yang tiada.

### 6. Larian pertama dan latihan pemulihan

1. Pergi ke **Actions → backup → Run workflow**. Tunggu sehingga hijau.
2. Buat **latihan pemulihan** di bawah dengan backup pertama itu. Ia membuktikan bahawa kunci peribadi anda sepadan dengan `BACKUP_AGE_RECIPIENT`. Workflow tidak boleh menyemak perkara ini kerana ia tidak memegang kunci peribadi.
3. Pastikan e-mel amaran dihidupkan di **GitHub → Settings → Notifications → Actions**.

Ulang latihan pemulihan **setiap 3 bulan**, dan setiap kali kunci atau platform pangkalan data bertukar.

## Pemulihan

```sh
# 1. Muat turun (atau melalui papan pemuka R2)
aws s3 cp --endpoint-url https://<ACCOUNT_ID>.r2.cloudflarestorage.com \
  s3://kokohub-backups/daily/kokohub-YYYYMMDDTHHMMSSZ.tar.age .

# 2. Nyahsulit dengan kunci luar talian
mkdir pulih && age -d -i kokohub-backup.key kokohub-*.tar.age | tar -C pulih -xf -

# 3. Pulihkan ke pangkalan data KOSONG dan semak
RESTORE_URL='postgresql://...' scripts/backup/verify.sh pulih
```

Langkah 3 ialah prosedur yang sama yang diuji setiap hari dan oleh `npm run test:backup`. Prosedurnya:

1. Ia memasang peranan dan fungsi platform yang minimum (`supabase/platform/00_bootstrap.sql`).
2. Ia memulihkan skema, data dan GRANT.
3. Ia membuktikan bahawa hasilnya sama dengan manifest.

Pangkalan data hasilnya sedia digunakan. Arahkan aplikasi atau Worker kepadanya.

- **Ke projek Supabase baharu:** skema `auth` dan `storage` sudah wujud di sana, jadi langkau stub. Jalankan `pg_restore --no-owner` seperti dalam `verify.sh`, kemudian `pg_restore --data-only` bagi fail `*-auth.pgc`.
- **Ke Neon:** cipta *branch* atau projek baharu, kemudian ikut langkah 3.
  - Untuk data log masuk, jalankan `supabase/platform/10_better_auth.sql` dahulu.
  - Kemudian pulihkan `*-auth.pgc` satu jadual demi satu, mengikut susunan `extra_tables` dalam manifest. `verify.sh` melakukan perkara yang sama dan menyemak bilangan setiap jadual.
- **Hanya satu jadual atau satu sekolah:** pulihkan ke pangkalan data sementara, kemudian salin baris yang diperlukan dengan `\copy`. Jangan pulihkan ke atas produksi.

## Keselamatan

- **Tiada data mentah keluar dari runner.** Fail mentah dipadam sebaik sahaja disulitkan.
- **Fail `.json` yang dimuat naik bersama backup tidak disulitkan.** Ia hanya mengandungi nama jadual, bilangan baris dan hash, tanpa data peribadi.
- **Kunci peribadi tidak pernah berada di mana-mana sistem automatik.** Jika GitHub atau Cloudflare diceroboh, backup tetap tidak boleh dibaca.
- **Peranan backup hanya boleh membaca.** Token R2 pula terhad kepada satu bucket.
- **Workflow tidak menggunakan action pihak ketiga.** Hanya `actions/checkout` dan arahan shell digunakan, jadi tiada kod luar yang melihat rahsia pangkalan data.

## Ujian

```sh
npm run test:backup
```

Ujian ini menggunakan PostgreSQL sementara dengan semua migrasi dan data kecil. Ia memastikan:

- backup yang baik lulus;
- peranan tanpa `BYPASSRLS` ditolak;
- bilangan baris yang salah, checksum yang salah, data termampat yang rosak, dan satu definisi fungsi yang diubah **semuanya ditolak**, masing-masing atas sebab yang betul;
- jika `age` dipasang, pusingan penuh sulit → nyahsulit → pulih juga lulus.
