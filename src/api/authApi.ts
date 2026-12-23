import type { WorkspaceRole } from '../types';
import {
  ApiClientError,
  apiFetchJson,
  buildSecureDbHeaders,
  clearInMemorySessionToken,
  logClientInteraction,
  sanitizeApiErrorResponse,
  setInMemorySessionToken,
  SYSTEM_ERROR_MESSAGE,
} from './httpCore';

export interface AuthUserPayload {
  id: string;
  username: string;
  email?: string;
  fullName: string;
  role?: WorkspaceRole;
}

export interface AuthSessionResponse {
  success?: boolean;
  authenticated?: boolean;
  user?: AuthUserPayload;
  sessionToken?: string;
  message?: string;
  error?: string;
}

export interface PostgresUserCredentials {
  username?: string;
  email?: string;
  password?: string;
}

export interface ForgotPasswordResponse {
  success: boolean;
  message: string;
  emailDeliveryConfigured?: boolean;
}

export const loginUserPostgres = async (
  credentials: PostgresUserCredentials
): Promise<AuthSessionResponse | null> => {
  const result = await apiFetchJson<AuthSessionResponse>(
    '/api/db/auth/login',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify(credentials),
    },
    'Username/Email atau Password tidak cocok.'
  );

  if (!result.ok) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/login',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.isSystemError ? SYSTEM_ERROR_MESSAGE : 'Autentikasi login tidak berhasil',
      errorCode: intercepted.errorCode,
    });

    throw new ApiClientError(intercepted.userMessage, {
      details: intercepted.isSystemError ? SYSTEM_ERROR_MESSAGE : '',
      isSystemError: intercepted.isSystemError,
    });
  }

  if (typeof result.data?.sessionToken === 'string') {
    setInMemorySessionToken(result.data.sessionToken);
  }

  logClientInteraction({
    action: 'POST /api/db/auth/login',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Autentikasi login berhasil',
  });

  return result.data;
};

export const registerUserPostgres = async (userData: {
  username: string;
  password?: string;
  email?: string;
  fullName: string;
}): Promise<AuthSessionResponse | null> => {
  const result = await apiFetchJson<AuthSessionResponse>(
    '/api/db/auth/register',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify(userData),
    },
    'Gagal mendaftar akun baru. Periksa kembali data yang diisi.'
  );

  if (!result.ok) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/register',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.isSystemError ? SYSTEM_ERROR_MESSAGE : 'Pendaftaran akun tidak berhasil',
      errorCode: intercepted.errorCode,
    });

    throw new ApiClientError(intercepted.userMessage, {
      details: intercepted.isSystemError ? SYSTEM_ERROR_MESSAGE : '',
      isSystemError: intercepted.isSystemError,
    });
  }

  if (typeof result.data?.sessionToken === 'string') {
    setInMemorySessionToken(result.data.sessionToken);
  }

  logClientInteraction({
    action: 'POST /api/db/auth/register',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Pendaftaran akun berhasil',
  });

  return result.data;
};

export const requestForgotPasswordPostgres = async (
  identifier: string
): Promise<ForgotPasswordResponse> => {
  const result = await apiFetchJson<ForgotPasswordResponse>(
    '/api/db/auth/forgot-password',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ identifier }),
    },
    'Gagal memproses permintaan pemulihan password.'
  );

  if (!result.ok || !result.data) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/forgot-password',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.isSystemError
        ? SYSTEM_ERROR_MESSAGE
        : 'Permintaan reset password tidak berhasil',
      errorCode: intercepted.errorCode,
    });
    throw new Error(intercepted.userMessage);
  }

  logClientInteraction({
    action: 'POST /api/db/auth/forgot-password',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Permintaan pemulihan password telah diproses',
  });

  return result.data;
};

export const resetPasswordWithEmailTokenPostgres = async (params: {
  token: string;
  newPassword: string;
}): Promise<{ success: boolean; message: string }> => {
  const result = await apiFetchJson<{ success: boolean; message: string }>(
    '/api/db/auth/reset-password-token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        token: params.token,
        newPassword: params.newPassword,
      }),
    },
    'Gagal mengatur ulang kata sandi dengan token email.'
  );

  if (!result.ok || !result.data) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/reset-password-token',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.isSystemError
        ? SYSTEM_ERROR_MESSAGE
        : 'Reset kata sandi dengan token email gagal',
      errorCode: intercepted.errorCode,
    });
    throw new Error(intercepted.userMessage);
  }

  logClientInteraction({
    action: 'POST /api/db/auth/reset-password-token',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Kata sandi berhasil diatur ulang via token email',
  });

  return result.data;
};

export const fetchCurrentSessionUser = async (): Promise<{
  authenticated: boolean;
  user?: AuthUserPayload;
}> => {
  const result = await apiFetchJson<AuthSessionResponse>('/api/db/auth/me', {
    method: 'GET',
    cache: 'no-store',
  });
  if (!result.ok || !result.data?.authenticated || !result.data?.user) {
    if (result.status === 401) {
      clearInMemorySessionToken();
    }
    return { authenticated: false };
  }
  if (typeof result.data?.sessionToken === 'string') {
    setInMemorySessionToken(result.data.sessionToken);
  }
  return {
    authenticated: true,
    user: result.data.user,
  };
};

export const logoutUserPostgres = async (): Promise<{ success: boolean }> => {
  const result = await apiFetchJson<{ success?: boolean }>('/api/db/auth/logout', {
    method: 'POST',
    headers: buildSecureDbHeaders(),
  });
  clearInMemorySessionToken();
  logClientInteraction({
    action: 'POST /api/db/auth/logout',
    status: result.ok ? 'SUCCESS' : 'WARNING',
    statusCode: result.status || undefined,
    message: result.ok ? 'Sesi server berhasil ditutup' : 'Gagal menutup sesi server',
  });
  return { success: result.ok };
};

export interface RevokeAllSessionsResponse {
  success: boolean;
  tokenVersion?: number;
  keptCurrentSession?: boolean;
  sessionToken?: string;
  message?: string;
}

export const revokeAllSessionsPostgres = async (
  keepCurrentSession = true
): Promise<RevokeAllSessionsResponse> => {
  const result = await apiFetchJson<RevokeAllSessionsResponse>(
    '/api/db/auth/revoke-all-sessions',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ keepCurrentSession }),
    },
    'Gagal mencabut sesi perangkat lain.'
  );

  if (!result.ok || !result.data?.success) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/revoke-all-sessions',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.userMessage,
      errorCode: intercepted.errorCode,
    });
    throw new Error(intercepted.userMessage);
  }

  if (keepCurrentSession && typeof result.data.sessionToken === 'string') {
    setInMemorySessionToken(result.data.sessionToken);
  } else if (!keepCurrentSession) {
    clearInMemorySessionToken();
  }

  logClientInteraction({
    action: 'POST /api/db/auth/revoke-all-sessions',
    status: 'SUCCESS',
    statusCode: result.status,
    message: result.data.message || 'Sesi perangkat lain berhasil dicabut',
  });

  return result.data;
};

export const changePasswordPostgres = async (
  currentPassword: string,
  newPassword: string
): Promise<AuthSessionResponse | null> => {
  const result = await apiFetchJson<AuthSessionResponse>(
    '/api/db/auth/change-password',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ currentPassword, newPassword }),
    },
    'Gagal mengubah password akun.'
  );

  if (!result.ok) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/change-password',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.userMessage,
      errorCode: intercepted.errorCode,
    });
    throw new Error(intercepted.userMessage);
  }

  if (typeof result.data?.sessionToken === 'string') {
    setInMemorySessionToken(result.data.sessionToken);
  }
  logClientInteraction({
    action: 'POST /api/db/auth/change-password',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Password berhasil diperbarui',
  });

  return result.data;
};

export const deleteAccountPostgres = async (
  confirmText: string,
  password?: string
): Promise<{ success?: boolean; message?: string } | null> => {
  const result = await apiFetchJson<{ success?: boolean; message?: string }>(
    '/api/db/me',
    {
      method: 'DELETE',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ confirmText, password }),
    },
    'Gagal menghapus akun.'
  );

  if (!result.ok) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'DELETE /api/db/me',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.userMessage,
      errorCode: intercepted.errorCode,
    });
    throw new Error(intercepted.userMessage);
  }

  clearInMemorySessionToken();
  logClientInteraction({
    action: 'DELETE /api/db/me',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Akun dihapus secara permanen',
  });

  return result.data;
};

export const getRecoveryCodesStatusPostgres = async (): Promise<{
  hasRecoveryCodes: boolean;
  remainingCount: number;
}> => {
  const result = await apiFetchJson<{
    hasRecoveryCodes: boolean;
    remainingCount: number;
    error?: string;
  }>(
    '/api/db/auth/recovery-codes/status',
    { method: 'GET', headers: buildSecureDbHeaders() },
    'Gagal memeriksa status kode pemulihan.'
  );
  if (!result.ok || !result.data) {
    throw new Error(
      result.data?.error || result.error?.userMessage || 'Gagal memeriksa status kode pemulihan.'
    );
  }
  return result.data;
};

export const regenerateRecoveryCodesPostgres = async (
  currentPassword: string
): Promise<{
  success: boolean;
  codes: string[];
  remainingCount: number;
}> => {
  const result = await apiFetchJson<{
    success: boolean;
    codes: string[];
    remainingCount: number;
    error?: string;
  }>(
    '/api/db/auth/recovery-codes/regenerate',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPassword }),
    },
    'Gagal membuat kode pemulihan baru.'
  );
  if (!result.ok || !result.data) {
    throw new Error(
      result.data?.error || result.error?.userMessage || 'Gagal membuat kode pemulihan baru.'
    );
  }
  return result.data;
};

export const resetPasswordWithRecoveryCodePostgres = async (params: {
  identifier: string;
  recoveryCode: string;
  newPassword: string;
}): Promise<{ success: boolean; message: string; remainingRecoveryCodes: number }> => {
  const result = await apiFetchJson<{
    success: boolean;
    message: string;
    remainingRecoveryCodes: number;
    error?: string;
  }>(
    '/api/db/auth/reset-password-with-recovery-code',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    },
    'Gagal mengatur ulang kata sandi.'
  );
  if (!result.ok || !result.data) {
    throw new Error(
      result.data?.error || result.error?.userMessage || 'Gagal mengatur ulang kata sandi.'
    );
  }
  return result.data;
};
