import { SCORING } from "./scoring";

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) throw new Error("vector length mismatch");
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

export const isDuplicate = (maxCosine: number) => maxCosine >= SCORING.duplicateCosine;

/**
 * Deterministic local embedding (hashed character 3-grams + word unigrams, L2-normalised).
 * Used when no embedding provider key is configured; near-identical texts score ≥ 0.88 and
 * unrelated texts score low, which is what the duplicate pre-screen needs. Not a semantic model.
 */
export function localEmbedding(text: string, dims = 1536): number[] {
  const v = new Float64Array(dims);
  const norm = text.toLowerCase().normalize("NFKC").replace(/https?:\/\/\S+/g, " ").replace(/[^\p{L}\p{N}@#$ ]+/gu, " ").replace(/\s+/g, " ").trim();
  const add = (tok: string, w: number) => {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) h = Math.imul(h ^ tok.charCodeAt(i), 16777619);
    const idx = (h >>> 0) % dims;
    v[idx]! += (h & 0x80000000 ? -1 : 1) * w;
  };
  const padded = ` ${norm} `;
  for (let i = 0; i + 3 <= padded.length; i++) add("c:" + padded.slice(i, i + 3), 1);
  for (const w of norm.split(" ")) if (w) add("w:" + w, 2);
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return Array.from(v, (x) => x / n);
}
