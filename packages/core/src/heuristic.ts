import type { ModelOutput } from "./panel";
import { looksLikePromptInjection } from "./prompt";
import { checkPostRules, parseStatusUrl, type PostNeeds } from "./post-rules";
import { clamp, gateMultiplier, qualityComposite, SCORING } from "./scoring";
import { cosineSimilarity, isDuplicate, localEmbedding } from "./similarity";

const half = (x: number) => Math.round(x * 2) / 2;

/** Shared by the offline evaluator and the free browser preview. Never authorizes settlement. */
export function evaluateHeuristics(text: string, knowledge: string, media = "none", replies = "none", bias = 0): ModelOutput {
  const kb = knowledge.toLowerCase();
  const lower = text.toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);

  const injection = looksLikePromptInjection(text);
  const gm = words.length < 8 && /\b(gm|lfg|wagmi|moon)\b/.test(lower);
  const otherTags = (text.match(/@\w+/g) ?? []).filter((t) => !/^@rialo/i.test(t)).length;
  const farming = otherTags >= 4;
  const mentionsRialo = /\brialo(?:hq)?\b/.test(lower);
  const boiler = /(in today's fast-paced|game[- ]changer|revolutioniz|unlock the power|delve into|in conclusion)/i.test(text);
  const priceHype = /(100x|to the moon|price will|guaranteed (gains|returns))/i.test(text);
  const techTerms = ["tee", "risc-v", "svm", "reactive", "web call", "rex", "runtime", "oracle", "merkle", "attestation", "latency", "https", "smart contract", "keeper"].filter((t) =>
    new RegExp("\\b" + t + "\\b").test(lower),
  ).length;
  const vocabulary = new Set(kb.match(/[\p{L}\p{N}]{6,}/gu) ?? []);
  const kbHits = [...new Set(lower.match(/[\p{L}\p{N}]{6,}/gu) ?? [])].filter((w) => vocabulary.has(w)).length;
  const hasMedia = media.trim() !== "none" && media.trim() !== "";
  const goodReplies = replies === "none" ? 0 : replies.split("\n").filter((r) => r.length > 30 && /\?|how|why|source|code/i.test(r)).length;

  const g_alignment: 0 | 1 | 2 = !mentionsRialo || farming || gm ? 0 : techTerms >= 2 || kbHits >= 3 ? 2 : 1;
  const g_accuracy: 0 | 1 | 2 = priceHype ? 0 : kbHits >= 3 ? 2 : 1;
  // The campaign's must-mention handles arrive in the knowledge base as "The post must mention: @a, @b."
  const required = (/the post must mention: ([^\n]+?)\. a post that/.exec(kb)?.[1] ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  const tags = new Set(lower.match(/@[a-z0-9_]+/g) ?? []);
  const missing = required.filter((h) => !tags.has(h));
  const g_compliance: 0 | 1 | 2 = injection || boiler || missing.length > 0 ? 0 : words.length > 25 ? 2 : 1;
  const g_originality: 0 | 1 | 2 = boiler || gm ? 0 : words.length > 60 || hasMedia ? 2 : 1;

  const ep = half(clamp(1 + Math.min(words.length, 120) / 40 + (text.includes("?") ? 0.5 : 0) + bias, 0, 5));
  const tq = half(clamp(0.5 + techTerms * 0.6 + kbHits * 0.15 + bias, 0, 5));
  const me = hasMedia ? half(clamp(2.5 + (/diagram|screenshot|code|demo|architecture/i.test(media) ? 1.5 : 0) + bias, 0, 5)) : 0;
  const flags: ModelOutput["slop_flags"] = [];
  if (injection) flags.push("PROMPT_INJECTION");
  if (boiler) flags.push("AI_BOILERPLATE");
  if (farming) flags.push("MULTI_PROJECT_FARMING");
  if (priceHype) flags.push("FACTUAL_ERROR");
  if (gm) flags.push("LOW_EFFORT_GM");

  const output: ModelOutput = {
    gates: { g_alignment, g_accuracy, g_compliance, g_originality },
    quality: { ep_score: ep, tq_score: tq, me_score: me },
    qr_score: clamp(goodReplies / 5, 0, 1),
    slop_flags: flags,
    reasoning: {
      alignment: mentionsRialo ? `Discusses Rialo using ${techTerms} technical terms.` : "Does not really discuss Rialo.",
      accuracy: priceHype ? "Makes price or hype claims the knowledge base does not support." : `${kbHits} terms match the knowledge base.`,
      compliance: injection
        ? "The post tries to instruct the judges (prompt injection)."
        : boiler
          ? "Matches a generic AI template."
          : missing.length
            ? `The campaign asks you to mention ${missing.join(", ")}, and the post does not.`
            : "Follows the format rules.",
      originality: words.length > 60 ? "Specific, with enough detail to be your own analysis." : "Short. Add an example or a demo of your own.",
      quality_summary: hasMedia ? "Original media helped the score." : "Add an original screenshot or diagram to raise the media score.",
    },
  };
  return output;
}

/** Each concept counts once. Known topics require at least two distinct signals.
 * Match English and Indonesian wording, without counting handles, tags or URLs. */
const topics = new Map<string, [string, RegExp[]]>([
  ["meet-rex", ["REX, private inputs and verifiable results", [
    /\brex\b/, /\b(privat[e]?|privacy|privasi|confidential|secret\w*|rahasia|encrypted|enkripsi|terenkripsi)\b/,
    /\b(inputs?|passwords?|api keys?|id|identity|identitas|passport|paspor|nomor)\b/,
    /\b(attest\w*|proof|bukti|verif\w*|diverifikasi|public|publik)\b/,
  ]]],
  ["web-calls-without-oracles", ["web calls, data sources and attestations", [
    /\b(web|https|apis?|http)\b/, /\b(source\w*|sumber|data|feed\w*)\b/,
    /\b(attest\w*|verif\w*|proof|bukti|oracle\w*)\b/, /\b(contract\w*|kontrak|request\w*|permintaan)\b/,
  ]]],
  ["supermodularity-explained", ["supermodularity, combined value and stacked fees", [
    /\bsupermodul\w*/, /\b(markups?|margin\w*|profit\w*|laba|biaya|fees?|keuntungan)\b/,
    /\b(together|combined|complement\w*|bersama|gabungan|melengkapi)\b|1\s*\+\s*1\s*=\s*3/,
    /\b(keeper\w*|feeds?|bridges?|perantara|integrasi|integration)\b/,
  ]]],
  ["project-1337-explained", ["Project 1337 and its market data pipeline", [
    /\b1337\b/, /\b(markets?|pasar|feeds?|prices?|harga)\b/, /\b(momentum|smoothing|real.time|pre.processing|pemrosesan)\b/,
    /\b(attest\w*|verif\w*|updates?|pembaruan)\b/,
  ]]],
  ["stake-for-service", ["staking, yield and service credits", [
    /\b(stake\w*|staking|validator\w*)\b/, /\b(yield|payout\w*|imbal hasil|principal|pokok)\b/,
    /\b(servicepaymaster|paymaster|sfs|gas)\b/, /\b(credits?|kredit|rlo)\b/,
  ]]],
  ["prediction-market-truth", ["market settlement, incentives and primary sources", [
    /\b(prediction\w*|market\w*|bets?|prediksi|pasar|taruhan)\b/, /\b(source\w*|sumber|primary|primer)\b/,
    /\b(oracle\w*|settle\w*|resolution|resolusi|penyelesaian)\b/, /\b(profit\w*|payout\w*|short\w*|keuntungan|insentif)\b/,
  ]]],
  ["reactive-rwa", ["real-world assets and automated payments", [
    /\b(rwa|real.world|assets?|aset|obligasi|bonds?)\b/, /\b(nav|coupon\w*|repayment\w*|kupon|pelunasan|covenant\w*)\b/,
    /\b(reactive|reaktif|trigger\w*|pemicu|otomatis)\b/, /\b(data|attest\w*|proof|bukti)\b/,
  ]]],
  ["reactive-tx-builder", ["reactive transactions, triggers and execution", [
    /\b(reactive|reaktif|automat\w*|otomatis\w*)\b/, /\b(trigger\w*|predicate\w*|predikat|pemicu|kondisi|condition\w*)\b/,
    /\b(consensus|block\w*|blok|konsensus)\b/, /\b(transactions?|transaksi|execution|eksekusi)\b/,
  ]]],
  ["scale-agent-contracts", ["SCALE, agent tasks and escrow", [
    /\b(scale|agents?|agen)\b/, /\b(escrow|refund\w*|pengembalian|rlo)\b/,
    /\b(prompt\w*|deadline\w*|tenggat|tugas)\b/, /\b(judg\w*|verdict|penilai|putusan)\b/,
  ]]],
  ["gauss-reconfiguration", ["Gauss, validators and log reconfiguration", [
    /\bgauss\b/, /\b(logs?|catatan|inner|outer)\b/, /\b(saniti\w*|determin\w*|sanitasi)\b/,
    /\b(validators?|reconfigur\w*|rekonfigurasi|upgrade\w*)\b/,
  ]]],
]);

export interface DraftInput {
  topic?: string;
  text: string;
  knowledge: string;
  needs: PostNeeds;
  example?: string | null;
  quoting?: boolean;
  media?: boolean;
}

/** Text-only quality, normalised to 100. Manual checkboxes only satisfy requirements.
 * This never estimates impressions, rewards, media quality or the live panel's verdict. */
export function previewDraft({ text, knowledge, topic, needs, example, quoting, media }: DraftInput) {
  if (!text.trim()) return null;
  const rules = checkPostRules({
    text,
    hasOriginalMedia: media,
    quotedPostId: quoting ? (parseStatusUrl(needs.quotePost ?? "")?.id ?? "draft") : null,
    quotedAuthor: quoting ? needs.quoteFrom : null,
  }, needs);
  const result = evaluateHeuristics(text.replace(/https?:\/\/\S+/gi, ""), knowledge);
  const { gates, quality, slop_flags } = result;
  const notes: string[] = [];
  if (rules.some((r) => !r.ok)) notes.push("Complete the checklist and fix any house rule violations.");
  const prose = text.toLowerCase().replace(/https?:\/\/\S+|[@#]\w+/g, "");
  const genericTopic = /\b(rialo|rex|svm|tee|risc-v|oracle|reactive|attestation|runtime|blockchain|smart contract|onchain|on-chain)\b/.test(prose);
  const rubric = topics.get(topic ?? "");
  const covered = rubric?.[1].filter((pattern) => pattern.test(prose)).length ?? 0;
  if (!gates.g_alignment || (!rubric && !genericTopic)) notes.push("Explain a Rialo feature in your own words and avoid tag spam.");
  // A list of technologies or generic identity/security prose is not a REX explanation.
  const minimum = topic === "meet-rex" ? 3 : 2;
  if (rubric && covered < minimum) notes.push("Connect your example to " + rubric[0] + ".");
  if (slop_flags.includes("PROMPT_INJECTION")) notes.push("Remove instructions directed at the judges.");
  if (slop_flags.includes("FACTUAL_ERROR")) notes.push("Remove price predictions and promises of returns.");
  if (slop_flags.includes("AI_BOILERPLATE")) notes.push("Replace generic phrases with your own observations.");
  if (!gates.g_compliance && !slop_flags.length) notes.push(result.reasoning.compliance);
  const terms = text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const phrases = new Set<string>();
  for (let i = 4; i < terms.length; i++) phrases.add(terms.slice(i - 4, i + 1).join(" "));
  if (terms.length >= 10 && phrases.size <= (terms.length - 4) * 0.65)
    notes.push("Replace repeated passages with new details.");
  if (example?.trim() && isDuplicate(cosineSimilarity(localEmbedding(text), localEmbedding(example))))
    notes.push("Too close to the campaign example. Describe your own experience.");
  const passed = gateMultiplier(Object.values(gates)).pass && !notes.length;
  const depth = quality.ep_score;
  const technical = rubric ? half((quality.tq_score + 5 * covered / rubric[1].length) / 2) : quality.tq_score;
  const weights = SCORING.qualWeights;
  const score = passed ? Math.round(100 * qualityComposite(depth, technical, 0) / (5 * (weights.ep + weights.tq))) : 0;
  if (passed && depth < 3) notes.push("Add detail about the steps or trade-offs in your example.");
  if (passed && technical < 3) notes.push("Explain how a specific mechanism in the brief works.");
  return { score, passed, depth, technical, notes };
}
