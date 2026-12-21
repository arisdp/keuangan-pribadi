import express from "express";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import {
  executeGeminiInteractionWithRetry,
  parseGeminiJsonResponse,
} from "../geminiInteractions";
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

export const reportingAndAnomalyRouter = express.Router();

// API Route - AI Income Statement Performance Summary (gemini-4-hydrogen)
reportingAndAnomalyRouter.post("/income-statement-summary", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const { periodLabel, selectedCategories, months, totals } = body;

    if (!Array.isArray(months) || months.length === 0 || !periodLabel) {
      return res.status(400).json({
        error: "Data periode atau ringkasan bulanan tidak lengkap untuk dianalisis.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "ringkasan laporan laba rugi AI");
    if (!apiKey) return;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const hasCategoryFilter =
      Array.isArray(selectedCategories) && selectedCategories.length > 0;
    const scopeDescription = hasCategoryFilter
      ? `Kategori terfilter (${selectedCategories.length}): ${asRecordArray(selectedCategories)
        .map((c) =>
          c.coaCode ? `[${String(c.coaCode)}] ${String(c.name || "")}` : String(c.name || "")
        )
        .filter(Boolean)
        .join(", ")}`
      : "Seluruh kategori Pendapatan Operasional (4xxx) dan Beban Operasional (5xxx)";

    const compactMonths = asRecordArray(months).slice(-12).map((m) => ({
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

    const response = await executeGeminiInteractionWithRetry(ai, {
      model: "gemini-4-hydrogen",
      input: prompt,
      store: false,
      generation_config: {
        thinking_level: "low",
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            headline: {
              type: "string",
              description:
                "Judul ringkas 1 kalimat (maksimal ~14 kata) mengenai kondisi utama Laba Bersih pada kategori dan periode aktif.",
            },
            trendExplanation: {
              type: "string",
              description:
                "Penjelasan ringkas 2 kalimat mengenai arah tren Laba Bersih MoM dan kontribusi kategori yang sedang aktif.",
            },
            keyDrivers: {
              type: "array",
              items: { type: "string" },
              description:
                "2 sampai 3 poin singkat pendorong utama perubahan angka (sebutkan kategori/COA dan nominal atau persen yang relevan).",
            },
            actionableNote: {
              type: "string",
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

    const parsed = parseGeminiJsonResponse(rawText);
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
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Income Statement Summary",
      error,
      "Gagal menghubungi layanan AI untuk merangkum performa laporan."
    );
  }
});

// API Route - AI Savings Target Completion Date Projection (gemini-4-hydrogen)
reportingAndAnomalyRouter.post("/savings-projection", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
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
    } = body;

    if (!Array.isArray(monthlyHistory3M) || monthlyHistory3M.length === 0) {
      return res.status(400).json({
        error: "Data riwayat tabungan 3 bulan terakhir tidak lengkap untuk dianalisis.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "estimasi proyeksi tabungan AI");
    if (!apiKey) return;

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
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Savings Projection",
      error,
      "Gagal menghubungi layanan AI untuk memproyeksikan tanggal target tabungan."
    );
  }
});

// 12. AI Market Dividend Yield & Growth Estimator for DRIP Calculator
reportingAndAnomalyRouter.post('/estimate-asset-yield', async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const {
      ticker,
      assetName,
      category,
      shouldExtractTicker,
      currentBalance,
      localYieldPct,
      localGrowthPct,
    } = body;

    if (!assetName || typeof assetName !== "string") {
      return res.status(400).json({
        error: "Nama aset atau ticker diperlukan untuk mengambil data pasar.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "estimasi imbal hasil aset AI");
    if (!apiKey) return;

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
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const sources = Array.isArray(groundingChunks)
      ? groundingChunks
        .filter((chunk) => Boolean(chunk?.web?.uri))
        .slice(0, 3)
        .map((chunk) => ({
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
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Estimate Asset Yield",
      error,
      "Gagal mengambil estimasi yield pasar dari layanan AI."
    );
  }
});

// 13. AI Suggested Category for Smart Cleanup Anomalies (gemini-4-hydrogen)
reportingAndAnomalyRouter.post("/smart-cleanup-suggest-categories", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const { anomalies, availableCategories, budgetHints } = body;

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

    const apiKey = requireGeminiApiKey(res, "saran kategori smart cleanup AI");
    if (!apiKey) return;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const compactAnomalies = asRecordArray(anomalies).slice(0, 12).map((anom) => ({
      anomalyCategory: String(anom.anomalyCategory || "").trim(),
      increasePct: Number(anom.increasePct) || 0,
      currentMonthAmount: Number(anom.currentMonthAmount) || 0,
      threeMonthAvgAmount: Number(anom.threeMonthAvgAmount) || 0,
      transactions: asRecordArray(anom.transactions).slice(0, 25).map((tx) => ({
        id: String(tx.id || ""),
        description: String(tx.description || "").trim() || "(Tanpa deskripsi)",
        amount: Number(tx.amount) || 0,
        date: String(tx.date || ""),
        accountName: String(tx.accountName || ""),
      })),
    }));

    const compactBudgetHints = asRecordArray(budgetHints).slice(0, 30).map((b) => ({
      category: String(b.category || "").trim(),
      limit: Number(b.limit) || 0,
      spent: Number(b.spent) || 0,
      headroom: Math.max(0, (Number(b.limit) || 0) - (Number(b.spent) || 0)),
    }));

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

    const parsedRaw: unknown = JSON.parse(rawText);
    const parsedArray = asRecordArray(parsedRaw);

    const canonicalCatMap = new Map<string, string>();
    cleanedCategories.forEach((cat) => canonicalCatMap.set(cat.toLowerCase(), cat));

    const normalizedSuggestions = compactAnomalies.map((inputGroup) => {
      const inputCatLower = inputGroup.anomalyCategory.toLowerCase();
      const validTxIdSet = new Set(inputGroup.transactions.map((t) => t.id));
      const match = parsedArray.find(
        (item) =>
          String(item.anomalyCategory || "").trim().toLowerCase() === inputCatLower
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
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Smart Cleanup Suggest Categories",
      error,
      "Gagal meminta saran kategori AI dari layanan Gemini."
    );
  }
});

// 14. AI Automatic Insights for Top Problematic Main Anomaly Categories (gemini-4-hydrogen)
reportingAndAnomalyRouter.post("/anomaly-auto-insights", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const { periodLabel, metricMode, monthCount, topCategories } = body;

    if (!Array.isArray(topCategories) || topCategories.length === 0) {
      return res.status(400).json({
        error: "Data kategori anomali teratas diperlukan untuk membuat Insight Otomatis.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "Insight Otomatis AI");
    if (!apiKey) return;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const compactTopCategories = asRecordArray(topCategories).slice(0, 3).map((cat) => ({
      mainCategory: String(cat.mainCategory || "").trim() || "Lainnya",
      spikeCount: Math.max(1, Number(cat.spikeCount) || 1),
      totalExcessAmount: Math.max(0, Math.round(Number(cat.totalExcessAmount) || 0)),
      maxSpikePct: Math.max(0, Math.round(Number(cat.maxSpikePct) || 0)),
      sharePct: Math.max(0, Number(cat.sharePct) || 0),
      subCategories: asRecordArray(cat.subCategories).slice(0, 5).map((sub) => ({
        category: String(sub.category || "").trim(),
        spikeCount: Number(sub.spikeCount) || 0,
        totalExcessAmount: Math.round(Number(sub.totalExcessAmount) || 0),
        peakSpikePct: Math.round(Number(sub.peakSpikePct) || 0),
      })),
      sampleTransactions: asRecordArray(cat.sampleTransactions).slice(0, 5).map((tx) => ({
        description: String(tx.description || "").trim() || "(Tanpa deskripsi)",
        amount: Math.round(Number(tx.amount) || 0),
        category: String(tx.category || "").trim(),
        date: String(tx.date || ""),
      })),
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

    const parsed = asRecord(JSON.parse(rawText));
    const rawInsights = asRecordArray(parsed.insights);

    const normalizedInsights = compactTopCategories.map((inputCat, idx) => {
      const match =
        rawInsights.find(
          (item) =>
            String(item.mainCategory || "").trim().toLowerCase() ===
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
        String(parsed.executiveSummary || "").trim() ||
        `Kategori ${compactTopCategories[0].mainCategory} menjadi penyumbang anomali tertinggi pada periode ${String(
          periodLabel || "terpilih"
        )}.`,
      insights: normalizedInsights,
      generatedAt: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    });
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Anomaly Auto Insights",
      error,
      "Gagal menghasilkan Insight Otomatis AI dari layanan Gemini."
    );
  }
});

// 15. AI Historical Anomaly Investigation Chat (gemini-4-hydrogen)
reportingAndAnomalyRouter.post("/anomaly-history-chat", async (req, res) => {
  try {
    const body = requireJsonObjectBody(req, res);
    if (!body) return;
    const { messages, historyContext } = body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        error: "Pertanyaan percakapan diperlukan untuk menganalisis riwayat anomali.",
      });
    }

    const apiKey = requireGeminiApiKey(res, "chat analisis historis AI");
    if (!apiKey) return;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const recentMessages = asRecordArray(messages).slice(-8).map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      text: String(m.text || "").trim().slice(0, 1200),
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

    const parsed = asRecord(JSON.parse(rawText));
    const answer = String(parsed.answer || "").trim();
    if (!answer) {
      return res.status(502).json({
        error: "Jawaban AI kosong. Silakan ulangi pertanyaan Anda.",
      });
    }

    const citedCategories = Array.isArray(parsed.citedCategories)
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
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Anomaly History Chat",
      error,
      "Gagal memproses pertanyaan riwayat anomali melalui layanan Gemini."
    );
  }
});
