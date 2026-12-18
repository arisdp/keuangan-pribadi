import express from "express";
import http from "http";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import dotenv from "dotenv";
import { apiRouter, ensureTablesExist } from "./src/server/api";
import { formatSafeServerError } from "./src/utils/dbLogger";
import {
  createSlidingWindowRateLimiter,
  extractSessionFromRequest,
  getClientIp,
  isCsrfRequestValid,
} from "./src/server/security";
import {
  classifyDebtMarketBucket,
  DEFAULT_REFI_FEE_PCT_BY_BUCKET,
  extractJsonObjectFromGroundedText,
  MARKET_BUCKET_LABELS,
  RefinancingMarketBucket,
} from "./src/utils/debtRefinancing";
import {
  getOperatingExpenseDetail,
  normalizeLedgerDateYYYYMMDD,
  toLocalYYYYMMDD,
} from "./src/utils/accountingEngine";
import { getInvestmentEffectiveMarketValue } from "./src/utils/goldPricing";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (process.env.NODE_ENV === "production") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'self'"
      );
    }
    next();
  });

  app.use(express.json({ limit: "5mb" }));

  // Mount API router
  app.use("/api/db", apiRouter);

  // S4 Hardening: Protect all AI /api/* endpoints (except public health & /api/db routes) with session auth & rate limit
  const aiRateLimiter = createSlidingWindowRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 60,
  });
  app.use("/api", (req, res, next) => {
    if (
      req.path === "/health" ||
      req.path.startsWith("/db/") ||
      req.path === "/db"
    ) {
      return next();
    }
    if (!isCsrfRequestValid(req)) {
      return res.status(403).json({
        error: "Permintaan lintas-asal tidak diizinkan.",
        code: "CSRF_CHECK_FAILED",
      });
    }
    const session = extractSessionFromRequest(req);
    if (!session) {
      return res.status(401).json({
        error: "Sesi login diperlukan untuk menggunakan layanan analisis AI.",
        code: "AUTH_SESSION_REQUIRED",
      });
    }
    const decision = aiRateLimiter.check(`ai:${session.userId}:${getClientIp(req)}`);
    if (!decision.allowed) {
      res.setHeader("Retry-After", String(decision.retryAfterSeconds));
      return res.status(429).json({
        error: "Batas permintaan AI sementara tercapai. Silakan coba lagi beberapa menit lagi.",
        retryAfterSeconds: decision.retryAfterSeconds,
      });
    }
    (req as any).userId = session.userId;
    return next();
  });

  // Auto-synchronize PostgreSQL schema and missing columns on server startup
  ensureTablesExist().catch(err => {
    console.error('[Database Migration Startup Error]:', formatSafeServerError(err));
  });

  // API Route - Health Check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // API Route - Live Valas FX Rates (IDR base, 30-min cache + graceful fallback)
  let fxRatesCache: { rates: Record<string, number>; source: string; updatedAt: string; expiresAt: number } | null = null;
  const FALLBACK_FX_RATES: Record<string, number> = {
    IDR: 1,
    USD: 16250,
    SGD: 12100,
    EUR: 17600,
    AUD: 10650,
    JPY: 108,
    MYR: 3680,
  };
  app.get("/api/fx-rates", async (_req, res) => {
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
        const json: any = await upstream.json();
        const raw = json?.rates;
        if (raw && typeof raw === "object") {
          const computed: Record<string, number> = { IDR: 1 };
          for (const code of ["USD", "SGD", "EUR", "AUD", "JPY", "MYR"]) {
            const perIdr = Number(raw[code]);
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
      // Fall through to safe reference rates
    }
    return res.json({
      rates: FALLBACK_FX_RATES,
      source: "referensi-lokal",
      updatedAt: new Date().toISOString(),
      cached: false,
    });
  });

  function getGeminiErrorStatus(error: any): number {
    const rawStatus = Number(error?.status ?? error?.code ?? 0);
    if (Number.isFinite(rawStatus) && rawStatus >= 400 && rawStatus < 600) {
      return rawStatus;
    }
    const msg = String(error?.message || "").toLowerCase();
    if (msg.includes("503") || msg.includes("unavailable") || msg.includes("overloaded")) return 503;
    if (msg.includes("429") || msg.includes("resource_exhausted") || msg.includes("quota")) return 429;
    if (msg.includes("403") || msg.includes("permission_denied")) return 403;
    if (msg.includes("api_key_invalid")) return 400;
    return 500;
  }

  function isTransientGeminiError(error: any): boolean {
    const status = getGeminiErrorStatus(error);
    if ([429, 500, 502, 503, 504].includes(status)) return true;
    const msg = String(error?.message || "").toLowerCase();
    return (
      msg.includes("unavailable") ||
      msg.includes("overloaded") ||
      msg.includes("high demand") ||
      msg.includes("timeout") ||
      msg.includes("econnreset") ||
      msg.includes("fetch failed")
    );
  }

  async function generateContentWithRetry(
    ai: GoogleGenAI,
    request: Parameters<GoogleGenAI["models"]["generateContent"]>[0],
    options?: { maxRetries?: number; baseDelayMs?: number; fallbackModel?: string }
  ) {
    const maxRetries = options?.maxRetries ?? 2;
    const baseDelayMs = options?.baseDelayMs ?? 600;
    const fallbackModel =
      options?.fallbackModel !== undefined
        ? options.fallbackModel
        : request.model !== "gemini-3.5-flash-lite"
          ? "gemini-3.5-flash-lite"
          : undefined;

    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await ai.models.generateContent(request);
      } catch (err: any) {
        lastError = err;
        if (!isTransientGeminiError(err) || attempt === maxRetries) {
          break;
        }
        const jitter = Math.floor(Math.random() * 250);
        const delayMs = baseDelayMs * Math.pow(2, attempt) + jitter;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    if (
      fallbackModel &&
      fallbackModel !== request.model &&
      isTransientGeminiError(lastError)
    ) {
      try {
        const fallbackConfig = request.config ? { ...request.config } : undefined;
        if (fallbackConfig && "thinkingConfig" in fallbackConfig) {
          delete (fallbackConfig as any).thinkingConfig;
        }
        return await ai.models.generateContent({
          ...request,
          model: fallbackModel,
          ...(fallbackConfig ? { config: fallbackConfig } : {}),
        });
      } catch (fallbackErr) {
        lastError = fallbackErr;
      }
    }

    throw lastError;
  }

  function handleGeminiRouteError(
    res: express.Response,
    label: string,
    error: any,
    defaultMessage: string,
    options?: { includeCode?: boolean; fallbackStatus?: number }
  ) {
    const detectedStatus = getGeminiErrorStatus(error);
    const status =
      detectedStatus >= 400 && detectedStatus < 600
        ? detectedStatus
        : options?.fallbackStatus ?? 500;
    const safeErr = formatSafeServerError(error);

    if (status === 503 || status === 429) {
      console.log(`[${label}] Upstream transient HTTP ${status}:`, safeErr);
    } else {
      console.error(`[${label} Error]:`, safeErr);
    }

    let message = defaultMessage;
    let code = "GEMINI_UPSTREAM_ERROR";
    if (status === 503) {
      message =
        "Layanan AI Gemini sedang padat sementara (HTTP 503). Silakan klik Coba Lagi beberapa saat lagi.";
      code = "GEMINI_UNAVAILABLE";
    } else if (status === 429) {
      message =
        "Batas permintaan layanan AI Gemini sementara tercapai (HTTP 429). Silakan coba lagi sebentar lagi.";
      code = "GEMINI_RATE_LIMITED";
    } else if (status === 403 || status === 400) {
      const rawMsg = String(error?.message || "").toLowerCase();
      if (rawMsg.includes("api_key") || rawMsg.includes("permission_denied")) {
        message =
          "Kunci API Gemini tidak valid atau belum memiliki izin. Periksa GEMINI_API_KEY di Settings > Secrets.";
        code = "GEMINI_API_KEY_INVALID";
      }
    }

    return res.status(status).json(
      options?.includeCode ? { error: message, code } : { error: message }
    );
  }

  // Helper fallback generators when Gemini API key is missing or quota/rate-limit error occurs
  function generateFallbackWeeklyInsights(transactions: any[], _budgets: any[], _debts: any[]) {
    const todayStr = toLocalYYYYMMDD();
    const startDt = new Date();
    startDt.setDate(startDt.getDate() - 6);
    const weekStartStr = toLocalYYYYMMDD(startDt);

    const recentExpenseEntries = (transactions || [])
      .map((t: any) => {
        const dStr = normalizeLedgerDateYYYYMMDD(t?.date);
        if (!dStr || dStr < weekStartStr || dStr > todayStr) return null;
        const detail = getOperatingExpenseDetail(t);
        if (!detail || detail.amount <= 0) return null;
        return { raw: t, amount: detail.amount, category: detail.category };
      })
      .filter(Boolean) as Array<{ raw: any; amount: number; category: string }>;

    const totalExpense = recentExpenseEntries.reduce((acc, item) => acc + item.amount, 0);
    const unusual = recentExpenseEntries
      .filter((item) => item.amount >= 300000)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3)
      .map((item) => ({
        category: item.category || 'Pengeluaran',
        amount: item.amount,
        reason: `Transaksi ${item.raw?.description || item.category} sebesar Rp ${item.amount.toLocaleString('id-ID')} tergolong signifikan pekan ini.`
      }));

    return {
      weeklyTrendScore: totalExpense > 2000000 ? "Perlu Waspada" : "Disiplin & Hemat",
      headline: totalExpense > 2000000
        ? "Pengeluaran Pekan Ini Cukup Tinggi, Tetap Jaga Alokasi Tabungan"
        : "Pengeluaran Mingguan Terkendali Sesuai Rencana",
      summary: `Dalam 7 hari terakhir, tercatat ${recentExpenseEntries.length} transaksi pengeluaran operasional dengan total nominal sekitar Rp ${totalExpense.toLocaleString('id-ID')}.`,
      unusualExpenses: unusual,
      savingsOpportunities: [
        {
          title: "Optimasi Pengeluaran Harian & Kuliner",
          impact: "Potensi Hemat Rp 100.000 - Rp 250.000 / minggu",
          description: "Meninjau kembali langganan dan pengeluaran makan luar secara berkala dapat menghemat alokasi dana mingguan."
        }
      ],
      isFallback: true
    };
  }

  function generateFallbackFinancialAnalysis(transactions: any[], budgets: any[], debts: any[], _emergencyFund: any, _investments: any[]) {
    const txList = transactions || [];
    const totalExpense = txList.reduce((sum: number, t: any) => {
      const detail = getOperatingExpenseDetail(t);
      return detail ? sum + detail.amount : sum;
    }, 0);

    return {
      summary: `Analisis Kesehatan Keuangan: Terdeteksi total ${txList.length} transaksi dengan total pengeluaran Rp ${totalExpense.toLocaleString('id-ID')}. Kondisi keuangan relatif stabil.`,
      analysis: (budgets && budgets.length > 0 ? budgets : [{ category: 'Umum', limitAmount: 1000000 }]).slice(0, 5).map((b: any) => ({
        category: b.category || 'Kategori',
        percentageOfTotal: totalExpense > 0 ? Math.min(100, Math.round(((Number(b.limitAmount) || 0) / (totalExpense || 1)) * 100)) : 10,
        status: "Aman",
        insight: `Anggaran kategori ${b.category} diset sebesar Rp ${Number(b.limitAmount || 0).toLocaleString('id-ID')}. Pertahankan kedisiplinan pencatatan.`
      })),
      budgetSuggestions: (budgets || []).slice(0, 3).map((b: any) => ({
        category: b.category,
        currentBudget: Number(b.limitAmount) || 0,
        recommendedBudget: Math.round((Number(b.limitAmount) || 0) * 0.95),
        reason: "Penyesuaian efisiensi 5% untuk meningkatkan porsi tabungan dan investasi bulanan."
      })),
      debtAdvice: (debts && debts.length > 0)
        ? `Terdapat ${debts.length} catatan utang. Prioritaskan metode Avalanche (bunga tertinggi) atau Snowball (nominal terkecil) untuk mempercepat pelunasan.`
        : "Tidak ada beban utang aktif. Pertahankan kondisi ini dan prioritaskan alokasi dana ke tabungan darurat dan investasi.",
      emergencyFundAdvice: "Pastikan dana darurat terkumpul minimal 3-6 kali pengeluaran bulanan di instrumen likuid seperti reksa dana pasar uang atau deposito.",
      investmentAdvice: "Diversifikasikan aset Anda ke instrumen berisiko rendah-menengah untuk menjaga pertumbuhan nilai kekayaan di atas tingkat inflasi.",
      disciplineTips: [
        "Terapkan aturan jeda 24 jam sebelum melakukan pembelian barang non-esensial.",
        "Catat setiap pengeluaran kecil sesegera mungkin agar arus kas tetap transparan.",
        "Otomatiskan transfer ke rekening tabungan/investasi di awal bulan (pay yourself first)."
      ],
      isFallback: true
    };
  }

  function generateFallbackAnomalies(transactions: any[], _budgets: any[]) {
    const txList = transactions || [];
    const expenses = txList
      .map((t: any) => {
        const detail = getOperatingExpenseDetail(t);
        if (!detail || detail.amount <= 0) return null;
        return { ...t, category: detail.category, amount: detail.amount };
      })
      .filter(Boolean) as any[];
    const avgExpense =
      expenses.length > 0
        ? expenses.reduce((sum: number, t: any) => sum + (Number(t.amount) || 0), 0) / expenses.length
        : 0;
    const threshold = Math.max(300000, avgExpense * 1.5);
    const largeExpenses = expenses
      .filter((t: any) => (Number(t.amount) || 0) >= threshold)
      .sort((a: any, b: any) => (Number(b.amount) || 0) - (Number(a.amount) || 0));

    return {
      overallAssessment:
        largeExpenses.length > 0
          ? `[Mode Estimasi Lokal · Non-AI] Ditemukan ${largeExpenses.length} transaksi pengeluaran di atas 1,5x rata-rata (rata-rata Rp ${Math.round(avgExpense).toLocaleString('id-ID')}).`
          : "[Mode Estimasi Lokal · Non-AI] Tidak terdeteksi pengeluaran ekstrem melebihi 1,5x rata-rata histori.",
      anomalies: largeExpenses.slice(0, 3).map((t: any, idx: number) => {
        const amt = Number(t.amount) || 0;
        const realPct = avgExpense > 0 ? Math.round(((amt - avgExpense) / avgExpense) * 1000) / 10 : 0;
        return {
          id: `ano-fb-${idx}`,
          category: t.category || 'Umum',
          spikePercentage: Math.max(0, realPct),
          currentMonthSpend: amt,
          threeMonthAvgSpend: Math.round(avgExpense),
          severity: avgExpense > 0 && amt >= avgExpense * 2.5 ? "high" : "medium",
          title: `Pengeluaran ${t.category || 'Terbesar'}`,
          description: `Transaksi '${t.description || t.category}' sebesar Rp ${amt.toLocaleString('id-ID')} (${realPct}% di atas rata-rata pengeluaran tercatat).`,
          recommendation: "Evaluasi kembali urgensi transaksi ini untuk perencanaan bulan depan."
        };
      }),
      suspiciousTransactions: [],
      actionableAdvice: [
        "Hasil ini dihitung secara lokal tanpa Gemini AI; aktifkan GEMINI_API_KEY untuk analisis kontekstual penuh.",
        "Tinjau ulang pos anggaran yang melampaui rata-rata pengeluaran historis Anda."
      ],
      isFallback: true
    };
  }

  function generateFallbackMonthlyComparison(transactions: any[], _budgets: any[]) {
    const txList = transactions || [];
    const expenses = txList
      .map((t: any) => {
        const detail = getOperatingExpenseDetail(t);
        const normDate = normalizeLedgerDateYYYYMMDD(t?.date);
        if (!detail || !normDate) return null;
        return { date: normDate, category: detail.category, amount: detail.amount };
      })
      .filter(Boolean) as Array<{ date: string; category: string; amount: number }>;
    const now = new Date();
    const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    const curByCat = new Map<string, number>();
    const prevByCat = new Map<string, number>();
    let totalCurrent = 0;
    let totalPrevious = 0;

    for (const tx of expenses) {
      const monthKey = String(tx.date || '').slice(0, 7);
      const amt = Math.abs(Number(tx.amount) || 0);
      const cat = String(tx.category || 'Lainnya');
      if (monthKey === curKey) {
        totalCurrent += amt;
        curByCat.set(cat, (curByCat.get(cat) || 0) + amt);
      } else if (monthKey === prevKey) {
        totalPrevious += amt;
        prevByCat.set(cat, (prevByCat.get(cat) || 0) + amt);
      }
    }

    const diff = Math.round(totalCurrent - totalPrevious);
    const pctChange =
      totalPrevious > 0 ? Math.round(((totalCurrent - totalPrevious) / totalPrevious) * 1000) / 10 : 0;

    const allCats = Array.from(new Set([...curByCat.keys(), ...prevByCat.keys()]));
    const diffs = allCats.map((cat) => ({
      category: cat,
      delta: (curByCat.get(cat) || 0) - (prevByCat.get(cat) || 0),
    }));
    const topInc = [...diffs].sort((a, b) => b.delta - a.delta).find((d) => d.delta > 0);
    const topSav = [...diffs].sort((a, b) => a.delta - b.delta).find((d) => d.delta < 0);

    return {
      currentMonthName: curKey,
      previousMonthName: prevKey,
      totalCurrentMonthExpense: Math.round(totalCurrent),
      totalPreviousMonthExpense: Math.round(totalPrevious),
      differenceAmount: diff,
      percentageChange: pctChange,
      trendStatus: diff > 0 ? "Meningkat" : diff < 0 ? "Menurun" : "Stabil",
      overallSummary:
        totalPrevious > 0
          ? `[Mode Estimasi Lokal · Non-AI] Pengeluaran ${curKey} (Rp ${Math.round(totalCurrent).toLocaleString('id-ID')}) dibanding ${prevKey} (Rp ${Math.round(totalPrevious).toLocaleString('id-ID')}) berubah ${pctChange}%.`
          : `[Mode Estimasi Lokal · Non-AI] Belum terdapat transaksi pengeluaran pada periode pembanding ${prevKey}, sehingga persentase perubahan dihitung 0%.`,
      categoryComparisons: [],
      topIncreaseCategory: topInc
        ? {
          category: topInc.category,
          increaseAmount: Math.round(topInc.delta),
          reason: "Kenaikan nominal aktual berdasarkan perbandingan catatan transaksi.",
        }
        : { category: "-", increaseAmount: 0, reason: "Tidak ada kenaikan kategori tercatat." },
      topSavingsCategory: topSav
        ? {
          category: topSav.category,
          savingsAmount: Math.round(Math.abs(topSav.delta)),
          reason: "Penurunan nominal aktual dibanding bulan sebelumnya.",
        }
        : { category: "-", savingsAmount: 0, reason: "Tidak ada penurunan kategori tercatat." },
      actionableRecommendations: [
        "Ringkasan ini dihitung deterministik dari data lokal tanpa Gemini AI.",
        "Bandingkan pos dengan kenaikan terbesar terhadap batas anggaran bulanan Anda."
      ],
      isFallback: true
    };
  }

  function generateFallback3MonthTrend(transactions: any[], _budgets: any[]) {
    const txList = transactions || [];
    const expenses = txList
      .map((t: any) => {
        const detail = getOperatingExpenseDetail(t);
        const normDate = normalizeLedgerDateYYYYMMDD(t?.date);
        if (!detail || !normDate) return null;
        return { date: normDate, amount: detail.amount };
      })
      .filter(Boolean) as Array<{ date: string; amount: number }>;
    const now = new Date();
    const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevKeys = [1, 2, 3].map((offset) => {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
    const prevSet = new Set(prevKeys);

    let totalCurrent = 0;
    const prevTotals = new Map<string, number>();
    for (const tx of expenses) {
      const mk = String(tx.date || '').slice(0, 7);
      const amt = Math.abs(Number(tx.amount) || 0);
      if (mk === curKey) totalCurrent += amt;
      else if (prevSet.has(mk)) prevTotals.set(mk, (prevTotals.get(mk) || 0) + amt);
    }

    const activePrevMonths = prevTotals.size;
    const prevSum = Array.from(prevTotals.values()).reduce((a, b) => a + b, 0);
    const avg3m = activePrevMonths > 0 ? prevSum / activePrevMonths : 0;
    const diff = Math.round(totalCurrent - avg3m);
    const pctVsAvg = avg3m > 0 ? Math.round(((totalCurrent - avg3m) / avg3m) * 1000) / 10 : 0;

    return {
      currentMonthName: curKey,
      threeMonthsRangeName: `${prevKeys[2]} s.d. ${prevKeys[0]}`,
      totalCurrentExpense: Math.round(totalCurrent),
      totalThreeMonthAvg: Math.round(avg3m),
      totalDifference: diff,
      percentageVsAvg: pctVsAvg,
      trendStatus: diff > 0 ? "Meningkat" : diff < 0 ? "Menurun" : "Stabil",
      overallTrendSummary:
        activePrevMonths > 0
          ? `[Mode Estimasi Lokal · Non-AI] Pengeluaran ${curKey} dibanding rata-rata ${activePrevMonths} bulan sebelumnya (Rp ${Math.round(avg3m).toLocaleString('id-ID')}) berselisih ${pctVsAvg}%.`
          : `[Mode Estimasi Lokal · Non-AI] Belum tersedia data 3 bulan sebelumnya untuk pembanding tren.`,
      categoryAnalyses: [],
      topSavingsRecommendations:
        diff > 0
          ? [
            {
              title: "Kembalikan ke Rata-Rata 3 Bulan",
              category: "Total Pengeluaran",
              potentialSavingsAmount: diff,
              actionPlan: "Pangkas selisih pengeluaran bulan ini agar kembali setara rata-rata historis.",
            },
          ]
          : [],
      generalTips: [
        "Ringkasan tren ini dihitung lokal secara matematis tanpa mengarang estimasi.",
        "Aktifkan GEMINI_API_KEY untuk analisis naratif mendalam per kategori."
      ],
      isFallback: true
    };
  }

  function generateFallbackSuggestCategory(description: string, existingCategories: string[]) {
    const lower = (description || '').toLowerCase();
    if (lower.includes('makan') || lower.includes('kopi') || lower.includes('nasi') || lower.includes('resto') || lower.includes('cafe') || lower.includes('warung') || lower.includes('food')) {
      return "Makanan & Minuman";
    }
    if (lower.includes('bensin') || lower.includes('grab') || lower.includes('gojek') || lower.includes('parkir') || lower.includes('trans') || lower.includes('toll') || lower.includes('kendaraan')) {
      return "Transportasi";
    }
    if (lower.includes('listrik') || lower.includes('air') || lower.includes('wifi') || lower.includes('indihome') || lower.includes('pulsa') || lower.includes('kuota') || lower.includes('pln')) {
      return "Tagihan";
    }
    if (lower.includes('gaji') || lower.includes('bonus') || lower.includes('transfer masuk') || lower.includes('income')) {
      return "Gaji";
    }
    if (lower.includes('saham') || lower.includes('crypto') || lower.includes('reksadana') || lower.includes('bibit') || lower.includes('bareksa')) {
      return "Investasi";
    }
    if (existingCategories && existingCategories.length > 0) {
      return existingCategories[0];
    }
    return "Lainnya";
  }

  function generateFallbackDiversification(investments: any[], riskProfile: string) {
    const invList = investments || [];
    const getVal = (i: any) => Math.max(0, getInvestmentEffectiveMarketValue(i));
    const totalVal = invList.reduce((a: number, b: any) => a + getVal(b), 0);
    // Deterministic diversification score via Herfindahl-Hirschman concentration index (0-100, never hardcoded 80)
    const hhi =
      totalVal > 0
        ? invList.reduce((sum: number, i: any) => {
          const w = getVal(i) / totalVal;
          return sum + w * w;
        }, 0)
        : 1;
    const computedScore = totalVal > 0 ? Math.max(0, Math.min(100, Math.round((1 - hhi) * 100))) : 0;

    return {
      riskProfile: riskProfile || 'moderat',
      alignmentScore: computedScore,
      overallSummary: `[Mode Estimasi Lokal · Non-AI] Portofolio memiliki ${invList.length} aset investasi dengan total valuasi Rp ${totalVal.toLocaleString('id-ID')} dan skor sebaran matematis (1 - HHI) sebesar ${computedScore}/100.`,
      currentBreakdown: invList.map((i: any) => {
        const val = getVal(i);
        return {
          category: i.category || i.name || 'Aset',
          value: val,
          percentage: totalVal > 0 ? Math.round((val / totalVal) * 100) : 0
        };
      }),
      recommendedBreakdown: invList.map((i: any) => ({
        category: i.category || i.name || 'Aset',
        recommendedPercentage: invList.length > 0 ? Math.round(100 / invList.length) : 0,
        targetValue: invList.length > 0 ? Math.round(totalVal / invList.length) : 0,
        action: "Pertahankan",
        adjustmentAmount: 0
      })),
      riskAssessment:
        computedScore >= 60
          ? "Sebaran portofolio cukup terdiversifikasi lintas beberapa instrumen (estimasi lokal HHI)."
          : "Konsentrasi portofolio masih tinggi pada sedikit aset — tinjau kembali sebaran instrumen sesuai profil risiko Anda.",
      tacticalSteps: [
        "Skor ini dihitung lokal memakai indeks konsentrasi HHI tanpa Gemini AI.",
        "Lakukan evaluasi dan rebalancing portofolio secara berkala."
      ],
      isFallback: true
    };
  }

  function generateFallbackParseNaturalTransaction(promptText: string) {
    const lower = (promptText || '').toLowerCase();
    let amount = 0;
    const matchNum = promptText.match(/(\d+[\.\d]*)\s*(rb|ribu|k|jt|juta)?/i);
    if (matchNum) {
      let val = parseFloat(matchNum[1]);
      const unit = (matchNum[2] || '').toLowerCase();
      if (unit === 'rb' || unit === 'ribu' || unit === 'k') val *= 1000;
      if (unit === 'jt' || unit === 'juta') val *= 1000000;
      amount = val;
    }

    let type = "expense";
    if (lower.includes("gaji") || lower.includes("terima") || lower.includes("pemasukan") || lower.includes("dapat") || lower.includes("bonus")) {
      type = "income";
    } else if (lower.includes("tabung") || lower.includes("simpan")) {
      type = "saving";
    } else if (lower.includes("beli saham") || lower.includes("reksadana") || lower.includes("investasi")) {
      type = "investment";
    }

    // D1 Hardening: Never fabricate a Rp 50.000 amount when regex cannot detect nominal
    return {
      type,
      amount: amount > 0 ? amount : 0,
      needsManualAmount: amount <= 0,
      category: type === "income" ? "Gaji" : "Makanan & Minuman",
      description: promptText,
      accountId: null,
      date: new Date().toISOString().split('T')[0],
      explanation:
        amount > 0
          ? `Estimasi aturan sederhana (AI tidak aktif): mengekstrak nominal dari "${promptText}".`
          : `Estimasi aturan sederhana (AI tidak aktif): nominal tidak terdeteksi di "${promptText}" — mohon isi nominal secara manual.`,
      isFallback: true
    };
  }

  function generateFallbackCategoryCleanup(uncategorizedTransactions: any[]) {
    const suggestions = (uncategorizedTransactions || []).map((t: any) => {
      const desc = (t.description || '').toLowerCase();
      let cat = "Lainnya";
      if (desc.includes('makan') || desc.includes('kopi') || desc.includes('resto')) cat = "Makanan & Minuman";
      else if (desc.includes('trans') || desc.includes('grab') || desc.includes('gojek')) cat = "Transportasi";
      else if (desc.includes('gaji') || desc.includes('bonus')) cat = "Gaji";

      return {
        id: t.id,
        originalCategory: t.category || "Lainnya",
        suggestedCategory: cat,
        confidence: "medium",
        reason: "Disarankan berdasarkan kata kunci deskripsi transaksi."
      };
    });

    return { suggestions, isFallback: true };
  }

  // API Route - Automated Expense Analysis & Recommendations (Gemini Powered)
  app.post("/api/analyze", async (req, res) => {
    const { transactions, budgets, debts, emergencyFund, investments } = req.body;
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json(generateFallbackFinancialAnalysis(transactions, budgets, debts, emergencyFund, investments));
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `Anda adalah seorang Perencana Keuangan Independen & Penasihat Keuangan AI profesional. 
Misi Anda adalah melakukan analisis mendalam terhadap transaksi keuangan pribadi pengguna berikut ini, lalu memberikan analisis pengeluaran otomatis, saran anggaran bulanan yang bijak, pengelolaan hutang, strategi dana darurat, dan optimasi investasi dalam bahasa Indonesia yang ramah, profesional, dan mudah dipahami.

Berikut adalah data keuangan pengguna saat ini:
1. Daftar Transaksi Terakhir (Transaction Log):
${JSON.stringify(transactions || [], null, 2)}

2. Anggaran Kategori Saat Ini (Budgets):
${JSON.stringify(budgets || [], null, 2)}

3. Status Hutang Pengguna (Debts):
${JSON.stringify(debts || [], null, 2)}

4. Status Dana Darurat (Emergency Fund):
${JSON.stringify(emergencyFund || {}, null, 2)}

5. Portofolio Investasi Pengguna (Investments):
${JSON.stringify(investments || [], null, 2)}

Harap lakukan analisis yang sangat bijak dan kritis terhadap seluruh aspek keuangan yang saling terkoneksi di atas (pemasukan, pengeluaran, dana darurat, utang, dan investasi). Perhatikan jika ada pengeluaran yang mendekati atau melewati anggaran, lihat rasio tabungan & investasi terhadap total pendapatan, evaluasi diversifikasi alokasi aset portofolio investasi mereka (saham, reksa dana, emas, dll.), serta berikan rekomendasi aksi konkret dan taktis.

Harap berikan respon dalam format JSON yang valid sesuai schema berikut, tanpa ada teks penjelasan markdown di luar JSON tersebut agar server dapat mem-parsing hasilnya langsung.

Struktur JSON respons yang wajib Anda berikan:
{
  "summary": "Tuliskan analisis ringkas & objektif mengenai kesehatan keuangan pengguna saat ini, pola belanja mereka, dan rasio ideal pemasukan vs pengeluaran.",
  "analysis": [
    {
      "category": "Nama Kategori (misal: Makanan, Transportasi, Hiburan, Belanja, dll.)",
      "percentageOfTotal": 15.5,
      "status": "Aman / Peringatan / Berlebih (Overbudget)",
      "insight": "Berikan analisis tajam mengenai pengeluaran aktual pada kategori ini dibanding anggaran dan bagaimana mereka dapat mengoptimalkannya."
    }
  ],
  "budgetSuggestions": [
    {
      "category": "Nama Kategori",
      "currentBudget": 1000000,
      "recommendedBudget": 850000,
      "reason": "Alasan realistis mengapa anggaran ini perlu disesuaikan (dikurangi atau dipindahkan ke tabungan/investasi) berdasarkan pengeluaran aktual mereka."
    }
  ],
  "debtAdvice": "Saran pelunasan hutang spesifik (mengaitkan strategi Snowball vs Avalanche) berdasarkan hutang yang diinput pengguna. Jika tidak ada hutang, berikan dorongan hangat untuk berinvestasi atau menabung lebih aktif.",
  "emergencyFundAdvice": "Saran taktis tentang dana darurat, termasuk instrumen penempatan likuid yang cocok (seperti reksa dana pasar uang atau deposito), berdasarkan target dan saldo dana darurat mereka.",
  "investmentAdvice": "Saran alokasi aset, analisis tingkat diversifikasi portofolio investasi saat ini (saham vs reksadana vs emas dll.), evaluasi return/pertumbuhan portofolio, serta rekomendasi taktis rebalancing atau penambahan investasi baru.",
  "disciplineTips": [
    "Tips disiplin finansial ke-1 berdasarkan kelemahan pengeluaran mereka.",
    "Tips disiplin finansial ke-2 untuk menghindari impuls buying.",
    "Tips disiplin finansial ke-3 untuk meningkatkan literasi keuangan."
  ]
}

Pastikan respons Anda adalah murni JSON yang valid yang dapat langsung di-parse dengan JSON.parse().`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || "{}";
      res.json(JSON.parse(resultText));
    } catch (error: any) {
      console.log("[AI Analysis] Using rules-based fallback response.");
      res.json(generateFallbackFinancialAnalysis(transactions, budgets, debts, emergencyFund, investments));
    }
  });

  // API Route - Detect Spending Anomalies & Spikes (Gemini Powered)
  app.post("/api/detect-anomalies", async (req, res) => {
    const { transactions, budgets } = req.body;
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json(generateFallbackAnomalies(transactions, budgets));
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `Anda adalah Asisten Audit Keuangan AI & Detektif Keuangan Spesialis Anomali.
Misi Anda adalah menganalisis log transaksi bulanan pengguna untuk menemukan:
1. Lonjakan Pengeluaran Kategori yang Tiba-Tiba Meningkat Tajam dibanding rata-rata 3 bulan sebelumnya.
2. Transaksi Tidak Wajar / Mencurigakan (Nilai transaksi sangat besar, potensi transaksi ganda, pengeluaran impulsif tak terencana).
3. Evaluasi Potensi Kebocoran Halus (Subscriptions tak terpakai, biaya admin berulang, pengeluaran harian kecil tapi frekuensi tinggi).

Berikut adalah data transaksi lengkap pengguna:
Daftar Transaksi (Transaction History):
${JSON.stringify(transactions || [], null, 2)}

Anggaran Kategori Saat Ini (Budgets):
${JSON.stringify(budgets || [], null, 2)}

Harap lakukan perbandingan rasio secara teliti. Berikan respons berupa JSON yang valid dengan struktur persis seperti di bawah ini, tanpa teks tambahan di luar JSON:

{
  "overallAssessment": "Ringkasan audit anomali pengeluaran bulan ini (apakah tergolong Stabil / Banyak Anomali / Perlu Kewaspadaan Tinggi).",
  "anomalies": [
    {
      "id": "ano-1",
      "category": "Nama Kategori (misal: Makanan, Hiburan, Belanja, Transportasi)",
      "spikePercentage": 145.5,
      "currentMonthSpend": 3500000,
      "threeMonthAvgSpend": 1425000,
      "severity": "high", 
      "title": "Lonjakan Tajam Belanja Hiburan (+145%)",
      "description": "Jelaskan secara tajam transaksi spesifik mana yang menyebabkan lonjakan ini dan mengapa tergolong anomali dibanding rata-rata 3 bulan sebelumnya.",
      "recommendation": "Langkah korektif konkret agar pengeluaran kembali normal bulan depan."
    }
  ],
  "suspiciousTransactions": [
    {
      "txId": "id transaksi jika ada, atau deskripsi",
      "description": "Deskripsi Transaksi",
      "amount": 1500000,
      "reason": "Alasan mengapa transaksi ini ditandai sebagai anomali/mencurigakan"
    }
  ],
  "actionableAdvice": [
    "Saran pencegahan ke-1 untuk mengendalikan lonjakan pengeluaran.",
    "Saran pencegahan ke-2 untuk mengunci anggaran kritis."
  ]
}

Aturan Keparahan (severity):
- "high": Jika lonjakan > 75% atau pengeluaran jauh melampaui anggaran.
- "medium": Jika lonjakan 30% - 75%.
- "low": Jika lonjakan < 30% namun perlu dicatat.

Pastikan respons Anda adalah murni JSON valid.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || "{}";
      res.json(JSON.parse(resultText));
    } catch (error: any) {
      console.log("[AI Anomaly Detection] Using rules-based fallback response.");
      res.json(generateFallbackAnomalies(transactions, budgets));
    }
  });

  // API Route - Compare Monthly Expenses (Gemini Powered)
  app.post("/api/compare-monthly-expenses", async (req, res) => {
    const { transactions, budgets } = req.body;
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json(generateFallbackMonthlyComparison(transactions, budgets));
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `Anda adalah seorang Konsultan Perencana Keuangan & Analis Komparasi Keuangan AI Spesialis Analisis Bulanan.
Misi Anda adalah menganalisis dan membandingkan secara komprehensif pengeluaran bulan ini (Current Month) dibandingkan dengan pengeluaran bulan lalu (Previous Month) berdasarkan log transaksi pengguna.

Daftar Transaksi Lengkap (Transaction Log):
${JSON.stringify(transactions || [], null, 2)}

Anggaran Kategori Saat Ini (Budgets):
${JSON.stringify(budgets || [], null, 2)}

Petunjuk Pemrosesan:
1. Identifikasi periode bulan terbaru (Bulan Ini) dan bulan sebelumnya (Bulan Lalu) dari tanggal transaksi (field "date", format YYYY-MM-DD). Jika transaksi hanya mencakup 1 bulan, buat estimasi komparasi historis yang relevan dengan bulan sebelumnya atau berikan gambaran tren yang akurat.
2. Filter transaksi dengan tipe 'expense' (pengeluaran).
3. Hitung total pengeluaran Bulan Ini dan Bulan Lalu.
4. Hitung rincian total pengeluaran per kategori untuk Bulan Ini vs Bulan Lalu.
5. Evaluasi perubahan nominal (Rp) dan persentase perubahan (%), serta tandai apakah pengeluaran mengalami kenaikan ("Naik"), penurunan/penghematan ("Turun"), atau sama ("Sama").
6. Identifikasi kategori dengan kenaikan pengeluaran tertinggi dan kategori dengan penghematan terbesar.
7. Berikan rekomendasi taktis agar keuangan bulan berikutnya lebih terkontrol.

Harap berikan respons dalam format JSON murni yang valid sesuai struktur berikut, tanpa teks markdown di luar JSON:

{
  "currentMonthName": "Nama bulan & tahun saat ini (misal: Juli 2026)",
  "previousMonthName": "Nama bulan & tahun sebelumnya (misal: Juni 2026)",
  "totalCurrentMonthExpense": 4500000,
  "totalPreviousMonthExpense": 3800000,
  "differenceAmount": 700000,
  "percentageChange": 18.42,
  "trendStatus": "Meningkat",
  "overallSummary": "Ringkasan analisis komparatif eksekutif yang tajam mengenai dinamika perubahan pengeluaran pengguna bulan ini vs bulan lalu.",
  "categoryComparisons": [
    {
      "category": "Makanan & Minuman",
      "previousMonthAmount": 1200000,
      "currentMonthAmount": 1500000,
      "differenceAmount": 300000,
      "percentageChange": 25.0,
      "trend": "Naik",
      "insight": "Penjelasan mengapa terjadi kenaikan/penurunan pada kategori ini dan dampaknya ke arus kas."
    }
  ],
  "topIncreaseCategory": {
    "category": "Hiburan",
    "increaseAmount": 450000,
    "reason": "Pengeluaran membengkak karena beberapa transaksi tiket & event tak terencana."
  },
  "topSavingsCategory": {
    "category": "Transportasi",
    "savingsAmount": 200000,
    "reason": "Penghematan berhasil dilakukan berkat penggunaan transportasi publik."
  },
  "actionableRecommendations": [
    "Saran taktis ke-1 untuk mempertahankan penghematan atau mengontrol kenaikan.",
    "Saran taktis ke-2 untuk alokasi dana surplus/pengetatan.",
    "Saran taktis ke-3 untuk bulan depan."
  ]
}

Aturan trendStatus:
- "Meningkat" jika totalCurrentMonthExpense > totalPreviousMonthExpense
- "Penghematan" jika totalCurrentMonthExpense < totalPreviousMonthExpense
- "Stabil" jika totalCurrentMonthExpense == totalPreviousMonthExpense

Pastikan respons Anda adalah murni JSON yang valid yang dapat di-parse langsung dengan JSON.parse().`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || "{}";
      res.json(JSON.parse(resultText));
    } catch (error: any) {
      console.log("[AI Monthly Comparison] Using rules-based fallback response.");
      res.json(generateFallbackMonthlyComparison(transactions, budgets));
    }
  });

  // API Route - Analyze 3-Month Spending Trend & Savings Recommendations (Gemini Powered)
  app.post("/api/analyze-3month-trend", async (req, res) => {
    const { transactions, budgets } = req.body;
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json(generateFallback3MonthTrend(transactions, budgets));
      }

      if (!transactions || !Array.isArray(transactions)) {
        return res.json(generateFallback3MonthTrend([], budgets));
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `Anda adalah penasihat keuangan senior dan analis anggaran pribadi AI yang sangat berpengalaman.
Tugas Anda adalah menganalisis tren pengeluaran pengguna dengan membandingkan total pengeluaran bulan ini dengan rata-rata pengeluaran 3 bulan terakhir, serta mengevaluasi selisih anggaran (budget variance) tiap kategori untuk memberikan rekomendasi penghematan yang spesifik dan konkret.

Data Transaksi Pengguna:
${JSON.stringify(transactions, null, 2)}

Data Anggaran (Budgets):
${JSON.stringify(budgets || [], null, 2)}

Instruksi Analisis:
1. Kelompokkan transaksi tipe "expense" ke dalam bulan berjalan (Current Month) dan 3 bulan sebelumnya (Previous 3 Months).
2. Hitung total pengeluaran Bulan Ini dan Rata-Rata Pengeluaran 3 Bulan Terakhir.
3. Untuk setiap kategori pengeluaran:
   - Hitung total pengeluaran bulan ini (currentMonthAmount).
   - Hitung rata-rata pengeluaran 3 bulan terakhir (threeMonthAvgAmount).
   - Dapatkan batas anggaran kategori dari data budgets (budgetLimit) jika ada (0 jika tidak ada).
   - Hitung selisih anggaran (budgetDifference = budgetLimit - currentMonthAmount, jika budgetLimit > 0).
   - Hitung persentase perbedaan bulan ini dibanding rata-rata 3 bulan (% change vs 3-month avg).
   - Susun saran penghematan taktis yang spesifik untuk kategori tersebut berdasarkan selisih anggaran atau pembengkakan dibanding rata-rata 3 bulan.
4. Formulasikan rekomendasi penghematan utama (Top Savings Recommendations) berdasarkan kategori yang paling membengkak atau over-budget.

Berikan respons dalam format JSON murni yang valid tanpa tambahan markdown dengan struktur:
{
  "currentMonthName": "Nama bulan & tahun saat ini (misal: Juli 2026)",
  "threeMonthsRangeName": "Rentang 3 bulan sebelumnya (misal: April - Juni 2026)",
  "totalCurrentExpense": 4500000,
  "totalThreeMonthAvg": 4000000,
  "totalDifference": 500000,
  "percentageVsAvg": 12.5,
  "trendStatus": "Meningkat",
  "overallTrendSummary": "Ringkasan eksekutif mendalam mengenai perbandingan pengeluaran bulan ini terhadap rata-rata 3 bulan terakhir.",
  "categoryAnalyses": [
    {
      "category": "Makanan & Minuman",
      "currentMonthAmount": 1500000,
      "threeMonthAvgAmount": 1200000,
      "budgetLimit": 1300000,
      "budgetDiff": -200000,
      "percentageVsAvg": 25.0,
      "status": "Membengkak",
      "savingsRecommendation": "Rekomendasi spesifik penghematan untuk kategori ini berdasarkan selisih anggaran."
    }
  ],
  "topSavingsRecommendations": [
    {
      "title": "Judul Rekomendasi 1",
      "category": "Nama Kategori",
      "potentialSavingsAmount": 300000,
      "actionPlan": "Langkah konkret yang dapat dilakukan pengguna bulan depan untuk memangkas selisih anggaran ini."
    }
  ],
  "generalTips": [
    "Saran umum penghematan 1",
    "Saran umum penghematan 2"
  ]
}

Pastikan respons murni JSON valid.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || "{}";
      res.json(JSON.parse(resultText));
    } catch (error: any) {
      console.log("[AI 3-Month Trend Analysis] Using rules-based fallback response.");
      res.json(generateFallback3MonthTrend(transactions, budgets));
    }
  });

  // API Route - Suggest Transaction Category (Gemini Powered)
  app.post("/api/suggest-category", async (req, res) => {
    const { description, existingCategories, transactionHistory } = req.body;
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json({ category: generateFallbackSuggestCategory(description, existingCategories) });
      }

      if (!description) {
        return res.status(400).json({ error: "Description is required." });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const historyContext = Array.isArray(transactionHistory) && transactionHistory.length > 0
        ? `\nRiwayat transaksi sebelumnya:\n` + transactionHistory.slice(0, 15).map(t => `- "${t.description}" -> Kategori: ${t.category}`).join('\n')
        : '';

      const prompt = `Anda adalah asisten keuangan pintar.
Tugas Anda adalah mengategorikan transaksi berdasarkan deskripsi atau nama merchant berikut: "${description}".

Daftar kategori yang sudah ada dan hirarki master kategori pengguna (UTAMAKAN memilih dari daftar ini jika relevan):
${existingCategories && existingCategories.length > 0 ? existingCategories.join(', ') : 'Belum ada kategori.'}
${historyContext}

Harap berikan respons berupa JSON dengan format:
{
  "suggestedCategory": "Nama Kategori yang paling tepat dari daftar atau kategori baru jika benar-benar tidak ada yang cocok"
}

Berikan hanya JSON yang valid, tanpa tambahan teks apapun.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || "{}";
      const resultJson = JSON.parse(resultText);

      res.json({ category: resultJson.suggestedCategory || "Lainnya" });
    } catch (error: any) {
      console.log("[AI Category Suggestion] Using rules-based fallback response.");
      res.json({ category: generateFallbackSuggestCategory(description, existingCategories) });
    }
  });

  // API Route - Portfolio Diversification Analysis & Rebalancing Recommendation (Gemini Powered)
  app.post("/api/analyze-diversification", async (req, res) => {
    const { investments, riskProfile } = req.body;
    const targetRiskProfile = riskProfile || 'moderat';
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json(generateFallbackDiversification(investments, targetRiskProfile));
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `Anda adalah Penasihat Investasi & Manajer Portofolio Senior berbasis AI.
Misi Anda adalah melakukan Analisis Diversifikasi Portofolio Investasi dan menyusun Rekomendasi Rebalancing Aset secara presisi berdasarkan Profil Risiko Pengguna ("${targetRiskProfile.toUpperCase()}").

Profil Risiko Pengguna:
- Konservatif: Mengutamakan keamanan modal utama, toleransi risiko rendah. Alokasi ideal: Pasar Uang / Deposito / SBN (50-60%), Emas / Logam Mulia (20-30%), Saham / Reksadana Saham (10-20%).
- Moderat: Keseimbangan antara pertumbuhan dan stabilitas. Alokasi ideal: Saham / Reksadana Campuran (35-45%), Obligasi / SBN (30-40%), Emas / Pasar Uang (20-25%).
- Agresif: Mengejar imbal hasil tinggi, toleransi volatilitas tinggi. Alokasi ideal: Saham / Crypto / Growth (60-70%), Reksadana Pendapatan Tetap / Obligasi (20-25%), Cash / Emas (10-15%).

Data Portofolio Investasi Pengguna Saat Ini:
${JSON.stringify(investments || [], null, 2)}

Tugas Anda:
1. Hitung valuasi total portofolio dan persentase alokasi riil per kategori aset saat ini.
2. Bandingkan dengan profil risiko "${targetRiskProfile.toUpperCase()}".
3. Tentukan "alignmentScore" (Skor Keselarasan 0 - 100) antara portofolio saat ini dengan profil risiko tersebut.
4. Buat rekomendasi persentase alokasi ideal ("recommendedPercentage"), target nilai dalam Rupiah ("targetValue"), aksi ("Beli" / "Jual" / "Pertahankan"), serta besaran penyesuaian Rupiah ("adjustmentAmount") untuk tiap kategori.
5. Berikan "riskAssessment" (evaluasi risiko konsentrasi / volatilitas) dan "tacticalSteps" (3-4 langkah praktis aksi rebalancing).

Harap berikan respons dalam format JSON murni yang valid sesuai struktur berikut:

{
  "riskProfile": "${targetRiskProfile}",
  "alignmentScore": 75,
  "overallSummary": "Penjelasan ringkas dan profesional mengenai kondisi diversifikasi portofolio pengguna saat ini dibanding profil risiko ${targetRiskProfile}.",
  "currentBreakdown": [
    {
      "category": "Saham",
      "value": 4500000,
      "percentage": 56.25
    }
  ],
  "recommendedBreakdown": [
    {
      "category": "Saham",
      "recommendedPercentage": 40.0,
      "targetValue": 3200000,
      "action": "Jual",
      "adjustmentAmount": -1300000
    }
  ],
  "riskAssessment": "Evaluasi mendalam mengenai konsentrasi aset dan potensi risiko volatilitas portofolio ini.",
  "tacticalSteps": [
    "Langkah rebalancing ke-1 (misal: Alokasikan dividen atau top up bulanan ke instrumen SBN/Pasar Uang)",
    "Langkah rebalancing ke-2",
    "Langkah rebalancing ke-3"
  ]
}

Pastikan respons murni JSON yang dapat langsung di-parse dengan JSON.parse().`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || "{}";
      res.json(JSON.parse(resultText));
    } catch (error: any) {
      console.log("[AI Diversification] Using rules-based fallback response.");
      res.json(generateFallbackDiversification(investments, targetRiskProfile));
    }
  });

  // API Route - Weekly Financial Insights & Anomalies (Gemini Powered)
  app.post("/api/weekly-insights", async (req, res) => {
    const { transactions, budgets, debts } = req.body;
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json(generateFallbackWeeklyInsights(transactions, budgets, debts));
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `Anda adalah Perencana Keuangan AI yang menganalisis transaksi pengguna dalam 7 hari terakhir.
Berikan "Wawasan Keuangan Minggu Ini" (Weekly Financial Insights) yang mencakup:
1. Skor Tren Mingguan ("Sangat Baik", "Disiplin & Hemat", "Perlu Waspada", atau "Risiko Overbudget").
2. Headline/Judul Wawasan singkat & menarik.
3. Ringkasan singkat kondisi arus kas minggu ini.
4. Peringatan Pengeluaran Tidak Biasa (Unusual Expenses/Anomalies) jika ada pengeluaran besar atau lonjakan frekuensi.
5. Saran Penghematan Konkret (Savings Opportunities) yang dapat langsung dipraktikkan minggu depan dengan estimasi potensi penghematan nominal.

Data Transaksi Terkini:
${JSON.stringify(transactions || [], null, 2)}

Data Anggaran Bulanan:
${JSON.stringify(budgets || [], null, 2)}

Data Utang:
${JSON.stringify(debts || [], null, 2)}

Harap berikan respons dalam format JSON murni dengan struktur berikut:
{
  "weeklyTrendScore": "Disiplin & Hemat",
  "headline": "Pengeluaran Kuliner Melonjak, Namun Alokasi Tabungan Tetap Aman",
  "summary": "Pekan ini total pengeluaran Anda tercatat sebesar Rp ... dengan fokus utama pada kategori ...",
  "unusualExpenses": [
    {
      "category": "Makanan",
      "amount": 350000,
      "reason": "Terdapat 4 kali pengeluaran kuliner berturut-turut yang melebihi rata-rata harian."
    }
  ],
  "savingsOpportunities": [
    {
      "title": "Bawa Bekal Makan Siang 3x Seminggu",
      "impact": "Potensi Hemat Rp 120.000 / minggu",
      "description": "Mengurangi jajan makan siang luar dapat menghemat hingga Rp 480.000 per bulan untuk dialihkan ke Tabungan Darurat."
    }
  ]
}

Pastikan respons adalah murni JSON valid yang dapat langsung di-parse dengan JSON.parse().`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || "{}";
      res.json(JSON.parse(resultText));
    } catch (error: any) {
      console.log("[AI Weekly Insights] Using rules-based fallback response.");
      res.json(generateFallbackWeeklyInsights(transactions, budgets, debts));
    }
  });

  // API Route - Natural Language Transaction Parser (Gemini Powered)
  app.post("/api/parse-natural-transaction", async (req, res) => {
    const { promptText, availableAccounts = [], availableCategories = [] } = req.body;
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json(generateFallbackParseNaturalTransaction(promptText));
      }

      if (!promptText || typeof promptText !== 'string' || !promptText.trim()) {
        return res.status(400).json({ error: "Deskripsi teks bahasa alami tidak boleh kosong." });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const todayStr = new Date().toISOString().split('T')[0];

      const prompt = `Anda adalah asisten AI pencatat transaksi keuangan pribadi yang sangat akurat.
Tugas Anda adalah membaca input deskripsi transaksi dalam bahasa alami berikut, lalu mengekstrak data struktur transaksi keuangan.

Input Pengguna: "${promptText}"
Tanggal Hari Ini: ${todayStr}

Daftar Akun / Rekening Pengguna yang Tersedia:
${JSON.stringify(availableAccounts, null, 2)}

Daftar Kategori Transaksi yang Tersedia:
${JSON.stringify(availableCategories, null, 2)}

Petunjuk Ekstraksi:
1. "type": tentukan apakah ini "expense" (pengeluaran), "income" (pemasukan), "saving" (tabungan), atau "investment" (investasi).
2. "amount": nominal angka transaksi dalam Rupiah (number murni tanpa simbol). Contoh "45rb" -> 45000, "1,5 juta" -> 1500000, "35k" -> 35000.
3. "category": pilih nama kategori paling cocok dari Daftar Kategori yang Tersedia, atau buat nama kategori singkat jika tidak ada yang cocok.
4. "description": judul/deskripsi ringkas transaksi (misal: "Kopi Starbucks", "Makan Siang Nasi Padang", "Gaji Bulanan").
5. "accountId": pilih id akun yang paling sesuai dari Daftar Akun yang Tersedia (jika pengguna menyebutkan nama akun/rekening seperti BCA, Mandiri, Cash/Tunai, OVO, ShopeePay), jika tidak disebutkan atau tidak cocok kembalikan null.
6. "date": tanggal transaksi format YYYY-MM-DD (jika ada kata 'kemarin' kurangi 1 hari, '2 hari lalu' kurangi 2 hari, jika tidak disebutkan gunakan tanggal hari ini: ${todayStr}).
7. "explanation": penjelasan ringkas 1 kalimat bahwa AI telah berhasil mengekstrak data tersebut.

Harap berikan respons dalam format JSON murni dengan struktur berikut:
{
  "type": "expense",
  "amount": 45000,
  "category": "Makanan & Minuman",
  "description": "Kopi Starbucks",
  "accountId": "id_akun_jika_ada",
  "date": "2026-07-26",
  "explanation": "Berhasil mengekstrak pengeluaran Kopi Starbucks Rp 45.000 dari input Anda."
}

Pastikan respons murni JSON valid yang dapat di-parse dengan JSON.parse().`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || "{}";
      res.json(JSON.parse(resultText));
    } catch (error: any) {
      console.log("[AI Parse Natural Transaction] Using rules-based fallback response.");
      res.json(generateFallbackParseNaturalTransaction(promptText));
    }
  });

  // API Route - Uncategorized Transactions AI Cleanup Suggestion
  app.post("/api/suggest-category-cleanup", async (req, res) => {
    const { uncategorizedTransactions = [], availableCategories = [] } = req.body;
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json(generateFallbackCategoryCleanup(uncategorizedTransactions));
      }

      if (!Array.isArray(uncategorizedTransactions) || uncategorizedTransactions.length === 0) {
        return res.json({ suggestions: [] });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `Anda adalah ahli pengategorian transaksi keuangan pribadi dan bisnis.
Berikut adalah daftar transaksi keuangan pengguna yang belum memiliki kategori spesifik atau dikategorikan sebagai 'Lainnya'/'Umum':

Daftar Transaksi untuk Ditinjau:
${JSON.stringify(uncategorizedTransactions, null, 2)}

Daftar Kategori Pilihan / Tersedia:
${JSON.stringify(availableCategories, null, 2)}

Tugas Anda:
1. Analisis deskripsi, jenis (income/expense/saving/investment), dan nominal masing-masing transaksi.
2. Berikan usulan kategori yang jauh lebih spesifik dan akurat (utamakan menggunakan Kategori Pilihan jika ada yang cocok, atau buat nama kategori yang umum dan standar jika tidak ada yang cocok).
3. Sertakan alasan singkat 1 kalimat mengapa kategori tersebut disarankan.

Kembalikan respon JSON murni dengan format berikut:
{
  "suggestions": [
    {
      "id": "id_transaksi",
      "originalCategory": "kategori_awal",
      "suggestedCategory": "kategori_saran_ai",
      "confidence": "high",
      "reason": "Alasan singkat pengategorian"
    }
  ]
}

Pastikan respons murni JSON valid.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || '{"suggestions":[]}';
      res.json(JSON.parse(resultText));
    } catch (error: any) {
      console.log("[AI Category Cleanup] Using rules-based fallback response.");
      res.json(generateFallbackCategoryCleanup(uncategorizedTransactions));
    }
  });

  function generateFallbackCategoryConsolidation(transactions: any[], masterCategoryNames: string[] = []) {
    const txList = Array.isArray(transactions) ? transactions : [];
    const masterSet = new Set(
      (masterCategoryNames || []).map((c: string) => String(c || '').trim().toLowerCase()).filter(Boolean)
    );
    const pickMaster = (candidates: string[], fallbackName: string): string => {
      for (const cand of candidates) {
        const found = (masterCategoryNames || []).find(
          (m: string) => m.trim().toLowerCase() === cand.toLowerCase()
        );
        if (found) return found;
      }
      return fallbackName;
    };

    const statsMap = new Map<string, {
      name: string;
      type: 'expense' | 'income' | 'saving' | 'investment';
      txCount: number;
      totalAmount: number;
      sampleDescriptions: string[];
    }>();

    for (const tx of txList) {
      const rawCat = String(tx?.category || 'Lainnya').trim();
      const txType = (tx?.type || 'expense') as 'expense' | 'income' | 'saving' | 'investment';
      if (rawCat === 'Mutasi Masuk' || rawCat === 'Mutasi Keluar') continue;
      const key = `${txType}::${rawCat}`;
      const existing = statsMap.get(key) || {
        name: rawCat,
        type: txType,
        txCount: 0,
        totalAmount: 0,
        sampleDescriptions: [],
      };
      existing.txCount += 1;
      existing.totalAmount += Math.abs(Number(tx?.amount) || 0);
      if (tx?.description && existing.sampleDescriptions.length < 3 && !existing.sampleDescriptions.includes(tx.description)) {
        existing.sampleDescriptions.push(String(tx.description));
      }
      statsMap.set(key, existing);
    }

    const allCategoryStats = Array.from(statsMap.values());
    const uniqueNamesCount = new Set(allCategoryStats.map(s => s.name.toLowerCase())).size;

    const rules: Array<{
      targetCandidates: string[];
      fallbackTarget: string;
      type: 'expense' | 'income' | 'saving' | 'investment';
      keywords: RegExp;
      reason: string;
    }> = [
        {
          targetCandidates: ['Makanan', 'Makanan & Minuman'],
          fallbackTarget: 'Makanan',
          type: 'expense',
          keywords: /(kopi|coffee|starbucks|kenangan|janji\s*jiwa|boba|teh|minum|cafe|kafe|resto|warung|makan|sarapan|siang|malam|kuliner|jajan|snack|cemilan|gofood|grabfood|shopeefood|bakery|martabak|nasi|mie|bakso|ayam|sate|food)/i,
          reason: 'Kategori konsumsi harian (kopi, jajan, makan siang, pesan antar) lebih efisien digabung ke kategori master Makanan agar kontrol anggaran & rasio pengeluaran lebih akurat.',
        },
        {
          targetCandidates: ['Transportasi'],
          fallbackTarget: 'Transportasi',
          type: 'expense',
          keywords: /(bensin|bbm|pertamina|shell|parkir|tol|e-?toll|gojek|grab|maxim|ojol|ojek|taksi|bluebird|mrt|krl|lrt|transjakarta|busway|kereta|tiket|pesawat|servis\s*motor|servis\s*mobil|ganti\s*oli|cuci\s*mobil|transport)/i,
          reason: 'Sub-pengeluaran mobilitas (bensin, parkir, tol, ojol, transportasi umum) sebaiknya disatukan ke kategori master Transportasi.',
        },
        {
          targetCandidates: ['Utilitas & Tagihan', 'Tagihan'],
          fallbackTarget: 'Utilitas & Tagihan',
          type: 'expense',
          keywords: /(listrik|pln|token|air|pdam|wifi|internet|indihome|biznet|myrepublic|pulsa|paket\s*data|kuota|telkomsel|xl|indosat|tri|smartfren|ipl|iuran|bpjs|pajak\s*kendaraan|pbb|gas|elpiji|tagihan|utilitas)/i,
          reason: 'Tagihan rutin rumah tangga dan utilitas digital lebih mudah dipantau jatuh tempo dan trennya jika digabung ke Utilitas & Tagihan.',
        },
        {
          targetCandidates: ['Hiburan'],
          fallbackTarget: 'Hiburan',
          type: 'expense',
          keywords: /(netflix|spotify|youtube|disney|viu|vidio|bioskop|xxi|cgv|tiket\s*konser|game|steam|playstation|ps5|topup\s*game|nonton|karaoke|rekreasi|liburan|wisata|hotel|staycation|hobi|langganan|hiburan)/i,
          reason: 'Berbagai langganan hiburan digital, rekreasi, dan hobi sebaiknya dikonsolidasikan ke kategori master Hiburan.',
        },
        {
          targetCandidates: ['Belanja Bulanan', 'Kebutuhan Pokok', 'Belanja Online'],
          fallbackTarget: 'Belanja Bulanan',
          type: 'expense',
          keywords: /(supermarket|alfamart|indomaret|superindo|hypermart|transmart|carrefour|lottemart|belanja|sabun|deterjen|skincare|kosmetik|shopee|tokopedia|lazada|blibli|tiktok\s*shop|pakaian|baju|sepatu|rumah\s*tangga)/i,
          reason: 'Pembelian ritel, kebutuhan harian, dan e-commerce yang terpecah dapat digabungkan ke kategori master Belanja Bulanan.',
        },
        {
          targetCandidates: ['Kesehatan'],
          fallbackTarget: 'Kesehatan',
          type: 'expense',
          keywords: /(dokter|rumah\s*sakit|klinik|apotek|kimia\s*farma|halodoc|alodokter|obat|vitamin|suplemen|lab|tes\s*darah|checkup|gigi|optik|kacamata|gym|fitness|olahraga|medis|kesehatan)/i,
          reason: 'Biaya medis, obat-obatan, dan kebugaran sebaiknya diringkas ke kategori master Kesehatan.',
        },
        {
          targetCandidates: ['Pendidikan'],
          fallbackTarget: 'Pendidikan',
          type: 'expense',
          keywords: /(buku|gramedia|kursus|udemy|coursera|seminar|webinar|workshop|bootcamp|les|bimbel|spp|uang\s*kuliah|sekolah|ujian|sertifikasi|pendidikan)/i,
          reason: 'Pengeluaran pengembangan diri, buku, dan biaya studi lebih rapi jika masuk ke kategori master Pendidikan.',
        },
        {
          targetCandidates: ['Sosial'],
          fallbackTarget: 'Sosial',
          type: 'expense',
          keywords: /(donasi|sedekah|infaq|zakat|amal|kitabisa|baznas|hadiah|kado|kondangan|sumbangan|sosial|traktir)/i,
          reason: 'Aktivitas sosial, donasi, dan hadiah lebih mudah dilacak dalam satu kategori master Sosial.',
        },
        {
          targetCandidates: ['Biaya Bank', 'Biaya Transaksi'],
          fallbackTarget: 'Biaya Bank',
          type: 'expense',
          keywords: /(admin\s*bank|biaya\s*admin|biaya\s*transfer|bi-?fast|materai|pajak\s*bunga|denda|keterlambatan)/i,
          reason: 'Biaya administrasi perbankan dan transfer kecil sebaiknya disatukan ke kategori master Biaya Bank.',
        },
        {
          targetCandidates: ['Gaji Utama', 'Gaji'],
          fallbackTarget: 'Gaji Utama',
          type: 'income',
          keywords: /(gaji|salary|payroll|thr|tunjangan|uang\s*makan\s*kantor)/i,
          reason: 'Variasi nama pemasukan gaji dan tunjangan kerja tetap lebih konsisten bila disatukan ke kategori master Gaji Utama.',
        },
        {
          targetCandidates: ['Sampingan'],
          fallbackTarget: 'Sampingan',
          type: 'income',
          keywords: /(freelance|proyek|project|komisi|fee|honor|side\s*job|usaha|jualan|bisnis|sampingan)/i,
          reason: 'Sumber penghasilan tambahan di luar gaji utama dapat digabung menjadi kategori master Sampingan.',
        },
      ];

    const groupsMap = new Map<string, {
      targetMasterCategory: string;
      transactionType: 'expense' | 'income' | 'saving' | 'investment';
      sourceCategories: any[];
      reason: string;
      confidence: 'high' | 'medium';
    }>();

    const assignedSourceKeys = new Set<string>();

    for (const stat of allCategoryStats) {
      const catLower = stat.name.toLowerCase();
      const combinedText = `${stat.name} ${stat.sampleDescriptions.join(' ')}`;

      // Check matching rule
      for (const rule of rules) {
        if (stat.type !== rule.type) continue;
        const targetName = pickMaster(rule.targetCandidates, rule.fallbackTarget);
        const targetLower = targetName.toLowerCase();

        // Skip if already identical to the chosen master category
        if (catLower === targetLower) continue;

        const isCanonicalAnotherMaster = masterSet.has(catLower) && !rule.targetCandidates.some(c => c.toLowerCase() === catLower);
        if (isCanonicalAnotherMaster) continue;

        const matchesCategoryName = rule.keywords.test(stat.name);
        const matchesSampleAndNotMaster = !masterSet.has(catLower) && rule.keywords.test(combinedText);

        if (matchesCategoryName || matchesSampleAndNotMaster) {
          const groupKey = `${stat.type}::${targetName}`;
          const grp = groupsMap.get(groupKey) || {
            targetMasterCategory: targetName,
            transactionType: stat.type,
            sourceCategories: [],
            reason: rule.reason,
            confidence: matchesCategoryName ? 'high' : 'medium',
          };
          grp.sourceCategories.push({
            name: stat.name,
            txCount: stat.txCount,
            totalAmount: stat.totalAmount,
            sampleDescriptions: stat.sampleDescriptions,
          });
          groupsMap.set(groupKey, grp);
          assignedSourceKeys.add(`${stat.type}::${stat.name}`);
          break;
        }
      }
    }

    // Also catch remaining overly specific micro-categories (1-2 transactions, not in master categories)
    for (const stat of allCategoryStats) {
      const key = `${stat.type}::${stat.name}`;
      if (assignedSourceKeys.has(key)) continue;
      if (masterSet.has(stat.name.toLowerCase())) continue;

      if (stat.txCount <= 2) {
        const targetName =
          stat.type === 'income'
            ? pickMaster(['Pendapatan Lain-Lain', 'Sampingan'], 'Pendapatan Lain-Lain')
            : stat.type === 'saving'
              ? pickMaster(['Tabungan Darurat'], 'Tabungan Darurat')
              : stat.type === 'investment'
                ? pickMaster(['Investasi Saham'], 'Investasi Saham')
                : pickMaster(['Biaya Lain-Lain', 'Pengeluaran Lainnya'], 'Biaya Lain-Lain');

        if (stat.name.toLowerCase() !== targetName.toLowerCase()) {
          const groupKey = `${stat.type}::${targetName}`;
          const grp = groupsMap.get(groupKey) || {
            targetMasterCategory: targetName,
            transactionType: stat.type,
            sourceCategories: [],
            reason: `Kategori spesifik berfrekuensi rendah (hanya ${stat.txCount} transaksi) belum terdaftar di Master Kategori. Menggabungkannya ke ${targetName} menyederhanakan laporan & anggaran.`,
            confidence: 'medium' as const,
          };
          grp.sourceCategories.push({
            name: stat.name,
            txCount: stat.txCount,
            totalAmount: stat.totalAmount,
            sampleDescriptions: stat.sampleDescriptions,
          });
          groupsMap.set(groupKey, grp);
        }
      }
    }

    const consolidationGroups = Array.from(groupsMap.values())
      .filter(g => g.sourceCategories.length > 0)
      .map((g, idx) => ({
        id: `merge-grp-${idx + 1}`,
        targetMasterCategory: g.targetMasterCategory,
        transactionType: g.transactionType,
        sourceCategories: g.sourceCategories,
        affectedTxCount: g.sourceCategories.reduce((s, c) => s + c.txCount, 0),
        affectedTotalAmount: g.sourceCategories.reduce((s, c) => s + c.totalAmount, 0),
        confidence: g.confidence,
        reason: g.reason,
      }))
      .sort((a, b) => b.affectedTxCount - a.affectedTxCount);

    const mergedSourceCount = consolidationGroups.reduce((s, g) => s + g.sourceCategories.length, 0);
    const targetNamesNewCount = consolidationGroups.filter(
      g => !allCategoryStats.some(st => st.name.toLowerCase() === g.targetMasterCategory.toLowerCase())
    ).length;
    const recommendedAfterMerge = Math.max(
      consolidationGroups.length > 0 ? 1 : uniqueNamesCount,
      uniqueNamesCount - mergedSourceCount + targetNamesNewCount
    );
    const efficiencyGainPercent = uniqueNamesCount > 0
      ? Math.max(0, Math.round(((uniqueNamesCount - recommendedAfterMerge) / uniqueNamesCount) * 100))
      : 0;

    return {
      totalUniqueCategories: uniqueNamesCount,
      totalTransactionsScanned: txList.length,
      recommendedMasterCountAfterMerge: recommendedAfterMerge,
      efficiencyGainPercent,
      overallSummary:
        consolidationGroups.length > 0
          ? `Pemindaian ${txList.length} transaksi menemukan ${mergedSourceCount} kategori terlalu spesifik/terpecah yang dapat digabungkan ke ${consolidationGroups.length} kategori master sehingga struktur kategori menjadi ${efficiencyGainPercent}% lebih ringkas.`
          : `Struktur ${uniqueNamesCount} kategori dari ${txList.length} transaksi sudah selaras dengan kategori master. Tidak ditemukan fragmentasi kategori yang perlu digabungkan.`,
      consolidationGroups,
      isFallback: true,
    };
  }

  // API Route - AI Transaction Category Consolidation Scanner (Gemini Powered)
  app.post("/api/analyze-category-consolidation", async (req, res) => {
    const { transactions = [], masterCategoryNames = [], budgets = [] } = req.body || {};
    try {
      const txList = Array.isArray(transactions) ? transactions : [];
      if (txList.length === 0) {
        return res.json({
          totalUniqueCategories: 0,
          totalTransactionsScanned: 0,
          recommendedMasterCountAfterMerge: 0,
          efficiencyGainPercent: 0,
          overallSummary: "Belum ada transaksi untuk dipindai. Tambahkan transaksi terlebih dahulu untuk menganalisis efisiensi kategori.",
          consolidationGroups: [],
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.json(generateFallbackCategoryConsolidation(txList, masterCategoryNames));
      }

      const categorySummaryMap = new Map<string, {
        category: string;
        type: string;
        txCount: number;
        totalAmount: number;
        sampleDescriptions: string[];
      }>();

      for (const tx of txList) {
        const cat = String(tx?.category || 'Lainnya').trim();
        const type = String(tx?.type || 'expense');
        if (cat === 'Mutasi Masuk' || cat === 'Mutasi Keluar') continue;
        const key = `${type}::${cat}`;
        const prev = categorySummaryMap.get(key) || {
          category: cat,
          type,
          txCount: 0,
          totalAmount: 0,
          sampleDescriptions: [],
        };
        prev.txCount += 1;
        prev.totalAmount += Math.abs(Number(tx?.amount) || 0);
        if (tx?.description && prev.sampleDescriptions.length < 3 && !prev.sampleDescriptions.includes(tx.description)) {
          prev.sampleDescriptions.push(String(tx.description));
        }
        categorySummaryMap.set(key, prev);
      }

      const categoryStats = Array.from(categorySummaryMap.values());

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `Anda adalah Arsitek Akuntansi Pribadi & Analis Efisiensi Data Keuangan AI.
Tugas Anda adalah memindai ringkasan kategori dari seluruh transaksi pengguna untuk menemukan kategori yang:
1. Terlalu spesifik / granular (contoh: "Kopi Kenangan", "Boba", "Parkir Kantor", "Token Listrik Rumah", "GrabFood Malam") yang seharusnya digabung ke kategori master yang lebih efisien.
2. Duplikat semantik atau variasi ejaan (contoh: "Makan Siang" & "Kuliner" -> "Makanan"; "Ojol" & "Bensin" -> "Transportasi").
3. Kategori mikro berfrekuensi rendah (1-2 transaksi) yang membuat grafik dan anggaran menjadi terpecah.

Daftar Master Kategori Standar Pengguna (PRIORITASKAN target penggabungan dari daftar ini jika cocok):
${JSON.stringify(masterCategoryNames || [], null, 2)}

Anggaran Kategori Saat Ini:
${JSON.stringify(budgets || [], null, 2)}

Ringkasan Seluruh Kategori Transaksi Terdeteksi:
${JSON.stringify(categoryStats, null, 2)}

Aturan Ketat:
- JANGAN menyarankan penggabungan jika nama kategori sumber sama persis dengan targetMasterCategory.
- Kelompokkan berdasarkan targetMasterCategory dan transactionType ('expense' | 'income' | 'saving' | 'investment').
- Jika struktur kategori sudah rapi dan tidak ada yang perlu digabungkan, kembalikan "consolidationGroups": [].
- Kembalikan HANYA JSON murni valid sesuai format berikut:

{
  "totalUniqueCategories": ${new Set(categoryStats.map(c => c.category.toLowerCase())).size},
  "totalTransactionsScanned": ${txList.length},
  "recommendedMasterCountAfterMerge": 5,
  "efficiencyGainPercent": 35,
  "overallSummary": "Ringkasan eksekutif dalam bahasa Indonesia mengenai temuan fragmentasi kategori dan manfaat penyederhanaannya.",
  "consolidationGroups": [
    {
      "id": "merge-grp-1",
      "targetMasterCategory": "Makanan",
      "transactionType": "expense",
      "sourceCategories": [
        {
          "name": "Kopi Kenangan",
          "txCount": 3,
          "totalAmount": 90000,
          "sampleDescriptions": ["Kopi susu gula aren"]
        }
      ],
      "affectedTxCount": 3,
      "affectedTotalAmount": 90000,
      "confidence": "high",
      "reason": "Alasan jelas mengapa kategori-kategori ini lebih efisien digabung ke kategori master target."
    }
  ]
}`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const resultText = response.text || "{}";
      const parsed = JSON.parse(resultText);
      if (!Array.isArray(parsed.consolidationGroups)) {
        return res.json(generateFallbackCategoryConsolidation(txList, masterCategoryNames));
      }
      res.json(parsed);
    } catch (error: any) {
      console.log("[AI Category Consolidation] Using rules-based fallback response.");
      res.json(generateFallbackCategoryConsolidation(transactions, masterCategoryNames));
    }
  });

  // API Route - AI Income Statement Performance Summary (gemini-4-hydrogen)
  app.post("/api/income-statement-summary", async (req, res) => {
    try {
      const { periodLabel, selectedCategories, months, totals } = req.body || {};

      if (!Array.isArray(months) || months.length === 0 || !periodLabel) {
        return res.status(400).json({
          error: "Data periode atau ringkasan bulanan tidak lengkap untuk dianalisis.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan ringkasan AI.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const hasCategoryFilter =
        Array.isArray(selectedCategories) && selectedCategories.length > 0;
      const scopeDescription = hasCategoryFilter
        ? `Kategori terfilter (${selectedCategories.length}): ${selectedCategories
          .map((c: { coaCode?: string; name?: string }) =>
            c?.coaCode ? `[${c.coaCode}] ${c.name}` : c?.name || ""
          )
          .filter(Boolean)
          .join(", ")}`
        : "Seluruh kategori Pendapatan Operasional (4xxx) dan Beban Operasional (5xxx)";

      const compactMonths = months.slice(-12).map((m: any) => ({
        bulan: m.fullMonthLabel || m.monthLabel,
        pendapatan: Number(m.totalIncome) || 0,
        pengeluaran: Number(m.totalExpense) || 0,
        labaBersih: Number(m.netProfitLoss) || 0,
        marginPct: Number(m.marginPct) || 0,
        pendapatanTeratas: Array.isArray(m.topIncomeCategories)
          ? m.topIncomeCategories
          : [],
        pengeluaranTeratas: Array.isArray(m.topExpenseCategories)
          ? m.topExpenseCategories
          : [],
      }));

      const prompt = `Anda adalah analis keuangan pribadi dan akuntansi yang objektif, ringkas, dan akurat.
Analisis data Laporan Laba-Rugi berikut dalam Bahasa Indonesia yang jelas dan mudah dipahami.

Periode Aktif: ${String(periodLabel)}
Cakupan Kategori: ${scopeDescription}
Agregat Periode: ${JSON.stringify(totals || {})}
Data Bulanan Berurutan:
${JSON.stringify(compactMonths, null, 2)}

Tugas Anda:
1. Jelaskan tren Laba Bersih (atau selisih kontribusi bersih jika filter kategori aktif) dari bulan ke bulan termasuk perubahan signifikan MoM.
2. Identifikasi kategori/pos COA mana yang paling mendorong kenaikan atau penurunan tren tersebut berdasarkan angka di atas.
3. Berikan 1 catatan praktis singkat yang relevan dengan pola kategori yang sedang dipilih.
Gunakan angka Rupiah singkat (mis. Rp 4,5 jt) atau persentase nyata dari data di atas saja, jangan mengarang angka.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: {
                type: Type.STRING,
                description:
                  "Judul ringkas 1 kalimat (maksimal ~14 kata) mengenai kondisi utama Laba Bersih pada kategori dan periode aktif.",
              },
              trendExplanation: {
                type: Type.STRING,
                description:
                  "Penjelasan ringkas 2 kalimat mengenai arah tren Laba Bersih MoM dan kontribusi kategori yang sedang aktif.",
              },
              keyDrivers: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description:
                  "2 sampai 3 poin singkat pendorong utama perubahan angka (sebutkan kategori/COA dan nominal atau persen yang relevan).",
              },
              actionableNote: {
                type: Type.STRING,
                description:
                  "1 saran praktis singkat yang relevan dengan tren kategori terpilih.",
              },
            },
            required: [
              "headline",
              "trendExplanation",
              "keyDrivers",
              "actionableNote",
            ],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan ringkasan. Silakan muat ulang.",
        });
      }

      const parsed = JSON.parse(rawText);
      return res.json({
        headline: String(parsed.headline || ""),
        trendExplanation: String(parsed.trendExplanation || ""),
        keyDrivers: Array.isArray(parsed.keyDrivers)
          ? parsed.keyDrivers.map(String).slice(0, 3)
          : [],
        actionableNote: String(parsed.actionableNote || ""),
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Income Statement Summary",
        error,
        "Gagal menghubungi layanan AI untuk merangkum performa laporan."
      );
    }
  });

  // API Route - AI Savings Target Completion Date Projection (gemini-4-hydrogen)
  app.post("/api/savings-projection", async (req, res) => {
    try {
      const {
        currentDateStr,
        activeMonthLabel,
        monthlyHistory3M,
        avgDirectSaving3M,
        avgNetSurplus3M,
        effectiveMonthlySavingRate,
        totalBudgetLimit,
        totalBudgetActual,
        totalGoalSaved,
        totalGoalTarget,
        remainingTotalGoalGap,
        nearestGoal,
      } = req.body || {};

      if (!Array.isArray(monthlyHistory3M) || monthlyHistory3M.length === 0) {
        return res.status(400).json({
          error: "Data riwayat tabungan 3 bulan terakhir tidak lengkap untuk dianalisis.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan estimasi AI.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const prompt = `Anda adalah perencana keuangan pribadi yang presisi, realistis, dan membantu.
Hitung dan jelaskan proyeksi tanggal pencapaian target tabungan pengguna dalam Bahasa Indonesia berdasarkan laju menabung bulanan rata-rata 3 bulan terakhir.

Tanggal Referensi Saat Ini: ${String(currentDateStr || "")} (${String(activeMonthLabel || "Bulan Berjalan")})
Riwayat 3 Bulan Terakhir:
${JSON.stringify(monthlyHistory3M, null, 2)}

Ringkasan Laju Menabung 3 Bulan:
- Rata-rata setoran tabungan tercatat (type saving): ${Number(avgDirectSaving3M) || 0}
- Rata-rata surplus kas bersih (pemasukan - pengeluaran): ${Number(avgNetSurplus3M) || 0}
- Laju menabung efektif per bulan yang dipakai untuk proyeksi: ${Number(effectiveMonthlySavingRate) || 0}

Status Anggaran & Target Tabungan Saat Ini:
- Limit Anggaran Tabungan Bulan Ini: ${Number(totalBudgetLimit) || 0} (Terealisasi: ${Number(totalBudgetActual) || 0})
- Total Target Tabungan Kumulatif: ${Number(totalGoalTarget) || 0}
- Sudah Terkumpul: ${Number(totalGoalSaved) || 0}
- Sisa Total Kekurangan Target: ${Number(remainingTotalGoalGap) || 0}
- Target Terdekat yang Belum Lunas: ${nearestGoal ? JSON.stringify(nearestGoal) : "Tidak ada"}

Aturan Perhitungan:
1. Jika Sisa Total Kekurangan Target <= 0, nyatakan sudah tercapai ("Sudah Tercapai", estimatedMonthsRemaining = 0).
2. Jika Laju menabung efektif <= 0, jangan mengarang tanggal selesai; isi projectedTotalDate dengan "Belum Terproyeksi", estimatedMonthsRemaining = -1, dan jelaskan berapa minimal tabungan bulanan yang dibutuhkan.
3. Jika laju > 0, estimasikan jumlah bulan tersisa dari sisa kekurangan dibagi laju efektif (pertimbangkan tren naik/turun 3 bulan terakhir jika relevan) lalu konversi ke format Bulan Tahun Bahasa Indonesia (contoh: "Agustus 2027").
4. Lakukan hal yang sama untuk target terdekat (nearestGoal), bandingkan dengan targetDate jika tersedia untuk menentukan status ("Lebih Cepat", "Tepat Waktu", "Melewati Tenggat", "Tanpa Tenggat", atau "Perlu Alokasi Rutin").
5. Seluruh angka dalam penjelasan harus akurat mengikuti data di atas.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              projectedTotalDate: {
                type: Type.STRING,
                description:
                  "Bulan dan tahun proyeksi tercapainya seluruh sisa target (mis. 'September 2027'), atau 'Sudah Tercapai' / 'Belum Terproyeksi'.",
              },
              estimatedMonthsRemaining: {
                type: Type.INTEGER,
                description:
                  "Estimasi sisa bulan hingga seluruh target terpenuhi (0 jika sudah tercapai, -1 jika laju menabung <= 0).",
              },
              nearestGoalTitle: {
                type: Type.STRING,
                description: "Nama target tabungan terdekat yang disorot.",
              },
              nearestGoalProjectedDate: {
                type: Type.STRING,
                description:
                  "Estimasi bulan dan tahun selesainya target terdekat (mis. 'Januari 2027').",
              },
              nearestGoalStatus: {
                type: Type.STRING,
                description:
                  "Status proyeksi target terdekat dibanding tenggat: 'Lebih Cepat', 'Tepat Waktu', 'Melewati Tenggat', 'Sudah Tercapai', 'Tanpa Tenggat', atau 'Perlu Alokasi Rutin'.",
              },
              projectionSummary: {
                type: Type.STRING,
                description:
                  "Penjelasan ringkas 1-2 kalimat mengenai dasar estimasi dari rata-rata menabung 3 bulan terakhir.",
              },
              accelerationTip: {
                type: Type.STRING,
                description:
                  "1 saran konkret singkat agar target dapat tercapai lebih cepat atau sesuai tenggat.",
              },
            },
            required: [
              "projectedTotalDate",
              "estimatedMonthsRemaining",
              "nearestGoalTitle",
              "nearestGoalProjectedDate",
              "nearestGoalStatus",
              "projectionSummary",
              "accelerationTip",
            ],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan estimasi proyeksi. Silakan muat ulang.",
        });
      }

      const parsed = JSON.parse(rawText);
      return res.json({
        projectedTotalDate: String(parsed.projectedTotalDate || ""),
        estimatedMonthsRemaining: Number.isFinite(Number(parsed.estimatedMonthsRemaining))
          ? Number(parsed.estimatedMonthsRemaining)
          : -1,
        nearestGoalTitle: String(parsed.nearestGoalTitle || ""),
        nearestGoalProjectedDate: String(parsed.nearestGoalProjectedDate || ""),
        nearestGoalStatus: String(parsed.nearestGoalStatus || ""),
        projectionSummary: String(parsed.projectionSummary || ""),
        accelerationTip: String(parsed.accelerationTip || ""),
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Savings Projection",
        error,
        "Gagal menghubungi layanan AI untuk memproyeksikan tanggal target tabungan."
      );
    }
  });

  // 12. AI Market Dividend Yield & Growth Estimator for DRIP Calculator
  app.post('/api/estimate-asset-yield', async (req, res) => {
    try {
      const {
        ticker,
        assetName,
        category,
        shouldExtractTicker,
        currentBalance,
        localYieldPct,
        localGrowthPct,
      } = req.body || {};

      if (!assetName || typeof assetName !== "string") {
        return res.status(400).json({
          error: "Nama aset atau ticker diperlukan untuk mengambil data pasar.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengambil data pasar AI.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const rawTicker = typeof ticker === "string" ? ticker.trim().toUpperCase() : "";
      const needsTickerExtraction = Boolean(shouldExtractTicker) || !rawTicker;
      const tickerContext = needsTickerExtraction
        ? `Belum ada ticker eksplisit (input saat ini: "${rawTicker || 'kosong'}"). Ekstrak atau identifikasi ticker saham/instrumen pasar resmi yang paling tepat dari nama aset (contoh: "Saham Bank Central Asia" -> "BBCA.JK", "Telkom Indonesia" -> "TLKM.JK", "Apple" -> "AAPL", atau simbol kategori seperti "SBN", "RDPT", "GOLD").`
        : `Ticker eksplisit dari pengguna: "${rawTicker}". Gunakan ticker ini sebagai acuan utama (tambahkan akhiran bursa seperti ".JK" jika relevan untuk pencarian pasar BEI, dan kembalikan ticker terstandarisasi pada field extractedTicker).`;

      const prompt = `Anda adalah analis riset investasi dan pasar modal Indonesia maupun global.
Ekstrak ticker yang tepat dan berikan estimasi rata-rata dividend yield pasar terkini untuk simulasi Dividend Reinvestment (DRIP) dalam Bahasa Indonesia untuk aset berikut:
- Nama Aset / Portofolio: ${String(assetName)}
- Kategori Aset: ${String(category || "Investasi Umum")}
- Instruksi Ticker: ${tickerContext}
- Saldo Saat Ini (IDR): ${Number(currentBalance) || 0}
- Referensi Yield Lokal Tercatat: ${Number(localYieldPct) || 0}%/tahun
- Referensi Pertumbuhan Harga Lokal: ${Number(localGrowthPct) || 0}%/tahun

Tugas:
1. Tentukan simbol/ticker instrumen paling akurat dalam \`extractedTicker\` (huruf kapital ringkas, mis. "BBCA.JK", "BBRI.JK", "TLKM.JK", "VOO", "SBN", "GOLD", atau "PORTOFOLIO").
2. Gunakan penelusuran web berdasarkan \`extractedTicker\` dan nama aset untuk mencari rata-rata dividend yield / kupon tahunan pasar terkini (%) serta estimasi pertumbuhan harga wajar tahunan (%) secara konservatif-moderat.
3. Untuk aset yang umumnya tidak membagikan dividen (seperti Emas fisik/Crypto), jelaskan bahwa dividend yield pasar normalnya 0% atau sangat kecil dan fokus pada estimasi apresiasi harga.
4. Tentukan frekuensi pembagian hasil yang paling lazim ('monthly', 'quarterly', atau 'annually').
5. Tuliskan rationale singkat (maksimal 2 kalimat) yang jelas dan faktual dalam Bahasa Indonesia dengan menyebutkan ticker hasil ekstraksi.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              extractedTicker: {
                type: Type.STRING,
                description: "Simbol ticker saham atau instrumen pasar yang diekstrak/terstandarisasi dalam huruf kapital (mis. BBCA.JK, TLKM.JK, VOO, SBN).",
              },
              estimatedDividendYieldPct: {
                type: Type.NUMBER,
                description: "Estimasi dividend yield / imbal hasil kupon tahunan dalam persen (mis. 4.2).",
              },
              estimatedPriceGrowthPct: {
                type: Type.NUMBER,
                description: "Estimasi pertumbuhan harga / capital appreciation tahunan dalam persen (mis. 8.5).",
              },
              suggestedPayoutFrequency: {
                type: Type.STRING,
                description: "Frekuensi pembagian dividen yang lazim: 'monthly', 'quarterly', atau 'annually'.",
              },
              rationale: {
                type: Type.STRING,
                description: "Penjelasan ringkas 1-2 kalimat dalam Bahasa Indonesia.",
              },
            },
            required: [
              "extractedTicker",
              "estimatedDividendYieldPct",
              "estimatedPriceGrowthPct",
              "suggestedPayoutFrequency",
              "rationale",
            ],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan estimasi yield pasar. Silakan coba lagi.",
        });
      }

      const parsed = JSON.parse(rawText);
      const extractedTicker =
        String(parsed.extractedTicker || rawTicker || assetName)
          .trim()
          .toUpperCase()
          .slice(0, 24) || rawTicker;
      const rawFreq = String(parsed.suggestedPayoutFrequency || "annually").toLowerCase();
      const suggestedPayoutFrequency =
        rawFreq === "monthly" || rawFreq === "quarterly" ? rawFreq : "annually";

      const groundingChunks =
        (response as any).candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources = Array.isArray(groundingChunks)
        ? groundingChunks
          .filter((chunk: any) => chunk?.web?.uri)
          .slice(0, 3)
          .map((chunk: any) => ({
            title: String(chunk.web.title || chunk.web.uri),
            uri: String(chunk.web.uri),
          }))
        : [];

      return res.json({
        extractedTicker,
        estimatedDividendYieldPct: Number.isFinite(Number(parsed.estimatedDividendYieldPct))
          ? Math.max(0, Math.min(35, Number(parsed.estimatedDividendYieldPct)))
          : 0,
        estimatedPriceGrowthPct: Number.isFinite(Number(parsed.estimatedPriceGrowthPct))
          ? Math.max(-20, Math.min(40, Number(parsed.estimatedPriceGrowthPct)))
          : 0,
        suggestedPayoutFrequency,
        rationale: String(parsed.rationale || ""),
        sources,
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Estimate Asset Yield",
        error,
        "Gagal mengambil estimasi yield pasar dari layanan AI."
      );
    }
  });

  // 13. AI Suggested Category for Smart Cleanup Anomalies (gemini-4-hydrogen)
  app.post("/api/smart-cleanup-suggest-categories", async (req, res) => {
    try {
      const { anomalies, availableCategories, budgetHints } = req.body || {};

      if (!Array.isArray(anomalies) || anomalies.length === 0) {
        return res.status(400).json({
          error: "Daftar kategori anomali diperlukan untuk meminta saran kategori AI.",
        });
      }

      const cleanedCategories: string[] = Array.isArray(availableCategories)
        ? Array.from(
          new Set(
            availableCategories
              .map((c: unknown) => String(c || "").trim())
              .filter(Boolean)
          )
        )
        : [];

      if (cleanedCategories.length === 0) {
        return res.status(400).json({
          error: "Daftar kategori master tujuan tidak tersedia.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan saran kategori AI.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const compactAnomalies = anomalies.slice(0, 12).map((anom: any) => ({
        anomalyCategory: String(anom?.anomalyCategory || "").trim(),
        increasePct: Number(anom?.increasePct) || 0,
        currentMonthAmount: Number(anom?.currentMonthAmount) || 0,
        threeMonthAvgAmount: Number(anom?.threeMonthAvgAmount) || 0,
        transactions: Array.isArray(anom?.transactions)
          ? anom.transactions.slice(0, 25).map((tx: any) => ({
            id: String(tx?.id || ""),
            description: String(tx?.description || "").trim() || "(Tanpa deskripsi)",
            amount: Number(tx?.amount) || 0,
            date: String(tx?.date || ""),
            accountName: String(tx?.accountName || ""),
          }))
          : [],
      }));

      const compactBudgetHints = Array.isArray(budgetHints)
        ? budgetHints.slice(0, 30).map((b: any) => ({
          category: String(b?.category || "").trim(),
          limit: Number(b?.limit) || 0,
          spent: Number(b?.spent) || 0,
          headroom: Math.max(0, (Number(b?.limit) || 0) - (Number(b?.spent) || 0)),
        }))
        : [];

      const prompt = `Anda adalah asisten klasifikasi akuntansi dan keuangan pribadi Indonesia.
Tugas Anda adalah menganalisis transaksi pemicu lonjakan pengeluaran (> +30%) di setiap kelompok anomali pada Smart Cleanup, lalu menyarankan kategori tujuan ('Suggested Category') yang PALING TEPAT berdasarkan deskripsi transaksi sebenarnya.

Daftar Kategori Tujuan Resmi yang Diizinkan (PILIH PERSIS salah satu nama di bawah ini dan JANGAN sama dengan anomalyCategory asal):
${JSON.stringify(cleanedCategories)}

Informasi Pagu & Sisa Budget Kategori (opsional sebagai pertimbangan ruang anggaran):
${JSON.stringify(compactBudgetHints)}

Kelompok Anomali & Transaksi Pemicu:
${JSON.stringify(compactAnomalies, null, 2)}

Aturan Ketat:
1. Untuk setiap \`anomalyCategory\` pada input, pilih TEPAT 1 \`suggestedCategory\` dari daftar Kategori Tujuan Resmi di atas yang paling sesuai secara semantik dengan deskripsi transaksi pemicu (misalnya merchant PLN/PDAM/WiFi -> Utilitas & Tagihan; Gojek/Pertamina/Tol -> Transportasi; Tokopedia/Shopee -> Belanja Online; Apotek/RS/Klinik -> Kesehatan; dsb.).
2. Jangan memilih kategori yang persis sama dengan \`anomalyCategory\` asal.
3. Dalam \`recommendedTxIds\`, cantumkan hanya ID transaksi dari kelompok tersebut yang deskripsinya paling cocok untuk dipindahkan ke \`suggestedCategory\` (minimal 1 ID jika ada transaksi).
4. Tuliskan \`rationale\` singkat (1 kalimat dalam Bahasa Indonesia) yang menyebut contoh kata kunci/deskripsi transaksi nyata yang menjadi dasar saran.
5. Tentukan \`confidence\` ('high', 'medium', atau 'low').`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                anomalyCategory: {
                  type: Type.STRING,
                  description: "Nama kategori asal dari input kelompok anomali.",
                },
                suggestedCategory: {
                  type: Type.STRING,
                  description:
                    "Nama kategori tujuan terbaik yang dipilih persis dari daftar availableCategories.",
                },
                confidence: {
                  type: Type.STRING,
                  description: "Tingkat keyakinan AI: 'high', 'medium', atau 'low'.",
                },
                rationale: {
                  type: Type.STRING,
                  description:
                    "Alasan singkat 1 kalimat Bahasa Indonesia berdasarkan deskripsi transaksi.",
                },
                recommendedTxIds: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description:
                    "Daftar ID transaksi dari kelompok tersebut yang disarankan dipindahkan.",
                },
              },
              required: [
                "anomalyCategory",
                "suggestedCategory",
                "confidence",
                "rationale",
                "recommendedTxIds",
              ],
            },
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan saran kategori. Silakan coba lagi.",
        });
      }

      const parsedRaw = JSON.parse(rawText);
      const parsedArray = Array.isArray(parsedRaw) ? parsedRaw : [];

      const canonicalCatMap = new Map<string, string>();
      cleanedCategories.forEach((cat) => canonicalCatMap.set(cat.toLowerCase(), cat));

      const normalizedSuggestions = compactAnomalies.map((inputGroup) => {
        const inputCatLower = inputGroup.anomalyCategory.toLowerCase();
        const validTxIdSet = new Set(inputGroup.transactions.map((t) => t.id));
        const match = parsedArray.find(
          (item: any) =>
            String(item?.anomalyCategory || "").trim().toLowerCase() === inputCatLower
        );

        const rawSuggested = String(match?.suggestedCategory || "").trim();
        let resolvedSuggested = canonicalCatMap.get(rawSuggested.toLowerCase()) || "";

        if (!resolvedSuggested || resolvedSuggested.toLowerCase() === inputCatLower) {
          resolvedSuggested =
            cleanedCategories.find(
              (c) =>
                c.toLowerCase() !== inputCatLower &&
                rawSuggested &&
                (c.toLowerCase().includes(rawSuggested.toLowerCase()) ||
                  rawSuggested.toLowerCase().includes(c.toLowerCase()))
            ) ||
            cleanedCategories.find((c) => c.toLowerCase() !== inputCatLower) ||
            cleanedCategories[0];
        }

        const rawConf = String(match?.confidence || "medium").toLowerCase();
        const confidence =
          rawConf === "high" || rawConf === "low" ? rawConf : "medium";

        const filteredTxIds = Array.isArray(match?.recommendedTxIds)
          ? match.recommendedTxIds
            .map((id: unknown) => String(id || ""))
            .filter((id: string) => validTxIdSet.has(id))
          : [];

        return {
          anomalyCategory: inputGroup.anomalyCategory,
          suggestedCategory: resolvedSuggested,
          confidence,
          rationale:
            String(match?.rationale || "").trim() ||
            `Berdasarkan deskripsi transaksi, kategori "${resolvedSuggested}" paling sesuai untuk pos ini.`,
          recommendedTxIds:
            filteredTxIds.length > 0
              ? filteredTxIds
              : inputGroup.transactions.slice(0, 1).map((t) => t.id),
        };
      });

      return res.json({
        suggestions: normalizedSuggestions,
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Smart Cleanup Suggest Categories",
        error,
        "Gagal meminta saran kategori AI dari layanan Gemini."
      );
    }
  });

  // 14. AI Automatic Insights for Top Problematic Main Anomaly Categories (gemini-4-hydrogen)
  app.post("/api/anomaly-auto-insights", async (req, res) => {
    try {
      const { periodLabel, metricMode, monthCount, topCategories } = req.body || {};

      if (!Array.isArray(topCategories) || topCategories.length === 0) {
        return res.status(400).json({
          error: "Data kategori anomali teratas diperlukan untuk membuat Insight Otomatis.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan Insight Otomatis AI.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const compactTopCategories = topCategories.slice(0, 3).map((cat: any) => ({
        mainCategory: String(cat?.mainCategory || "").trim() || "Lainnya",
        spikeCount: Math.max(1, Number(cat?.spikeCount) || 1),
        totalExcessAmount: Math.max(0, Math.round(Number(cat?.totalExcessAmount) || 0)),
        maxSpikePct: Math.max(0, Math.round(Number(cat?.maxSpikePct) || 0)),
        sharePct: Math.max(0, Number(cat?.sharePct) || 0),
        subCategories: Array.isArray(cat?.subCategories)
          ? cat.subCategories.slice(0, 5).map((sub: any) => ({
            category: String(sub?.category || "").trim(),
            spikeCount: Number(sub?.spikeCount) || 0,
            totalExcessAmount: Math.round(Number(sub?.totalExcessAmount) || 0),
            peakSpikePct: Math.round(Number(sub?.peakSpikePct) || 0),
          }))
          : [],
        sampleTransactions: Array.isArray(cat?.sampleTransactions)
          ? cat.sampleTransactions.slice(0, 5).map((tx: any) => ({
            description: String(tx?.description || "").trim() || "(Tanpa deskripsi)",
            amount: Math.round(Number(tx?.amount) || 0),
            category: String(tx?.category || "").trim(),
            date: String(tx?.date || ""),
          }))
          : [],
      }));

      const resolvedMonths = Math.max(1, Math.min(12, Number(monthCount) || 6));
      const metricDescription =
        metricMode === "excess"
          ? "nominal selisih lonjakan terbesar"
          : "frekuensi kejadian anomali terbanyak";

      const prompt = `Anda adalah perencana keuangan pribadi profesional di Indonesia.
Analisis ${compactTopCategories.length} kategori utama pengeluaran yang paling sering mengalami anomali (> +30% di atas rata-rata 3 bulan) pada periode "${String(periodLabel || "6 Bulan Terakhir")}" (diurutkan berdasarkan ${metricDescription}).

Data Kategori Utama Bermasalah:
${JSON.stringify(compactTopCategories, null, 2)}

Tugas Anda:
1. Tulis \`executiveSummary\` (1-2 kalimat ringkas dalam Bahasa Indonesia) yang merangkum pola kebocoran utama pada periode ini.
2. Untuk SETIAP \`mainCategory\` di atas (urutkan tetap sesuai input, maksimal 3 item), hasilkan:
   - \`mainCategory\`: nama persis dari input.
   - \`priorityLevel\`: 'high' jika porsi/lonjakannya sangat dominan atau berulang tinggi, atau 'medium' jika moderat.
   - \`monthlySavingsTarget\`: angka bulat Rupiah yang realistis untuk ditekan per bulan (berkisar 30%-70% dari rata-rata kelebihan bulanan \`totalExcessAmount / ${resolvedMonths}\`, dibulatkan ke kelipatan Rp 10.000, minimal Rp 50.000 jika terdapat lonjakan).
   - \`rootCauseHint\`: 1 kalimat tajam yang menyebut sub-kategori atau pola deskripsi transaksi nyata pemicu lonjakan.
   - \`actionSteps\`: tepat 2 atau 3 langkah tindakan praktis & spesifik (bukan nasihat klise) untuk menekan pengeluaran pada kategori tersebut bulan depan.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: {
                type: Type.STRING,
                description:
                  "Ringkasan 1-2 kalimat mengenai kategori paling bermasalah pada periode ini.",
              },
              insights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    mainCategory: {
                      type: Type.STRING,
                      description: "Nama kategori utama persis seperti pada input.",
                    },
                    priorityLevel: {
                      type: Type.STRING,
                      description: "Tingkat prioritas penanganan: 'high' atau 'medium'.",
                    },
                    monthlySavingsTarget: {
                      type: Type.NUMBER,
                      description:
                        "Target penghematan bulanan yang realistis dalam angka Rupiah.",
                    },
                    rootCauseHint: {
                      type: Type.STRING,
                      description:
                        "1 kalimat identifikasi penyebab berdasarkan sub-kategori dan transaksi pemicu.",
                    },
                    actionSteps: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description:
                        "2 sampai 3 langkah aksi konkret untuk menekan pengeluaran kategori ini.",
                    },
                  },
                  required: [
                    "mainCategory",
                    "priorityLevel",
                    "monthlySavingsTarget",
                    "rootCauseHint",
                    "actionSteps",
                  ],
                },
              },
            },
            required: ["executiveSummary", "insights"],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan Insight Otomatis. Silakan coba lagi.",
        });
      }

      const parsed = JSON.parse(rawText);
      const rawInsights = Array.isArray(parsed?.insights) ? parsed.insights : [];

      const normalizedInsights = compactTopCategories.map((inputCat, idx) => {
        const match =
          rawInsights.find(
            (item: any) =>
              String(item?.mainCategory || "").trim().toLowerCase() ===
              inputCat.mainCategory.toLowerCase()
          ) || rawInsights[idx];

        const rawTarget = Number(match?.monthlySavingsTarget);
        const avgMonthlyExcess = Math.max(
          50000,
          Math.round(inputCat.totalExcessAmount / resolvedMonths)
        );
        const fallbackTarget = Math.max(
          50000,
          Math.round((avgMonthlyExcess * 0.5) / 10000) * 10000
        );
        const monthlySavingsTarget =
          Number.isFinite(rawTarget) && rawTarget > 0
            ? Math.max(10000, Math.round(rawTarget / 10000) * 10000)
            : fallbackTarget;

        const priorityLevel =
          String(match?.priorityLevel || "").toLowerCase() === "medium" &&
            idx > 0
            ? "medium"
            : idx === 0 || String(match?.priorityLevel || "").toLowerCase() === "high"
              ? "high"
              : "medium";

        const actionSteps = Array.isArray(match?.actionSteps)
          ? match.actionSteps
            .map((s: unknown) => String(s || "").trim())
            .filter(Boolean)
            .slice(0, 3)
          : [];

        return {
          mainCategory: inputCat.mainCategory,
          priorityLevel,
          monthlySavingsTarget,
          rootCauseHint:
            String(match?.rootCauseHint || "").trim() ||
            `Lonjakan dipicu terutama oleh pos ${inputCat.subCategories[0]?.category || inputCat.mainCategory
            }.`,
          actionSteps:
            actionSteps.length > 0
              ? actionSteps
              : [
                `Tetapkan batas mingguan khusus untuk ${inputCat.mainCategory} agar pengeluaran tetap terkendali.`,
                "Tinjau ulang transaksi berulang atau pembelian impulsif di atas rata-rata 3 bulan.",
              ],
        };
      });

      return res.json({
        executiveSummary:
          String(parsed?.executiveSummary || "").trim() ||
          `Kategori ${compactTopCategories[0].mainCategory} menjadi penyumbang anomali tertinggi pada periode ${String(
            periodLabel || "terpilih"
          )}.`,
        insights: normalizedInsights,
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Anomaly Auto Insights",
        error,
        "Gagal menghasilkan Insight Otomatis AI dari layanan Gemini."
      );
    }
  });

  // 15. AI Historical Anomaly Investigation Chat (gemini-4-hydrogen)
  app.post("/api/anomaly-history-chat", async (req, res) => {
    try {
      const { messages, historyContext } = req.body || {};

      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({
          error: "Pertanyaan percakapan diperlukan untuk menganalisis riwayat anomali.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan chat analisis historis AI.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const recentMessages = messages.slice(-8).map((m: any) => ({
        role: m?.role === "assistant" ? "assistant" : "user",
        text: String(m?.text || "").trim().slice(0, 1200),
      }));

      const latestUserMessage =
        [...recentMessages].reverse().find((m) => m.role === "user")?.text || "";
      if (!latestUserMessage) {
        return res.status(400).json({
          error: "Pesan pertanyaan tidak boleh kosong.",
        });
      }

      const safeContext = historyContext && typeof historyContext === "object"
        ? historyContext
        : { categoryProfiles: [], active7DayAlerts: [] };

      const systemInstruction = `Anda adalah analis keuangan pribadi Indonesia yang menjawab pertanyaan pengguna tentang alasan terjadinya anomali pengeluaran (> +30% dibanding rata-rata 3 bulan) dan lonjakan 7 hari terakhir.

Aturan Ketat:
1. Jawab HANYA berdasarkan data historis transaksi pengguna yang diberikan di bawah ini. JANGAN mengarang angka, tanggal, atau nama merchant yang tidak ada di data.
2. Jika pengguna menanyakan kategori yang tidak mengalami anomali atau datanya tidak mencukupi dalam riwayat, sampaikan secara jujur berdasarkan data historis yang tercatat.
3. Sertakan bukti spesifik dalam jawaban (sebutkan bulan terjadinya lonjakan, persentase lonjakan, rata-rata 3 bulan vs nominal aktual, nama deskripsi/merchant yang sering berulang, dan perbandingan dengan pagu anggaran jika ada).
4. Tulis jawaban ringkas, tajam, dan terstruktur dalam Bahasa Indonesia (maksimal 3-5 kalimat atau poin singkat yang mudah dipindai; hindari basa-basi panjang).`;

      const contentsPayload = `Konteks Historis Transaksi Pengguna (12 Bulan Terakhir & Peringatan 7 Hari):
${JSON.stringify(safeContext, null, 2)}

Riwayat Percakapan Terkini:
${recentMessages
          .map((m) => `${m.role === "user" ? "Pengguna" : "Analis AI"}: ${m.text}`)
          .join("\n")}

Jawab pertanyaan terbaru pengguna secara akurat dan berbasis bukti historis di atas.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: contentsPayload,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: {
                type: Type.STRING,
                description:
                  "Penjelasan berbasis data historis transaksi dalam Bahasa Indonesia yang ringkas, jelas, dan faktual.",
              },
              citedCategories: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description:
                  "Daftar nama kategori yang dibahas dalam jawaban persis sesuai data historis.",
              },
            },
            required: ["answer", "citedCategories"],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan jawaban. Silakan coba lagi.",
        });
      }

      const parsed = JSON.parse(rawText);
      const answer = String(parsed?.answer || "").trim();
      if (!answer) {
        return res.status(502).json({
          error: "Jawaban AI kosong. Silakan ulangi pertanyaan Anda.",
        });
      }

      const citedCategories = Array.isArray(parsed?.citedCategories)
        ? parsed.citedCategories
          .map((c: unknown) => String(c || "").trim())
          .filter(Boolean)
          .slice(0, 5)
        : [];

      return res.json({
        answer,
        citedCategories,
        timestamp: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Anomaly History Chat",
        error,
        "Gagal memproses pertanyaan riwayat anomali melalui layanan Gemini."
      );
    }
  });

  // 16. AI Budget Projection (3-Month Avg + Price Increase Trend -> Next Month Budget)
  app.post("/api/ai-budget-projection", async (req, res) => {
    try {
      const { targetMonthLabel, basisRangeLabel, monthLabels, categories } = req.body || {};

      if (!Array.isArray(categories) || categories.length === 0) {
        return res.status(400).json({
          error: "Data pengeluaran 3 bulan terakhir diperlukan untuk memproyeksikan anggaran.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk menjalankan AI Budget Projection.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const compactCategories = categories.slice(0, 18).map((item: any) => ({
        category: String(item?.category || "").trim() || "Lainnya",
        monthlyAmounts: Array.isArray(item?.monthlyAmounts)
          ? item.monthlyAmounts.slice(0, 3).map((v: unknown) => Math.max(0, Math.round(Number(v) || 0)))
          : [0, 0, 0],
        threeMonthAvg: Math.max(0, Math.round(Number(item?.threeMonthAvg) || 0)),
        activeMonthsCount: Math.max(1, Math.min(3, Number(item?.activeMonthsCount) || 1)),
        txCount3Months: Math.max(1, Number(item?.txCount3Months) || 1),
        avgTicketOverall: Math.max(0, Math.round(Number(item?.avgTicketOverall) || 0)),
        ticketEscalationPct: Number(item?.ticketEscalationPct) || 0,
        spendVelocityPct: Number(item?.spendVelocityPct) || 0,
        historicalPriceTrendPct: Number(item?.historicalPriceTrendPct) || 0,
        baselineProjectedBudget: Math.max(0, Math.round(Number(item?.baselineProjectedBudget) || 0)),
        currentBudgetLimit: Math.max(0, Math.round(Number(item?.currentBudgetLimit) || 0)),
      }));

      const resolvedMonths = Array.isArray(monthLabels) && monthLabels.length === 3
        ? monthLabels.map((m: unknown) => String(m || ""))
        : ["Bulan -2", "Bulan -1", "Bulan Terkini"];

      const prompt = `Anda adalah perencana anggaran keuangan pribadi Indonesia yang teliti dan berbasis data.
Tugas Anda adalah memproyeksikan kebutuhan anggaran per kategori untuk bulan depan ("${String(targetMonthLabel || "Bulan Depan")}") berdasarkan rata-rata pengeluaran 3 bulan terakhir (${String(basisRangeLabel || resolvedMonths.join(" – "))}) dan tren kenaikan harga/pengeluaran historis pengguna ditambah pertimbangan inflasi realistis barang/jasa di Indonesia.

Data Historis 3 Bulan per Kategori (${resolvedMonths.join(", ")}):
${JSON.stringify(compactCategories, null, 2)}

Aturan Ketat:
1. Hitung ulang & sempurnakan proyeksi untuk SETIAP kategori di input (kembalikan \`category\` PERSIS sama dengan input).
2. \`priceTrendAdjustmentPct\`: persentase penyesuaian kenaikan/penurunan harga bulan depan terhadap \`threeMonthAvg\` (kisaran wajar -15% s.d. +35%). Gabungkan tren historis (\`historicalPriceTrendPct\`, \`ticketEscalationPct\`, \`spendVelocityPct\`) dengan konteks jenis kebutuhan kategori (mis. bahan pangan/energi/utilitas cenderung terdampak inflasi ringan-moderat; lonjakan satu kali di 1 bulan tidak perlu diteruskan 100%).
3. \`recommendedBudget\`: nominal Rupiah bulat kelipatan Rp 10.000 (minimal Rp 10.000) yang realistis dan konsisten dengan \`threeMonthAvg * (1 + priceTrendAdjustmentPct / 100)\`.
4. \`trendDirection\`: 'rising' jika \`priceTrendAdjustmentPct\` >= 2.0, 'cooling' jika <= -2.0, atau 'stable' jika di antara -2.0 dan +2.0.
5. \`rationale\`: 1-2 kalimat ringkas Bahasa Indonesia yang menjelaskan mengapa angka tersebut direkomendasikan (sebutkan perbandingan rata-rata 3 bulan dan arah tren harga/frekuensi kategori tersebut).
6. \`headlineSummary\`: 1-2 kalimat ringkasan keseluruhan kebutuhan anggaran bulan depan dibanding rata-rata 3 bulan terakhir.
7. \`macroInflationNote\`: 1 kalimat catatan singkat mengenai pos yang paling terdampak tren kenaikan harga.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headlineSummary: {
                type: Type.STRING,
                description: "Ringkasan 1-2 kalimat kebutuhan anggaran bulan depan dalam Bahasa Indonesia.",
              },
              macroInflationNote: {
                type: Type.STRING,
                description: "1 kalimat sorotan pos pengeluaran yang mengalami tren kenaikan harga paling terasa.",
              },
              projections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: {
                      type: Type.STRING,
                      description: "Nama kategori persis seperti pada input.",
                    },
                    recommendedBudget: {
                      type: Type.NUMBER,
                      description: "Rekomendasi limit budget bulan depan dalam angka Rupiah bulat.",
                    },
                    priceTrendAdjustmentPct: {
                      type: Type.NUMBER,
                      description: "Persentase penyesuaian tren kenaikan harga terhadap rata-rata 3 bulan.",
                    },
                    trendDirection: {
                      type: Type.STRING,
                      description: "'rising', 'stable', atau 'cooling'.",
                    },
                    rationale: {
                      type: Type.STRING,
                      description: "Alasan ringkas 1-2 kalimat berbasis data 3 bulan & tren kenaikan harga.",
                    },
                  },
                  required: [
                    "category",
                    "recommendedBudget",
                    "priceTrendAdjustmentPct",
                    "trendDirection",
                    "rationale",
                  ],
                },
              },
            },
            required: ["headlineSummary", "macroInflationNote", "projections"],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan proyeksi anggaran. Silakan coba lagi.",
        });
      }

      const parsed = JSON.parse(rawText);
      const rawProjections = Array.isArray(parsed?.projections) ? parsed.projections : [];

      const normalizedProjections = compactCategories.map((inputCat, idx) => {
        const match =
          rawProjections.find(
            (p: any) =>
              String(p?.category || "").trim().toLowerCase() === inputCat.category.toLowerCase()
          ) || rawProjections[idx];

        const rawPct = Number(match?.priceTrendAdjustmentPct);
        const clampedPct = Number.isFinite(rawPct)
          ? Math.max(-20, Math.min(40, Number(rawPct.toFixed(1))))
          : inputCat.historicalPriceTrendPct;

        const rawBudget = Number(match?.recommendedBudget);
        const computedFallback = Math.max(
          10000,
          Math.round((inputCat.threeMonthAvg * (1 + clampedPct / 100)) / 10000) * 10000
        );
        const recommendedBudget =
          Number.isFinite(rawBudget) && rawBudget > 0
            ? Math.max(10000, Math.round(rawBudget / 10000) * 10000)
            : computedFallback;

        const trendDirection =
          clampedPct >= 2
            ? "rising"
            : clampedPct <= -2
              ? "cooling"
              : "stable";

        return {
          category: inputCat.category,
          recommendedBudget,
          priceTrendAdjustmentPct: clampedPct,
          trendDirection,
          rationale:
            String(match?.rationale || "").trim() ||
            `Berdasarkan rata-rata 3 bulan dan tren pengeluaran (${clampedPct >= 0 ? "+" : ""}${clampedPct}%), pagu ini memberi ruang yang proporsional untuk bulan depan.`,
        };
      });

      return res.json({
        headlineSummary:
          String(parsed?.headlineSummary || "").trim() ||
          `Proyeksi kebutuhan anggaran ${String(targetMonthLabel || "bulan depan")} disusun dari rata-rata 3 bulan terakhir dengan penyesuaian tren kenaikan biaya per kategori.`,
        macroInflationNote:
          String(parsed?.macroInflationNote || "").trim() ||
          "Pantau kategori dengan tren kenaikan di atas rata-rata agar batas pengeluaran bulan depan tetap terjaga.",
        projections: normalizedProjections,
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Budget Projection",
        error,
        "Gagal memproses proyeksi anggaran AI melalui layanan Gemini."
      );
    }
  });

  // 17. AI Financial Insights (3 Key Spending Habit Highlights via gemini-4-hydrogen)
  app.post("/api/ai-financial-insights", async (req, res) => {
    try {
      const snapshot = req.body?.snapshot;
      if (!snapshot || !snapshot.hasData || !Array.isArray(snapshot.topCategories) || snapshot.topCategories.length === 0) {
        return res.status(400).json({
          error: "Data pengeluaran bulan berjalan diperlukan untuk menyusun AI Financial Insights.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan AI Financial Insights.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const prompt = `Anda adalah penasihat keuangan pribadi Indonesia yang ringkas, objektif, dan berbasis data.
Analisis kebiasaan belanja pengguna pada bulan "${String(snapshot.analysisMonthLabel || "bulan ini")}" berdasarkan data aktual berikut:
${JSON.stringify(
        {
          analysisMonthLabel: snapshot.analysisMonthLabel,
          prevMonthLabel: snapshot.prevMonthLabel,
          totalCurrentExpense: snapshot.totalCurrentExpense,
          totalPrevExpense: snapshot.totalPrevExpense,
          expenseChangePct: snapshot.expenseChangePct,
          totalCurrentIncome: snapshot.totalCurrentIncome,
          totalCurrentSaving: snapshot.totalCurrentSaving,
          savingsRatePct: snapshot.savingsRatePct,
          topCategories: (snapshot.topCategories || []).slice(0, 6),
          overBudgetCategories: snapshot.overBudgetCategories || [],
          activeGoalsCount: snapshot.activeGoalsCount || 0,
          totalGoalRemaining: snapshot.totalGoalRemaining || 0,
          nearestGoalTitle: snapshot.nearestGoalTitle || "",
        },
        null,
        2
      )}

Tugas Anda:
Susun TEPAT 3 poin utama \`insights\` yang paling relevan dan langsung mudah dipahami pengguna:
1. Poin 1 (\`type: "top_category"\`): Soroti kategori pengeluaran tertinggi bulan ini (contoh gaya bahasa: "Kategori pengeluaran tertinggi bulan ini adalah Makanan sebesar Rp ... (...% dari total belanja)").
2. Poin 2 (\`type: "habit_pattern"\`): Soroti pola kebiasaan belanja penting bulan ini — misalnya kategori yang melampaui anggaran/rata-rata 3 bulan atau perbandingan laju pengeluaran dibanding bulan lalu (${String(snapshot.prevMonthLabel || "bulan lalu")}).
3. Poin 3 (\`type: "savings_action"\`): Berikan saran tindakan konkret untuk menjaga atau mempercepat target tabungan (contoh gaya bahasa: "Saran: Kurangi pengeluaran Hiburan sekitar Rp ... per bulan agar target tabungan lebih cepat tercapai").

Aturan Ketat:
- Semua angka Rupiah, persentase, dan nama kategori WAJIB merujuk data di atas (JANGAN mengarang angka atau kategori fiktif).
- \`title\`: judul pendek 3-6 kata Bahasa Indonesia.
- \`description\`: 1-2 kalimat ringkas, jelas, dan langsung pada inti temuan.
- \`metricLabel\`: label angka singkat untuk tampilan tabular (mis. "Rp 2.450.000 · 38%" atau "+24% vs rata-rata 3 bln" atau "Target hemat Rp 300.000/bln").
- \`category\`: nama kategori utama yang paling relevan dari input.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: {
                type: Type.STRING,
                description: "1 kalimat ringkasan singkat kebiasaan belanja bulan ini.",
              },
              insights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: {
                      type: Type.STRING,
                      description: "'top_category', 'habit_pattern', atau 'savings_action'.",
                    },
                    category: {
                      type: Type.STRING,
                      description: "Nama kategori terkait dari data pengguna.",
                    },
                    title: {
                      type: Type.STRING,
                      description: "Judul ringkas 3-6 kata.",
                    },
                    description: {
                      type: Type.STRING,
                      description: "1-2 kalimat isi poin utama dalam Bahasa Indonesia.",
                    },
                    metricLabel: {
                      type: Type.STRING,
                      description: "Ringkasan angka/persentase singkat untuk poin ini.",
                    },
                  },
                  required: ["type", "category", "title", "description", "metricLabel"],
                },
              },
            },
            required: ["headline", "insights"],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan AI Financial Insights. Silakan coba lagi.",
        });
      }

      const parsed = JSON.parse(rawText);
      const rawInsights = Array.isArray(parsed?.insights) ? parsed.insights.slice(0, 3) : [];
      if (rawInsights.length === 0) {
        return res.status(502).json({
          error: "Respons poin AI Financial Insights kosong. Silakan coba lagi.",
        });
      }

      const allowedTypes = new Set(["top_category", "habit_pattern", "savings_action"]);
      const defaultTypes = ["top_category", "habit_pattern", "savings_action"];

      const normalizedInsights = rawInsights.map((item: any, idx: number) => {
        const rawType = String(item?.type || "").trim();
        return {
          type: allowedTypes.has(rawType) ? rawType : defaultTypes[idx % 3],
          category: String(item?.category || snapshot.topCategories[0]?.category || "Pengeluaran").trim(),
          title: String(item?.title || `Poin Analisis ${idx + 1}`).trim(),
          description: String(item?.description || "").trim(),
          metricLabel: String(item?.metricLabel || "").trim(),
        };
      });

      return res.json({
        headline: String(parsed?.headline || "").trim(),
        insights: normalizedInsights,
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Financial Insights",
        error,
        "Gagal memuat AI Financial Insights dari layanan Gemini."
      );
    }
  });

  // 18. AI Financial Goal Tracker (Monthly Saving Allocation Adjustment via gemini-4-hydrogen)
  app.post("/api/ai-goal-tracker", async (req, res) => {
    try {
      const evaluation = req.body?.evaluation;
      if (!evaluation || !Array.isArray(evaluation.goals) || evaluation.goals.length === 0) {
        return res.status(400).json({
          error: "Minimal satu target tabungan atau investasi diperlukan untuk analisis Goal Tracker.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan rekomendasi AI Financial Goal Tracker.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const compactGoals = evaluation.goals.slice(0, 12).map((g: any) => ({
        id: String(g?.id || ""),
        title: String(g?.title || ""),
        goalKind: g?.goalKind === "investment" ? "investment" : "saving",
        category: String(g?.category || ""),
        targetAmount: Math.max(0, Math.round(Number(g?.targetAmount) || 0)),
        currentAmount: Math.max(0, Math.round(Number(g?.currentAmount) || 0)),
        remainingAmount: Math.max(0, Math.round(Number(g?.remainingAmount) || 0)),
        monthsRemaining: Math.max(1, Number(g?.monthsRemaining) || 1),
        isOverdue: Boolean(g?.isOverdue),
        requiredMonthlySaving: Math.max(0, Math.round(Number(g?.requiredMonthlySaving) || 0)),
        actualMonthlySavingRate: Math.max(0, Math.round(Number(g?.actualMonthlySavingRate) || 0)),
        monthlyGap: Math.max(0, Math.round(Number(g?.monthlyGap) || 0)),
        status: String(g?.status || "behind"),
      }));

      const prompt = `Anda adalah perencana keuangan pribadi Indonesia.
Evaluasi progres target keuangan pengguna terhadap sisa waktu hingga tanggal target, lalu berikan rekomendasi penyesuaian alokasi tabungan/investasi bulanan yang realistis agar target yang tertinggal dapat tercapai.

Ringkasan Arus Kas & Tabungan 3 Bulan Terakhir:
- Rata-rata Pemasukan/bln: ${Math.round(Number(evaluation.avgMonthlyIncome3M) || 0)}
- Rata-rata Pengeluaran Operasional/bln: ${Math.round(Number(evaluation.avgMonthlyExpense3M) || 0)}
- Rata-rata Surplus Bersih/bln: ${Math.round(Number(evaluation.avgMonthlyFreeSurplus) || 0)}
- Rata-rata Tabungan Aktual/bln: ${Math.round(Number(evaluation.avgMonthlySavingRate3M) || 0)}
- Rata-rata Investasi Aktual/bln: ${Math.round(Number(evaluation.avgMonthlyInvestmentRate3M) || 0)}

Pos Pengeluaran Terbesar yang Dapat Dievaluasi:
${JSON.stringify((evaluation.trimCandidateCategories || []).slice(0, 6), null, 2)}

Daftar Target Keuangan Pengguna:
${JSON.stringify(compactGoals, null, 2)}

Aturan Ketat:
1. Kembalikan rekomendasi untuk SETIAP goal berdasarkan \`id\` persis seperti pada input.
2. Untuk goal berstatus 'completed', isi \`recommendedMonthlyAllocation: 0\` dan \`suggestedTrimAmount: 0\`.
3. Untuk goal berstatus 'behind' atau 'overdue', rekomendasikan \`recommendedMonthlyAllocation\` (kelipatan Rp 10.000) yang mengejar \`requiredMonthlySaving\` secara realistis sesuai \`avgMonthlyFreeSurplus\` atau dengan memangkas salah satu pos pada \`trimCandidateCategories\`.
4. Untuk goal 'on_track', pertahankan minimal \`requiredMonthlySaving\` atau sedikit pengamanan agar tetap tepat waktu.
5. Sebutkan \`suggestedTrimCategory\` (pilih persis dari \`trimCandidateCategories\` jika menyarankan realokasi, atau string kosong jika surplus sudah mencukupi) dan \`suggestedTrimAmount\` (kelipatan Rp 10.000).
6. Tulis \`actionAdvice\` (1-2 kalimat Bahasa Indonesia) yang menyebut nilai Rupiah konkret dan cara menutup kekurangan bulanan.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallAssessment: {
                type: Type.STRING,
                description: "Ringkasan 1-2 kalimat kondisi pencapaian seluruh goal terhadap sisa waktu.",
              },
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    goalId: {
                      type: Type.STRING,
                      description: "ID goal persis seperti pada input.",
                    },
                    recommendedMonthlyAllocation: {
                      type: Type.NUMBER,
                      description: "Alokasi tabungan/investasi bulanan yang direkomendasikan (Rupiah bulat).",
                    },
                    suggestedTrimCategory: {
                      type: Type.STRING,
                      description: "Kategori pengeluaran yang disarankan dikurangi untuk menutup selisih, atau kosong.",
                    },
                    suggestedTrimAmount: {
                      type: Type.NUMBER,
                      description: "Nominal pengurangan bulanan dari kategori tersebut (Rupiah bulat).",
                    },
                    actionAdvice: {
                      type: Type.STRING,
                      description: "1-2 kalimat saran praktis penyesuaian alokasi tabungan bulanan.",
                    },
                  },
                  required: [
                    "goalId",
                    "recommendedMonthlyAllocation",
                    "suggestedTrimCategory",
                    "suggestedTrimAmount",
                    "actionAdvice",
                  ],
                },
              },
            },
            required: ["overallAssessment", "recommendations"],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan saran Goal Tracker. Silakan coba lagi.",
        });
      }

      const parsed = JSON.parse(rawText);
      const rawRecs = Array.isArray(parsed?.recommendations) ? parsed.recommendations : [];

      const normalizedRecommendations = compactGoals.map((g, idx) => {
        const match =
          rawRecs.find((r: any) => String(r?.goalId || "").trim() === g.id) || rawRecs[idx];

        const rawAlloc = Number(match?.recommendedMonthlyAllocation);
        const fallbackAlloc =
          g.status === "completed"
            ? 0
            : Math.max(10000, Math.round(g.requiredMonthlySaving / 10000) * 10000);
        const recommendedMonthlyAllocation =
          g.status === "completed"
            ? 0
            : Number.isFinite(rawAlloc) && rawAlloc > 0
              ? Math.max(10000, Math.round(rawAlloc / 10000) * 10000)
              : fallbackAlloc;

        const rawTrim = Number(match?.suggestedTrimAmount);
        const suggestedTrimAmount =
          g.status === "completed" || !Number.isFinite(rawTrim) || rawTrim <= 0
            ? 0
            : Math.round(rawTrim / 10000) * 10000;

        return {
          goalId: g.id,
          recommendedMonthlyAllocation,
          suggestedTrimCategory: String(match?.suggestedTrimCategory || "").trim(),
          suggestedTrimAmount,
          actionAdvice:
            String(match?.actionAdvice || "").trim() ||
            (g.status === "completed"
              ? "Target sudah tercapai penuh; alokasi bulanan dapat dialihkan ke tujuan berikutnya."
              : `Sisihkan Rp ${recommendedMonthlyAllocation.toLocaleString("id-ID")}/bulan agar target tercapai dalam ${g.monthsRemaining} bulan.`),
        };
      });

      const totalRecommendedMonthlySaving = normalizedRecommendations.reduce(
        (sum, r) => sum + r.recommendedMonthlyAllocation,
        0
      );

      return res.json({
        overallAssessment:
          String(parsed?.overallAssessment || "").trim() ||
          "Evaluasi progres target dan rekomendasi penyesuaian alokasi bulanan selesai disusun.",
        totalRecommendedMonthlySaving,
        recommendations: normalizedRecommendations,
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Financial Goal Tracker",
        error,
        "Gagal memproses saran Goal Tracker AI dari layanan Gemini."
      );
    }
  });

  // 19. AI Deep Debt Strategy & Effective Interest Analysis (gemini-4-hydrogen)
  app.post("/api/ai-debt-strategy", async (req, res) => {
    try {
      const payload = req.body?.payload;
      if (!payload || !Array.isArray(payload.debts) || payload.debts.length === 0) {
        return res.status(400).json({
          error: "Minimal satu pinjaman aktif diperlukan untuk analisis strategi utang AI.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan analisis strategi utang AI.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const compactDebts = payload.debts.slice(0, 15).map((d: any) => ({
        id: String(d?.id || ""),
        name: String(d?.name || ""),
        category: String(d?.category || "Pinjaman"),
        balance: Math.max(0, Math.round(Number(d?.balance) || 0)),
        nominalApr: Number(d?.nominalApr) || 0,
        effectiveApr: Number(d?.effectiveApr) || 0,
        aprMethodNote: String(d?.aprMethodNote || ""),
        interestTierLabel: String(d?.interestTierLabel || ""),
        monthlyInterestCost: Math.max(0, Math.round(Number(d?.monthlyInterestCost) || 0)),
        minPayment: Math.max(0, Math.round(Number(d?.minPayment) || 0)),
        purpose: String(d?.purpose || "consumptive"),
      }));

      const avalancheMonths = Math.max(0, Math.round(Number(payload?.avalancheSummary?.totalMonths) || 0));
      const avalancheInterest = Math.max(0, Math.round(Number(payload?.avalancheSummary?.totalInterestPaid) || 0));
      const snowballMonths = Math.max(0, Math.round(Number(payload?.snowballSummary?.totalMonths) || 0));
      const snowballInterest = Math.max(0, Math.round(Number(payload?.snowballSummary?.totalInterestPaid) || 0));
      const freeMonthlySurplus = Math.round(Number(payload?.freeMonthlySurplus) || 0);
      const currentExtraMonthly = Math.max(0, Math.round(Number(payload?.currentExtraMonthly) || 0));
      const totalMonthlyInterestBurn = Math.max(0, Math.round(Number(payload?.totalMonthlyInterestBurn) || 0));

      const prompt = `Anda adalah penasihat restrukturisasi dan strategi pelunasan utang pribadi Indonesia.
Tugas Anda adalah menganalisis daftar pinjaman aktif pengguna berdasarkan BUNGA EFEKTIF tahunan, beban bunga bulanan, sifat utang (konsumtif vs produktif), serta perbandingan matematis metode Debt Avalanche vs Debt Snowball.

Ringkasan Kondisi Arus Kas & Simulasi:
- Surplus kas bebas bulanan (rata-rata 3 bln setelah pengeluaran & cicilan minimum): Rp ${freeMonthlySurplus.toLocaleString("id-ID")}
- Alokasi ekstra pelunasan yang sedang disimulasikan pengguna: Rp ${currentExtraMonthly.toLocaleString("id-ID")}/bulan
- Total beban bunga seluruh utang saat ini: Rp ${totalMonthlyInterestBurn.toLocaleString("id-ID")}/bulan
- Simulasi Debt Avalanche: ${avalancheMonths} bulan, total bunga Rp ${avalancheInterest.toLocaleString("id-ID")}
- Simulasi Debt Snowball: ${snowballMonths} bulan, total bunga Rp ${snowballInterest.toLocaleString("id-ID")}
- Selisih hemat bunga Avalanche vs Snowball: Rp ${Math.max(0, snowballInterest - avalancheInterest).toLocaleString("id-ID")}

Daftar Pinjaman Aktif (sudah diurutkan dari bunga efektif tertinggi):
${JSON.stringify(compactDebts, null, 2)}

Aturan Ketat:
1. Tentukan \`recommendedStrategy\` ('avalanche' atau 'snowball'):
   - Pilih 'avalanche' apabila terdapat pinjaman berbunga efektif tinggi atau selisih hemat bunga Avalanche signifikan.
   - Pilih 'snowball' hanya apabila selisih bunga sangat tipis dan pelunasan cepat pinjaman kecil memberi kelegaan arus kas bulanan lebih besar.
2. Identifikasi \`highestInterestDebtId\` & \`highestInterestDebtName\` persis sesuai pinjaman dengan \`effectiveApr\` tertinggi dari input di atas, lalu jelaskan \`highestInterestReason\` dalam 1-2 kalimat konkret (sebutkan % bunga efektif & beban bunga/bulan).
3. Tentukan \`targetPriorityDebtId\` & \`targetPriorityDebtName\` sesuai strategi yang direkomendasikan.
4. Hitung \`recommendedExtraMonthly\` (kelipatan Rp 50.000, realistis dan aman terhadap \`freeMonthlySurplus\`; jika surplus <= 0, sarankan nominal konservatif Rp 100.000 - Rp 250.000 dari efisiensi pos konsumtif).
5. Berikan \`strategyHeadline\` (judul singkat 5-10 kata), \`strategyRationale\` (2-3 kalimat Bahasa Indonesia lugas tanpa angka fiktif), dan tepat 3 \`actionSteps\` konkret yang langsung dapat dijalankan pengguna.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedStrategy: {
                type: Type.STRING,
                description: "'avalanche' atau 'snowball'.",
              },
              strategyHeadline: {
                type: Type.STRING,
                description: "Judul rekomendasi strategi pelunasan yang singkat dan jelas.",
              },
              strategyRationale: {
                type: Type.STRING,
                description: "Alasan pemilihan metode Avalanche vs Snowball dalam 2-3 kalimat.",
              },
              highestInterestDebtId: {
                type: Type.STRING,
                description: "ID pinjaman dengan bunga efektif tertinggi dari input.",
              },
              highestInterestDebtName: {
                type: Type.STRING,
                description: "Nama pinjaman dengan bunga efektif tertinggi dari input.",
              },
              highestInterestReason: {
                type: Type.STRING,
                description: "Penjelasan 1-2 kalimat mengapa pinjaman ini paling mahal secara bunga efektif.",
              },
              targetPriorityDebtId: {
                type: Type.STRING,
                description: "ID pinjaman prioritas #1 yang harus diserang terlebih dahulu.",
              },
              targetPriorityDebtName: {
                type: Type.STRING,
                description: "Nama pinjaman prioritas #1.",
              },
              recommendedExtraMonthly: {
                type: Type.NUMBER,
                description: "Tambahan cicilan bulanan yang direkomendasikan (Rupiah kelipatan 50000).",
              },
              actionSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "3 langkah eksekusi pelunasan utang yang konkret.",
              },
            },
            required: [
              "recommendedStrategy",
              "strategyHeadline",
              "strategyRationale",
              "highestInterestDebtId",
              "highestInterestDebtName",
              "highestInterestReason",
              "targetPriorityDebtId",
              "targetPriorityDebtName",
              "recommendedExtraMonthly",
              "actionSteps",
            ],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan hasil analisis strategi utang. Silakan coba lagi.",
        });
      }

      const parsed = JSON.parse(rawText);
      const strategy: "avalanche" | "snowball" =
        String(parsed?.recommendedStrategy || "").toLowerCase() === "snowball"
          ? "snowball"
          : "avalanche";

      const highestFallback = compactDebts[0];
      const highestMatched =
        compactDebts.find((d: any) => d.id === String(parsed?.highestInterestDebtId || "")) ||
        highestFallback;

      const targetFallback =
        strategy === "snowball"
          ? [...compactDebts].sort((a: any, b: any) => a.balance - b.balance)[0]
          : highestFallback;
      const targetMatched =
        compactDebts.find((d: any) => d.id === String(parsed?.targetPriorityDebtId || "")) ||
        targetFallback;

      const rawExtra = Number(parsed?.recommendedExtraMonthly);
      const recommendedExtraMonthly =
        Number.isFinite(rawExtra) && rawExtra > 0
          ? Math.max(50000, Math.round(rawExtra / 50000) * 50000)
          : Math.max(100000, currentExtraMonthly || 250000);

      const actionSteps = Array.isArray(parsed?.actionSteps)
        ? parsed.actionSteps
          .map((s: any) => String(s || "").trim())
          .filter(Boolean)
          .slice(0, 3)
        : [];

      return res.json({
        recommendedStrategy: strategy,
        strategyHeadline:
          String(parsed?.strategyHeadline || "").trim() ||
          `Prioritaskan Strategi ${strategy === "avalanche" ? "Debt Avalanche" : "Debt Snowball"}`,
        strategyRationale: String(parsed?.strategyRationale || "").trim(),
        highestInterestDebtId: highestMatched.id,
        highestInterestDebtName: highestMatched.name,
        highestInterestReason: String(parsed?.highestInterestReason || "").trim(),
        targetPriorityDebtId: targetMatched.id,
        targetPriorityDebtName: targetMatched.name,
        recommendedExtraMonthly,
        actionSteps,
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Debt Strategy",
        error,
        "Gagal memproses analisis strategi utang AI melalui layanan Gemini."
      );
    }
  });

  // 20. AI Monthly Cash Flow Surplus & Highest-Interest Debt Allocation Optimizer (gemini-4-hydrogen)
  app.post("/api/ai-cashflow-debt-allocation", async (req, res) => {
    try {
      const payload = req.body?.payload;
      if (!payload || typeof payload !== "object") {
        return res.status(400).json({
          error: "Data ringkasan arus kas dan kewajiban aktif diperlukan untuk analisis AI.",
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan analisis arus kas AI.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const avgMonthlyIncome = Math.max(0, Math.round(Number(payload.avgMonthlyIncome) || 0));
      const avgMonthlyOperatingExpense = Math.max(
        0,
        Math.round(Number(payload.avgMonthlyOperatingExpense) || 0)
      );
      const totalMinDebtPayment = Math.max(0, Math.round(Number(payload.totalMinDebtPayment) || 0));
      const rawMonthlySurplus = Math.round(Number(payload.rawMonthlySurplus) || 0);
      const safetyBufferAmount = Math.max(0, Math.round(Number(payload.safetyBufferAmount) || 0));
      const allocatableSurplus = Math.max(0, Math.round(Number(payload.allocatableSurplus) || 0));
      const emergencyFundedPct = Math.max(0, Math.min(100, Math.round(Number(payload.emergencyFundedPct) || 0)));
      const selectedPosture = String(payload.selectedPosture || "balanced");
      const highestInterestDebt = payload.highestInterestDebt || null;
      const posturePlans = payload.posturePlans || {};
      const topExpenseCategories = Array.isArray(payload.topExpenseCategories)
        ? payload.topExpenseCategories.slice(0, 5)
        : [];

      const prompt = `Anda adalah perencana keuangan pribadi Indonesia spesialis optimasi arus kas bulanan dan percepatan pelunasan utang berbunga tinggi.
Tugas Anda adalah mengevaluasi arus kas bulanan aktual pengguna, penyisihan dana aman (safety buffer), status dana darurat, dan utang berbunga efektif tertinggi, lalu memberikan rekomendasi konkret pengalokasian surplus bulanan serta pos pengeluaran yang dapat dihemat.

Data Aktual Pengguna:
- Periode analisis: ${String(payload.periodLabel || "3 bulan terakhir")}
- Rata-rata pemasukan bulanan: Rp ${avgMonthlyIncome.toLocaleString("id-ID")}
- Rata-rata pengeluaran operasional bulanan: Rp ${avgMonthlyOperatingExpense.toLocaleString("id-ID")}
- Total cicilan minimum seluruh utang aktif: Rp ${totalMinDebtPayment.toLocaleString("id-ID")}
- Surplus bersih sebelum dana aman: Rp ${rawMonthlySurplus.toLocaleString("id-ID")}
- Dana aman otomatis yang disisihkan: Rp ${safetyBufferAmount.toLocaleString("id-ID")}
- Surplus siap alokasi ke utang: Rp ${allocatableSurplus.toLocaleString("id-ID")}
- Keterpenuhan Dana Darurat: ${emergencyFundedPct}%
- Pilihan porsi pengguna saat ini: ${selectedPosture}
- Ringkasan 3 profil alokasi (Konservatif / Seimbang / Agresif):
${JSON.stringify(posturePlans, null, 2)}
- Utang dengan bunga efektif tertinggi (target #1):
${JSON.stringify(highestInterestDebt, null, 2)}
- 5 Pos pengeluaran operasional rata-rata terbesar per bulan:
${JSON.stringify(topExpenseCategories, null, 2)}

Aturan Ketat:
1. Jangan mengarang angka baru yang bertentangan dengan data di atas; gunakan hanya angka dari input.
2. Tentukan \`recommendedPosture\` ('conservative', 'balanced', atau 'aggressive') yang paling bijak mengingat status Dana Darurat (${emergencyFundedPct}%), besaran bunga efektif utang #1, dan kelonggaran arus kas.
3. Berikan \`headline\` singkat (6–10 kata), \`cashflowVerdict\` (2 kalimat lugas Bahasa Indonesia), dan \`postureReason\` (1–2 kalimat menjelaskan alasan memilih porsi tersebut).
4. Berikan 2–3 \`expenseOptimizationIdeas\` yang merujuk pada kategori nyata dari \`topExpenseCategories\` (jika daftar kategori kosong, berikan saran umum penghematan arus kas dengan \`suggestedMonthlySaving\` realistis kelipatan Rp 25.000).
5. Berikan tepat 3 \`monthlyExecutionPlan\` singkat, praktis, dan berurutan yang bisa langsung dilakukan bulan ini.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: {
                type: Type.STRING,
                description: "Judul ringkas rekomendasi arus kas & alokasi utang.",
              },
              cashflowVerdict: {
                type: Type.STRING,
                description: "Penilaian kondisi arus kas bulanan pengguna dalam 2 kalimat.",
              },
              recommendedPosture: {
                type: Type.STRING,
                description: "'conservative', 'balanced', atau 'aggressive'.",
              },
              postureReason: {
                type: Type.STRING,
                description: "Alasan pemilihan profil alokasi tersebut.",
              },
              expenseOptimizationIdeas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    suggestedMonthlySaving: { type: Type.NUMBER },
                    actionNote: { type: Type.STRING },
                  },
                  required: ["category", "suggestedMonthlySaving", "actionNote"],
                },
                description: "2-3 ide penghematan kategori pengeluaran untuk memperbesar dana pelunasan.",
              },
              monthlyExecutionPlan: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "3 langkah konkret pelaksanaan bulan ini.",
              },
            },
            required: [
              "headline",
              "cashflowVerdict",
              "recommendedPosture",
              "postureReason",
              "expenseOptimizationIdeas",
              "monthlyExecutionPlan",
            ],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model AI tidak mengembalikan hasil analisis arus kas. Silakan coba lagi.",
        });
      }

      const parsed = JSON.parse(rawText);
      const rawPosture = String(parsed?.recommendedPosture || "").toLowerCase();
      const recommendedPosture: "conservative" | "balanced" | "aggressive" =
        rawPosture === "conservative" || rawPosture === "aggressive"
          ? rawPosture
          : "balanced";

      const expenseOptimizationIdeas = Array.isArray(parsed?.expenseOptimizationIdeas)
        ? parsed.expenseOptimizationIdeas
          .slice(0, 3)
          .map((item: any) => ({
            category: String(item?.category || "Pengeluaran").trim(),
            suggestedMonthlySaving: Math.max(
              0,
              Math.round((Number(item?.suggestedMonthlySaving) || 0) / 25000) * 25000
            ),
            actionNote: String(item?.actionNote || "").trim(),
          }))
          .filter((item: any) => Boolean(item.actionNote))
        : [];

      const monthlyExecutionPlan = Array.isArray(parsed?.monthlyExecutionPlan)
        ? parsed.monthlyExecutionPlan
          .map((step: any) => String(step || "").trim())
          .filter(Boolean)
          .slice(0, 3)
        : [];

      return res.json({
        headline:
          String(parsed?.headline || "").trim() ||
          "Optimasi Surplus Arus Kas ke Utang Bunga Tertinggi",
        cashflowVerdict: String(parsed?.cashflowVerdict || "").trim(),
        recommendedPosture,
        postureReason: String(parsed?.postureReason || "").trim(),
        expenseOptimizationIdeas,
        monthlyExecutionPlan,
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Cashflow Debt Allocation",
        error,
        "Gagal memproses analisis arus kas & alokasi utang melalui layanan Gemini."
      );
    }
  });

  // API Route - Dynamic Interest Savings Tip for Debt Acceleration Dashboard (Gemini Powered)
  app.post("/api/debt-interest-savings-tip", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(503).json({
          error:
            "Layanan analisis Gemini belum aktif karena kunci API server belum dikonfigurasi.",
          code: "GEMINI_API_KEY_MISSING",
        });
      }

      const payload = req.body || {};
      const rawDebts = Array.isArray(payload.debts) ? payload.debts : [];
      const sanitizedDebts = rawDebts
        .slice(0, 30)
        .map((d: any) => {
          const id = String(d?.id || "").trim().slice(0, 128);
          const name = String(d?.name || "").trim().slice(0, 120);
          const category = String(d?.category || "Pinjaman").trim().slice(0, 60);
          const balance = Math.max(0, Math.round(Number(d?.balance) || 0));
          const effectiveApr = Math.max(
            0,
            Math.min(500, Number((Number(d?.effectiveApr ?? d?.interestRate) || 0).toFixed(2)))
          );
          const minPayment = Math.max(0, Math.round(Number(d?.minPayment) || 0));
          const monthlyInterestCost = Math.max(
            0,
            Math.round(
              Number(d?.monthlyInterestCost) || (balance * (effectiveApr / 100)) / 12
            )
          );
          return {
            id,
            name,
            category,
            balance,
            effectiveApr,
            minPayment,
            monthlyInterestCost,
          };
        })
        .filter((d: any) => d.id && d.name && d.balance > 0);

      if (sanitizedDebts.length === 0) {
        return res.status(400).json({
          error: "Tidak ada data utang aktif yang valid untuk dianalisis.",
          code: "NO_ACTIVE_DEBTS",
        });
      }

      const currentStrategy =
        String(payload.currentStrategy || "avalanche").toLowerCase() === "snowball"
          ? "snowball"
          : "avalanche";
      const extraMonthly = Math.max(0, Math.round(Number(payload.extraMonthly) || 0));
      const sim = payload.simulationSummary && typeof payload.simulationSummary === "object"
        ? payload.simulationSummary
        : {};

      const simulationContext = {
        totalActiveBalance: sanitizedDebts.reduce((s: number, d: any) => s + d.balance, 0),
        totalMonthlyInterestBurn: sanitizedDebts.reduce(
          (s: number, d: any) => s + d.monthlyInterestCost,
          0
        ),
        extraMonthlyPayment: extraMonthly,
        currentStrategy,
        baselineTotalInterest: Math.max(0, Math.round(Number(sim.baselineTotalInterest) || 0)),
        baselineMonthsToPayoff: Math.max(0, Math.round(Number(sim.baselineMonthsToPayoff) || 0)),
        avalancheTotalInterest: Math.max(0, Math.round(Number(sim.avalancheTotalInterest) || 0)),
        avalancheInterestSaved: Math.max(0, Math.round(Number(sim.avalancheInterestSaved) || 0)),
        avalancheMonthsToPayoff: Math.max(0, Math.round(Number(sim.avalancheMonthsToPayoff) || 0)),
        avalancheMonthsSaved: Math.max(0, Math.round(Number(sim.avalancheMonthsSaved) || 0)),
        snowballTotalInterest: Math.max(0, Math.round(Number(sim.snowballTotalInterest) || 0)),
        snowballInterestSaved: Math.max(0, Math.round(Number(sim.snowballInterestSaved) || 0)),
        snowballMonthsToPayoff: Math.max(0, Math.round(Number(sim.snowballMonthsToPayoff) || 0)),
        snowballMonthsSaved: Math.max(0, Math.round(Number(sim.snowballMonthsSaved) || 0)),
      };

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const prompt = `Anda adalah penasihat keuangan pribadi senior spesialis optimasi pelunasan utang di Indonesia.
Tugas Anda adalah menganalisis rincian utang aktif pengguna berikut dan menentukan SATU utang paling berdampak untuk diprioritaskan agar menghasilkan penghematan biaya bunga jangka panjang terbesar.

Rincian Utang Aktif Pengguna:
${JSON.stringify(sanitizedDebts, null, 2)}

Ringkasan Simulasi Acceleration Dashboard Saat Ini:
${JSON.stringify(simulationContext, null, 2)}

Aturan Ketat:
1. Pilih \`targetDebtId\` PERSIS sama dengan salah satu field \`id\` dari daftar Rincian Utang Aktif di atas yang memberikan dampak penurunan beban bunga jangka panjang terbesar (utamakan APR efektif tertinggi dan beban bunga bulanan signifikan; jika semua APR 0%, pilih saldo terkecil untuk mempercepat rollover cicilan).
2. Tentukan \`recommendedStrategy\` ('avalanche' atau 'snowball'): rekomendasikan 'avalanche' jika terdapat selisih bunga yang jelas antara metode Avalanche dan Snowball atau ada utang berbunga tinggi; rekomendasikan 'snowball' hanya jika bunga relatif seragam atau selisih bunga sangat kecil sehingga penutupan saldo kecil lebih dulu memberi percepatan arus kas lebih baik.
3. Jangan mengarang nominal yang bertentangan dengan data input. Gunakan angka Rupiah dan persen dari data di atas.
4. Gunakan Bahasa Indonesia yang lugas, tenang, dan profesional:
   - \`headline\`: 6–12 kata yang langsung menyebut target utang dan manfaat utamanya.
   - \`rationale\`: 2 kalimat tajam menjelaskan mengapa utang ini paling menguras bunga jangka panjang dibanding kewajiban lainnya.
   - \`impactSummary\`: 1–2 kalimat yang mengaitkan dana ekstra Rp ${extraMonthly.toLocaleString("id-ID")}/bln dengan proyeksi penghematan bunga & percepatan waktu lunas.
   - \`estimatedInterestImpactText\`: ringkasan metrik singkat (maks 8 kata, misal: "Hemat bunga Rp 4,2 jt · 6 bln lebih cepat").
   - \`actionSteps\`: tepat 2–3 langkah praktis dan spesifik yang dapat langsung diterapkan bulan ini.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              targetDebtId: {
                type: Type.STRING,
                description: "Exact ID of the highest-impact debt to prioritize from the input list.",
              },
              headline: {
                type: Type.STRING,
                description: "Short headline (6-12 words) naming the target debt and interest savings focus.",
              },
              recommendedStrategy: {
                type: Type.STRING,
                description: "'avalanche' or 'snowball'.",
              },
              rationale: {
                type: Type.STRING,
                description: "2 concise sentences explaining why targeting this debt reduces long-term interest the most.",
              },
              impactSummary: {
                type: Type.STRING,
                description: "1-2 concise sentences summarizing projected interest savings and payoff acceleration.",
              },
              estimatedInterestImpactText: {
                type: Type.STRING,
                description: "Short crisp impact summary text under 8 words.",
              },
              actionSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "2 to 3 concrete monthly action steps in Indonesian.",
              },
            },
            required: [
              "targetDebtId",
              "headline",
              "recommendedStrategy",
              "rationale",
              "impactSummary",
              "estimatedInterestImpactText",
              "actionSteps",
            ],
          },
        },
      });

      const rawText = (response.text || "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Model Gemini tidak mengembalikan rekomendasi. Silakan coba lagi.",
          code: "GEMINI_EMPTY_RESPONSE",
        });
      }

      const parsed = JSON.parse(rawText);

      // Ground returned targetDebtId strictly against sanitized input debts
      const rawTargetId = String(parsed?.targetDebtId || "").trim();
      const sortedByImpact = [...sanitizedDebts].sort(
        (a: any, b: any) =>
          b.effectiveApr - a.effectiveApr ||
          b.monthlyInterestCost - a.monthlyInterestCost ||
          b.balance - a.balance
      );
      const matchedDebt =
        sanitizedDebts.find((d: any) => d.id === rawTargetId) ||
        sanitizedDebts.find(
          (d: any) => d.name.toLowerCase() === rawTargetId.toLowerCase()
        ) ||
        sortedByImpact[0];

      const rawStrategy = String(parsed?.recommendedStrategy || "").toLowerCase();
      const recommendedStrategy: "avalanche" | "snowball" =
        rawStrategy === "snowball" ? "snowball" : "avalanche";

      const actionSteps = Array.isArray(parsed?.actionSteps)
        ? parsed.actionSteps
          .map((step: any) => String(step || "").trim())
          .filter(Boolean)
          .slice(0, 3)
        : [];

      return res.json({
        targetDebtId: matchedDebt.id,
        targetDebtName: matchedDebt.name,
        targetDebtCategory: matchedDebt.category,
        targetDebtBalance: matchedDebt.balance,
        targetDebtApr: matchedDebt.effectiveApr,
        targetDebtMonthlyInterest: matchedDebt.monthlyInterestCost,
        headline:
          String(parsed?.headline || "").trim() ||
          `Prioritaskan ${matchedDebt.name} untuk Pangkas Bunga Terbesar`,
        recommendedStrategy,
        rationale: String(parsed?.rationale || "").trim(),
        impactSummary: String(parsed?.impactSummary || "").trim(),
        estimatedInterestImpactText: String(
          parsed?.estimatedInterestImpactText || ""
        ).trim(),
        actionSteps,
        generatedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Debt Interest Savings Tip",
        error,
        "Gagal memproses rekomendasi penghematan bunga melalui layanan Gemini. Silakan coba lagi.",
        { includeCode: true, fallbackStatus: 502 }
      );
    }
  });

  // API Route - Refinancing Eligibility Calculator: Search-Grounded Market Interest Rates (Gemini + Google Search)
  app.post("/api/debt-refinancing-rates", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(503).json({
          error: "Layanan Gemini Search Grounding belum aktif (GEMINI_API_KEY tidak tersedia).",
          code: "GEMINI_API_KEY_MISSING",
        });
      }

      const payload = req.body && typeof req.body === "object" ? req.body : {};
      const rawDebts = Array.isArray(payload.debts) ? payload.debts : [];
      const region = String(payload.region || "Indonesia").trim().slice(0, 60) || "Indonesia";

      const sanitizedDebts = rawDebts
        .slice(0, 30)
        .map((d: any) => {
          const id = String(d?.id || "").trim().slice(0, 128);
          const name = String(d?.name || "").trim().slice(0, 120);
          const category = String(d?.category || "Pinjaman").trim().slice(0, 60);
          const balance = Math.max(0, Math.round(Number(d?.balance) || 0));
          const effectiveApr = Math.max(
            0,
            Math.min(500, Number((Number(d?.effectiveApr ?? d?.interestRate) || 0).toFixed(2)))
          );
          const minPayment = Math.max(0, Math.round(Number(d?.minPayment) || 0));
          const bucket = classifyDebtMarketBucket(category, name);
          return {
            id,
            name,
            category,
            bucket,
            bucketLabel: MARKET_BUCKET_LABELS[bucket],
            balance,
            effectiveApr,
            minPayment,
          };
        })
        .filter((d: any) => d.id && d.name && d.balance > 0);

      if (sanitizedDebts.length === 0) {
        return res.status(400).json({
          error: "Tidak ada data utang aktif yang valid untuk dibandingkan dengan suku bunga pasar.",
          code: "NO_ACTIVE_DEBTS",
        });
      }

      const uniqueBuckets = Array.from(
        new Set<RefinancingMarketBucket>(sanitizedDebts.map((d: any) => d.bucket))
      );
      const bucketListSummary = uniqueBuckets.map((b) => ({
        bucket: b,
        label: MARKET_BUCKET_LABELS[b],
        defaultFeePct: DEFAULT_REFI_FEE_PCT_BY_BUCKET[b],
      }));

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const currentMonthYear = new Date().toLocaleDateString("id-ID", {
        month: "long",
        year: "numeric",
      });

      const prompt = `Anda adalah analis suku bunga kredit dan refinancing perbankan di ${region}.
Gunakan Google Search untuk mencari kisaran suku bunga pasar kredit dan program refinancing / take-over / konsolidasi utang terbaru di ${region} per ${currentMonthYear} (seperti suku bunga acuan BI-Rate, promo KPR take-over bank BUMN/swasta utama, KTA bank bunga kompetitif, cicilan balance transfer kartu kredit, kredit kendaraan/KKB, atau konsolidasi pinjaman fintech/PayLater).

Daftar kategori produk utang aktif pengguna yang perlu dicarikan benchmark suku bunga pasarnya:
${JSON.stringify(bucketListSummary, null, 2)}

Rincian utang aktif pengguna saat ini:
${JSON.stringify(sanitizedDebts, null, 2)}

Tugas Anda:
1. Cari data suku bunga kredit dan refinancing pasar terkini di ${region} melalui Google Search.
2. Untuk SETIAP bucket dalam daftar kategori di atas, tentukan kisaran bunga tahunan efektif (APR % per tahun) di pasar saat ini (\`typicalRateLow\`, \`typicalRateHigh\`), satu angka acuan refinancing hipotetis yang realistis (\`suggestedRefiApr\`, dalam % per tahun), estimasi biaya provisi/administrasi take-over (\`typicalFeePct\`), nama contoh produk/opsi refinancing yang umum tersedia (\`productExample\`), dan catatan singkat (\`notes\`).
3. Untuk SETIAP utang aktif pengguna, berikan saran singkat opsi refinancing yang relevan (\`debtId\` harus PERSIS cocok dengan \`id\` di input, \`suggestedMarketApr\` dalam % APR tahunan, \`refinancingOption\` maksimal 8 kata, dan \`rationale\` 1-2 kalimat dalam Bahasa Indonesia).
4. Kembalikan HANYA SATU objek JSON valid (tanpa teks tambahan di luar blok JSON) dengan struktur persis berikut:
{
  "marketOverview": "2 kalimat ringkas kondisi suku bunga acuan & pasar kredit Indonesia terkini hasil pencarian.",
  "asOfDate": "${currentMonthYear}",
  "benchmarks": [
    {
      "bucket": "kpr",
      "label": "KPR / Take Over Properti",
      "typicalRateLow": 5.5,
      "typicalRateHigh": 8.5,
      "suggestedRefiApr": 6.5,
      "typicalFeePct": 1.5,
      "productExample": "KPR Take Over Fixed 3-5 Tahun Bank Nasional",
      "notes": "Ringkasan 1 kalimat kisaran suku bunga pasar hasil pencarian."
    }
  ],
  "debtRecommendations": [
    {
      "debtId": "id_utang_persis",
      "suggestedMarketApr": 6.5,
      "refinancingOption": "KPR Take Over Fixed 3 Tahun",
      "rationale": "1-2 kalimat konkret perbandingan bunga saat ini terhadap bunga pasar terkini."
    }
  ]
}`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const rawText = (response.text || "").trim();
      const parsed = extractJsonObjectFromGroundedText<any>(rawText);

      if (!parsed || !Array.isArray(parsed.benchmarks)) {
        return res.status(502).json({
          error: "Layanan pencarian suku bunga pasar tidak mengembalikan format data yang valid. Silakan coba lagi.",
          code: "GEMINI_INVALID_GROUNDED_JSON",
        });
      }

      const validBucketSet = new Set<string>(Object.keys(MARKET_BUCKET_LABELS));
      const normalizedBenchmarks = new Map<RefinancingMarketBucket, any>();

      for (const item of parsed.benchmarks) {
        const rawBucket = String(item?.bucket || "").trim().toLowerCase();
        if (!validBucketSet.has(rawBucket)) continue;
        const bucket = rawBucket as RefinancingMarketBucket;
        const low = Math.max(0, Math.min(100, Number(item?.typicalRateLow)));
        const high = Math.max(
          Number.isFinite(low) ? low : 0,
          Math.min(100, Number(item?.typicalRateHigh))
        );
        const suggestedRaw = Number(item?.suggestedRefiApr);
        const suggested = Number.isFinite(suggestedRaw)
          ? Math.max(0, Math.min(100, Number(suggestedRaw.toFixed(2))))
          : Number.isFinite(low) && Number.isFinite(high)
            ? Number(((low + high) / 2).toFixed(2))
            : 0;
        const feeRaw = Number(item?.typicalFeePct);
        const feePct = Number.isFinite(feeRaw)
          ? Math.max(0, Math.min(20, Number(feeRaw.toFixed(2))))
          : DEFAULT_REFI_FEE_PCT_BY_BUCKET[bucket];

        normalizedBenchmarks.set(bucket, {
          bucket,
          label: String(item?.label || MARKET_BUCKET_LABELS[bucket]).trim().slice(0, 80),
          typicalRateLow: Number.isFinite(low) ? Number(low.toFixed(2)) : suggested,
          typicalRateHigh: Number.isFinite(high) ? Number(high.toFixed(2)) : suggested,
          suggestedRefiApr: suggested,
          typicalFeePct: feePct,
          productExample:
            String(item?.productExample || MARKET_BUCKET_LABELS[bucket]).trim().slice(0, 100),
          notes: String(item?.notes || "").trim().slice(0, 260),
        });
      }

      const finalBenchmarks = Array.from(normalizedBenchmarks.values());
      if (finalBenchmarks.length === 0) {
        return res.status(502).json({
          error: "Data benchmark suku bunga pasar tidak ditemukan dari hasil pencarian. Silakan coba lagi.",
          code: "GEMINI_EMPTY_BENCHMARKS",
        });
      }

      const validDebtIds = new Set<string>(sanitizedDebts.map((d: any) => d.id));
      const debtRecommendations = Array.isArray(parsed.debtRecommendations)
        ? parsed.debtRecommendations
          .map((rec: any) => {
            const debtId = String(rec?.debtId || "").trim();
            if (!validDebtIds.has(debtId)) return null;
            const aprRaw = Number(rec?.suggestedMarketApr);
            const suggestedMarketApr = Number.isFinite(aprRaw)
              ? Math.max(0, Math.min(100, Number(aprRaw.toFixed(2))))
              : undefined;
            return {
              debtId,
              ...(suggestedMarketApr !== undefined ? { suggestedMarketApr } : {}),
              refinancingOption: String(rec?.refinancingOption || "").trim().slice(0, 100),
              rationale: String(rec?.rationale || "").trim().slice(0, 320),
            };
          })
          .filter(Boolean)
        : [];

      // Extract Google Search grounding citations & web search queries
      const groundingMetadata: any = response.candidates?.[0]?.groundingMetadata || {};
      const rawChunks = Array.isArray(groundingMetadata.groundingChunks)
        ? groundingMetadata.groundingChunks
        : [];
      const seenUris = new Set<string>();
      const groundingSources: Array<{ title: string; uri: string }> = [];

      for (const chunk of rawChunks) {
        const uri = String(chunk?.web?.uri || "").trim();
        if (!uri || seenUris.has(uri)) continue;
        if (!/^https?:\/\//i.test(uri)) continue;
        seenUris.add(uri);
        const title = String(chunk?.web?.title || uri).trim().slice(0, 140);
        groundingSources.push({ title, uri });
        if (groundingSources.length >= 8) break;
      }

      const searchQueries = Array.isArray(groundingMetadata.webSearchQueries)
        ? groundingMetadata.webSearchQueries
          .map((q: any) => String(q || "").trim())
          .filter(Boolean)
          .slice(0, 6)
        : [];

      return res.json({
        marketOverview:
          String(parsed.marketOverview || "").trim().slice(0, 500) ||
          `Ringkasan kisaran suku bunga kredit & refinancing pasar ${region} per ${currentMonthYear}.`,
        asOfDate: String(parsed.asOfDate || currentMonthYear).trim().slice(0, 60),
        region,
        benchmarks: finalBenchmarks,
        debtRecommendations,
        groundingSources,
        searchQueries,
        fetchedAt: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (error: any) {
      return handleGeminiRouteError(
        res,
        "AI Debt Refinancing Rates",
        error,
        "Gagal mengambil suku bunga pasar melalui Gemini Search Grounding. Silakan coba lagi.",
        { includeCode: true, fallbackStatus: 502 }
      );
    }
  });

  const httpServer = http.createServer(app);

  // Vite integration
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });

    // Serve a zero-WebSocket @vite/client shim so CSS injection and module hot context work
    // without triggering failing HMR WebSocket connections behind the preview reverse proxy.
    app.get("/@vite/client", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.send(`
const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptDeps() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url, queryToInject) {
  if (typeof url !== 'string' || (url[0] !== '.' && url[0] !== '/')) {
    return url;
  }
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}

export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : Object) {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
