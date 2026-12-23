import { many, tx, type Db } from "../db";

/**
 * Campaign rotation. Five to six campaigns are open at any time, each closing on its own day between one and
 * two weeks after it opens. When one closes, it is archived and the next topic from the library opens in its
 * place, so the board always has a fresh campaign. Safe to call as often as you like: it only acts on campaigns
 * that have closed or on open slots.
 */
export const ROTATION = { open: 6, minDays: 7, maxDays: 14 } as const;

interface Env {
  db: Db;
  now: () => Date;
}

interface Topic {
  topic: string;
  position: number;
  difficulty: string;
  last_end: Date | null;
  next_run: number;
  draft_id: string | null;
}

const DAY = 86_400_000;
const dayOf = (d: Date) => Math.floor(d.getTime() / DAY);

function hash(s: string) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** A length between one and two weeks whose closing day no other open campaign has, varied per topic and run. */
function pickDays(topic: string, run: number, from: Date, takenDays: Set<number>) {
  const span = ROTATION.maxDays - ROTATION.minDays + 1;
  const start = hash(`${topic}#${run}`) % span;
  for (let i = 0; i < span; i++) {
    const days = ROTATION.minDays + ((start + i) % span);
    if (!takenDays.has(dayOf(new Date(from.getTime() + days * DAY)))) return days;
  }
  return ROTATION.minDays + start;
}

export async function rotateCampaigns(env: Env): Promise<{ closed: string[]; opened: string[] }> {
  const now = env.now();
  return tx(env.db, async (c) => {
    // One rotation at a time across every server instance; a second caller just skips this pass.
    const lock = await c.query("SELECT pg_try_advisory_xact_lock(hashtext('rialfi:campaign-rotation')) AS ok");
    if (!lock.rows[0].ok) return { closed: [], opened: [] };

    const closed = (
      await c.query<{ slug: string }>(
        `UPDATE campaigns SET status='archived' WHERE status='active' AND ends_at <= $1 AND topic IN (SELECT topic FROM campaign_topics) RETURNING slug`,
        [now],
      )
    ).rows.map((r) => r.slug);

    const open = await many<{ topic: string; difficulty: string; ends_at: Date }>(
      c,
      `SELECT c.topic, c.difficulty, c.ends_at FROM campaigns c JOIN campaign_topics t ON t.topic=c.topic WHERE c.status='active' AND c.ends_at > $1`,
      [now],
    );
    const opened: string[] = [];
    if (open.length >= ROTATION.open) return { closed, opened };

    // Topics not running now: the least recently run first, then library order.
    const topics = await many<Topic>(
      c,
      `SELECT t.topic, t.position, t.difficulty,
              (SELECT MAX(x.ends_at) FROM campaigns x WHERE x.topic=t.topic AND x.status <> 'draft') AS last_end,
              COALESCE((SELECT MAX(x.run) FROM campaigns x WHERE x.topic=t.topic AND x.status <> 'draft'), 0) + 1 AS next_run,
              (SELECT x.id FROM campaigns x WHERE x.topic=t.topic AND x.status='draft' ORDER BY x.run LIMIT 1) AS draft_id
       FROM campaign_topics t
       WHERE t.is_enabled AND NOT EXISTS (SELECT 1 FROM campaigns x WHERE x.topic=t.topic AND x.status='active' AND x.ends_at > $1)
       ORDER BY last_end ASC NULLS FIRST, t.position`,
      [now],
    );
    const taken = new Set(open.map((o) => dayOf(o.ends_at)));
    const mix = new Map<string, number>();
    for (const o of open) mix.set(o.difficulty, (mix.get(o.difficulty) ?? 0) + 1);

    while (open.length + opened.length < ROTATION.open && topics.length) {
      // Keep the levels mixed: among the waiting topics, take the first whose level is least represented.
      const least = Math.min(...topics.map((t) => mix.get(t.difficulty) ?? 0));
      const i = topics.findIndex((t) => (mix.get(t.difficulty) ?? 0) === least);
      const t = topics.splice(i, 1)[0]!;
      const days = pickDays(t.topic, t.next_run, now, taken);
      const starts = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000);
      const ends = new Date(starts.getTime() + days * DAY);
      let slug: string;
      if (t.draft_id) {
        // A queued campaign that never ran keeps its row (and its slug); it simply opens now.
        const r = await c.query<{ slug: string }>(
          `UPDATE campaigns SET status='active', starts_at=$2, ends_at=$3, run=$4 WHERE id=$1 RETURNING slug`,
          [t.draft_id, starts, ends, t.next_run],
        );
        slug = r.rows[0]!.slug;
      } else {
        slug = t.next_run === 1 ? t.topic : `${t.topic}-${t.next_run}`;
        const r = await c.query<{ slug: string }>(
          `INSERT INTO campaigns(slug, topic, run, partner_address, title, brief_markdown, knowledge_base_cid, reward_mode, min_tier, status, starts_at, ends_at,
              difficulty, benefit_label, knowledge_base, checklist, example_post, access_gate_id, key_points, must_mention, avoid, post_needs)
           SELECT $2, topic, $3, partner_address, title, brief_markdown, knowledge_base_cid, reward_mode, min_tier, 'active', $4, $5,
              difficulty, benefit_label, knowledge_base, checklist, example_post, access_gate_id, key_points, must_mention, avoid, post_needs
           FROM campaign_topics WHERE topic=$1
           ON CONFLICT (slug) DO NOTHING RETURNING slug`,
          [t.topic, slug, t.next_run, starts, ends],
        );
        if (!r.rows[0]) continue; // a hand-made campaign already took that slug
      }
      opened.push(slug);
      taken.add(dayOf(ends));
      mix.set(t.difficulty, (mix.get(t.difficulty) ?? 0) + 1);
    }
    return { closed, opened };
  });
}
