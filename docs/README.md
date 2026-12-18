# Indeks Dokumentasi Teknis Nusantara Wealth

Pusat dokumentasi terstruktur untuk **Nusantara Wealth** — aplikasi manajemen keuangan pribadi (*Full-Stack Progressive Web App*) berbasis *double-entry personal accounting* (46 COA standar `1100–5970`), **Neon PostgreSQL Single Source of Truth** (23 tabel), investasi **Emas Dual-Pricing (Harga Beli vs Buyback)** & **Mark-to-Market (`1580`/`3300 OCI`)**, simulasi KPR & pelunasan utang aktuaria, **Mode Personal Ringkas vs Usaha/Audit Lengkap**, serta analitik **Google Gemini AI** (21 endpoint).

> **Ringkasan Inventaris Terverifikasi (18 Desember 2026):**
> **46 COA Standar** (`src/coaUtils.ts` ↔ PostgreSQL `user_master_configs`) · **23 Tabel PostgreSQL** (`src/db/schema.ts`) · **105 Komponen React** (`src/components/`) · **38+ Modul Utilitas** (`src/utils/`, termasuk `pdfStatementExtractor.ts`) · **32 Berkas Unit Test (`177/177` lulus · `19 suites`)** · **21 Endpoint Gemini AI** · **Sistem Desain Resmi (`DESIGN.md`)**.

---

## Peta Dokumentasi Terorganisir (5 Kelompok)

### Kelompok 1 — Ikhtisar, Arsitektur & Panduan Pengembang
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[../README.md](../README.md)** | Panduan utama proyek: ringkasan fitur, cara instalasi lokal, alur penggunaan 6 langkah, dan ringkasan endpoint API. |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | Arsitektur full-stack React 19 + Vite + Express + Neon PostgreSQL (23 tabel), autentikasi cookie `nw_session` `HttpOnly`, state terpusat `src/App.tsx`, mode Personal/Audit, backup AES-GCM-256, dan PWA Service Worker. |
| **[CORE_MODULES_AND_TYPES.md](./CORE_MODULES_AND_TYPES.md)** | Kamus rujukan tipe data domain (`src/types.ts`) dan seluruh **37 modul utilitas** (`accountingEngine`, `accountingLedger`, `goldPricing`, `monthlyClosingAudit`, `dayBookAndTds`, `partyAndPettyCash`, `debt*`, `kprPresets`, `masterReferenceCatalog`, dll.). |
| **[COMPONENTS_AND_EXTENSION_GUIDE.md](./COMPONENTS_AND_EXTENSION_GUIDE.md)** | Katalog terkelompok seluruh **100 komponen React** di `src/components/`, antarmuka props utama, dan panduan ekstensi/performa dataset besar. |
| **[UI_DESIGN_AND_DEVELOPMENT_GUIDE.md](./UI_DESIGN_AND_DEVELOPMENT_GUIDE.md)** | Panduan resmi pengembangan desain UI: *design tokens*, sistem grid responsif mobile–tablet–desktop, aturan anti-tumpuk mobile, preset fisika spring `motion/react`, pola kartu & Master Kategori, serta checklist QA UI. |

### Kelompok 2 — Mesin Akuntansi, 46 COA, Emas Dual-Pricing & Integritas Ledger
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[ACCOUNTING_ENGINE.md](./ACCOUNTING_ENGINE.md)** | Spesifikasi aturan akuntansi & rumus matematika: **46 COA kanonis (`1100–5970`)**, 11 sifat transaksi, MTM Investasi (`1500`/`1580`/`3300 OCI`) & biaya jual (`5910`), **Emas Dual-Pricing** (Avg Buy vs Buyback NRV), IRR aktuaria KPR flat (`solveFlatToEffectiveApr`), Pajak UU HPP + pemisahan PPh Final investasi, Zakat Mal (neto utang jatuh tempo) & Zakat Profesi (BAZNAS 85g/12 & Qiyas 522kg), serta CFP Ratios. |
| **[ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md](./ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md)** | Penjabaran teknis **6 fase siklus hidup** `AccountingEngine` (normalisasi tanggal lokal cache `4096`, indeks periode `Map`, pemisahan KPR, penyusutan akhir tahun `5960/1690`, dan algoritma deteksi/simulasi pembersihan anomali GL). |
| **[LedgerIntegrity.md](./LedgerIntegrity.md)** | Panduan operasional auditor/pengguna: diagram alur **Mermaid** validasi integritas, **matriks perbaikan anomali** COA & buku besar, serta langkah-langkah penggunaan 4 tab `AccountingIntegrityModal`. *(Melengkapi dokumen siklus hidup di atas untuk sisi alur UI/operasional.)* |

### Kelompok 3 — Backend API, Database 23 Tabel, Sinkronisasi & Keamanan
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[API_AND_DATABASE.md](./API_AND_DATABASE.md)** | Rincian skema Drizzle ORM **23 tabel** (`src/db/schema.ts`, termasuk kolom `market_buy_price`, `buy_unit_price`, `investment_fee_or_tax`, `investment_tax_treatment`, `receipt_type`, `sync_revision`), endpoint `/api/db/*`, dan 21 endpoint Gemini AI. |
| **[DATA_SYNCHRONIZATION_PROTOCOL.md](./DATA_SYNCHRONIZATION_PROTOCOL.md)** | Protokol **Neon PostgreSQL Single Source of Truth**: hidrasi otoritatif saat login, debounce `450ms` + deduplikasi signature, kontrol konkurensi optimistik (`syncRevision` HTTP `409`), validasi jurnal & Period Lock (`HTTP 422`), dan pemulihan *cold-start* (`withDbRetry`). |
| **[SECURITY.md](./SECURITY.md)** | Kontrol keamanan aktif (`nw_session` HMAC-SHA256 `HttpOnly`, `scrypt` asinkron, isolasi tenant ketat tanpa `LIKE`, rate limiter, Strict CSP + HSTS, hak hapus UU PDP `DELETE /api/db/me`, redaksi log) & daftar kesiapan produksi. |

### Kelompok 4 — Audit Menyeluruh & Roadmap Pengembangan
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[AUDIT_AND_ROADMAP.md](./AUDIT_AND_ROADMAP.md)** | **Laporan Audit Menyeluruh v2.2 (5 Desember 2026)**: Hasil audit perhitungan seluruh aplikasi (`/accounting-audit-system-builder`), penyelesaian Paket A/B/C & Emas Dual-Pricing, bukti verifikasi **46/46 COA PostgreSQL**, log pembersihan database produksi bersih, serta roadmap lanjutan. |

### Kelompok 5 — Analitik & Pengukuran Produk
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[ANALYTICS_TRACKING_PLAN.md](./ANALYTICS_TRACKING_PLAN.md)** | *Measurement Readiness Index*, taksonomi event `object_action`, definisi konversi, dan batasan privasi UU PDP (zero PII / zero nominal mentah). |

---

## Stack Teknologi (`package.json`)

| Lapisan | Teknologi & Versi |
| :--- | :--- |
| **Frontend UI** | React `^19.0.1`, TypeScript `~5.8.2`, Tailwind CSS `^4.1.14` (`@tailwindcss/vite`), Lucide React `^0.546.0`, Motion `^12.23.24` |
| **Visualisasi Data** | D3 `^7.9.0`, `d3-sankey` `^0.12.3`, Recharts `^3.9.2` |
| **Ekspor & Impor Dokumen** | `pdfjs-dist` (impor e-statement PDF lokal & ber-password), `jspdf` `^4.2.1`, `html2canvas` `^1.4.1` |
| **Backend & Server** | Express `^4.21.2`, Vite `^6.2.3`, `tsx` `^4.21.0`, `esbuild` `^0.25.0`, `dotenv` `^17.2.3` |
| **Database & ORM** | Neon PostgreSQL (`pg` `^8.22.0` + SSL), Drizzle ORM `^0.45.2`, `drizzle-kit` `^0.31.10` |
| **Kecerdasan Buatan** | `@google/genai` `^3.6.1` (21 endpoint AI dengan fallback lokal jujur) |

---

## Struktur Direktori Ringkas

```text
/
├── README.md                    # Panduan utama & quickstart
├── server.ts                    # Server Express (port 3000), Vite dev/static, & 21 endpoint AI
├── public/                      # PWA manifest.json & sw.js
├── docs/                        # 13 dokumen teknis terorganisir (5 kelompok)
└── src/
    ├── App.tsx                  # Orchestrator state global, NAV_GROUPS, Mode Personal/Audit, & Cloud Sync
    ├── types.ts                 # Seluruh kontrak tipe domain, jurnal, investasi, & audit 7-pilar
    ├── coaUtils.ts              # 46 Master COA standar (1100–5970), auto-upgrade legacy label, & scanner integritas
    ├── categoryHierarchy.ts     # Pohon kategori bertingkat & pemetaan kategori → COA
    ├── apiClient.ts             # Klien HTTP cookie HttpOnly (/api/db/*) & sanitasi error
    ├── db/                      # Pool Neon PostgreSQL SSL (index.ts) & skema 23 tabel (schema.ts)
    ├── server/                  # Router /api/db/* (api.ts), keamanan & validasi jurnal/lock (security.ts)
    ├── utils/                   # 37 modul utilitas inti + 17 berkas unit test (+ 1 server/security.test.ts = 18 berkas, 124 test)
    └── components/              # 100 berkas komponen React UI, visualisasi D3/Recharts, & panel audit
```

---

## Skrip NPM (`package.json`)

| Skrip | Perintah | Fungsi |
| :--- | :--- | :--- |
| `npm run dev` | `tsx server.ts` | Menjalankan Express + Vite middleware pada **port 3000**. |
| `npm run lint` | `tsc --noEmit` | Pemeriksaan tipe TypeScript menyeluruh (**0 error**). |
| `npm test` | `tsx --test ...` | Menjalankan seluruh **18 berkas unit test (`124/124` lulus)**. |
| `npm run build` | `vite build && esbuild server.ts ...` | Membangun frontend (`dist/`) dan membundel server produksi (`dist/server.cjs`). |
| `npm start` | `node dist/server.cjs` | Menjalankan bundel server produksi. |
