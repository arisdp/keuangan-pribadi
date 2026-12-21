import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import { fxRouter } from './fxRoutes';

async function listenEphemeral(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

test('Express fxRouter serves /api/fx-rates and /api/gold-price with valid numeric IDR payloads', async () => {
  const app = express();
  app.use('/api', fxRouter);
  const { server, baseUrl } = await listenEphemeral(app);

  try {
    const fxRes = await fetch(`${baseUrl}/api/fx-rates`);
    assert.equal(fxRes.status, 200);
    const fxJson = (await fxRes.json()) as { rates?: Record<string, number>; source?: string };
    assert.equal(fxJson.rates?.IDR, 1);
    assert.ok(Number(fxJson.rates?.USD) > 5000);
    assert.ok(typeof fxJson.source === 'string' && fxJson.source.length > 0);

    const goldRes = await fetch(`${baseUrl}/api/gold-price`);
    assert.equal(goldRes.status, 200);
    const goldJson = (await goldRes.json()) as {
      buyPricePerGramIDR?: number;
      buybackPricePerGramIDR?: number;
      source?: string;
    };
    assert.ok(Number(goldJson.buyPricePerGramIDR) > 500_000);
    assert.ok(Number(goldJson.buybackPricePerGramIDR) > 400_000);
    assert.ok(Number(goldJson.buyPricePerGramIDR) >= Number(goldJson.buybackPricePerGramIDR));
    assert.ok(typeof goldJson.source === 'string' && goldJson.source.length > 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
