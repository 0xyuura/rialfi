"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { api, mediaSrc, profileHref, uploadImage, type Profile } from "@/lib/api";
import { ConnectedAccounts } from "@/components/accounts";
import { useApi } from "@/lib/use-api";
import { useWallet } from "@/lib/wallet";
import { IMAGE_ACCEPT, prepareImage } from "@/lib/image";
import { dateShort, num, shortAddr, weight } from "@/lib/format";
import { Avatar, NumberTicker, TierChip } from "@/components/fx";
import { Button, ButtonLink, Card, Empty, Field, Metric, Modal, Notice, PanelHead, Skeleton, Spinner, cx, fieldCls } from "@/components/ui";

const nameOf = (p: Profile) => p.displayName ?? (p.xHandle ? `@${p.xHandle}` : shortAddr(p.address));

export default function ProfilePage() {
  const { key } = useParams<{ key: string }>();
  const w = useWallet();
  const { data: p, error, loading, reload } = useApi<Profile>(key ? `/v1/profiles/${encodeURIComponent(decodeURIComponent(key))}` : null);
  const [editing, setEditing] = useState(false);
  const mine = Boolean(p && w.address && p.address.toLowerCase() === w.address.toLowerCase());
  const router = useRouter();
  const path = usePathname();
  // After you switch or disconnect X here, the old handle no longer leads to you: follow your account.
  const myHandle = w.me?.identities.find((i) => i.platform === "x_manual")?.handle ?? null;
  useEffect(() => {
    if (!mine || !w.me || !p || myHandle === p.xHandle) return;
    const to = profileHref({ xHandle: myHandle, address: p.address });
    if (to !== path) router.replace(to);
  }, [mine, w.me, myHandle, p, path, router]);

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
              {mine && (
                <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                  Edit profile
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

      {mine && w.me && <ConnectedAccounts />}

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

      {mine && (
        <EditProfile
          open={editing}
          profile={p}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            await Promise.all([reload(), w.refreshMe()]);
          }}
        />
      )}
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

function EditProfile({ open, profile, onClose, onSaved }: { open: boolean; profile: Profile; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(profile.displayName ?? "");
  const [busy, setBusy] = useState<null | "avatar" | "cover" | "name">(null);
  const [msg, setMsg] = useState<{ tone: "teal" | "red"; text: string } | null>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);

  const run = async (what: "avatar" | "cover" | "name", fn: () => Promise<unknown>, done: string) => {
    setBusy(what);
    setMsg(null);
    try {
      await fn();
      await onSaved();
      setMsg({ tone: "teal", text: done });
    } catch (e) {
      setMsg({ tone: "red", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const pick = (kind: "avatar" | "cover") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void run(kind, async () => uploadImage(kind, await prepareImage(file, kind)), kind === "avatar" ? "Profile picture updated." : "Cover updated.");
  };
  const remove = (kind: "avatar" | "cover") => run(kind, () => api(`/v1/creators/me/media/${kind}`, { method: "DELETE" }), kind === "avatar" ? "Profile picture removed." : "Cover removed.");

  return (
    <Modal open={open} onClose={onClose} title="Edit profile">
      <div className="space-y-6">
        <div>
          <div className="text-sm font-medium">Cover</div>
          <div className="relative mt-1.5">
            <Cover src={mediaSrc(profile.coverUrl)} />
            {busy === "cover" && (
              <div className="absolute inset-0 grid place-items-center rounded-[var(--radius-panel)] bg-surface/70">
                <Spinner />
              </div>
            )}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => coverRef.current?.click()}>
              {profile.coverUrl ? "Change cover" : "Add a cover"}
            </Button>
            {profile.coverUrl && (
              <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void remove("cover")}>
                Remove
              </Button>
            )}
          </div>
          <p className="mt-1.5 text-xs text-muted">Cropped to 1500 × 500 from the centre. JPEG, PNG or WebP.</p>
          <input ref={coverRef} type="file" accept={IMAGE_ACCEPT} className="sr-only" onChange={pick("cover")} />
        </div>

        <div className="flex items-center gap-4">
          <div className="relative">
            <Avatar seed={profile.address} label={profile.xHandle ?? profile.displayName ?? "R"} src={mediaSrc(profile.avatarUrl)} size={72} />
            {busy === "avatar" && (
              <div className="absolute inset-0 grid place-items-center rounded-[16px] bg-surface/70">
                <Spinner />
              </div>
            )}
          </div>
          <div>
            <div className="text-sm font-medium">Profile picture</div>
            <div className="mt-1.5 flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => avatarRef.current?.click()}>
                {profile.avatarUrl ? "Change picture" : "Upload a picture"}
              </Button>
              {profile.avatarUrl && (
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void remove("avatar")}>
                  Remove
                </Button>
              )}
            </div>
            <p className="mt-1.5 text-xs text-muted">Cropped square to 400 × 400.</p>
          </div>
          <input ref={avatarRef} type="file" accept={IMAGE_ACCEPT} className="sr-only" onChange={pick("avatar")} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("name", () => api("/v1/creators/me", { method: "PATCH", body: { displayName: name } }), name.trim() ? "Display name saved." : "Display name cleared.");
          }}
        >
          <Field label="Display name" hint="2 to 32 characters. Shown on the leaderboard in place of your X handle. Leave empty to use the handle.">
            <div className="flex gap-2">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder={profile.xHandle ? `@${profile.xHandle}` : "Your name"} className={cx(fieldCls, "h-10")} />
              <Button type="submit" size="md" loading={busy === "name"} disabled={busy !== null || name.trim() === (profile.displayName ?? "")}>
                Save
              </Button>
            </div>
          </Field>
        </form>

        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      </div>
    </Modal>
  );
}
