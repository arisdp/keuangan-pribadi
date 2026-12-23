/**
 * Pure coordination guard for proactive cross-device/multi-tab syncRevision checks
 * triggered on window focus or document visibility return.
 */

export const DEFAULT_SYNC_REVISION_POLL_THROTTLE_MS = 15_000;

export type RemoteRevisionDecision = 'noop' | 'silent_refresh' | 'conflict_warning';

export interface PollSyncRevisionGateParams {
  nowMs: number;
  lastCheckedAtMs: number;
  minIntervalMs?: number;
  isAuthenticated: boolean;
  isHydrated: boolean;
  isLoading: boolean;
  isSyncPaused: boolean;
  isSyncInFlight: boolean;
  isOnline?: boolean;
}

export function shouldPollSyncRevision(params: PollSyncRevisionGateParams): boolean {
  const minInterval = params.minIntervalMs ?? DEFAULT_SYNC_REVISION_POLL_THROTTLE_MS;
  if (!params.isAuthenticated || !params.isHydrated || params.isLoading) return false;
  if (params.isSyncPaused || params.isSyncInFlight) return false;
  if (params.isOnline === false) return false;
  if (params.lastCheckedAtMs > 0 && params.nowMs - params.lastCheckedAtMs < minInterval) {
    return false;
  }
  return true;
}

export interface EvaluateRemoteRevisionParams {
  localRevision: number | null;
  remoteRevision: number | null;
  hasUnsavedLocalChanges: boolean;
  isSyncInFlight: boolean;
}

export function evaluateRemoteRevisionCheck(
  params: EvaluateRemoteRevisionParams
): RemoteRevisionDecision {
  if (params.isSyncInFlight) return 'noop';
  if (
    params.localRevision === null ||
    params.remoteRevision === null ||
    !Number.isFinite(params.localRevision) ||
    !Number.isFinite(params.remoteRevision)
  ) {
    return 'noop';
  }
  if (params.remoteRevision <= params.localRevision) {
    return 'noop';
  }
  return params.hasUnsavedLocalChanges ? 'conflict_warning' : 'silent_refresh';
}
