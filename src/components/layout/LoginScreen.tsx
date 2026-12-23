import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Wallet,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  Eye,
  EyeOff,
  RefreshCw,
  ArrowLeft,
  Send,
  Mail,
  KeyRound,
} from 'lucide-react';
import { User } from '../../types';
import {
  loginUserPostgres,
  registerUserPostgres,
  requestForgotPasswordPostgres,
  resetPasswordWithEmailTokenPostgres,
  resetPasswordWithRecoveryCodePostgres,
  checkPostgresHealth,
} from '../../apiClient';

interface LoginScreenProps {
  onLoginSuccess: (user: User, dataChoice: 'empty' | 'sample', isNewRegistration?: boolean) => void;
}

export function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');

  // Form states
  const [username, setUsername] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [rememberSession, setRememberSession] = useState<boolean>(true);
  const [dataChoice, setDataChoice] = useState<'empty' | 'sample'>('empty');

  // Forgot password (email link/token & one-time recovery code) state
  const [forgotMethod, setForgotMethod] = useState<'email' | 'recovery'>('email');
  const [forgotIdentifier, setForgotIdentifier] = useState<string>('');
  const [emailResetSent, setEmailResetSent] = useState<boolean>(false);
  const [emailResetNotice, setEmailResetNotice] = useState<string>('');
  const [emailTokenInput, setEmailTokenInput] = useState<string>('');
  const [emailNewPassword, setEmailNewPassword] = useState<string>('');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState<string>('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState<string>('');
  const [resetResult, setResetResult] = useState<{ message: string; remainingRecoveryCodes?: number } | null>(
    null
  );

  // Status & Feedback states
  const [error, setError] = useState<string>('');
  const [errorDetails, setErrorDetails] = useState<string>('');
  const [isConnectionError, setIsConnectionError] = useState<boolean>(false);
  const [success, setSuccess] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [testingConnection, setTestingConnection] = useState<boolean>(false);

  // Detect ?resetToken=... deep link from transactional email and scrub token from browser URL
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tokenFromUrl = params.get('resetToken')?.trim();
      if (tokenFromUrl && tokenFromUrl.length >= 32) {
        setAuthMode('forgot');
        setForgotMethod('email');
        setEmailTokenInput(tokenFromUrl);
        setEmailResetSent(true);
        setSuccess('Tautan reset dari email terdeteksi. Silakan masukkan kata sandi baru Anda.');
        params.delete('resetToken');
        const remainingQuery = params.toString();
        const nextUrl = `${window.location.pathname}${remainingQuery ? `?${remainingQuery}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {
      // Ignore URL parsing errors in restricted environments
    }
  }, []);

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
      setEmailResetSent(false);
      setEmailResetNotice('');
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

      try {
        localStorage.setItem('nw_remember_session', rememberSession ? '1' : '0');
      } catch {
        // Ignore storage quota or privacy-mode errors
      }

      if (!data?.user) {
        throw new Error('Respons login tidak lengkap dari server.');
      }
      setSuccess('Autentikasi berhasil. Mengarahkan ke Dashboard Keuangan...');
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
    } catch (err: unknown) {
      const cleanMsg =
        err instanceof Error
          ? err.message
          : 'Terjadi kendala saat memproses permintaan. Silakan coba lagi.';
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

      if (!data?.user) {
        throw new Error('Respons pendaftaran tidak lengkap dari server.');
      }
      const createdUser = data.user;
      setSuccess('Akun berhasil dibuat. Menyiapkan ruang kerja keuangan Anda...');
      setTimeout(() => {
        onLoginSuccess(
          {
            username: createdUser.username,
            fullName: createdUser.fullName,
            uid: createdUser.id,
            isPremium: true,
          },
          dataChoice,
          true
        );
      }, 900);
    } catch (err: unknown) {
      const cleanMsg =
        err instanceof Error
          ? err.message
          : 'Terjadi kendala saat membuat akun. Silakan coba beberapa saat lagi.';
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

  const handleRequestEmailReset = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setResetResult(null);

    const cleanInput = forgotIdentifier.trim();
    if (!cleanInput) {
      setError('Alamat email atau username wajib diisi.');
      return;
    }

    setLoading(true);
    try {
      const res = await requestForgotPasswordPostgres(cleanInput);
      setEmailResetSent(true);
      setEmailResetNotice(res.message);
      setSuccess(res.message);
    } catch (err: unknown) {
      const rawMsg =
        err instanceof Error ? err.message : 'Gagal mengirim permintaan reset kata sandi.';
      setError(rawMsg);
      setIsConnectionError(false);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmEmailTokenReset = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setResetResult(null);

    const cleanToken = emailTokenInput.trim();
    if (cleanToken.length < 32 || emailNewPassword.length < 6) {
      setError('Token reset email yang valid dan kata sandi baru (min. 6 karakter) wajib diisi.');
      return;
    }

    setLoading(true);
    try {
      const res = await resetPasswordWithEmailTokenPostgres({
        token: cleanToken,
        newPassword: emailNewPassword,
      });
      setSuccess(res.message);
      setResetResult({ message: res.message });
      setEmailTokenInput('');
      setEmailNewPassword('');
    } catch (err: unknown) {
      const rawMsg =
        err instanceof Error ? err.message : 'Gagal mengatur ulang kata sandi dengan token email.';
      setError(rawMsg);
      setIsConnectionError(false);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setResetResult(null);

    const cleanInput = forgotIdentifier.trim();
    const cleanCode = recoveryCodeInput.trim();
    if (!cleanInput || !cleanCode || recoveryNewPassword.length < 6) {
      setError('Username/email, kode pemulihan 1x pakai, dan kata sandi baru (min. 6 karakter) wajib diisi.');
      return;
    }

    setLoading(true);

    try {
      const res = await resetPasswordWithRecoveryCodePostgres({
        identifier: cleanInput,
        recoveryCode: cleanCode,
        newPassword: recoveryNewPassword,
      });
      setSuccess(res.message);
      setResetResult({
        message: res.message,
        remainingRecoveryCodes: res.remainingRecoveryCodes,
      });
      setRecoveryCodeInput('');
      setRecoveryNewPassword('');
    } catch (err: unknown) {
      const rawMsg = err instanceof Error ? err.message : 'Gagal mengatur ulang kata sandi.';
      setError(rawMsg);
      setIsConnectionError(false);
    } finally {
      setLoading(false);
    }
  };

  const inputClassName =
    'w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-sm leading-[22px] text-slate-900 placeholder:text-slate-500 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none transition-colors duration-150';

  const labelClassName = 'block text-xs font-medium text-slate-600 tracking-[0.2px] mb-1';

  return (
    <main className="min-h-dvh bg-slate-50 text-slate-900 font-sans antialiased flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[390px] sm:max-w-[440px] mx-auto flex flex-col gap-6">
        {/* Brand Header */}
        <header className="flex flex-col items-center text-center gap-2">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-slate-900 text-slate-50 flex items-center justify-center shrink-0">
            <Wallet className="w-[22px] h-[22px] sm:w-6 sm:h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-lg leading-[26px] sm:text-2xl sm:leading-8 font-bold tracking-[-0.15px] sm:tracking-[-0.25px] text-slate-900">
              Nusantara Wealth
            </h1>
            {authMode === 'login' && (
              <p className="text-[13px] leading-5 text-slate-600 mt-1">
                <span className="sm:hidden">Masuk ke buku kas pribadi &amp; usaha Anda.</span>
                <span className="hidden sm:inline lg:hidden">
                  Masuk ke ruang kerja keuangan pribadi &amp; usaha Anda.
                </span>
                <span className="hidden lg:inline">
                  Masuk ke ruang kerja keuangan pribadi &amp; buku besar usaha Anda.
                </span>
              </p>
            )}
            {authMode === 'register' && (
              <p className="text-[13px] leading-5 text-slate-600 mt-1">
                Buat akun baru untuk mengelola keuangan pribadi &amp; buku besar usaha Anda.
              </p>
            )}
            {authMode === 'forgot' && (
              <p className="text-[13px] leading-5 text-slate-600 mt-1">
                Masukkan username atau email terdaftar untuk memulihkan kata sandi.
              </p>
            )}
          </div>
        </header>

        {/* Auth Card */}
        <section
          aria-label="Formulir autentikasi"
          className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col gap-4 sm:gap-6"
        >
          {error && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 rounded-md p-3.5 flex items-start gap-2.5 text-xs text-rose-900"
            >
              <ShieldAlert className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1.5 text-left w-full min-w-0">
                <div className="font-semibold text-rose-900">{error}</div>
                {errorDetails && (
                  <p className="text-xs text-rose-800 leading-relaxed break-words">
                    {errorDetails}
                  </p>
                )}
                {isConnectionError && (
                  <div className="pt-2 mt-2 border-t border-rose-200">
                    <button
                      type="button"
                      disabled={testingConnection}
                      onClick={runConnectionCheck}
                      className="w-full min-h-[44px] py-2 px-3 bg-white hover:bg-slate-50 disabled:opacity-60 text-blue-700 font-semibold text-xs rounded-lg border border-blue-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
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
              aria-live="polite"
              className="p-2.5 px-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium text-center flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span className="leading-relaxed">{success}</span>
            </div>
          )}

          <motion.div
            key={authMode}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.18, ease: [0.2, 0, 0, 1] }
            }
          >
            {authMode === 'forgot' ? (
              <div className="flex flex-col gap-4">
                <button
                  type="button"
                  onClick={() => switchAuthMode('login')}
                  className="inline-flex items-center gap-1.5 self-start min-h-[36px] text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kembali ke halaman masuk</span>
                </button>

                {/* Method Switcher: Transactional Email Link/Token vs 1x Recovery Code */}
                <div
                  role="tablist"
                  aria-label="Metode pemulihan kata sandi"
                  className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={forgotMethod === 'email'}
                    onClick={() => {
                      setForgotMethod('email');
                      clearFeedback();
                    }}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      forgotMethod === 'email'
                        ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Reset via Email</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={forgotMethod === 'recovery'}
                    onClick={() => {
                      setForgotMethod('recovery');
                      clearFeedback();
                    }}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      forgotMethod === 'recovery'
                        ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Kode Pemulihan</span>
                  </button>
                </div>

                {forgotMethod === 'email' ? (
                  <div className="flex flex-col gap-4">
                    {/* Step A: Request email link/token */}
                    <form onSubmit={handleRequestEmailReset} className="flex flex-col gap-3">
                      <div>
                        <label htmlFor="forgot-email-identifier" className={labelClassName}>
                          Alamat Email atau Username Terdaftar
                        </label>
                        <input
                          id="forgot-email-identifier"
                          type="text"
                          placeholder="nama@email.com atau username"
                          value={forgotIdentifier}
                          onChange={(e) => setForgotIdentifier(e.target.value)}
                          className={inputClassName}
                          required
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-600 disabled:bg-slate-300 disabled:text-slate-600 text-white text-sm font-semibold transition-colors duration-150 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {loading ? (
                          <RefreshCw className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                        ) : (
                          <Mail className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>
                          {loading ? 'Memproses permintaan...' : 'Kirim Tautan Reset ke Email'}
                        </span>
                      </button>
                    </form>

                    {emailResetNotice && (
                      <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3">
                        {emailResetNotice}
                      </p>
                    )}

                    {/* Step B: Confirm email token & set new password */}
                    <div className="pt-3 border-t border-slate-200">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-slate-800">
                          Sudah menerima token reset email?
                        </span>
                        {!emailResetSent && (
                          <button
                            type="button"
                            onClick={() => setEmailResetSent(true)}
                            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            Masukkan token
                          </button>
                        )}
                      </div>

                      {(emailResetSent || emailTokenInput.length > 0) && (
                        <form
                          onSubmit={handleConfirmEmailTokenReset}
                          className="flex flex-col gap-3 mt-2"
                        >
                          <div>
                            <label htmlFor="forgot-email-token" className={labelClassName}>
                              Token Reset dari Email (1x pakai, berlaku 30 menit)
                            </label>
                            <input
                              id="forgot-email-token"
                              type="text"
                              placeholder="Tempel token reset dari email Anda"
                              value={emailTokenInput}
                              onChange={(e) => setEmailTokenInput(e.target.value)}
                              className={`${inputClassName} font-mono text-xs`}
                              autoComplete="off"
                              required
                            />
                          </div>

                          <div>
                            <label htmlFor="forgot-email-new-password" className={labelClassName}>
                              Kata Sandi Baru (min. 6 karakter)
                            </label>
                            <input
                              id="forgot-email-new-password"
                              type="password"
                              placeholder="Masukkan kata sandi baru"
                              value={emailNewPassword}
                              onChange={(e) => setEmailNewPassword(e.target.value)}
                              className={inputClassName}
                              autoComplete="new-password"
                              minLength={6}
                              required
                            />
                          </div>

                          <button
                            type="submit"
                            disabled={loading}
                            className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600 text-white text-sm font-semibold transition-colors duration-150 flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {loading ? (
                              <RefreshCw
                                className="h-4 w-4 animate-spin text-white"
                                aria-hidden="true"
                              />
                            ) : (
                              <Send className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span>
                              {loading ? 'Menyimpan kata sandi...' : 'Simpan Kata Sandi Baru'}
                            </span>
                          </button>
                        </form>
                      )}
                    </div>

                    {resetResult && (
                      <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg space-y-1.5 text-left">
                        <div className="text-xs text-emerald-800 font-semibold flex items-center gap-2">
                          <CheckCircle2
                            className="h-4 w-4 text-emerald-700 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Kata sandi berhasil diatur ulang</span>
                        </div>
                        <p className="text-xs text-emerald-900 leading-relaxed">
                          {resetResult.message}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleForgotPassword} className="flex flex-col gap-4">
                    <div>
                      <label htmlFor="forgot-identifier" className={labelClassName}>
                        Alamat Email atau Username
                      </label>
                      <input
                        id="forgot-identifier"
                        type="text"
                        placeholder="nama@email.com atau username"
                        value={forgotIdentifier}
                        onChange={(e) => setForgotIdentifier(e.target.value)}
                        className={inputClassName}
                        required
                      />
                    </div>

                    <div>
                      <label htmlFor="forgot-recovery-code" className={labelClassName}>
                        Kode Pemulihan 1x Pakai (Recovery Code)
                      </label>
                      <input
                        id="forgot-recovery-code"
                        type="text"
                        placeholder="Contoh: NW-ABCD-EFGH"
                        value={recoveryCodeInput}
                        onChange={(e) => setRecoveryCodeInput(e.target.value.toUpperCase())}
                        className={`${inputClassName} font-mono uppercase`}
                        required
                      />
                    </div>

                    <div>
                      <label htmlFor="forgot-new-password" className={labelClassName}>
                        Kata Sandi Baru (min. 6 karakter)
                      </label>
                      <input
                        id="forgot-new-password"
                        type="password"
                        placeholder="Masukkan kata sandi baru"
                        value={recoveryNewPassword}
                        onChange={(e) => setRecoveryNewPassword(e.target.value)}
                        className={inputClassName}
                        autoComplete="new-password"
                        minLength={6}
                        required
                      />
                    </div>

                    {resetResult && (
                      <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg space-y-1.5 text-left">
                        <div className="text-xs text-emerald-800 font-semibold flex items-center gap-2">
                          <CheckCircle2
                            className="h-4 w-4 text-emerald-700 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Kata sandi berhasil diatur ulang</span>
                        </div>
                        <p className="text-xs text-emerald-900 leading-relaxed">
                          {resetResult.message}
                          {typeof resetResult.remainingRecoveryCodes === 'number'
                            ? ` Sisa kode pemulihan aktif: ${resetResult.remainingRecoveryCodes}.`
                            : ''}
                        </p>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-600 disabled:bg-slate-300 disabled:text-slate-600 text-white text-sm font-semibold transition-colors duration-150 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {loading ? (
                        <RefreshCw className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                      ) : (
                        <Send className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>{loading ? 'Mengatur ulang kata sandi...' : 'Atur Ulang Kata Sandi'}</span>
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <form
                onSubmit={authMode === 'register' ? handleRegisterLocal : handleLoginLocal}
                className="flex flex-col gap-4"
              >
                <div>
                  <label htmlFor="auth-username" className={labelClassName}>
                    {authMode === 'register' ? 'Username' : 'Alamat Email atau Username'}
                  </label>
                  <input
                    id="auth-username"
                    type="text"
                    placeholder={
                      authMode === 'register' ? 'Pilih username unik' : 'nama@email.com'
                    }
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className={inputClassName}
                    autoComplete="username"
                    required
                  />
                </div>

                {authMode === 'register' && (
                  <>
                    <div>
                      <label htmlFor="auth-fullname" className={labelClassName}>
                        Nama Lengkap
                      </label>
                      <input
                        id="auth-fullname"
                        type="text"
                        autoComplete="name"
                        placeholder="Nama lengkap Anda"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className={inputClassName}
                        required
                      />
                    </div>

                    <div>
                      <label htmlFor="auth-email" className={labelClassName}>
                        Alamat Email <span className="font-normal text-slate-500">(opsional)</span>
                      </label>
                      <input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        placeholder="nama@email.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className={inputClassName}
                      />
                    </div>
                  </>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor="auth-password"
                      className="text-xs font-medium text-slate-600 tracking-[0.2px]"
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
                        className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        <span className="lg:hidden">Lupa sandi?</span>
                        <span className="hidden lg:inline">Lupa kata sandi?</span>
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder={
                        authMode === 'register' ? 'Minimal 6 karakter' : 'Masukkan kata sandi'
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${inputClassName} pr-12`}
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      aria-pressed={showPassword}
                      className="w-[44px] h-[44px] absolute right-0 top-0 inline-flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-r-lg transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <Eye className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <EyeOff className="h-5 w-5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {authMode === 'login' && (
                  <label className="hidden lg:inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberSession}
                      onChange={(e) => setRememberSession(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-700 accent-blue-700 focus:ring-blue-700 cursor-pointer"
                    />
                    <span className="text-[13px] leading-5 text-slate-600">
                      Pertahankan sesi di perangkat ini
                    </span>
                  </label>
                )}

                {authMode === 'register' && (
                  <fieldset className="pt-1 space-y-2">
                    <legend className="text-xs font-medium text-slate-600 tracking-[0.2px]">
                      Kondisi Awal Ruang Kerja
                    </legend>
                    <div className="grid grid-cols-1 gap-2">
                      <label
                        className={`flex items-start gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                          dataChoice === 'empty'
                            ? 'border-blue-700 bg-blue-50/50'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="radio"
                          name="dataChoice"
                          checked={dataChoice === 'empty'}
                          onChange={() => setDataChoice('empty')}
                          className="mt-0.5 accent-blue-700 cursor-pointer"
                        />
                        <div className="text-left min-w-0">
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
                            ? 'border-blue-700 bg-blue-50/50'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="radio"
                          name="dataChoice"
                          checked={dataChoice === 'sample'}
                          onChange={() => setDataChoice('sample')}
                          className="mt-0.5 accent-blue-700 cursor-pointer"
                        />
                        <div className="text-left min-w-0">
                          <span className="block text-xs font-semibold text-slate-900">
                            Muat Data Simulasi
                          </span>
                          <span className="block text-xs text-slate-600 leading-snug mt-0.5">
                            Isi contoh transaksi awal agar Anda bisa langsung mencoba fitur aplikasi.
                          </span>
                        </div>
                      </label>
                    </div>
                  </fieldset>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-600 disabled:bg-slate-300 disabled:text-slate-600 text-white text-sm font-semibold transition-colors duration-150 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading && (
                    <RefreshCw className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                  )}
                  <span>
                    {loading
                      ? authMode === 'register'
                        ? 'Membuat akun...'
                        : 'Sedang masuk...'
                      : authMode === 'register'
                        ? 'Buat Akun Ruang Kerja'
                        : 'Masuk ke Ruang Kerja'}
                  </span>
                </button>
              </form>
            )}
          </motion.div>

          {/* Subtle Mode Switcher */}
          {authMode !== 'forgot' && (
            <div className="text-center text-xs text-slate-600">
              {authMode === 'login' ? (
                <>
                  Belum punya akun?{' '}
                  <button
                    type="button"
                    onClick={() => switchAuthMode('register')}
                    className="font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Daftar akun baru
                  </button>
                </>
              ) : (
                <>
                  Sudah punya akun?{' '}
                  <button
                    type="button"
                    onClick={() => switchAuthMode('login')}
                    className="font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Masuk ke Ruang Kerja
                  </button>
                </>
              )}
            </div>
          )}

          {/* Security / Standard Footer */}
          <div className="pt-3 sm:pt-4 border-t border-slate-200 flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Enkripsi AES-256 • Keuangan Pribadi</span>
            <span className="hidden sm:inline lg:hidden">
              Enkripsi AES-256 • Pencatatan Keuangan Pribadi
            </span>
            <span className="hidden lg:inline">
              Enkripsi AES-256 • Pencatatan &amp; Laporan Keuangan Pribadi
            </span>
          </div>
        </section>
      </div>
    </main>
  );
}
