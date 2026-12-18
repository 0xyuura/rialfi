"use client";

import { useState, type ReactNode } from "react";
import { useWallet } from "@/lib/wallet";
import { openWalletDialog } from "@/lib/dialogs";
import { mediaSrc } from "@/lib/api";
import { dateFull, shortAddr } from "@/lib/format";
import { Avatar } from "./fx";
import { Button, Card, PanelHead } from "./ui";
import { ConnectX, DisconnectXModal, SwitchXModal, XMark } from "./connect-x";

function Row({ icon, title, sub, status, children }: { icon: ReactNode; title: ReactNode; sub: ReactNode; status?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-3 px-4 py-3.5">
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1 basis-[11rem]">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <span className="truncate">{title}</span>
          {status}
        </span>
        <span className="block truncate text-[13px] text-muted">{sub}</span>
      </span>
      <span className="flex shrink-0 gap-2">{children}</span>
    </li>
  );
}

const tile = "grid size-9 place-items-center rounded-[var(--radius-control)] bg-sunken text-ink";

/**
 * Connected accounts: the X account and the wallet behind this Passport, each with its own switch and
 * disconnect. The X account belongs to the wallet, so switching wallets opens another RialFi account.
 */
export function ConnectedAccounts() {
  const w = useWallet();
  const [dialog, setDialog] = useState<"switch-x" | "disconnect-x" | null>(null);
  const me = w.me!;
  const x = me.identities.find((i) => i.platform === "x_manual" && i.via_x);
  const legacy = !x ? me.identities.find((i) => i.platform === "x_manual") : undefined;
  const walletIcon = w.kind === "injected" ? w.browserWallets.find((b) => b.name === w.walletName)?.icon : null;
  const walletLabel = w.kind === "burner" ? "Demo wallet" : w.kind === "walletconnect" ? (w.walletName ?? "WalletConnect") : (w.walletName ?? "Browser wallet");

  return (
    <Card>
      <PanelHead title="Connected accounts" id="accounts">
        Your X account and points belong to this wallet. Only creators signed in with X are on the leaderboard. An X account can move to another wallet once every {me.walletMove?.cooldownDays ?? 30} days
        {me.walletMove?.nextMoveAt ? <>; yours can move again on {dateFull(me.walletMove.nextMoveAt)}.</> : "."}
      </PanelHead>
      <ul data-fx="rows" className="mt-4 divide-y divide-line rounded-[var(--radius-control)] border border-line">
        {x ? (
          <Row
            icon={<Avatar seed={me.address} label={x.handle} src={mediaSrc(x.avatar_url)} size={36} />}
            title={x.display_name ?? `@${x.handle}`}
            sub={`@${x.handle}`}
            status={<span className="size-1.5 shrink-0 rounded-full bg-teal" title="Signed in with X" role="img" aria-label="Signed in with X" />}
          >
            <Button size="sm" variant="secondary" onClick={() => setDialog("switch-x")}>
              Switch
            </Button>
            <Button size="sm" variant="danger" onClick={() => setDialog("disconnect-x")}>
              Disconnect
            </Button>
          </Row>
        ) : (
          <Row
            icon={
              <span className={tile}>
                <XMark className="size-4" />
              </span>
            }
            title="X"
            sub={legacy ? `@${legacy.handle} is on record from an older link and does not count until you sign in with X.` : "Not connected"}
          >
            <ConnectX hint={false} />
          </Row>
        )}
        <Row
          icon={
            walletIcon ? (
              // eslint-disable-next-line @next/next/no-img-element -- data: icon supplied by the wallet itself
              <img src={walletIcon} alt="" className="size-9 rounded-[var(--radius-control)]" />
            ) : (
              <span className={tile}>
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 7.5h14.5a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V6.5A1.5 1.5 0 0 1 5.5 5H17M15.5 13.5h1" />
                </svg>
              </span>
            )
          }
          title={walletLabel}
          sub={
            <span className="code" title={me.address}>
              {shortAddr(me.address)}
            </span>
          }
          status={<span className="size-1.5 shrink-0 rounded-full bg-teal" title="Connected" role="img" aria-label="Connected" />}
        >
          <Button size="sm" variant="secondary" onClick={() => openWalletDialog("switch")}>
            Switch
          </Button>
          <Button size="sm" variant="danger" onClick={() => w.disconnect()}>
            Disconnect
          </Button>
        </Row>
      </ul>
      {x && (
        <>
          <SwitchXModal open={dialog === "switch-x"} onClose={() => setDialog(null)} handle={x.handle} />
          <DisconnectXModal open={dialog === "disconnect-x"} onClose={() => setDialog(null)} handle={x.handle} />
        </>
      )}
    </Card>
  );
}
