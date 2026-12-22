# Indeks Dokumentasi Teknis Nusantara Wealth

Pusat dokumentasi terstruktur untuk **Nusantara Wealth** — aplikasi manajemen keuangan pribadi dan pembukuan personal (*Full-Stack Progressive Web App*) berbasis **Master Kategori sebagai Sumber Referensi Tunggal (*Single Source of Truth*, tanpa COA)** dengan rekonsiliasi saldo dompet jujur, **Neon PostgreSQL Single Source of Truth** (**21 tabel skema Drizzle** + `schema_migrations` `001`–`004`), migrasi data lama idempoten (`categoryMigrationEngine` v1), investasi **Emas Dual-Pricing (Harga Beli vs Buyback)** & valuasi **Mark-to-Market** domain-native, simulasi KPR & pelunasan utang aktuaria, **Mode Ringkas vs Mode Lengkap (Analisis & Audit)**, ekspor **Excel 8-Sheet**, serta analitik **Google Gemini AI** (**23 endpoint modular**).

> **Ringkasan Inventaris Terverifikasi (22 Desember 2026):**
> **Master Kategori Single Reference** (`src/categoryHierarchy.ts` + `categoryMigrationEngine.ts` + `categoryLedgerBalances.ts`) · **21 Tabel Skema PostgreSQL** (`src/db/schema.ts` + migrasi SQL `001`–`004`) · **130 Komponen React** (`src/components/`) · **65 Modul Utilitas** (`src/utils/`) · **11 Custom Hooks** (`src/hooks/`) · **22 Modul Server Modular** (`src/server/`) · **46 Berkas Unit & Integrasi HTTP Test (239/239 Lulus)** · **23 Endpoint Gemini AI** · **Sistem Desain Resmi (`DESIGN.md`)**.

---

## Peta Dokumentasi Terorganisir (5 Kelompok)

### Kelompok 1 — Ikhtisar, Arsitektur & Panduan Pengembang
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[../README.md](../README.md)** | Panduan utama proyek: ringkasan fitur, cara instalasi lokal, alur penggunaan 6 langkah, dan ringkasan endpoint API. |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | Arsitektur full-stack React 19 + Vite (`AppShell` + 11 hooks) + Express modular + Neon PostgreSQL (**21 tabel skema** + `schema_migrations` `001`–`004`), migrasi kategori idempoten v1 saat hidrasi, autentikasi cookie `nw_session` `HttpOnly`, RBAC personal/peninjau, backup AES-GCM-256, dan PWA Service Worker. |
| **[CORE_MODULES_AND_TYPES.md](./CORE_MODULES_AND_TYPES.md)** | Kamus rujukan tipe data domain (`src/types.ts`) dan modul utilitas inti (`accountingEngine`, `categoryHierarchy`, `categoryMigrationEngine`, `categoryLedgerBalances`, `goldPricing`, `monthlyClosingAudit`, `excelAndSptExporter`, `debt*`, `kprPresets`, `receiptStorageAdapter`, `workspaceEntityEngine`, dll.). |
| **[COMPONENTS_AND_EXTENSION_GUIDE.md](./COMPONENTS_AND_EXTENSION_GUIDE.md)** | Katalog terkelompok **130 komponen React** di `src/components/`, antarmuka props utama, dan panduan ekstensi/performa dataset besar. |
| **[UI_DESIGN_AND_DEVELOPMENT_GUIDE.md](./UI_DESIGN_AND_DEVELOPMENT_GUIDE.md)** | Panduan resmi pengembangan desain UI: *design tokens*, sistem grid responsif mobile–tablet–desktop, aturan anti-tumpuk mobile, preset fisika spring `motion/react`, pola kartu & Master Kategori (tanpa COA picker), serta checklist QA UI. |

### Kelompok 2 — Mesin Perhitungan Master Kategori, Emas Dual-Pricing & Integritas Dompet
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[ACCOUNTING_ENGINE.md](./ACCOUNTING_ENGINE.md)** | Spesifikasi aturan perhitungan & rumus matematika: **Master Kategori Single Reference (`categoryId` + `systemRole` + `aliases` + `isArchived` + `financialImpact`)**, 14 sifat transaksi, Neraca domain-native terpadu + piutang talangan & uang muka titipan, Rekonsiliasi Saldo Dompet jujur tanpa plug, **Emas Dual-Pricing** (Avg Buy vs Buyback NRV), IRR aktuaria KPR flat (`solveFlatToEffectiveApr`), Pajak UU HPP + pemisahan PPh Final investasi, Zakat Mal (neto utang jatuh tempo) & Zakat Profesi (BAZNAS 85g/12 & Qiyas 522kg), serta CFP Ratios. |
| **[ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md](./ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md)** | Penjabaran teknis **6 fase siklus hidup** `AccountingEngine` (normalisasi tanggal lokal cache `4096`, resolusi `categoryId`/`systemRole`, indeks periode `Map`, pemisahan KPR, penyusutan akhir tahun berbasis kategori, dan algoritma deteksi/simulasi pembersihan anomali buku besar dompet). |
| **[LedgerIntegrity.md](./LedgerIntegrity.md)** | Panduan operasional auditor/pengguna: diagram alur **Mermaid** validasi integritas 3 pilar (Pemetaan Kategori + Rekonsiliasi Saldo Dompet + Validitas Buku Besar, **tanpa penalti COA**), **matriks perbaikan anomali**, serta langkah penggunaan `AccountingIntegrityModal`. |

### Kelompok 3 — Backend API Modular, Database PostgreSQL, Sinkronisasi & Keamanan
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[API_AND_DATABASE.md](./API_AND_DATABASE.md)** | Rincian skema Drizzle ORM **21 tabel** (`src/db/schema.ts`, termasuk `receipt_attachments` & `rate_limit_buckets`, plus status pasif tabel/kolom COA/jurnal warisan), migrasi SQL berversi `001`–`004` (`category_single_reference_columns`), router modular (`authRoutes`, `syncRoutes`, `transactionRoutes`, `receiptRoutes`, `ai/*`), endpoint `/api/db/*`, dan **23 endpoint Gemini AI**. |
| **[DATA_SYNCHRONIZATION_PROTOCOL.md](./DATA_SYNCHRONIZATION_PROTOCOL.md)** | Protokol **Neon PostgreSQL Single Source of Truth**: hidrasi otoritatif + migrasi kategori idempoten v1 saat login, *selective domain sync* (`dirtyDomains`) + debounce `450ms`, penguncian revisi atomik `SELECT ... FOR UPDATE` (`syncRevision` HTTP `409`), validasi Period Lock (`HTTP 422`), peringatan riwayat terpotong (`> 2.500` tx), penyimpanan struk `/api/db/receipts`, dan pemulihan *cold-start* (`withDbRetry`). |
| **[SECURITY.md](./SECURITY.md)** | Kontrol keamanan aktif (`nw_session` HMAC-SHA256 `HttpOnly`, proteksi CSRF, RBAC `owner`/`finance`/`auditor` server & klien, migrasi `fixFkConstraints` non-destruktif, validasi *magic bytes* unggah struk, `scrypt` asinkron, isolasi tenant ketat, rate limiter, Strict CSP + HSTS, hak hapus UU PDP `DELETE /api/db/me`). |

### Kelompok 4 — Audit Menyeluruh & Roadmap Pengembangan
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[AUDIT_AND_ROADMAP.md](./AUDIT_AND_ROADMAP.md)** | **Laporan Audit Menyeluruh & Evolusi v2.2 → v2.8**: Audit perhitungan pribadi, pemfokusan murni Personal Finance, penguatan RBAC & `FOR UPDATE`, penyimpanan struk server, hingga **Refaktor v2.8 Master Kategori Single Source of Truth (Zero COA)** dengan verifikasi konsistensi lintas laporan (`Rp 0` variance) dan 239/239 test lulus. |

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
| **Ekspor & Impor Dokumen** | `pdfjs-dist` (impor e-statement PDF lokal & ber-password), `write-excel-file` (ekspor `.xlsx`), `jspdf` `^4.2.1`, `html2canvas` `^1.4.1` |
| **Backend & Server** | Express `^4.21.2`, Vite `^6.2.3`, `tsx` `^4.21.0`, `esbuild` `^0.25.0`, `dotenv` `^17.2.3` |
| **Database & ORM** | Neon PostgreSQL (`pg` `^8.22.0` + SSL), Drizzle ORM `^0.45.2`, `drizzle-kit` `^0.31.10` (**21 tabel skema** + `schema_migrations` `001`–`004`) |
| **Kecerdasan Buatan** | `@google/genai` `^3.6.1` (**23 endpoint AI modular** dengan fallback lokal jujur) |

---

## Struktur Direktori Ringkas

```text
/
├── README.md                    # Panduan utama & quickstart
├── server.ts                    # Server Express (port 3000), Vite dev/static, CSP, & mount router modular
├── public/                      # PWA manifest.json & sw.js (v5)
├── docs/                        # 13 dokumen teknis terorganisir (5 kelompok)
└── src/
    ├── AppShell.tsx             # Entry shell autentikasi ringan (memuat App.tsx secara lazy pasca-login)
    ├── App.tsx                  # Orchestrator state global, NAV_GROUPS, Mode Ringkas/Lengkap, Migrasi Kategori v1, & RBAC
    ├── types.ts                 # Seluruh kontrak tipe domain personal finance (`categoryId`, `financialImpact`, `systemRole`), investasi, & audit
    ├── categoryHierarchy.ts     # Master Kategori Single Source of Truth (`systemRole`, `aliases`, `isArchived`, WeakMap index, rename & arsip)
    ├── coaUtils.ts              # Modul kompatibilitas warisan (pasif; hanya untuk migrasi data lama & log master)
    ├── apiClient.ts             # Klien HTTP cookie HttpOnly (/api/db/*, transaksi CRUD + categoryId, & struk /receipts)
    ├── hooks/                   # 11 custom hooks (sync, server pagination, transaksi, budget/emergency, debt/KPR, investasi/aset, adjusting, savings/snapshots, UX)
    ├── db/                      # Pool Neon PostgreSQL SSL (index.ts) & skema 21 tabel (schema.ts)
    ├── server/                  # 22 modul server: api.ts, authRoutes, syncRoutes, transactionRoutes, receiptRoutes, rbacMiddleware, syncDomainPlanner, schemaMigration, versionedMigrations (001–004), security, fieldEncryption, fxRoutes, & ai/* (23 endpoint AI)
    ├── utils/                   # 65 modul utilitas inti (`accountingEngine`, `categoryMigrationEngine`, `categoryLedgerBalances`, `monthlyClosingAudit`, `excelAndSptExporter`, dll.) + unit test
    └── components/              # 130 berkas komponen React UI, visualisasi D3/Recharts, & panel audit
```

---

## Skrip NPM (`package.json`)

| Skrip | Perintah | Fungsi |
| :--- | :--- | :--- |
| `npm run dev` | `tsx server.ts` | Menjalankan Express + Vite middleware pada **port 3000**. |
| `npm run lint` | `tsc --noEmit` | Pemeriksaan tipe TypeScript menyeluruh (**0 error**). |
| `npm test` | `node scripts/run-tests.mjs` | Menjalankan seluruh **46 berkas unit test & integrasi HTTP server** (**239 test**). |
| `npm run build` | `vite build && esbuild server.ts ...` | Membangun frontend (`dist/`) dan membundel server produksi (`dist/server.cjs`). |
| `npm start` | `node dist/server.cjs` | Menjalankan bundel server produksi. |
