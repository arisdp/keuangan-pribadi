# Rencana Pengukuran & Pelacakan Analitik (Analytics Tracking Plan)

Dokumen ini disusun berdasarkan standar **Analytics Tracking & Measurement Strategy** (Phase 0–2) untuk aplikasi **Nusantara Wealth**.

---

## Measurement Strategy Summary

### 1. Measurement Readiness & Signal Quality Index (Phase 0)

| Kategori | Bobot | Skor Saat Ini | Catatan Diagnostik |
| :--- | :---: | :---: | :--- |
| Decision Alignment | 25 | 3 | Belum ada KPI produk & pertanyaan keputusan yang terdokumentasi sebelumnya. |
| Event Model Clarity | 20 | 0 | Belum ada SDK/endpoint event produk (tidak ada GA4, PostHog, Mixpanel, Plausible, maupun tabel event internal). |
| Data Accuracy & Integrity | 20 | 4 | Aplikasi memiliki audit integritas **buku besar akuntansi**, tetapi belum memiliki validasi kualitas sinyal analitik. |
| Conversion Definition Quality | 15 | 0 | Belum ada definisi formal aktivasi pengguna maupun konversi berbayar. |
| Attribution & Context | 10 | 0 | Tidak ada penangkapan UTM, referrer, atau atribusi kanal akuisisi. |
| Governance & Maintenance | 10 | 3 | Dokumentasi arsitektur sudah baik, tetapi belum mencakup tata kelola tracking. |
| **Total Skor** | **100** | **10 / 100** | **Verdict: Broken** — jangan mengambil keputusan produk/pertumbuhan berbasis data analitik sebelum remediasi selesai. |

### 2. Risiko & Celah Utama
1. **Nol visibilitas funnel aktivasi**: Tim tidak mengetahui rasio pengguna yang gagal menyelesaikan registrasi, berhenti di onboarding, atau tidak pernah mencatat transaksi pertama.
2. **Nol visibilitas biaya vs. nilai AI**: 23 endpoint Gemini AI berjalan tanpa pelacakan frekuensi pakai, rasio fallback (`isFallback`), maupun biaya per pengguna aktif.
3. **Risiko kebocoran data finansial sensitif (PII)**: Tanpa aturan privasi eksplisit sebelum memasang SDK analitik, nominal transaksi, deskripsi bebas, dan nama rekening berisiko terkirim ke pihak ketiga.

### 3. Pertanyaan Keputusan Bisnis (*Start with Questions, Work Backwards*)
1. **Aktivasi**: Di langkah mana pengguna baru berhenti sebelum mencapai transaksi pertama dan anggaran pertama?
2. **Retensi**: Fitur mana (Jurnal Harian, Laporan/Sankey, Utang/KPR, atau Asisten AI) yang paling kuat berkorelasi dengan retensi Minggu ke-4?
3. **Ekonomi Unit AI**: Berapa rata-rata panggilan AI per pengguna aktif bulanan, fitur AI mana yang paling sering memicu error/fallback, dan berapa estimasi biaya API per pengguna?
4. **Monetisasi**: Fitur Pro mana yang paling sering memicu minat upgrade (`paywall_viewed`) dan menghasilkan konversi (`subscription_started`)?

### 4. Urutan Remediasi yang Direkomendasikan
1. **Prasyarat Keamanan**: Selesaikan autentikasi sesi server-side (S1) dan ID anonim berbasis UUID (`analytics_user_id`) agar tidak ada PII di event.
2. **Consent & Privacy Guardrails**: Implementasikan banner persetujuan pelacakan klien dan aturan penyaringan properti (*no raw amounts, no descriptions, no PII*).
3. **Server-Side Core Events**: Instrumentasikan event kritikal (`signup_completed`, `transaction_created`, `ai_feature_used`, `sync_failed`, `subscription_started`) langsung di server Express/PostgreSQL sebagai sumber kebenaran.
4. **Client-Side Funnel & Attribution**: Tambahkan penangkapan UTM di landing page / layar login dan event UI terkurasi (tanpa klik kosmetik).
5. **Validasi & QA**: Jalankan verifikasi real-time, cek duplikasi event, uji lintas-browser/mobile, dan uji mode tolak persetujuan (*consent denied*) untuk mendorong skor indeks ke **≥ 70 (Usable with Gaps)** lalu **≥ 85 (Measurement-Ready)**.

---

## Tracking Plan

Konvensi penamaan wajib: `object_action[_context]` (huruf kecil, underscore, tanpa spasi). **Dilarang** mengirim nominal transaksi mentah, deskripsi transaksi, nama rekening, email, atau nama lengkap.

| Event | Description | Properties | Trigger | Decision Supported |
| :--- | :--- | :--- | :--- | :--- |
| `signup_completed` | Pengguna berhasil mendaftar akun baru | `auth_method` (`postgres`), `data_choice` (`empty` \| `sample`), `utm_source`, `utm_medium`, `utm_campaign` | Server `POST /api/db/auth/register` sukses (HTTP 200) | Mengukur konversi akuisisi per kanal & efektivitas onboarding |
| `login_succeeded` | Pengguna berhasil masuk ke aplikasi | `auth_method` (`postgres`), `device_type` | Server `POST /api/db/auth/login` sukses | Mengukur DAU/WAU/MAU & retensi kohort |
| `onboarding_step_completed` | Pengguna menyelesaikan langkah modal onboarding | `step_number`, `step_name`, `skipped` (boolean) | Klik lanjut/selesai pada `OnboardingModal` | Mengidentifikasi titik drop-off pada pengalaman pertama |
| `account_created` | Pengguna menambahkan master rekening pertama/baru | `account_type` (`cash` \| `bank` \| `e-wallet` \| `credit-card` \| `paylater`), `account_count_bucket` | Persistensi akun baru di server/klien | Mengukur kesiapan setup pengguna |
| `transaction_created` | Pengguna mencatat transaksi baru | `tx_type` (`income` \| `expense` \| `saving` \| `investment` \| `transfer`), `entry_method` (`manual` \| `natural_language` \| `recurring`), `amount_bucket` (`<50k`, `50k-500k`, `500k-5m`, `>5m`) | Transaksi valid tersimpan ke ledger | Mengukur aktivasi inti, kebiasaan pencatatan, & adopsi fitur Natural Language |
| `budget_created` | Pengguna menetapkan batas anggaran kategori | `budget_type` (`expense` \| `saving` \| `investment`), `source` (`manual` \| `ai_suggestion`) | Anggaran tersimpan | Mengukur adopsi fitur perencanaan & efektivitas saran AI |
| `debt_created` | Pengguna mencatat utang atau hasil simulasi KPR | `debt_kind` (`general` \| `kpr`), `disbursement_mode` (`cash` \| `direct_asset` \| `direct_expense` \| `none`), `kpr_scheme` | Utang/KPR tersimpan di `DebtTab` | Mengukur adopsi modul utang & KPR |
| `report_viewed` | Pengguna membuka sub-laporan keuangan | `report_type` (`balance_sheet` \| `income_statement` \| `cashflow` \| `sankey` \| `category_reconciliation` \| `ratios` \| `closing_audit` \| `integrity`) | Navigasi tab laporan di `ReportsTab` | Menentukan laporan mana yang paling bernilai untuk retensi & tier Pro |
| `ai_feature_used` | Pemanggilan salah satu dari 23 endpoint AI selesai | `feature_name` (nama endpoint), `model_name`, `is_fallback` (boolean), `latency_ms_bucket`, `plan_tier` | Server merespons endpoint `/api/*` AI | Mengukur adopsi tiap fitur AI, kualitas fallback, & biaya unit per user |
| `ai_feature_failed` | Pemanggilan endpoint AI gagal (HTTP 4xx/5xx) | `feature_name`, `http_status`, `error_code` | Server gagal merespons endpoint `/api/*` AI | Menjaga keandalan layanan AI & mendeteksi masalah kuota |
| `sync_failed` | Sinkronisasi ke PostgreSQL gagal | `target` (`postgres`), `error_code`, `retry_count` | Kegagalan akhir sinkronisasi setelah retry | Mendeteksi risiko kehilangan data & kebutuhan fitur offline outbox |
| `backup_exported` | Pengguna mengekspor backup terenkripsi atau laporan PDF/CSV/Excel 8-Sheet | `export_format` (`encrypted_json` \| `pdf` \| `csv` \| `xlsx`), `report_scope` | Unduhan berkas selesai | Mengukur kebutuhan portabilitas data & kandidat fitur Pro |
| `paywall_viewed` | Pengguna melihat modal/halaman penawaran paket Pro *(pasca-implementasi monetisasi)* | `trigger_feature`, `current_plan` | Paywall ditampilkan | Mengukur titik permintaan upgrade tertinggi |
| `subscription_started` | Pengguna berhasil berlangganan paket Pro *(pasca-implementasi monetisasi)* | `plan_id` (`pro_monthly` \| `pro_yearly`), `payment_method`, `currency` (`IDR`), `amount_idr` | Webhook pembayaran terverifikasi di server | Mengukur konversi berbayar, MRR, & ARPU |

---

## Conversions

| Conversion | Event | Counting | Used By |
| :--- | :--- | :--- | :--- |
| **Registrasi Selesai** | `signup_completed` | Sekali per akun (`user_id`) | Marketing & Growth (efisiensi kanal akuisisi) |
| **Pengguna Teraktivasi (Aha Moment)** | `transaction_created` (ke-3 dalam 7 hari pertama **atau** 1 akun + 1 transaksi + 1 anggaran) | Sekali per akun (milestone pertama) | Product (mengukur kualitas onboarding & prediktor retensi) |
| **Aktivasi Fitur AI** | `ai_feature_used` dengan `is_fallback: false` | Sekali per sesi / unik per minggu | Product & AI Ops (mengukur adopsi fitur bernilai tinggi) |
| **Konversi Berbayar (Pro)** | `subscription_started` | Setiap transaksi langganan baru/upgrade (deduplikasi via `invoice_id`) | Revenue & Leadership (MRR, LTV, payback CAC) |

---

## Implementation Notes

### 1. Rekomendasi Arsitektur & Tooling
- **Pilihan Tool**: **PostHog** (Cloud EU/US atau self-hosted) atau **tabel event PostgreSQL internal (`product_events`) + dashboard Metabase/Looker/Grafana** agar data finansial tetap terkontrol penuh sesuai UU PDP.
- **Sumber Kebenaran Server-Side**: Event kritikal (`signup_completed`, `transaction_created`, `ai_feature_used`, `subscription_started`) wajib dicatat dari backend (`server.ts`, `src/server/authRoutes.ts`, `transactionRoutes.ts`, & `src/server/ai/*`) agar kebal ad-blocker dan bebas manipulasi klien.
- **Atribusi UTM**: Tangkap parameter `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` sekali saat mendarat (*first-touch*), simpan dalam `sessionStorage` sementara, normalisasi huruf kecil, jangan ditimpa oleh navigasi internal, lalu kirimkan ke `signup_completed`.

### 2. Privasi & Kepatuhan (UU PDP No. 27/2022)
- **Consent Gate**: Jangan menginisialisasi SDK pelacakan klien sebelum pengguna memberikan persetujuan analitik.
- **Data Minimization**: Gunakan `analytics_id = SHA-256(user_id + server_analytics_salt)`; dilarang keras mengirim `email`, `username`, `fullName`, deskripsi transaksi, nama bank/rekening, atau nominal rupiah mentah transaksi ke layanan analitik.
- **Hak Penghapusan**: Saat fitur `DELETE /api/db/me` diimplementasikan, hapus atau putuskan relasi `analytics_id` sesuai kebijakan retensi data.

### 3. Ownership & Validasi Wajib Sebelum Rilis
- **Owner**: Product Engineering (implementasi & skema) bersama Product/Growth (definisi KPI & review bulanan).
- **Checklist Validasi**:
  - [ ] Verifikasi *real-time* setiap event di staging sebelum rilis produksi.
  - [ ] Uji deteksi duplikasi (*double-firing* akibat React `StrictMode` atau retry network).
  - [ ] Uji lintas-browser (Chrome, Safari, Firefox) & perangkat mobile PWA.
  - [ ] Uji status *consent denied* memastikan nol permintaan jaringan ke SDK analitik pihak ketiga.
  - [ ] Audit payload JSON memastikan nol kebocoran PII/nominal mentah.
