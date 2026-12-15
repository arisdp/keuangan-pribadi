import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Lock,
  User as UserIcon,
  Shield,
  ShieldAlert,
  CheckCircle2,
  Eye,
  EyeOff,
  Mail,
  RefreshCw,
  ArrowLeft,
  ArrowRight,
  Send,
} from 'lucide-react';
import { User } from '../types';
import {
  loginUserPostgres,
  registerUserPostgres,
  requestForgotPasswordPostgres,
  checkPostgresHealth,
} from '../apiClient';

interface LoginScreenProps {
  onLoginSuccess: (user: User, dataChoice: 'empty' | 'sample', isNewRegistration?: boolean) => void;
}

const VALUE_PILLARS = [
  {
    index: '01',
    title: 'Arus Kas & Neraca Seimbang',
    description:
      'Pantau seluruh rekening, aset, dan kewajiban dalam satu ringkasan yang selalu terstruktur.',
  },
  {
    index: '02',
    title: 'Portofolio & Strategi Utang',
    description:
      'Evaluasi perkembangan investasi, dana darurat, dan simulasi percepatan pelunasan cicilan.',
  },
  {
    index: '03',
    title: 'Akses Lintas Perangkat',
    description:
      'Catatan keuangan tersimpan aman di akun pribadi Anda dan siap dibuka kapan saja.',
  },
];

export function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');

  // Form states
  const [username, setUsername] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [dataChoice, setDataChoice] = useState<'empty' | 'sample'>('empty');

  // Forgot password state
  const [forgotIdentifier, setForgotIdentifier] = useState<string>('');
  const [resetResult, setResetResult] = useState<{ message: string; resetLink?: string } | null>(
    null
  );

  // Status & Feedback states
  const [error, setError] = useState<string>('');
  const [errorDetails, setErrorDetails] = useState<string>('');
  const [isConnectionError, setIsConnectionError] = useState<boolean>(false);
  const [success, setSuccess] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [testingConnection, setTestingConnection] = useState<boolean>(false);

  const clearFeedback = () => {
    setError('');
    setErrorDetails('');
    setIsConnectionError(false);
    setSuccess('');
  };

  const switchAuthMode = (nextMode: 'login' | 'register' | 'forgot') => {
    setAuthMode(nextMode);
    clearFeedback();
    if (nextMode !== 'forgot') {
      setResetResult(null);
    }
  };

  const runConnectionCheck = async () => {
    setTestingConnection(true);
    try {
      const pingRes = await checkPostgresHealth();
      if (pingRes.database === 'connected') {
        clearFeedback();
        setSuccess('Koneksi layanan kembali aktif. Silakan coba masuk kembali.');
      } else {
        setError('Layanan belum dapat dijangkau.');
        setErrorDetails('Periksa koneksi internet Anda atau tunggu beberapa saat lalu coba lagi.');
        setIsConnectionError(true);
      }
    } catch {
      setError('Tidak dapat memeriksa koneksi layanan saat ini.');
      setErrorDetails('Pastikan jaringan internet Anda stabil lalu coba lagi.');
      setIsConnectionError(true);
    } finally {
      setTestingConnection(false);
    }
  };

  const handleLoginLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    const cleanUser = username.trim();
    if (!cleanUser || !password.trim()) {
      setError('Username atau email dan kata sandi wajib diisi.');
      return;
    }

    setLoading(true);

    try {
      const data = await loginUserPostgres({
        username: cleanUser,
        email: cleanUser,
        password,
      });

      onLoginSuccess(
        {
          username: data.user.username,
          fullName: data.user.fullName,
          uid: data.user.id,
          isPremium: true,
        },
        'empty',
        false
      );
    } catch (err: any) {
      const cleanMsg =
        err?.message || 'Terjadi kendala saat memproses permintaan. Silakan coba lagi.';
      const lowerMsg = cleanMsg.toLowerCase();

      if (lowerMsg.includes('tidak cocok') || lowerMsg.includes('salah')) {
        setError('Username, email, atau kata sandi tidak cocok.');
        setErrorDetails('Periksa kembali data akun Anda dan pastikan tombol Caps Lock tidak aktif.');
        setIsConnectionError(false);
      } else if (
        lowerMsg.includes('terhubung') ||
        lowerMsg.includes('koneksi') ||
        lowerMsg.includes('jaringan')
      ) {
        setError('Gagal terhubung ke layanan.');
        setErrorDetails('Periksa koneksi internet Anda atau coba kembali beberapa saat lagi.');
        setIsConnectionError(true);
      } else {
        setError(cleanMsg);
        setErrorDetails('Silakan periksa kembali data masukan Anda atau coba beberapa saat lagi.');
        setIsConnectionError(false);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setLoading(true);

    const cleanUsername = username.trim();
    const cleanFullName = fullName.trim();
    const cleanEmail = email.trim();

    if (!cleanUsername || !cleanFullName || !password.trim()) {
      setError('Username, nama lengkap, dan kata sandi wajib diisi.');
      setLoading(false);
      return;
    }
    if (cleanUsername.length < 3) {
      setError('Username minimal terdiri dari 3 karakter.');
      setLoading(false);
      return;
    }
    if (password.length < 6) {
      setError('Kata sandi minimal terdiri dari 6 karakter.');
      setLoading(false);
      return;
    }

    try {
      const data = await registerUserPostgres({
        username: cleanUsername,
        email: cleanEmail || `${cleanUsername}@nusantara.app`,
        password,
        fullName: cleanFullName,
      });

      setSuccess('Akun berhasil dibuat. Menyiapkan ruang kerja keuangan Anda...');
      setTimeout(() => {
        onLoginSuccess(
          {
            username: data.user.username,
            fullName: data.user.fullName,
            uid: data.user.id,
            isPremium: true,
          },
          dataChoice,
          true
        );
      }, 900);
    } catch (err: any) {
      const cleanMsg =
        err?.message || 'Terjadi kendala saat membuat akun. Silakan coba beberapa saat lagi.';
      const lowerMsg = cleanMsg.toLowerCase();

      if (lowerMsg.includes('terdaftar') || lowerMsg.includes('sudah digunakan')) {
        setError('Username atau email sudah terdaftar.');
        setErrorDetails('Silakan masuk dengan akun tersebut atau gunakan username dan email lain.');
        setIsConnectionError(false);
      } else if (
        lowerMsg.includes('koneksi') ||
        lowerMsg.includes('jaringan') ||
        lowerMsg.includes('terhubung')
      ) {
        setError('Gagal terhubung ke layanan.');
        setErrorDetails('Periksa koneksi internet Anda lalu coba daftar kembali.');
        setIsConnectionError(true);
      } else {
        setError(cleanMsg);
        setErrorDetails('');
        setIsConnectionError(false);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setResetResult(null);

    const cleanInput = forgotIdentifier.trim();
    if (!cleanInput) {
      setError('Masukkan username atau alamat email Anda.');
      return;
    }

    setLoading(true);

    try {
      const res = await requestForgotPasswordPostgres(cleanInput);
      setSuccess('Instruksi pemulihan kata sandi telah diproses.');
      setResetResult({
        message: res.message,
        resetLink: res.resetLink,
      });
    } catch (err: any) {
      const rawMsg = err?.message || 'Gagal memproses permintaan pemulihan kata sandi.';
      setError(rawMsg);
      if (rawMsg.toLowerCase().includes('tidak terdaftar')) {
        setErrorDetails('Periksa kembali ejaan username atau alamat email yang Anda masukkan.');
      }
      setIsConnectionError(false);
    } finally {
      setLoading(false);
    }
  };

  const headingCopy =
    authMode === 'login'
      ? {
          title: 'Masuk ke Ruang Kerja',
          subtitle: 'Gunakan akun Nusantara Wealth Anda untuk melanjutkan pencatatan keuangan.',
        }
      : authMode === 'register'
        ? {
            title: 'Buat Akun Baru',
            subtitle: 'Siapkan ruang kerja keuangan pribadi dan pembukuan Anda dalam beberapa langkah.',
          }
        : {
            title: 'Pemulihan Kata Sandi',
            subtitle: 'Masukkan username atau email terdaftar untuk menerima tautan pemulihan.',
          };

  return (
    <main className="min-h-dvh bg-slate-50 lg:bg-white grid grid-cols-1 lg:grid-cols-12 font-sans text-slate-900">
      {/* Left Desktop Brand Anchor Panel */}
      <section
        aria-label="Tentang Nusantara Wealth"
        className="hidden lg:flex lg:col-span-5 bg-slate-900 text-white flex-col justify-between p-10 xl:p-14 border-r border-slate-800"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-600 text-white font-extrabold text-lg flex items-center justify-center shrink-0">
            N
          </div>
          <span className="text-base font-bold tracking-tight text-white whitespace-nowrap">
            Nusantara Wealth
          </span>
        </div>

        <div className="my-auto py-12 space-y-10 max-w-md">
          <div className="space-y-4">
            <h2 className="text-3xl xl:text-[2.125rem] font-bold tracking-tight text-white leading-[1.2] text-balance">
              Kelola keuangan pribadi dengan ketepatan buku besar.
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Satu ruang kerja tenang untuk memantau arus kas, portofolio investasi, dan rencana
              pelunasan utang Anda secara terukur.
            </p>
          </div>

          <div className="divide-y divide-slate-800 border-t border-slate-800">
            {VALUE_PILLARS.map((item) => (
              <div key={item.index} className="py-4 first:pt-5 space-y-1">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-xs font-mono tabular-nums text-blue-400 font-semibold">
                    {item.index}.
                  </span>
                  <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed pl-7">{item.description}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="text-xs text-slate-400 flex items-center justify-between gap-4 pt-6 border-t border-slate-800">
          <span>Nusantara Wealth</span>
          <span>Keuangan Pribadi &amp; Akuntansi Mandiri</span>
        </div>
      </section>

      {/* Right Authentication Canvas */}
      <section className="lg:col-span-7 flex flex-col justify-between min-h-dvh p-4 sm:p-8 lg:p-12 xl:p-16">
        {/* Mobile Brand Header */}
        <div className="lg:hidden flex items-center justify-center gap-2.5 pt-3 pb-5">
          <div className="w-9 h-9 rounded-lg bg-slate-900 text-white font-extrabold text-base flex items-center justify-center shrink-0">
            N
          </div>
          <div className="text-left">
            <div className="text-base font-bold text-slate-900 tracking-tight leading-tight">
              Nusantara Wealth
            </div>
            <div className="text-xs text-slate-600">Keuangan Pribadi &amp; Akuntansi Mandiri</div>
          </div>
        </div>

        {/* Form Container */}
        <div className="my-auto w-full max-w-[420px] mx-auto bg-white lg:bg-transparent border border-slate-200 lg:border-0 rounded-xl lg:rounded-none p-6 sm:p-8 lg:p-0 shadow-xs lg:shadow-none">
          <div className="mb-6 space-y-1.5">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight text-balance">
              {headingCopy.title}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">{headingCopy.subtitle}</p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 bg-rose-50 border border-rose-200 rounded-lg p-3.5 flex items-start gap-2.5 text-xs text-rose-800"
            >
              <ShieldAlert
                className="h-4 w-4 text-rose-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1.5 text-left w-full min-w-0">
                <div className="font-semibold text-rose-900">{error}</div>
                {errorDetails && (
                  <p className="text-xs text-rose-700 leading-relaxed break-words">
                    {errorDetails}
                  </p>
                )}
                {isConnectionError && (
                  <div className="pt-2 mt-2 border-t border-rose-200">
                    <button
                      type="button"
                      disabled={testingConnection}
                      onClick={runConnectionCheck}
                      className="w-full min-h-[44px] py-2 px-3 bg-white hover:bg-slate-50 disabled:opacity-60 text-blue-700 font-semibold text-xs rounded-lg border border-blue-200 transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${testingConnection ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>
                        {testingConnection ? 'Memeriksa koneksi...' : 'Periksa Koneksi Layanan'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {success && (
            <div
              role="status"
              className="mb-5 bg-emerald-50 border border-emerald-200 rounded-lg p-3.5 flex items-start gap-2.5 text-xs text-emerald-800 font-medium"
            >
              <CheckCircle2
                className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span className="leading-relaxed">{success}</span>
            </div>
          )}

          {authMode !== 'forgot' && (
            <div
              role="tablist"
              aria-label="Pilihan akses akun"
              className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-lg mb-6"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'login'}
                onClick={() => switchAuthMode('login')}
                className={`min-h-[40px] py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  authMode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'register'}
                onClick={() => switchAuthMode('register')}
                className={`min-h-[40px] py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  authMode === 'register'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Daftar Baru
              </button>
            </div>
          )}

          <motion.div
            key={authMode}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.18, ease: [0.16, 1, 0.3, 1] }
            }
          >
            {authMode === 'forgot' ? (
              <div className="space-y-5">
                <button
                  type="button"
                  onClick={() => switchAuthMode('login')}
                  className="inline-flex items-center gap-1.5 min-h-[40px] text-xs text-blue-700 hover:text-blue-800 font-semibold cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kembali ke halaman masuk</span>
                </button>

                <form onSubmit={handleForgotPassword} className="space-y-4">
                  <div>
                    <label
                      htmlFor="forgot-identifier"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Username atau Email Terdaftar
                    </label>
                    <div className="relative">
                      <Mail
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                        aria-hidden="true"
                      />
                      <input
                        id="forgot-identifier"
                        type="text"
                        placeholder="nama@email.com atau username"
                        value={forgotIdentifier}
                        onChange={(e) => setForgotIdentifier(e.target.value)}
                        className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none transition-colors"
                        required
                      />
                    </div>
                  </div>

                  {resetResult && (
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-left">
                      <div className="text-xs text-emerald-700 font-semibold flex items-center gap-2">
                        <CheckCircle2
                          className="h-4 w-4 text-emerald-700 shrink-0"
                          aria-hidden="true"
                        />
                        <span>Permintaan pemulihan diterima</span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {resetResult.message}
                      </p>
                      {resetResult.resetLink && (
                        <div className="bg-white p-2.5 rounded-md border border-slate-200 text-xs text-blue-700 break-all">
                          <span className="text-slate-600 font-medium block mb-1">
                            Tautan Pemulihan Kata Sandi:
                          </span>
                          <a
                            href={resetResult.resetLink}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono underline hover:text-blue-800"
                          >
                            {resetResult.resetLink}
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[46px] bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-600 text-white font-semibold text-sm py-2.5 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {loading ? (
                      <RefreshCw className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                    ) : (
                      <Send className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>
                      {loading ? 'Mengirim instruksi...' : 'Kirim Tautan Pemulihan'}
                    </span>
                  </button>
                </form>
              </div>
            ) : (
              <form
                onSubmit={authMode === 'register' ? handleRegisterLocal : handleLoginLocal}
                className="space-y-4"
              >
                <div>
                  <label
                    htmlFor="auth-username"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    {authMode === 'register' ? 'Username' : 'Username atau Email'}
                  </label>
                  <div className="relative">
                    <UserIcon
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-username"
                      type="text"
                      placeholder={
                        authMode === 'register'
                          ? 'Pilih username unik'
                          : 'nama@email.com atau username'
                      }
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none transition-colors"
                      autoComplete="username"
                      required
                    />
                  </div>
                </div>

                {authMode === 'register' && (
                  <>
                    <div>
                      <label
                        htmlFor="auth-fullname"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Nama Lengkap
                      </label>
                      <div className="relative">
                        <UserIcon
                          className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                          aria-hidden="true"
                        />
                        <input
                          id="auth-fullname"
                          type="text"
                          autoComplete="name"
                          placeholder="Nama lengkap Anda"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none transition-colors"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="auth-email"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Alamat Email <span className="font-normal text-slate-500">(opsional)</span>
                      </label>
                      <div className="relative">
                        <Mail
                          className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                          aria-hidden="true"
                        />
                        <input
                          id="auth-email"
                          type="email"
                          autoComplete="email"
                          placeholder="nama@email.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none transition-colors"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Kata Sandi
                    </label>
                    {authMode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setForgotIdentifier(username);
                          switchAuthMode('forgot');
                        }}
                        className="text-xs text-blue-700 hover:text-blue-800 font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Lupa kata sandi?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder={
                        authMode === 'register' ? 'Minimal 6 karakter' : 'Masukkan kata sandi'
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-12 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none transition-colors"
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 w-10 h-10 flex items-center justify-center rounded-md transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {authMode === 'register' && (
                  <fieldset className="pt-2 space-y-2.5">
                    <legend className="text-xs font-semibold text-slate-700">
                      Kondisi Awal Ruang Kerja
                    </legend>
                    <div className="grid grid-cols-1 gap-2">
                      <label
                        className={`flex items-start gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                          dataChoice === 'empty'
                            ? 'border-blue-600 bg-blue-50/40'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="radio"
                          name="dataChoice"
                          checked={dataChoice === 'empty'}
                          onChange={() => setDataChoice('empty')}
                          className="mt-0.5 text-blue-600"
                        />
                        <div className="text-left">
                          <span className="block text-xs font-semibold text-slate-900">
                            Mulai dari Saldo Rp 0
                          </span>
                          <span className="block text-xs text-slate-600 leading-snug mt-0.5">
                            Ruang kerja bersih untuk langsung mencatat data keuangan Anda.
                          </span>
                        </div>
                      </label>
                      <label
                        className={`flex items-start gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                          dataChoice === 'sample'
                            ? 'border-blue-600 bg-blue-50/40'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="radio"
                          name="dataChoice"
                          checked={dataChoice === 'sample'}
                          onChange={() => setDataChoice('sample')}
                          className="mt-0.5 text-blue-600"
                        />
                        <div className="text-left">
                          <span className="block text-xs font-semibold text-slate-900">
                            Muat Data Simulasi
                          </span>
                          <span className="block text-xs text-slate-600 leading-snug mt-0.5">
                            Lengkapi contoh transaksi awal untuk menjelajahi fitur aplikasi.
                          </span>
                        </div>
                      </label>
                    </div>
                  </fieldset>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-600 text-white font-semibold text-sm py-2.5 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 mt-2 cursor-pointer"
                >
                  {loading ? (
                    <RefreshCw className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                  ) : null}
                  <span>
                    {loading
                      ? authMode === 'register'
                        ? 'Membuat akun...'
                        : 'Sedang masuk...'
                      : authMode === 'register'
                        ? 'Buat Akun'
                        : 'Masuk'}
                  </span>
                  {!loading && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                </button>
              </form>
            )}
          </motion.div>

          <div className="mt-8 pt-5 border-t border-slate-200 flex items-center gap-2.5 text-xs text-slate-600">
            <Shield className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span>Data keuangan Anda tersimpan aman dan terlindungi secara privat.</span>
          </div>
        </div>

        {/* Quiet Mobile Footer */}
        <footer className="lg:hidden text-center text-xs text-slate-500 pt-6 pb-2">
          Nusantara Wealth
        </footer>
      </section>
    </main>
  );
}
