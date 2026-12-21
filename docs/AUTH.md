# Log masuk dengan Better Auth (`kokohub-auth`)

`workers/auth` ialah perkhidmatan log masuk KokoHub di Cloudflare Workers, dibina dengan [Better Auth](https://better-auth.com). Ia menggantikan Supabase Auth apabila KokoHub berpindah ke Neon.

- Aplikasi menggunakannya apabila **`VITE_AUTH_URL` dan `VITE_DB_REST_URL`** ditetapkan.
- Jika kedua-duanya kosong, Supabase Auth digunakan seperti biasa.
- Menetapkan hanya satu daripadanya adalah ralat: aplikasi enggan bermula, supaya dua backend tidak bercampur.

## Kenapa

| | Supabase Auth | `kokohub-auth` (Better Auth) |
|---|---|---|
| Kos | Termasuk dalam Supabase. Projek Free dijeda selepas 7 hari tidak aktif | Worker sedia ada (pelan Paid anda). Jadual dalam Neon |
| Kaedah log masuk | Pautan e-mel, Google | Sama: **pautan e-mel, Google**. Tiada kata laluan |
| Bentuk JWT | `sub`, `email`, `role=authenticated` | **Sama**. RLS, jemputan guru dan Worker gambar tidak berubah |
| Data pengguna | Dalam Supabase | Dalam Postgres anda sendiri (`auth.users`) |
| ID pengguna | uuid | **uuid yang sama** dibawa semasa pindah (`scripts/auth`) |

## Cara ia berfungsi

```
1. Pelayar ─POST /api/auth/sign-in/magic-link─▶ Worker ─▶ e-mel (Resend)
2. E-mel ─▶ aplikasi #/masuk?pautan=…  (pengguna tekan "Teruskan log masuk")
3. Pelayar ─GET /api/auth/magic-link/verify─▶ Worker: cookie sesi (HttpOnly) ─▶ kembali ke aplikasi
4. Aplikasi ─GET /api/auth/token─▶ JWT ES256, hayat 15 minit (dalam memori sahaja)
5. Aplikasi ─Authorization: Bearer JWT─▶ PostgREST / Neon Data API ─ semak dengan JWKS ─▶ RLS
```

- **Langkah 2 sengaja ada.**
  - Pengimbas e-mel seperti Outlook Safe Links dan antivirus membuka pautan dalam e-mel secara automatik.
  - Pautan log masuk hanya sah sekali. Tanpa langkah ini, pengimbas akan menggunakannya dahulu dan guru mendapat "pautan tidak sah".
  - Halaman `#/masuk` hanya menghantar pengguna ke pautan pengesahan pada Worker kita sendiri. Mana-mana pautan lain ditolak.
- **Sesi ada dalam cookie `HttpOnly` dan `SameSite=Lax`.**
  - JavaScript tidak boleh membaca cookie ini, jadi serangan XSS tidak dapat mencuri sesi.
  - Aplikasi hanya memegang JWT 15 minit, dan JWT itu diperbaharui secara automatik seminit sebelum tamat.
- **Pangkalan data tetap pemutus akses.** Worker tidak tahu siapa ahli sekolah mana. Ia hanya mengesahkan identiti pengguna.

## Keselamatan (semuanya diuji dalam `workers/auth/src/auth.api.test.ts`)

| Risiko | Kawalan |
|---|---|
| Pautan e-mel bocor (pangkalan data dicuri) | Token disimpan sebagai **hash**. Hayatnya 15 minit dan ia sah sekali sahaja |
| Pautan digunakan semula | Penggunaan kedua tidak memberi sesi |
| Pencurian kunci JWT | Kunci peribadi **disulitkan** dengan `BETTER_AUTH_SECRET` di dalam pangkalan data |
| Open redirect (`callbackURL` ke laman lain) | Ditolak dengan 403, dan tiada e-mel dihantar |
| CSRF (laman lain menghantar POST dengan cookie) | Ditolak dengan 403. Better Auth **mematikan semakan ini apabila `NODE_ENV=test`**, jadi kita tetapkan `disableOriginCheck: false` supaya ia sentiasa hidup |
| CORS | Hanya asal aplikasi (`APP_URL`, `APP_ORIGINS`) diberi kelayakan. Laman lain gagal pada preflight |
| Spam e-mel / teka-teka | Had 5 pautan bagi setiap IP setiap 10 minit (disimpan dalam pangkalan data, kerana isolate Worker tidak berkongsi memori). IP diambil dari `cf-connecting-ip` |
| JWT palsu | PostgREST menolak tandatangan daripada kunci lain (401) |
| Worker dicerobohi | Peranan `kokohub_auth` hanya boleh menyentuh jadual `auth.*`. Ia **tiada akses** kepada data sekolah atau murid |
| Jadual identiti terdedah melalui API | Skema `auth` tiada dalam `db-schemas` PostgREST, dan `anon`/`authenticated` tiada hak ke atasnya |
| Hanyutan skema apabila Better Auth dinaik taraf | Ujian `getMigrations` gagal jika jadual tidak sepadan dengan versi Better Auth |

Tiada kata laluan langsung, jadi tiada pangkalan data kata laluan untuk bocor dan tiada aliran "lupa kata laluan" untuk disalahguna.

## Persediaan (selepas Neon wujud: Fasa 0)

### 1. Pangkalan data

Workflow `deploy.yml` mencipta skema ini melalui runner migrasi (docs/STAGING.md). Hanya kata laluan perlu ditetapkan dengan tangan.

```bash
psql "$NEON_OWNER_URL" -f supabase/platform/10_better_auth.sql
# Kata laluan rawak, tidak disimpan di mana-mana fail:
psql "$NEON_OWNER_URL" -c "alter role kokohub_auth with login password '$(openssl rand -base64 32)'"
```

Simpan sambungan `kokohub_auth` itu hanya di Hyperdrive (langkah 2).

### 2. Hyperdrive (kolam sambungan Cloudflare)

```bash
npx wrangler hyperdrive create kokohub-auth-db --caching-disabled \
  --connection-string "postgresql://kokohub_auth:<kata-laluan>@<host-neon>/<db>?sslmode=require"
```

⚠️ **`--caching-disabled` wajib.** Hyperdrive menyimpan jawapan bacaan secara lalai. Untuk log masuk ini berbahaya: sesi yang sudah dilog keluar boleh kekal sah seketika, dan kiraan had cubaan boleh dibaca basi.

Letakkan `id` yang dipaparkan ke dalam `workers/auth/wrangler.jsonc`, menggantikan `REPLACE_WITH_HYPERDRIVE_ID`.

### 3. Tetapan Worker

| Nama | Jenis | Contoh |
|---|---|---|
| `AUTH_URL` | Tetapan | `https://auth.kokohub.my` |
| `APP_URL` | Tetapan | `https://kokohub.my/` |
| `APP_ORIGINS` | Tetapan (pilihan) | `https://staging.kokohub.my` |
| `EMAIL_FROM` | Tetapan | `KokoHub <log-masuk@kokohub.my>` (domain disahkan di Resend) |
| `GOOGLE_CLIENT_ID` | Tetapan (pilihan) | dari Google Cloud Console |
| `BETTER_AUTH_SECRET` | **Secret** | `openssl rand -base64 48` |
| `RESEND_API_KEY` | **Secret** | |
| `GOOGLE_CLIENT_SECRET` | **Secret** (pilihan) | |

```bash
cd workers/auth
npx wrangler secret put BETTER_AUTH_SECRET
npx wrangler secret put RESEND_API_KEY
npx wrangler deploy
```

⚠️ Jangan tukar `BETTER_AUTH_SECRET` selepas dilancarkan. Kunci JWT disulitkan dengannya, dan semua sesi akan tamat.

### 4. Domain: aplikasi dan Worker mesti dalam **site yang sama**

- Cookie sesi menggunakan `SameSite=Lax`. Pelayar hanya menghantarnya jika aplikasi dan Worker berkongsi domain induk yang sama.
  - ✅ `kokohub.my` dan `auth.kokohub.my`
  - ❌ `kokohub.pages.dev` dan `kokohub-auth.workers.dev` (Safari menyekat cookie pihak ketiga)
- Pasang Worker pada **Custom Domain** `auth.<domain anda>` di Cloudflare.

### 5. Google (pilihan)

Di Google Cloud Console → **APIs & Services → Credentials → OAuth client ID** (Web application):

- Authorized JavaScript origins: `https://kokohub.my`
- Authorized redirect URI: `https://auth.kokohub.my/api/auth/callback/google`

### 6. Pangkalan data API mempercayai JWT kita

- JWKS awam ada di `https://auth.kokohub.my/api/auth/jwks`.
- **Neon Data API:** tetapkan penyedia auth luaran dengan URL JWKS itu. Ini akan disahkan dalam Fasa 0.
- **PostgREST sendiri:** letakkan JWKS dalam `jwt-secret`, kemudian jalankan `NOTIFY pgrst, 'reload config'`.
- Audiens (`aud`) ialah `authenticated` dan peranan (`role`) ialah `authenticated`, sama seperti Supabase.

### 7. Aplikasi

```
VITE_DB_REST_URL=https://<neon data api>/rest/v1
VITE_AUTH_URL=https://auth.kokohub.my
VITE_MEDIA_URL=https://media.kokohub.my
VITE_FUNCTIONS_URL=          # pembayaran: dipindah dalam fasa kemudian
```

## Memindah pengguna dari Supabase

ID pengguna **mesti kekal sama**, kerana `school_members.user_id` merujuk kepadanya. Kedua-dua skrip menjaga perkara ini.

```bash
DIR=$(mktemp -d) && cd "$DIR"          # folder sementara di cakera tersulit
psql "$SUPABASE_DB_URL" -f "$REPO/scripts/auth/export-supabase-users.sql"   # users.csv, google.csv
psql "$NEON_OWNER_URL"  -f "$REPO/scripts/auth/import-users.sql"
cd / && rm -rf "$DIR"                  # fail mengandungi e-mel: padam segera
```

- **Dieksport:** ID, e-mel (huruf kecil), status pengesahan, nama, gambar profil dan ID akaun Google (`sub`).
- **Tidak dieksport:** pengguna yang dipadam, pengguna anonim, dan sebarang token.
- **Import:** semuanya masuk atau tiada langsung, dan selamat dijalankan semula.
  - Import **berhenti** jika satu e-mel sudah dimiliki ID lain, iaitu seseorang mendaftar di sistem baharu sebelum import.
  - Selesaikan kes itu secara manual. Jangan gabungkan dua orang secara automatik.
- **Log masuk pertama di sistem baharu:**
  - Pautan e-mel mencari pengguna melalui e-mel, jadi ID yang sama digunakan.
  - Google mencari melalui `sub`, jadi ID yang sama digunakan walaupun alamat Gmail pengguna berubah.

### Urutan pertukaran (cutover)

1. Umumkan waktu senggaraan (cth. 30 minit pada malam Sabtu).
2. Hentikan tulis ke Supabase: matikan tapak lama atau tunjuk notis senggaraan.
3. Pindah data (`npm run` backup → restore ke Neon) dan pindah pengguna (skrip di atas).
4. Bina semula aplikasi dengan `VITE_DB_REST_URL` + `VITE_AUTH_URL` dan lancarkan.
5. Uji: log masuk sebagai seorang admin dan seorang guru. Semak sekolah, murid dan No. KP.
6. **Pengguna perlu log masuk sekali lagi**, kerana sesi Supabase tidak boleh dipindah. Maklumkan dalam pengumuman.

**Undur semula:** bina semula aplikasi dengan pemboleh ubah Supabase. Data Supabase tidak diubah oleh proses ini, tetapi apa-apa yang ditulis di Neon selepas pertukaran perlu dibawa balik secara manual.

## Penyelenggaraan

- **Pembersihan harian:** cron Worker (`17 19 * * *` UTC, iaitu 3:17 pagi waktu Malaysia) memadam sesi, pautan dan kiraan had yang sudah tamat melalui `auth.purge_expired()`.
- **Naik taraf Better Auth:**
  - Versi Better Auth dipin tepat dalam `package.json`.
  - Selepas naik taraf, jalankan `npm run test:api`. Ujian hanyutan skema menunjukkan jika jadual perlu diubah, dan ujian keselamatan memastikan tingkah laku kekal sama.
- **Putar kunci JWT:**
  - Better Auth menyokong `rotationInterval`, tetapi ia tidak dihidupkan.
  - PostgREST sendiri perlu dikemas kini secara manual setiap kali kunci berputar. Untuk Neon, ini akan disemak dalam Fasa 0.

## Kos

| Item | Kos |
|---|---|
| Worker `kokohub-auth` | Dalam pelan Workers Paid anda (10 juta permintaan sebulan termasuk) |
| Hyperdrive | Percuma dalam pelan Workers |
| Jadual identiti | ~1 KB setiap pengguna. 10,000 guru ≈ 10 MB dalam Neon |
| E-mel (Resend) | Percuma sehingga 3,000 sebulan (100 sehari). Satu pautan bagi setiap log masuk |

Bagi 100 sekolah dengan ~4,000 guru, kebanyakan sesi bertahan 30 hari, jadi hanya sedikit e-mel log masuk diperlukan setiap hari.
