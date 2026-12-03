# Panduan Keamanan & Hardening Nusantara Wealth

Dokumen ini mendokumentasikan kontrol keamanan yang sudah aktif, kebijakan pengelolaan *secrets*, serta daftar kesenjangan keamanan (*security gaps*) yang teridentifikasi pada audit 2 Desember 2026 dan wajib diselesaikan sebelum peluncuran produksi publik.

---

## 1. Kontrol Keamanan yang Sudah Aktif

| Area | Implementasi Saat Ini | Lokasi Kode |
| :--- | :--- | :--- |
| **Autentikasi Sesi Cookie `HttpOnly` (S1)** | Login, registrasi (`user-${crypto.randomUUID()}`), dan Google OAuth (`/auth/google-session`) menerbitkan cookie `nw_session` tertandatangani **HMAC-SHA256** (`HttpOnly; SameSite=Lax; Secure` di produksi). Seluruh `/api/db/*` privat & 21 endpoint AI menurunkan `userId` eksklusif dari sesi terverifikasi; auto-provisioning user di `/sync` telah dihapus. | `src/server/security.ts`, `src/server/api.ts`, `server.ts`, `src/apiClient.ts`, `src/googleSheets.ts` |
| **Isolasi Multi-Tenant Ketat (S2)** | Seluruh klausa wildcard `LIKE` / `NOT EXISTS` lintas-tenant di `POST /api/db/sync` telah dihapus dan diganti filter `WHERE user_id = ${userId}` (serta subquery kepemilikan `debt_id`/`asset_id`). `ensureStrictUserScopedId` mewajibkan prefix persis `${userId}_` sehingga `user-1` tidak dapat bertabrakan dengan `user-10`. | `src/server/security.ts`, `src/server/api.ts` |
| **Password Hashing Asinkron & Rate-Limit (S4/S7)** | `crypto.scrypt` non-blocking (`hashPasswordAsync` / `verifyPasswordAsync`, salt 16-byte + `timingSafeEqual`), validasi min. 6 karakter konsisten di klien & server, endpoint `POST /api/db/auth/change-password`, serta *sliding-window rate limiter* pada `/auth/*` (12 req/15 mnt) dan 21 endpoint AI (60 req/15 mnt). | `src/server/security.ts`, `src/server/api.ts`, `server.ts`, `src/components/LoginScreen.tsx` |
| **Guard Akun Demo Produksi (S3)** | Seeding akun demo `ariesD` dibatasi hanya saat `NODE_ENV !== 'production'` atau `SEED_DEMO_USER=true` (mendukung `DEMO_USER_PASSWORD`). | `src/server/api.ts` |
| **Validasi Jurnal & Konkurensi Optimistik (A2/S6)** | `POST /api/db/sync` memvalidasi keseimbangan double-entry (`validateBalancedJournalPayload`, HTTP `422`) dan `expectedRevision` terhadap `user_master_configs.sync_revision` (HTTP `409 Conflict`) sebelum menulis ke DB. | `src/server/security.ts`, `src/server/api.ts`, `src/App.tsx` |
| **HTTP Security Headers** | `app.disable("x-powered-by")`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security` (produksi), `process.env.PORT`, dan batas payload `express.json({ limit: "5mb" })`. | `server.ts` |
| **Redaksi Log & Error** | Masking terpusat untuk `FIREBASE_*`, `DATABASE_URL`, token Bearer, JWT, API key, dan error koneksi/sintaks SQL PostgreSQL agar tidak bocor ke respons API maupun konsol produksi. | `src/utils/dbLogger.ts`, `src/utils/logger.ts`, `src/utils/securityFilters.test.ts` |
| **Isolasi Secret Klien** | `firebase-applet-config.json` telah dikeluarkan dari tracking Git (`.gitignore:9`). Konfigurasi Firebase Web SDK dimuat dinamis melalui `GET /api/firebase-config` dari environment server. | `.gitignore`, `src/googleSheets.ts`, `server.ts` |
| **Proteksi Endpoint Destruktif** | `POST /api/db/rebuild-schema` dinonaktifkan secara default (`403 Forbidden`) kecuali `ALLOW_DESTRUCTIVE_DB_REBUILD=true`. `GET /api/db/schema` memakai whitelist **23 tabel** (`ALLOWED_SCHEMA_TABLES`). `GET /api/db/inspect-users` dibatasi hanya mengembalikan baris milik `session.userId` dengan kolom password teredaksi. | `src/server/api.ts` |
| **Cadangan Terenkripsi** | Ekspor/impor backup JSON memakai enkripsi klien **PBKDF2 (100.000 iterasi, SHA-256) + AES-GCM-256** dengan passphrase pengguna. | `src/utils/cryptoBackup.ts` |
| **Koneksi Database SSL** | Pool `pg` ke Neon PostgreSQL mengaktifkan SSL (`DATABASE_SSL_MODE=require`, mendukung `verify-ca`/`verify-full` & `DATABASE_SSL_CA`), dan metadata publik menyembunyikan hostname/kredensial (`publicDbConnectionMetadata`). | `src/db/index.ts` |

---

## 2. Kebijakan Secrets & Tindakan Rotasi Pasca-Kebocoran

1. **Dilarang keras** melakukan commit terhadap berkas `.env`, `firebase-applet-config.json`, `*.pem`, atau `*.key`.
2. Seluruh kunci layanan (`GEMINI_API_KEY`, `NEON_DATABASE_URL`, `DATABASE_URL`, `FIREBASE_*`) wajib disimpan di environment server (`.env` lokal atau Secrets Manager platform hosting).
3. **Tindakan wajib untuk alert GitHub Secret Scanning (`firebase-applet-config.json`)**:
   - Lakukan rotasi/pembatasan HTTP Referrer & API Restriction pada key Google/Firebase lama di Google Cloud Console / Firebase Console.
   - Jika repositori bersifat publik, pertimbangkan pembersihan riwayat commit lama menggunakan `git filter-repo` atau BFG Repo-Cleaner, lalu tandai alert di GitHub Secret Scanning sebagai *Revoked*.

---

## 3. Status Remediasi & Sisa Backlog Sebelum Peluncuran Publik

### Sudah Diselesaikan (3 Desember 2026)
- ✅ **[S1]** Cookie sesi `nw_session` tertandatangani HMAC-SHA256 (`HttpOnly; SameSite=Lax; Secure` di produksi), `/auth/me`, `/auth/logout`, `/auth/google-session`, `/auth/change-password`, ID `user-${crypto.randomUUID()}`, penghapusan auto-provisioning user di `/sync`.
- ✅ **[S2]** Penghapusan seluruh klausa `LIKE` / `NOT EXISTS` lintas-tenant di `POST /api/db/sync` dan penerapan `ensureStrictUserScopedId` (prefix persis `${userId}_`).
- ✅ **[S3]** Pembatasan seeding akun demo `ariesD` hanya pada lingkungan non-produksi atau `SEED_DEMO_USER=true`.
- ✅ **[S4]** Middleware autentikasi sesi + *sliding-window rate limiter* pada seluruh 21 endpoint AI `/api/*`.
- ✅ **[S6]** Kontrol konkurensi optimistik `sync_revision` (`expectedRevision` → HTTP `409 Conflict` + muat ulang otomatis di klien).
- ✅ **[S7]** Migrasi hashing kata sandi ke `crypto.scrypt` asinkron non-blocking + *rate limiter* endpoint `/auth/*`.
- ✅ **[A2]** Validasi double-entry jurnal server-side (`validateBalancedJournalPayload` → HTTP `422` untuk jurnal tidak seimbang/yatim/negatif).
- ✅ **[D1]** Fallback `/api/parse-natural-transaction` tidak lagi mengarang `Rp 50.000`, mengembalikan `amount: 0`, `needsManualAmount: true`, `isFallback: true`, dan menampilkan peringatan kuning transparan di UI.

### Sisa Backlog Pra-Go-Live Publik
1. **[Tinggi — S5] Patch Dependensi (`npm audit fix`)**: Perbarui dependensi rentan, pindahkan `vite` ke `devDependencies`, dan aktifkan CI audit.
2. **[Sedang — S8/S9/S10]** Minimisasi payload transaksi ke Gemini + persetujuan privasi AI (UU PDP), pengiriman email reset password nyata dengan token sekali-pakai, endpoint **hapus akun (`DELETE /api/db/me`)**, kebijakan `Content-Security-Policy` (CSP), serta halaman Kebijakan Privasi.
3. **[Operasional]** Set `SESSION_SECRET` acak ≥ 32 karakter di environment produksi, dan rotasi key Firebase lama bila repositori pernah publik.
