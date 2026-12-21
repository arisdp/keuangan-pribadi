import { dbLogger } from '../utils/dbLogger';

export interface PasswordResetEmailPayload {
  toEmail: string;
  recipientName: string;
  resetToken: string;
  expiresMinutes: number;
}

export interface EmailDispatchResult {
  sent: boolean;
  provider: 'resend' | 'none';
  reason?: string;
}

export function isTransactionalEmailConfigured(): boolean {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.EMAIL_FROM || '').trim();
  return Boolean(apiKey && from);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildResetUrl(resetToken: string): string {
  const rawBase = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const encoded = encodeURIComponent(resetToken);
  if (!rawBase) {
    return `?resetToken=${encoded}`;
  }
  return `${rawBase}/?resetToken=${encoded}`;
}

/**
 * Dispatches a transactional password reset email via Resend HTTP API when
 * `RESEND_API_KEY` and `EMAIL_FROM` are configured in server environment variables.
 * Never logs raw tokens or API keys.
 */
export async function sendPasswordResetEmail(
  payload: PasswordResetEmailPayload
): Promise<EmailDispatchResult> {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.EMAIL_FROM || '').trim();

  if (!apiKey || !from) {
    return {
      sent: false,
      provider: 'none',
      reason: 'Transactional email provider not configured (RESEND_API_KEY / EMAIL_FROM).',
    };
  }

  const resetUrl = buildResetUrl(payload.resetToken);
  const safeName = escapeHtml(payload.recipientName || 'Pengguna Nusantara Wealth');
  const safeUrl = escapeHtml(resetUrl);
  const safeToken = escapeHtml(payload.resetToken);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #0f172a;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #0f172a;">Reset Kata Sandi Nusantara Wealth</h2>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #334155;">
        Halo ${safeName}, kami menerima permintaan untuk mengatur ulang kata sandi akun Anda.
        Tautan dan token di bawah ini berlaku selama <strong>${payload.expiresMinutes} menit</strong> dan hanya dapat digunakan satu kali.
      </p>
      <p style="margin: 0 0 20px;">
        <a href="${safeUrl}" style="display: inline-block; padding: 12px 20px; background: #2563eb; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px;">
          Atur Ulang Kata Sandi
        </a>
      </p>
      <p style="margin: 0 0 8px; font-size: 12px; color: #64748b;">
        Atau salin token reset berikut secara manual pada layar lupa kata sandi:
      </p>
      <pre style="margin: 0 0 20px; padding: 12px; background: #f1f5f9; border-radius: 8px; font-size: 12px; word-break: break-all; color: #0f172a;">${safeToken}</pre>
      <p style="margin: 0; font-size: 12px; color: #64748b;">
        Jika Anda tidak meminta reset kata sandi, abaikan email ini. Akun Anda tetap aman.
      </p>
    </div>
  `.trim();

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [payload.toEmail],
        subject: 'Reset Kata Sandi Akun Nusantara Wealth',
        html,
      }),
    });

    if (!response.ok) {
      dbLogger.warn('Transactional email provider returned non-2xx response', {
        action: 'email_password_reset',
        status: response.status,
      });
      return {
        sent: false,
        provider: 'resend',
        reason: `HTTP ${response.status}`,
      };
    }

    dbLogger.info('Transactional password reset email dispatched', {
      action: 'email_password_reset',
      provider: 'resend',
    });
    return { sent: true, provider: 'resend' };
  } catch (err: unknown) {
    dbLogger.error('Transactional email dispatch failed', err, {
      action: 'email_password_reset',
    });
    return {
      sent: false,
      provider: 'resend',
      reason: 'network_error',
    };
  }
}
