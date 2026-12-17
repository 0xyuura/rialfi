"use client";

import { useEffect, useState } from "react";
import { mediaSrc, profileHref, type Profile } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useWallet } from "@/lib/wallet";
import { flexOf, flexShareText } from "@/lib/flex";
import { FlexCard } from "@/components/flex-card";
import { ConnectModal } from "@/components/shell";
import { ConnectX, XMark } from "@/components/connect-x";
import { Button, Card, PanelHead, Skeleton, TextLink, cx } from "@/components/ui";

const btn = (v: "primary" | "secondary") =>
  cx(
    "inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-control)] px-4 text-sm font-medium transition-[opacity,box-shadow,transform] duration-[120ms] ease-[var(--ease-out)] active:scale-[0.97]",
    v === "primary" ? "bg-action text-action-ink hover:opacity-85" : "bg-surface text-ink ring-1 ring-inset ring-line-strong hover:ring-ink/40",
  );

/** Where the card image is served: this app's /card route (the same file X shows under a shared link). */
const cardSrc = (key: string, download = false) => `/card/${encodeURIComponent(key)}${download ? "?download=1" : ""}`;

export default function FlexPage() {
  const w = useWallet();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const x = w.me?.identities.find((i) => i.platform === "x_manual" && i.via_x);
  const key = x?.handle ?? null;
  const p = useApi<Profile>(key ? `/v1/profiles/${encodeURIComponent(key)}` : null);

  if (!w.ready) return null;

  const head = (
    <div className="max-w-2xl">
      <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">
        Flex card
      </h1>
      <p className="mt-4 leading-relaxed text-muted">
        Your RialFi card: tier, rank, points and the order you registered in, read from the board. Share it on X, where your profile link shows the card, or download the image.
      </p>
    </div>
  );

  if (!w.address)
    return (
      <div className="space-y-8">
        {head}
        <Button size="lg" arrow onClick={() => setOpen(true)}>
          Connect wallet
        </Button>
        <ConnectModal open={open} onClose={() => setOpen(false)} />
      </div>
    );
  if (!w.me) return <Skeleton className="h-96" />;
  if (!key)
    return (
      <div className="space-y-8">
        {head}
        <Card className="max-w-xl">
          <PanelHead title="Sign in with X first">The card carries your X name and picture, and only accounts signed in with X are on the board.</PanelHead>
          <div className="mt-5">
            <ConnectX onLinked={() => void w.refreshMe()} />
          </div>
        </Card>
      </div>
    );

  const f = p.data ? flexOf(p.data, origin) : null;
  const share = f ? `https://x.com/intent/post?text=${encodeURIComponent(flexShareText(f))}&url=${encodeURIComponent(f.url)}` : "#";
  const copy = async () => {
    if (!f) return;
    await navigator.clipboard.writeText(f.url).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-8">
      {head}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">{f ? <FlexCard f={f} avatarSrc={mediaSrc(p.data!.avatarUrl)} /> : <Skeleton className="aspect-[1200/630] w-full" />}</div>
        <div data-fx="seq" className="flex flex-col gap-3">
          <a href={share} target="_blank" rel="noreferrer" className={btn("primary")}>
            <XMark /> Share on X
          </a>
          <a href={cardSrc(key, true)} download={`rialfi-${key}.png`} className={btn("secondary")}>
            Download PNG
          </a>
          <Button variant="secondary" onClick={copy} disabled={!f}>
            {copied ? "Link copied" : "Copy profile link"}
          </Button>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            The card follows the leaderboard, so rank and tier change at each 6-hour sync. The link opens your <TextLink href={profileHref({ xHandle: key, address: w.address })}>public profile</TextLink>.
          </p>
        </div>
      </div>
    </div>
  );
}
