import express from "express";

export const FALLBACK_FX_RATES: Record<string, number> = {
  IDR: 1,
  USD: 16250,
  SGD: 12100,
  EUR: 17600,
  AUD: 10650,
  JPY: 108,
  MYR: 3680,
};

let fxRatesCache: {
  rates: Record<string, number>;
  source: string;
  updatedAt: string;
  expiresAt: number;
} | null = null;

export const fxRouter = express.Router();

fxRouter.get("/fx-rates", async (_req, res) => {
  const now = Date.now();
  if (fxRatesCache && fxRatesCache.expiresAt > now) {
    return res.json({
      rates: fxRatesCache.rates,
      source: fxRatesCache.source,
      updatedAt: fxRatesCache.updatedAt,
      cached: true,
    });
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    const upstream = await fetch("https://open.er-api.com/v6/latest/IDR", {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    clearTimeout(timeout);

    if (upstream.ok) {
      const json: unknown = await upstream.json();
      const raw =
        json && typeof json === "object" && "rates" in json
          ? (json as { rates?: unknown }).rates
          : null;
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const rateMap = raw as Record<string, unknown>;
        const computed: Record<string, number> = { IDR: 1 };
        for (const code of ["USD", "SGD", "EUR", "AUD", "JPY", "MYR"]) {
          const perIdr = Number(rateMap[code]);
          if (Number.isFinite(perIdr) && perIdr > 0) {
            computed[code] = Math.round((1 / perIdr) * 100) / 100;
          } else {
            computed[code] = FALLBACK_FX_RATES[code];
          }
        }
        fxRatesCache = {
          rates: computed,
          source: "open.er-api.com",
          updatedAt: new Date().toISOString(),
          expiresAt: now + 30 * 60 * 1000,
        };
        return res.json({
          rates: computed,
          source: fxRatesCache.source,
          updatedAt: fxRatesCache.updatedAt,
          cached: false,
        });
      }
    }
  } catch {
    // Fall through to local reference rates when external FX API is unreachable
  }

  return res.json({
    rates: FALLBACK_FX_RATES,
    source: "referensi-lokal",
    updatedAt: new Date().toISOString(),
    cached: false,
  });
});
