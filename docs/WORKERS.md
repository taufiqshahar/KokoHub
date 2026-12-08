# Kerja latar di Cloudflare Workers (`kokohub-notify`)

`workers/notify` menjalankan kerja yang sama seperti Edge Function `billing-notify`:

- peringatan pengebilan dan resit;
- laporan PAJSK bulanan kepada PK dan guru penasihat;
- gambaran markah bulanan untuk Laporan Kemajuan;
- penghantaran outbox e-mel.

**Jalankan satu sahaja: Worker ini atau Edge Function, bukan kedua-duanya.** Jika kedua-duanya berjalan, tiada e-mel dihantar dua kali (outbox dituntut dengan `skip locked` dan setiap bulan direkod sekali), tetapi pengiraan PAJSK menjadi sia-sia.

## Kenapa Worker

| | Edge Function (Supabase) | Worker (Cloudflare) |
|---|---|---|
| CPU setiap larian | 2 s (satu halaman dokumentasi menyebut 200 ms) | 30 s secara lalai; cron/queue sehingga 15 minit |
| Cara dicetuskan | URL awam + `CRON_SECRET` melalui pg_cron | **Cron Trigger dalaman**: tiada URL awam, tiada rahsia dikongsi |
| Laporan PAJSK | Satu gelung untuk semua sekolah dalam satu larian | **Satu mesej Queue bagi setiap sekolah**. Dicuba semula dengan back-off (1, 2, 4 … minit); selepas 5 kali, masuk ke `kokohub-digests-dlq` |
| Enjin PAJSK dari `src/domain` | Belum disahkan dibungkus oleh `supabase functions deploy` | **Disahkan**: `wrangler deploy --dry-run` menghasilkan bundle 51 KiB yang mengandungi `computePajsk`, tanpa rujukan Deno |
| Pangkalan data | Supabase sahaja | Mana-mana PostgREST: Supabase `/rest/v1`, atau Neon Data API kelak |
| Kos | Termasuk pelan Supabase | Termasuk Workers Paid (US$5). Queues: 1 juta operasi sebulan percuma; 100 sekolah ≈ 300 operasi sebulan |

Logik tidak ditulis semula. Worker memanggil teras yang sama dan diuji dalam `supabase/functions/_shared`:

- `drainOutbox`
- `enqueueSchoolDigest`
- `renderNotification`
- `sendViaResend`

```
Cron */15 ──► runScheduled
               ├─ billing_enqueue_reminders
               ├─ pajsk_digest_due ──► Queue kokohub-digests (1 mesej / sekolah)
               └─ billing_claim_notifications → Resend → billing_complete_notification

Queue ──► consumeDigests (5 sekolah / batch)
           └─ pajsk_digest_input + previous → buildDigest → pajsk_digest_enqueue → snapshot
              recorded → ack · gagal baca/rekod → retry (back-off) · badan tidak sah → buang + log
```

## Persediaan (sekali sahaja)

Keperluan: akaun Cloudflare dengan **Workers Paid**, dan domain e-mel yang sudah disahkan di Resend (lihat [BILLING.md](BILLING.md#persediaan)).

```bash
cd workers/notify
npx wrangler@4 login
npx wrangler@4 queues create kokohub-digests
npx wrangler@4 queues create kokohub-digests-dlq

# Tetapan. Semuanya disimpan sebagai secret supaya tiada apa yang tertinggal dalam git.
npx wrangler@4 secret put DB_REST_URL      # https://<project-ref>.supabase.co/rest/v1
npx wrangler@4 secret put DB_SERVICE_KEY   # service role key (memintas RLS)
npx wrangler@4 secret put RESEND_API_KEY   # kebenaran "Sending access" sahaja
npx wrangler@4 secret put EMAIL_FROM       # KokoHub <bil@domain-anda.my>
npx wrangler@4 secret put EMAIL_REPLY_TO   # pilihan
npx wrangler@4 secret put APP_URL          # https://app.domain-anda.my

npx wrangler@4 deploy
```

Jika ada tetapan yang tiada atau bukan `https`, setiap larian gagal dengan mesej yang menyenaraikan semuanya, sebelum sebarang panggilan ke pangkalan data.

### Tukar daripada Edge Function

Lakukan ini **selepas** larian pertama Worker berjaya (lihat log):

```sql
select cron.unschedule('kokohub-billing-notify');
```

Kemudian, jika mahu, padam fungsi `billing-notify` dan secret `CRON_SECRET` di Supabase.

## Operasi

| Semak | Di mana |
|---|---|
| Ringkasan setiap larian | Workers → `kokohub-notify` → Logs. Satu baris JSON setiap larian: `{"job":"notify","reminders":…,"queued":…,"sent":…,"failed":…,"errors":[]}` |
| Larian gagal | Larian ditanda gagal jika mana-mana langkah gagal. Langkah lain tetap berjalan, dan larian seterusnya (15 minit) mencuba semula |
| Sekolah yang gagal 5 kali | Queue `kokohub-digests-dlq` di dashboard. Biasanya data atau RPC bermasalah; semak log `digest input failed` |
| E-mel gagal | Konsol operator (log e-mel) atau `billing_notifications`, sama seperti sebelum ini |
| Uji secara tempatan | `npx wrangler@4 dev --test-scheduled`, kemudian buka `http://localhost:8787/__scheduled` |

## Keselamatan

- `DB_SERVICE_KEY` memintas RLS.
  - Worker hanya memanggil 8 RPC yang disenaraikan dalam `src/index.ts`, dan nama RPC disemak dengan regex.
  - Kunci ini disimpan sebagai secret Cloudflare sahaja, tidak pernah dalam `wrangler.jsonc`.
  - Putar kunci jika ia pernah terdedah.
- `workers_dev` dan `preview_urls` dimatikan, jadi Worker ini tiada URL awam. `fetch` sentiasa memulangkan 404.

## Selepas berpindah ke Neon

Tukar `DB_REST_URL` kepada URL Neon Data API. Cara pengesahan akses servis (kunci atau JWT servis) akan ditentukan dalam spike Neon (Fasa 0). Jika perlu diubah, perubahannya terhad kepada fungsi `db()` dalam `src/index.ts`.

## Ujian

```bash
npx vitest run workers                      # 15 ujian: orkestrasi, queue, tetapan, pendawaian RPC
npx tsc -p workers/notify/tsconfig.json     # typecheck
cd workers/notify && npx wrangler@4 deploy --dry-run --outdir /tmp/kokohub-notify   # bundle tanpa deploy
```
