# Indeks Dokumentasi Teknis Nusantara Wealth

Dokumentasi teknis untuk pengembang **Nusantara Wealth**, aplikasi manajemen keuangan pribadi berbasis Master Kategori tunggal (tanpa COA), Neon PostgreSQL (21 tabel skema + migrasi SQL `001` sampai `004`), Dual-Pricing Emas, simulasi KPR dan utang, Mode Ringkas dan Mode Lengkap, ekspor Excel 8-Sheet, serta 23 endpoint Google Gemini AI.

> **Inventaris Terverifikasi (22 Desember 2026):**
> Master Kategori tunggal (`src/categoryHierarchy.ts`, `categoryMigrationEngine.ts`, `categoryLedgerBalances.ts`) · 21 Tabel Skema PostgreSQL (`src/db/schema.ts`) · 129 Komponen React (`src/components/`) · 65 Modul Utilitas (`src/utils/`) · 11 Custom Hooks (`src/hooks/`) · 22 Modul Server (`src/server/`) · 46 Berkas Test (239/239 lulus) · 23 Endpoint Gemini AI · Panduan Desain (`DESIGN.md`).

---

## Peta Dokumentasi (5 Kelompok)

### Kelompok 1: Ikhtisar, Arsitektur & Panduan Pengembang
| Berkas | Cakupan Utama |
| :--- | :--- |
| **[../README.md](../README.md)** | Panduan umum proyek, daftar fitur untuk pengguna, instalasi lokal, dan ringkasan API. |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | Arsitektur React 19 + Vite (`AppShell` + 11 hooks) + Express modular + Neon PostgreSQL, migrasi kategori otomatis saat login, autentikasi cookie `nw_session`, RBAC, backup AES-GCM-256, dan PWA. |
| **[CORE_MODULES_AND_TYPES.md](./CORE_MODULES_AND_TYPES.md)** | Referensi tipe data domain (`src/types.ts`) dan fungsi utilitas inti (`accountingEngine`, `categoryHierarchy`, `categoryMigrationEngine`, `categoryLedgerBalances`, `goldPricing`, `monthlyClosingAudit`, `excelAndSptExporter`, `debt*`, `kprPresets`, dll.). |
| **[COMPONENTS_AND_EXTENSION_GUIDE.md](./COMPONENTS_AND_EXTENSION_GUIDE.md)** | Katalog komponen React di `src/components/`, props utama, dan panduan pengembangan fitur baru. |
| **[UI_DESIGN_AND_DEVELOPMENT_GUIDE.md](./UI_DESIGN_AND_DEVELOPMENT_GUIDE.md)** | Panduan desain UI: token warna, grid responsif mobile sampai desktop, aturan anti-tumpuk mobile, preset animasi `motion/react`, dan checklist QA UI. |

### Kelompok 2: Mesin Perhitungan, Neraca Saldo & Pemeriksaan Data
| Berkas | Cakupan Utama |
| :--- | :--- |
| **[ACCOUNTING_ENGINE.md](./ACCOUNTING_ENGINE.md)** | Aturan perhitungan dan rumus keuangan: Master Kategori (`categoryId`, `systemRole`, `aliases`, `isArchived`, `financialImpact`), 14 sifat transaksi, Neraca dan Neraca Saldo berbasis kategori, Dual-Pricing Emas, IRR aktuaria KPR flat, PPh UU HPP, Zakat Mal/Profesi, dan rasio CFP. |
| **[ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md](./ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md)** | Penjabaran 6 fase siklus hidup `AccountingEngine` (normalisasi tanggal lokal, indeks periode `Map`, pemisahan pokok/bunga KPR, penyusutan aset tetap, dan algoritma pemeriksaan saldo dompet). |
| **[LedgerIntegrity.md](./LedgerIntegrity.md)** | Panduan audit data dan saldo: diagram alur validasi 3 pilar, matriks perbaikan masalah transaksi dan kategori, serta langkah penggunaan `AccountingIntegrityModal`. |

### Kelompok 3: Backend API, Database, Sinkronisasi & Keamanan
| Berkas | Cakupan Utama |
| :--- | :--- |
| **[API_AND_DATABASE.md](./API_AND_DATABASE.md)** | Skema Drizzle ORM 21 tabel, migrasi SQL `001` sampai `004`, router server modular (`authRoutes`, `syncRoutes`, `transactionRoutes`, `receiptRoutes`, `ai/*`), endpoint `/api/db/*`, dan 23 endpoint Gemini AI. |
| **[DATA_SYNCHRONIZATION_PROTOCOL.md](./DATA_SYNCHRONIZATION_PROTOCOL.md)** | Protokol sinkronisasi PostgreSQL: pemuatan data dan migrasi kategori saat login, simpan selektif per domain (debounce 450ms), penguncian revisi `SELECT ... FOR UPDATE` (`409`), kunci periode (`422`), peringatan riwayat terpotong (`> 2.500` transaksi), dan penyimpanan struk `/api/db/receipts`. |
| **[SECURITY.md](./SECURITY.md)** | Kontrol keamanan aktif: cookie `nw_session` HMAC-SHA256 `HttpOnly`, proteksi CSRF, RBAC (`owner`/`finance`/`auditor`), migrasi FK non-destruktif, validasi *magic bytes* struk, hashing `scrypt`, isolasi tenant, rate limiter, Strict CSP + HSTS, dan hak hapus UU PDP (`DELETE /api/db/me`). |

### Kelompok 4: Riwayat Audit & Roadmap
| Berkas | Cakupan Utama |
| :--- | :--- |
| **[AUDIT_AND_ROADMAP.md](./AUDIT_AND_ROADMAP.md)** | Catatan audit dan perkembangan v2.0 sampai v2.8, termasuk refaktor Master Kategori tunggal tanpa COA, perbaikan regresi, dan rencana tahap berikutnya. |

### Kelompok 5: Analitik Produk
| Berkas | Cakupan Utama |
| :--- | :--- |
| **[ANALYTICS_TRACKING_PLAN.md](./ANALYTICS_TRACKING_PLAN.md)** | Indeks kesiapan pengukuran, taksonomi event `object_action`, definisi konversi, dan batasan privasi UU PDP. |

---

## Stack Teknologi (`package.json`)

| Lapisan | Teknologi & Versi |
| :--- | :--- |
| **Frontend UI** | React `^19.0.1`, TypeScript `~5.8.2`, Tailwind CSS `^4.1.14` (`@tailwindcss/vite`), Lucide React `^0.546.0`, Motion `^12.23.24` |
| **Visualisasi Data** | D3 `^7.9.0`, `d3-sankey` `^0.12.3`, Recharts `^3.9.2` |
| **Ekspor & Impor Dokumen** | `pdfjs-dist`, `write-excel-file`, `jspdf` `^4.2.1`, `html2canvas` `^1.4.1` |
| **Backend & Server** | Express `^4.21.2`, Vite `^6.2.3`, `tsx` `^4.21.0`, `esbuild` `^0.25.0`, `dotenv` `^17.2.3` |
| **Database & ORM** | Neon PostgreSQL (`pg` `^8.22.0` + SSL), Drizzle ORM `^0.45.2`, `drizzle-kit` `^0.31.10` (21 tabel skema + `schema_migrations` `001` sampai `004`) |
| **Kecerdasan Buatan** | `@google/genai` `^3.6.1` (23 endpoint AI modular dengan fallback lokal) |

---

## Struktur Direktori Ringkas

```text
/
├── README.md                    # Panduan utama dan instalasi cepat
├── DESIGN.md                    # Panduan sistem desain resmi
├── server.ts                    # Server Express (port 3000), Vite dev/static, CSP, dan mount router
├── public/                      # PWA manifest.json dan sw.js
├── docs/                        # 13 dokumen teknis (5 kelompok)
└── src/
    ├── AppShell.tsx             # Entry autentikasi ringan (memuat App.tsx secara lazy)
    ├── App.tsx                  # State global, navigasi, Mode Ringkas/Lengkap, migrasi kategori, dan RBAC
    ├── types.ts                 # Kontrak tipe domain (categoryId, financialImpact, systemRole, dll.)
    ├── categoryHierarchy.ts     # Master Kategori tunggal (systemRole, aliases, isArchived, rename, arsip)
    ├── coaUtils.ts              # Modul kompatibilitas lama dan riwayat perubahan master
    ├── apiClient.ts             # Klien HTTP cookie HttpOnly (/api/db/*, transaksi CRUD, struk)
    ├── hooks/                   # 11 custom hooks domain dan sinkronisasi
    ├── db/                      # Pool Neon PostgreSQL SSL (index.ts) dan skema 21 tabel (schema.ts)
    ├── server/                  # 22 modul server (auth, sync, transactions, receipts, rbac, migrations, ai/*)
    ├── utils/                   # 65 modul perhitungan & utilitas + berkas test
    └── components/              # 129 komponen React UI, grafik, dan panel laporan
```

---

## Skrip NPM (`package.json`)

| Skrip | Perintah | Fungsi |
| :--- | :--- | :--- |
| `npm run dev` | `tsx server.ts` | Menjalankan Express + Vite middleware pada port `3000`. |
| `npm run lint` | `tsc --noEmit` | Pemeriksaan tipe TypeScript (`0` error). |
| `npm test` | `node scripts/run-tests.mjs` | Menjalankan 46 berkas unit test dan integrasi HTTP (239 test). |
| `npm run build` | `vite build && esbuild server.ts ...` | Membangun frontend (`dist/`) dan bundel server produksi (`dist/server.cjs`). |
| `npm start` | `node dist/server.cjs` | Menjalankan server produksi. |
