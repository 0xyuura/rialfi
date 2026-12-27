"use client";
import { useState } from "react";
import { useWallet } from "@/lib/wallet";
import { Button, ButtonLink, Card, Notice } from "@/components/ui";
import { ConnectModal } from "@/components/shell";
export default function Signup() {
  const w = useWallet(),
    [open, setOpen] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (!w.ready) return null;
  if (w.xHandle || w.address)
    return (
      <Card>
        <h1 className="mb-5 text-3xl font-semibold">You are signed in</h1>
        <ButtonLink href="/profile">Go to your profile</ButtonLink>
      </Card>
    );
  return (
    <div className="mx-auto max-w-xl py-8">
      <Card>
        <h1 className="text-4xl font-semibold">Join RialFi</h1>
        <p className="mt-3 text-muted">
          Start with X to contribute without a wallet, or use an EVM wallet now. Returning members sign in the same way.
        </p>
        <div className="mt-7 grid gap-3">
          <Button
            size="lg"
            loading={busy}
            disabled={!w.config?.xSignIn}
            onClick={async () => {
              setBusy(true);
              try {
                await w.signInWithX();
              } catch (e) {
                setError((e as Error).message);
                setBusy(false);
              }
            }}
          >
            Continue with X
          </Button>
          {w.config && !w.config.xSignIn && <Notice tone="amber">X sign-in is unavailable on this deployment.</Notice>}
          <Button size="lg" variant="secondary" onClick={() => setOpen(true)}>
            Choose a wallet
          </Button>
          <p className="text-sm text-muted">
            {w.browserWallets.length ? w.browserWallets.map((b) => b.name).join(" · ") + "." : "No browser extension detected."}{" "}
            {w.walletConnect && "WalletConnect is available."}
          </p>
          {error && <Notice tone="red">{error}</Notice>}
        </div>
      </Card>
      <ConnectModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
