import express from 'express';
import crypto from 'crypto';
import { db, pool, publicDbConnectionMetadata, isDatabaseConfigured } from '../db';
import { eq, or, sql } from 'drizzle-orm';
import { users } from '../db/schema';
import { dbLogger, formatSafeServerError } from '../utils/dbLogger';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  consumeRecoveryCodeAsync,
  countRemainingRecoveryCodes,
  extractSessionFromRequest,
  generatePasswordResetToken,
  generateRecoveryCodes,
  getClientIp,
  hashPasswordAsync,
  hashPasswordResetToken,
  hashRecoveryCodesAsync,
  isCsrfRequestValid,
  isSecureRequest,
  isSessionTokenVersionValid,
  isValidUserId,
  PASSWORD_RESET_TOKEN_TTL_MINUTES,
  signSessionToken,
  verifyPasswordAsync,
  verifyPasswordResetToken,
} from './security';
import { createSharedRateLimiter } from './sharedRateLimiter';
import {
  getErrorCode,
  getErrorMessage,
} from './payloadValidators';
import {
  changePasswordBodySchema,
  deleteAccountBodySchema,
  forgotPasswordBodySchema,
  loginBodySchema,
  parseSchemaOrRespond400,
  recoveryCodeRegenerateBodySchema,
  registerBodySchema,
  resetPasswordTokenBodySchema,
  resetPasswordWithRecoveryCodeBodySchema,
} from './requestSchemas';
import {
  isTransactionalEmailConfigured,
  sendPasswordResetEmail,
} from './emailService';
import { getFieldEncryptionStatus } from './fieldEncryption';
import { ensureTablesExist } from './schemaMigration';
import {
  isSchemaMigrationEndpointAllowed,
  normalizeWorkspaceRole,
  resolveUserWorkspaceRole,
} from './rbacMiddleware';

export const authRouter = express.Router();

const authRateLimiter = createSharedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 12,
});

async function enforceAuthRateLimit(
  req: express.Request,
  res: express.Response,
  scope: string
): Promise<boolean> {
  const key = `${scope}:${getClientIp(req)}`;
  const decision = await authRateLimiter.check(key);
  if (!decision.allowed) {
    res.setHeader('Retry-After', String(decision.retryAfterSeconds));
    res.status(429).json({
      error:
        'Terlalu banyak percobaan autentikasi. Silakan tunggu beberapa menit lalu coba lagi.',
      retryAfterSeconds: decision.retryAfterSeconds,
    });
    return false;
  }
  return true;
}

const ALLOWED_SCHEMA_TABLES = new Set([
  'users',
  'accounts',
  'transactions',
  'investments',
  'budgets',
  'debts',
  'fixed_assets',
  'recurring_transactions',
  'savings_goals',
  'emergency_fund_configs',
  'emergency_fund_transactions',
  'investment_price_history',
  'debt_payments',
  'user_master_configs',
  'journal_entries',
  'journal_lines',
  'monthly_closing_statements',
  'source_document_filings',
  'audit_preparation_items',
  'receipt_attachments',
]);

authRouter.get('/health', async (_req, res) => {
  const startTime = Date.now();
  if (!isDatabaseConfigured) {
    return res.status(503).json({
      status: 'error',
      database: 'disconnected',
      latencyMs: Date.now() - startTime,
      details: 'Database belum dikonfigurasi di environment server.',
      connection: publicDbConnectionMetadata,
      timestamp: new Date().toISOString(),
    });
  }

  try {
    await db.execute(sql`SELECT 1 as ping`);
    const latencyMs = Date.now() - startTime;

    let tableReady = true;
    let tableNote = 'Koneksi database PostgreSQL berjalan normal.';
    try {
      await db.select({ id: users.id }).from(users).limit(1);
    } catch {
      tableReady = false;
      tableNote = `Koneksi database aktif (${latencyMs}ms), skema sedang disiapkan.`;
      ensureTablesExist();
    }

    dbLogger.info('Database health check ping successful', {
      action: 'health',
      latencyMs,
      tableReady,
      sslEnabled: publicDbConnectionMetadata.sslEnabled,
    });
    const encryptionStatus = getFieldEncryptionStatus();
    res.json({
      status: 'ok',
      database: tableReady ? 'connected' : 'table_warning',
      latencyMs,
      details: tableNote,
      connection: publicDbConnectionMetadata,
      encryption: encryptionStatus,
      timestamp: new Date().toISOString(),
    });
  } catch (error: unknown) {
    const latencyMs = Date.now() - startTime;
    dbLogger.error('Database health check failed', error, { action: 'health' });
    res.status(500).json({
      status: 'error',
      database: 'disconnected',
      latencyMs,
      details: 'Gagal terhubung ke layanan database saat ini.',
      connection: publicDbConnectionMetadata,
      timestamp: new Date().toISOString(),
    });
  }
});

authRouter.get('/logs', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res
      .status(401)
      .json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  try {
    const limit = Math.min(Number(req.query.limit) || 5, 20);
    const logs = dbLogger.getRecentLogs(limit, session.userId);
    res.json({ logs });
  } catch (error: unknown) {
    console.error('GET /logs Error:', formatSafeServerError(error));
    res.status(500).json({ error: 'Failed to retrieve operational logs' });
  }
});

authRouter.get('/schema', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res
      .status(401)
      .json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  try {
    const tableName = String(req.query.tableName || req.query.table || 'users')
      .trim()
      .toLowerCase();
    if (!ALLOWED_SCHEMA_TABLES.has(tableName)) {
      return res
        .status(400)
        .json({ success: false, error: 'Nama tabel tidak diizinkan untuk inspeksi skema' });
    }
    const result = await pool.query(
      `
      SELECT column_name, data_type, is_nullable, column_default 
      FROM information_schema.columns 
      WHERE table_name = $1
      ORDER BY ordinal_position
    `,
      [tableName]
    );

    res.json({
      success: true,
      tableName,
      columns: result.rows,
    });
  } catch (error: unknown) {
    console.error('GET /schema Error:', formatSafeServerError(error));
    res.status(500).json({
      success: false,
      error: 'Failed to inspect table schema',
    });
  }
});

authRouter.get('/inspect-users', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res
      .status(401)
      .json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  const authUserId = session.userId;
  try {
    const result = await pool.query(
      `
      SELECT 
        id, 
        username, 
        email, 
        full_name, 
        role,
        is_premium, 
        created_at,
        CASE WHEN password IS NOT NULL THEN '••••••••' ELSE NULL END AS password,
        CASE WHEN password_hash IS NOT NULL THEN '[TERLINDUNGI]' ELSE NULL END AS password_hash
      FROM users 
      WHERE id = $1
      ORDER BY created_at DESC 
      LIMIT 1
    `,
      [authUserId]
    );
    res.json({
      success: true,
      rows: result.rows,
      rowCount: result.rowCount,
      fields: result.fields ? result.fields.map((f) => f.name) : [],
    });
  } catch (error: unknown) {
    console.error('GET /inspect-users Error:', formatSafeServerError(error));
    res.status(500).json({
      success: false,
      error: 'Failed to inspect users table records',
    });
  }
});

// Hardened DDL endpoint: disabled by default unless ALLOW_SCHEMA_MIGRATION_ENDPOINT=true + owner role
authRouter.post('/fix-users-schema', async (req, res) => {
  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({ success: false, error: 'CSRF check gagal.' });
  }
  if (!isSchemaMigrationEndpointAllowed()) {
    return res.status(403).json({
      success: false,
      code: 'SCHEMA_MIGRATION_DISABLED',
      error:
        'Forbidden: Endpoint migrasi DDL dinonaktifkan demi keamanan produksi. Migrasi skema dijalankan otomatis saat startup server.',
    });
  }
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res
      .status(401)
      .json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  const role = await resolveUserWorkspaceRole(session.userId);
  if (role !== 'owner') {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_ROLE',
      error: 'Forbidden: hanya pemilik (owner) yang diizinkan menjalankan migrasi skema.',
    });
  }
  try {
    await pool.query(`
      ALTER TABLE users 
      ADD COLUMN IF NOT EXISTS password_hash VARCHAR,
      ADD COLUMN IF NOT EXISTS email VARCHAR,
      ADD COLUMN IF NOT EXISTS role VARCHAR DEFAULT 'owner',
      ADD COLUMN IF NOT EXISTS is_premium BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS password TEXT;
    `);
    res.json({
      success: true,
      message: 'Berhasil menyelaraskan skema tabel users. Seluruh kolom pendukung telah tersedia.',
    });
  } catch (error: unknown) {
    console.error('POST /fix-users-schema Error:', formatSafeServerError(error));
    res.status(500).json({
      success: false,
      error: 'Gagal memperbarui skema tabel users',
    });
  }
});

// Destructive endpoint disabled by default unless ALLOW_DESTRUCTIVE_DB_REBUILD=true + owner role
authRouter.post('/rebuild-schema', async (req, res) => {
  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({ success: false, error: 'CSRF check gagal.' });
  }
  if (process.env.ALLOW_DESTRUCTIVE_DB_REBUILD !== 'true') {
    return res.status(403).json({
      success: false,
      code: 'SCHEMA_MIGRATION_DISABLED',
      error: 'Forbidden: Destructive schema rebuild dinonaktifkan demi keamanan database.',
    });
  }
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res
      .status(401)
      .json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  const role = await resolveUserWorkspaceRole(session.userId);
  if (role !== 'owner') {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_ROLE',
      error: 'Forbidden: hanya pemilik (owner) yang diizinkan membuat ulang skema.',
    });
  }
  try {
    dbLogger.info('Rebuilding database schema for users table', { action: 'rebuild-schema' });
    await pool.query(`
      DROP TABLE IF EXISTS users CASCADE;
      CREATE TABLE users (
        id text PRIMARY KEY,
        username text NOT NULL UNIQUE,
        password text NOT NULL DEFAULT '***',
        password_hash text,
        email text UNIQUE,
        full_name text NOT NULL DEFAULT 'Pengguna',
        role text NOT NULL DEFAULT 'owner',
        is_premium boolean DEFAULT false,
        created_at timestamp DEFAULT NOW() NOT NULL
      );
    `);

    res.json({
      success: true,
      message: 'Berhasil membuat ulang skema tabel users.',
    });
  } catch (error: unknown) {
    console.error('POST /rebuild-schema Error:', formatSafeServerError(error));
    res.status(500).json({
      success: false,
      error: 'Gagal membuat ulang skema database',
    });
  }
});

authRouter.post('/auth/register', async (req, res) => {
  if (!(await enforceAuthRateLimit(req, res, 'register'))) return;
  dbLogger.info('Registration request received', { action: 'auth_register' });

  try {
    const parsed = parseSchemaOrRespond400(
      registerBodySchema,
      req.body,
      res,
      'Data pendaftaran tidak valid.'
    );
    if (!parsed) {
      dbLogger.info('Registration rejected: schema validation failed', { action: 'auth_register' });
      return;
    }
    const cleanUsername = parsed.username;
    const cleanPassword = parsed.password;
    const cleanFullName = parsed.fullName;
    const cleanEmail = parsed.email;

    const lowerUsername = cleanUsername.toLowerCase();
    const lowerEmail = cleanEmail.toLowerCase();
    const conditions = [sql`lower(trim(${users.username})) = ${lowerUsername}`];
    if (lowerEmail) {
      conditions.push(sql`lower(trim(${users.email})) = ${lowerEmail}`);
    }

    await ensureTablesExist();
    let existingUser: Array<typeof users.$inferSelect> = [];
    try {
      existingUser = await db.select().from(users).where(or(...conditions));
    } catch (checkErr: unknown) {
      dbLogger.error('Database query error while checking existing user', checkErr, {
        action: 'auth_register',
      });
    }

    if (existingUser && existingUser.length > 0) {
      dbLogger.info('Registration rejected: duplicate account identifier', {
        action: 'auth_register',
      });
      return res.status(400).json({
        error: 'Username atau Email sudah terdaftar dalam sistem',
        details: 'Akun dengan data tersebut sudah terdaftar. Silakan gunakan akun lain atau login.',
      });
    }

    const id = `user-${crypto.randomUUID()}`;
    const userEmail = cleanEmail || `${cleanUsername}@nusantara.app`;

    try {
      const hashedPassword = await hashPasswordAsync(cleanPassword);
      await db.insert(users).values({
        id,
        username: cleanUsername,
        password: '***',
        passwordHash: hashedPassword,
        email: userEmail,
        fullName: cleanFullName,
        role: 'owner',
      });
      dbLogger.info('User registered successfully', { action: 'auth_register' });
    } catch (insertErr: unknown) {
      dbLogger.error('Database insert constraint violation on registration', insertErr, {
        action: 'auth_register',
      });
      const errStr = String(insertErr || '').toLowerCase();
      if (
        getErrorCode(insertErr) === '23505' ||
        errStr.includes('unique') ||
        errStr.includes('duplicate')
      ) {
        return res.status(400).json({
          error: 'Username atau Email sudah terdaftar dalam sistem',
          details: 'Username atau Email tersebut telah digunakan oleh akun lain.',
        });
      }
      throw insertErr;
    }

    const sessionToken = signSessionToken({
      userId: id,
      username: cleanUsername,
      fullName: cleanFullName,
      email: userEmail,
      tokenVersion: 0,
    });
    res.setHeader(
      'Set-Cookie',
      buildSessionCookieHeader(sessionToken, { isSecureContext: isSecureRequest(req) })
    );
    res.json({
      success: true,
      user: {
        id,
        username: cleanUsername,
        fullName: cleanFullName,
        email: userEmail,
        role: 'owner',
      },
      sessionToken,
    });
  } catch (error: unknown) {
    dbLogger.error('Database registration error', error, { action: 'auth_register' });
    const errMsg = getErrorMessage(error);
    if (
      errMsg.toLowerCase().includes('failed query') ||
      errMsg.toLowerCase().includes('unique') ||
      errMsg.toLowerCase().includes('duplicate')
    ) {
      return res.status(400).json({
        error: 'Username atau Email sudah terdaftar dalam sistem',
        details: 'Gagal mendaftar karena username atau email sudah digunakan.',
      });
    }
    res.status(500).json({
      error: 'Terjadi kendala pada server database',
      details: 'Gagal terhubung atau memproses pendaftaran. Silakan coba beberapa saat lagi.',
    });
  }
});

authRouter.post('/auth/login', async (req, res) => {
  if (!(await enforceAuthRateLimit(req, res, 'login'))) return;
  try {
    const parsed = parseSchemaOrRespond400(
      loginBodySchema,
      req.body,
      res,
      'Kredensial login tidak valid.'
    );
    if (!parsed) {
      dbLogger.info('Login rejected: schema validation failed', { action: 'auth_login' });
      return;
    }
    const cleanIdentifier = (parsed.username || parsed.email).trim();
    const cleanPassword = parsed.password;

    const lowerIdentifier = cleanIdentifier.toLowerCase();
    let foundUsers: Array<typeof users.$inferSelect> = [];
    try {
      foundUsers = await db
        .select()
        .from(users)
        .where(
          or(
            sql`lower(trim(${users.username})) = ${lowerIdentifier}`,
            sql`lower(trim(${users.email})) = ${lowerIdentifier}`
          )
        );
    } catch (queryErr: unknown) {
      dbLogger.error('Database query error during login; attempting table check', queryErr, {
        action: 'auth_login',
      });

      await ensureTablesExist();

      try {
        foundUsers = await db
          .select()
          .from(users)
          .where(
            or(
              sql`lower(trim(${users.username})) = ${lowerIdentifier}`,
              sql`lower(trim(${users.email})) = ${lowerIdentifier}`
            )
          );
      } catch (retryErr: unknown) {
        dbLogger.error('Retry login query failed', retryErr, { action: 'auth_login' });
        return res.status(500).json({
          error: 'Gagal mengeksekusi query database PostgreSQL',
          details: 'Terjadi masalah pada koneksi ke database server.',
        });
      }
    }

    if (!foundUsers || foundUsers.length === 0) {
      dbLogger.info('Login rejected: invalid credentials', { action: 'auth_login' });
      return res.status(401).json({ error: 'Username/Email atau Password tidak cocok' });
    }

    const u = foundUsers[0];
    const { valid: passwordValid, needsRehash } = await verifyPasswordAsync(
      cleanPassword,
      u.passwordHash,
      u.password
    );
    if (!passwordValid) {
      dbLogger.info('Login rejected: invalid credentials', { action: 'auth_login' });
      return res.status(401).json({ error: 'Username/Email atau Password tidak cocok' });
    }

    if (needsRehash) {
      try {
        const nextHash = await hashPasswordAsync(cleanPassword);
        await db
          .update(users)
          .set({
            password: '***',
            passwordHash: nextHash,
          })
          .where(eq(users.id, u.id));
      } catch (rehashErr) {
        dbLogger.error('Failed to upgrade legacy password hash on login', rehashErr, {
          action: 'auth_login',
        });
      }
    }

    const role = normalizeWorkspaceRole(u.role);
    const sessionToken = signSessionToken({
      userId: u.id,
      username: u.username,
      fullName: u.fullName,
      email: u.email || '',
      tokenVersion: Number(u.tokenVersion ?? 0),
    });
    res.setHeader(
      'Set-Cookie',
      buildSessionCookieHeader(sessionToken, { isSecureContext: isSecureRequest(req) })
    );
    dbLogger.info('Login successful', { action: 'auth_login' });
    res.json({
      success: true,
      user: { id: u.id, username: u.username, fullName: u.fullName, email: u.email, role },
      sessionToken,
    });
  } catch (error: unknown) {
    dbLogger.error('Login authentication error', error, { action: 'auth_login' });
    res.status(500).json({
      error: 'Gagal melakukan otentikasi login',
      details: 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.',
    });
  }
});

authRouter.post('/auth/forgot-password', async (req, res) => {
  if (!(await enforceAuthRateLimit(req, res, 'forgot'))) return;
  try {
    const parsed = parseSchemaOrRespond400(
      forgotPasswordBodySchema,
      req.body,
      res,
      'Payload permintaan reset password tidak valid.'
    );
    if (!parsed) {
      dbLogger.info('Forgot password request failed validation', {
        action: 'auth_forgot_password',
      });
      return;
    }
    const cleanIdentifier = parsed.identifier;

    await ensureTablesExist();

    const lowerIdentifier = cleanIdentifier.toLowerCase();
    let matchedUser:
      | { id: string; email: string | null; fullName: string | null; username: string }
      | undefined;

    try {
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          username: users.username,
        })
        .from(users)
        .where(
          or(
            sql`lower(trim(${users.username})) = ${lowerIdentifier}`,
            sql`lower(trim(${users.email})) = ${lowerIdentifier}`
          )
        )
        .limit(1);
      matchedUser = rows[0];
    } catch (queryErr: unknown) {
      dbLogger.error('Database query error during forgot password lookup', queryErr, {
        action: 'auth_forgot_password',
      });
      return res.status(500).json({
        error: 'Gagal terhubung ke database server',
        details: 'Terjadi kendala koneksi ke database. Silakan coba beberapa saat lagi.',
      });
    }

    const emailConfigured = isTransactionalEmailConfigured();

    if (matchedUser && matchedUser.email && matchedUser.email.includes('@')) {
      try {
        const { rawToken, tokenHash, expiresAt } = generatePasswordResetToken(
          PASSWORD_RESET_TOKEN_TTL_MINUTES
        );

        await db
          .update(users)
          .set({
            passwordResetTokenHash: tokenHash,
            passwordResetExpiresAt: expiresAt,
          })
          .where(eq(users.id, matchedUser.id));

        const dispatchResult = await sendPasswordResetEmail({
          toEmail: matchedUser.email,
          recipientName: matchedUser.fullName || matchedUser.username,
          resetToken: rawToken,
          expiresMinutes: PASSWORD_RESET_TOKEN_TTL_MINUTES,
        });

        dbLogger.info('Password reset email dispatch completed', {
          action: 'auth_forgot_password_dispatch',
          userId: matchedUser.id,
          sent: dispatchResult.sent,
          provider: dispatchResult.provider,
        });
      } catch (dispatchErr: unknown) {
        // Never leak token or internal provider error to caller (anti-enumeration)
        dbLogger.error('Password reset token persistence or email dispatch failed', dispatchErr, {
          action: 'auth_forgot_password_dispatch',
        });
      }
    }

    dbLogger.info('Password reset request processed', { action: 'auth_forgot_password' });
    return res.json({
      success: true,
      emailDeliveryConfigured: emailConfigured,
      message: emailConfigured
        ? `Jika akun dengan email atau username tersebut terdaftar, tautan dan token reset kata sandi (berlaku ${PASSWORD_RESET_TOKEN_TTL_MINUTES} menit) telah dikirim ke email terdaftar. Anda juga dapat menggunakan Kode Pemulihan 1x pakai.`
        : 'Permintaan telah dicatat. Layanan pengiriman email transaksional belum diaktifkan pada server ini. Gunakan Kode Pemulihan 1x pakai Anda untuk mengatur ulang kata sandi secara langsung.',
    });
  } catch (error: unknown) {
    dbLogger.error('Forgot password endpoint error', error, { action: 'auth_forgot_password' });
    return res.status(500).json({
      error: 'Gagal memproses permintaan reset password',
      details: 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.',
    });
  }
});

// Redeem single-use email password reset token (SHA-256 verified, 30-min TTL, revokes all prior sessions)
authRouter.post('/auth/reset-password-token', async (req, res) => {
  if (!(await enforceAuthRateLimit(req, res, 'reset_token'))) return;
  try {
    const parsed = parseSchemaOrRespond400(
      resetPasswordTokenBodySchema,
      req.body,
      res,
      'Payload reset token tidak valid.'
    );
    if (!parsed) return;
    const rawToken = parsed.token;
    const newPassword = parsed.newPassword;

    await ensureTablesExist();

    const tokenHash = hashPasswordResetToken(rawToken);
    const found = await db
      .select({
        id: users.id,
        passwordResetTokenHash: users.passwordResetTokenHash,
        passwordResetExpiresAt: users.passwordResetExpiresAt,
      })
      .from(users)
      .where(eq(users.passwordResetTokenHash, tokenHash))
      .limit(1);

    const targetUser = found[0];
    if (!targetUser) {
      return res.status(400).json({
        error: 'Token reset tidak ditemukan, sudah digunakan, atau telah kedaluwarsa.',
      });
    }

    const verification = verifyPasswordResetToken({
      rawToken,
      storedHash: targetUser.passwordResetTokenHash,
      expiresAt: targetUser.passwordResetExpiresAt,
    });

    if (!verification.valid) {
      if (verification.reason === 'expired') {
        await db
          .update(users)
          .set({
            passwordResetTokenHash: null,
            passwordResetExpiresAt: null,
          })
          .where(eq(users.id, targetUser.id));
        return res.status(400).json({
          error: 'Token reset kata sandi telah kedaluwarsa. Silakan minta tautan reset baru.',
        });
      }
      return res.status(400).json({
        error: 'Token reset tidak valid atau sudah digunakan.',
      });
    }

    const newPasswordHash = await hashPasswordAsync(newPassword);

    await db
      .update(users)
      .set({
        password: '***',
        passwordHash: newPasswordHash,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        tokenVersion: sql`${users.tokenVersion} + 1`,
      })
      .where(eq(users.id, targetUser.id));

    dbLogger.info('Password reset completed via single-use email token', {
      action: 'auth_reset_password_token',
      userId: targetUser.id,
    });

    return res.json({
      success: true,
      message:
        'Kata sandi berhasil diperbarui dan semua sesi perangkat sebelumnya telah dikeluarkan. Silakan masuk dengan kata sandi baru Anda.',
    });
  } catch (error: unknown) {
    dbLogger.error('Reset password token error', error, { action: 'auth_reset_password_token' });
    return res.status(500).json({
      error: 'Gagal mengatur ulang kata sandi dengan token email.',
      details: 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.',
    });
  }
});

// Get count of remaining one-time recovery codes for the signed-in user
authRouter.get('/auth/recovery-codes/status', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'Sesi login tidak valid.' });
  }
  try {
    await ensureTablesExist();
    const rows = await db
      .select({ recoveryCodesJson: users.recoveryCodesJson })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    const remainingCount = countRemainingRecoveryCodes(rows[0]?.recoveryCodesJson);
    return res.json({
      hasRecoveryCodes: remainingCount > 0,
      remainingCount,
    });
  } catch (error: unknown) {
    dbLogger.error('Recovery code status error', error, { action: 'auth_recovery_status' });
    return res.status(500).json({ error: 'Gagal memeriksa status kode pemulihan.' });
  }
});

// Generate 8 fresh one-time recovery codes (scrypt-hashed in PostgreSQL; requires CSRF + currentPassword confirmation)
authRouter.post('/auth/recovery-codes/regenerate', async (req, res) => {
  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({ error: 'Permintaan tidak valid (CSRF check gagal).' });
  }
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'Sesi login tidak valid.' });
  }
  try {
    const parsed = parseSchemaOrRespond400(
      recoveryCodeRegenerateBodySchema,
      req.body,
      res,
      'Payload konfirmasi kata sandi tidak valid.'
    );
    if (!parsed) return;
    const currentPassword = parsed.currentPassword;

    await ensureTablesExist();
    const found = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (found.length === 0) {
      return res.status(404).json({ error: 'Akun tidak ditemukan.' });
    }
    if (!isSessionTokenVersionValid(session.tv, found[0].tokenVersion)) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(401).json({ error: 'Sesi login telah dicabut. Silakan login kembali.' });
    }

    const { valid } = await verifyPasswordAsync(
      currentPassword,
      found[0].passwordHash,
      found[0].password
    );
    if (!valid) {
      return res.status(401).json({ error: 'Kata sandi saat ini tidak cocok.' });
    }

    const codes = generateRecoveryCodes(8);
    const hashedJson = await hashRecoveryCodesAsync(codes);
    await db
      .update(users)
      .set({ recoveryCodesJson: hashedJson })
      .where(eq(users.id, session.userId));

    dbLogger.info('One-time recovery codes regenerated', {
      action: 'auth_recovery_regenerate',
      userId: session.userId,
    });

    return res.json({
      success: true,
      codes,
      remainingCount: codes.length,
    });
  } catch (error: unknown) {
    dbLogger.error('Recovery code regenerate error', error, { action: 'auth_recovery_regenerate' });
    return res.status(500).json({ error: 'Gagal membuat kode pemulihan baru.' });
  }
});

// Real password reset using a one-time recovery code (rate-limited, consumes code atomically)
authRouter.post('/auth/reset-password-with-recovery-code', async (req, res) => {
  if (!(await enforceAuthRateLimit(req, res, 'forgot'))) return;
  try {
    const parsed = parseSchemaOrRespond400(
      resetPasswordWithRecoveryCodeBodySchema,
      req.body,
      res,
      'Payload kode pemulihan tidak valid.'
    );
    if (!parsed) return;
    const cleanIdentifier = parsed.identifier;
    const cleanCode = parsed.recoveryCode;
    const cleanNewPassword = parsed.newPassword;

    await ensureTablesExist();
    const lowerIdentifier = cleanIdentifier.toLowerCase();
    const matchedUsers = await db
      .select({
        id: users.id,
        recoveryCodesJson: users.recoveryCodesJson,
      })
      .from(users)
      .where(
        or(
          sql`lower(trim(${users.username})) = ${lowerIdentifier}`,
          sql`lower(trim(${users.email})) = ${lowerIdentifier}`
        )
      )
      .limit(1);

    const targetUser = matchedUsers[0];
    if (!targetUser || !targetUser.recoveryCodesJson) {
      return res.status(400).json({
        error: 'Username/email atau kode pemulihan tidak cocok, atau kode pemulihan belum diaktifkan di Pengaturan Keamanan.',
      });
    }

    const consumption = await consumeRecoveryCodeAsync(targetUser.recoveryCodesJson, cleanCode);
    if (!consumption.matched) {
      return res.status(400).json({
        error: 'Kode pemulihan salah atau sudah pernah digunakan.',
      });
    }

    const nextPasswordHash = await hashPasswordAsync(cleanNewPassword);
    await db
      .update(users)
      .set({
        password: '***',
        passwordHash: nextPasswordHash,
        recoveryCodesJson: consumption.updatedJson,
        tokenVersion: sql`COALESCE(${users.tokenVersion}, 0) + 1`,
      })
      .where(eq(users.id, targetUser.id));

    dbLogger.info('Password reset completed via one-time recovery code (all active sessions revoked)', {
      action: 'auth_reset_recovery_code',
      userId: targetUser.id,
    });

    return res.json({
      success: true,
      message: 'Kata sandi berhasil diatur ulang. Silakan masuk menggunakan kata sandi baru Anda.',
      remainingRecoveryCodes: consumption.remainingCount,
    });
  } catch (error: unknown) {
    dbLogger.error('Recovery code password reset error', error, { action: 'auth_reset_recovery_code' });
    return res.status(500).json({
      error: 'Gagal mengatur ulang kata sandi. Silakan coba beberapa saat lagi.',
    });
  }
});

authRouter.get('/auth/me', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res
      .status(401)
      .json({ authenticated: false, error: 'Sesi belum aktif atau telah kedaluwarsa.' });
  }
  try {
    await ensureTablesExist();
    const rows = await db
      .select({
        id: users.id,
        username: users.username,
        fullName: users.fullName,
        email: users.email,
        role: users.role,
        tokenVersion: users.tokenVersion,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (rows.length === 0) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res
        .status(401)
        .json({ authenticated: false, error: 'Akun sesi tidak lagi ditemukan.' });
    }
    if (!isSessionTokenVersionValid(session.tv, rows[0].tokenVersion)) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(401).json({
        authenticated: false,
        error: 'Sesi telah dicabut karena perubahan kata sandi. Silakan login kembali.',
        code: 'SESSION_REVOKED',
      });
    }
    const role = normalizeWorkspaceRole(rows[0].role);
    const refreshedToken = signSessionToken({
      userId: rows[0].id,
      username: rows[0].username,
      fullName: rows[0].fullName,
      email: rows[0].email || '',
      tokenVersion: Number(rows[0].tokenVersion ?? 0),
    });
    res.json({
      authenticated: true,
      user: {
        id: rows[0].id,
        username: rows[0].username,
        fullName: rows[0].fullName,
        email: rows[0].email,
        role,
      },
      sessionToken: refreshedToken,
    });
  } catch (error: unknown) {
    dbLogger.error('GET /auth/me error', error, { action: 'auth_me' });
    res.status(500).json({ error: 'Gagal memeriksa sesi aktif.' });
  }
});

authRouter.post('/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
  res.json({ success: true });
});

authRouter.post('/auth/revoke-all-sessions', async (req, res) => {
  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({ error: 'Permintaan tidak valid (CSRF check gagal).' });
  }
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'Unauthorized: silakan login terlebih dahulu.' });
  }
  const keepCurrentSession =
    (req.body as { keepCurrentSession?: unknown } | undefined)?.keepCurrentSession !== false;
  const requestId = (req as { requestId?: string }).requestId;

  try {
    await ensureTablesExist();
    const found = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (found.length === 0) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(401).json({ error: 'Akun sesi tidak lagi ditemukan.' });
    }
    if (!isSessionTokenVersionValid(session.tv, found[0].tokenVersion)) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(401).json({
        error: 'Sesi login telah dicabut sebelumnya. Silakan login kembali.',
        code: 'SESSION_REVOKED',
      });
    }

    const nextTokenVersion = Number(found[0].tokenVersion ?? 0) + 1;
    await db
      .update(users)
      .set({ tokenVersion: nextTokenVersion })
      .where(eq(users.id, session.userId));

    let freshToken: string | undefined;
    if (keepCurrentSession) {
      freshToken = signSessionToken({
        userId: found[0].id,
        username: found[0].username,
        fullName: found[0].fullName,
        email: found[0].email || '',
        tokenVersion: nextTokenVersion,
      });
      res.setHeader(
        'Set-Cookie',
        buildSessionCookieHeader(freshToken, { isSecureContext: isSecureRequest(req) })
      );
    } else {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
    }

    dbLogger.info('All other sessions revoked', {
      action: 'auth_revoke_all_sessions',
      ownerUserId: session.userId,
      ...(requestId ? { requestId } : {}),
    });

    return res.json({
      success: true,
      tokenVersion: nextTokenVersion,
      keptCurrentSession: keepCurrentSession,
      ...(freshToken ? { sessionToken: freshToken } : {}),
      message: keepCurrentSession
        ? 'Seluruh sesi pada perangkat lain telah dicabut. Perangkat ini tetap masuk.'
        : 'Seluruh sesi pada semua perangkat telah dicabut.',
    });
  } catch (error: unknown) {
    dbLogger.error('POST /auth/revoke-all-sessions error', error, {
      action: 'auth_revoke_all_sessions',
      ...(requestId ? { requestId } : {}),
    });
    return res.status(500).json({ error: 'Gagal mencabut sesi perangkat lain.' });
  }
});

authRouter.post('/auth/change-password', async (req, res) => {
  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({ error: 'Permintaan tidak valid (CSRF check gagal).' });
  }
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'Unauthorized: silakan login terlebih dahulu.' });
  }
  try {
    const parsed = parseSchemaOrRespond400(
      changePasswordBodySchema,
      req.body,
      res,
      'Payload ubah kata sandi tidak valid.'
    );
    if (!parsed) return;
    const currentPassword = parsed.currentPassword;
    const newPassword = parsed.newPassword;
    const found = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (found.length === 0) {
      return res.status(404).json({ error: 'Akun tidak ditemukan.' });
    }
    const { valid } = await verifyPasswordAsync(
      currentPassword,
      found[0].passwordHash,
      found[0].password
    );
    if (!valid) {
      return res.status(401).json({ error: 'Password saat ini tidak cocok.' });
    }
    const nextHash = await hashPasswordAsync(newPassword);
    const nextTokenVersion = Number(found[0].tokenVersion ?? 0) + 1;
    await db
      .update(users)
      .set({ password: '***', passwordHash: nextHash, tokenVersion: nextTokenVersion })
      .where(eq(users.id, session.userId));

    // Re-issue fresh session for current caller while immediately revoking all other devices
    const freshToken = signSessionToken({
      userId: found[0].id,
      username: found[0].username,
      fullName: found[0].fullName,
      email: found[0].email || '',
      tokenVersion: nextTokenVersion,
    });
    res.setHeader(
      'Set-Cookie',
      buildSessionCookieHeader(freshToken, { isSecureContext: isSecureRequest(req) })
    );
    res.json({
      success: true,
      message: 'Password berhasil diperbarui dan semua sesi di perangkat lain telah dicabut.',
      sessionToken: freshToken,
    });
  } catch (error: unknown) {
    dbLogger.error('Change password error', error, {
      action: 'auth_change_password',
      ownerUserId: session.userId,
    });
    res.status(500).json({ error: 'Gagal memperbarui password.' });
  }
});

// UU PDP Right to Erasure: permanently delete authenticated user & cascade all tables (owner-only)
authRouter.delete('/me', async (req, res) => {
  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({ error: 'Permintaan tidak valid (CSRF check gagal).' });
  }
  const session = extractSessionFromRequest(req);
  if (!session || !isValidUserId(session.userId)) {
    return res.status(401).json({ error: 'Unauthorized: silakan login terlebih dahulu.' });
  }
  try {
    const parsed = parseSchemaOrRespond400(
      deleteAccountBodySchema,
      req.body,
      res,
      'Payload konfirmasi penghapusan akun tidak valid.'
    );
    if (!parsed) return;
    const password = parsed.password;

    const found = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (found.length === 0) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(404).json({ error: 'Akun tidak ditemukan.' });
    }

    const u = found[0];
    if (normalizeWorkspaceRole(u.role) !== 'owner') {
      return res.status(403).json({
        error: 'Hanya pemilik ruang kerja (owner) yang dapat menghapus akun permanen.',
        code: 'FORBIDDEN_ROLE',
      });
    }

    const isGoogleAccount = String(u.id).startsWith('user-google-');
    if (!isGoogleAccount) {
      if (!password) {
        return res
          .status(400)
          .json({ error: 'Password saat ini wajib diisi untuk menghapus akun permanen.' });
      }
      const { valid } = await verifyPasswordAsync(password, u.passwordHash, u.password);
      if (!valid) {
        return res
          .status(401)
          .json({ error: 'Password tidak cocok. Penghapusan akun dibatalkan.' });
      }
    }

    await db.delete(users).where(eq(users.id, session.userId));
    res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
    dbLogger.info('Account permanently deleted by owner (UU PDP)', {
      action: 'delete_account',
      ownerUserId: session.userId,
    });
    res.json({
      success: true,
      message: 'Akun dan seluruh data terkait telah dihapus secara permanen.',
    });
  } catch (error: unknown) {
    dbLogger.error('DELETE /me error', error, {
      action: 'delete_account',
      ownerUserId: session.userId,
    });
    res.status(500).json({ error: 'Gagal menghapus akun saat ini. Silakan coba lagi.' });
  }
});
