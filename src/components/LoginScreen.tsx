import React, { useState } from 'react';
import {
  Lock,
  User as UserIcon,
  UserPlus,
  Key,
  Shield,
  ShieldAlert,
  CheckCircle2,
  Eye,
  EyeOff,
  Mail,
  RefreshCw,
  ArrowLeft,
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

export function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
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
  const [resetResult, setResetResult] = useState<{ message: string; resetLink?: string } | null>(null);

  // Status & Feedback states
  const [error, setError] = useState<string>('');
  const [errorDetails, setErrorDetails] = useState<string>('');
  const [errorCode, setErrorCode] = useState<string>('');
  const [success, setSuccess] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  
  const [testingConnection, setTestingConnection] = useState<boolean>(false);

  const runConnectionCheck = async () => {
    setTestingConnection(true);
    try {
      const pingRes = await checkPostgresHealth();
      if (pingRes.database === 'connected') {
        setError('');
        setErrorDetails('');
        setErrorCode('');
        setSuccess('Koneksi PostgreSQL aktif. Silakan coba masuk kembali.');
      } else {
        setError('Database PostgreSQL belum merespons.');
        setErrorDetails(pingRes.details || 'Periksa koneksi jaringan atau konfigurasi database server.');
        setErrorCode('CONNECTION_ERROR');
      }
    } catch (err: any) {
      setError('Gagal menjalankan uji koneksi PostgreSQL.');
      setErrorDetails(err?.message || 'Silakan coba beberapa saat lagi.');
      setErrorCode('CONNECTION_ERROR');
    } finally {
      setTestingConnection(false);
    }
  };

  const handleLoginLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setErrorDetails('');
    setErrorCode('');
    setLoading(false);

    const cleanUser = username.trim();
    if (!cleanUser || !password.trim()) {
      setError('Username / Email dan Password wajib diisi.');
      return;
    }

    setLoading(true);

    try {
      const data = await loginUserPostgres({
        username: cleanUser,
        email: cleanUser,
        password: password
      });

      onLoginSuccess({
        username: data.user.username,
        fullName: data.user.fullName,
        uid: data.user.id,
        isPremium: true
      }, 'empty', false);
    } catch (err: any) {
      const cleanMsg = err?.message || 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.';

      // Check specific user failure scenarios
      if (cleanMsg.toLowerCase().includes('tidak cocok') || cleanMsg.toLowerCase().includes('salah')) {
        setError('Otentikasi Gagal: Username/Email atau Password tidak cocok.');
        setErrorDetails('Periksa kembali kombinasi akun dan password Anda. Pastikan caps lock tidak aktif.');
        setErrorCode('AUTH_FAILED');
      } else if (cleanMsg.toLowerCase().includes('terhubung') || cleanMsg.toLowerCase().includes('koneksi') || cleanMsg.toLowerCase().includes('jaringan')) {
        setError('Gagal terhubung ke server. Periksa koneksi internet Anda.');
        setErrorDetails('Layanan sedang tidak dapat dijangkau atau terjadi gangguan jaringan sementara.');
        setErrorCode('CONNECTION_ERROR');
      } else {
        setError(cleanMsg);
        setErrorDetails('Silakan periksa kembali data masukan Anda atau coba beberapa saat lagi.');
        setErrorCode('SYSTEM_ERROR');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setErrorDetails('');
    setErrorCode('');
    setSuccess('');
    setLoading(true);

    if (!username.trim() || !fullName.trim() || !password.trim()) {
      setError('Username, Nama Lengkap, dan Password wajib diisi.');
      setLoading(false);
      return;
    }
    if (username.length < 3) {
      setError('Username minimal terdiri dari 3 karakter.');
      setLoading(false);
      return;
    }
    if (password.length < 6) {
      setError('Password minimal terdiri dari 6 karakter.');
      setLoading(false);
      return;
    }

    try {
      const data = await registerUserPostgres({
        username: username.trim(),
        email: email.trim() || `${username.trim()}@nusantara.app`,
        password: password,
        fullName: fullName.trim()
      });

      setSuccess('Pendaftaran berhasil! Mempersiapkan ruang kerja keuangan...');
      setTimeout(() => {
        onLoginSuccess({
          username: data.user.username,
          fullName: data.user.fullName,
          uid: data.user.id,
          isPremium: true
        }, dataChoice, true);
      }, 1200);
    } catch (err: any) {
      const cleanMsg = err?.message || 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.';
      if (cleanMsg.toLowerCase().includes('terdaftar') || cleanMsg.toLowerCase().includes('sudah digunakan')) {
        setError('Username atau Email sudah terdaftar dalam sistem.');
        setErrorDetails('Akun dengan data tersebut sudah terdaftar. Silakan langsung login atau gunakan data lain.');
        setErrorCode('ACCOUNT_EXISTS');
      } else if (cleanMsg.toLowerCase().includes('koneksi') || cleanMsg.toLowerCase().includes('jaringan') || cleanMsg.toLowerCase().includes('terhubung')) {
        setError('Terjadi kendala koneksi ke server. Periksa jaringan Anda.');
        setErrorDetails('Silakan coba lagi beberapa saat setelah koneksi internet stabil.');
        setErrorCode('CONNECTION_ERROR');
      } else {
        setError(cleanMsg);
        setErrorDetails('');
        setErrorCode('SYSTEM_ERROR');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setErrorDetails('');
    setErrorCode('');
    setSuccess('');
    setResetResult(null);

    const cleanInput = forgotIdentifier.trim();
    if (!cleanInput) {
      setError('Masukkan Username atau Alamat Email Anda.');
      return;
    }

    setLoading(true);

    try {
      const res = await requestForgotPasswordPostgres(cleanInput);
      setSuccess('Instruksi pemulihan berhasil diproses.');
      setResetResult({
        message: res.message,
        resetLink: res.resetLink
      });
    } catch (err: any) {
      const rawMsg = err?.message || 'Gagal mengirim permintaan reset password.';
      setError(rawMsg);
      if (rawMsg.toLowerCase().includes('tidak terdaftar')) {
        setErrorDetails('Periksa kembali ejaan Username/Email yang Anda ketikkan.');
        setErrorCode('USER_NOT_FOUND');
      } else {
        setErrorCode('RESET_REQUEST_FAILED');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-dvh bg-slate-50 flex items-center justify-center p-4 sm:p-6 md:p-8 font-sans text-slate-900">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-sm">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-11 h-11 bg-slate-900 rounded-lg font-extrabold text-white text-xl mb-3">
            N
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Nusantara Wealth</h1>
          <p className="text-xs text-slate-600 mt-1 font-medium">
            Jurnal Keuangan Pribadi, Investasi, dan Akuntansi Mandiri
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-5 bg-rose-50 border border-rose-200 rounded-lg p-3.5 flex items-start gap-2.5 text-xs text-rose-800 font-medium"
          >
            <ShieldAlert className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5 text-left w-full">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-rose-900">{error}</div>
                {errorCode && (
                  <span className="px-1.5 py-0.5 bg-rose-100 text-xs font-mono text-rose-800 rounded border border-rose-200 shrink-0">
                    {errorCode}
                  </span>
                )}
              </div>
              {errorDetails && (
                <div className="text-xs text-rose-700 leading-relaxed break-words">{errorDetails}</div>
              )}

              <div className="pt-2 border-t border-rose-200 mt-2 space-y-2">
                <p className="text-xs text-slate-700">
                  Pastikan database PostgreSQL aktif agar data selalu sinkron lintas perangkat:
                </p>
                <button
                  type="button"
                  disabled={testingConnection}
                  onClick={runConnectionCheck}
                  className="w-full min-h-[44px] py-2 px-3 bg-white hover:bg-slate-50 disabled:opacity-60 text-blue-700 font-semibold text-xs rounded-lg border border-blue-200 transition flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingConnection ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{testingConnection ? 'Memeriksa koneksi...' : 'Uji Koneksi PostgreSQL'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {success && (
          <div
            role="status"
            className="mb-5 bg-emerald-50 border border-emerald-200 rounded-lg p-3.5 flex items-start gap-2.5 text-xs text-emerald-800 font-semibold"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}

        {authMode === 'forgot' ? (
          <div className="space-y-4">
            <div className="text-left mb-2">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setError('');
                  setErrorDetails('');
                  setSuccess('');
                }}
                className="inline-flex items-center gap-1.5 min-h-[44px] text-xs text-blue-700 hover:text-blue-800 font-semibold mb-1"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Kembali ke Masuk
              </button>
              <h2 className="text-base font-bold text-slate-900">Pemulihan Kata Sandi</h2>
              <p className="text-xs text-slate-600 mt-1">
                Masukkan username atau email terdaftar untuk menerima tautan pemulihan kata sandi.
              </p>
            </div>

            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <label
                  htmlFor="forgot-identifier"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Username atau Email Terdaftar
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" aria-hidden="true" />
                  <input
                    id="forgot-identifier"
                    type="text"
                    placeholder="Masukkan username atau email"
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                    required
                  />
                </div>
              </div>

              {resetResult && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-left">
                  <div className="text-xs text-emerald-700 font-semibold flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
                    Permintaan diterima server
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {resetResult.message}
                  </p>
                  {resetResult.resetLink && (
                    <div className="bg-white p-2.5 rounded border border-slate-200 font-mono text-xs text-blue-700 break-all">
                      <span className="text-slate-600 font-sans text-xs block mb-1">Tautan Reset Token:</span>
                      <a href={resetResult.resetLink} target="_blank" rel="noreferrer" className="underline hover:text-blue-800">
                        {resetResult.resetLink}
                      </a>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-600 text-white font-semibold text-sm py-2.5 rounded-lg transition flex items-center justify-center gap-2"
              >
                {loading ? (
                  <RefreshCw className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
                {loading ? 'Mengirim instruksi...' : 'Kirim Tautan Reset Kata Sandi'}
              </button>
            </form>
          </div>
        ) : (
          <>
            <div role="tablist" aria-label="Mode autentikasi" className="grid grid-cols-2 bg-slate-100 p-1 rounded-lg border border-slate-200 mb-5">
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'login'}
                onClick={() => {
                  setAuthMode('login');
                  setError('');
                  setErrorDetails('');
                  setSuccess('');
                }}
                className={`min-h-[40px] py-2 rounded-md text-xs font-semibold transition ${
                  authMode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'register'}
                onClick={() => {
                  setAuthMode('register');
                  setError('');
                  setErrorDetails('');
                  setSuccess('');
                }}
                className={`min-h-[40px] py-2 rounded-md text-xs font-semibold transition ${
                  authMode === 'register'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Daftar Baru
              </button>
            </div>

            <form onSubmit={authMode === 'register' ? handleRegisterLocal : handleLoginLocal} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-username"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {authMode === 'register' ? 'Username' : 'Username atau Email'}
                </label>
                <div className="relative">
                  <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" aria-hidden="true" />
                  <input
                    id="auth-username"
                    type="text"
                    placeholder={authMode === 'register' ? 'Pilih username unik' : 'Masukkan username atau email'}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                    autoComplete="username"
                    required
                  />
                </div>
              </div>

              {authMode === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Alamat Email
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" aria-hidden="true" />
                      <input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        placeholder="email@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="auth-fullname" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Nama Lengkap
                    </label>
                    <div className="relative">
                      <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" aria-hidden="true" />
                      <input
                        id="auth-fullname"
                        type="text"
                        autoComplete="name"
                        placeholder="Nama lengkap Anda"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                        required
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                    Kata Sandi
                  </label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('forgot');
                        setForgotIdentifier(username);
                        setError('');
                        setErrorDetails('');
                      }}
                      className="text-xs text-blue-700 hover:text-blue-800 font-semibold"
                    >
                      Lupa kata sandi?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" aria-hidden="true" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Masukkan kata sandi"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg pl-10 pr-12 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 font-mono"
                    autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-600 hover:text-slate-900 w-10 h-10 flex items-center justify-center rounded-md"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              {authMode === 'register' && (
                <fieldset className="p-3.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2 mt-2">
                  <legend className="text-xs font-semibold text-slate-700 px-1">Opsi Mulai Data</legend>
                  <div className="grid grid-cols-1 gap-2">
                    <label className="flex items-start gap-2.5 p-2 rounded-md hover:bg-white border border-transparent hover:border-slate-200 transition">
                      <input
                        type="radio"
                        name="dataChoice"
                        checked={dataChoice === 'empty'}
                        onChange={() => setDataChoice('empty')}
                        className="mt-0.5 text-blue-600"
                      />
                      <div className="text-left">
                        <span className="block text-xs font-semibold text-slate-900">Mulai dari Rp 0 (Data Riil)</span>
                        <span className="block text-xs text-slate-600 leading-snug">
                          Semua rekening disetel ke saldo 0 rupiah, siap diisi data keuangan Anda.
                        </span>
                      </div>
                    </label>
                    <label className="flex items-start gap-2.5 p-2 rounded-md hover:bg-white border border-transparent hover:border-slate-200 transition">
                      <input
                        type="radio"
                        name="dataChoice"
                        checked={dataChoice === 'sample'}
                        onChange={() => setDataChoice('sample')}
                        className="mt-0.5 text-blue-600"
                      />
                      <div className="text-left">
                        <span className="block text-xs font-semibold text-slate-900">Gunakan Data Contoh (Uji Coba)</span>
                        <span className="block text-xs text-slate-600 leading-snug">
                          Muat transaksi simulasi awal untuk mencoba fitur aplikasi.
                        </span>
                      </div>
                    </label>
                  </div>
                </fieldset>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-600 text-white font-semibold text-sm py-2.5 rounded-lg transition flex items-center justify-center gap-2 mt-2"
              >
                {loading ? (
                  <RefreshCw className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                ) : authMode === 'register' ? (
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Key className="h-4 w-4" aria-hidden="true" />
                )}
                {loading ? 'Memproses autentikasi...' : authMode === 'register' ? 'Buat Akun' : 'Masuk ke Ruang Kerja'}
              </button>
            </form>
          </>
        )}

        <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-center gap-2 text-xs text-slate-600 font-medium">
          <Shield className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>Autentikasi PostgreSQL &amp; sesi HttpOnly</span>
        </div>
      </div>
    </main>
  );
}

