# Panduan Keamanan & Hardening Nusantara Wealth

Dokumen ini mendokumentasikan kontrol keamanan yang sudah aktif, kebijakan pengelolaan *secrets*, serta daftar kesenjangan keamanan (*security gaps*) yang teridentifikasi pada audit 2 Desember 2026 dan wajib diselesaikan sebelum peluncuran produksi publik.

---

## 1. Kontrol Keamanan yang Sudah Aktif

| Area | Implementasi Saat Ini | Lokasi Kode |
| :--- | :--- | :--- |
| **Password Hashing** | `crypto.scryptSync` dengan salt acak 16-byte (`scrypt$<salt>$<hash>`) + `crypto.timingSafeEqual`; migrasi otomatis hash untuk akun legacy saat login sukses. | `src/server/api.ts:17-56` |
| **HTTP Security Headers** | `app.disable("x-powered-by")`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, batas payload `express.json({ limit: "5mb" })`. | `server.ts:16-25` |
| **Redaksi Log & Error** | Masking terpusat untuk `FIREBASE_*`, `DATABASE_URL`, token Bearer, JWT, API key, dan error koneksi/sintaks SQL PostgreSQL agar tidak bocor ke respons API maupun konsol produksi. | `src/utils/dbLogger.ts`, `src/utils/logger.ts`, `src/utils/securityFilters.test.ts` |
| **Isolasi Secret Klien** | `firebase-applet-config.json` telah dikeluarkan dari tracking Git (`.gitignore:9`). Konfigurasi Firebase Web SDK dimuat dinamis melalui `GET /api/firebase-config` dari environment server. | `.gitignore`, `src/googleSheets.ts`, `server.ts:41-58` |
| **Proteksi Endpoint Destruktif** | `POST /api/db/rebuild-schema` dinonaktifkan secara default (`403 Forbidden`) kecuali `ALLOW_DESTRUCTIVE_DB_REBUILD=true`. `GET /api/db/schema` memakai whitelist 16 tabel (`ALLOWED_SCHEMA_TABLES`). `GET /api/db/inspect-users` dibatasi hanya mengembalikan baris milik `X-User-Id` terkait dengan kolom password teredaksi. | `src/server/api.ts:583-736` |
| **Cadangan Terenkripsi** | Ekspor/impor backup JSON memakai enkripsi klien **PBKDF2 (100.000 iterasi, SHA-256) + AES-GCM-256** dengan passphrase pengguna. | `src/utils/cryptoBackup.ts` |
| **Koneksi Database SSL** | Pool `pg` ke Neon PostgreSQL mengaktifkan SSL (`DATABASE_SSL_MODE=require`, mendukung `verify-ca`/`verify-full` & `DATABASE_SSL_CA`), dan metadata publik menyembunyikan hostname/kredensial (`publicDbConnectionMetadata`). | `src/db/index.ts:23-155` |

---

## 2. Kebijakan Secrets & Tindakan Rotasi Pasca-Kebocoran

1. **Dilarang keras** melakukan commit terhadap berkas `.env`, `firebase-applet-config.json`, `*.pem`, atau `*.key`.
2. Seluruh kunci layanan (`GEMINI_API_KEY`, `NEON_DATABASE_URL`, `DATABASE_URL`, `FIREBASE_*`) wajib disimpan di environment server (`.env` lokal atau Secrets Manager platform hosting).
3. **Tindakan wajib untuk alert GitHub Secret Scanning (`firebase-applet-config.json`)**:
   - Lakukan rotasi/pembatasan HTTP Referrer & API Restriction pada key Google/Firebase lama di Google Cloud Console / Firebase Console.
   - Jika repositori bersifat publik, pertimbangkan pembersihan riwayat commit lama menggunakan `git filter-repo` atau BFG Repo-Cleaner, lalu tandai alert di GitHub Secret Scanning sebagai *Revoked*.

---

## 3. Batasan Saat Ini & Backlog Hardening Wajib Sebelum Go-Live

Merujuk pada [AUDIT_AND_ROADMAP.md](./AUDIT_AND_ROADMAP.md), item berikut **wajib ditangani** sebelum membuka pendaftaran publik:

1. **[Kritis — S1] Autentikasi Sesi/Token Server-Side**:
   - Saat ini otorisasi `/api/db/*` hanya memeriksa header `X-User-Id` dari klien tanpa verifikasi token.
   - **Target**: Terbitkan sesi atau JWT dalam cookie `HttpOnly; Secure; SameSite=Lax` saat login; turunkan `userId` eksklusif dari sesi terverifikasi; gunakan `crypto.randomUUID()` untuk ID user; hapus auto-provisioning user pada `ensureUserExists`.
2. **[Kritis — S2] Hapus Klausa Wildcard `LIKE` pada `POST /api/db/sync`**:
   - Klausa `LIKE ${userId + '_%'}` rentan terhadap wildcard `_` di SQL dan prefix-aliasing.
   - **Target**: Hapus seluruh klausa `LIKE` / `NOT EXISTS` lintas-tabel; tambahkan kolom `user_id` di tabel anak (`debt_payments`, `investment_price_history`) dan hapus eksklusif dengan `WHERE user_id = $1`. Tambahkan uji integrasi isolasi dua-tenant.
3. **[Tinggi — S3] Batasi Seeding Akun Demo**:
   - Akun `ariesD` / `123456` saat ini di-seed setiap startup (`src/server/api.ts:349-355`).
   - **Target**: Jalankan seeding hanya saat `NODE_ENV !== 'production'` atau `SEED_DEMO_USER=true`.
4. **[Tinggi — S4] Autentikasi, Rate-Limit & Minimisasi Data pada 21 Endpoint AI**:
   - Seluruh endpoint `/api/*` AI di `server.ts` belum memerlukan sesi/token, belum memiliki `express-rate-limit`/kuota harian, dan mengirimkan array transaksi penuh ke Gemini.
   - **Target**: Pasang middleware auth + rate-limit + kuota per paket, kirimkan agregat ringkas (tanpa deskripsi mentah/PII), dan tampilkan persetujuan privasi AI.
5. **[Tinggi — S5] Patch Dependensi (`npm audit fix`)**:
   - Per 2 Desember 2026, `npm audit --omit=dev` melaporkan 10 kerentanan (1 critical `proxy-addr`, 7 high, 2 moderate). Jalankan `npm audit fix`, pindahkan `vite` ke `devDependencies`, dan aktifkan Dependabot/CI audit.
6. **[Sedang — S7/S8/S9/S10] Hardening Tambahan & Kepatuhan UU PDP**:
   - Ubah `crypto.scryptSync` → `crypto.scrypt` asinkron + lockout login.
   - Hapus ketergantungan pada `secureStorage` (obfuscation XOR) untuk menyimpan identitas sesi setelah migrasi ke cookie `HttpOnly`.
   - Tambahkan `Content-Security-Policy` (CSP), `Strict-Transport-Security` (HSTS), `process.env.PORT`, alur reset password berbasis email + token sekali-pakai, fitur **ganti kata sandi**, **hapus akun (`DELETE /api/db/me`)**, serta halaman Kebijakan Privasi.
