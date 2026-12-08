# Pengebilan KokoHub: reka bentuk dan panduan operasi

## Ringkasan

| Perkara | Keputusan |
|---------|-----------|
| Model | Langganan per sekolah, pengguna tanpa had. Pelan 1 tahun (RM249) dan 3 tahun (RM599). |
| Percubaan | 30 hari automatik apabila sekolah didaftarkan |
| Bayaran dalam talian | Billplz (FPX, DuitNow, kad). Aktif serta-merta melalui webhook yang ditandatangani. |
| Bayaran manual | Sebut harga / invois untuk Pesanan Tempatan (LO) atau pindahan bank. Operator mengesahkan dalam Konsol Platform. |
| Tamat langganan | 14 hari tempoh tangguh. Selepas itu **hanya** laporan & OPR baharu dikunci. Data sentiasa boleh dibaca dan dieksport. |
| Bayar awal | Tempoh baharu bermula dari `max(hari ini, tarikh tamat semasa)`, jadi hari percubaan atau baki langganan tidak hilang |

### Kenapa dua kaedah bayaran

Kebanyakan sekolah kerajaan tidak boleh membayar dengan kad atau FPX secara spontan. Wang datang daripada peruntukan, jadi aliran biasa ialah:

1. Sebut harga
2. LO (Pesanan Tempatan)
3. Invois
4. Bayaran

Jika sistem hanya menyokong FPX, separuh pasaran tertutup. Aliran LO ialah kelebihan jualan.

### Kenapa tidak menyekat akses sepenuhnya selepas tamat

Rekod kokurikulum murid diperlukan untuk PAJSK dan audit. Menyekat bacaan akan merosakkan kepercayaan, dan Setiausaha akan berpindah ke sistem lain. Mengunci *penghantaran baharu* sudah cukup memberi insentif untuk membayar.

## Seni bina

```
Pelayar (admin) ──createInvoice──► Postgres: billing_create_invoice()   (harga dari billing_plans)
       │
       └─startCheckout──► Edge Function billing-checkout
                             1. billing_checkout_context()  ← JWT pengguna (DB semak peranan admin)
                             2. Billplz API: cipta bil       ← kunci rahsia (pelayan sahaja)
                             3. billing_attach_bill()        ← service role
       ◄── url ────────────
Pelayar → Billplz → bank ...
Billplz ──callback──► Edge Function billing-webhook (tanpa JWT)
                         1. sahkan X-Signature (HMAC-SHA256, perbandingan masa-tetap)
                         2. billing_record_gateway_payment()  ← service role
                            · idempotent (event_key unik)
                            · semak amaun == jumlah invois
                            · lanjutkan schools.plan_expires_at
Pelayar ◄── redirect ── #/langganan/bayar/:id → tunggu status 'paid' (tidak percaya URL)
```

### Lapisan keselamatan

1. **Klien tidak menghantar harga.** Harga diambil daripada `billing_plans` di pelayan.
2. **Lajur langganan tidak boleh ditulis oleh klien.** Hanya lajur profil sekolah yang boleh dikemas kini, melalui `grant update (...)`. Sebelum ini admin boleh melanjutkan langganan sendiri.
3. **Webhook disahkan dengan HMAC.** Panggilan palsu ditolak (401) sebelum menyentuh pangkalan data.
4. **Amaun disemak semula di pangkalan data.** Tandatangan yang sah dengan amaun salah tidak mengaktifkan langganan.
5. **Idempotent.** Billplz mengulang callback, tetapi ia diproses sekali sahaja. Dua notifikasi untuk bil yang sama tidak melanjutkan langganan dua kali.
6. **Fungsi service-role** (`billing_attach_bill`, `billing_record_gateway_payment`) tidak boleh dipanggil oleh pengguna.
7. **Ralat gerbang tidak didedahkan** kepada klien, jadi butiran dalaman tidak bocor.
8. **Rekod kewangan kekal.** Invois tidak dipadam bersama sekolah (`on delete restrict`), mengikut keperluan simpanan rekod.

### Ujian

| Suite | Bilangan | Arahan |
|-------|----------|--------|
| SQL: RLS + pengebilan + e-mel | 98 | `npm run test:db` |
| Edge Functions (Deno) | 25 | `npm run test:functions` |
| Domain (Vitest) | 27 | `npm test` |

## Persediaan (sekali sahaja)

1. **Billplz.** Daftar akaun perniagaan di https://www.billplz.com (perlu SSM). Mula dengan **sandbox** di https://www.billplz-sandbox.com.
   - Cipta *Collection* dan catat `collection_id`.
   - Di *Settings → Keys*, salin **API Secret Key** dan **X Signature Key**.
   - Aktifkan *X Signature Payment Completion*.

2. **Deploy Edge Functions:**
   ```bash
   supabase functions deploy billing-checkout
   supabase functions deploy billing-webhook --no-verify-jwt   # Billplz tidak menghantar JWT
   supabase secrets set \
     APP_URL=https://app.domain-anda.my \
     BILLPLZ_API_KEY=... \
     BILLPLZ_COLLECTION_ID=... \
     BILLPLZ_X_SIGNATURE_KEY=... \
     BILLPLZ_SANDBOX=true
   ```
   `SUPABASE_URL`, `SUPABASE_ANON_KEY` dan `SUPABASE_SERVICE_ROLE_KEY` disediakan secara automatik oleh Supabase.

3. **Butiran penjual.** Maklumat ini dicetak pada invois. Jalankan dalam SQL Editor:
   ```sql
   update platform_settings set
     seller_name = 'Nama Syarikat Sdn. Bhd.', seller_reg_no = '202601234567 (1234567-X)',
     seller_address = 'Alamat penuh', seller_email = 'bil@domain-anda.my', seller_phone = '03-...',
     bank_name = 'Maybank', bank_account_name = 'Nama Syarikat Sdn. Bhd.', bank_account_no = '5123 4567 8901',
     invoice_note = 'Terima kasih kerana menyokong KokoHub.';
   ```

4. **Jadikan diri anda operator:**
   ```sql
   insert into platform_admins (user_id, note)
   select id, 'pemilik' from auth.users where email = 'emel-anda@domain.my';
   ```
   Konsol: `https://app.domain-anda.my/#/platform`

5. **Uji dalam sandbox:**
   - Cipta sekolah ujian.
   - Pergi ke Langganan → Bayar sekarang.
   - Pilih bank ujian dan luluskan bayaran.
   - Status sepatutnya bertukar kepada *Aktif* dalam beberapa saat.
   - Semak `select * from billing_events order by id desc;`. Nilai `outcome` sepatutnya `applied`.

6. **Go live.** Tukar kepada kunci live dan set `BILLPLZ_SANDBOX=false`.

## Operasi harian

| Situasi | Tindakan |
|---------|----------|
| Sekolah hantar bukti pindahan bank / cek | Konsol Platform → **Tandakan dibayar**. Masukkan no. transaksi dan tarikh wang diterima. |
| Sekolah kata sudah bayar FPX tetapi status belum aktif | Semak `billing_events` untuk bil itu. Jika tiada rekod, webhook tidak sampai: semak log fungsi, kemudian *Tandakan dibayar* dengan rujukan Billplz. |
| `outcome = amount_mismatch` | Siasat. Bayaran tidak mengaktifkan langganan. Hubungi sekolah atau buat bayaran balik. |
| Tukar harga | **Jangan ubah harga pada kod pelan sedia ada.** Tambah pelan baharu dan set yang lama `active = false`. Invois lama kekal tepat kerana ia snapshot. |
| Pakej PPD | Buat invois manual untuk setiap sekolah, atau set `plan = 'ppd'` dan `plan_expires_at` terus melalui SQL sebagai service role. |
| Bayaran balik | Dibuat secara manual dalam Billplz. Laraskan `plan_expires_at` melalui SQL dan catat dalam nota. |

Rekonsiliasi bulanan: bandingkan jumlah `billing_invoices` berstatus `paid` bagi bulan itu dengan penyata Billplz dan penyata bank.

## Risiko dan perkara untuk disemak dengan perunding

- **e-Invois LHDN (MyInvois).** Keperluan bergantung pada hasil tahunan syarikat anda. Semak fasa terkini sebelum hasil meningkat. Struktur invois ini (nombor unik, snapshot pembeli) memudahkan integrasi kelak.
- **SST.** Cukai perkhidmatan bergantung pada status pendaftaran syarikat. Lajur `tax_rate` sudah disediakan. Tetapkan nilainya pada pelan, dan harga dipaparkan termasuk cukai.
- **Penyalahgunaan percubaan.** Seorang pengguna boleh mendaftar hingga 3 sekolah, dan kod sekolah KPM adalah unik. Jika penyalahgunaan berlaku, jadikan kod sekolah wajib semasa pendaftaran.

## E-mel peringatan & resit

### Bila e-mel dihantar

Kitaran peringatan bermula semula setiap kali tarikh tamat langganan berubah.

| Bila | Jenis | Kepada |
|------|-------|--------|
| 14, 7, 1 hari sebelum tamat | Peringatan (teks berbeza untuk percubaan) | Setiausaha (admin) + PK |
| Hari tamat | Tamat, 14 hari tempoh tangguh bermula | Setiausaha + PK |
| 7 hari sebelum laporan baharu dikunci | Amaran akhir | Setiausaha + PK |
| Hari dikunci | Penghantaran dikunci, data selamat | Setiausaha + PK |
| Sebaik bayaran diterima (FPX atau disahkan operator) | Resit dengan pautan cetak | Pembayar + Setiausaha + PK |
| Sekali sebulan, Mac–November | Laporan PAJSK bulanan (lihat di bawah) | Setiausaha + PK |
| Sekali sebulan, Mac–November (Pro) | Senarai murid unit sendiri yang boleh naik gred | Setiap guru penasihat |

Kandungan e-mel direka untuk menukarkan peringatan kepada bayaran:
- **Tarikh akhir yang jelas.**
- **Bukti nilai**, contohnya "guru anda telah merekod 42 laporan dan 6 OPR tahun ini".
- **Jaminan tiada hari hilang** jika bayar awal.
- **Laluan LO** untuk sekolah yang tidak boleh bayar dalam talian.

### Peraturan

- **Sekali sahaja:** setiap peringatan dihantar sekali bagi setiap tarikh tamat (`dedupe_key` unik).
- **Waktu pejabat:** peringatan hanya dihantar 08:00–19:59 waktu Malaysia. Resit dihantar serta-merta.
- **Tiada backlog:** jika larian terlepas, hanya peringatan yang relevan sekarang dihantar.
- **Peringatan basi dilangkau:** jika sekolah sudah memperbaharui sebelum e-mel dihantar, peringatan itu tidak dihantar.
- **Cubaan semula:** penghantaran yang gagal dicuba semula dengan selang 15 min × bilangan cubaan, maksimum 5 cubaan. Selepas itu ia kelihatan dalam Konsol Platform → tab **E-mel**.
- **Tiada e-mel berganda:** dua larian serentak tidak menghantar e-mel yang sama (`FOR UPDATE SKIP LOCKED`). Resend `Idempotency-Key` pula menghalang penghantaran berganda selepas timeout.

### Persediaan

1. **Resend** (https://resend.com):
   - Tambah dan **sahkan domain** anda dengan rekod DNS SPF dan DKIM. Tambah juga rekod DMARC.
   - Tanpa langkah ini, e-mel ke Gmail dan DELIMa akan masuk spam.
   - Cipta API key dengan kebenaran *Sending access* sahaja.
   - Pembekal lain (Postmark, SES) boleh digunakan dengan menukar satu fungsi, `sendViaResend`.

2. **Deploy dan secrets.** Disyorkan: jalankan kerja ini di Cloudflare Worker `kokohub-notify` ([WORKERS.md](WORKERS.md)). Worker tiada URL awam, tiada had CPU 2 s, dan setiap sekolah dicuba semula secara berasingan. Jika anda guna Worker, langkau langkah 2 dan 3 di bawah. Untuk Edge Function:
   ```bash
   supabase functions deploy billing-notify --no-verify-jwt
   supabase secrets set \
     RESEND_API_KEY=re_... \
     EMAIL_FROM='KokoHub <bil@domain-anda.my>' \
     EMAIL_REPLY_TO=sokongan@domain-anda.my \
     CRON_SECRET=$(openssl rand -hex 32)
   ```
   Simpan nilai `CRON_SECRET` itu kerana ia diperlukan dalam langkah 3. `APP_URL` sudah ditetapkan semasa persediaan Billplz.

3. **Jadual (pg_cron, setiap 15 minit).**
   - Aktifkan extension **pg_cron** dan **pg_net** di *Database → Extensions*.
   - Kemudian jalankan dalam SQL Editor:
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<nilai CRON_SECRET>', 'cron_secret');

   select cron.schedule('kokohub-billing-notify', '*/15 * * * *', $$
     select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
              || '/functions/v1/billing-notify',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
       body := '{}'::jsonb,
       timeout_milliseconds := 60000);
   $$);
   ```
   Rahsia disimpan dalam Vault, bukan dalam teks jadual.

4. **Uji:**
   - Set `plan_expires_at` sekolah ujian kepada `now() + interval '6 days'`.
   - Tunggu satu larian (atau panggil fungsi itu secara manual dengan header `x-cron-secret`).
   - Semak `select kind, status, last_error from billing_notifications order by created_at desc;`

### Laporan PAJSK bulanan

Fungsi yang sama (`billing-notify`) juga menghantar laporan PAJSK bulanan. Contoh tajuk: *"PAJSK Mac 2027: 12 murid boleh naik gred dengan satu tindakan"*.

| Perkara | Reka bentuk |
|---|---|
| Kandungan | Jumlah murid yang boleh naik gred, tindakan mengikut jenis, taburan gred. **Pro/percubaan:** 10 murid terdekat dengan tindakan masing-masing, dan butang ke tab Peluang naik gred. **Asas:** jumlah sahaja, dan butang naik taraf ke Pro. |
| Enjin | `_shared/digest.ts` mengimport `src/domain/pajsk.ts` dan `pajskUpgrade.ts`. Formula KPM hanya ada satu salinan, jadi e-mel dan skrin sentiasa sama. |
| Bila | Larian pertama dalam waktu pejabat (08:00–19:59 MYT) setiap bulan, Mac hingga November. Satu baris outbox sebulan (`pajsk_digest:<sekolah>:<YYYY-MM>`). |
| Tidak dihantar | Tiada murid aktif, tiada data PAJSK, atau tiada murid yang boleh naik dengan satu tindakan. Baris direkod sebagai `skipped` beserta sebab, supaya sekolah itu tidak dikira semula setiap 15 minit. Sekolah yang dikunci (tamat melebihi tempoh tangguh) juga tidak menerimanya. |
| Guru penasihat (Pro) | Setiap guru penasihat unit PAJSK (aktif, ada e-mel) menerima satu e-mel bagi semua unitnya: murid unit itu yang boleh naik gred, dengan tindakan yang memang kerja guru itu (ahli aktif, penilaian, kehadiran, program zon/daerah). Ekstra kurikulum ialah urusan PK, jadi tidak dimasukkan. Guru tanpa murid berkaitan tidak menerima e-mel. Maksimum 40 murid setiap e-mel. |
| Kemajuan (bukti nilai) | Setiap larian menyimpan snapshot markah dan gred setiap murid (`pajsk_digest_snapshots`, service role sahaja, simpan 2 tahun). E-mel bulan berikutnya dibuka dengan perbandingan, contohnya *"Sejak laporan Mac 2027: 9 murid naik gred, termasuk 4 daripada senarai bulan lepas. Purata markah murid meningkat 1.8 markah."* PK juga dimaklumkan jika belum ada murid yang naik, atau ada yang turun gred. Guru penasihat hanya menerima berita baik tentang unitnya sendiri. Perbandingan hanya dalam tahun persekolahan yang sama. Snapshot tetap disimpan walaupun e-mel bulan itu dilangkau, termasuk apabila kedua-dua suis e-mel dimatikan: sekolah itu tetap *due*, baris PK direkod sebagai `skipped` (*Laporan kepada PK dimatikan*) sebagai penanda bulan, dan tiada e-mel dihantar (`20261215000000_pajsk_snapshot_always.sql`). Snapshot yang sama membina **Laporan Kemajuan PAJSK** (A4, semua pelan) melalui RPC staf `pajsk_progress_snapshots`. |
| Keselamatan penerima | Alamat guru diambil daripada jadual `teachers` dalam pangkalan data, bukan daripada Edge Function. Hanya penasihat unit PAJSK sekolah itu bagi tahun semasa layak. E-mel PK dan semua e-mel guru direkod dalam satu transaksi. |
| Berhenti langgan | Tetapan → **Laporan e-mel** (admin): `schools.pajsk_digest` (PK) dan `schools.pajsk_digest_advisors` (guru penasihat, Pro). Kedua-duanya bebas. E-mel yang masih menunggu dilangkau sebaik suis dimatikan. Guru tidak boleh berhenti sendiri; e-mel mereka menyatakan bahawa pentadbir boleh mematikannya. |
| Lapuk | Laporan yang masih gagal selepas 3 hari tidak dihantar lewat. |
| Had | 20 sekolah setiap larian (`pajsk_digest_due`). 2,000 sekolah selesai dalam kira-kira 25 jam pada hari pertama bulan. |
| Ralat | Ralat membaca data dicuba semula pada larian berikutnya. Ralat membina laporan direkod sebagai `skipped` dan kelihatan di Konsol Platform. Kegagalan langkah ini tidak menghalang peringatan dan resit. |

> **Perlu disemak semasa deploy pertama:** `billing-notify` kini mengimport fail dari `src/domain` (di luar `supabase/functions`). `deno check` dan ujian Deno lulus. Namun belum disahkan bahawa `supabase functions deploy` membungkus fail di luar folder `functions` dalam versi CLI anda. Deploy ke projek staging dahulu dan panggil fungsi itu sekali. Jika ia gagal dengan *Module not found*, naik taraf Supabase CLI, atau beritahu saya untuk menambah langkah salin fail sebelum deploy.

### Pemantauan

- Konsol Platform → **E-mel**: status setiap e-mel, bilangan cubaan dan ralat terakhir.
- `select * from cron.job_run_details order by start_time desc limit 20;` menunjukkan sama ada jadual berjalan.
- `status = 'skipped'` dengan ralat "Tiada e-mel pentadbir" bermaksud sekolah itu tiada e-mel admin/PK yang sah. Hubungi sekolah tersebut.

## Selepas ini (pengebilan)

- Kupon / diskaun duta (program rujukan guru).
- Pelan Pro apabila PAJSK, sijil dan portal murid siap.
- Laporan hasil bulanan (MRR / kadar pembaharuan) dalam Konsol Platform.
