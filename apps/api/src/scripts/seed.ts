/**
 * Seeds the campaign topic library and the partner access gates, then lets the rotation open five to six
 * campaigns from the library. Idempotent: re-running updates the library in place and moves no deadline.
 */
import { pathToFileURL } from "node:url";
import { keccak256, stringToHex } from "viem";
import type { PostNeeds } from "@rialfi/core";
import { DEFAULT_KB, loadConfig } from "../config";
import { createDb, type Db } from "../db";
import { migrate } from "./migrate";
import { syncLeaderboard } from "../services/tiers";
import { rotateCampaigns } from "../services/rotation";

const PARTNER = "0x5A11ce0000000000000000000000000000000001";

export const SEED_GATES = [
  // Tiers come from the points ranking, so gates ask for a tier (and the builder gate for mindshare), not a reputation score.
  { gateId: 1, name: "Rialo testnet early access", minTier: 1, minRep: 0, minMindshare: 0, maxClaims: null as number | null },
  { gateId: 2, name: "Ecosystem partner allowlist", minTier: 3, minRep: 0, minMindshare: 0, maxClaims: 100 },
  { gateId: 3, name: "Builder grant fast track", minTier: 5, minRep: 0, minMindshare: 5000, maxClaims: 20 },
];

const SRC = (slug: string) => `Source: https://www.rialo.io/posts/${slug}`;

const REX_KB = `${DEFAULT_KB}
REX (Rialo Extended Execution) is a privacy-preserving execution layer that runs alongside Rialo's public execution environment. ${SRC("building-native-privacy-for-real-world-blockchain-adoption")}
It keeps transaction inputs confidential (credentials, API keys, personal data) while results stay verifiable. Rialo compares three privacy-enhancing technologies: MPC (inputs split into secret shares), FHE (computing on ciphertext, heavy overhead) and TEEs (hardware enclaves that attest the result).
Zero-knowledge proofs prove public computation; they do not by themselves run programs over private inputs.
Use cases named by Rialo: using a stored API key to read a private web2 database, encrypted DEX orders that cannot be front-run, checking nationality or a credit score without publishing it.
The public side, Rialo VM, runs RISC-V and is SVM-compatible; REX is the confidential side. Do not describe REX as the RISC-V runtime.`;

const WEBCALL_KB = `${DEFAULT_KB}
Rialo contracts can make web and API calls natively. For valuable outcomes, Rialo's oracle attestation infrastructure proves the provenance of the data and the integrity of any computation on it. ${SRC("rialo-foundations-ii-supermodularity")}
Rialo's example: a weather prediction market lists several sources, Rialo averages the reported figures, settles the market and produces a proof of the sources and the execution.
The data itself is treated as a commodity bought from providers; attestation and verifiable computation are what Rialo integrates.
Lending origination can pull borrower data with web calls and use validator-attested feeds when the input must be provable. ${SRC("upgrading-the-consumer-lending-stack")}
A good post names one concrete use case and says who attests what. Claiming web calls need no trust at all is wrong.`;

const REACTIVE_KB = `${DEFAULT_KB}
Reactive (conditional) transactions: a user registers a predicate plus the program to run when it becomes true. ${SRC("reactive-transactions-a-model-for-native-automation-on-rialo")}
Predicates can read onchain state, state changes from other programs in the same block, events, validator-attested oracle data, block height or time, and results of earlier workflow steps.
At the end of each block Rialo deterministically evaluates predicates whose inputs changed; triggered transactions are enqueued and run in the same or a following block, guaranteed by consensus.
A conditional transaction can create further conditional transactions, so workflows can wait and resume over hours or days.
Named use cases: lending liquidations and circuit breakers, keeper-free perps, adaptive AMM fees, RWA coupons and NAV updates, prediction market settlement, DCA, stop-loss, subscriptions.
RialFi itself uses the pattern: ScoreRoot.finalize is permissionless and meant to be scheduled at each snapshot's 48h deadline.`;

const SUPERMODULAR_KB = `${DEFAULT_KB}
Double marginalization: when several middleware layers (feeds, indexers, keepers, bridges) each add their own markup, the markups stack and amplify each other, prices rise, demand falls and total profit across the system goes down. ${SRC("rialo-foundations-i-double-marginalization-in-crypto")}
Supermodularity: a system gains compositional power by integrating components that complement each other, "1 + 1 = 3". Rialo treats integration as an economic decision: the question is not modular versus monolithic but how supermodular a system is. ${SRC("rialo-foundations-ii-supermodularity")}
Rialo integrates attestation, verifiable and confidential computation, automation and cross-chain orchestration, but buys commodity data (for example weather data) from outside providers.`;

const P1337_KB = `${DEFAULT_KB}
Project 1337 streamed live market data onchain in real time, as an "onchain Bloomberg terminal". ${SRC("project-1337")}
Pipeline: a live WebSocket feed from Massive (formerly Polygon) with messages like {"symbol":"AAPL","price":225.43,"timestamp":1730840422333}; pre-processing and verification (a smoothing filter removes jitter, alpha measures momentum, bias measures pressure); attested updates, grouped; onchain logic such as a perps controller that adjusts synthetic prices and funding rates; a frontend of 1,337 tiles each updating roughly every 300 ms.
Every update carries a proof anyone can check, so no multisig committee has to be trusted for the price data.
In May 2026 Subzero Labs was featured in the CBOE Innovation Spotlight and is integrating CBOE market data natively. ${SRC("subzero-labs-cboe-innovation-spotlight")}`;

const SFS_KB = `${DEFAULT_KB}
Stake-for-Service (SfS) turns staking yield into service credits that pay for network costs. ${SRC("stake-for-service")}
An SfS position has a principal (RLO staked), a validator, and a routing fraction: the share of future rewards routed to services.
The routed rewards are minted directly to the ServicePaymaster (SPM), which mints service credits backed 1:1 by future RLO payouts. Credits pay for gas, storage and scheduled executions; validators and providers that did the work receive RLO.
Loop: stake RLO, part of the yield goes to the SPM, the SPM mints credits, credits are consumed, providers receive RLO.
Named uses: gasless onboarding, contracts that fund themselves for years, dynamic NFTs updated forever, an exchange sponsoring gas for ten thousand daily traders.
Credits are not a way to earn more; do not describe SfS as extra yield.`;

const PREDICTION_KB = `${DEFAULT_KB}
How Rialo secures prediction markets. ${SRC("how-rialo-secures-prediction-markets")}
Aggregation oracles suffer from groupthink on one source, staleness, data loss from pruning outliers, and bonds that do not scale with market size. Optimistic oracles are safe only while lying does not pay.
Attack boundary: an attack pays when (payout from false outcomes + profit from shorting the token) > (loss on tokens held).
Rialo's example "Prophecy Markets": token market cap $500M, ten markets of $10M each, attacker extracts 10% of each market ($10M), shorts 10% of supply while the token falls 30% ($15M), holds 5% of supply and loses $7.5M: net profit $17.5M, so the market is attackable.
Rialo's answer: resolution is a line of code pointing at a primary source, such as nfl.com for a championship, federalreserve.gov for rates or ipcc.ch for climate, whose reputation already does the work.`;

const RWA_KB = `${DEFAULT_KB}
Rialo makes RWAs reactive instead of static tokens. ${SRC("rialo-makes-real-world-assets-real")}
Examples: auto-applying stock splits and mergers, confirming dividend events, reconciling invoice status with Stripe or ACH, repricing on a credit downgrade, bond yields that follow CPI prints, gated tranches for eligible investors, a programmable will.
Reactive transactions can express periodic coupons, NAV recalculation from oracle or API data, cash flow waterfalls, repayment schedules and default detection. ${SRC("reactive-transactions-a-model-for-native-automation-on-rialo")}
For credit, Rialo describes a "determination layer" that turns messy borrower data into facts a contract can act on, using REX and real-world APIs. ${SRC("bringing-private-credit-onchain")}
A consumer loan's state machine can live in conditional transactions: a missed payment sets a delinquency flag, an expired cure period escalates. ${SRC("upgrading-the-consumer-lending-stack")}`;

const SCALE_KB = `${DEFAULT_KB}
SCALE (Simple Contracts for Agent Labor Execution), inspired by the YC SAFE note, lets anyone pay an AI agent for a task through Rialo. ${SRC("making-the-agent-economy-simple-and-safe-with-rialo")}
A SCALE task holds the prompt, the RLO amount, a deadline and a third-party judge agent. Minting the task escrows the payment onchain. The task address is sent to the worker agent over the A2A protocol.
If the deadline passes, a native timer refunds the escrow automatically. When work is delivered onchain, Rialo's web calls send it to the judge agent; a pass pays the worker, a fail refunds the buyer.
Rialo's demo: the X agent @chunliweb3 outsources image generation through SCALE.`;

const GAUSS_KB = `${DEFAULT_KB}
Gauss is Rialo's reconfiguration mechanism for state machine replication, separated from consensus so consensus can be upgraded on its own. ${SRC("rethinking-protocol-upgrades-with-gauss")}
Paper title: "It's Not a Lie if You Don't Get Caught: Simplifying Reconfiguration in SMR Through Dirty Logs".
Two logs: the inner log holds everything consensus orders, including coordination messages (validator changes, thresholds, timeouts); the outer log holds only client transactions and is derived from the inner log by a deterministic log sanitization function.
Validators that derive the outer log from the same inner log agree on state, even if some lag. After a handover to the next configuration, entries from the old configuration past the transition point are left out of execution.
Each configuration (validator set, consensus protocol) runs unchanged until the next one takes over, in three phases.`;

// Price talk, bait and stock phrases are house rules on every campaign (packages/core/src/post-rules.ts).
const COMMON_AVOID = ["Tagging other projects to farm reach", "Pasting AI text you did not rewrite"];

export const SEED_CAMPAIGNS = [
  {
    slug: "meet-rex",
    title: "REX: private inputs, public proof",
    difficulty: "beginner",
    rewardMode: "reputation_only",
    benefitLabel: "Reputation + Passport",
    minTier: 0,
    gateId: 1,
    kb: REX_KB,
    brief: `# REX: private inputs, public proof
Explain **REX**, Rialo's confidential computation layer, to a friend who has just started with crypto.

The point to land: a public chain shows everything, so apps that need a password, an API key or your ID cannot run there. REX keeps those inputs private while everyone can still check the result.`,
    checklist: ["Mention @RialoHQ", "Say what stays private and what stays public", "One everyday example", "Optional: a diagram you drew"],
    keyPoints: ["Why a fully public chain cannot use secrets like API keys or ID data", "That REX runs next to public execution and keeps inputs private while results stay verifiable", "One example from your own life or work"],
    mustMention: ["@RialoHQ"],
    postNeeds: { minWords: 35 } as PostNeeds,
    avoid: ["Calling REX the RISC-V runtime (that is Rialo VM)", ...COMMON_AVOID],
    example:
      "A public chain is a glass office: great for trust, useless for your passport. @RialoHQ REX is the closed room next to it. Your ID goes in encrypted, the check runs inside, and the chain only sees \"over 18: yes\", which anyone can verify.",
  },
  {
    slug: "web-calls-without-oracles",
    title: "Web calls: contracts that read the internet",
    difficulty: "intermediate",
    rewardMode: "access_allowlist",
    benefitLabel: "Partner allowlist",
    minTier: 0,
    gateId: 2,
    kb: WEBCALL_KB,
    brief: `# Web calls without an oracle middleman
Describe one **real use case** for native web calls on Rialo and explain the trust model: who attests where the data came from, and that the computation on it ran correctly.

Strong posts here count toward the partner allowlist gate, which opens at the Gold tier.`,
    checklist: ["Mention @RialoHQ", "One concrete use case", "Who attests the data and the computation", "A flow diagram you drew"],
    keyPoints: ["One real use case where a contract needs data from the web", "How attestation proves the source and the computation", "What a separate oracle network would have cost or required"],
    mustMention: ["@RialoHQ"],
    postNeeds: { link: "rialo.io", media: true, minWords: 35 } as PostNeeds,
    avoid: ["Claiming web calls need no trust at all", ...COMMON_AVOID],
    example:
      "Weather insurance on @RialoHQ: 1/ the contract lists three weather APIs 2/ Rialo averages them and settles 3/ the payout comes with a proof of the sources and the math. No feed committee to pay or trust.",
  },
  {
    slug: "supermodularity-explained",
    title: "1 + 1 = 3: explain supermodularity",
    difficulty: "beginner",
    rewardMode: "reputation_only",
    benefitLabel: "Reputation + Passport",
    minTier: 0,
    gateId: 1,
    kb: SUPERMODULAR_KB,
    brief: `# 1 + 1 = 3
Rialo's design idea in one post. Explain **double marginalization** (every middleware layer adds its own markup) and **supermodularity** (integrate the parts that make each other stronger).

Use an example outside crypto first, then bring it back to oracles, keepers and bridges.`,
    checklist: ["Mention @RialoHQ", "An example outside crypto", "Bring it back to crypto middleware", "Optional: a sketch of the markup stack"],
    keyPoints: ["How stacked markups raise prices and shrink total profit", "What supermodular means: parts worth more together", "Why the question is not modular vs monolithic"],
    mustMention: ["@RialoHQ"],
    postNeeds: { link: "rialo.io", minWords: 40 } as PostNeeds,
    avoid: ["Saying integration is always better (Rialo still buys commodity data)", ...COMMON_AVOID],
    example:
      "Ever bought a phone where the shop, the carrier and the insurer each took a cut? That's double marginalization. Crypto apps pay it to feeds, keepers and bridges. @RialoHQ builds the parts that make each other stronger into the chain: 1 + 1 = 3.",
  },
  {
    slug: "project-1337-explained",
    title: "Project 1337: market data onchain in real time",
    difficulty: "beginner",
    rewardMode: "reputation_only",
    benefitLabel: "Reputation + Passport",
    minTier: 0,
    gateId: 1,
    kb: P1337_KB,
    brief: `# Project 1337
Rialo streamed live stock prices onchain: 1,337 tiles, each updating about every 300 ms. Walk your readers through the **pipeline**, from the market feed to the tile on screen.

Explain why every update carrying its own proof matters more than raw speed.`,
    checklist: ["Mention @RialoHQ", "The pipeline in order", "Why each update carries a proof", "Optional: your own diagram of the stages"],
    keyPoints: ["Feed, pre-processing (smoothing, momentum), attested updates, onchain logic, frontend", "That anyone can verify an update without trusting a committee", "What a perps market or an RWA gets from this by default"],
    mustMention: ["@RialoHQ"],
    postNeeds: { link: "rialo.io", minWords: 40 } as PostNeeds,
    avoid: ["Inventing prices or performance numbers not in the source", ...COMMON_AVOID],
    example: null,
  },
  {
    slug: "stake-for-service",
    title: "Stake-for-Service: let yield pay the gas",
    difficulty: "intermediate",
    rewardMode: "reputation_only",
    benefitLabel: "Reputation + Passport",
    minTier: 0,
    gateId: 1,
    kb: SFS_KB,
    brief: `# Stake-for-Service
Explain how **Stake-for-Service** turns staking yield into service credits, then design one app that keeps itself running on those credits.

Follow the loop: stake, routing fraction, ServicePaymaster, credits, providers paid in RLO.`,
    checklist: ["Mention @RialoHQ", "The full loop in order", "One app that funds itself", "Say what the routing fraction controls", "Optional: quote a post from @RialoHQ"],
    keyPoints: ["Principal, validator and routing fraction", "The ServicePaymaster minting credits backed 1:1 by RLO payouts", "One concrete app: gasless onboarding, a self-funding contract or sponsored gas"],
    mustMention: ["@RialoHQ"],
    postNeeds: { minWords: 40, optional: ["Quote a post from @RialoHQ"] } as PostNeeds,
    avoid: ["Calling SfS extra yield or a way to earn more", ...COMMON_AVOID],
    example:
      "Airline miles, but for gas. On @RialoHQ you stake RLO and route, say, 20% of the yield to the ServicePaymaster. It mints credits that pay your contract's gas and scheduled runs. No top-ups, and the validators doing the work still get paid in RLO.",
  },
  {
    slug: "prediction-market-truth",
    title: "Who settles the market? Prediction markets on Rialo",
    difficulty: "intermediate",
    rewardMode: "access_allowlist",
    benefitLabel: "Partner allowlist",
    minTier: 0,
    gateId: 2,
    kb: PREDICTION_KB,
    brief: `# Who settles the market?
Use Rialo's **attack boundary** to show when lying about an outcome pays, then explain Rialo's answer: settle from the primary source.

Work through the numbers yourself (Rialo's own example or one you set up) and say where the boundary sits.`,
    checklist: ["Mention @RialoHQ", "The attack condition in your words", "A worked example with numbers", "Which primary source would settle your market"],
    keyPoints: ["Why aggregation and optimistic oracles weaken as markets grow", "Payout + short profit vs token loss", "Resolution pointing at a primary source like federalreserve.gov"],
    mustMention: ["@RialoHQ"],
    postNeeds: { link: "any", minWords: 40 } as PostNeeds,
    avoid: ["Claiming any market is impossible to manipulate", ...COMMON_AVOID],
    example:
      "Would federalreserve.gov lie about a rate cut to win your bet? That's the @RialoHQ idea. Rialo's example: $10M from rigged payouts + $15M from shorting the token, minus $7.5M lost on tokens held = $17.5M profit. An oracle vote can be bought; the source can't.",
  },
  {
    slug: "reactive-rwa",
    title: "Design an RWA that reacts on its own",
    difficulty: "intermediate",
    rewardMode: "access_allowlist",
    benefitLabel: "Partner allowlist",
    minTier: 1,
    gateId: 2,
    kb: RWA_KB,
    brief: `# An RWA that reacts on its own
Pick one real-world asset (a bond, an invoice, a loan, a fund) and design its **life cycle** on Rialo: which data it reads, which conditions trigger which transactions, and what happens on a default.

Open to Stone tier and above.`,
    checklist: ["Mention @RialoHQ", "One asset and its life cycle", "Each trigger and the data behind it", "The failure path (default, missed payment)"],
    keyPoints: ["The real-world data the asset reads, and how it is attested", "Reactive transactions for coupons, NAV, repayments or covenants", "What happens on a missed payment or a default"],
    mustMention: ["@RialoHQ"],
    postNeeds: { media: true, minWords: 40 } as PostNeeds,
    avoid: ["Promising returns or yields", ...COMMON_AVOID],
    example: null,
  },
  {
    slug: "reactive-tx-builder",
    title: "Automate something with reactive transactions",
    difficulty: "builder",
    rewardMode: "ecosystem_grant",
    benefitLabel: "Grant fast track",
    minTier: 2,
    gateId: 3,
    kb: REACTIVE_KB,
    brief: `# Reactive transactions for builders
Design or build a workflow with **reactive (conditional) transactions**, then show the code, a diagram or a working demo.

Say what the predicate reads, when Rialo evaluates it, and what happens if it never fires or fires twice. Open to Silver tier and above.`,
    checklist: ["Mention @RialoHQ", "Original code, a diagram or a demo", "The predicate and the data it reads", "The failure cases"],
    keyPoints: ["The predicate, its inputs and the transaction it triggers", "That evaluation happens at the end of each block, inside consensus", "What happens if the condition never fires or fires twice"],
    mustMention: ["@RialoHQ"],
    postNeeds: { media: true, minWords: 35 } as PostNeeds,
    avoid: ["Copied example code without your own changes", "Screenshots of other people's work"],
    example: null,
  },
  {
    slug: "scale-agent-contracts",
    title: "SCALE: hire an AI agent with a contract",
    difficulty: "builder",
    rewardMode: "ecosystem_grant",
    benefitLabel: "Grant fast track",
    minTier: 2,
    gateId: 3,
    kb: SCALE_KB,
    brief: `# SCALE: contracts for agent labor
Design a **SCALE task** for a job you would actually hand to an AI agent: the prompt, the RLO amount, the deadline and the judge. Then walk through every ending: delivered and passed, delivered and failed, never delivered.

Open to Silver tier and above.`,
    checklist: ["Mention @RialoHQ", "A real task with all four terms", "All three endings", "A diagram or code of the flow"],
    keyPoints: ["Prompt, RLO amount, deadline and judge agent", "Escrow on mint, refund on a missed deadline", "How the judge's verdict pays or refunds"],
    mustMention: ["@RialoHQ"],
    postNeeds: { media: true, minWords: 40 } as PostNeeds,
    avoid: ["Letting the worker agent judge its own work", ...COMMON_AVOID],
    example: null,
  },
  {
    slug: "gauss-reconfiguration",
    title: "Gauss: change the validators without stopping the chain",
    difficulty: "builder",
    rewardMode: "ecosystem_grant",
    benefitLabel: "Grant fast track",
    minTier: 2,
    gateId: 3,
    kb: GAUSS_KB,
    brief: `# Gauss and the dirty log
Explain how **Gauss** separates reconfiguration from consensus with two logs, and why "not every entry consensus orders is shown to execution" is still safe.

A diagram of the inner log, the sanitizer and the outer log is the heart of a strong post. Open to Silver tier and above.`,
    checklist: ["Mention @RialoHQ", "Inner log vs outer log", "Your own diagram", "Why lagging validators still agree"],
    keyPoints: ["What the inner log holds and what the outer log keeps", "The deterministic log sanitization function", "Why upgrades get easier when consensus is a swappable part"],
    mustMention: ["@RialoHQ"],
    postNeeds: { media: true, minWords: 40 } as PostNeeds,
    avoid: ["Copying the paper's figures as your own", ...COMMON_AVOID],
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
  // The topic library. Campaigns are opened from it by the rotation, never here, so a deploy does not move any
  // deadline. Content edits reach the open and queued runs of a topic; closed runs keep the brief they ran with.
  for (const [position, c] of SEED_CAMPAIGNS.entries()) {
    const values = [
      c.slug,
      position,
      PARTNER,
      c.title,
      c.brief,
      c.kb,
      `rialfi-kb:${keccak256(stringToHex(c.kb))}`,
      c.rewardMode,
      c.minTier,
      c.difficulty,
      c.benefitLabel,
      JSON.stringify(c.checklist),
      c.example,
      c.gateId,
      JSON.stringify(c.keyPoints),
      JSON.stringify(c.mustMention),
      JSON.stringify(c.avoid),
      JSON.stringify(c.postNeeds),
    ];
    await db.query(
      `INSERT INTO campaign_topics(topic, position, partner_address, title, brief_markdown, knowledge_base, knowledge_base_cid, reward_mode, min_tier,
          difficulty, benefit_label, checklist, example_post, access_gate_id, key_points, must_mention, avoid, post_needs)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (topic) DO UPDATE SET position=EXCLUDED.position, partner_address=EXCLUDED.partner_address, title=EXCLUDED.title,
         brief_markdown=EXCLUDED.brief_markdown, knowledge_base=EXCLUDED.knowledge_base, knowledge_base_cid=EXCLUDED.knowledge_base_cid,
         reward_mode=EXCLUDED.reward_mode, min_tier=EXCLUDED.min_tier, difficulty=EXCLUDED.difficulty, benefit_label=EXCLUDED.benefit_label,
         checklist=EXCLUDED.checklist, example_post=EXCLUDED.example_post, access_gate_id=EXCLUDED.access_gate_id, key_points=EXCLUDED.key_points,
         must_mention=EXCLUDED.must_mention, avoid=EXCLUDED.avoid, post_needs=EXCLUDED.post_needs`,
      values,
    );
    await db.query(
      `UPDATE campaigns c SET title=t.title, brief_markdown=t.brief_markdown, knowledge_base=t.knowledge_base, knowledge_base_cid=t.knowledge_base_cid,
         reward_mode=t.reward_mode, min_tier=t.min_tier, difficulty=t.difficulty, benefit_label=t.benefit_label, checklist=t.checklist,
         example_post=t.example_post, access_gate_id=t.access_gate_id, key_points=t.key_points, must_mention=t.must_mention, avoid=t.avoid,
         post_needs=t.post_needs
       FROM campaign_topics t WHERE t.topic=$1 AND c.topic=t.topic AND c.status IN ('active','draft')`,
      [c.slug],
    );
  }
  // Fill the open slots (five to six campaigns, each closing on its own day within two weeks).
  await rotateCampaigns({ db, now: clock });
  // Take the current 6-hour leaderboard sync if nobody has yet (it also sets every creator's tier).
  await syncLeaderboard({ db, now: clock });
  return { campaigns: SEED_CAMPAIGNS.length, gates: SEED_GATES.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const cfg = loadConfig();
  const db = createDb(cfg.databaseUrl);
  seed(db, cfg)
    .then((r) => console.log(`seeded ${r.campaigns} campaign topics, ${r.gates} gates`))
    .finally(() => db.end());
}
