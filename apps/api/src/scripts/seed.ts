/**
 * Seeds the current epoch, three beginner-first campaigns (beginner / intermediate / builder) and their partner access gates.
 * Idempotent: re-running updates rows in place.
 */
import { pathToFileURL } from "node:url";
import { keccak256, stringToHex } from "viem";
import { DEFAULT_KB, loadConfig } from "../config";
import { createDb, type Db } from "../db";
import { migrate } from "./migrate";
import { syncLeaderboard } from "../services/tiers";

const PARTNER = "0x5A11ce0000000000000000000000000000000001";

export const SEED_GATES = [
  // Tiers come from the points ranking, so gates ask for a tier (and the builder gate for mindshare), not a reputation score.
  { gateId: 1, name: "Rialo testnet early access", minTier: 1, minRep: 0, minMindshare: 0, maxClaims: null as number | null },
  { gateId: 2, name: "Ecosystem partner allowlist", minTier: 3, minRep: 0, minMindshare: 0, maxClaims: 100 },
  { gateId: 3, name: "Builder grant fast track", minTier: 5, minRep: 0, minMindshare: 5000, maxClaims: 20 },
];

const REX_KB = `${DEFAULT_KB}
REX is Rialo's execution environment. It runs programs compiled to RISC-V and keeps compatibility with Solana Virtual Machine (SVM) programs and tooling.
Beginners should explain what an execution environment does in plain words and why compatibility with existing SVM tooling lowers the cost for developers.`;

const WEBCALL_KB = `${DEFAULT_KB}
Web Calls let a Rialo smart contract make an HTTPS request natively. The call runs inside a TEE so the response can be attested.
Use cases: reading a price API, a weather feed, or a sports result directly from a contract without operating a separate oracle network.
A good post explains a concrete use case and the trust model (who attests the response).`;

const REACTIVE_KB = `${DEFAULT_KB}
Reactive Transactions are scheduled or condition-triggered transactions executed by the chain itself: e.g. "finalize this epoch at time T" or "liquidate when price < X".
They remove the need for off-chain keeper bots. RialFi itself uses this pattern: EpochScoreRoot.finalizeEpoch is permissionless and intended to be scheduled as a Reactive Transaction at the 48h deadline.
Builder posts should include code, a diagram, or a working demo.`;

export const SEED_CAMPAIGNS = [
  {
    slug: "meet-rex",
    title: "Explain REX in your own words",
    difficulty: "beginner",
    rewardMode: "reputation_only",
    benefitLabel: "Reputation + Passport",
    minTier: 0,
    gateId: 1,
    kb: REX_KB,
    brief: `# Explain REX in your own words
Write one post that explains **what REX is** (Rialo's execution environment) to a friend who has just started with crypto.

No code needed. If you can explain what an execution environment does and why SVM compatibility matters to developers, you have the post.`,
    checklist: ["Mention @RialoHQ", "Explain REX in your own words", "Give one example or comparison", "Optional: an image or diagram you made"],
    keyPoints: ["What an execution environment does, in plain words", "That REX runs on RISC-V and still accepts SVM programs", "Why that matters to a developer coming from Solana"],
    mustMention: ["@RialoHQ"],
    avoid: ["Price talk or token predictions", "Tagging other projects to farm reach", "Pasting AI text you did not rewrite"],
    example:
      "Think of REX as the kitchen where Rialo smart contracts get cooked. It runs on RISC-V, but it still takes recipes written for Solana's SVM, so a Solana developer does not have to start over. @RialoHQ",
  },
  {
    slug: "web-calls-without-oracles",
    title: "Web Calls: contracts that read the internet",
    difficulty: "intermediate",
    rewardMode: "access_allowlist",
    benefitLabel: "Partner allowlist",
    minTier: 0,
    gateId: 2,
    kb: WEBCALL_KB,
    brief: `# Web Calls without an oracle network
Describe one **real use case** for Web Calls on Rialo and explain the trust model: the request runs inside a TEE, which attests the response.

Strong posts here count toward the partner allowlist gate, which opens at the Gold tier.`,
    checklist: ["Mention @RialoHQ", "One concrete use case", "Explain what the TEE attests", "A flow diagram helps a lot"],
    keyPoints: ["One real use case where a contract needs data from the web", "That the call runs inside a TEE and the response comes with an attestation", "What a separate oracle network would have cost or required"],
    mustMention: ["@RialoHQ"],
    avoid: ["Claiming Web Calls need no trust at all", "Price talk or token predictions", "Tagging other projects to farm reach"],
    example:
      "Why @RialoHQ Web Calls change how weather insurance gets built. 1/ The contract calls the weather API itself over HTTPS. 2/ The call runs in a TEE, so the response comes with an attestation. 3/ No separate oracle network to pay or trust.",
  },
  {
    slug: "reactive-tx-builder",
    title: "Automate something with Reactive Transactions",
    difficulty: "builder",
    rewardMode: "ecosystem_grant",
    benefitLabel: "Grant fast track",
    minTier: 2,
    gateId: 3,
    kb: REACTIVE_KB,
    brief: `# Reactive Transactions for builders
Build or design something that uses Reactive Transactions, then show the code, a diagram, or a working demo.

Open to Silver tier and above.`,
    checklist: ["Mention @RialoHQ", "Include original code, a diagram or a demo", "Explain the trigger condition and what could go wrong"],
    keyPoints: ["What the transaction does and the condition that triggers it", "Code, a diagram or a demo you made", "What happens if the condition never fires or fires twice"],
    mustMention: ["@RialoHQ"],
    avoid: ["Copied example code without your own changes", "Screenshots of other people's work", "Price talk or token predictions"],
    example: null,
  },
] as const;

export async function seed(db: Db, cfg = loadConfig(), clock: () => Date = () => new Date()) {
  await migrate(db);
  for (const g of SEED_GATES) {
    await db.query(
      `INSERT INTO access_gates(gate_id, partner_address, name, min_tier, min_rep_score, min_mindshare_bps, max_claims)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (gate_id) DO UPDATE SET name=EXCLUDED.name, min_tier=EXCLUDED.min_tier, min_rep_score=EXCLUDED.min_rep_score,
         min_mindshare_bps=EXCLUDED.min_mindshare_bps, max_claims=EXCLUDED.max_claims`,
      [g.gateId, PARTNER, g.name, g.minTier, g.minRep, g.minMindshare, g.maxClaims],
    );
  }
  const now = new Date();
  const starts = new Date(Math.min(now.getTime(), cfg.epochGenesis.getTime()));
  const ends = new Date(now.getTime() + 60 * 86_400_000);
  for (const c of SEED_CAMPAIGNS) {
    await db.query(
      `INSERT INTO campaigns(slug, partner_address, title, brief_markdown, knowledge_base_cid, reward_mode, min_tier, status, starts_at, ends_at,
          difficulty, benefit_label, knowledge_base, checklist, example_post, access_gate_id, key_points, must_mention, avoid)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'active',$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title, brief_markdown=EXCLUDED.brief_markdown, knowledge_base_cid=EXCLUDED.knowledge_base_cid,
         reward_mode=EXCLUDED.reward_mode, min_tier=EXCLUDED.min_tier, status='active', ends_at=EXCLUDED.ends_at, difficulty=EXCLUDED.difficulty,
         benefit_label=EXCLUDED.benefit_label, knowledge_base=EXCLUDED.knowledge_base, checklist=EXCLUDED.checklist, example_post=EXCLUDED.example_post,
         access_gate_id=EXCLUDED.access_gate_id, key_points=EXCLUDED.key_points, must_mention=EXCLUDED.must_mention, avoid=EXCLUDED.avoid`,
      [
        c.slug,
        PARTNER,
        c.title,
        c.brief,
        `rialfi-kb:${keccak256(stringToHex(c.kb))}`,
        c.rewardMode,
        c.minTier,
        starts,
        ends,
        c.difficulty,
        c.benefitLabel,
        c.kb,
        JSON.stringify(c.checklist),
        c.example,
        c.gateId,
        JSON.stringify(c.keyPoints),
        JSON.stringify(c.mustMention),
        JSON.stringify(c.avoid),
      ],
    );
  }
  // Take the current 6-hour leaderboard sync if nobody has yet (it also sets every creator's tier).
  await syncLeaderboard({ db, cfg, now: clock });
  return { campaigns: SEED_CAMPAIGNS.length, gates: SEED_GATES.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const cfg = loadConfig();
  const db = createDb(cfg.databaseUrl);
  seed(db, cfg)
    .then((r) => console.log(`seeded ${r.campaigns} campaigns, ${r.gates} gates`))
    .finally(() => db.end());
}
