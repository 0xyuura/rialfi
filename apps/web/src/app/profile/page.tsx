"use client";

import { useWallet } from "@/lib/wallet";
import { openWalletDialog } from "@/lib/dialogs";
import { ProfileView } from "@/components/profile-view";
import { Button, Skeleton } from "@/components/ui";

/** Your own profile: the same page others see at /u/<handle>, with your posts, engagement and accounts. */
export default function MyProfile() {
  const w = useWallet();
  if (!w.ready) return null;
  if (!w.address)
    return (
      <div className="max-w-xl py-6 lg:py-12">
        <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">Your profile</h1>
        <p className="mt-4 leading-relaxed text-muted">
          Connect your wallet, then sign in with X. Your profile takes its name, picture, banner and bio from X, and lists every post the judges scored with the reasons behind each score.
        </p>
        <Button className="mt-8" size="lg" arrow onClick={() => openWalletDialog()}>
          Connect wallet
        </Button>
      </div>
    );
  if (!w.me) return <Skeleton className="h-96" />;
  const x = w.me.identities.find((i) => i.platform === "x_manual")?.handle;
  return <ProfileView profileKey={x ?? w.address} />;
}
