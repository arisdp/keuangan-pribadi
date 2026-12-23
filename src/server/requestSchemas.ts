import type express from 'express';
import { z } from 'zod';

export const MAX_CATEGORY_TREE_DEPTH = 8;
export const MAX_CATEGORY_TREE_NODES = 1000;
export const MAX_FINITE_AMOUNT = 1_000_000_000_000_000;

const DATE_YYYY_MM_DD_RE = /^\d{4}-\d{2}-\d{2}$/;

const trimmedString = (maxLength: number) => z.string().trim().max(maxLength);

const positiveFiniteAmount = z
  .union([z.number(), z.string()])
  .transform((val) => {
    if (typeof val === 'number') return val;
    const trimmed = val.trim();
    return trimmed === '' ? Number.NaN : Number(trimmed);
  })
  .refine((val) => Number.isFinite(val) && val > 0 && val <= MAX_FINITE_AMOUNT, {
    message: 'Nominal harus berupa angka positif yang valid.',
  });

const nonNegativeFiniteNumber = z
  .number()
  .refine((val) => Number.isFinite(val) && val >= 0 && val <= MAX_FINITE_AMOUNT, {
    message: 'Nilai angka harus valid dan tidak boleh negatif.',
  });

const finiteNumber = z
  .number()
  .refine((val) => Number.isFinite(val) && Math.abs(val) <= MAX_FINITE_AMOUNT, {
    message: 'Nilai angka harus berupa bilangan valid.',
  });

const optionalNonNegativeInt = z
  .number()
  .int()
  .min(0)
  .max(10_000_000)
  .nullable()
  .optional();

const looseObjectRecord = z.record(z.string(), z.unknown());

export interface ValidationIssueItem {
  path: string;
  message: string;
}

export function formatZodIssues(issues: readonly z.core.$ZodIssue[]): ValidationIssueItem[] {
  return issues.slice(0, 10).map((issue) => ({
    path: issue.path.length > 0 ? issue.path.map(String).join('.') : '$',
    message: issue.message,
  }));
}

export function parseSchemaOrRespond400<T>(
  schema: z.ZodType<T>,
  input: unknown,
  res: express.Response,
  fallbackMessage = 'Payload permintaan tidak valid.'
): T | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issues = formatZodIssues(parsed.error.issues);
    res.status(400).json({
      error: issues[0]?.message || fallbackMessage,
      code: 'VALIDATION_ERROR',
      issues,
    });
    return null;
  }
  return parsed.data;
}

export function createBodyValidationMiddleware<T>(
  schema: z.ZodType<T>,
  fallbackMessage = 'Payload permintaan tidak valid.'
): express.RequestHandler {
  return (req, res, next) => {
    const parsed = parseSchemaOrRespond400(schema, req.body, res, fallbackMessage);
    if (!parsed) return;
    req.body = parsed;
    next();
  };
}

export function createQueryValidationMiddleware<T>(
  schema: z.ZodType<T>,
  fallbackMessage = 'Parameter query permintaan tidak valid.'
): express.RequestHandler {
  return (req, res, next) => {
    const parsed = parseSchemaOrRespond400(schema, req.query, res, fallbackMessage);
    if (!parsed) return;
    next();
  };
}

// ==========================================
// 1. AUTH ROUTE SCHEMAS
// ==========================================

export const registerBodySchema = z.object({
  username: z
    .string({ message: 'Username, password, dan nama lengkap wajib diisi.' })
    .trim()
    .min(1, 'Username, password, dan nama lengkap wajib diisi.')
    .max(80, 'Username maksimal 80 karakter.'),
  password: z
    .string({ message: 'Username, password, dan nama lengkap wajib diisi.' })
    .trim()
    .min(6, 'Password minimal 6 karakter demi keamanan akun.')
    .max(128, 'Password maksimal 128 karakter.'),
  fullName: z
    .string({ message: 'Username, password, dan nama lengkap wajib diisi.' })
    .trim()
    .min(1, 'Username, password, dan nama lengkap wajib diisi.')
    .max(120, 'Nama lengkap maksimal 120 karakter.'),
  email: z
    .string()
    .trim()
    .max(160, 'Email maksimal 160 karakter.')
    .refine((val) => val === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), {
      message: 'Format alamat email tidak valid.',
    })
    .optional()
    .default(''),
});

export const loginBodySchema = z
  .object({
    username: trimmedString(160).optional().default(''),
    email: trimmedString(160).optional().default(''),
    password: z
      .string({ message: 'Username/Email dan Password wajib diisi.' })
      .trim()
      .min(1, 'Username/Email dan Password wajib diisi.')
      .max(128, 'Password maksimal 128 karakter.'),
  })
  .refine((data) => Boolean((data.username || data.email).trim()), {
    message: 'Username/Email dan Password wajib diisi.',
    path: ['username'],
  });

export const forgotPasswordBodySchema = z.object({
  identifier: z
    .string({ message: 'Username atau Email wajib diisi.' })
    .trim()
    .min(1, 'Username atau Email wajib diisi.')
    .max(160, 'Username atau Email maksimal 160 karakter.'),
});

export const resetPasswordTokenBodySchema = z.object({
  token: z
    .string({ message: 'Token reset kata sandi tidak valid atau tidak lengkap.' })
    .trim()
    .min(32, 'Token reset kata sandi tidak valid atau tidak lengkap.')
    .max(256, 'Token reset kata sandi melebihi batas panjang.'),
  newPassword: z
    .string({ message: 'Kata sandi baru minimal terdiri dari 6 karakter.' })
    .min(6, 'Kata sandi baru minimal terdiri dari 6 karakter.')
    .max(128, 'Kata sandi baru maksimal 128 karakter.'),
});

export const recoveryCodeRegenerateBodySchema = z.object({
  currentPassword: z
    .string({
      message: 'Masukkan kata sandi saat ini untuk mengonfirmasi pembuatan kode pemulihan baru.',
    })
    .trim()
    .min(1, 'Masukkan kata sandi saat ini untuk mengonfirmasi pembuatan kode pemulihan baru.')
    .max(128, 'Kata sandi maksimal 128 karakter.'),
});

export const resetPasswordWithRecoveryCodeBodySchema = z.object({
  identifier: z
    .string({
      message: 'Username/email, kode pemulihan, dan kata sandi baru (minimal 6 karakter) wajib diisi.',
    })
    .trim()
    .min(1, 'Username/email, kode pemulihan, dan kata sandi baru (minimal 6 karakter) wajib diisi.')
    .max(160, 'Username atau email maksimal 160 karakter.'),
  recoveryCode: z
    .string({
      message: 'Username/email, kode pemulihan, dan kata sandi baru (minimal 6 karakter) wajib diisi.',
    })
    .trim()
    .min(4, 'Kode pemulihan tidak valid.')
    .max(64, 'Kode pemulihan melebihi batas panjang.'),
  newPassword: z
    .string({
      message: 'Username/email, kode pemulihan, dan kata sandi baru (minimal 6 karakter) wajib diisi.',
    })
    .min(6, 'Kata sandi baru minimal 6 karakter.')
    .max(128, 'Kata sandi baru maksimal 128 karakter.'),
});

export const changePasswordBodySchema = z.object({
  currentPassword: z
    .string({ message: 'Password saat ini wajib diisi dan password baru minimal 6 karakter.' })
    .trim()
    .min(1, 'Password saat ini wajib diisi dan password baru minimal 6 karakter.')
    .max(128, 'Password maksimal 128 karakter.'),
  newPassword: z
    .string({ message: 'Password saat ini wajib diisi dan password baru minimal 6 karakter.' })
    .trim()
    .min(6, 'Password saat ini wajib diisi dan password baru minimal 6 karakter.')
    .max(128, 'Password baru maksimal 128 karakter.'),
});

export const deleteAccountBodySchema = z.object({
  confirmText: z
    .string({
      message: 'Ketik persis "HAPUS AKUN" untuk mengonfirmasi penghapusan akun permanen.',
    })
    .trim()
    .refine((val) => val.toUpperCase() === 'HAPUS AKUN', {
      message: 'Ketik persis "HAPUS AKUN" untuk mengonfirmasi penghapusan akun permanen.',
    }),
  password: trimmedString(128).optional().default(''),
});

// ==========================================
// 2. TRANSACTION ROUTE SCHEMAS
// ==========================================

const transactionTypeSchema = z.enum(['income', 'expense', 'saving', 'investment'], {
  message: 'Tipe transaksi harus salah satu dari income, expense, saving, atau investment.',
});

export const transactionQuerySchema = z.object({
  page: z
    .union([z.string(), z.number()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === '') return 1;
      const n = typeof val === 'number' ? val : Number.parseInt(val, 10);
      return Number.isInteger(n) ? n : Number.NaN;
    })
    .refine((n) => Number.isInteger(n) && n >= 1 && n <= 100_000, {
      message: 'Parameter page harus berupa bilangan bulat antara 1 hingga 100000.',
    }),
  limit: z
    .union([z.string(), z.number()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === '') return 50;
      const n = typeof val === 'number' ? val : Number.parseInt(val, 10);
      return Number.isInteger(n) ? n : Number.NaN;
    })
    .refine((n) => Number.isInteger(n) && n >= 1 && n <= 200, {
      message: 'Parameter limit harus berupa bilangan bulat antara 1 hingga 200.',
    }),
  type: z
    .union([z.literal(''), transactionTypeSchema])
    .optional()
    .default(''),
  category: trimmedString(160).optional().default(''),
  categoryId: trimmedString(120).optional().default(''),
  accountId: trimmedString(120).optional().default(''),
  dateFrom: z
    .string()
    .trim()
    .refine((v) => v === '' || DATE_YYYY_MM_DD_RE.test(v), {
      message: 'Parameter dateFrom harus berformat YYYY-MM-DD.',
    })
    .optional()
    .default(''),
  dateTo: z
    .string()
    .trim()
    .refine((v) => v === '' || DATE_YYYY_MM_DD_RE.test(v), {
      message: 'Parameter dateTo harus berformat YYYY-MM-DD.',
    })
    .optional()
    .default(''),
  search: trimmedString(200).optional().default(''),
});

export const createTransactionBodySchema = z.object({
  id: trimmedString(120).optional(),
  date: z
    .string({ message: 'Tanggal transaksi wajib berformat YYYY-MM-DD.' })
    .trim()
    .regex(DATE_YYYY_MM_DD_RE, 'Tanggal transaksi wajib berformat YYYY-MM-DD.'),
  type: transactionTypeSchema,
  accountId: z
    .string({ message: 'Akun dompet/bank wajib dipilih.' })
    .trim()
    .min(1, 'Akun dompet/bank wajib dipilih.')
    .max(120, 'ID akun maksimal 120 karakter.'),
  category: z
    .string({ message: 'Kategori transaksi wajib diisi.' })
    .trim()
    .min(1, 'Kategori transaksi wajib diisi.')
    .max(160, 'Nama kategori maksimal 160 karakter.'),
  categoryId: trimmedString(120).nullable().optional(),
  financialImpact: trimmedString(64).nullable().optional(),
  description: trimmedString(1000).optional().default(''),
  amount: positiveFiniteAmount,
  receiptType: trimmedString(64).nullable().optional(),
  receiptStorageKey: trimmedString(512).nullable().optional(),
  receiptStorageProvider: trimmedString(64).nullable().optional(),
  expectedRevision: optionalNonNegativeInt,
});

export const patchTransactionBodySchema = z.object({
  date: z
    .string()
    .trim()
    .regex(DATE_YYYY_MM_DD_RE, 'Tanggal transaksi wajib berformat YYYY-MM-DD.')
    .optional(),
  type: transactionTypeSchema.optional(),
  accountId: z.string().trim().min(1, 'ID akun tidak boleh kosong.').max(120).optional(),
  category: z.string().trim().min(1, 'Kategori tidak boleh kosong.').max(160).optional(),
  categoryId: trimmedString(120).nullable().optional(),
  financialImpact: trimmedString(64).nullable().optional(),
  description: trimmedString(1000).optional(),
  amount: positiveFiniteAmount.optional(),
  receiptType: trimmedString(64).nullable().optional(),
  receiptStorageKey: trimmedString(512).nullable().optional(),
  receiptStorageProvider: trimmedString(64).nullable().optional(),
  expectedRevision: optionalNonNegativeInt,
});

// ==========================================
// 3. SYNC ROUTE JSONB & PAYLOAD SCHEMAS
// ==========================================

export function validateCategoryTreeNodes(
  nodes: unknown[],
  maxDepth = MAX_CATEGORY_TREE_DEPTH,
  maxNodes = MAX_CATEGORY_TREE_NODES
): { valid: boolean; message?: string; path?: (string | number)[] } {
  let visitedCount = 0;

  const walk = (
    list: unknown[],
    depth: number,
    basePath: (string | number)[]
  ): { valid: boolean; message?: string; path?: (string | number)[] } => {
    if (depth > maxDepth) {
      return {
        valid: false,
        message: `Kedalaman hierarki kategori melebihi batas maksimal ${maxDepth} tingkat.`,
        path: basePath,
      };
    }

    for (let i = 0; i < list.length; i += 1) {
      visitedCount += 1;
      if (visitedCount > maxNodes) {
        return {
          valid: false,
          message: `Jumlah total node kategori melebihi batas maksimal ${maxNodes} item.`,
          path: [...basePath, i],
        };
      }

      const item = list[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return {
          valid: false,
          message: 'Setiap node master kategori harus berupa objek.',
          path: [...basePath, i],
        };
      }

      const record = item as Record<string, unknown>;
      if (typeof record.id !== 'string' || record.id.trim().length === 0 || record.id.length > 120) {
        return {
          valid: false,
          message: 'ID node kategori wajib berupa teks non-kosong maksimal 120 karakter.',
          path: [...basePath, i, 'id'],
        };
      }
      if (
        typeof record.name !== 'string' ||
        record.name.trim().length === 0 ||
        record.name.length > 160
      ) {
        return {
          valid: false,
          message: 'Nama node kategori wajib berupa teks non-kosong maksimal 160 karakter.',
          path: [...basePath, i, 'name'],
        };
      }

      if (record.children !== undefined && record.children !== null) {
        if (!Array.isArray(record.children)) {
          return {
            valid: false,
            message: 'Properti children kategori harus berupa array.',
            path: [...basePath, i, 'children'],
          };
        }
        const childResult = walk(record.children, depth + 1, [...basePath, i, 'children']);
        if (!childResult.valid) return childResult;
      }
    }

    return { valid: true };
  };

  return walk(nodes, 1, []);
}

const fxRatesRecordSchema = z
  .record(
    z.string().trim().min(2).max(16),
    z
      .number()
      .refine((v) => Number.isFinite(v) && v > 0 && v <= MAX_FINITE_AMOUNT, {
        message: 'Nilai kurs mata uang harus berupa angka positif yang valid.',
      })
  )
  .refine((obj) => Object.keys(obj).length <= 50, {
    message: 'Jumlah entri kurs mata uang maksimal 50 mata uang.',
  });

const netWorthSnapshotSchema = z
  .object({
    id: trimmedString(120).optional(),
    date: z
      .string({ message: 'Tanggal snapshot kekayaan bersih wajib berformat YYYY-MM-DD.' })
      .trim()
      .regex(DATE_YYYY_MM_DD_RE, 'Tanggal snapshot kekayaan bersih wajib berformat YYYY-MM-DD.'),
    monthKey: trimmedString(10).optional(),
    netWorth: finiteNumber,
    totalAssets: finiteNumber.optional(),
    totalDebts: finiteNumber.optional(),
    liquidCash: finiteNumber.optional(),
    investmentValue: finiteNumber.optional(),
    fixedAssetValue: finiteNumber.optional(),
    emergencyFundValue: finiteNumber.optional(),
    foreignCurrencyExposureIdr: finiteNumber.optional(),
    fxSnapshotRates: fxRatesRecordSchema.optional(),
    source: z.enum(['manual', 'batch_price_update']).optional(),
    note: trimmedString(500).optional(),
  })
  .passthrough();

const quickAddPresetSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    label: z.string().trim().min(1).max(120),
    mode: z.enum(['expense', 'income', 'transfer']),
    accountId: trimmedString(120),
    amount: nonNegativeFiniteNumber,
    toAccountId: trimmedString(120).optional(),
    adminFee: nonNegativeFiniteNumber.optional(),
    category: trimmedString(160).optional(),
    description: trimmedString(500).optional(),
    pinned: z.boolean().optional(),
    usageCount: z.number().int().min(0).max(1_000_000).optional(),
    createdAt: trimmedString(64).optional(),
  })
  .passthrough();

const categorizationRuleSchema = z
  .object({
    id: trimmedString(120).optional(),
    name: trimmedString(160).optional(),
    pattern: trimmedString(240).optional(),
    keyword: trimmedString(240).optional(),
    targetCategory: trimmedString(160).optional(),
    category: trimmedString(160).optional(),
    isActive: z.boolean().optional(),
    priority: z.number().int().min(-1000).max(100_000).optional(),
  })
  .passthrough();

const masterCategoriesSchema = z
  .array(z.unknown())
  .max(MAX_CATEGORY_TREE_NODES, `Jumlah root kategori maksimal ${MAX_CATEGORY_TREE_NODES} item.`)
  .superRefine((nodes, ctx) => {
    const check = validateCategoryTreeNodes(nodes, MAX_CATEGORY_TREE_DEPTH, MAX_CATEGORY_TREE_NODES);
    if (!check.valid) {
      ctx.addIssue({
        code: 'custom',
        message: check.message || 'Struktur hierarki master kategori tidak valid.',
        path: check.path || [],
      });
    }
  });

export const syncPostBodySchema = z
  .object({
    expectedRevision: optionalNonNegativeInt,
    forceOverwrite: z.boolean().optional(),
    forceFullSync: z.boolean().optional(),
    allowLockedPeriodReset: z.boolean().optional(),
    dirtyDomains: z.array(trimmedString(64)).max(50).optional(),
    syncWindowSinceDate: z
      .string()
      .trim()
      .refine((v) => v === '' || DATE_YYYY_MM_DD_RE.test(v), {
        message: 'Parameter syncWindowSinceDate harus berformat YYYY-MM-DD.',
      })
      .nullable()
      .optional(),
    accounts: z.array(looseObjectRecord).max(500).optional(),
    transactions: z.array(looseObjectRecord).max(25_000).optional(),
    budgets: z.array(looseObjectRecord).max(500).optional(),
    debts: z.array(looseObjectRecord).max(500).optional(),
    investments: z.array(looseObjectRecord).max(1000).optional(),
    fixedAssets: z.array(looseObjectRecord).max(500).optional(),
    recurringTransactions: z.array(looseObjectRecord).max(500).optional(),
    savingsGoals: z.array(looseObjectRecord).max(500).optional(),
    emergencyConfig: looseObjectRecord.nullable().optional(),
    emergencyTransactions: z.array(looseObjectRecord).max(5000).optional(),
    journalEntries: z.array(looseObjectRecord).max(25_000).optional(),
    journalLines: z.array(looseObjectRecord).max(75_000).optional(),
    monthlyClosings: z.array(looseObjectRecord).max(500).optional(),
    sourceDocuments: z.array(looseObjectRecord).max(5000).optional(),
    auditPreparationItems: z.array(looseObjectRecord).max(2000).optional(),
    coaList: z.array(looseObjectRecord).max(1000).nullable().optional(),
    masterCategories: masterCategoriesSchema.nullable().optional(),
    kprPresets: z.array(looseObjectRecord).max(100).nullable().optional(),
    kprCoaMapping: looseObjectRecord.nullable().optional(),
    masterChangeLogs: z.array(looseObjectRecord).max(500).nullable().optional(),
    investmentGoals: z.array(looseObjectRecord).max(200).nullable().optional(),
    referenceCatalog: looseObjectRecord
      .refine((obj) => Object.keys(obj).length <= 50, {
        message: 'Jumlah kunci katalog referensi maksimal 50 entri.',
      })
      .nullable()
      .optional(),
    categorizationRules: z.array(categorizationRuleSchema).max(500).nullable().optional(),
    fxRates: fxRatesRecordSchema.nullable().optional(),
    uiMode: z.enum(['personal', 'advanced']).nullable().optional(),
    categoryMigrationVersion: z.number().int().min(0).max(1000).nullable().optional(),
    netWorthSnapshots: z.array(netWorthSnapshotSchema).max(1000).nullable().optional(),
    quickAddPresets: z.array(quickAddPresetSchema).max(200).nullable().optional(),
  })
  .passthrough();
