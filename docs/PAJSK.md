# PAJSK dalam KokoHub

Sumber: *Garis Panduan Pentaksiran Aktiviti Jasmani, Sukan dan Kokurikulum Sekolah Menengah Tingkatan 1–5 & Calon STAM (PAJSK-SM)*, KPM, laman `moe.gov.my`. Nombor jadual di bawah merujuk dokumen itu. Jadual lalai ialah data dalam `src/domain/pajsk.ts` (`DEFAULT_PAJSK_RUBRIC`). Setiap sekolah boleh mengubahnya dan perlu mengesahkannya untuk setiap tahun.

## Elemen (Jadual 2): 110 markah bagi setiap komponen (KP, PBB, SP)

| Elemen | Maks | Sumber dalam KokoHub | Jadual KPM |
|---|---|---|---|
| Jawatan | 10 | Jawatan dalam carta organisasi unit. Ahli biasa mendapat 2, atau 4 jika guru menanda "Aktif". | 3 (KP/SP), 4–6 (PBB, ikut pangkat) |
| Penglibatan | 20 | OPR komponen itu: peringkat × jenis I/II/III setiap murid. Peringkat sekolah = 0. | 3.1.2 |
| Komitmen | 10 | Diisi guru penasihat (maksimum 4 aspek; panduan dipaparkan dalam grid). | 8 |
| Khidmat sumbangan | 10 | Diisi guru penasihat (10 / 10 / 8 / 5). | 9 |
| Kehadiran | 40 | Laporan perjumpaan: 3.33 × bilangan hadir, 40 pada kehadiran ke-12. | 10A |
| Pencapaian | 20 | Tempat terbaik dalam OPR: Johan hingga Kelima × peringkat. | 3.1.3 |

## Markah akhir

1. Ambil 2 jumlah komponen terbaik. Komponen yang tiada dikira 0, supaya menyertai kurang tidak menaikkan purata.
2. Purata ÷ 110 × 100 (seksyen 7).
3. Tambah **ekstra kurikulum**, iaitu satu elemen tertinggi, maksimum 10 (seksyen 3.2). Jumlah dihadkan kepada 100.
4. Tentukan gred: A 80, B 60, C 40, D 20, E bawah 20. Murid tanpa sebarang penglibatan diberi TL.

## Tafsiran (nilai lalai yang tidak dinyatakan jelas oleh KPM; boleh diubah dalam rubrik)

| Perkara | Nilai lalai | Sebab |
|---|---|---|
| Pencapaian peringkat **Zon** dan **Bahagian** | Sama dengan baris Daerah | Jadual pencapaian KPM hanya menyenaraikan Sekolah, Daerah, Negeri, Kebangsaan dan Antarabangsa. |
| Contoh pengiraan KPM (Jadual 20): 64 + 5 = 69 | Purata ditukar ke 100 dahulu, kemudian ekstra ditambah, dengan had 100 | Inilah satu-satunya susunan yang sepadan dengan contoh KPM dan jadual penukaran 110 → 100. |
| Pangkat PBB yang bercanggah (cth. Sarjan: kebanyakan pasukan 7, Briged Putera 8; Koperal Kadet: APM 6, SJAM 7) | Nilai majoriti | Sekolah boleh menambah baris khusus (cth. `SARJAN BP` = 8) dan menggunakan nama itu dalam carta organisasi. |
| Sinonim jawatan (PRESIDEN, KETUA, NAIB KAPTEN, AJK) | Diberi nilai yang sama dengan jawatan setara dalam Jadual 3 | Nama jawatan sebenar di sekolah berbeza-beza. |
| Kehadiran 7 kali | 23.31 | Jadual 10A tertulis 23.21, tetapi itu tidak sepadan dengan 7 × 3.33; besar kemungkinan salah taip. |

## Belum disokong

- **Sekolah rendah (PAJSK-SR)**: jadual SR tidak dapat dimuat turun (tapak KPM menyekat akses automatik). Sekolah rendah mendapat amaran supaya menyemak jadual sebelum mengesahkan.
- **CGPA dan markah 10%**: purata kumulatif beberapa tahun, untuk kemasukan IPTA.
- **SEGAK**.
- **"Hadir dengan kebenaran"** (menyertai aktiviti lain yang diluluskan sekolah): belum ada status kehadiran khas. Buat masa ini, guru menanda murid itu sebagai hadir.
- **Sukan individu sahaja untuk tempat ke-4/ke-5**: dipaparkan sebagai panduan, tetapi tidak dikuatkuasakan.

## Hubungan dengan sistem PAJSK KPM (SPPB)

Rekod rasmi PAJSK dibuat dalam **SPPB (Sistem Pengurusan Pentaksiran Bersepadu), Modul PAJSK**, melalui log masuk idMe. Guru penasihat dan guru kelas mengisi skor mengikut peranan masing-masing. Slip KokoHub ialah **rumusan sekolah**: bukti dan semakan sebelum markah dimasukkan ke SPPB.

Pada 16 Mei 2026, KPM memansuhkan perekodan kokurikulum secara manual. Sekolah diberi autonomi untuk mengurus perekodan mengikut kesesuaian sebelum merekod dalam sistem PAJSK, dan KPM mengarahkan supaya PAJSK disepadukan dengan APDM. Laporan berita tidak menyatakan jadual pelaksanaannya.

### Eksport SPPB

SPPB tidak menyediakan import pukal; guru mengisi borang setiap murid secara manual. Borang itu mempunyai satu tab bagi setiap jenis aktiviti (**Kelab dan Persatuan, Badan Beruniform, Sukan dan Permainan, Ekstra Kurikulum**). Setiap tab mengandungi medan Jawatan, Pelibatan, Komitmen, Khidmat sumbangan, Kehadiran dan Pencapaian.

Fail yang dijana oleh butang **Eksport SPPB** (`src/domain/sppb.ts`):

- Satu baris bagi setiap murid × tab, disusun ikut kelas, nama, kemudian susunan tab SPPB.
- Setiap baris membawa **pilihan yang perlu dibuat dalam SPPB** (jawatan, peringkat dan jenis I/II/III pelibatan, tempat × peringkat pencapaian, bilangan kehadiran) di sebelah markah KokoHub. Guru boleh menaipnya, kemudian menyemak jumlah yang dikira SPPB.
- No. KP ditulis `######-##-####` supaya Excel menyimpannya sebagai teks. Lajur ini hanya diisi untuk pentadbir dan PK.
- Komitmen dan sumbangan yang belum dinilai dibiarkan kosong (bukan 0). Lajur **Semakan** menyatakan "Sedia" atau perkara yang perlu disemak, contohnya perjumpaan kurang daripada 12.
- Ditapis ikut kelas (tab Markah murid) atau ikut unit (tab Penilaian unit, untuk guru penasihat).

Susunan medan diambil daripada panduan guru yang diterbitkan pihak ketiga, kerana manual pengguna SPPB tidak dapat diakses secara awam. Sahkan susunannya dengan skrin SPPB sebenar sebelum dijadikan bahan jualan.

### Peluang naik gred (Pelan Pro)

Tab **Peluang naik gred** (`src/domain/pajskUpgrade.ts`) menyenaraikan murid yang kurang 5 markah atau kurang daripada gred seterusnya. Bagi setiap murid, ia menunjukkan **satu tindakan** yang sudah mencukupi untuk naik gred:

| Tindakan | Siapa | Contoh cadangan |
|---|---|---|
| Tanda ahli aktif | Guru penasihat | Tanda ahli aktif (KADET POLIS, KELAB ROBOTIK) |
| Lengkapkan penilaian | Guru penasihat | Nilai komitmen + sumbangan, sekurang-kurangnya 4 markah |
| Hadir perjumpaan | Murid / guru | Hadir 2 perjumpaan lagi (PENGAKAP) |
| Penglibatan luar sekolah | SU / guru | Sertai 1 program peringkat zon sebagai peserta |
| Ekstra kurikulum | PK | Ekstra kurikulum 3 markah |

Peraturan:
- Setiap cadangan disemak dengan `scoreFromTotals`, iaitu fungsi yang sama digunakan oleh enjin markah, supaya sistem tidak menjanjikan gred yang tidak akan diberi oleh pengiraan sebenar. Ujian E2E menjalankan satu cadangan dan menyemak gred murid itu benar-benar naik.
- Cadangan penglibatan dihadkan kepada peringkat **zon/daerah**. Peringkat lebih tinggi bergantung pada kemenangan terlebih dahulu, jadi bukan tindakan yang boleh diatur sekolah.
- Murid yang jaraknya lebih daripada 5 markah tidak disenaraikan, kerana "satu tindakan" untuk mereka bermaksud sesuatu yang besar, contohnya 8 markah ekstra.
- Pelan Asas hanya melihat jumlah murid. Senarai nama dan tindakan ialah ciri Pro. Sekatan ini dibuat di skrin sahaja (data asas sekolah tetap terbuka), kerana ini ciri analisis, bukan data sekolah.

### Laporan e-mel bulanan

Setiap bulan (Mac–November), pentadbir dan PK menerima ringkasan tab ini melalui e-mel: berapa murid boleh naik gred dengan satu tindakan, dan tindakan apa. Pelan Pro menerima 10 nama murid terdekat. Pelan Asas menerima jumlah dan pautan naik taraf.

Dalam Pelan Pro, **setiap guru penasihat** juga menerima senarai murid unitnya sendiri, dengan tindakan yang boleh diambil oleh guru itu. Ini penting kerana tindakan (tanda ahli aktif, penilaian, kehadiran) dibuat oleh guru penasihat, bukan PK. Senarai yang perlu dipanjangkan secara manual biasanya tersangkut. E-mel ini menggunakan enjin yang sama. Butiran: [BILLING.md → Laporan PAJSK bulanan](BILLING.md#laporan-pajsk-bulanan).

Mulai bulan kedua, e-mel dibuka dengan **kemajuan sejak laporan lepas**: berapa murid naik gred, berapa daripadanya ada dalam senarai bulan lepas, dan perubahan purata markah. Ini bukti nilai dalam angka sekolah sendiri, yang boleh dipetik oleh PK semasa memperbaharui langganan.

### Laporan Kemajuan PAJSK (A4)

Butang **Laporan kemajuan** pada kad *Taburan gred* (staf sahaja, `#/pajsk/kemajuan`) mencetak kemajuan sepanjang tahun:

| Bahagian | Isi |
|---|---|
| Ringkasan | Murid naik gred, berapa daripadanya pernah dalam senarai "satu tindakan lagi", purata perubahan markah, peratus gred A/B dahulu dan sekarang |
| 1. Taburan gred mengikut bulan | Satu baris bagi setiap gambaran bulanan, baris *Sekarang* (markah semasa), dan baris *Perubahan* |
| 2. Unit paling aktif | Disusun mengikut bilangan perjumpaan, dengan bilangan ahli yang naik gred sebagai konteks |
| Lampiran | Senarai murid yang naik gred (30 sehelai), gred dan markah dahulu dan sekarang |

Peraturan:

- Setiap murid dibanding dari gambaran pertamanya. Murid yang mula dinilai pada bulan Jun dibanding dari bulan Jun.
- "Dalam senarai" dikira hanya jika murid berada dalam senarai semasa masih pada gred asalnya, iaitu senarai itu menunjuk kepada langkah yang kemudiannya diambil.
- Unit RS tidak disenaraikan. Unit disusun mengikut perjumpaan kerana gred ialah hasil semua komponen, bukan sumbangan satu unit.
- Gambaran disimpan setiap bulan bagi setiap sekolah yang pelannya belum dikunci, **walaupun kedua-dua laporan e-mel dimatikan**. Jika tidak, sekolah yang mematikan e-mel akan mendapat laporan kosong pada November, iaitu bulan keputusan belanjawan. Sebelum gambaran pertama, halaman ini menerangkan sebabnya.

Tafsiran: markah awal tahun rendah kerana kehadiran, penilaian dan ekstra belum direkod. Kenaikan menggambarkan penglibatan dan kelengkapan rekod, dan nota pada laporan menyatakan hal ini supaya angka tidak dibaca berlebihan.

Akses: RPC `pajsk_progress_snapshots` (`app.is_staff`). Jadual gambaran kekal service role sahaja. Dalam demo, gambaran Mac–November dibina semula daripada rekod bertarikh (`src/data/demoSnapshots.ts`).

Kenapa: tab ini hanya berguna jika dibuka. E-mel bulanan membawa PK kembali ke sistem dengan satu angka yang boleh diambil tindakan, dan itu memacu pembaharuan langganan.

### Implikasi markah (penting untuk demo dan jualan)

Ikut jadual KPM, ahli biasa yang hadir penuh, tanpa penglibatan di luar sekolah dan tanpa ekstra kurikulum, hanya mencapai sekitar **58/100 (gred C)**: jawatan 4, komitmen 10, sumbangan 10 dan kehadiran 40, iaitu 64 daripada 110. Gred B memerlukan sekurang-kurangnya satu penglibatan peringkat zon atau lebih tinggi, jawatan, atau ekstra kurikulum. Data demo mencerminkan hal ini: kebanyakan murid mendapat C, kira-kira seperlima B, dan gred D datang daripada penilaian yang belum lengkap.

## Pelan

| | Asas | Pro / PPD / percubaan |
|---|---|---|
| Kira markah, penilaian guru, ekstra kurikulum, CSV | ✅ | ✅ |
| Sahkan rubrik (RPC `save_pajsk_rubric`, ralat KH403) | ❌ | ✅ |
| Slip tanpa tanda DRAF | ❌ | ✅ (selepas rubrik disahkan) |
| Peluang naik gred: senarai murid dan tindakan | Jumlah sahaja | ✅ |
| Laporan PAJSK bulanan melalui e-mel | Jumlah + pautan naik taraf | 10 murid terdekat + tindakan |
| E-mel bulanan kepada setiap guru penasihat | ❌ | ✅ |
