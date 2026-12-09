# Gambar di Cloudflare R2 (`kokohub-media`)

`workers/media` menyimpan dan menghidangkan gambar aktiviti, gambar program, gambar murid dan logo sekolah dari Cloudflare R2. Ia menggantikan Supabase Storage.

Aplikasi menggunakannya apabila `VITE_MEDIA_URL` ditetapkan. Jika kosong, gambar kekal di Supabase Storage. Laluan fail sama dalam kedua-duanya (`{sekolah}/{jenis}/{tahun}/{uuid}.jpg`), jadi rekod pangkalan data tidak perlu diubah.

## Kenapa

| | Supabase Storage | R2 + Worker |
|---|---|---|
| Ruang percuma | 1 GB (Free). 100 GB jika langgan Pro US$25/bulan | **10 GB**. Selepas itu US$0.015/GB sebulan |
| Muat turun | Dikira dalam kuota egress | **Tiada caj egress** |
| Anggaran 100 sekolah, tahun pertama | ~37 GB, perlu Pro | ~37 GB ≈ **US$0.40/bulan** (×2 dengan backup) |
| Backup gambar | Tiada pada Free | Disalin setiap hari ke bucket backup ([BACKUP.md](BACKUP.md)) |
| Bergantung pada | Supabase | Mana-mana pangkalan data PostgREST: Supabase sekarang, Neon kelak |

Anggaran ruang: 39 unit × 16 perjumpaan × 3 gambar × ~200 KB ≈ 375 MB setiap sekolah setahun. Gambar sudah dikecilkan dalam pelayar sebelum dimuat naik (`src/lib/image.ts`).

## Cara ia berfungsi

```
Pelayar ──POST /upload (token pengguna)──▶ Worker ──rpc/media_access (token sama)──▶ Pangkalan data
        ◀──────────── {path} ────────────          ◀──── {peranan, langganan} ────
Pelayar ──POST /sign {path}──▶ Worker  → URL bertandatangan (sah ≥ 1 jam)
<img src=URL> ──GET /o/...?exp&sig──▶ Worker → R2   (tiada panggilan pangkalan data)
```

- **Pangkalan data memutuskan akses, bukan Worker.**
  - Token pengguna dihantar terus kepada `media_access`, jadi PostgREST mengesahkan token itu dan peraturan keahlian adalah sama seperti di tempat lain.
  - Jawapannya disimpan 60 saat. Ahli yang dibuang hilang akses dalam masa paling lama 1 minit.
- **Tiada kunci servis dalam Worker.** Worker tidak boleh membaca apa-apa yang pengguna sendiri tidak boleh baca.
- **URL bertandatangan menggunakan HMAC-SHA256** dengan `MEDIA_SIGNING_KEY`.
  - Tempoh tamat dibundarkan ke 15 minit. Gambar yang sama kekal dengan URL yang sama, jadi cache pelayar digunakan dan gambar tidak dimuat turun semula setiap kali halaman dibuka.
  - Cache bersifat `private`: gambar murid tidak disimpan dalam CDN awam.

**Peraturan muat naik:**

| Semakan | Jika gagal |
|---|---|
| Ahli sekolah | 403 |
| Logo hanya oleh admin/PK | 403 |
| Langganan tamat | 402, mesej sama seperti laporan baharu |
| Saiz maksimum 5 MB | 413 |
| Jenis fail disemak dari **bait sebenar** (JPEG/PNG/WebP), bukan dari `Content-Type` yang dihantar | 415 (HTML atau SVG yang menyamar sebagai gambar ditolak) |

Setiap fail direkod dengan `uploadedBy`.

## Persediaan

```sh
cd workers/media
npx wrangler r2 bucket create kokohub-media
npx wrangler secret put MEDIA_SIGNING_KEY       # tampal: openssl rand -base64 48
npx wrangler deploy
```

Tetapkan nilai berikut di **papan pemuka → Workers → kokohub-media → Settings → Variables**:

| Nama | Contoh |
|---|---|
| `DB_REST_URL` | `https://<ref>.supabase.co/rest/v1` |
| `DB_ANON_KEY` | kunci *anon* Supabase (kunci awam; kosongkan untuk Neon) |
| `APP_ORIGINS` | `https://app.kokohub.my` (dipisahkan koma jika lebih daripada satu, contohnya staging) |

Kemudian:

1. Jalankan migrasi `20261217000000_media_access.sql`.
2. Untuk produksi, pasang **domain tersuai**, contohnya `media.kokohub.my`: **Workers → kokohub-media → Settings → Domains & Routes**. `workers.dev` boleh digunakan untuk permulaan.
3. Tetapkan `VITE_MEDIA_URL=https://media.kokohub.my` dan bina semula aplikasi.

Gambar baharu akan masuk ke R2. Gambar lama di Supabase **tidak akan dipaparkan** sehingga disalin (langkah seterusnya). Jadi salin dahulu, kemudian tukar `VITE_MEDIA_URL`.

## Memindahkan gambar sedia ada

Gunakan [rclone](https://rclone.org). Kedua-dua Supabase Storage dan R2 menyokong protokol S3, jadi tiada kod diperlukan.

1. **Kunci S3 Supabase:** **Project Settings → Storage → S3 Access Keys**. Catat endpoint, region, access key dan secret.
2. **Token R2:** *Object Read & Write*, untuk bucket `kokohub-media` sahaja.
3. Tambah dalam `~/.config/rclone/rclone.conf`, di komputer anda, bukan dalam repositori:
   ```ini
   [supabase]
   type = s3
   provider = Other
   endpoint = https://<ref>.supabase.co/storage/v1/s3
   region = <region projek>
   access_key_id = ...
   secret_access_key = ...

   [r2]
   type = s3
   provider = Cloudflare
   endpoint = https://<ACCOUNT_ID>.r2.cloudflarestorage.com
   access_key_id = ...
   secret_access_key = ...
   ```
4. Salin dan semak:
   ```sh
   rclone copy supabase:school-media r2:kokohub-media --progress --checksum
   rclone check supabase:school-media r2:kokohub-media --one-way   # mesti "0 differences"
   ```
5. Tukar `VITE_MEDIA_URL` dan bina semula aplikasi.
6. Jalankan `rclone copy` sekali lagi untuk gambar yang dimuat naik semasa pertukaran. Ia hanya menyalin yang baharu.
7. Simpan bucket Supabase sekurang-kurangnya 30 hari sebelum memadamnya.

Selepas memindahkan gambar, **padam kedua-dua kunci S3 tadi**. Kunci itu hanya untuk pemindahan.

## Backup gambar

Tambah variable GitHub `R2_MEDIA_BUCKET=kokohub-media`, dan beri token backup akses **baca** pada bucket itu juga. Workflow `backup` akan menyalin gambar baharu ke `kokohub-backups/media/` setiap hari, salinan dalam pelayan R2 sendiri tanpa muat turun. Ia gagal jika backup mempunyai lebih sedikit gambar berbanding aplikasi.

Tambah peraturan simpanan:

```sh
npx wrangler r2 bucket lifecycle add kokohub-backups media-1y media/ --expire-days 365
```

Gambar yang dipadam dalam aplikasi kekal dalam backup paling lama setahun. Gambar yang masih wujud disalin semula selepas tempoh itu.

## Ujian

- `npx vitest run workers/media` menjalankan 26 ujian. Ia meliputi:
  - semua penolakan: tanpa token, token tamat, sekolah lain, guru menukar logo, langganan tamat, PNG yang menyamar sebagai JPEG, HTML, fail kosong, fail lebih 5 MB;
  - URL bertandatangan: diubah, digunakan untuk fail lain, tamat tempoh;
  - 304/HEAD;
  - cache 60 saat;
  - CORS;
  - tetapan yang tidak sah.
- `npx vitest run src/data/mediaClient` menjalankan klien dalam aplikasi: cache URL, permintaan serentak digabungkan, dan mesej ralat.
- `supabase/tests/68_media_access_test.sql` menguji peranan, bukan ahli, langganan tamat, dan `anon` ditolak.
- Diuji juga dalam runtime Cloudflare sebenar (`wrangler dev`, R2 tempatan): muat naik → tandatangan → muat turun dengan bait sama tepat, ETag/304, tandatangan diubah ditolak, preflight, dan had 5 MB.

## Belum dibuat

- **Memadam gambar.** Aplikasi tidak pernah memadam fail, sama seperti sebelum ini. Gambar yang dibuang dari perjumpaan kekal dalam R2. Kerja pembersihan berkala boleh ditambah kemudian; kosnya kecil (~US$0.015/GB).
