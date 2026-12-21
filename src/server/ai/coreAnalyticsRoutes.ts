import express from "express";
import { GoogleGenAI } from "@google/genai";
import { parseGeminiJsonResponse } from "../geminiInteractions";
import {
  asRecordArray,
  asStringArray,
  asTrimmedString,
  requireJsonObjectBody,
} from "../payloadValidators";
import {
  generateContentWithRetry,
  handleGeminiRouteError,
  requireGeminiApiKey,
} from "./shared";

export const coreAnalyticsRouter = express.Router();

// API Route - Automated Expense Analysis & Recommendations (Gemini Powered)
coreAnalyticsRouter.post("/analyze", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const { transactions, budgets, debts, emergencyFund, investments } = body;
  try {
    const apiKey = requireGeminiApiKey(res, "Analisis Keuangan AI");
    if (!apiKey) return;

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
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    return res.json(parseGeminiJsonResponse(resultText));
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Analysis",
      error,
      "Gagal menghubungi layanan AI untuk analisis keuangan."
    );
  }
});

// API Route - Detect Spending Anomalies & Spikes (Gemini Powered)
coreAnalyticsRouter.post("/detect-anomalies", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const { transactions, budgets } = body;
  try {
    const apiKey = requireGeminiApiKey(res, "Deteksi Anomali AI");
    if (!apiKey) return;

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
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    return res.json(parseGeminiJsonResponse(resultText));
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Anomaly Detection",
      error,
      "Gagal menghubungi layanan AI untuk deteksi anomali pengeluaran."
    );
  }
});

// API Route - Compare Monthly Expenses (Gemini Powered)
coreAnalyticsRouter.post("/compare-monthly-expenses", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const { transactions, budgets } = body;
  try {
    const apiKey = requireGeminiApiKey(res, "Komparasi Pengeluaran Bulanan AI");
    if (!apiKey) return;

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
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    return res.json(parseGeminiJsonResponse(resultText));
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Monthly Comparison",
      error,
      "Gagal menghubungi layanan AI untuk komparasi pengeluaran bulanan."
    );
  }
});

// API Route - Analyze 3-Month Spending Trend & Savings Recommendations (Gemini Powered)
coreAnalyticsRouter.post("/analyze-3month-trend", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const { transactions, budgets } = body;
  try {
    const apiKey = requireGeminiApiKey(res, "Analisis Tren 3 Bulan AI");
    if (!apiKey) return;

    if (!transactions || !Array.isArray(transactions) || transactions.length === 0) {
      return res.status(400).json({ error: "Daftar transaksi diperlukan untuk analisis tren 3 bulan." });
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
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    return res.json(parseGeminiJsonResponse(resultText));
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI 3-Month Trend Analysis",
      error,
      "Gagal menghubungi layanan AI untuk analisis tren 3 bulan."
    );
  }
});

// API Route - Suggest Transaction Category (Gemini Powered)
coreAnalyticsRouter.post("/suggest-category", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const description = asTrimmedString(body.description);
  const existingCategories = asStringArray(body.existingCategories);
  const transactionHistory = asRecordArray(body.transactionHistory);
  try {
    const apiKey = requireGeminiApiKey(res, "Rekomendasi Kategori AI");
    if (!apiKey) return;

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

    const historyContext = transactionHistory.length > 0
      ? `\nRiwayat transaksi sebelumnya:\n` +
        transactionHistory
          .slice(0, 15)
          .map((t) => `- "${asTrimmedString(t.description)}" -> Kategori: ${asTrimmedString(t.category)}`)
          .join('\n')
      : '';

    const prompt = `Anda adalah asisten keuangan pintar.
Tugas Anda adalah mengategorikan transaksi berdasarkan deskripsi atau nama merchant berikut: "${description}".

Daftar kategori yang sudah ada dan hirarki master kategori pengguna (UTAMAKAN memilih dari daftar ini jika relevan):
${existingCategories.length > 0 ? existingCategories.join(', ') : 'Belum ada kategori.'}
${historyContext}

Harap berikan respons berupa JSON dengan format:
{
"suggestedCategory": "Nama Kategori yang paling tepat dari daftar atau kategori baru jika benar-benar tidak ada yang cocok"
}

Berikan hanya JSON yang valid, tanpa tambahan teks apapun.`;

    const response = await generateContentWithRetry(ai, {
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    const resultJson = parseGeminiJsonResponse<{ suggestedCategory?: string }>(resultText);

    return res.json({ category: asTrimmedString(resultJson.suggestedCategory) || "Lainnya" });
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Category Suggestion",
      error,
      "Gagal menghubungi layanan AI untuk menyarankan kategori."
    );
  }
});

// API Route - Portfolio Diversification Analysis & Rebalancing Recommendation (Gemini Powered)
coreAnalyticsRouter.post("/analyze-diversification", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const investments = body.investments;
  const targetRiskProfile = asTrimmedString(body.riskProfile) || 'moderat';
  try {
    const apiKey = requireGeminiApiKey(res, "Analisis Diversifikasi Portofolio AI");
    if (!apiKey) return;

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
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    return res.json(parseGeminiJsonResponse(resultText));
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Diversification",
      error,
      "Gagal menghubungi layanan AI untuk analisis diversifikasi portofolio."
    );
  }
});

// API Route - Weekly Financial Insights & Anomalies (Gemini Powered)
coreAnalyticsRouter.post("/weekly-insights", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const { transactions, budgets, debts } = body;
  try {
    const apiKey = requireGeminiApiKey(res, "Wawasan Keuangan Mingguan AI");
    if (!apiKey) return;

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
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    return res.json(parseGeminiJsonResponse(resultText));
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Weekly Insights",
      error,
      "Gagal menghubungi layanan AI untuk wawasan keuangan mingguan."
    );
  }
});

// API Route - Natural Language Transaction Parser (Gemini Powered)
coreAnalyticsRouter.post("/parse-natural-transaction", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const promptText = asTrimmedString(body.promptText);
  const availableAccounts = Array.isArray(body.availableAccounts) ? body.availableAccounts : [];
  const availableCategories = Array.isArray(body.availableCategories) ? body.availableCategories : [];
  try {
    const apiKey = requireGeminiApiKey(res, "Parser Transaksi Bahasa Alami AI");
    if (!apiKey) return;

    if (!promptText) {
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
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    return res.json(parseGeminiJsonResponse(resultText));
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Parse Natural Transaction",
      error,
      "Gagal mengekstrak transaksi dari teks melalui layanan AI."
    );
  }
});

// API Route - Uncategorized Transactions AI Cleanup Suggestion
coreAnalyticsRouter.post("/suggest-category-cleanup", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const uncategorizedTransactions = Array.isArray(body.uncategorizedTransactions)
    ? body.uncategorizedTransactions
    : [];
  const availableCategories = Array.isArray(body.availableCategories)
    ? body.availableCategories
    : [];
  try {
    const apiKey = requireGeminiApiKey(res, "Pembersihan Kategori Transaksi AI");
    if (!apiKey) return;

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
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || '{"suggestions":[]}';
    return res.json(parseGeminiJsonResponse(resultText));
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Category Cleanup",
      error,
      "Gagal menghubungi layanan AI untuk saran pembersihan kategori."
    );
  }
});

// API Route - AI Transaction Category Consolidation Scanner (Gemini Powered)
coreAnalyticsRouter.post("/analyze-category-consolidation", async (req, res) => {
  const body = requireJsonObjectBody(req, res);
  if (!body) return;
  const txList = asRecordArray(body.transactions);
  const masterCategoryNames = Array.isArray(body.masterCategoryNames)
    ? body.masterCategoryNames
    : [];
  const budgets = Array.isArray(body.budgets) ? body.budgets : [];
  try {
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

    const apiKey = requireGeminiApiKey(res, "Pemindai Konsolidasi Kategori AI");
    if (!apiKey) return;

    const categorySummaryMap = new Map<string, {
      category: string;
      type: string;
      txCount: number;
      totalAmount: number;
      sampleDescriptions: string[];
    }>();

    for (const tx of txList) {
      const cat = asTrimmedString(tx.category) || 'Lainnya';
      const type = asTrimmedString(tx.type) || 'expense';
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
      prev.totalAmount += Math.abs(Number(tx.amount) || 0);
      const txDesc = asTrimmedString(tx.description);
      if (txDesc && prev.sampleDescriptions.length < 3 && !prev.sampleDescriptions.includes(txDesc)) {
        prev.sampleDescriptions.push(txDesc);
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
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    const parsed = parseGeminiJsonResponse(resultText);
    if (!Array.isArray(parsed?.consolidationGroups)) {
      return res.status(502).json({
        error: "Format respons AI untuk konsolidasi kategori tidak valid. Silakan coba lagi.",
      });
    }
    return res.json(parsed);
  } catch (error: unknown) {
    return handleGeminiRouteError(
      res,
      "AI Category Consolidation",
      error,
      "Gagal menghubungi layanan AI untuk pemindaian konsolidasi kategori."
    );
  }
});
