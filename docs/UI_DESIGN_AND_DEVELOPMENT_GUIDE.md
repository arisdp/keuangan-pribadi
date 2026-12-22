# Panduan Desain UI & Pengembangan Antarmuka (UI Design & Development Guide)

Dokumentasi ini menjadi rujukan resmi pengembangan desain, tata letak responsif, *design tokens*, sistem animasi (*micro-interactions*), dan pola komponen untuk aplikasi **Nusantara Wealth** agar setiap iterasi UI di masa depan tetap konsisten, rapi di semua ukuran layar, dan mudah dipelihara.

---

## 1. Filosofi Desain & Stack Antarmuka

Nusantara Wealth mengusung pendekatan **Refined Utilitarian Fintech**: antarmuka yang bersih, kontras tinggi, padat informasi namun lega dipindai, dengan prioritas utama pada keterbacaan angka keuangan dan ketepatan tata letak lintas perangkat (*mobile*, *tablet*, *desktop*).

| Lapisan UI | Teknologi / Berkas | Catatan Implementasi |
| :--- | :--- | :--- |
| **Framework & Styling** | React `19` + Tailwind CSS `v4` (`@tailwindcss/vite`) | Gaya global di `src/index.css` via `@import "tailwindcss";`. Hindari CSS kustom terpisah kecuali keyframe global. |
| **Tema Aktif** | `src/ThemeContext.tsx` | Aplikasi utama menggunakan **Light Mode** secara konsisten (`root.classList.remove('dark')`), sementara komponen gelap khusus (*sidebar*, layar login, dan kartu sinkronisasi database) memakai palet **Slate 900/950**. |
| **Animasi & Fisika** | `motion/react` (`motion` `^12.23.24` / Framer Motion) | Digunakan untuk *hover/tap micro-interaction*, *expand/collapse* pegas (*spring*), dan transisi state halus. |
| **Ikonografi** | `lucide-react` + `src/components/ui/FinanceIcons.tsx` | Ketebalan garis seragam (`stroke`), dipadukan dengan badge brand bank/e-wallet/transportasi di `FinanceIcons.tsx`. |
| **Visualisasi Data** | Recharts `^3.9` & D3 `^7.9` | Tooltip dan label angka selalu menggunakan `font-mono tabular-nums`. |

---

## 2. Design Tokens (Warna, Tipografi, Spasi & Elevasi)

### 2.1 Palet Permukaan & Border
- **Permukaan Aplikasi Utama (Light)**:
  - Latar halaman: `bg-slate-50`
  - Permukaan kartu: `bg-white border border-slate-200`
  - Panel sekunder / isian input: `bg-slate-50/70 border border-slate-200/80`
- **Permukaan Gelap Terfokus (Sidebar, Auth, Kartu Sinkronisasi)**:
  - Latar halaman gelap: `bg-slate-950`
  - Kartu utama gelap: `bg-slate-900 border border-slate-800`
  - Sub-panel internal: `bg-slate-950/60 border border-slate-800/80`
  - Teks primer / sekunder / tersier: `text-white` / `text-slate-300` / `text-slate-400`

### 2.2 Warna Semantik Status & Aksi
| Status / Makna | Aksen Light UI | Aksen Dark Surface | Contoh Penggunaan |
| :--- | :--- | :--- | :--- |
| **Primer / Aktif** | `bg-blue-600`, `text-blue-700`, `bg-blue-50` | `bg-blue-500/15`, `border-blue-500/50`, `text-blue-300` | CTA utama, status `Aktif`, kategori `Properti`, tautan kategori aktif |
| **Sukses / Selesai / Lunas** | `text-emerald-700`, `bg-emerald-50` | `bg-emerald-500/15`, `border-emerald-500/40`, `text-emerald-300` | Status `Selesai`, transaksi aktif, indikator `Tersimpan` |
| **Peringatan / Tertunda** | `text-amber-700`, `bg-amber-50` | `bg-amber-500/15`, `border-amber-500/50`, `text-amber-300` | Status `Tertunda`, kategori `Kendaraan`, peringatan audit |
| **Bahaya / Error / Utang** | `text-rose-600`, `bg-rose-50` | `bg-rose-950/60`, `border-rose-800/60`, `text-rose-300` | Error sinkronisasi PostgreSQL, tombol hapus, overlimit |

### 2.3 Tipografi & Angka Keuangan
- **Judul Kartu**: `text-base md:text-lg font-extrabold tracking-tight`
- **Label Bagian (*Section Eyebrow*)**: `text-[10px] font-semibold uppercase tracking-wider text-slate-400`
- **Teks Konten & Deskripsi**: `text-xs leading-relaxed` (`12px`) hingga `text-[13px]` untuk item daftar utama
- **Aturan Wajib Angka & Tanggal**: Seluruh nominal IDR, persentase, jumlah transaksi, dan tanggal transaksi **wajib** memakai `font-mono tabular-nums` agar kolom angka tetap lurus vertikal dan tidak bergeser saat nilainya berubah. Kode COA tidak ditampilkan di antarmuka (`showCoaBadges: false` pada Mode Ringkas maupun Mode Lengkap).

### 2.4 Radius & Elevasi
- **Kartu Utama**: `rounded-xl` (`12px`) atau `rounded-2xl` (`16px`)
- **Sub-panel & Input**: `rounded-xl` atau `rounded-lg`
- **Badge / Chip Kompak**: `rounded-md` atau `rounded-lg`
- **Elevasi Kartu Gelap (Framer Motion)**:
  - Default: `0 20px 44px -16px rgba(2, 6, 23, 0.72), 0 4px 14px -4px rgba(15, 23, 42, 0.5)`
  - Hover: `0 28px 60px -16px rgba(2, 6, 23, 0.86), 0 12px 28px -10px rgba(59, 130, 246, 0.28), 0 0 0 1px rgba(96, 165, 250, 0.2)`

---

## 3. Sistem Grid & Responsivitas (Mobile → Tablet → Desktop)

### 3.1 Breakpoint Standar Tailwind
| Breakpoint | Lebar Layar | Target Perangkat | Pola Tata Letak |
| :--- | :--- | :--- | :--- |
| *(default)* | `< 640px` | Smartphone | 1 kolom (`grid-cols-1`, `flex-col`), tombol aksi bertumpuk rapi di bawah teks |
| `sm:` | `≥ 640px` | Smartphone besar / Tablet kecil | Grid 2 kolom untuk item ringkas (`sm:grid-cols-2`), peningkatan padding ringan |
| `md:` | `≥ 768px` | Tablet (*portrait/landscape*) | Kartu dua kolom simetris (`md:grid-cols-2`), item daftar beralih horizontal (`md:flex-row`), grid 3 kolom untuk katalog (`md:grid-cols-3`) |
| `lg:` | `≥ 1024px` | Laptop / Desktop | Sidebar tetap kiri + konten utama (`lg:grid-cols-[minmax(240px,260px)_minmax(0,1fr)]`) |
| `xl:` | `≥ 1280px` | Desktop lebar | Header toolbar satu baris (`xl:flex-row`) |

### 3.2 Aturan Anti-Tumpuk pada Mobile (Wajib Dipatuhi)
Berdasarkan perbaikan layout pada **Master Kategori** dan kartu interaktif, setiap komponen baru wajib mematuhi aturan berikut:

1. **Hindari Indentasi Ganda pada Pohon Bertingkat**:
   - Jangan menggabungkan `ml-*` pada wadah anak *sekaligus* inline `paddingLeft: depth * N` pada baris anak.
   - Gunakan satu sumber indentasi saja melalui wadah anak: `border-l ml-2.5 sm:ml-4 pl-2 sm:pl-3`.
2. **Gunakan `flex-col` di Mobile, `sm:flex-row` / `md:flex-row` di Tablet/Desktop**:
   - Baris item yang memiliki ikon + nama + metadata + kelompok tombol aksi **tidak boleh** dipaksa satu baris horizontal pada layar `< 640px`.
   - Pisahkan baris teks (lebar penuh `w-full min-w-0 flex-1`) dan baris tombol aksi (di bawahnya dengan `border-t` halus pada mobile, lalu menyatu di kanan pada `md:`).
3. **Lindungi Flex Item dari Penyusutan Berlebih**:
   - Beri `min-w-0` pada setiap kontainer teks dan `shrink-0` pada setiap ikon, checkbox, atau badge pendek.
   - Gunakan `break-words sm:truncate` pada nama kategori/akun agar teks panjang terbaca penuh di mobile dan tetap ringkas di desktop.
   - Hindari elemen separator titik (`<span>·</span>`) berdiri sendiri di dalam kontainer `flex-wrap` karena dapat jatuh ke baris baru sendirian (*orphan dot*).
4. **Simetri Grid Dua Kolom pada Tablet**:
   - Hindari menambahkan `md:pr-*` hanya di salah satu kolom ketika grid sudah memakai `gap-*`, karena akan mempersempit kolom kiri secara asimetris.
   - Gunakan padding seragam pada kartu (`p-6 md:p-8 lg:p-9`), gap terkalibrasi (`gap-6 md:gap-8 lg:gap-10`), dan kedua kolom `flex flex-col justify-between min-w-0` agar proporsi tetap 50/50.

---

## 4. Sistem Animasi & Micro-Interactions (`motion/react`)

Seluruh animasi interaktif menggunakan `motion` & `AnimatePresence` dari `motion/react` dan **wajib** menghormati preferensi sistem `prefers-reduced-motion` melalui `useReducedMotion()`.

### 4.1 Preset Fisika Spring Resmi
| Pola Interaksi | Konfigurasi `transition` | Catatan Penggunaan |
| :--- | :--- | :--- |
| **Card Hover Lift & Scale** | `y: { type: 'spring', stiffness: 320, damping: 24, mass: 0.78 }`<br>`scale: { type: 'spring', stiffness: 340, damping: 25, mass: 0.75 }`<br>`boxShadow: { duration: 0.28, ease: [0.22, 1, 0.36, 1] }` | `whileHover={{ y: -6, scale: 1.016 }}` & `whileTap={{ y: -2, scale: 1.005 }}`. Jangan gabungkan dengan CSS `:hover { transform }` agar tidak bentrok. |
| **Expand / Collapse Drawer** | Buka: `stiffness: 280, damping: 21, mass: 0.9`<br>Tutup: `stiffness: 360, damping: 28, mass: 0.8` | Bungkus dengan `<AnimatePresence initial={false}>`, animasikan `height: 0 → 'auto'` + `opacity` + *staggered children* (`staggerChildren: 0.045`). |
| **Chevron / Icon Toggle** | `type: 'spring', stiffness: 440, damping: 19, mass: 0.65` | Rotasi `0° → 180°` dengan skala ringan `1 → 1.08`. |
| **Tactile Button Press** | `whileTap={{ scale: 0.96–0.98 }}` | Umpan balik klik cepat untuk tombol aksi, pintasan cepat, dan pemilih sub-kategori. |
| **Reduced Motion Fallback** | `prefersReducedMotion ? { duration: 0 } : ...` dan `whileHover={prefersReducedMotion ? undefined : ...}` | Nonaktifkan seluruh pergeseran `transform` saat pengguna mengaktifkan *Reduce Motion* di OS. |

---

## 5. Katalog Pola Komponen Terdokumentasi

### 5.1 Kartu Sinkronisasi & Status Ledger (`src/App.tsx`)
Lokasi: blok guard `!isPgHydrated` pada `src/App.tsx` (selector `.border.rounded-xl.p-6.bg-slate-900.border-slate-800`).

Struktur internal kartu:
1. **Header Terpadu**:
   - Kiri: Ikon status (`Database` / `AlertTriangle`), judul status sinkronisasi, dan identitas pengguna aktif.
   - Kanan atas: **Dropdown Status Interaktif** (`Aktif`, `Tertunda`, `Selesai`) dengan indikator titik warna semantik, dukungan atribut ARIA (`aria-haspopup="listbox"`, `aria-expanded`, `role="option"`), serta penutupan otomatis saat klik di luar menu (`pgStatusMenuRef`).
2. **Grid Dua Kolom Simetris (`grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 lg:gap-10`)**:
   - **Kolom Kiri**: Pesan status/error PostgreSQL + tombol aksi (`Coba Muat Ulang`, `Keluar Akun`) dan kartu **Ringkasan Sesi** (`Pengguna`, `Mode Antarmuka`, `Total Aset Tetap`, nomor percobaan muat).
   - **Kolom Kanan**:
     - Panel **Sub-Kategori Aset**: Grid dua kolom tombol interaktif **Properti** (`Home`) dan **Kendaraan** (`Car`) dengan jumlah aset, estimasi total nilai IDR (`formatCurrencyIDR`), tombol reset `Tampilkan Semua`, serta pratinjau langsung hingga 2 aset yang cocok.
     - Panel **Detail Metadata Expandable**: Digerakkan spring physics (`motion/react`), memuat metadata sesi, **Catatan Kustom** (`textarea` maks. 200 karakter) dengan *auto-save* ter-debounce `320ms` ke `localStorage` (`fin_pg_card_note_<username>`) beserta indikator status inline (`Menyimpan...` → `Tersimpan` → `Tersimpan otomatis`), dan baris 3 tombol **Pintasan Cepat** (`Salin Info`, `Muat Ulang`, `Selesai`/`Aktifkan`).
3. **Micro-Interaction Hover & Sheen**:
   - Menggunakan `<motion.div>` dengan animasi elevasi, skala halus, bayangan berlapis, serta garis kilau atas tipis (`bg-gradient-to-r from-transparent via-blue-400/50 to-transparent`) yang muncul lembut saat *hover*.

### 5.2 Master Kategori Tunggal & Katalog Referensi
Lokasi: `src/components/master/MasterCategoryManager.tsx` & `src/components/master/MasterReferenceCatalogPanel.tsx`.

- **Pohon Hirarki Kategori (`renderTreeNodes`)**:
  - Setiap node memakai `flex-col md:flex-row md:items-center` dengan padding `p-3 sm:p-3.5 md:py-2.5 md:px-3.5`.
  - Metadata disusun bertingkat: (1) Nama kategori + tipe + status transaksi (`Aktif`/`Pasif`/`Diarsipkan`), (2) Peran sistem (`systemRole`) + alias historis bila pernah di-rename, (3) Penjelasan dampak laporan keuangan (`line-clamp-2 sm:line-clamp-1`) tanpa pemilih atau lencana COA.
  - Tombol aksi (`Tambah Sub`, `Ikon`, `Rename`, `Arsipkan` / `Hapus`) diletakkan terpisah di bagian bawah pada mobile/tablet kecil dan rata kanan pada desktop (`md:`).
- **Mode Ringkas vs Mode Lengkap (`src/utils/navigationAndMode.ts`)**:
  - Kedua mode menyembunyikan lencana COA (`showCoaBadges: false`) dan secara otomatis membersihkan akhiran `(COA ...)` dari label antarmuka.
  - **Mode Ringkas** berfokus pada pencatatan harian dan ringkasan kas; **Mode Lengkap** membuka panel lanjutan seperti Tutup Buku Bulanan, Penyesuaian Non-Kas (`AdjustingEntriesPanel`), dan Audit Data & Dompet.
- **Grid Kartu Akun & Katalog Referensi**:
  - Menggunakan pola seragam `grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-3.5` (atau `gap-2.5 sm:gap-3` untuk item katalog ringkas).
  - Baris judul dan metadata di dalam kartu beralih `flex-col sm:flex-row sm:items-center` dengan `min-w-0` dan `shrink-0` pada ikon/badge agar tidak bertumpuk di layar sempit.
- **Kebersihan UI Produksi**:
  - Fitur internal pengembang seperti **Inspeksi Skema DB** (`SchemaDebugModal` & sub-tab diagnostik skema) telah dihapus dari tampilan pengguna di `MasterCategoryManager.tsx` agar navigasi fokus pada pengelolaan data keuangan.

---

## 6. Panduan Pengembangan Desain Selanjutnya

### 6.1 Langkah Menambah atau Memodifikasi Komponen UI
1. **Periksa Token & Komponen Eksisting**: Gunakan kembali komponen bersama seperti `CategoryIconBadge`, `AccountBrandBadge`, `IconPickerButton`, dan `FormattedNumberInput` sebelum membuat elemen baru.
2. **Rancang Mobile-First**: Mulai struktur dari layar `360px` (`flex-col`, `grid-cols-1`, `min-w-0`, `break-words`), lalu tambahkan peningkatan progresif untuk `sm:`, `md:`, dan `lg:`.
3. **Pisahkan Tanggung Jawab Animasi**: Jika elemen memakai `motion.*` untuk `y`, `scale`, atau `boxShadow`, **jangan** sisakan kelas Tailwind `hover:scale-*`, `hover:-translate-y-*`, atau aturan CSS `:hover { transform }` pada elemen yang sama.
4. **Pastikan Aksesibilitas Dasar**:
   - Tombol non-submit selalu mencantumkan `type="button"`.
   - Elemen interaktif *expandable* / dropdown menyertakan `aria-expanded`, `aria-controls`, `aria-haspopup`, atau `aria-pressed`.
   - Status dinamis (*auto-save*, toast) memakai `aria-live="polite"`.

### 6.2 Checklist QA Sebelum Merilis Perubahan UI
- [ ] **Mobile (`360px–412px`)**: Tidak ada ikon dan teks yang bertumpuk, tidak ada overflow horizontal (`overflow-x-hidden`), tombol mudah ditekan tanpa terpotong.
- [ ] **Tablet (`768px–1024px`)**: Proporsi grid dua/tiga kolom seimbang, padding dan gap proporsional, tidak ada kolom yang menyempit asimetris.
- [ ] **Desktop (`≥ 1280px`)**: Hirarki visual jelas, angka rata vertikal (`tabular-nums`), hover & spring transitions terasa halus.
- [ ] **Reduced Motion**: Animasi dinonaktifkan bersih saat *prefers-reduced-motion* aktif.
- [ ] **Verifikasi Teknis**:
  ```bash
  npm run lint   # tsc --noEmit (wajib 0 error)
  npm run build  # vite build + esbuild server bundle
  npm test       # unit test utilitas & keamanan
  ```
