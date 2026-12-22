import { useEffect, useState } from 'react';
import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  saveStoredCategories,
} from '../categoryHierarchy';
import {
  AccountCOA,
  DEFAULT_COA_LIST,
  getMasterChangeLogs,
  getStoredCoaList,
  MasterChangeLog,
  subscribeMasterConfigUpdates,
} from '../coaUtils';
import type {
  AppUiMode,
  AuditPreparationItem,
  CategorizationRule,
  InvestmentGoal,
  KprCoaMappingConfig,
  KprPreset,
  MonthlyClosingStatement,
  SourceDocumentRecord,
} from '../types';
import { CURRENT_CATEGORY_MIGRATION_VERSION } from '../utils/categoryMigrationEngine';
import { DEFAULT_FX_RATES_TO_IDR, normalizeFxRates } from '../utils/currencyFxEngine';
import {
  DEFAULT_KPR_COA_MAPPING,
  DEFAULT_KPR_PRESETS,
  saveStoredKprCoaMapping,
  saveStoredKprPresets,
} from '../utils/kprPresets';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  MasterReferenceCatalog,
} from '../utils/masterReferenceCatalog';
import {
  hydrateOfflineQueueFromIndexedDb,
  loadOfflineTransactionQueue,
} from '../utils/offlineQueueEngine';
import type { NetWorthSnapshot } from '../utils/portfolioValuationEngine';
import type { QuickAddTemplate } from '../utils/quickAddEngine';
import { DEFAULT_STARTER_CATEGORIZATION_RULES } from '../utils/smartWorkflowEngine';

/**
 * Consolidates master data, user preferences, synced snapshots/presets, and
 * closing/audit document registers extracted from App.tsx.
 */
export function useMasterConfigState(username?: string) {
  const [masterCategories, setMasterCategories] = useState<CategoryNode[]>(
    DEFAULT_CATEGORY_HIERARCHY
  );
  const [coaList, setCoaList] = useState<AccountCOA[]>(() => [...DEFAULT_COA_LIST]);
  const [masterChangeLogs, setMasterChangeLogs] = useState<MasterChangeLog[]>([]);
  const [kprPresets, setKprPresets] = useState<KprPreset[]>(DEFAULT_KPR_PRESETS);
  const [kprCoaMapping, setKprCoaMapping] = useState<KprCoaMappingConfig>(
    DEFAULT_KPR_COA_MAPPING
  );
  const [investmentGoals, setInvestmentGoals] = useState<InvestmentGoal[]>([]);
  const [referenceCatalog, setReferenceCatalog] = useState<MasterReferenceCatalog>(
    DEFAULT_MASTER_REFERENCE_CATALOG
  );
  const [monthlyClosings, setMonthlyClosings] = useState<MonthlyClosingStatement[]>([]);
  const [sourceDocuments, setSourceDocuments] = useState<SourceDocumentRecord[]>([]);
  const [auditPreparationItems, setAuditPreparationItems] = useState<AuditPreparationItem[]>([]);
  const [categorizationRules, setCategorizationRules] = useState<CategorizationRule[]>(
    DEFAULT_STARTER_CATEGORIZATION_RULES
  );
  const [fxRates, setFxRates] = useState<Record<string, number>>(DEFAULT_FX_RATES_TO_IDR);
  const [uiMode, setUiMode] = useState<AppUiMode>('personal');
  const [categoryMigrationVersion, setCategoryMigrationVersion] = useState<number>(
    CURRENT_CATEGORY_MIGRATION_VERSION
  );
  const [netWorthSnapshots, setNetWorthSnapshots] = useState<NetWorthSnapshot[]>([]);
  const [quickAddPresets, setQuickAddPresets] = useState<QuickAddTemplate[]>([]);
  const [offlinePendingCount, setOfflinePendingCount] = useState<number>(0);

  // Hydrate lightweight browser preferences before authoritative PostgreSQL sync completes
  useEffect(() => {
    if (!username) return;
    try {
      const savedRules = window.localStorage.getItem(`fin_auto_rules_${username}`);
      if (savedRules) {
        const parsed = JSON.parse(savedRules);
        if (Array.isArray(parsed)) setCategorizationRules(parsed);
      }
      const savedFx = window.localStorage.getItem(`fin_fx_rates_${username}`);
      if (savedFx) {
        const parsedFx = JSON.parse(savedFx);
        if (parsedFx && typeof parsedFx === 'object') {
          setFxRates(normalizeFxRates(parsedFx));
        }
      }
      const savedUiMode = window.localStorage.getItem(`fin_ui_mode_${username}`);
      if (savedUiMode === 'personal' || savedUiMode === 'advanced') {
        setUiMode(savedUiMode);
      }
      setOfflinePendingCount(loadOfflineTransactionQueue(username).length);
      void hydrateOfflineQueueFromIndexedDb(username).then((items) => {
        setOfflinePendingCount(items.length);
      });
    } catch {
      // Ignore localStorage restrictions cleanly
    }
  }, [username]);

  useEffect(() => {
    saveStoredCategories(masterCategories);
  }, [masterCategories]);

  useEffect(() => {
    saveStoredKprPresets(kprPresets);
  }, [kprPresets]);

  useEffect(() => {
    saveStoredKprCoaMapping(kprCoaMapping);
  }, [kprCoaMapping]);

  useEffect(() => {
    const unsubscribe = subscribeMasterConfigUpdates(() => {
      const latestCoas = getStoredCoaList();
      setCoaList((prev) =>
        JSON.stringify(prev) === JSON.stringify(latestCoas) ? prev : latestCoas
      );
      const latestLogs = getMasterChangeLogs();
      setMasterChangeLogs((prev) =>
        JSON.stringify(prev) === JSON.stringify(latestLogs) ? prev : latestLogs
      );
    });
    return unsubscribe;
  }, []);

  return {
    masterCategories,
    setMasterCategories,
    coaList,
    setCoaList,
    masterChangeLogs,
    setMasterChangeLogs,
    kprPresets,
    setKprPresets,
    kprCoaMapping,
    setKprCoaMapping,
    investmentGoals,
    setInvestmentGoals,
    referenceCatalog,
    setReferenceCatalog,
    monthlyClosings,
    setMonthlyClosings,
    sourceDocuments,
    setSourceDocuments,
    auditPreparationItems,
    setAuditPreparationItems,
    categorizationRules,
    setCategorizationRules,
    fxRates,
    setFxRates,
    uiMode,
    setUiMode,
    categoryMigrationVersion,
    setCategoryMigrationVersion,
    netWorthSnapshots,
    setNetWorthSnapshots,
    quickAddPresets,
    setQuickAddPresets,
    offlinePendingCount,
    setOfflinePendingCount,
  };
}
