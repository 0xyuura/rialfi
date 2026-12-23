/**
 * Post rules: what every post must do, checked the same way in the browser (the draft checker), at submit
 * (before the fee is charged) and in the judges' brief. Two groups:
 *
 * - Campaign needs, set per campaign: accounts to mention, hashtags, a post to quote, a link, media, a minimum
 *   length. Each is checked against the post itself.
 * - House rules, the same for every campaign: the patterns of low-effort and machine-written posts (dashes,
 *   stock phrases, bait, price talk, styled letters, hashtag and tag stuffing). A post that breaks one is sent
 *   back before it costs anything, with the rule it broke.
 *
 * Browser-safe: no dependencies.
 */

/** What a campaign asks every post to include. Every field is optional; an empty object asks for nothing. */
export interface PostNeeds {
  /** Accounts the post must mention, like "@RialoHQ". */
  mention?: string[];
  /** Hashtags the post must carry, like "#Rialo". Any other hashtag breaks the house rule. */
  hashtags?: string[];
  /** The post must quote this exact post (an x.com status link). */
  quotePost?: string | null;
  /** The post must quote any post from this account, like "@RialoHQ". */
  quoteFrom?: string | null;
  /** The post must link to this site ("rialo.io"), or to any site with "any". */
  link?: string | null;
  /** The post must carry an image or a video. */
  media?: boolean;
  /** Fewest words, not counting links, mentions and hashtags. Defaults to MIN_WORDS. */
  minWords?: number;
  /** Suggestions shown under "Optional": never checked and never a reason to send a post back. */
  optional?: string[];
}

/** The parts of a post the rules read. */
export interface PostForRules {
  text: string;
  hasOriginalMedia?: boolean;
  /** Id of the post this one quotes, when it is a quote post. */
  quotedPostId?: string | null;
  /** Handle of the account this one quotes, when known. */
  quotedAuthor?: string | null;
  /** Expanded links in the post (X shortens them to t.co in the text). */
  links?: string[];
}

export type RuleGroup = "needs" | "house";

export interface RuleResult {
  key: string;
  group: RuleGroup;
  /** What the rule asks, as a short instruction. */
  label: string;
  ok: boolean;
  /** What was found, when the rule failed. */
  detail?: string;
}

export const MIN_WORDS = 35;
export const MAX_TAGS = 3;
export const MAX_EMOJI = 3;
export const MAX_EXCLAMATIONS = 2;

/** House rules as the campaign page lists them, under "Avoid". The keys match the checks below. */
export const HOUSE_RULES: ReadonlyArray<{ key: string; avoid: string }> = [
  { key: "dash", avoid: "Don't use em dashes or en dashes (— –). Use a comma, a colon or a full stop." },
  { key: "slop", avoid: "Don't use stock phrases like \"game changer\", \"let's dive in\", \"in today's fast-paced world\" or \"unlock the power\"." },
  { key: "hashtags", avoid: "Don't add hashtags the campaign does not ask for." },
  { key: "tags", avoid: `Don't tag more than ${MAX_TAGS} accounts, the ones the campaign asks for included.` },
  { key: "bait", avoid: "Don't ask for likes, reposts, follows or wallets, and don't run giveaways." },
  { key: "price", avoid: "Don't talk price, pumps, \"100x\" or token predictions." },
  { key: "styled", avoid: "Don't use styled letters (𝐛𝐨𝐥𝐝, 𝘪𝘵𝘢𝘭𝘪𝘤) or write in capitals." },
  { key: "emoji", avoid: `Don't use more than ${MAX_EMOJI} emoji or ${MAX_EXCLAMATIONS} exclamation marks.` },
  { key: "shortener", avoid: "Don't hide links behind shorteners like bit.ly." },
];

const DASHES = /[\u2012\u2013\u2014\u2015]/g;
const URL_RE = /\bhttps?:\/\/\S+/gi;
const MENTION_RE = /(^|[^\p{L}\p{N}_@])@([A-Za-z0-9_]{1,15})\b/gu;
const HASHTAG_RE = /(^|[^\p{L}\p{N}_&#])#([\p{L}\p{N}_]{1,100})/gu;
const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const STYLED_RE = /[\u{1D400}-\u{1D7FF}]/u;
const SHORTENERS = ["bit.ly", "tinyurl.com", "t.ly", "cutt.ly", "rb.gy", "ow.ly", "is.gd", "shorturl.at", "rebrand.ly", "tiny.cc", "buff.ly", "lnkd.in"];

/** Phrases that mark a post as written by a template or a model and not by the person. Matched as whole words. */
export const STOCK_PHRASES = [
  "game changer",
  "game-changer",
  "game changing",
  "game-changing",
  "in today's fast-paced",
  "fast-paced world",
  "ever-evolving",
  "ever evolving landscape",
  "revolutionize",
  "revolutionizing",
  "revolutionise",
  "unlock the power",
  "unlock the full potential",
  "unlock the potential",
  "unleash the",
  "let's dive in",
  "let's dive into",
  "dive into the world",
  "buckle up",
  "the future is here",
  "a testament to",
  "harness the power",
  "paradigm shift",
  "seamlessly",
  "elevate your",
  "delve",
  "in conclusion",
  "look no further",
  "stay tuned",
  "the future of web3",
];

const BAIT = [
  /\blike (?:and|&|\+) (?:rt|retweet|repost|share)\b/i,
  /\b(?:rt|retweet|repost) (?:to|if|for)\b/i,
  /\bfollow (?:me|us|for more)\b/i,
  /\btag (?:\d+|a|two|three|your) (?:friends?|frens?|people|accounts?)\b/i,
  /\bdrop (?:your|ur) (?:wallet|address|evm|sol|addy)\b/i,
  /\bcomment below\b/i,
  /\bgiveaway\b/i,
  /\bairdrop alert\b/i,
];

const PRICE = [
  /\bto the moon\b/i,
  /\bmoon(?:ing)? soon\b/i,
  /\bpump(?:ing|ed|s)?\b/i,
  /\bprice (?:target|prediction|action)\b/i,
  /\b\d{2,5}x (?:gains?|returns?|potential|soon|incoming)\b/i,
  /\bwen (?:token|tge|airdrop|moon|listing)\b/i,
  /\bnfa\b/i,
  /\bnot financial advice\b/i,
  /\b(?:buy|ape) (?:now|in)\b/i,
];

const lower = (s: string) => s.toLowerCase();
const bare = (handle: string) => handle.replace(/^[@#]/, "").toLowerCase();
/** The handle as written, without its @: matching is case-blind, display keeps the case. */
const shown = (handle: string) => handle.trim().replace(/^[@#]/, "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function mentionsIn(text: string): string[] {
  return [...new Set([...text.matchAll(MENTION_RE)].map((m) => m[2]!.toLowerCase()))];
}

export function hashtagsIn(text: string): string[] {
  return [...new Set([...text.matchAll(HASHTAG_RE)].map((m) => m[2]!.toLowerCase()))];
}

/** Words of prose: links, mentions and hashtags do not count. */
export function wordCount(text: string): number {
  const prose = text.replace(URL_RE, " ").replace(MENTION_RE, "$1 ").replace(HASHTAG_RE, "$1 ");
  return prose.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/** Links in the post: the expanded ones when the source gives them, otherwise the ones written in the text. */
function linksOf(post: PostForRules): string[] {
  const written = (post.text ?? "").match(URL_RE) ?? [];
  return [...(post.links ?? []), ...written].map((l) => l.replace(/[).,]+$/, ""));
}

const STATUS_RE = /^\s*(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/(\w{1,15})\/status(?:es)?\/(\d{5,25})/i;

/** "https://x.com/RialoHQ/status/123" → { handle: "rialohq", id: "123" }. */
export function parseStatusUrl(url: string): { handle: string; id: string } | null {
  const m = STATUS_RE.exec(url ?? "");
  return m ? { handle: m[1]!.toLowerCase(), id: m[2]! } : null;
}

function snippet(text: string, index: number): string {
  const start = Math.max(0, index - 18);
  return `"${start > 0 ? "…" : ""}${text.slice(start, index + 18).replace(/\s+/g, " ").trim()}…"`;
}

/** The checklist a campaign shows under "Your post needs", in the order a writer meets them. */
export function needsChecklist(needs: PostNeeds): Array<{ key: string; kind: "quote" | "mention" | "hashtag" | "link" | "media" | "length"; value: string; label: string }> {
  const out: ReturnType<typeof needsChecklist> = [];
  const quote = needs.quotePost ? parseStatusUrl(needs.quotePost) : null;
  if (quote) out.push({ key: "quote", kind: "quote", value: `https://x.com/${quote.handle}/status/${quote.id}`, label: "Quote this post" });
  else if (needs.quoteFrom) out.push({ key: "quote", kind: "quote", value: `@${shown(needs.quoteFrom)}`, label: "Quote a post from" });
  for (const h of needs.mention ?? []) out.push({ key: `mention:${bare(h)}`, kind: "mention", value: `@${shown(h)}`, label: "Tag this account" });
  for (const h of needs.hashtags ?? []) out.push({ key: `hashtag:${bare(h)}`, kind: "hashtag", value: `#${h.replace(/^#/, "")}`, label: "Include this hashtag" });
  if (needs.link) out.push({ key: "link", kind: "link", value: needs.link === "any" ? "Any site outside X" : needs.link, label: needs.link === "any" ? "Link to a source" : "Link to this site" });
  if (needs.media) out.push({ key: "media", kind: "media", value: "One you made yourself", label: "Attach an image or a video" });
  out.push({ key: "length", kind: "length", value: `${needs.minWords ?? MIN_WORDS}+ words`, label: "Write it out" });
  return out;
}

/** Every rule, campaign needs first, each with whether the post meets it. */
export function checkPostRules(post: PostForRules, needs: PostNeeds = {}): RuleResult[] {
  const text = post.text ?? "";
  const lc = lower(text);
  const out: RuleResult[] = [];
  const mentions = mentionsIn(text);
  const tags = hashtagsIn(text);
  const links = linksOf(post);

  // Campaign needs.
  const quote = needs.quotePost ? parseStatusUrl(needs.quotePost) : null;
  if (quote) {
    out.push({ key: "quote", group: "needs", label: `Quote this post: x.com/${quote.handle}/status/${quote.id}`, ok: post.quotedPostId === quote.id, detail: post.quotedPostId ? "the post quotes a different post" : "the post does not quote a post" });
  } else if (needs.quoteFrom) {
    const want = bare(needs.quoteFrom);
    const quotedHandle = post.quotedAuthor ? bare(post.quotedAuthor) : links.map(parseStatusUrl).find(Boolean)?.handle;
    out.push({ key: "quote", group: "needs", label: `Quote a post from @${shown(needs.quoteFrom)}`, ok: Boolean(post.quotedPostId) && quotedHandle === want, detail: post.quotedPostId ? `the quoted post is not from @${shown(needs.quoteFrom)}` : "the post does not quote a post" });
  }
  for (const h of needs.mention ?? []) {
    out.push({ key: `mention:${bare(h)}`, group: "needs", label: `Mention @${shown(h)}`, ok: mentions.includes(bare(h)), detail: `@${shown(h)} is not in the post` });
  }
  for (const h of needs.hashtags ?? []) {
    out.push({ key: `hashtag:${bare(h)}`, group: "needs", label: `Include the hashtag #${h.replace(/^#/, "")}`, ok: tags.includes(bare(h)), detail: `#${h.replace(/^#/, "")} is not in the post` });
  }
  if (needs.link) {
    const external = links.map(hostOf).filter((host) => host && !/^(?:x|twitter|t)\.co(?:m)?$/.test(host) && host !== "t.co");
    const want = needs.link.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
    // X links a bare domain written in the text ("rialo.io/docs") on its own, and oEmbed gives the text without the scheme.
    const bareDomain = new RegExp(`(^|[^\\w.@/-])(?:[\\w-]+\\.)*${escape(want)}(?=$|[/\\s),.!?])`, "i").test(text);
    const ok = needs.link === "any" ? external.length > 0 : bareDomain || external.some((host) => host === want || host.endsWith(`.${want}`));
    out.push({ key: "link", group: "needs", label: needs.link === "any" ? "Link to a source" : `Link to ${want}`, ok, detail: needs.link === "any" ? "no link in the post" : `no link to ${want} in the post` });
  }
  if (needs.media) {
    out.push({ key: "media", group: "needs", label: "Attach an image or a video you made", ok: Boolean(post.hasOriginalMedia), detail: "the post has no image or video" });
  }
  const minWords = needs.minWords ?? MIN_WORDS;
  const words = wordCount(text);
  out.push({ key: "length", group: "needs", label: `At least ${minWords} words of your own`, ok: words >= minWords, detail: `${words} ${words === 1 ? "word" : "words"}, not counting links, mentions and hashtags` });

  // House rules.
  const dashes = [...text.matchAll(DASHES)];
  out.push({ key: "dash", group: "house", label: "No em dashes or en dashes (— –)", ok: dashes.length === 0, detail: dashes.length ? `${dashes.length} found, first at ${snippet(text, dashes[0]!.index!)}` : undefined });

  const stock = STOCK_PHRASES.filter((p) => new RegExp(`(^|[^\\p{L}])${escape(p)}`, "iu").test(lc));
  out.push({ key: "slop", group: "house", label: "No stock phrases", ok: stock.length === 0, detail: stock.length ? `found: ${stock.map((s) => `"${s}"`).join(", ")}` : undefined });

  const allowedTags = new Set((needs.hashtags ?? []).map(bare));
  const extraTags = tags.filter((t) => !allowedTags.has(t));
  out.push({ key: "hashtags", group: "house", label: allowedTags.size ? "No hashtags beyond the ones the campaign asks for" : "No hashtags", ok: extraTags.length === 0, detail: extraTags.length ? `found: ${extraTags.map((t) => `#${t}`).join(", ")}` : undefined });

  out.push({ key: "tags", group: "house", label: `Tag at most ${MAX_TAGS} accounts`, ok: mentions.length <= MAX_TAGS, detail: `${mentions.length} accounts tagged` });

  const bait = BAIT.map((re) => re.exec(text)).find(Boolean);
  out.push({ key: "bait", group: "house", label: "No engagement bait", ok: !bait, detail: bait ? `found: "${bait[0]}"` : undefined });

  const price = PRICE.map((re) => re.exec(text)).find(Boolean);
  out.push({ key: "price", group: "house", label: "No price talk", ok: !price, detail: price ? `found: "${price[0]}"` : undefined });

  const letters = text.replace(URL_RE, "").replace(MENTION_RE, "$1").replace(HASHTAG_RE, "$1").match(/\p{L}/gu) ?? [];
  const capitals = letters.filter((c) => c !== c.toLowerCase() && c === c.toUpperCase()).length;
  const shouting = letters.length >= 40 && capitals / letters.length > 0.3;
  const styled = STYLED_RE.test(text);
  out.push({ key: "styled", group: "house", label: "Plain letters, no capitals shouting", ok: !styled && !shouting, detail: styled ? "the post uses styled Unicode letters" : `${Math.round((capitals / Math.max(1, letters.length)) * 100)}% of the letters are capitals` });

  const emoji = (text.match(EMOJI_RE) ?? []).length;
  const bangs = (text.match(/!/g) ?? []).length;
  out.push({ key: "emoji", group: "house", label: `At most ${MAX_EMOJI} emoji and ${MAX_EXCLAMATIONS} exclamation marks`, ok: emoji <= MAX_EMOJI && bangs <= MAX_EXCLAMATIONS, detail: `${emoji} emoji, ${bangs} exclamation marks` });

  const short = links.map(hostOf).find((host) => SHORTENERS.includes(host));
  out.push({ key: "shortener", group: "house", label: "No link shorteners", ok: !short, detail: short ? `found: ${short}` : undefined });

  return out.map((r) => (r.ok ? { ...r, detail: undefined } : r));
}

/** The rules a post breaks, in the order they are listed. */
export const brokenRules = (post: PostForRules, needs: PostNeeds = {}) => checkPostRules(post, needs).filter((r) => !r.ok);

/** Reads a campaign's stored needs (JSON from the database or the API) into a PostNeeds. */
export function parsePostNeeds(raw: unknown, mention: unknown = []): PostNeeds {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : []);
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const minWords = Number(o.minWords);
  return {
    mention: [...new Map([...list(mention), ...list(o.mention)].map((h) => [bare(h), `@${shown(h)}`] as const)).values()],
    hashtags: list(o.hashtags).map((h) => `#${h.replace(/^#/, "")}`),
    quotePost: str(o.quotePost),
    quoteFrom: str(o.quoteFrom),
    link: str(o.link),
    media: o.media === true,
    minWords: Number.isFinite(minWords) && minWords > 0 ? Math.round(minWords) : MIN_WORDS,
    optional: list(o.optional),
  };
}

/** The rules as plain lines for the judges, so the panel scores g_compliance against the same list. */
export function rulesForJudges(needs: PostNeeds): string {
  const lines = needsChecklist(needs).map((n) => (n.kind === "length" ? `- At least ${needs.minWords ?? MIN_WORDS} words of the writer's own` : n.kind === "media" ? "- An image or a video the writer made" : `- ${n.label}: ${n.value}`));
  return [
    "The post must include:",
    ...lines,
    ...(needs.optional?.length ? ["Optional (a post without these must not lose points or fail a gate for it):", ...needs.optional.map((x) => `- ${x}`)] : []),
    "House rules (a post that breaks one fails g_compliance):",
    ...HOUSE_RULES.map((r) => `- ${r.avoid}`),
  ].join("\n");
}
