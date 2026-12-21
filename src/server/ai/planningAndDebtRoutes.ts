import express from "express";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import {
  classifyDebtMarketBucket,
  DEFAULT_REFI_FEE_PCT_BY_BUCKET,
  extractJsonObjectFromGroundedText,
  MARKET_BUCKET_LABELS,
  RefinancingMarketBucket,
} from "../../utils/debtRefinancing";
import {
  asRecord,
  asRecordArray,
  requireJsonObjectBody,
} from "../payloadValidators";
import {
  generateContentWithRetry,
  handleGeminiRouteError,
  requireGeminiApiKey,
} from "./shared";

export const planningAndDebtRouter = express.Router();

// 16. AI Budget Projection (3-Month Avg + Price Increase Trend -> Next Month Budget)
planningAndDebtRouter.post("/ai-budget-projection", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const { targetMonthLabel, basisRangeLabel, monthLabels, categories } = body;

    if (!Array.isArray(categories) || categories.length === 0) {
      return res.status(400).json({
        error: "Data pengeluaran 3 bulan terakhir diperlukan untuk memproyeksikan anggaran.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "AI Budget Projection");
    if (!apiKey) return;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const compactCategories = asRecordArray(categories).slice(0, 18).map((item) => ({
      category: String(item.category || "").trim() || "Lainnya",
      monthlyAmounts: Array.isArray(item.monthlyAmounts)
        ? item.monthlyAmounts.slice(0, 3).map((v: unknown) => Math.max(0, Math.round(Number(v) || 0)))
        : [0, 0, 0],
      threeMonthAvg: Math.max(0, Math.round(Number(item.threeMonthAvg) || 0)),
      activeMonthsCount: Math.max(1, Math.min(3, Number(item.activeMonthsCount) || 1)),
      txCount3Months: Math.max(1, Number(item.txCount3Months) || 1),
      avgTicketOverall: Math.max(0, Math.round(Number(item.avgTicketOverall) || 0)),
      ticketEscalationPct: Number(item.ticketEscalationPct) || 0,
      spendVelocityPct: Number(item.spendVelocityPct) || 0,
      historicalPriceTrendPct: Number(item.historicalPriceTrendPct) || 0,
      baselineProjectedBudget: Math.max(0, Math.round(Number(item.baselineProjectedBudget) || 0)),
      currentBudgetLimit: Math.max(0, Math.round(Number(item.currentBudgetLimit) || 0)),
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

    const parsed = asRecord(JSON.parse(rawText));
    const rawProjections = asRecordArray(parsed.projections);

    const normalizedProjections = compactCategories.map((inputCat, idx) => {
      const match =
        rawProjections.find(
          (p) =>
            String(p.category || "").trim().toLowerCase() === inputCat.category.toLowerCase()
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
        String(parsed.headlineSummary || "").trim() ||
        `Proyeksi kebutuhan anggaran ${String(targetMonthLabel || "bulan depan")} disusun dari rata-rata 3 bulan terakhir dengan penyesuaian tren kenaikan biaya per kategori.`,
      macroInflationNote:
        String(parsed.macroInflationNote || "").trim() ||
        "Pantau kategori dengan tren kenaikan di atas rata-rata agar batas pengeluaran bulan depan tetap terjaga.",
      projections: normalizedProjections,
      generatedAt: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    });
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Budget Projection",
      error,
      "Gagal memproses proyeksi anggaran AI melalui layanan Gemini."
    );
  }
});

// 17. AI Financial Insights (3 Key Spending Habit Highlights via gemini-4-hydrogen)
planningAndDebtRouter.post("/ai-financial-insights", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const snapshot = asRecord(body.snapshot);
    const snapshotTopCategories = asRecordArray(snapshot.topCategories);
    if (!snapshot.hasData || snapshotTopCategories.length === 0) {
      return res.status(400).json({
        error: "Data pengeluaran bulan berjalan diperlukan untuk menyusun AI Financial Insights.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "AI Financial Insights");
    if (!apiKey) return;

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
        topCategories: snapshotTopCategories.slice(0, 6),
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

    const parsed = asRecord(JSON.parse(rawText));
    const rawInsights = asRecordArray(parsed.insights).slice(0, 3);
    if (rawInsights.length === 0) {
      return res.status(502).json({
        error: "Respons poin AI Financial Insights kosong. Silakan coba lagi.",
      });
    }

    const allowedTypes = new Set(["top_category", "habit_pattern", "savings_action"]);
    const defaultTypes = ["top_category", "habit_pattern", "savings_action"];

    const normalizedInsights = rawInsights.map((item, idx) => {
      const rawType = String(item.type || "").trim();
      return {
        type: allowedTypes.has(rawType) ? rawType : defaultTypes[idx % 3],
        category: String(item.category || snapshotTopCategories[0]?.category || "Pengeluaran").trim(),
        title: String(item.title || `Poin Analisis ${idx + 1}`).trim(),
        description: String(item.description || "").trim(),
        metricLabel: String(item.metricLabel || "").trim(),
      };
    });

    return res.json({
      headline: String(parsed.headline || "").trim(),
      insights: normalizedInsights,
      generatedAt: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    });
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Financial Insights",
      error,
      "Gagal memuat AI Financial Insights dari layanan Gemini."
    );
  }
});

// 18. AI Financial Goal Tracker (Monthly Saving Allocation Adjustment via gemini-4-hydrogen)
planningAndDebtRouter.post("/ai-goal-tracker", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const evaluation = asRecord(body.evaluation);
    const rawGoals = asRecordArray(evaluation.goals);
    if (rawGoals.length === 0) {
      return res.status(400).json({
        error: "Minimal satu target tabungan atau investasi diperlukan untuk analisis Goal Tracker.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "rekomendasi AI Financial Goal Tracker");
    if (!apiKey) return;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const compactGoals = rawGoals.slice(0, 12).map((g) => ({
      id: String(g.id || ""),
      title: String(g.title || ""),
      goalKind: g.goalKind === "investment" ? "investment" : "saving",
      category: String(g.category || ""),
      targetAmount: Math.max(0, Math.round(Number(g.targetAmount) || 0)),
      currentAmount: Math.max(0, Math.round(Number(g.currentAmount) || 0)),
      remainingAmount: Math.max(0, Math.round(Number(g.remainingAmount) || 0)),
      monthsRemaining: Math.max(1, Number(g.monthsRemaining) || 1),
      isOverdue: Boolean(g.isOverdue),
      requiredMonthlySaving: Math.max(0, Math.round(Number(g.requiredMonthlySaving) || 0)),
      actualMonthlySavingRate: Math.max(0, Math.round(Number(g.actualMonthlySavingRate) || 0)),
      monthlyGap: Math.max(0, Math.round(Number(g.monthlyGap) || 0)),
      status: String(g.status || "behind"),
    }));

    const trimCandidates = Array.isArray(evaluation.trimCandidateCategories)
      ? evaluation.trimCandidateCategories.slice(0, 6)
      : [];

    const prompt = `Anda adalah perencana keuangan pribadi Indonesia.
Evaluasi progres target keuangan pengguna terhadap sisa waktu hingga tanggal target, lalu berikan rekomendasi penyesuaian alokasi tabungan/investasi bulanan yang realistis agar target yang tertinggal dapat tercapai.

Ringkasan Arus Kas & Tabungan 3 Bulan Terakhir:
- Rata-rata Pemasukan/bln: ${Math.round(Number(evaluation.avgMonthlyIncome3M) || 0)}
- Rata-rata Pengeluaran Operasional/bln: ${Math.round(Number(evaluation.avgMonthlyExpense3M) || 0)}
- Rata-rata Surplus Bersih/bln: ${Math.round(Number(evaluation.avgMonthlyFreeSurplus) || 0)}
- Rata-rata Tabungan Aktual/bln: ${Math.round(Number(evaluation.avgMonthlySavingRate3M) || 0)}
- Rata-rata Investasi Aktual/bln: ${Math.round(Number(evaluation.avgMonthlyInvestmentRate3M) || 0)}

Pos Pengeluaran Terbesar yang Dapat Dievaluasi:
${JSON.stringify(trimCandidates, null, 2)}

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

    const parsed = asRecord(JSON.parse(rawText));
    const rawRecs = asRecordArray(parsed.recommendations);

    const normalizedRecommendations = compactGoals.map((g, idx) => {
      const match =
        rawRecs.find((r) => String(r.goalId || "").trim() === g.id) || rawRecs[idx];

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
        String(parsed.overallAssessment || "").trim() ||
        "Evaluasi progres target dan rekomendasi penyesuaian alokasi bulanan selesai disusun.",
      totalRecommendedMonthlySaving,
      recommendations: normalizedRecommendations,
      generatedAt: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    });
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Financial Goal Tracker",
      error,
      "Gagal memproses saran Goal Tracker AI dari layanan Gemini."
    );
  }
});

// 19. AI Deep Debt Strategy & Effective Interest Analysis (gemini-4-hydrogen)
planningAndDebtRouter.post("/ai-debt-strategy", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const payload = asRecord(body.payload);
    const rawDebts = asRecordArray(payload.debts);
    if (rawDebts.length === 0) {
      return res.status(400).json({
        error: "Minimal satu pinjaman aktif diperlukan untuk analisis strategi utang AI.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "analisis strategi utang AI");
    if (!apiKey) return;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const compactDebts = rawDebts.slice(0, 15).map((d) => ({
      id: String(d.id || ""),
      name: String(d.name || ""),
      category: String(d.category || "Pinjaman"),
      balance: Math.max(0, Math.round(Number(d.balance) || 0)),
      nominalApr: Number(d.nominalApr) || 0,
      effectiveApr: Number(d.effectiveApr) || 0,
      aprMethodNote: String(d.aprMethodNote || ""),
      interestTierLabel: String(d.interestTierLabel || ""),
      monthlyInterestCost: Math.max(0, Math.round(Number(d.monthlyInterestCost) || 0)),
      minPayment: Math.max(0, Math.round(Number(d.minPayment) || 0)),
      purpose: String(d.purpose || "consumptive"),
    }));

    const avalancheSummary = asRecord(payload.avalancheSummary);
    const snowballSummary = asRecord(payload.snowballSummary);
    const avalancheMonths = Math.max(0, Math.round(Number(avalancheSummary.totalMonths) || 0));
    const avalancheInterest = Math.max(0, Math.round(Number(avalancheSummary.totalInterestPaid) || 0));
    const snowballMonths = Math.max(0, Math.round(Number(snowballSummary.totalMonths) || 0));
    const snowballInterest = Math.max(0, Math.round(Number(snowballSummary.totalInterestPaid) || 0));
    const freeMonthlySurplus = Math.round(Number(payload.freeMonthlySurplus) || 0);
    const currentExtraMonthly = Math.max(0, Math.round(Number(payload.currentExtraMonthly) || 0));
    const totalMonthlyInterestBurn = Math.max(0, Math.round(Number(payload.totalMonthlyInterestBurn) || 0));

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

    const parsed = asRecord(JSON.parse(rawText));
    const strategy: "avalanche" | "snowball" =
      String(parsed.recommendedStrategy || "").toLowerCase() === "snowball"
        ? "snowball"
        : "avalanche";

    const highestFallback = compactDebts[0];
    const highestMatched =
      compactDebts.find((d) => d.id === String(parsed.highestInterestDebtId || "")) ||
      highestFallback;

    const targetFallback =
      strategy === "snowball"
        ? [...compactDebts].sort((a, b) => a.balance - b.balance)[0]
        : highestFallback;
    const targetMatched =
      compactDebts.find((d) => d.id === String(parsed.targetPriorityDebtId || "")) ||
      targetFallback;

    const rawExtra = Number(parsed.recommendedExtraMonthly);
    const recommendedExtraMonthly =
      Number.isFinite(rawExtra) && rawExtra > 0
        ? Math.max(50000, Math.round(rawExtra / 50000) * 50000)
        : Math.max(100000, currentExtraMonthly || 250000);

    const actionSteps = Array.isArray(parsed.actionSteps)
      ? parsed.actionSteps
        .map((s: unknown) => String(s || "").trim())
        .filter(Boolean)
        .slice(0, 3)
      : [];

    return res.json({
      recommendedStrategy: strategy,
      strategyHeadline:
        String(parsed.strategyHeadline || "").trim() ||
        `Prioritaskan Strategi ${strategy === "avalanche" ? "Debt Avalanche" : "Debt Snowball"}`,
      strategyRationale: String(parsed.strategyRationale || "").trim(),
      highestInterestDebtId: highestMatched.id,
      highestInterestDebtName: highestMatched.name,
      highestInterestReason: String(parsed.highestInterestReason || "").trim(),
      targetPriorityDebtId: targetMatched.id,
      targetPriorityDebtName: targetMatched.name,
      recommendedExtraMonthly,
      actionSteps,
      generatedAt: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    });
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Debt Strategy",
      error,
      "Gagal memproses analisis strategi utang AI melalui layanan Gemini."
    );
  }
});

// 20. AI Monthly Cash Flow Surplus & Highest-Interest Debt Allocation Optimizer (gemini-4-hydrogen)
planningAndDebtRouter.post("/ai-cashflow-debt-allocation", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const payload = asRecord(body.payload);
    if (Object.keys(payload).length === 0) {
      return res.status(400).json({
        error: "Data ringkasan arus kas dan kewajiban aktif diperlukan untuk analisis AI.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "analisis arus kas AI");
    if (!apiKey) return;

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

    const parsed = asRecord(JSON.parse(rawText));
    const rawPosture = String(parsed.recommendedPosture || "").toLowerCase();
    const recommendedPosture: "conservative" | "balanced" | "aggressive" =
      rawPosture === "conservative" || rawPosture === "aggressive"
        ? rawPosture
        : "balanced";

    const expenseOptimizationIdeas = asRecordArray(parsed.expenseOptimizationIdeas)
      .slice(0, 3)
      .map((item) => ({
        category: String(item.category || "Pengeluaran").trim(),
        suggestedMonthlySaving: Math.max(
          0,
          Math.round((Number(item.suggestedMonthlySaving) || 0) / 25000) * 25000
        ),
        actionNote: String(item.actionNote || "").trim(),
      }))
      .filter((item) => Boolean(item.actionNote));

    const monthlyExecutionPlan = Array.isArray(parsed.monthlyExecutionPlan)
      ? parsed.monthlyExecutionPlan
        .map((step: unknown) => String(step || "").trim())
        .filter(Boolean)
        .slice(0, 3)
      : [];

    return res.json({
      headline:
        String(parsed.headline || "").trim() ||
        "Optimasi Surplus Arus Kas ke Utang Bunga Tertinggi",
      cashflowVerdict: String(parsed.cashflowVerdict || "").trim(),
      recommendedPosture,
      postureReason: String(parsed.postureReason || "").trim(),
      expenseOptimizationIdeas,
      monthlyExecutionPlan,
      generatedAt: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    });
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Cashflow Debt Allocation",
      error,
      "Gagal memproses analisis arus kas & alokasi utang melalui layanan Gemini."
    );
  }
});

// API Route - Dynamic Interest Savings Tip for Debt Acceleration Dashboard (Gemini Powered)
planningAndDebtRouter.post("/debt-interest-savings-tip", async (req, res) => {
  try {
    const payload = requireJsonObjectBody(req, res);
    if (!payload) return;

    const apiKey = requireGeminiApiKey(res, "analisis Gemini lanjutan");
    if (!apiKey) return;

    const sanitizedDebts = asRecordArray(payload.debts)
      .slice(0, 30)
      .map((d) => {
        const id = String(d.id || "").trim().slice(0, 128);
        const name = String(d.name || "").trim().slice(0, 120);
        const category = String(d.category || "Pinjaman").trim().slice(0, 60);
        const balance = Math.max(0, Math.round(Number(d.balance) || 0));
        const effectiveApr = Math.max(
          0,
          Math.min(500, Number((Number(d.effectiveApr ?? d.interestRate) || 0).toFixed(2)))
        );
        const minPayment = Math.max(0, Math.round(Number(d.minPayment) || 0));
        const monthlyInterestCost = Math.max(
          0,
          Math.round(
            Number(d.monthlyInterestCost) || (balance * (effectiveApr / 100)) / 12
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
      .filter((d) => Boolean(d.id && d.name && d.balance > 0));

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
    const sim = asRecord(payload.simulationSummary);

    const simulationContext = {
      totalActiveBalance: sanitizedDebts.reduce((s, d) => s + d.balance, 0),
      totalMonthlyInterestBurn: sanitizedDebts.reduce(
        (s, d) => s + d.monthlyInterestCost,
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

    const parsed = asRecord(JSON.parse(rawText));

    // Ground returned targetDebtId strictly against sanitized input debts
    const rawTargetId = String(parsed.targetDebtId || "").trim();
    const sortedByImpact = [...sanitizedDebts].sort(
      (a, b) =>
        b.effectiveApr - a.effectiveApr ||
        b.monthlyInterestCost - a.monthlyInterestCost ||
        b.balance - a.balance
    );
    const matchedDebt =
      sanitizedDebts.find((d) => d.id === rawTargetId) ||
      sanitizedDebts.find(
        (d) => d.name.toLowerCase() === rawTargetId.toLowerCase()
      ) ||
      sortedByImpact[0];

    const rawStrategy = String(parsed.recommendedStrategy || "").toLowerCase();
    const recommendedStrategy: "avalanche" | "snowball" =
      rawStrategy === "snowball" ? "snowball" : "avalanche";

    const actionSteps = Array.isArray(parsed.actionSteps)
      ? parsed.actionSteps
        .map((step: unknown) => String(step || "").trim())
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
        String(parsed.headline || "").trim() ||
        `Prioritaskan ${matchedDebt.name} untuk Pangkas Bunga Terbesar`,
      recommendedStrategy,
      rationale: String(parsed.rationale || "").trim(),
      impactSummary: String(parsed.impactSummary || "").trim(),
      estimatedInterestImpactText: String(
        parsed.estimatedInterestImpactText || ""
      ).trim(),
      actionSteps,
      generatedAt: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    });
  } catch (error: unknown) {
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
planningAndDebtRouter.post("/debt-refinancing-rates", async (req, res) => {
  try {
    const payload = requireJsonObjectBody(req, res);
    if (!payload) return;

    const apiKey = requireGeminiApiKey(res, "Gemini Search Grounding");
    if (!apiKey) return;

    const region = String(payload.region || "Indonesia").trim().slice(0, 60) || "Indonesia";

    const sanitizedDebts = asRecordArray(payload.debts)
      .slice(0, 30)
      .map((d) => {
        const id = String(d.id || "").trim().slice(0, 128);
        const name = String(d.name || "").trim().slice(0, 120);
        const category = String(d.category || "Pinjaman").trim().slice(0, 60);
        const balance = Math.max(0, Math.round(Number(d.balance) || 0));
        const effectiveApr = Math.max(
          0,
          Math.min(500, Number((Number(d.effectiveApr ?? d.interestRate) || 0).toFixed(2)))
        );
        const minPayment = Math.max(0, Math.round(Number(d.minPayment) || 0));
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
      .filter((d) => Boolean(d.id && d.name && d.balance > 0));

    if (sanitizedDebts.length === 0) {
      return res.status(400).json({
        error: "Tidak ada data utang aktif yang valid untuk dibandingkan dengan suku bunga pasar.",
        code: "NO_ACTIVE_DEBTS",
      });
    }

    const uniqueBuckets = Array.from(
      new Set<RefinancingMarketBucket>(sanitizedDebts.map((d) => d.bucket))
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
    const parsed = extractJsonObjectFromGroundedText<Record<string, unknown>>(rawText);

    if (!parsed || !Array.isArray(parsed.benchmarks)) {
      return res.status(502).json({
        error: "Layanan pencarian suku bunga pasar tidak mengembalikan format data yang valid. Silakan coba lagi.",
        code: "GEMINI_INVALID_GROUNDED_JSON",
      });
    }

    interface NormalizedBenchmark {
      bucket: RefinancingMarketBucket;
      label: string;
      typicalRateLow: number;
      typicalRateHigh: number;
      suggestedRefiApr: number;
      typicalFeePct: number;
      productExample: string;
      notes: string;
    }

    const validBucketSet = new Set<string>(Object.keys(MARKET_BUCKET_LABELS));
    const normalizedBenchmarks = new Map<RefinancingMarketBucket, NormalizedBenchmark>();

    for (const item of asRecordArray(parsed.benchmarks)) {
      const rawBucket = String(item.bucket || "").trim().toLowerCase();
      if (!validBucketSet.has(rawBucket)) continue;
      const bucket = rawBucket as RefinancingMarketBucket;
      const low = Math.max(0, Math.min(100, Number(item.typicalRateLow)));
      const high = Math.max(
        Number.isFinite(low) ? low : 0,
        Math.min(100, Number(item.typicalRateHigh))
      );
      const suggestedRaw = Number(item.suggestedRefiApr);
      const suggested = Number.isFinite(suggestedRaw)
        ? Math.max(0, Math.min(100, Number(suggestedRaw.toFixed(2))))
        : Number.isFinite(low) && Number.isFinite(high)
          ? Number(((low + high) / 2).toFixed(2))
          : 0;
      const feeRaw = Number(item.typicalFeePct);
      const feePct = Number.isFinite(feeRaw)
        ? Math.max(0, Math.min(20, Number(feeRaw.toFixed(2))))
        : DEFAULT_REFI_FEE_PCT_BY_BUCKET[bucket];

      normalizedBenchmarks.set(bucket, {
        bucket,
        label: String(item.label || MARKET_BUCKET_LABELS[bucket]).trim().slice(0, 80),
        typicalRateLow: Number.isFinite(low) ? Number(low.toFixed(2)) : suggested,
        typicalRateHigh: Number.isFinite(high) ? Number(high.toFixed(2)) : suggested,
        suggestedRefiApr: suggested,
        typicalFeePct: feePct,
        productExample:
          String(item.productExample || MARKET_BUCKET_LABELS[bucket]).trim().slice(0, 100),
        notes: String(item.notes || "").trim().slice(0, 260),
      });
    }

    const finalBenchmarks = Array.from(normalizedBenchmarks.values());
    if (finalBenchmarks.length === 0) {
      return res.status(502).json({
        error: "Data benchmark suku bunga pasar tidak ditemukan dari hasil pencarian. Silakan coba lagi.",
        code: "GEMINI_EMPTY_BENCHMARKS",
      });
    }

    const validDebtIds = new Set<string>(sanitizedDebts.map((d) => d.id));
    const debtRecommendations = asRecordArray(parsed.debtRecommendations)
      .map((rec) => {
        const debtId = String(rec.debtId || "").trim();
        if (!validDebtIds.has(debtId)) return null;
        const aprRaw = Number(rec.suggestedMarketApr);
        const suggestedMarketApr = Number.isFinite(aprRaw)
          ? Math.max(0, Math.min(100, Number(aprRaw.toFixed(2))))
          : undefined;
        return {
          debtId,
          ...(suggestedMarketApr !== undefined ? { suggestedMarketApr } : {}),
          refinancingOption: String(rec.refinancingOption || "").trim().slice(0, 100),
          rationale: String(rec.rationale || "").trim().slice(0, 320),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    // Extract Google Search grounding citations & web search queries
    const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
    const rawChunks = Array.isArray(groundingMetadata?.groundingChunks)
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

    const searchQueries = Array.isArray(groundingMetadata?.webSearchQueries)
      ? groundingMetadata.webSearchQueries
        .map((q) => String(q || "").trim())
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
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Debt Refinancing Rates",
      error,
      "Gagal mengambil suku bunga pasar melalui Gemini Search Grounding. Silakan coba lagi.",
      { includeCode: true, fallbackStatus: 502 }
    );
  }
});


