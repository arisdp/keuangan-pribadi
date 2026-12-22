export interface MasterChangeLog {
  id: string;
  timestamp: string;
  targetType: 'Account' | 'Category' | 'KPR' | 'System';
  targetName: string;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'RECONCILE' | 'SYNC';
  details: string;
  updatedBy: string;
}

const masterChangeLogListeners = new Set<() => void>();
let memoryMasterChangeLogs: MasterChangeLog[] = [];

const notifyMasterChangeLogListeners = (): void => {
  masterChangeLogListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber errors cleanly
    }
  });
};

export const subscribeMasterChangeLogs = (listener: () => void): (() => void) => {
  masterChangeLogListeners.add(listener);
  return () => {
    masterChangeLogListeners.delete(listener);
  };
};

export const getMasterChangeLogs = (): MasterChangeLog[] => {
  return Array.isArray(memoryMasterChangeLogs) ? memoryMasterChangeLogs : [];
};

export const hydrateMasterChangeLogs = (
  changeLogs?: MasterChangeLog[] | null,
  notify = false
): void => {
  memoryMasterChangeLogs = Array.isArray(changeLogs) ? changeLogs.slice(0, 100) : [];
  if (notify) {
    notifyMasterChangeLogListeners();
  }
};

export const addMasterChangeLog = (
  targetType: MasterChangeLog['targetType'],
  targetName: string,
  action: MasterChangeLog['action'],
  details: string,
  updatedBy = 'Pengguna'
): MasterChangeLog[] => {
  const logs = getMasterChangeLogs();
  const newLog: MasterChangeLog = {
    id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: new Date().toLocaleString('id-ID'),
    targetType,
    targetName,
    action,
    details,
    updatedBy,
  };
  const updatedLogs = [newLog, ...logs].slice(0, 100);
  memoryMasterChangeLogs = updatedLogs;
  notifyMasterChangeLogListeners();
  return updatedLogs;
};

export const clearMasterChangeLogs = (): void => {
  memoryMasterChangeLogs = [];
  notifyMasterChangeLogListeners();
};
