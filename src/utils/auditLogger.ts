import { filterSensitiveLogText, filterSensitiveLogValue, logger } from './logger';

export type AuditDomain =
  | 'auth'
  | 'sync'
  | 'transaction'
  | 'account'
  | 'budget'
  | 'debt'
  | 'investment'
  | 'fixed_asset'
  | 'emergency_fund'
  | 'master_data'
  | 'closing_audit'
  | 'backup_reset'
  | 'navigation';

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  domain: AuditDomain;
  action: string;
  severity: AuditSeverity;
  summary: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}

export interface RecordAuditEventInput {
  domain: AuditDomain;
  action: string;
  summary: string;
  severity?: AuditSeverity;
  userId?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}

export interface AuditQueryFilter {
  userId?: string;
  domain?: AuditDomain | 'all';
  severity?: AuditSeverity | 'all';
  search?: string;
}

export interface AuditSummaryStats {
  total: number;
  bySeverity: Record<AuditSeverity, number>;
  byDomain: Partial<Record<AuditDomain, number>>;
}

export const MAX_AUDIT_EVENTS = 300;

export const AUDIT_DOMAIN_LABELS: Record<AuditDomain, string> = {
  auth: 'Autentikasi & Sesi',
  sync: 'Sinkronisasi PostgreSQL',
  transaction: 'Jurnal Transaksi',
  account: 'Akun & Rekening',
  budget: 'Rencana Anggaran',
  debt: 'Utang & KPR',
  investment: 'Investasi & Portofolio',
  fixed_asset: 'Aset Tetap',
  emergency_fund: 'Dana Darurat',
  master_data: 'Master Data & COA',
  closing_audit: 'Tutup Buku & Audit',
  backup_reset: 'Backup, Restore & Reset',
  navigation: 'Aktivitas Navigasi',
};

let activeAuditUserId: string | null = null;
let auditEventsBuffer: AuditLogEntry[] = [];
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Never allow subscriber errors to break core financial state updates
    }
  });
}

function generateAuditId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `audit-${crypto.randomUUID()}`;
  }
  return `audit-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeMetadata(metadata?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!metadata || typeof metadata !== 'object') return undefined;
  const sanitized = filterSensitiveLogValue(metadata);
  if (sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)) {
    return sanitized as Record<string, unknown>;
  }
  return undefined;
}

export function setAuditActiveUser(userId: string | null): void {
  activeAuditUserId = userId ? String(userId).trim() || null : null;
}

export function getAuditActiveUser(): string | null {
  return activeAuditUserId;
}

export function recordAuditEvent(input: RecordAuditEventInput): AuditLogEntry {
  const resolvedUserId =
    (input.userId ? String(input.userId).trim() : '') || activeAuditUserId || 'anonymous';
  const severity: AuditSeverity = input.severity ?? 'info';
  const safeAction = filterSensitiveLogText(String(input.action || 'unknown.action').trim());
  const safeSummary = filterSensitiveLogText(String(input.summary || '').trim());
  const safeEntityId = input.entityId
    ? filterSensitiveLogText(String(input.entityId).trim())
    : undefined;
  const safeMetadata = sanitizeMetadata(input.metadata);

  const entry: AuditLogEntry = {
    id: generateAuditId(),
    timestamp: new Date().toISOString(),
    userId: resolvedUserId,
    domain: input.domain,
    action: safeAction,
    severity,
    summary: safeSummary,
    ...(safeEntityId ? { entityId: safeEntityId } : {}),
    ...(safeMetadata ? { metadata: safeMetadata } : {}),
  };

  auditEventsBuffer = [entry, ...auditEventsBuffer].slice(0, MAX_AUDIT_EVENTS);

  if (severity === 'critical') {
    logger.warn(`[AUDIT:${entry.domain}] ${entry.action} — ${entry.summary}`, entry.metadata ?? {});
  } else {
    logger.debug(`[AUDIT:${entry.domain}] ${entry.action} — ${entry.summary}`, entry.metadata ?? {});
  }

  notifyListeners();
  return entry;
}

export function getAuditEvents(filter: AuditQueryFilter = {}): AuditLogEntry[] {
  const normalizedSearch = filter.search ? filter.search.trim().toLowerCase() : '';

  return auditEventsBuffer.filter((entry) => {
    if (filter.userId && entry.userId !== filter.userId) return false;
    if (filter.domain && filter.domain !== 'all' && entry.domain !== filter.domain) return false;
    if (filter.severity && filter.severity !== 'all' && entry.severity !== filter.severity) {
      return false;
    }
    if (normalizedSearch) {
      const metadataStr = entry.metadata ? JSON.stringify(entry.metadata).toLowerCase() : '';
      const haystack = `${entry.action} ${entry.summary} ${entry.domain} ${entry.entityId || ''} ${metadataStr}`.toLowerCase();
      if (!haystack.includes(normalizedSearch)) return false;
    }
    return true;
  });
}

export function getAuditSummaryStats(userId?: string): AuditSummaryStats {
  const scoped = userId ? auditEventsBuffer.filter((e) => e.userId === userId) : auditEventsBuffer;
  const bySeverity: Record<AuditSeverity, number> = {
    info: 0,
    warning: 0,
    critical: 0,
  };
  const byDomain: Partial<Record<AuditDomain, number>> = {};

  for (const entry of scoped) {
    bySeverity[entry.severity] = (bySeverity[entry.severity] || 0) + 1;
    byDomain[entry.domain] = (byDomain[entry.domain] || 0) + 1;
  }

  return {
    total: scoped.length,
    bySeverity,
    byDomain,
  };
}

export function clearAuditEvents(userId?: string): void {
  if (userId) {
    auditEventsBuffer = auditEventsBuffer.filter((entry) => entry.userId !== userId);
  } else {
    auditEventsBuffer = [];
  }
  notifyListeners();
}

export function subscribeAuditEvents(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function escapeAuditCsvCell(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  // Neutralize spreadsheet formula injection characters (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function exportAuditEventsToJson(events: AuditLogEntry[]): string {
  return JSON.stringify(
    {
      app: 'NusantaraWealth',
      schemaVersion: '1.0',
      exportedAt: new Date().toISOString(),
      count: events.length,
      events,
    },
    null,
    2
  );
}

export function exportAuditEventsToCsv(events: AuditLogEntry[]): string {
  const headers = [
    'Timestamp',
    'Severity',
    'Domain',
    'Action',
    'Summary',
    'Entity ID',
    'User ID',
    'Metadata',
  ];

  const rows = events.map((entry) =>
    [
      entry.timestamp,
      entry.severity,
      entry.domain,
      entry.action,
      entry.summary,
      entry.entityId || '',
      entry.userId,
      entry.metadata ? JSON.stringify(entry.metadata) : '',
    ]
      .map(escapeAuditCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
