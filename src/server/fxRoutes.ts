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

const TROY_OUNCE_TO_GRAMS = 31.1034768;
const FALLBACK_GOLD_BUY_IDR = 1_750_000;
const FALLBACK_GOLD_BUYBACK_IDR = 1_610_000;

let goldPriceCache: {
  buyPricePerGramIDR: number;
  buybackPricePerGramIDR: number;
  source: string;
  updatedAt: string;
  expiresAt: number;
} | null = null;

fxRouter.get("/gold-price", async (_req, res) => {
  const now = Date.now();
  if (goldPriceCache && goldPriceCache.expiresAt > now) {
    return res.json({
      buyPricePerGramIDR: goldPriceCache.buyPricePerGramIDR,
      buybackPricePerGramIDR: goldPriceCache.buybackPricePerGramIDR,
      source: goldPriceCache.source,
      updatedAt: goldPriceCache.updatedAt,
      cached: true,
    });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const resp = await fetch("https://api.gold-api.com/price/XAU", {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (resp.ok) {
      const json: unknown = await resp.json();
      const usdPerOz =
        json && typeof json === "object" && "price" in json
          ? Number((json as { price?: unknown }).price)
          : 0;
      const usdToIdr = fxRatesCache?.rates?.USD || FALLBACK_FX_RATES.USD;

      if (Number.isFinite(usdPerOz) && usdPerOz > 500) {
        const spotIdrPerGram = (usdPerOz * usdToIdr) / TROY_OUNCE_TO_GRAMS;
        // Retail gold bar (Antam/UBS) typically trades ~4% above spot, buyback ~5% below retail
        const buyPricePerGramIDR = Math.round((spotIdrPerGram * 1.04) / 1000) * 1000;
        const buybackPricePerGramIDR = Math.round((buyPricePerGramIDR * 0.92) / 1000) * 1000;
        goldPriceCache = {
          buyPricePerGramIDR,
          buybackPricePerGramIDR,
          source: "gold-api.com (spot XAU)",
          updatedAt: new Date().toISOString(),
          expiresAt: now + 6 * 60 * 60 * 1000,
        };
        return res.json({
          buyPricePerGramIDR,
          buybackPricePerGramIDR,
          source: goldPriceCache.source,
          updatedAt: goldPriceCache.updatedAt,
          cached: false,
        });
      }
    }
  } catch {
    // Fall through to safe local reference when upstream gold API is unavailable
  }

  return res.json({
    buyPricePerGramIDR: FALLBACK_GOLD_BUY_IDR,
    buybackPricePerGramIDR: FALLBACK_GOLD_BUYBACK_IDR,
    source: "referensi-lokal",
    updatedAt: new Date().toISOString(),
    cached: false,
  });
});
