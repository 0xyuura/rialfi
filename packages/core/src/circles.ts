/**
 * Circles: groups of creators who are connected through smart engagement, meaning one replied to or
 * quoted another's scored post on X. Every link is a real interaction RialFi has recorded; a circle
 * is a connected component of that graph, so two creators share a circle when a chain of such
 * interactions joins them. A creator with no link is in no circle.
 */
export interface CircleLink {
  from: string;
  to: string;
}

export interface CircleGroup {
  members: string[];
  /** Distinct pairs of members that interacted, either way round. */
  links: number;
  /** Every recorded interaction inside the circle. */
  interactions: number;
}

export function groupCircles(edges: readonly CircleLink[]): CircleGroup[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r)! !== r) r = parent.get(r)!;
    let c = x;
    while (c !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  for (const e of edges) {
    if (e.from === e.to) continue;
    for (const x of [e.from, e.to]) if (!parent.has(x)) parent.set(x, x);
    const a = find(e.from);
    const b = find(e.to);
    if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
  }
  const groups = new Map<string, CircleGroup & { pairs: Set<string> }>();
  for (const x of parent.keys()) {
    const r = find(x);
    const g = groups.get(r) ?? { members: [], links: 0, interactions: 0, pairs: new Set<string>() };
    g.members.push(x);
    groups.set(r, g);
  }
  for (const e of edges) {
    if (e.from === e.to) continue;
    const g = groups.get(find(e.from))!;
    g.interactions += 1;
    g.pairs.add(e.from < e.to ? `${e.from}|${e.to}` : `${e.to}|${e.from}`);
  }
  return [...groups.values()].map(({ pairs, ...g }) => ({ ...g, members: g.members.sort(), links: pairs.size }));
}
