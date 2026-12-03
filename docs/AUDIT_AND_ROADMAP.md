# Audit Nusantara Wealth — Keamanan, Proses Akuntansi, Web App, Analitik & Monetisasi

> **Tanggal audit:** 2 Desember 2026 · **Metode:** pembacaan kode statis (`server.ts`, `src/server/api.ts`, `src/db/*`, `src/apiClient.ts`, `src/App.tsx`, `public/sw.js`, komponen UI), `npm audit --omit=dev`, dan eksekusi unit test (24 lulus). **Tidak ada serangan/uji destruktif yang dijalankan terhadap database nyata.**
> **Lensa:** SaaS Launch & Revenue · Web App Builder · Data Analytics · Analytics Tracking.

---

## 1. Ringkasan Eksekutif

Fondasi akuntansi aplikasi (jurnal double-entry, neraca saldo COA, rekonsiliasi berbukti, skenario pencairan pinjaman) **sudah kuat dan teruji**. Risiko terbesar justru ada di **lapisan identitas & sinkronisasi**: server mempercayai header `X-User-Id` dari klien tanpa token/sesi, dan query penghapusan pada `POST /api/db/sync` memakai pola `LIKE` yang bisa menyapu data pengguna lain. Selain itu aplikasi **belum memiliki instrumentasi analitik sama sekali**, **belum memiliki mekanisme monetisasi** (semua pengguna di-set `isPremium: true`), dan 21 endpoint AI terbuka tanpa autentikasi/kuota.

| Area | Status | Catatan singkat |
| :--- | :---: | :--- |
| Integritas akuntansi (ledger & 7-pilar audit) | 🟢 Baik | 66/66 unit test lulus (9 suite); validasi jurnal server-side (A2) & Period Lock aktif |
| Keamanan & multi-tenant | 🟢 Membaik (S1/S2/S3/S4/S6/S7 Selesai) | Cookie `nw_session` `HttpOnly` HMAC-SHA256, hapus `LIKE` lintas-tenant, `sync_revision` (`409`), rate limiter aktif; tersisa S5 (`npm audit fix`) & S8/S9/S10 lanjutan |
| Biaya & penyalahgunaan AI | 🟡 Membaik (S4 Auth & Rate Limit Aktif) | 21 endpoint AI kini wajib sesi & berbatas 60 req/15 mnt; minimisasi payload & kuota paket masih di backlog |
| Kualitas data AI | 🟡 Membaik (D1 Parsing Selesai) | `/api/parse-natural-transaction` tidak lagi mengisi Rp 50.000 fiktif dan menampilkan peringatan `isFallback` jujur; validasi Zod penuh di backlog (D2) |
| Performa & maintainability web | 🟡 Sedang | Bundle ~4,1 MB tanpa code-split; file 3,5–5,6 rb baris |
| Analitik produk | 🔴 Broken | Measurement Readiness Index ≈ **10/100** |
| Monetisasi | 🔴 Belum ada | Tidak ada paywall/pembayaran/kuota |

---

## 2. Temuan Keamanan (berperingkat)

> Bukti ditulis sebagai `berkas:baris` pada kondisi kode saat audit.

| ID | Severity | Temuan | Bukti | Dampak | Perbaikan yang disarankan |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **S1** | 🔴 Kritis | **Tidak ada autentikasi sesi.** Identitas hanya header `X-User-Id` buatan klien; login tidak menerbitkan token. ID pengguna berpola `user-${Date.now()}` (dapat ditebak). `ensureUserExists` otomatis membuat user **premium** untuk ID sembarang. | `src/server/api.ts:943-955`, `:374-416`; ID di register | Siapa pun yang mengetahui/menebak ID dapat membaca, menimpa, atau menghapus seluruh data keuangan pengguna lain. | Terbitkan sesi/JWT (cookie `HttpOnly; Secure; SameSite=Lax`) saat login; middleware memverifikasi token dan menurunkan `userId` **dari token**, bukan header. ID pengguna → `crypto.randomUUID()`. Hapus auto-provision di `ensureUserExists`. |
| **S2** | 🔴 Kritis | **Wildcard `LIKE` lintas-tenant pada `POST /sync`.** `account_id LIKE ${userId + '_%'}` — karakter `_` di SQL `LIKE` adalah *wildcard satu karakter*. Kombinasi dengan S1: permintaan dengan `X-User-Id: user-` membuat pola `user-_%` yang cocok dengan ID baris **semua** pengguna (`user-<id>_acc-1`, …), sehingga `DELETE FROM transactions/recurring_transactions/debt_payments/investment_price_history` dapat menyapu data pengguna lain. `ensureUserScopedId` juga memakai `startsWith(userId)` (aliasing prefix). | `src/server/api.ts:1189, 1203, 1211, 1219, 1244-1247` | Kehilangan data massal lintas pengguna. *Diturunkan dari pembacaan kode; tidak diuji pada DB nyata karena destruktif — reproduksi hanya di DB uji.* | Hapus semua klausa `LIKE`/`NOT EXISTS` "yatim"; hapus **hanya** `WHERE user_id = $1` (tambahkan kolom `user_id` pada tabel anak yang belum punya). Validasi format `userId` (`^[a-z0-9-]{8,64}$`) dan ganti `startsWith` dengan perbandingan prefix persis `userId + '_'`. Tambahkan test integrasi dua-tenant. |
| **S3** | 🟠 Tinggi | **Akun demo berkredensial publik di-seed tanpa syarat**: `ariesD` / `123456` dibuat setiap startup, termasuk produksi. | `src/server/api.ts:349-355` | Akun siap-pakai dengan kata sandi lemah yang diketahui publik. | Seed hanya bila `NODE_ENV !== 'production'` atau `SEED_DEMO_USER=true`; kata sandi dari env, bukan literal. |
| **S4** | 🟠 Tinggi | **21 endpoint AI tanpa autentikasi, tanpa rate-limit & kuota**; body hingga 5 MB; **seluruh riwayat transaksi** (`JSON.stringify(transactions)`) dikirim ke Gemini tanpa persetujuan eksplisit/minimisasi data. | `server.ts:322-3404`, `server.ts:25`, mis. `:344` | Penyalahgunaan kuota/biaya Gemini; risiko privasi & kepatuhan UU PDP. | Wajibkan token pada `/api/*`; `express-rate-limit` per user/IP; kuota harian per paket; turunkan data (agregat per kategori/bulan, tanpa deskripsi bebas); tampilkan persetujuan sebelum pemakaian AI pertama. |
| **S5** | 🟠 Tinggi | **Dependensi rentan** (`npm audit --omit=dev`): 10 kerentanan — **1 critical** (`proxy-addr` spoofing IP), **7 high** (`body-parser` DoS, `vite`, `ws`, `postcss`, `nanoid`, `source-map-js`, `browserslist`), 2 moderate. `vite` berada di `dependencies` produksi. | `package.json`, output `npm audit` | DoS & eksposur file pada server dev/prod. | `npm audit fix` lalu uji ulang; pindahkan `vite` ke `devDependencies`/pastikan produksi tidak memakai mode middleware; jadwalkan Dependabot. |
| **S6** | 🟠 Tinggi | **Simpan penuh *last-write-wins* tanpa versi**: `POST /sync` menghapus semua lalu menyisipkan ulang; tidak ada ETag/`updatedAt`/`If-Match`. Tab/perangkat kedua dengan state basi menimpa data yang lebih baru. | `src/server/api.ts:1161-1239` | Kehilangan data diam-diam pada multi-perangkat/multi-tab. | Tambahkan kolom `revision` per user; klien kirim `If-Match: revision`; server balas `409` bila basi → arahkan ke `SyncConflictModal`. Jangka menengah: sinkronisasi diferensial per entitas. |
| **S7** | 🟡 Sedang | **Tanpa rate-limit/lockout login**; hashing memakai `crypto.scryptSync` (memblokir event loop pada setiap login/registrasi) → amplifikasi DoS & brute-force. | `src/server/api.ts:17-45`, `/auth/login` | Brute-force kata sandi; server tersendat. | `crypto.scrypt` asinkron + batas percobaan (mis. 5/15 menit per akun+IP) + jeda eksponensial. |
| **S8** | 🟡 Sedang | **`secureStorage` = XOR dengan konstanta statis** di bundle; menyimpan identitas sesi (termasuk `uid` yang berfungsi sebagai kredensial karena S1). Dokumentasi menyebutnya "terenkripsi". | `src/utils/secureStorage.ts:1-52` | Obfuscation, bukan enkripsi; siapa pun dengan akses `localStorage` mendapat akses akun. | Setelah S1 dibenahi, simpan sesi di cookie `HttpOnly`; hapus klaim "enkripsi" dari dokumentasi. |
| **S9** | 🟡 Sedang | `GET /api/db/logs` mengembalikan buffer log **global** ke pemanggil mana pun yang menyertakan header apa pun; `forgot-password` membedakan 404 vs 200 (enumerasi akun) dan **tidak benar-benar mengirim email** (tidak ada alur reset). | `api.ts:568-581`, `/auth/forgot-password` | Kebocoran metadata operasional; enumerasi akun; fitur pemulihan semu. | Batasi `/logs` ke admin; respons seragam; implementasi token reset sekali-pakai + email (Resend/SES). |
| **S10** | 🟢 Rendah | Tidak ada CSP/HSTS; `PORT` ter-hardcode 3000 (tidak membaca `process.env.PORT`); `publicDbConnectionMetadata` sudah aman (host disembunyikan). Tidak ada alur **hapus akun**, **ganti kata sandi**, maupun **kebijakan privasi/persetujuan**. Validasi kata sandi klien (min 4) ≠ server (min 6). | `server.ts:14`, `LoginScreen.tsx:162` | Kekurangan hardening & kepatuhan (UU PDP No. 27/2022: hak hapus & transparansi). | Tambah CSP + HSTS; `process.env.PORT`; endpoint `DELETE /api/db/me` & ekspor data; halaman privasi; samakan aturan kata sandi (≥ 8). |

**Sudah diperbaiki sebelumnya (sesi keamanan Desember 2026):** kebocoran API key Firebase pada `firebase-applet-config.json` (kini di `.gitignore` & dimuat dari `/api/firebase-config`), hashing `scrypt`, penghapusan bypass login `ariesD`, penghapusan `resetLink` dari respons, endpoint `rebuild-schema` dinonaktifkan secara default, header keamanan dasar.

> [!WARNING]
> Key `AIza…` lama masih ada di **riwayat Git publik**. Rotasi/batasi key di Google Cloud Console (HTTP referrer + API restriction) dan tandai alert GitHub sebagai *Revoked*.

---

## 3. Kualitas Data AI & Kepercayaan Pengguna

| ID | Severity | Temuan | Bukti | Perbaikan |
| :--- | :---: | :--- | :--- | :--- |
| **D1** | 🟠 Tinggi | **Fallback "AI" menghasilkan angka rekayasa** saat `GEMINI_API_KEY` kosong/gagal, mis. `percentageChange: 10.0`, `totalPreviousMonthExpense = total × 0,9`, `alignmentScore: 80`, `spikePercentage: 35.0`, dan **`amount: amount \|\| 50000`** pada parsing transaksi natural. Server menandai `isFallback: true`, tetapi **tidak ada komponen yang membaca flag ini** (hanya dideklarasikan di `types.ts:358`). | `server.ts:60-319`, `types.ts:358` | Tampilkan badge "Estimasi aturan sederhana — bukan AI" bila `isFallback`; jangan tampilkan metrik perbandingan fiktif; pada parsing gagal, **minta input pengguna** alih-alih mengisi 50.000. |
| **D2** | 🟡 Sedang | Respons AI tidak divalidasi terhadap skema di sisi klien; `gemini-4-hydrogen` mengembalikan `502/503` tanpa UX pemulihan yang seragam. | `server.ts` (handler berstatus 502/503) | Validasi dengan Zod/`responseSchema` + komponen `AiErrorState` terpadu. |

---

## 4. Review Proses Akuntansi

Hal yang **sudah benar**: dua baris jurnal per transaksi, aturan debit/kredit per kategori akun COA, neraca dihitung dari saldo buku besar, pencairan pinjaman dua skenario (`cash` / `direct_asset` / `direct_expense`), rekonsiliasi hanya melalui jurnal penyesuaian dengan bukti, identitas pembukuan akun kredit (`openingDate`, `initialDebt`, `usedLimit`, `ledgerLiability`).

| ID | Severity | Temuan | Bukti | Rekomendasi |
| :--- | :---: | :--- | :--- | :--- |
| **A1** | 🟡 Sedang | **Dua sumber kebenaran saldo**: `accounts.currentBalance` (berbasis delta) dan buku besar jurnal (dibangun di klien). *Catatan positif:* `calculateBalanceSheet` kini memeriksa keseimbangan **per entri jurnal**, Σdebit = Σkredit, dan `Aset = Kewajiban + Ekuitas`; jalur tanpa jurnal mengembalikan `isBalanced = null` (tidak mengklaim seimbang). *Celah tersisa:* tidak ada pembanding **otomatis & kontinu** antara `currentBalance`/`usedLimit` dan saldo buku besar COA — selisih baru terlihat bila pengguna membuka tab Laporan Integritas, dan banner hijau hanya membuktikan konsistensi jurnal itu sendiri, bukan kesesuaiannya dengan saldo rekening. | `accountingEngine.ts:2447-2460, 2496` | Jalankan invarian rekonsiliasi saat hidrasi/simpan: saldo buku besar akun kas/bank == `currentBalance`; `usedLimit` kartu == saldo kewajiban COA; munculkan alert global (bukan hanya banner di tab Neraca). |
| **A2** | 🟡 Sedang | **Server tidak memvalidasi jurnal** (debit = kredit per `journal_entry_id`, nilai non-negatif, COA valid); menyimpan apa adanya dari klien. Baris jurnal yang entri induknya tidak ada **dibuang diam-diam** (`.filter(entryIds.has)`), yang dapat meninggalkan entri tak seimbang di database. | `api.ts:1343-1369` (filter di `:1364`) | Validasi server-side sebelum `INSERT`; tolak payload tak seimbang dengan `422` dan hitung baris yang dibuang. |
| **A3** | 🟡 Sedang | **Uang sebagai `Number` (float)** dengan toleransi `0.005`; kolom DB `numeric(15,2)`. Risiko akumulasi pembulatan pada bunga/cicilan. | `accountingLedger.ts:358`, `api.ts` `safeNumberString` | Representasi integer (rupiah/sen) atau `decimal.js` pada perhitungan amortisasi & bunga. |
| **A4** | 🟡 Sedang | **ID berbasis `Date.now()`** (mis. `tx-${Date.now()}-out/-in` tanpa sufiks acak) + `onConflictDoNothing()`/`deduplicateById` → bila dua entri bertabrakan, salah satu **dibuang tanpa jejak**. | `App.tsx:1683-1684`, `api.ts` (`deduplicateById`, `onConflictDoNothing`) | `crypto.randomUUID()`; catat & bandingkan jumlah baris payload vs. terinsert; gagalkan sync bila tidak sama. |
| **A5** | 🟢 Rendah | **Tidak ada penguncian periode** (period close): transaksi lama dapat diubah tanpa jejak audit. | — | Kunci periode setelah rekonsiliasi; ubah = jurnal koreksi/pembalik. |

---

## 5. Web App: Performa, Maintainability, Kualitas

| ID | Severity | Temuan | Bukti | Rekomendasi |
| :--- | :---: | :--- | :--- | :--- |
| **W1** | 🟡 Sedang | **Bundle tunggal 3,53 MB (gzip ≈ 886 KB)**; tidak ada `React.lazy`/`Suspense`. Recharts + D3 + jsPDF + html2canvas ikut termuat di layar login. | output `vite build`; pencarian `lazy(` = 0 hasil | `React.lazy` per tab (`ReportsTab`, `AiAnalysisTab`, `InvestmentTab`, `DebtTab`); impor dinamis untuk `jspdf`/`html2canvas`; `manualChunks` untuk `recharts`/`d3`. Target: JS awal < 300 KB gzip. |
| **W2** | 🟡 Sedang | **File sangat besar**: `DashboardTab` 5.635, `TransactionsTab` 4.107, `App.tsx` 4.046, `accountingEngine` 3.905, `server.ts` 3.476 baris (21 handler AI + fallback + shim Vite dalam satu berkas); total ≈ 92 rb baris/114 berkas. | hitung baris | Pecah `server.ts` → `routes/ai/*.ts` + `middleware/`; ekstrak state `App.tsx` ke hooks/context; pecah `DashboardTab` per kartu. |
| **W3** | 🟡 Sedang | **Klaim offline tidak sesuai kenyataan**: SW membalas "menggunakan penyimpanan data lokal (IndexedDB/localStorage)" dan onboarding menjanjikan "Mode Offline", padahal data keuangan **sengaja tidak disimpan lokal**. Saat offline: tidak ada data, dan perubahan yang gagal sinkron (3× retry ≈ 7 dtk) hilang. | `public/sw.js:51-61`, `OnboardingModal.tsx:149`, `apiClient.ts:713-806` | Outbox IndexedDB + antrean retry, atau ubah pesan menjadi jujur ("Perlu koneksi"). |
| **W4** | 🟡 Sedang | **Cakupan test sempit & tanpa CI**: 2 berkas test (24 lulus) hanya untuk ledger/pinjaman/filter log. `npm test` hanya menjalankan `accountingLedger.test.ts` (`securityFilters.test.ts` tidak ikut). Tidak ada test untuk `api.ts` (auth, sync), UI, atau e2e; tidak ada `.github/workflows`. | `package.json:12`, root repo | Tambah `npm test` glob; test integrasi API (dua tenant!); Playwright smoke (login → tambah transaksi → laporan); GitHub Actions: `lint` + `test` + `build` + `npm audit`. |
| **W5** | 🟢 Rendah | **Acquisition/SEO**: `index.html` hanya `<title>` + meta description; tidak ada landing page publik, OG tags, `robots.txt`, `sitemap.xml`. Aksesibilitas (`aria-*`, `focus-visible`) ada di komponen AI/anomali tetapi belum diaudit menyeluruh. | `index.html` | Landing page terpisah (statis) untuk akuisisi; jalankan audit aksesibilitas (axe/`accesslint`) pada alur utama. |

---

## 6. Kesiapan Analitik (Analytics Tracking — Phase 0)

**Measurement Readiness & Signal Quality Index (estimasi berdasarkan rubrik skill `analytics-tracking`):**

| Kategori | Bobot | Skor | Alasan |
| :--- | :---: | :---: | :--- |
| Decision Alignment | 25 | 3 | Belum ada pertanyaan bisnis/KPI terdokumentasi |
| Event Model Clarity | 20 | 0 | Tidak ada event produk (tidak ada GA4/PostHog/Mixpanel/dll.) |
| Data Accuracy & Integrity | 20 | 4 | Ada audit integritas **ledger**, tetapi bukan integritas data analitik |
| Conversion Definition | 15 | 0 | Aktivasi/konversi belum didefinisikan |
| Attribution & Context | 10 | 0 | Tanpa UTM/sumber trafik |
| Governance | 10 | 3 | Dokumentasi teknis ada; tracking belum |
| **Total** | **100** | **≈ 10** | **Verdict: Broken** — jangan ambil keputusan dari data; perbaiki instrumentasi lebih dulu |

Satu-satunya "telemetri" saat ini adalah `dbLogger`/`logClientInteraction` (log operasional dalam memori, maks. 20 entri, hilang saat restart) — **bukan** analitik produk.

Sesuai aturan skill (verdict *Broken* → remediasi dulu), audit ini menghasilkan **rencana pengukuran**, bukan implementasi. Rencana lengkap: [ANALYTICS_TRACKING_PLAN.md](./ANALYTICS_TRACKING_PLAN.md). Ringkasnya:

- **Pertanyaan keputusan:** (1) Di langkah mana pengguna baru berhenti sebelum transaksi pertama? (2) Fitur mana (AI, anggaran, utang/KPR, laporan) yang mendorong retensi minggu ke-4? (3) Berapa biaya AI per pengguna aktif? (4) Fitur mana yang layak diberi gerbang berbayar?
- **Event inti (`object_action`, huruf kecil):** `signup_completed`, `login_succeeded`, `onboarding_step_completed`, `account_created`, `transaction_created`, `budget_created`, `report_viewed`, `ai_feature_used`, `ai_feature_failed`, `sync_failed`, `backup_exported`, `paywall_viewed`, `subscription_started`.
- **Aturan privasi (aplikasi keuangan):** **dilarang** mengirim nominal mentah, deskripsi, nama rekening, atau PII ke alat analitik; gunakan *bucket* (`amount_bucket`), ID anonim (hash/UUID), event server-side sebagai sumber kebenaran, dan banner persetujuan sebelum pelacakan klien.

---

## 7. Kesiapan Monetisasi & Peluncuran

**Kondisi saat ini:** tidak ada harga, paywall, pembayaran, atau kuota. `isPremium: true` di-hardcode (`LoginScreen.tsx:115,182`, `googleSheets.ts:71`) dan di-insert `true` untuk setiap user baru (`api.ts:352, 397-408, 1177`) — sehingga atribut ini **tidak bermakna**.

**Hipotesis model (perlu divalidasi, bukan fakta):**

| Paket | Isi | Alasan |
| :--- | :--- | :--- |
| **Gratis** | Pencatatan multi-akun, anggaran, dana darurat, laporan dasar (Laba-Rugi, Arus Kas), Backup JSON | Menurunkan friksi aktivasi |
| **Pro** | 21 fitur AI, sinkronisasi multi-perangkat + Google Sheets, Neraca Saldo COA & ekspor PDF, strategi utang/KPR lanjutan, Zakat/PPh 21 terpandu | Fitur ber-biaya variabel (Gemini) & bernilai tinggi |

- **Harga awal untuk diuji:** Rp 29.000–49.000/bulan atau ±Rp 299.000/tahun — **validasi dengan survei willingness-to-pay** (≥ 30–50 responden) sebelum dikunci.
- **Pembayaran:** pertimbangkan gateway lokal (Midtrans/Xendit: QRIS, e-wallet, VA) — **verifikasi ketersediaan Stripe untuk merchant Indonesia** sebelum memilih.
- **Prasyarat teknis:** autentikasi (S1) → *entitlement* di server (`users.plan`, `plan_expires_at`) → kuota AI per pengguna → webhook pembayaran idempoten.
- **Pendorong aktivasi terbesar yang belum ada:** **impor mutasi bank/e-wallet (CSV/PDF)** — pencatatan manual adalah friksi utama aplikasi sejenis; juga *onboarding* berbasis templat (karyawan, pasutri, freelancer).
- **Diferensiasi:** akuntansi double-entry untuk individu + konteks Indonesia (KPR berjenjang, Zakat, PPh 21 UU HPP, COA) — jadikan inti pesan landing page.
- **Metrik setelah paywall hidup:** konversi trial→berbayar, MRR, churn bulanan, ARPU, **biaya AI per pengguna aktif**, margin kotor.

---

## 8. Roadmap Prioritas

### Minggu 0–2 (hentikan risiko)
1. **S2** hapus klausa `LIKE`/wildcard pada `POST /sync` + test dua-tenant. *(paling mendesak — sebelum pengguna nyata bertambah)*
2. **S1** sesi/JWT + `userId` dari token; ID `randomUUID`; hapus auto-provision.
3. **S3** seed demo hanya non-produksi. **S5** `npm audit fix`. Rotasi key Firebase lama.
4. **D1** tampilkan badge `isFallback`; hapus nilai 50.000 default.
5. **S4** rate-limit + auth pada `/api/*`.

### Bulan 1–2 (stabilkan & ukur)
6. **S6** versi revisi sync (`409`) + **A2/A4** validasi jurnal & ID unik di server.
7. **W4** CI GitHub Actions + test API + Playwright smoke; **W1** code-splitting.
8. Implementasi **tracking plan** (server-side events + consent) → capai skor ≥ 70.
9. Alur **hapus akun, ganti kata sandi, reset via email**, halaman privasi (UU PDP).

### Kuartal ini (monetisasi & skala)
10. Entitlement + kuota AI + paywall; integrasi pembayaran; landing page + waitlist.
11. Impor mutasi bank/e-wallet; outbox offline (W3).
12. Pecah `server.ts`/`App.tsx`/`DashboardTab` (W2); period close (A5); aritmetika integer (A3).

---

## 9. Verifikasi yang Dijalankan

- **Hardening Keamanan Server/Klien & Modul Pembukuan 7-Pilar (3 Desember 2026 — Lanjutan Prosedural)**:
  - **Keamanan & Kepatuhan Prosedural (S1, S2, S3, S4, S6, S7, A2, D1)**:
    - Migrasi ke autentikasi sesi server-side berbasis cookie **`nw_session`** (`HttpOnly; SameSite=Lax; Secure` di produksi) tertandatangani HMAC-SHA256 (`src/server/security.ts`), endpoint `/auth/me`, `/auth/logout`, `/auth/google-session` (verifikasi token Google server-side), `/auth/change-password`, ID `user-${crypto.randomUUID()}`, dan penghapusan auto-provisioning user di `/sync`.
    - Penghapusan seluruh klausa wildcard `LIKE` / `NOT EXISTS` lintas-tenant di `POST /api/db/sync` serta `ensureStrictUserScopedId` (`${userId}_`) untuk menutup celah *prefix aliasing* `user-1` vs `user-10`.
    - Pembatasan seeding akun demo `ariesD` hanya pada non-produksi / `SEED_DEMO_USER=true`, migrasi hashing ke `crypto.scrypt` asinkron non-blocking, *sliding-window rate limiter* pada `/auth/*` dan seluruh 21 endpoint AI `/api/*`, header HSTS & `process.env.PORT`, dan penyamaan minimal password 6 karakter di klien/server.
    - Validasi keseimbangan jurnal double-entry di server (`validateBalancedJournalPayload` → HTTP `422`), kontrol konkurensi optimistik `sync_revision` (`expectedRevision` → HTTP `409 Conflict`), dan penghapusan nominal fiktif `Rp 50.000` pada fallback `/api/parse-natural-transaction`.
  - **Ekspansi Modul Pembukuan Siap Audit 5-Pilar → 7-Pilar (23 Tabel PostgreSQL)**:
    - Penambahan **Kas Kecil / Petty Cash Management (24 kolom standar imprest)** (`petty_cash_entries`) dengan jaminan `physicalCount = null` → `Not counted` (tidak pernah mengarang `0`), saldo berjalan kronologis, dan gerbang verifikasi ketat.
    - Penambahan **Rekonsiliasi Buku Besar Pihak / Party Ledger Reconciliation (27 kolom standar)** (`party_ledger_reconciliations`) dengan *auto-populate* 1-klik dari Bank, Kartu Kredit & Kreditur, gerbang `Done` anti-sengketa (`Disputed`) / selisih tanpa penjelasan, integrasi ke **PDF Paket Tutup Buku (A4 vektor)** & **Paket Audit JSON**, serta katalog master `partyTypes` & `pettyCashSupportingDocs` di PostgreSQL.
  - **Verifikasi Penuh**: `npm test` kini menjalankan seluruh **9 suite unit test** — **66 lulus, 0 gagal**, `npx tsc --noEmit` (**0 error**), dan `npm run build` (**exit 0**).
- **Audit Perhitungan Menyeluruh & Modul Pembukuan Lanjutan (3 Desember 2026)**:
  - **18 kelas bug perhitungan** di seluruh aplikasi telah diaudit dan diperbaiki (kontra-aset `1590`/`1690` di Neraca jurnal, double-deduction pokok KPR pada Kekayaan Bersih, konversi ganda bunga KPR Flat, klasifikasi transaksi DP KPR / bayar kartu kredit / mutasi / jual investasi / tarik dana darurat, rasio CFP nol-pendapatan & likuiditas nol-kas, batas min-payment kartu kredit, pembulatan PKP PPh ke bawah Rp 1.000 & batas Rp 4,8M, bug mode `targetPrice` saat memilih `Semua Portofolio` & bunga majemuk bulanan geometris, bug freeze input nominal unit transaksi, status anggaran tabungan/investasi di Mode Fokus, forecast hari-1 & filter adjustment di Dashboard, kalkulasi limit tersedia & edit kartu kredit, serta total baris pivot & penyusutan berulang).
  - **Modul Tutup Buku Bulanan & Paket Siap Audit 5-Pilar** selesai dibangun dengan persistensi **21 tabel PostgreSQL**: (1) Tutup Buku Bulanan + Period Lock + **Ekspor PDF Paket Tutup Buku (A4 vektor)**, (2) **Day Book Kas/Bank/Digital (31 kolom)**, (3) **Bukti Potong Pajak / TDS & PPh (25 kolom)**, (4) Arsip Dokumen Sumber (`YYYY/MM/PARTY`), dan (5) Checklist Kesiapan Audit 10 Seksi.
  - Eksekusi 7 berkas unit test (`npx tsx --test`): **54 lulus, 0 gagal**, `npx tsc --noEmit` (0 error), dan `npm run build` sukses.
- `npm audit --omit=dev` → **10 kerentanan** (1 critical, 7 high, 2 moderate); `npm audit fix` tersedia.
- `git ls-files firebase-applet-config.json` → kosong (file sudah tidak ter-track); `.gitignore:9` aktif.
- Pemindaian kode: tidak ditemukan `dangerouslySetInnerHTML`; tidak ada SDK analitik; tidak ada `React.lazy`; tidak ada alur hapus-akun/ganti-sandi/persetujuan privasi.

## 10. Dokumentasi yang Diperbarui

`README.md` · `docs/README.md` · `docs/API_AND_DATABASE.md` · **baru:** `docs/SECURITY.md` · `docs/ANALYTICS_TRACKING_PLAN.md` · `docs/AUDIT_AND_ROADMAP.md` · `.env.example`.
