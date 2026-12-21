import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LoginScreen } from './layout/LoginScreen';
import { ErrorBoundary } from './layout/ErrorBoundary';
import { TransactionServerPaginationBar } from './transactions/TransactionServerPaginationBar';

test('UI Render: LoginScreen renders brand header, credential inputs, and submit action cleanly', () => {
  const html = renderToStaticMarkup(
    React.createElement(LoginScreen, {
      onLoginSuccess: () => {},
    })
  );

  assert.ok(html.includes('Nusantara Wealth'), 'Expected brand name in LoginScreen markup');
  assert.ok(html.includes('type="password"'), 'Expected password input field');
  assert.ok(html.includes('type="submit"'), 'Expected submit button in LoginScreen form');
  assert.ok(
    html.includes('Masuk') || html.includes('Daftar'),
    'Expected Indonesian authentication action labels'
  );
});

test('UI Render: ErrorBoundary renders healthy children and derives safe recovery state on crash', () => {
  const healthyHtml = renderToStaticMarkup(
    React.createElement(ErrorBoundary, {
      fallbackTitle: 'Gagal Memuat Tab Transaksi',
      children: React.createElement('section', { id: 'ok-tab' }, 'Konten Aman'),
    })
  );
  assert.ok(healthyHtml.includes('Konten Aman'));
  assert.equal(healthyHtml.includes('Muat Ulang Bagian Ini'), false);

  const crashError = new Error('Simulasi crash tab');
  const nextState = ErrorBoundary.getDerivedStateFromError(crashError);
  assert.equal(nextState.hasError, true);
  assert.equal(nextState.error, crashError);

  // Verify fallback render output directly via component instance render()
  const boundaryInstance = new ErrorBoundary({
    fallbackTitle: 'Gagal Memuat Tab Transaksi',
    children: React.createElement('div', null, 'Hidden'),
  });
  boundaryInstance.state = nextState;
  const fallbackHtml = renderToStaticMarkup(boundaryInstance.render() as React.ReactElement);
  assert.ok(fallbackHtml.includes('Gagal Memuat Tab Transaksi'));
  assert.ok(fallbackHtml.includes('Simulasi crash tab'));
  assert.ok(fallbackHtml.includes('Muat Ulang Bagian Ini'));
});

test('UI Render: TransactionServerPaginationBar renders local and server pagination modes accurately', () => {
  const localHtml = renderToStaticMarkup(
    React.createElement(TransactionServerPaginationBar, {
      localCount: 42,
      isServerMode: false,
      loading: false,
      error: null,
      pagination: {
        page: 1,
        limit: 50,
        total: 42,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
      },
      currentFilters: {},
      onLoadPage: async () => {},
      onExitServerMode: () => {},
    })
  );
  assert.ok(localHtml.includes('Mode Lokal (42 transaksi termuat)'));
  assert.ok(localHtml.includes('Muat Paginasi Server'));
  assert.equal(localHtml.includes('Kembali Lokal'), false);

  const serverHtml = renderToStaticMarkup(
    React.createElement(TransactionServerPaginationBar, {
      localCount: 42,
      isServerMode: true,
      loading: false,
      error: null,
      pagination: {
        page: 2,
        limit: 50,
        total: 240,
        totalPages: 5,
        hasNext: true,
        hasPrev: true,
      },
      currentFilters: { type: 'expense' },
      onLoadPage: async () => {},
      onExitServerMode: () => {},
    })
  );
  assert.ok(serverHtml.includes('Mode Server: Halaman 2/5 (240 transaksi)'));
  assert.ok(serverHtml.includes('Sebelumnya'));
  assert.ok(serverHtml.includes('Berikutnya'));
  assert.ok(serverHtml.includes('Kembali Lokal'));
  assert.ok(serverHtml.includes('Segarkan Halaman Server'));
});

test('PWA Service Worker: enforces v7 cache bump and Network-First HTML navigation strategy', () => {
  const swPath = path.resolve(process.cwd(), 'public', 'sw.js');
  const swSource = fs.readFileSync(swPath, 'utf-8');

  assert.ok(
    swSource.includes("CACHE_NAME = 'nusantara-wealth-v7'"),
    'Expected Service Worker cache bumped to nusantara-wealth-v7'
  );
  assert.ok(
    swSource.includes("event.request.mode === 'navigate'"),
    'Expected explicit navigation handling in Service Worker'
  );
  const navBlockIdx = swSource.indexOf("event.request.mode === 'navigate'");
  const navSnippet = swSource.slice(navBlockIdx, navBlockIdx + 700);
  const fetchIdx = navSnippet.indexOf('fetch(event.request)');
  const cacheMatchIdx = navSnippet.indexOf('caches.match');
  assert.ok(
    fetchIdx > -1 && cacheMatchIdx > -1 && fetchIdx < cacheMatchIdx,
    'Expected Network-First strategy (fetch before cache fallback) for HTML navigation'
  );
});
