"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { mediaSrc, profileHref, type Profile } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useWallet } from "@/lib/wallet";
import { dateShort, num, shortAddr, weight } from "@/lib/format";
import { ConnectedAccounts } from "./accounts";
import { SignInSessions } from "./sessions";
import { DeleteAccount } from "./delete-account";
import { SmartEngagement } from "./engagement";
import { MyPosts } from "./my-posts";
import { WalletReputationCard } from "./wallet-rep";
import { ConnectXModal, XMark, startXSignIn } from "./connect-x";
import { Avatar, NumberTicker, TierChip } from "./fx";
import { Button, ButtonLink, Card, Empty, Metric, Notice, PanelHead, Skeleton, cx } from "./ui";

const nameOf = (p: Profile) => p.displayName ?? (p.xHandle ? `@${p.xHandle}` : shortAddr(p.address));

/**
 * A creator's profile. Name, picture, banner and bio come from X, refreshed each time they sign in with X.
 * On your own profile it also holds your posts with the judges' reasons, smart engagement and your accounts.
 * `follow` keeps a /u/<handle> address on your own profile when your X handle changes.
 */
export function ProfileView({ profileKey, follow = false }: { profileKey: string; follow?: boolean }) {
  const w = useWallet();
  const { data: p, error, loading, reload } = useApi<Profile>(profileKey ? `/v1/profiles/${encodeURIComponent(profileKey)}` : null);
  const [xOpen, setXOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncErr, setSyncErr] = useState<string | null>(null);
  const mine = Boolean(p && w.address && p.address.toLowerCase() === w.address.toLowerCase());
  const router = useRouter();
  const path = usePathname();
  // After you switch or disconnect X here, the old handle no longer leads to you: follow your account.
  const myHandle = w.me?.identities.find((i) => i.platform === "x_manual")?.handle ?? null;
  useEffect(() => {
    if (!follow || !mine || !w.me || !p || myHandle === p.xHandle) return;
    const to = profileHref({ xHandle: myHandle, address: p.address });
    if (to !== path) router.replace(to);
  }, [follow, mine, w.me, myHandle, p, path, router]);
  // Your profile follows your account: reload it when the account changes (a new X sign-in, a switch).
  const meKey = `${w.me?.displayName ?? ""}|${w.me?.avatarUrl ?? ""}|${w.me?.coverUrl ?? ""}|${w.me?.bio ?? ""}|${myHandle ?? ""}`;
  useEffect(() => {
    if (mine) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meKey]);

  const refreshFromX = async () => {
    setSyncErr(null);
    setSyncing(true);
    try {
      await startXSignIn();
    } catch (e) {
      setSyncErr((e as Error).message);
      setSyncing(false);
    }
  };

  if (loading && !p)
    return (
      <div className="space-y-6">
        <Skeleton className="h-44 sm:h-60" />
        <Skeleton className="h-24" />
      </div>
    );
  if (error || !p)
    return (
      <Empty title="No creator here" action={<ButtonLink href="/leaderboard" variant="secondary">Open the leaderboard</ButtonLink>}>
        Nobody on RialFi uses this name or address. Profiles live at /u/ followed by an X handle or a wallet address.
      </Empty>
    );

  const total = p.ranking.totalPoints;
  return (
    <div className="space-y-6">
      <section>
        <Cover src={mediaSrc(p.coverUrl)} />
        <div className="relative px-1 sm:px-6">
          {/* Only the picture overlaps the cover; the name sits on the page ground so it stays readable over any image. */}
          <div className="-mt-12 flex items-end justify-between gap-3 sm:-mt-14">
            <Avatar seed={p.address} label={p.xHandle ?? p.displayName ?? "R"} src={mediaSrc(p.avatarUrl)} size={112} className="ring-4 ring-canvas max-sm:!h-24 max-sm:!w-24" />
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 pb-1">
              <TierChip tier={p.tier} name={p.tierName} />
              {mine && p.xAuthorized && (
                <ButtonLink size="sm" variant="secondary" href="/flex">
                  Flex card
                </ButtonLink>
              )}
              {mine && p.xAuthorized && (
                <Button size="sm" variant="secondary" onClick={refreshFromX} loading={syncing} disabled={!w.config?.xSignIn} className="gap-2" title="Signs in with X again and copies your name, picture, banner and bio">
                  <XMark />
                  Refresh from X
                </Button>
              )}
              {mine && !p.xAuthorized && (
                <Button size="sm" onClick={() => setXOpen(true)} className="gap-2">
                  <XMark />
                  Sign in with X
                </Button>
              )}
            </div>
          </div>
          <h1 data-fx="title" className="mt-3 truncate text-3xl tracking-[-0.04em] sm:text-4xl">{nameOf(p)}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            {p.xHandle && p.displayName && (
              <a href={`https://x.com/${p.xHandle}`} target="_blank" rel="noreferrer" className="font-medium text-ink hover:underline">
                @{p.xHandle}
              </a>
            )}
            <span className="code text-[13px]">{shortAddr(p.address)}</span>
            <span>Joined {dateShort(p.memberSince)}</span>
            {p.xHandle && !p.displayName && (
              <a href={`https://x.com/${p.xHandle}`} target="_blank" rel="noreferrer" className="font-medium text-ink hover:underline">
                Open on X
              </a>
            )}
          </div>
          {p.bio && <p className="mt-3 max-w-2xl whitespace-pre-line text-[15px] leading-relaxed">{p.bio}</p>}
          {mine && !p.xAuthorized && <p className="mt-3 max-w-2xl text-sm text-muted">Sign in with X and your name, picture, banner and bio come from your X profile.</p>}
          {syncErr && (
            <Notice tone="red" className="mt-3 max-w-2xl">
              {syncErr}
            </Notice>
          )}
        </div>
      </section>

      <Card>
        <dl data-fx="cols" className="grid grid-cols-2 gap-6 lg:grid-cols-4">
          <Metric label="Rank" text={p.ranking.rank === 0} value={p.ranking.rank > 0 ? <NumberTicker value={p.ranking.rank} format={(n) => `#${num(n)}`} /> : "None"} hint={p.ranking.rank > 0 ? `of ${num(p.ranking.ranked)} ranked` : total > 0 ? "Ranked at the next sync" : "No scored post yet"} />
          <Metric label="Total points" value={<NumberTicker value={total} format={(n) => num(n, 1)} />} hint={`${num(p.posts.length)} scored ${p.posts.length === 1 ? "post" : "posts"}`} />
          <Metric label="From quality" value={<NumberTicker value={p.pointsFrom?.quality ?? 0} format={(n) => num(n, 1)} />} hint={total > 0 ? `${weight((p.pointsFrom?.quality ?? 0) / total)} of the total` : "Judged by the panel"} />
          <Metric label="From engagement" value={<NumberTicker value={p.pointsFrom?.engagement ?? 0} format={(n) => num(n, 1)} />} hint={total > 0 ? `${weight((p.pointsFrom?.engagement ?? 0) / total)} of the total` : "Replies, quotes, reach"} />
        </dl>
        {p.tier > 0 && p.perks && (
          <p className="mt-5 border-t border-line pt-4 text-sm text-muted">
            <span className="font-medium text-ink">{p.tierName} opens:</span> {p.perks}
          </p>
        )}
      </Card>

      {p.walletReputation && <WalletReputationCard w={p.walletReputation} mine={mine} />}

      {mine && w.me ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <MyPosts />
          </div>
          <div className="min-w-0 space-y-6">
            <ConnectedAccounts />
            <SignInSessions />
            <SmartEngagement />
            <DeleteAccount />
          </div>
        </div>
      ) : (
      <Card>
        <PanelHead title="Scored posts">Every post on X that the panel scored, newest first. Points are all-time.</PanelHead>
        {p.posts.length === 0 ? (
          <p className="text-sm text-muted">{mine ? "Nothing scored yet. Submit a post on X to start your record." : "Nothing scored yet."}</p>
        ) : (
          <ul data-fx="rows" className="divide-y divide-line">
            {p.posts.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-6 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                    <span>{dateShort(s.scored_at)}</span>
                    {s.campaign_title && s.campaign_slug && (
                      <Link href={`/campaigns/${s.campaign_slug}`} className="hover:text-ink hover:underline">
                        {s.campaign_title}
                      </Link>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[15px]">{s.excerpt}</p>
                  <a href={s.url} target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-sm font-medium hover:underline">
                    Open on X
                  </a>
                </div>
                <div className="shrink-0 text-right">
                  <NumberTicker value={s.points} format={(n) => num(n, 1)} className="block text-xl font-semibold" />
                  <div className="text-xs text-muted">points</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      )}
      <ConnectXModal open={xOpen} onClose={() => setXOpen(false)} />
    </div>
  );
}

function Cover({ src, className }: { src: string | null; className?: string }) {
  return (
    <div data-fx="reveal" className={cx("w-full overflow-hidden rounded-[var(--radius-panel)] border border-line bg-sunken", src ? "aspect-[3/1]" : "h-28 sm:h-36", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" className="h-full w-full object-cover" />}
    </div>
  );
}
