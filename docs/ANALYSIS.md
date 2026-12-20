# Analisis Reverse-Engineering: MHG KoKuReport → KokoHub

> Tujuan: kaji fungsi sistem asal (berdasarkan halaman produk awam), kenal pasti kelemahan,
> dan reka semula sebagai SaaS berbilang sekolah yang lebih selamat, mudah diselenggara dan boleh dijual secara berulang.
> Tiada kod, aset atau jenama sistem asal digunakan. KokoHub dibina dari awal.

---

## 1. Inventori fungsi sistem asal (15 modul)

| # | Modul | Pengguna | Fungsi utama | KokoHub fasa 1 |
|---|-------|----------|--------------|:--:|
| 1 | Dashboard | Semua | Purata kehadiran, liputan pelaporan, trend bulanan, laporan terkini, unit belum melapor, murid < 50% | ✅ dipertingkat |
| 2 | Isi Laporan | Guru | Borang perjumpaan, kehadiran, aktiviti, 2 gambar, PIKeBM/Sivik/KBAT, no. perjumpaan auto | ✅ dipertingkat |
| 3 | Rekod Laporan | Guru/Pentadbir | Buka PDF, edit, cetak kehadiran, jana semula | ✅ |
| 4 | Isi OPR Program | Guru | Program/kejohanan, pencapaian individu/berkumpulan, 8 gambar, lampiran | ✅ |
| 5 | OPR & Pencapaian | Semua | Senarai OPR, PDF, sijil, hantar Telegram | ✅ sijil dengan QR pengesahan (Telegram → fasa 2) |
| 6 | Galeri & Buletin | Warga sekolah | Paparan aktiviti terkini | ⏳ fasa 2 |
| 7 | Profil Unit | Pentadbir | Guru, ahli, carta organisasi, laporan, dokumen | ✅ (dokumen → e-Fail) |
| 8 | Urus Murid & Guru | Pentadbir | Cari, edit, tukar unit, pindah murid, ekstrakurikulum | ✅ |
| 9 | Profil Murid | Pentadbir | Kehadiran, jawatan, pencapaian, eksport PDF | ✅ |
| 10 | Semakan Rekod Murid | Guru | Sahkan/tolak rekod luar murid | ⏳ fasa 2 |
| 11 | Portal & Pendaftaran | Murid | Log masuk No. KP, pendaftaran unit kendiri dengan had | ⏳ fasa 2 (log masuk selamat) |
| 12 | Laporan & Cetakan | Pentadbir | Laporan tahunan unit, analisis kelas, kad keahlian | ✅ analisis kelas, Laporan Tahunan Unit (aliran semakan & pengesahan PK), Kad Keahlian |
| 13 | e-Fail Dokumen | Pentadbir | Minit, takwim, AJK mengikut unit | ⏳ fasa 2 |
| 14 | Persediaan Sistem | Pentadbir | Senarai semak, import IDME/Excel | ✅ (onboarding + import) |
| 15 | Tetapan | Pentadbir | Profil sekolah, kata laluan, Telegram, naik tahun, arkib | ✅ (tanpa kata laluan kongsi) |

---

## 2. Kelemahan sistem asal (punca dan kesan)

| Kelemahan | Punca | Risiko / kesan |
|-----------|-------|----------------|
| **Satu kata laluan pentadbir dikongsi** | Apps Script tanpa identiti pengguna | Tiada akauntabiliti. Kata laluan tersebar apabila guru bertukar. Tidak boleh tarik balik akses seorang individu. |
| **Guru tidak log masuk** | Pautan terbuka di Google Sites | Sesiapa yang ada pautan boleh isi atau ubah laporan. Tiada jejak siapa buat apa. |
| **Portal murid log masuk dengan No. KP sahaja** | No. KP dianggap rahsia | No. KP **bukan** rahsia (tertera pada banyak dokumen). Ini pendedahan data peribadi di bawah PDPA 2010. |
| **Bergantung pada kuota Apps Script** | Had masa larian 6 min, kuota harian | Lambat atau gagal pada sekolah besar (>1500 murid) dan musim puncak. |
| **Kemas kini = pasang semula** | Setiap sekolah ada salinan kod sendiri | Pembaikan pepijat tidak sampai kepada semua pelanggan. Versi berpecah. Kos sokongan tinggi. |
| **Tiada log audit** | Tiada lapisan pangkalan data | Tidak boleh siasat jika data hilang atau diubah. |
| **Harga sekali bayar RM25/RM50** | Model jualan fail | Tiada hasil berulang untuk membiayai sokongan dan pembangunan. Tidak mampan. |
| **Pengesahan bayaran manual** | QR + muat naik slip + e-mel kod | Lambat, tidak boleh skala, terdedah kepada slip palsu. |
| **Data berselerak dalam Sheets/Drive** | Spreadsheet sebagai pangkalan data | Tiada kekangan integriti (pendua, rujukan patah). Analitik merentas sekolah (PPD/JPN) mustahil. |

---

## 3. Penambahbaikan dalam KokoHub

### 3.1 Keselamatan dan privasi (keutamaan #1)

| Asal | KokoHub | Kenapa |
|------|---------|--------|
| Kata laluan kongsi | Akaun individu (Google DELIMa / pautan e-mel) + peranan `admin` / `pk` / `teacher` | Akauntabiliti, boleh tarik balik akses seorang |
| Guru tanpa log masuk | Guru hanya boleh urus **unit yang dinasihati** (dikuatkuasa RLS di pangkalan data, bukan UI) | UI boleh dipintas. Pangkalan data tidak. |
| No. KP dalam jadual murid | Jadual berasingan `student_identities`, hanya staf boleh baca | Guru biasa tidak perlu tahu No. KP. Minimum pendedahan (PDPA). |
| Tiada audit | Pencetus `audit_log` pada setiap jadual penting | Siasatan, pematuhan |
| — | FK komposit `(school_id, id)` | Rujukan silang antara sekolah **mustahil** di peringkat skema, walaupun ada pepijat kod |
| — | Gambar dalam bucket peribadi, laluan `{school_id}/...`, URL bertandatangan | Gambar murid tidak boleh diakses awam |
| — | Pengawal "admin terakhir" | Sekolah tidak boleh terkunci daripada sistem sendiri |
| — | Eksport CSV dengan pengawal formula injection | Elak serangan `=HYPERLINK(...)` apabila dibuka dalam Excel |

**Ujian:** 37 ujian RLS automatik (`npm run test:db`) membuktikan pengasingan sekolah, skop guru, PDPA, storan dan pengawal admin.

### 3.2 Pengalaman pengguna

- Laporan perjumpaan:
  - Senarai semak langsung.
  - Draf autosimpan.
  - Nombor perjumpaan auto dengan sekatan pendua.
  - Tanda semua hadir.
  - Pengesahan oleh PK.
- Gambar dipotong 4:3 dan dimampatkan **dalam pelayar** sebelum dimuat naik. Jimat storan dan data mudah alih guru.
- PDF dijana daripada paparan cetak A4 (`window.print`). Tiada perkhidmatan pelayan, sentiasa sama dengan data terkini.
- Import IDME/Excel:
  - Tampal terus dari Excel.
  - Pengesanan lajur automatik.
  - Jantina diterbitkan daripada No. KP.
  - Tingkatan diterbitkan daripada nama kelas.
  - **Idempotent**: import semula mengemas kini, tidak menduakan.
- Naik tahun atomik:
  - Murid tingkatan akhir → `tamat`.
  - Keahlian Rumah Sukan dan guru penasihat dibawa ke tahun baharu.
  - Data lama kekal sebagai arkib dan boleh dilihat melalui pemilih tahun.
- Mod demo tanpa pelayan (`?demo`) untuk jualan dan latihan.

### 3.3 Seni bina

```
Pelayar (React SPA, statik)
   │  Repo (antara muka)
   ├── PostgrestRepo ──► mana-mana PostgREST: Postgres + RLS (Supabase hari ini, Neon esok)
   │      ├── AuthProvider ──► Supabase Auth, atau Worker kokohub-auth (Better Auth)
   │      └── MediaClient  ──► Worker R2 (VITE_MEDIA_URL) atau Supabase Storage
   └── DemoRepo      ──► localStorage (mencerminkan peraturan RLS)
```

| Keputusan | Manfaat | Risiko / kos | Alternatif ditolak |
|-----------|---------|--------------|--------------------|
| **Supabase (Postgres + RLS)** | Keselamatan di lapisan data, SQL untuk analitik, tiada pelayan untuk diurus | Bergantung pada vendor (dikurangkan kerana Postgres standard dan boleh dihoskan sendiri) | Firebase (tiada SQL/join, peraturan sukar diuji); pelayan Node sendiri (kos ops) |
| **Multi-tenant satu pangkalan data** (`school_id` di setiap baris) | Satu kemas kini untuk semua sekolah, analitik PPD mudah | Pepijat RLS = kebocoran. Dikurangkan dengan FK komposit dan 37 ujian. | Satu pangkalan data setiap sekolah (kos dan ops berganda) |
| **RPC atomik** (`save_meeting`, `import_students`, `promote_year`) | Tiada separuh simpan, validasi di pelayan | Logik dalam SQL lebih sukar diuji | Banyak panggilan REST dari klien (tidak atomik) |
| **Corak Repo (port/adapter)** | Mod demo percuma, mudah diuji, boleh tukar backend | Dua pelaksanaan perlu diselaraskan | Panggil Supabase terus dari komponen |
| **Kebergantungan minimum** (React + supabase-js sahaja) | Bundle ~113 KB gzip, permukaan serangan kecil, mudah diselenggara | Carta dan router ditulis sendiri | Chart.js, React Router, UI kit (lebih berat) |
| **PDF = paparan cetak** | Tiada kos pelayan, sentiasa terkini | Rupa bergantung sedikit pada pelayar (diuji pada Chromium) | Jana PDF di pelayan (Puppeteer/Edge Function: kos, kerumitan) |

---

## 4. Pelan fasa 2 (ikut nilai perniagaan)

| Keutamaan | Fungsi | Nilai | Usaha |
|:--:|--------|-------|:--:|
| 1 | ✅ **Pengebilan** — siap: langganan 1/3 tahun, Billplz (FPX/DuitNow), sebut harga LO, konsol operator. Lihat [`BILLING.md`](BILLING.md) | Hasil berulang, hapus semakan slip manual | S |
| 2 | ✅ **Laporan Tahunan Unit + Kad Keahlian** — siap: data dijana automatik daripada rekod, ulasan guru penasihat (draf → dihantar → disahkan PK), senarai semak kelengkapan, cetak satu/semua unit, kad saiz ID-1 (10 per A4) ikut kelas/unit/murid | Permintaan musim akhir tahun, sebab kuat untuk beli | S |
| 3 | ✅ **Sijil** — siap: penyertaan/pencapaian dijana daripada OPR (idempotent), snapshot tidak boleh diubah, siri `SJL-tahun-0001`, QR pengesahan awam (tanpa log masuk, hanya medan bercetak), batal + jana semula, nama Pengetua/PK di Tetapan | Ciri jualan yang kelihatan; ibu bapa imbas QR = pemasaran percuma | S |
| 4 | **Portal Murid** (log masuk selamat: kod sekali guna/QR dari guru, **bukan** No. KP) + pendaftaran unit dengan had keahlian | Kurangkan kerja guru di awal tahun | M |
| 5 | **Semakan rekod luar murid** (sahkan/tolak/kembalikan) | Lengkapkan profil PAJSK | M |
| 6 | ✅ **Enjin markah PAJSK** — siap: 6 elemen (jawatan, peringkat, komitmen, sumbangan, kehadiran, pencapaian), 4 dikira automatik daripada rekod, purata 2 komponen terbaik → /100 → gred A–E/TL; rubrik boleh diubah per sekolah per tahun dengan aliran sahkan (edit = batal pengesahan, slip DRAF); grid penilaian guru penasihat; slip A4, CSV rumusan, eksport SPPB (susunan borang SPPB Modul PAJSK), peluang naik gred (Pro), laporan e-mel bulanan kepada PK dan setiap guru penasihat. Jadual lalai kini ikut Garis Panduan PAJSK-SM KPM (lihat [PAJSK.md](PAJSK.md)), termasuk ekstra kurikulum dan jenis penglibatan I/II/III. Pengesahan rubrik & slip rasmi = Pelan Pro. | Pembeza utama berbanding pesaing | M |
| 7 | **e-Fail** (minit, takwim, AJK; bucket sedia ada) | Pematuhan audit nazir | S |
| 8 | **Notifikasi Telegram/WhatsApp** (laporan baharu, unit lewat) | Penglibatan harian | S |
| 9 | **Galeri & Buletin** awam | Pemasaran sekolah | S |
| 10 | **Dashboard PPD/JPN** (agregat merentas sekolah, tanpa data peribadi) | Jualan pukal B2G, harga lebih tinggi | L |

---

## 5. Nasihat perniagaan

### Harga (cadangan)

| Pelan | Harga | Kandungan |
|-------|-------|-----------|
| Percubaan | Percuma 30 hari | Semua fungsi teras |
| Sekolah | **RM199–299 / tahun** | Fungsi teras, 5 GB gambar, sokongan e-mel |
| Sekolah Pro | **RM449 / tahun** (RM1,099 / 3 tahun) — dilaksanakan | + PAJSK rasmi (pengesahan rubrik, slip tanpa DRAF); kemudian portal murid, Telegram |
| PPD / JPN | Rundingan (cth. RM150/sekolah/tahun, min. 20 sekolah) | + dashboard daerah, latihan, SLA |

**Kenapa naikkan daripada RM25/50:**
1. Kos sebenar sokongan dan hosting adalah berulang.
2. Pembeli ialah sekolah (peruntukan PIBG/kokurikulum), bukan guru individu. RM250 setahun ialah ±RM0.20 setiap murid.
3. Nilai masa: Setiausaha jimat berjam-jam setiap minggu.
4. Harga terlalu murah menandakan "projek sampingan" dan mengurangkan kepercayaan pentadbir.

### Strategi pasaran

- **Mula dengan satu daerah.** Demo kepada PK Kokurikulum dalam mesyuarat PPD. Satu PPD bermaksud 30–80 sekolah.
- **Pengaruh guru.** Program duta dengan diskaun 1 tahun untuk guru yang membawa 3 sekolah.
- **Mod demo** pada halaman pendaratan. Pengguna boleh cuba tanpa daftar.
- **Kepercayaan.** Halaman privasi PDPA, lokasi data (rantau Singapura), log audit dan "data boleh dieksport bila-bila masa".
- **Kitaran jualan:**
  - Jual sebelum Januari (pendaftaran unit).
  - Jual semula sebelum Oktober (laporan tahunan).

### Metrik untuk dipantau

- **Aktivasi:** % sekolah yang mengimport murid dan menghantar laporan pertama dalam 7 hari.
- **Penggunaan:** % unit yang melapor setiap minggu.
- **Pengekalan:** kadar pembaharuan tahunan. Sasaran > 85%.
- **CAC vs LTV:** kos demo/latihan berbanding hasil 3 tahun.

---

## 6. Risiko dan langkah mitigasi

| Risiko | Mitigasi |
|--------|----------|
| KPM keluarkan sistem rasmi percuma | Fokus pada nilai di luar pematuhan: PAJSK auto, analitik, sijil. Sediakan eksport ke format sistem rasmi. |
| PDPA / data murid | No. KP diasingkan, RLS, audit, DPA bertulis dengan sekolah, rantau data didokumenkan |
| Kebergantungan pada Supabase | Postgres standard. Migrasi SQL dalam repo. Boleh dihoskan sendiri. |
| Sekolah tiada akaun Google/e-mel guru | Log masuk pautan e-mel (magic link) disokong. Jemputan melalui e-mel. |
