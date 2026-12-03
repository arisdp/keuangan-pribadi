import { Transaction } from '../types';
import { classifyTransaction } from './accountingEngine';

const UNLABELED_CATEGORIES = new Set([
  '',
  'tanpa kategori',
  'lainnya',
  'lain-lain',
  'uncategorized',
  'umum',
  '-',
]);

const STOPWORDS = new Set([
  'bayar',
  'pembayaran',
  'beli',
  'pembelian',
  'transaksi',
  'transfer',
  'via',
  'qris',
  'dari',
  'ke',
  'di',
  'untuk',
  'dan',
  'atau',
  'dengan',
  'yang',
  'pada',
  'rp',
  'idr',
  'bulan',
  'bulanan',
  'the',
  'and',
  'for',
  'with',
  'payment',
]);

export type SimilarityConfidenceLevel = 'high' | 'medium' | 'low';

export interface CategorySimilarityProposal {
  transactionId: string;
  date: string;
  description: string;
  amount: number;
  type: Transaction['type'];
  currentCategory: string;
  proposedCategory: string | null;
  confidencePct: number; // 0-99
  confidenceLevel: SimilarityConfidenceLevel;
  matchedExampleDescription: string | null;
  matchCount: number;
}

export interface CategorySimilaritySummary {
  totalUnlabeled: number;
  matchedCount: number;
  highConfidenceCount: number;
  proposals: CategorySimilarityProposal[];
}

/**
 * Returns true if the category represents an unlabeled or generic catch-all entry
 * ('Tanpa Kategori', empty, or 'Lainnya').
 */
export function isUnlabeledCategory(category?: string | null): boolean {
  const normalized = (category || '').trim().toLowerCase();
  return UNLABELED_CATEGORIES.has(normalized);
}

/**
 * Normalizes a transaction description into cleaned alphanumeric tokens,
 * stripping punctuation, standalone numbers, and Indonesian/English filler stopwords.
 */
export function normalizeDescription(text?: string | null): {
  phrase: string;
  tokens: string[];
} {
  const cleaned = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { phrase: '', tokens: [] };
  }

  const rawTokens = cleaned.split(' ').filter((t) => t.length >= 2);
  const filteredTokens = rawTokens.filter((t) => !STOPWORDS.has(t));
  const tokens = filteredTokens.length > 0 ? filteredTokens : rawTokens;

  return {
    phrase: tokens.join(' '),
    tokens: Array.from(new Set(tokens)),
  };
}

function extractBigrams(str: string): Map<string, number> {
  const compact = str.replace(/\s+/g, '');
  const bigrams = new Map<string, number>();
  if (compact.length < 2) return bigrams;
  for (let i = 0; i < compact.length - 1; i++) {
    const bg = compact.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  return bigrams;
}

function diceBigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const bgA = extractBigrams(a);
  const bgB = extractBigrams(b);
  let totalA = 0;
  let totalB = 0;
  bgA.forEach((v) => {
    totalA += v;
  });
  bgB.forEach((v) => {
    totalB += v;
  });
  if (totalA === 0 || totalB === 0) return 0;

  let intersection = 0;
  bgA.forEach((countA, key) => {
    const countB = bgB.get(key) || 0;
    intersection += Math.min(countA, countB);
  });

  return (2 * intersection) / (totalA + totalB);
}

/**
 * Computes a blended similarity score in [0, 1] between two transaction descriptions
 * using token Jaccard overlap, character-bigram Dice similarity, and substring/prefix bonus.
 */
export function computeDescriptionSimilarity(descA: string, descB: string): number {
  const normA = normalizeDescription(descA);
  const normB = normalizeDescription(descB);

  if (!normA.phrase || !normB.phrase) return 0;
  if (normA.phrase === normB.phrase) return 1;

  // 1. Token Jaccard & Overlap coefficient (handles same merchant across different branches/items)
  const setA = new Set(normA.tokens);
  const setB = new Set(normB.tokens);
  let matchedTokenWeight = 0;
  setA.forEach((tokA) => {
    if (setB.has(tokA)) {
      matchedTokenWeight += 1;
    } else {
      for (const tokB of setB) {
        if (
          tokA.length >= 4 &&
          tokB.length >= 4 &&
          (tokA.startsWith(tokB) || tokB.startsWith(tokA))
        ) {
          matchedTokenWeight += 0.75;
          break;
        }
      }
    }
  });
  const minSetSize = Math.min(setA.size, setB.size);
  const clampedMatched = Math.min(matchedTokenWeight, minSetSize);
  const unionSize = setA.size + setB.size - clampedMatched;
  const jaccard = unionSize > 0 ? clampedMatched / unionSize : 0;
  const overlapCoeff = minSetSize > 0 ? clampedMatched / minSetSize : 0;

  // 2. Character bigram Dice coefficient (resilient to minor typos & merchant code suffixes)
  const dice = diceBigramSimilarity(normA.phrase, normB.phrase);

  // 3. Containment or shared leading merchant-token bonus (e.g., "Kopi Kenangan Sudirman" vs "Kopi Kenangan Thamrin")
  const shorter = normA.phrase.length <= normB.phrase.length ? normA.phrase : normB.phrase;
  const longer = normA.phrase.length > normB.phrase.length ? normA.phrase : normB.phrase;
  const hasContainment = shorter.length >= 4 && longer.includes(shorter);
  const hasSharedPrefixToken =
    normA.tokens.length > 0 &&
    normB.tokens.length > 0 &&
    normA.tokens[0] === normB.tokens[0] &&
    normA.tokens[0].length >= 4;
  const prefixOrContainmentBonus = hasContainment ? 1 : hasSharedPrefixToken ? 0.7 : 0;

  const blended =
    jaccard * 0.35 +
    overlapCoeff * 0.25 +
    dice * 0.25 +
    prefixOrContainmentBonus * 0.15;
  return Math.min(1, Math.max(0, blended));
}

const MIN_SIMILARITY_THRESHOLD = 0.22;
const TOP_K_NEIGHBORS = 5;

/**
 * Scans unlabeled transactions ('Tanpa Kategori', empty, or 'Lainnya') and uses
 * historical description similarity matching to propose category updates with
 * calibrated confidence scores.
 */
export function proposeCategoriesBySimilarity(
  transactions: Transaction[]
): CategorySimilaritySummary {
  const safeTxs = transactions || [];

  const labeledCorpus: Transaction[] = [];
  const unlabeledTargets: Transaction[] = [];

  safeTxs.forEach((tx) => {
    if (!tx) return;
    const nature = classifyTransaction(tx);
    if (nature === 'internal_transfer' || nature === 'non_cash_adjustment') return;

    if (isUnlabeledCategory(tx.category)) {
      unlabeledTargets.push(tx);
    } else if (tx.description && tx.description.trim().length > 0) {
      labeledCorpus.push(tx);
    }
  });

  // Pre-group historical corpus by transaction type for fast, type-consistent matching
  const corpusByType = new Map<string, Transaction[]>();
  labeledCorpus.forEach((tx) => {
    const list = corpusByType.get(tx.type) || [];
    list.push(tx);
    corpusByType.set(tx.type, list);
  });

  const proposals: CategorySimilarityProposal[] = unlabeledTargets.map((target) => {
    const currentCategory = (target.category || '').trim() || 'Tanpa Kategori';
    const candidates = corpusByType.get(target.type) || [];

    if (!target.description || !target.description.trim() || candidates.length === 0) {
      return {
        transactionId: target.id,
        date: target.date,
        description: target.description || '(Tanpa deskripsi)',
        amount: Math.abs(Number(target.amount) || 0),
        type: target.type,
        currentCategory,
        proposedCategory: null,
        confidencePct: 0,
        confidenceLevel: 'low',
        matchedExampleDescription: null,
        matchCount: 0,
      };
    }

    const scoredMatches: {
      category: string;
      description: string;
      similarity: number;
    }[] = [];

    for (const hist of candidates) {
      if (hist.id === target.id) continue;
      const sim = computeDescriptionSimilarity(target.description, hist.description);
      if (sim >= MIN_SIMILARITY_THRESHOLD) {
        scoredMatches.push({
          category: hist.category.trim(),
          description: hist.description.trim(),
          similarity: sim,
        });
      }
    }

    if (scoredMatches.length === 0) {
      return {
        transactionId: target.id,
        date: target.date,
        description: target.description,
        amount: Math.abs(Number(target.amount) || 0),
        type: target.type,
        currentCategory,
        proposedCategory: null,
        confidencePct: 0,
        confidenceLevel: 'low',
        matchedExampleDescription: null,
        matchCount: 0,
      };
    }

    scoredMatches.sort((a, b) => b.similarity - a.similarity);
    const topNeighbors = scoredMatches.slice(0, TOP_K_NEIGHBORS);

    // Weighted vote per category using squared similarity
    const categoryVotes = new Map<
      string,
      {
        displayName: string;
        weightSum: number;
        bestSim: number;
        bestDesc: string;
        count: number;
      }
    >();

    let totalWeight = 0;
    for (const m of topNeighbors) {
      const key = m.category.toLowerCase();
      const w = m.similarity * m.similarity;
      totalWeight += w;

      const existing = categoryVotes.get(key);
      if (existing) {
        existing.weightSum += w;
        existing.count += 1;
        if (m.similarity > existing.bestSim) {
          existing.bestSim = m.similarity;
          existing.bestDesc = m.description;
        }
      } else {
        categoryVotes.set(key, {
          displayName: m.category,
          weightSum: w,
          bestSim: m.similarity,
          bestDesc: m.description,
          count: 1,
        });
      }
    }

    const winner = Array.from(categoryVotes.values()).sort(
      (a, b) => b.weightSum - a.weightSum || b.bestSim - a.bestSim
    )[0];

    // Calibrate confidence combining best neighbor similarity + consensus among top neighbors
    const consensusRatio = totalWeight > 0 ? winner.weightSum / totalWeight : 0;
    const repeatBonus = Math.min(0.08, (winner.count - 1) * 0.03);
    const rawConfidence =
      winner.bestSim * 0.72 + consensusRatio * winner.bestSim * 0.28 + repeatBonus;
    const confidencePct = Math.min(99, Math.max(10, Math.round(rawConfidence * 100)));

    const confidenceLevel: SimilarityConfidenceLevel =
      confidencePct >= 75 ? 'high' : confidencePct >= 45 ? 'medium' : 'low';

    return {
      transactionId: target.id,
      date: target.date,
      description: target.description,
      amount: Math.abs(Number(target.amount) || 0),
      type: target.type,
      currentCategory,
      proposedCategory: winner.displayName,
      confidencePct,
      confidenceLevel,
      matchedExampleDescription: winner.bestDesc,
      matchCount: winner.count,
    };
  });

  proposals.sort((a, b) => {
    if (b.confidencePct !== a.confidencePct) return b.confidencePct - a.confidencePct;
    return String(b.date || '').localeCompare(String(a.date || ''));
  });

  const matchedCount = proposals.filter((p) => p.proposedCategory !== null).length;
  const highConfidenceCount = proposals.filter((p) => p.confidenceLevel === 'high').length;

  return {
    totalUnlabeled: proposals.length,
    matchedCount,
    highConfidenceCount,
    proposals,
  };
}
