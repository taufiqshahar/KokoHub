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

## Hubungan dengan sistem PAJSK KPM

Rekod rasmi PAJSK tetap dibuat dalam sistem dalam talian KPM. Slip KokoHub ialah **rumusan sekolah** (bukti dan semakan sebelum markah dimasukkan ke sistem KPM). Fail CSV menyenaraikan setiap elemen bagi setiap komponen supaya memasukkan markah lebih cepat.

## Pelan

| | Asas | Pro / PPD / percubaan |
|---|---|---|
| Kira markah, penilaian guru, ekstra kurikulum, CSV | ✅ | ✅ |
| Sahkan rubrik (RPC `save_pajsk_rubric`, ralat KH403) | ❌ | ✅ |
| Slip tanpa tanda DRAF | ❌ | ✅ (selepas rubrik disahkan) |
