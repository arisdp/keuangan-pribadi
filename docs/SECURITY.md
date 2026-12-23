# Panduan Keamanan & Hardening Nusantara Wealth

Dokumen ini mendokumentasikan kontrol keamanan yang sudah aktif, kebijakan pengelolaan *secrets*, serta daftar kesenjangan keamanan (*security gaps*) yang teridentifikasi pada audit 2 Desember 2026 dan wajib diselesaikan sebelum peluncuran produksi publik.

---

## 1. Kontrol Keamanan yang Sudah Aktif

| Area | Implementasi Saat Ini | Lokasi Kode |
| :--- | :--- | :--- |
| **Autentikasi Sesi Cookie `HttpOnly` & CSRF (S1)** | Login dan registrasi PostgreSQL (`user-${crypto.randomUUID()}`) menerbitkan cookie `nw_session` tertandatangani **HMAC-SHA256** (`HttpOnly; SameSite=Lax; Secure` di produksi). Seluruh mutasi divalidasi `isCsrfRequestValid`, dan seluruh `/api/db/*` privat & 23 endpoint AI menurunkan `userId` eksklusif dari sesi terverifikasi; auto-provisioning user di `/sync` telah dihapus. | `src/server/security.ts`, `src/server/api.ts`, `src/server/authRoutes.ts`, `server.ts`, `src/apiClient.ts` |
| **RBAC Server & Klien (`owner` / `finance` / `auditor`)** | Penegakan peran berbasis `user_master_configs.workspace_role` langsung di middleware server (`createRequireWorkspacePermission`, menolak `HTTP 403 FORBIDDEN_ROLE` untuk tulis/hapus oleh `auditor` atau aksi khusus `owner`) serta banner **Mode Hanya-Baca** dan guard `requireWritePermission` pada UI. | `src/server/rbacMiddleware.ts`, `src/utils/workspaceEntityEngine.ts`, `src/App.tsx` |
| **Isolasi Multi-Tenant Ketat (S2)** | Seluruh penghapusan dibatasi ketat `WHERE user_id = ${userId}` (serta subquery kepemilikan `debt_id`/`asset_id`). `ensureStrictUserScopedId` mewajibkan prefix persis `${userId}_` sehingga `user-1` tidak dapat bertabrakan dengan `user-10`. | `src/server/security.ts`, `src/server/syncRoutes.ts`, `src/server/transactionRoutes.ts` |
| **Validasi Unggah Struk Biner (`/api/db/receipts`)** | Lampiran struk disimpan terpisah pada tabel `receipt_attachments` dengan allowlist MIME ketat (`image/jpeg`, `image/png`, `image/webp`), pemeriksaan **magic bytes** biner (memblokir HTML/SVG/skrip palsu), batas ukuran 2 MB, sanitasi nama berkas, regex kunci aman, serta verifikasi kepemilikan `user_id` di setiap `GET`/`DELETE`. | `src/server/receiptRoutes.ts`, `src/components/modals/ReceiptAttachmentModal.tsx` |
| **Password Hashing Asinkron & Rate-Limit (S4/S7)** | `crypto.scrypt` non-blocking (`hashPasswordAsync` / `verifyPasswordAsync`, salt 16-byte + `timingSafeEqual`), validasi min. 6 karakter konsisten di klien & server, endpoint `POST /api/db/auth/change-password`, serta *sliding-window rate limiter* pada `/auth/*` (12 req/15 mnt) dan 23 endpoint AI (60 req/15 mnt). | `src/server/security.ts`, `src/server/authRoutes.ts`, `server.ts`, `src/components/layout/LoginScreen.tsx` |
| **Guard Akun Demo Produksi (S3)** | Seeding akun demo `ariesD` dibatasi hanya saat `NODE_ENV !== 'production'` atau `SEED_DEMO_USER=true` (mendukung `DEMO_USER_PASSWORD`). | `src/server/schemaMigration.ts` |
| **Period Lock, Penguncian `FOR UPDATE` & Migrasi Non-Destruktif (AC3/S6)** | `POST /api/db/sync` & CRUD `/api/db/transactions` memvalidasi immutabilitas periode tutup buku terkunci (`HTTP 422 PERIOD_LOCK_VIOLATION`), memvalidasi jurnal hanya secara opsional bila payload klien warisan mengirim `journalEntries`/`journalLines` (`hasJournalPayload`, `HTTP 422`), mengunci baris `user_master_configs` dengan **`SELECT ... FOR UPDATE`** sebelum memeriksa `expectedRevision` (`HTTP 409 Conflict`), dan migrasi `fixFkConstraints()` di `schemaMigration.ts` dijamin 100% non-destruktif tanpa penghapusan data pengguna. | `src/server/security.ts`, `src/server/syncRoutes.ts`, `src/server/transactionRoutes.ts`, `src/server/schemaMigration.ts` |
| **Validasi Skema Payload API (Zod)** | Seluruh payload autentikasi, query & body transaksi, dan field JSONB `POST /api/db/sync` (`masterCategories` kedalaman maks 8 tingkat / 1.000 node, `netWorthSnapshots`, `fxRates`, `quickAddPresets`, `categorizationRules`) divalidasi ketat dengan skema Zod sebelum menyentuh database (`HTTP 400 VALIDATION_ERROR`). | `src/server/requestSchemas.ts`, `src/server/authRoutes.ts`, `src/server/transactionRoutes.ts`, `src/server/syncRoutes.ts` |
| **Isolasi Penyimpanan Browser per `userId` & Pemulihan Tutup Tab** | Cache AI (`nw_ai_cache_v2:${userId}:*`), antrean offline (`fin_offline_tx_queue_v2:${userId}` + IndexedDB per pengguna), staging pemulihan sinkronisasi tutup tab > 60 KB (`nw_pending_sync_recovery_v1:${userId}`), preferensi pengguna, catatan koneksi, dan struk offload diisolasi ketat per `userId` serta dibersihkan otomatis saat logout bersama log interaksi klien. `secureStorage.ts` secara eksplisit dibatasi hanya sebagai obfuskasi ringan metadata UI non-sensitif (bukan enkripsi kriptografi). | `src/utils/aiClientCache.ts`, `src/utils/offlineQueueEngine.ts`, `src/utils/pendingSyncRecovery.ts`, `src/utils/userStorageScope.ts`, `src/utils/secureStorage.ts` |
| **HTTP Security Headers, Strict CSP & Korelasi `X-Request-Id` (S10)** | `app.disable("x-powered-by")`, middleware korelasi `X-Request-Id` (`src/server/requestContext.ts`, terekam di `dbLogger` dan `logClientInteraction`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security` + `Content-Security-Policy` ketat (`script-src 'self'`, `frame-ancestors 'none'`) di produksi, kompresi Brotli/Gzip, `process.env.PORT`, dan batas payload `express.json({ limit: "5mb" })`. | `server.ts`, `src/server/requestContext.ts`, `src/server/httpCompression.ts`, `src/api/httpCore.ts` |
| **Hak Privasi UU PDP, Pencabutan Sesi Perangkat Lain & Isolasi Log (S9/S10)** | `GET /api/db/logs` terisolasi per `session.userId` (`dbLogger`), respons `/auth/forgot-password` seragam anti-enumerasi, endpoint `POST /api/db/auth/revoke-all-sessions` menaikkan `tokenVersion` agar seluruh perangkat lain langsung keluar tanpa wajib ganti sandi, dan modal **Keamanan Akun & Privasi** (`AccountSecurityModal`) menyediakan **Ganti Kata Sandi**, **Keluar dari Semua Perangkat Lain**, **Kebijakan Privasi**, dan **Hapus Akun Permanen** (`DELETE /api/db/me` cascading seluruh tabel pengguna). | `src/utils/dbLogger.ts`, `src/server/authRoutes.ts`, `src/components/modals/AccountSecurityModal.tsx` |
| **Redaksi Log & Error** | Masking terpusat untuk `DATABASE_URL`, token Bearer, JWT, API key, secret environment, dan error koneksi/sintaks SQL PostgreSQL agar tidak bocor ke respons API maupun konsol produksi. | `src/utils/dbLogger.ts`, `src/utils/logger.ts`, `src/utils/securityFilters.test.ts` |
| **Isolasi Secret Klien** | Tidak ada API key atau konfigurasi rahasia di sisi klien; integrasi Firebase & Google Sheets API telah dihapus sepenuhnya dari kode sumber dan `package.json`. | `.gitignore`, `.env.example`, `server.ts` |
| **Proteksi Endpoint Destruktif & DDL** | `POST /api/db/fix-users-schema` dan `POST /api/db/rebuild-schema` dinonaktifkan secara default (`403 SCHEMA_MIGRATION_DISABLED`) kecuali flag environment eksplisit aktif & peran `owner`. `GET /api/db/schema` memakai whitelist tabel (`ALLOWED_SCHEMA_TABLES`). `GET /api/db/inspect-users` dibatasi hanya mengembalikan baris milik `session.userId` dengan kolom password teredaksi. | `src/server/authRoutes.ts`, `src/server/rbacMiddleware.ts` |
| **Cadangan Terenkripsi Portabel (Termasuk Foto Struk)** | Ekspor/impor backup JSON memakai enkripsi klien **PBKDF2 (100.000 iterasi, SHA-256) + AES-GCM-256** dengan passphrase pengguna, serta otomatis menyertakan dan mengunggah ulang foto struk tersimpan di server (`/api/db/receipts`) agar backup tetap utuh lintas akun/server. | `src/utils/cryptoBackup.ts`, `src/utils/backupReceiptBundler.ts`, `src/components/modals/BackupDataModal.tsx` |
| **Koneksi Database SSL** | Pool `pg` ke Neon PostgreSQL mengaktifkan SSL (`DATABASE_SSL_MODE=require`, mendukung `verify-ca`/`verify-full` & `DATABASE_SSL_CA`), dan metadata publik menyembunyikan hostname/kredensial (`publicDbConnectionMetadata`). | `src/db/index.ts` |

---

## 2. Kebijakan Secrets & Tindakan Rotasi Pasca-Kebocoran

1. **Dilarang keras** melakukan commit terhadap berkas `.env`, `*.pem`, atau `*.key`.
2. Seluruh kunci layanan (`GEMINI_API_KEY`, `DATABASE_URL`, `SESSION_SECRET`) wajib disimpan di environment server (`.env` lokal atau Secrets Manager platform hosting).

---

## 3. Status Remediasi & Sisa Backlog Sebelum Peluncuran Publik

### Sudah Diselesaikan (3 sampai 4 Desember 2026)
- **[S1] Selesai:** Cookie sesi `nw_session` tertandatangani HMAC-SHA256 (`HttpOnly; SameSite=Lax; Secure` di produksi), `/auth/me`, `/auth/logout`, `/auth/change-password`, ID `user-${crypto.randomUUID()}`, penghapusan auto-provisioning user di `/sync`, serta penghapusan jalur autentikasi ganda Firebase/Google OAuth.
- **[S2] Selesai:** Penghapusan seluruh klausa `LIKE` / `NOT EXISTS` lintas-tenant di `POST /api/db/sync` dan penerapan `ensureStrictUserScopedId` (prefix persis `${userId}_`).
- **[S3] Selesai:** Pembatasan seeding akun demo `ariesD` hanya pada lingkungan non-produksi atau `SEED_DEMO_USER=true`.
- **[S4] Selesai:** Middleware autentikasi sesi + *sliding-window rate limiter* pada seluruh endpoint AI `/api/*`.
- **[S5] Selesai:** Penghapusan duplikasi `vite`, penghapusan penuh SDK `firebase` & `googleapis` yang tidak terpakai (sekaligus menghilangkan kerentanan transitif `@grpc/grpc-js`), serta `npm audit fix`.
- **[S6] Selesai:** Penguncian baris atomik `SELECT ... FOR UPDATE` pada `sync_revision` di `syncRoutes.ts` & `transactionRoutes.ts` (`expectedRevision` -> HTTP `409 Conflict` + muat ulang otomatis di klien).
- **[S7] Selesai:** Migrasi hashing kata sandi ke `crypto.scrypt` asinkron non-blocking + *rate limiter* endpoint `/auth/*`.
- **[S9] Selesai (Log & Enumerasi):** Isolasi `GET /api/db/logs` ketat per `session.userId` dan respons seragam pada `/auth/forgot-password`.
- **[S10] Selesai:** Modal UI Keamanan Akun & Privasi (`AccountSecurityModal.tsx`: Ganti Kata Sandi, Kebijakan Privasi UU PDP, dan `DELETE /api/db/me` hapus akun permanen) + header CSP ketat dan HSTS di produksi.
- **[A2 / AC3] Selesai:** Validasi double-entry opsional (`HTTP 422`) + validasi immutabilitas kunci periode (`HTTP 422 PERIOD_LOCK_VIOLATION`).
- **[RBAC & Upload Struk] Selesai:** Penegakan peran `owner`/`finance`/`auditor` pada server & klien, penonaktifan endpoint DDL secara default (`403 SCHEMA_MIGRATION_DISABLED`), serta validasi *magic bytes* pada penyimpanan struk `/api/db/receipts`.
- **[D1] Selesai:** Seluruh fallback AI di `src/server/ai/*` tidak mengarang angka fiktif dan menampilkan penanda Mode Estimasi Lokal (Non-AI) secara transparan di UI.

### Sisa Backlog Pra-Go-Live Publik
1. **[Operasional]** Set `SESSION_SECRET` acak ≥ 32 karakter di environment produksi.
2. **[Pra-Komersial]** Minimisasi payload transaksi mentah ke Gemini + persetujuan privasi AI eksplisit sebelum panggilan pertama, serta pengiriman email reset password nyata (Resend/SES) dengan token sekali-pakai.
