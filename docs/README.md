# Indeks Dokumentasi Teknis Nusantara Wealth

Pusat dokumentasi terstruktur untuk **Nusantara Wealth** — aplikasi manajemen keuangan pribadi dan pembukuan personal (*Full-Stack Progressive Web App*) berbasis *double-entry personal accounting* (46 COA standar `1100–5970`), **Neon PostgreSQL Single Source of Truth** (**24 tabel**, termasuk `receipt_attachments`), investasi **Emas Dual-Pricing (Harga Beli vs Buyback)** & **Mark-to-Market (`1580`/`3300 OCI`)**, simulasi KPR & pelunasan utang aktuaria, **Mode Personal Ringkas vs Audit Akuntansi Pribadi Lengkap**, serta analitik **Google Gemini AI** (**23 endpoint modular**).

> **Ringkasan Inventaris Terverifikasi (18 Desember 2026):**
> **46 COA Standar** (`src/coaUtils.ts` ↔ PostgreSQL `user_master_configs`) · **24 Tabel PostgreSQL** (`src/db/schema.ts`) · **114 Komponen React** (`src/components/`) · **57 Modul Utilitas** (`src/utils/`) · **7 Custom Hooks** (`src/hooks/`) · **17 Modul Server Modular** (`src/server/`) · **38 Berkas Unit & Integrasi HTTP Test** · **23 Endpoint Gemini AI** · **Sistem Desain Resmi (`DESIGN.md`)**.

---

## Peta Dokumentasi Terorganisir (5 Kelompok)

### Kelompok 1 — Ikhtisar, Arsitektur & Panduan Pengembang
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[../README.md](../README.md)** | Panduan utama proyek: ringkasan fitur, cara instalasi lokal, alur penggunaan 6 langkah, dan ringkasan endpoint API. |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | Arsitektur full-stack React 19 + Vite (`AppShell` + 7 hooks) + Express modular + Neon PostgreSQL (**24 tabel**), autentikasi cookie `nw_session` `HttpOnly`, RBAC personal/peninjau, backup AES-GCM-256, dan PWA Service Worker. |
| **[CORE_MODULES_AND_TYPES.md](./CORE_MODULES_AND_TYPES.md)** | Kamus rujukan tipe data domain (`src/types.ts`) dan modul utilitas inti (`accountingEngine`, `accountingLedger`, `goldPricing`, `monthlyClosingAudit`, `dayBookAndTds`, `partyAndPettyCash`, `debt*`, `kprPresets`, `receiptStorageAdapter`, `workspaceEntityEngine`, dll.). |
| **[COMPONENTS_AND_EXTENSION_GUIDE.md](./COMPONENTS_AND_EXTENSION_GUIDE.md)** | Katalog terkelompok komponen React di `src/components/`, antarmuka props utama, dan panduan ekstensi/performa dataset besar. |
| **[UI_DESIGN_AND_DEVELOPMENT_GUIDE.md](./UI_DESIGN_AND_DEVELOPMENT_GUIDE.md)** | Panduan resmi pengembangan desain UI: *design tokens*, sistem grid responsif mobile–tablet–desktop, aturan anti-tumpuk mobile, preset fisika spring `motion/react`, pola kartu & Master Kategori, serta checklist QA UI. |

### Kelompok 2 — Mesin Akuntansi, 46 COA, Emas Dual-Pricing & Integritas Ledger
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[ACCOUNTING_ENGINE.md](./ACCOUNTING_ENGINE.md)** | Spesifikasi aturan akuntansi & rumus matematika: **46 COA kanonis (`1100–5970`)**, 11 sifat transaksi, MTM Investasi (`1500`/`1580`/`3300 OCI`) & biaya jual (`5910`), **Emas Dual-Pricing** (Avg Buy vs Buyback NRV), IRR aktuaria KPR flat (`solveFlatToEffectiveApr`), Pajak UU HPP + pemisahan PPh Final investasi, Zakat Mal (neto utang jatuh tempo) & Zakat Profesi (BAZNAS 85g/12 & Qiyas 522kg), serta CFP Ratios. |
| **[ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md](./ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md)** | Penjabaran teknis **6 fase siklus hidup** `AccountingEngine` (normalisasi tanggal lokal cache `4096`, indeks periode `Map`, pemisahan KPR, penyusutan akhir tahun `5960/1690`, dan algoritma deteksi/simulasi pembersihan anomali GL). |
| **[LedgerIntegrity.md](./LedgerIntegrity.md)** | Panduan operasional auditor/pengguna: diagram alur **Mermaid** validasi integritas, **matriks perbaikan anomali** COA & buku besar, serta langkah-langkah penggunaan 4 tab `AccountingIntegrityModal`. *(Melengkapi dokumen siklus hidup di atas untuk sisi alur UI/operasional.)* |

### Kelompok 3 — Backend API Modular, Database 24 Tabel, Sinkronisasi & Keamanan
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[API_AND_DATABASE.md](./API_AND_DATABASE.md)** | Rincian skema Drizzle ORM **24 tabel** (`src/db/schema.ts`, termasuk `receipt_attachments`), router modular (`authRoutes`, `syncRoutes`, `transactionRoutes`, `receiptRoutes`, `ai/*`), endpoint `/api/db/*`, dan **23 endpoint Gemini AI**. |
| **[DATA_SYNCHRONIZATION_PROTOCOL.md](./DATA_SYNCHRONIZATION_PROTOCOL.md)** | Protokol **Neon PostgreSQL Single Source of Truth**: hidrasi otoritatif saat login, *selective domain sync* (`dirtyDomains`) + debounce `450ms`, penguncian revisi atomik `SELECT ... FOR UPDATE` (`syncRevision` HTTP `409`), validasi jurnal & Period Lock (`HTTP 422`), penyimpanan struk `/api/db/receipts`, dan pemulihan *cold-start* (`withDbRetry`). |
| **[SECURITY.md](./SECURITY.md)** | Kontrol keamanan aktif (`nw_session` HMAC-SHA256 `HttpOnly`, proteksi CSRF, RBAC `owner`/`finance`/`auditor` server & klien, validasi *magic bytes* unggah struk, `scrypt` asinkron, isolasi tenant ketat, rate limiter, Strict CSP + HSTS, hak hapus UU PDP `DELETE /api/db/me`). |

### Kelompok 4 — Audit Menyeluruh & Roadmap Pengembangan
| Berkas | Peran & Cakupan Utama |
| :--- | :--- |
| **[AUDIT_AND_ROADMAP.md](./AUDIT_AND_ROADMAP.md)** | **Laporan Audit Menyeluruh & Evolusi v2.2 → v2.7**: Audit perhitungan akuntansi pribadi, verifikasi **46/46 COA PostgreSQL**, penyederhanaan murni ke ruang lingkup Personal Finance, penguatan RBAC & penguncian revisi `FOR UPDATE`, penyimpanan struk server, modularisasi backend/hooks, serta roadmap lanjutan. |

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
| **Database & ORM** | Neon PostgreSQL (`pg` `^8.22.0` + SSL), Drizzle ORM `^0.45.2`, `drizzle-kit` `^0.31.10` (**24 tabel**) |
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
    ├── App.tsx                  # Orchestrator state global, NAV_GROUPS, Mode Personal/Audit, & RBAC
    ├── types.ts                 # Seluruh kontrak tipe domain personal finance, jurnal, investasi, & audit
    ├── coaUtils.ts              # 46 Master COA standar (1100–5970), auto-upgrade legacy label, & scanner integritas
    ├── categoryHierarchy.ts     # Pohon kategori bertingkat & pemetaan kategori → COA
    ├── apiClient.ts             # Klien HTTP cookie HttpOnly (/api/db/*, transaksi CRUD, & struk /receipts)
    ├── hooks/                   # 7 custom hooks (sync, server pagination, budget/emergency, savings/snapshots, UX)
    ├── db/                      # Pool Neon PostgreSQL SSL (index.ts) & skema 24 tabel (schema.ts)
    ├── server/                  # Router modular: api.ts, authRoutes, syncRoutes, transactionRoutes, receiptRoutes, rbacMiddleware, syncDomainPlanner, schemaMigration, security, fieldEncryption, fxRoutes, & ai/* (23 endpoint AI)
    ├── utils/                   # 57 modul utilitas inti + unit test
    └── components/              # 114 berkas komponen React UI, visualisasi D3/Recharts, & panel audit
```

---

## Skrip NPM (`package.json`)

| Skrip | Perintah | Fungsi |
| :--- | :--- | :--- |
| `npm run dev` | `tsx server.ts` | Menjalankan Express + Vite middleware pada **port 3000**. |
| `npm run lint` | `tsc --noEmit` | Pemeriksaan tipe TypeScript menyeluruh (**0 error**). |
| `npm test` | `tsx --test ...` | Menjalankan seluruh **38 berkas unit test & integrasi HTTP server**. |
| `npm run build` | `vite build && esbuild server.ts ...` | Membangun frontend (`dist/`) dan membundel server produksi (`dist/server.cjs`). |
| `npm start` | `node dist/server.cjs` | Menjalankan bundel server produksi. |
