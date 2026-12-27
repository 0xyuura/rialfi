"use client";

import { useWallet } from "@/lib/wallet";
import { openWalletDialog } from "@/lib/dialogs";
import { ProfileView } from "@/components/profile-view";
import { Button, ButtonLink, Card, Skeleton } from "@/components/ui";

/** Your own profile: the same page others see at /u/<handle>, with your posts, engagement and accounts. */
export default function MyProfile() {
  const w = useWallet();
  if (!w.ready) return null;
  if (w.xHandle)
    return (
      <Card>
        <p className="label">Signed in with X</p>
        <h1 className="mt-3 text-4xl font-semibold">@{w.xHandle}</h1>
        <p className="my-5 max-w-lg text-muted">Your contributions follow your X account. Link an EVM wallet to enter paid campaigns and claim on-chain rewards.</p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/contribute">My contributions</ButtonLink>
          <Button variant="secondary" onClick={() => openWalletDialog()}>
            Link wallet
          </Button>
          <Button variant="ghost" onClick={() => w.disconnect()}>
            Sign out
          </Button>
        </div>
      </Card>
    );
  if (!w.address)
    return (
      <div className="max-w-xl py-6 lg:py-12">
        <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">
          Your profile
        </h1>
        <p className="mt-4 leading-relaxed text-muted">
          Start with X or an EVM wallet. Your profile takes its name, picture, banner and bio from X, and lists every post the judges scored with the reasons behind
          each score.
        </p>
        <Button className="mt-8" size="lg" arrow onClick={() => openWalletDialog()}>
          Sign up or sign in
        </Button>
      </div>
    );
  if (!w.me) return <Skeleton className="h-96" />;
  const x = w.me.identities.find((i) => i.platform === "x_manual")?.handle;
  return <ProfileView profileKey={x ?? w.address} />;
}
