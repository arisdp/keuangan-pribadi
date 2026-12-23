import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SYNC_REVISION_POLL_THROTTLE_MS,
  evaluateRemoteRevisionCheck,
  shouldPollSyncRevision,
} from './syncRevisionGuard';

test('shouldPollSyncRevision enforces hydration, online status, in-flight state, and throttle interval', () => {
  const base = {
    nowMs: 100_000,
    lastCheckedAtMs: 0,
    isAuthenticated: true,
    isHydrated: true,
    isLoading: false,
    isSyncPaused: false,
    isSyncInFlight: false,
    isOnline: true,
  };

  assert.equal(shouldPollSyncRevision(base), true);
  assert.equal(shouldPollSyncRevision({ ...base, isAuthenticated: false }), false);
  assert.equal(shouldPollSyncRevision({ ...base, isHydrated: false }), false);
  assert.equal(shouldPollSyncRevision({ ...base, isLoading: true }), false);
  assert.equal(shouldPollSyncRevision({ ...base, isSyncPaused: true }), false);
  assert.equal(shouldPollSyncRevision({ ...base, isSyncInFlight: true }), false);
  assert.equal(shouldPollSyncRevision({ ...base, isOnline: false }), false);

  // Within throttle window -> skip
  assert.equal(
    shouldPollSyncRevision({
      ...base,
      lastCheckedAtMs: base.nowMs - (DEFAULT_SYNC_REVISION_POLL_THROTTLE_MS - 1000),
    }),
    false
  );

  // Past throttle window -> allow
  assert.equal(
    shouldPollSyncRevision({
      ...base,
      lastCheckedAtMs: base.nowMs - DEFAULT_SYNC_REVISION_POLL_THROTTLE_MS,
    }),
    true
  );
});

test('evaluateRemoteRevisionCheck distinguishes noop, silent_refresh, and conflict_warning cleanly', () => {
  // Equal or behind -> noop
  assert.equal(
    evaluateRemoteRevisionCheck({
      localRevision: 5,
      remoteRevision: 5,
      hasUnsavedLocalChanges: false,
      isSyncInFlight: false,
    }),
    'noop'
  );
  assert.equal(
    evaluateRemoteRevisionCheck({
      localRevision: 6,
      remoteRevision: 5,
      hasUnsavedLocalChanges: true,
      isSyncInFlight: false,
    }),
    'noop'
  );

  // Missing revision or write in flight -> noop
  assert.equal(
    evaluateRemoteRevisionCheck({
      localRevision: null,
      remoteRevision: 7,
      hasUnsavedLocalChanges: false,
      isSyncInFlight: false,
    }),
    'noop'
  );
  assert.equal(
    evaluateRemoteRevisionCheck({
      localRevision: 5,
      remoteRevision: 7,
      hasUnsavedLocalChanges: false,
      isSyncInFlight: true,
    }),
    'noop'
  );

  // Remote ahead + no unsaved local changes -> silent_refresh
  assert.equal(
    evaluateRemoteRevisionCheck({
      localRevision: 5,
      remoteRevision: 7,
      hasUnsavedLocalChanges: false,
      isSyncInFlight: false,
    }),
    'silent_refresh'
  );

  // Remote ahead + pending unsaved local edits -> proactive conflict_warning
  assert.equal(
    evaluateRemoteRevisionCheck({
      localRevision: 5,
      remoteRevision: 7,
      hasUnsavedLocalChanges: true,
      isSyncInFlight: false,
    }),
    'conflict_warning'
  );
});
