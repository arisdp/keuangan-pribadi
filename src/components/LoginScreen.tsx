import React, { useState } from 'react';
import {
  Lock,
  User as UserIcon,
  UserPlus,
  Key,
  Shield,
  ShieldAlert,
  Sparkles,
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
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 sm:p-6 md:p-8 relative overflow-hidden font-sans select-none">
      {/* Decorative Blur Background Circles */}
      <div className="absolute top-1/4 left-1/4 -translate-x-1/2 -translate-y-1/2 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 translate-x-1/2 translate-y-1/2 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-slate-800/80 backdrop-blur-xl border border-slate-700/60 rounded-2xl p-6 sm:p-8 shadow-2xl relative z-10 transition-all duration-300">
        
        {/* Brand logo header */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-12 h-12 bg-gradient-to-tr from-blue-600 to-blue-500 rounded-xl font-black text-white text-2xl shadow-lg shadow-blue-500/20 mb-3">
            N
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">Nusantara Wealth</h1>
          <p className="text-xs text-slate-400 mt-1 font-medium">Asisten & Jurnal Keuangan Mandiri Cerdas</p>
        </div>

        {/* Info alerts */}
        {error && (
          <div className="mb-5 bg-rose-500/10 border border-rose-500/30 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-rose-300 font-semibold animate-shake">
            <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5 text-left w-full">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-rose-200">{error}</div>
                {errorCode && (
                  <span className="px-1.5 py-0.5 bg-rose-900/60 text-[9px] font-mono text-rose-300 rounded border border-rose-700/40 shrink-0">
                    {errorCode}
                  </span>
                )}
              </div>
              {errorDetails && (
                <div className="text-[10px] text-rose-300/80 font-normal leading-relaxed break-words">{errorDetails}</div>
              )}

              {/* Actionable PostgreSQL connection retry option */}
              <div className="pt-2 border-t border-rose-500/20 mt-2 space-y-1.5">
                <p className="text-[9.5px] text-slate-300 font-normal">
                  Pastikan database PostgreSQL aktif agar data selalu sinkron lintas komputer:
                </p>
                <button
                  type="button"
                  disabled={testingConnection}
                  onClick={runConnectionCheck}
                  className="w-full py-2 px-3 bg-blue-600/30 hover:bg-blue-600/50 disabled:opacity-60 active:scale-[0.98] text-blue-200 font-bold text-[10.5px] rounded-lg border border-blue-500/40 transition cursor-pointer flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingConnection ? 'animate-spin' : ''}`} />
                  <span>{testingConnection ? 'Memeriksa Koneksi...' : 'Uji Koneksi PostgreSQL Sekarang'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {success && (
          <div className="mb-5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-emerald-300 font-semibold">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>{success}</span>
          </div>
        )}

        {authMode === 'forgot' ? (
          /* FORGOT PASSWORD FORM */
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
                className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 font-bold cursor-pointer mb-2"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke Login
              </button>
              <h3 className="text-sm font-black text-white">Lupa Password Akun</h3>
              <p className="text-xs text-slate-400 mt-1">
                Masukkan Username atau Email terdaftar untuk mendapatkan tautan pemulihan password.
              </p>
            </div>

            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">
                  Username / Email Terdaftar
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    placeholder="e.g. ariesD atau aries@gmail.com"
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 font-semibold"
                    required
                  />
                </div>
              </div>

              {resetResult && (
                <div className="p-3.5 bg-slate-900/80 border border-blue-500/30 rounded-xl space-y-2 text-left">
                  <div className="text-xs text-emerald-300 font-semibold flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    Permintaan Diterima Server!
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {resetResult.message}
                  </p>
                  {resetResult.resetLink && (
                    <div className="bg-slate-950 p-2.5 rounded border border-slate-800 font-mono text-[10px] text-blue-300 break-all">
                      <span className="text-slate-400 font-sans text-[9px] block mb-1">Simulasi Tautan Reset Secure Token:</span>
                      <a href={resetResult.resetLink} target="_blank" rel="noreferrer" className="underline hover:text-blue-200">
                        {resetResult.resetLink}
                      </a>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 text-white font-bold text-xs py-3 rounded-xl shadow-lg shadow-blue-600/10 hover:shadow-blue-500/20 active:scale-[0.98] transition cursor-pointer flex items-center justify-center gap-2"
              >
                {loading ? (
                  <Sparkles className="h-4 w-4 animate-spin text-white" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {loading ? 'Mengirim Instruksi...' : 'Kirim Tautan Reset Password'}
              </button>
            </form>
          </div>
        ) : (
          <>
            {/* Tab switcher for local auth */}
            <div className="grid grid-cols-2 bg-slate-900/60 p-1 rounded-xl border border-slate-700/40 mb-5">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setError('');
                  setErrorDetails('');
                  setSuccess('');
                }}
                className={`py-2 rounded-lg text-xs font-bold transition-all duration-200 cursor-pointer ${
                  authMode === 'login'
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Masuk (Login)
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setError('');
                  setErrorDetails('');
                  setSuccess('');
                }}
                className={`py-2 rounded-lg text-xs font-bold transition-all duration-200 cursor-pointer ${
                  authMode === 'register'
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Daftar Baru
              </button>
            </div>

            {/* Forms */}
            <form onSubmit={authMode === 'register' ? handleRegisterLocal : handleLoginLocal} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">
                  {authMode === 'register' ? 'Username' : 'Username atau Email'}
                </label>
                <div className="relative">
                  <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    placeholder={authMode === 'register' ? "pilih username unik" : "masukkan username atau email"}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 font-semibold"
                    autoComplete="username"
                    required
                  />
                </div>
              </div>

              {authMode === 'register' && (
                <>
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">Alamat Email</label>
                    <div className="relative">
                      <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                      <input
                        type="email"
                        autoComplete="email"
                        placeholder="contoh@email.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 font-semibold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">Nama Lengkap</label>
                    <div className="relative">
                      <Sparkles className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 animate-pulse" />
                      <input
                        type="text"
                        autoComplete="name"
                        placeholder="e.g. Ardian Santoso"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 font-semibold"
                        required
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">Password</label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('forgot');
                        setForgotIdentifier(username);
                        setError('');
                        setErrorDetails('');
                      }}
                      className="text-[10px] text-blue-400 hover:text-blue-300 font-semibold cursor-pointer"
                    >
                      Lupa Password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl pl-10 pr-10 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 font-mono font-semibold"
                    autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 p-1 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Option choice for starting data if Registering */}
              {authMode === 'register' && (
                <div className="p-3.5 bg-slate-900/40 rounded-xl border border-slate-700/50 space-y-2 mt-2">
                  <span className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Opsi Mulai Data</span>
                  <div className="grid grid-cols-1 gap-2">
                    <label className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-slate-800/40 cursor-pointer">
                      <input
                        type="radio"
                        name="dataChoice"
                        checked={dataChoice === 'empty'}
                        onChange={() => setDataChoice('empty')}
                        className="mt-0.5 text-blue-500 focus:ring-0 focus:ring-offset-0"
                      />
                      <div className="text-left">
                        <span className="block text-[11px] font-bold text-white">Mulai dari Rp 0 (Fresh / Riil)</span>
                        <span className="block text-[9px] text-slate-400 leading-tight">Semua rekening disetel ke saldo 0 rupiah, siap diisi data keuangan riil Anda.</span>
                      </div>
                    </label>
                    <label className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-slate-800/40 cursor-pointer">
                      <input
                        type="radio"
                        name="dataChoice"
                        checked={dataChoice === 'sample'}
                        onChange={() => setDataChoice('sample')}
                        className="mt-0.5 text-blue-500 focus:ring-0 focus:ring-offset-0"
                      />
                      <div className="text-left">
                        <span className="block text-[11px] font-bold text-white">Gunakan Data Contoh (Ujicoba)</span>
                        <span className="block text-[9px] text-slate-400 leading-tight">Gunakan data transaksi simulasi awal untuk mempelajari fitur aplikasi.</span>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 text-white font-bold text-xs py-3 rounded-xl shadow-lg shadow-blue-600/10 hover:shadow-blue-500/20 active:scale-[0.98] transition cursor-pointer flex items-center justify-center gap-2 mt-2"
              >
                {loading ? (
                  <Sparkles className="h-4 w-4 animate-spin text-white" />
                ) : authMode === 'register' ? (
                  <UserPlus className="h-4 w-4" />
                ) : (
                  <Key className="h-4 w-4" />
                )}
                {loading ? 'Memproses Authentikasi...' : authMode === 'register' ? 'Buat Akun' : 'Masuk'}
              </button>
            </form>
          </>
        )}

        {/* Security assurance */}
        <div className="mt-4 pt-3 flex items-center justify-center gap-2 text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
          <Shield className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          <span>Autentikasi PostgreSQL &amp; Sesi HttpOnly Aman</span>
        </div>
      </div>
    </div>
  );
}

