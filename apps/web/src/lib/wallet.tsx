"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPublicClient, createWalletClient, custom, defineChain, http, type Address, type Chain, type Hex } from "viem";
import { RloTokenAbi } from "@rialfi/core/client";
import { checkChainConfig, guardCall } from "./tx-guard";
import { api, setUnauthorizedHandler, type Me, type RuntimeConfig } from "./api";

/** How this browser signed in: a browser wallet, WalletConnect, or Continue with X (no wallet attached yet). */
type Kind = "injected" | "walletconnect" | "x";
/** What this browser remembers about the sign-in. Not a secret: the session itself is an HttpOnly cookie. */
interface Session {
  address: Address;
  kind: Kind;
  /** EIP-6963 id (reverse DNS) of the extension used, so later signatures go to the same wallet. */
  rdns?: string;
}

interface EthProvider {
  providers?: EthProvider[];
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, fn: (...args: unknown[]) => void): void;
  removeListener?(event: string, fn: (...args: unknown[]) => void): void;
}
declare global {
  interface Window {
    ethereum?: EthProvider;
  }
}

/** A wallet extension found in this browser (EIP-6963), or the legacy window.ethereum. */
export interface BrowserWallet {
  rdns: string;
  name: string;
  icon: string | null;
  provider: EthProvider;
}
const LEGACY_RDNS = "window.ethereum";

type WcProvider = EthProvider & { session?: unknown; connect(): Promise<void>; disconnect(): Promise<void> };
let wcPromise: Promise<WcProvider> | null = null;
/** WalletConnect is loaded on first use only: the QR modal is large and most visitors never need it. */
function walletConnectProvider(projectId: string, chainId: number | null): Promise<WcProvider> {
  wcPromise ??= import("@walletconnect/ethereum-provider").then(async ({ EthereumProvider }) => {
    const p = await EthereumProvider.init({
      projectId,
      showQrModal: true,
      optionalChains: chainId && chainId !== 1 ? [1, chainId] : [1],
      metadata: { name: "RialFi", description: "Reputation for Rialo creators on X", url: window.location.origin, icons: [] },
    });
    return p as unknown as WcProvider;
  });
  wcPromise.catch(() => {
    wcPromise = null;
  });
  return wcPromise;
}

/** Collects EIP-6963 announcements; falls back to window.ethereum when no wallet announces itself. */
function useBrowserWallets(): BrowserWallet[] {
  const [list, setList] = useState<BrowserWallet[]>([]);
  useEffect(() => {
    const found = new Map<string, BrowserWallet>();
    const publish = () => {
      const all = [...found.values()];
      const injected=window.ethereum;
      const legacy=injected?.providers?.length ? injected.providers : injected ? [injected] : [];
      for(const [index,provider] of legacy.entries()){
        if(typeof provider?.request!=="function"||all.some(b=>b.provider===provider))continue;
        all.push({rdns:legacy.length===1?LEGACY_RDNS:LEGACY_RDNS+"."+index,name:legacy.length===1?"Browser wallet":"Browser wallet "+(index+1),icon:null,provider});
      }
      setList(all);
    };
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent<{ info: { rdns: string; name: string; icon: string; uuid?:string }; provider: EthProvider }>).detail;
      if (!d?.info?.rdns || typeof d.provider?.request!=="function" || [...found.values()].some(b=>b.provider===d.provider)) return;
      // Only data: image icons, never remote URLs, so a wallet cannot make the page load arbitrary content.
      const icon = typeof d.info.icon === "string" && d.info.icon.startsWith("data:image/") ? d.info.icon : null;
      const key=found.has(d.info.rdns) ? d.info.rdns+"#"+(d.info.uuid||found.size) : d.info.rdns;
      found.set(key, { rdns: key, name: d.info.name || d.info.rdns, icon, provider: d.provider });
      publish();
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    publish();
    window.addEventListener("ethereum#initialized",publish);
    return () => {
      window.removeEventListener("ethereum#initialized",publish);
      window.removeEventListener("eip6963:announceProvider",onAnnounce);
    };
  }, []);
  return list;
}

export interface WriteReq {
  address: Address;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
}

interface WalletCtx {
  xHandle:string|null;
  config: RuntimeConfig | null;
  configError: string | null;
  address: Address | null;
  kind: Kind | null;
  /** Name of the browser wallet in use, when kind is "injected". */
  walletName: string | null;
  ready: boolean;
  me: Me | null;
  hasInjected: boolean;
  browserWallets: BrowserWallet[];
  refreshMe(): Promise<void>;
  /** WalletConnect (QR / mobile wallets) is offered only when the server has a project id. */
  walletConnect: boolean;
  /** For "injected", pass the rdns of the wallet chosen from browserWallets. */
  /** Signs in with a wallet. `pick` asks the wallet to choose the account again (Switch wallet). */
  connect(kind: Exclude<Kind, "x">, rdns?: string, opts?: { pick?: boolean }): Promise<void>;
  /** Continue with X: leaves for X; the browser comes back signed in when the X account belongs to a wallet here. */
  signInWithX(): Promise<void>;
  disconnect(): void;
  signMessage(message: string): Promise<Hex>;
  write(req: WriteReq): Promise<Hex>;
  sendTx(to: Address, data: Hex): Promise<Hex>;
  rloBalance(): Promise<bigint | null>;
}

const Ctx = createContext<WalletCtx | null>(null);
const SESSION_KEY = "rialfi.session";

/** Networks RialFi knows by name; any other chain id is shown as a generic network. */
const KNOWN_CHAINS: Record<number, { name: string; explorer?: string; faucet?: string }> = {
  84532: { name: "Base Sepolia", explorer: "https://sepolia.basescan.org", faucet: "https://docs.base.org/base-chain/tools/network-faucets" },
  31337: { name: "Local devnet" },
};

export const chainName = (id: number | undefined | null) => (id ? (KNOWN_CHAINS[id]?.name ?? `Chain ${id}`) : "");
export const chainFaucet = (id: number | undefined | null) => (id ? (KNOWN_CHAINS[id]?.faucet ?? null) : null);
/** Block explorer link for a transaction or an address, when the network has one. */
export function explorerUrl(id: number | undefined | null, kind: "tx" | "address" | "token", value: string): string | null {
  const base = id ? KNOWN_CHAINS[id]?.explorer : undefined;
  return base ? `${base}/${kind}/${value}` : null;
}

function chainFrom(cfg: RuntimeConfig | null): Chain | null {
  if (!cfg?.chain?.rpcUrl) return null;
  const known = KNOWN_CHAINS[cfg.chain.chainId];
  return defineChain({
    id: cfg.chain.chainId,
    name: chainName(cfg.chain.chainId),
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [cfg.chain.rpcUrl] } },
    ...(known?.explorer ? { blockExplorers: { default: { name: "Basescan", url: known.explorer } } } : {}),
  });
}

/** Turns wallet and RPC errors into one sentence a creator can act on. */
export function walletError(e: unknown, chainId?: number | null): string {
  const msg = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);
  if (/user rejected|denied|4001/i.test(msg)) return "You cancelled the request in your wallet.";
  if (/insufficient funds|exceeds the balance|gas required exceeds/i.test(msg)) return `Your wallet needs a little ${chainName(chainId) || "network"} ETH to pay for gas.`;
  if (/ERC20InsufficientBalance|transfer amount exceeds balance/i.test(msg)) return "Your wallet does not hold enough $RLO for this.";
  return msg;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [xHandle,setXHandle]=useState<string|null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  // Read before <XReturn> (a child, whose effect runs first) removes ?x= from the address bar.
  const [xSignedIn] = useState(() => typeof window !== "undefined" && new URL(window.location.href).searchParams.get("x") === "signedin");
  const browserWallets = useBrowserWallets();
  const hasInjected = browserWallets.length > 0;
  const chain = useMemo(() => chainFrom(config), [config]);

  const saveSession = useCallback((s: Session | null) => {
    setSession(s);
    setXHandle(null);
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify({ address: s.address, kind: s.kind, rdns: s.rdns }));
    else localStorage.removeItem(SESSION_KEY);
    if (!s) setMe(null);
  }, []);

  useEffect(() => {
    let cancelled=false;
    let saved:Session|null=null;
    try { saved=JSON.parse(localStorage.getItem(SESSION_KEY)??"null") as Session|null; } catch { /* invalid cache */ }
    api<{address:Address|null;handle?:string}>("/v1/auth/session")
      .then(r=>{
        if(cancelled)return;
        if(!r.address){saveSession(null);setXHandle(r.handle??null);return;}
        const old=!xSignedIn && saved?.address===r.address ? saved : null;
        saveSession({address:r.address,kind:old?.kind??"x",rdns:old?.rdns});
      })
      .catch(()=>undefined)
      .finally(()=>{if(!cancelled)setReady(true)});
    api<RuntimeConfig>("/v1/config", { auth: false })
      .then(setConfig)
      .catch((e: Error) => setConfigError(e.message));
    setUnauthorizedHandler(() => saveSession(null));
    return () => { cancelled=true;setUnauthorizedHandler(null); };
  }, [saveSession, xSignedIn]);

  const refreshMe = useCallback(async () => {
    if (!session) return;
    try {
      setMe(await api<Me>("/v1/creators/me"));
    } catch {
      /* 401 handled globally */
    }
  }, [session]);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const providerFor = useCallback(
    (rdns?: string): EthProvider => {
      const hit = (rdns && browserWallets.find((b) => b.rdns === rdns)) || (rdns ? null : browserWallets[0]);
      if (hit) return hit.provider;
      if (rdns && rdns !== LEGACY_RDNS) throw new Error("The wallet you connected with is not available in this browser. Unlock it or reconnect.");
      if (window.ethereum) return window.ethereum;
      throw new Error("No browser wallet found. Install MetaMask, Rabby or Coinbase Wallet, or use WalletConnect.");
    },
    [browserWallets],
  );

  const walletClient = useCallback(
    async (kind: Kind, needChain: boolean, rdns?: string, connecting = false, pick = false) => {
      let provider: EthProvider;
      if (kind === "x") {
        // Signed in with X: payments still need the wallet that holds the account, found in this browser.
        if (!browserWallets.length)
          throw new Error(`You signed in with X. To sign or pay, connect the wallet ending in ${session?.address.slice(-4) ?? "…"} with Connect wallet.`);
        provider = providerFor(undefined);
      } else if (kind === "walletconnect") {
        if (!config?.walletConnectProjectId) throw new Error("WalletConnect is not set up on this server.");
        const wc = await walletConnectProvider(config.walletConnectProjectId, chain?.id ?? null);
        // A switch pairs a new session, so the phone wallet can offer another account.
        if (wc.session && pick) await wc.disconnect().catch(() => undefined);
        if (!wc.session || pick) {
          if (!connecting) throw new Error("The WalletConnect session ended. Connect your wallet again.");
          await wc.connect();
        }
        provider = wc;
      } else {
        provider = providerFor(rdns);
        // Without this an approved site gets the same account back; wallets that support it reopen their account picker.
        if (pick)
          await provider.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] }).catch((e: { code?: number }) => {
            if (e?.code === 4001) throw e;
          });
      }
      const client = createWalletClient({ chain: chain ?? undefined, transport: custom(provider) });
      const [account] = await client.requestAddresses();
      if (!account) throw new Error("No account selected in the wallet.");
      // Every signature after sign-in must come from the signed-in wallet, never an account the wallet switched to.
      if (!connecting && session && account.toLowerCase() !== session.address.toLowerCase())
        throw new Error(`Your wallet is on another account (${account.slice(0, 6)}…${account.slice(-4)}). Switch back to ${session.address.slice(0, 6)}…${session.address.slice(-4)}, or sign in again.`);
      if (needChain && chain) {
        try {
          await client.switchChain({ id: chain.id });
        } catch {
          await client.addChain({ chain });
        }
      }
      return { client, account, address: account };
    },
    [chain, providerFor, config, session, browserWallets],
  );

  const connect = useCallback(
    async (kind: Exclude<Kind, "x">, rdns?: string, opts?: { pick?: boolean }) => {
      const { client, account, address } = await walletClient(kind, false, rdns, true, opts?.pick);
      const nonce = await api<{ nonce: string; message: string; domain: string }>("/v1/auth/nonce", { body: { address,linkX:!!xHandle } });
      // The API binds the request to the site it was made from; refuse anything else before the wallet sees it.
      if (nonce.domain !== window.location.host || !nonce.message.startsWith(`${window.location.host} wants you to sign in`)) throw new Error("This sign-in request is not for this site. Nothing was signed.");
      if(xHandle && !nonce.message.includes(`Link this wallet to RialFi X account @${xHandle} (`)) throw new Error("The X account changed. Reload and try again.");
      const signature = await client.signMessage({ account, message: nonce.message });
      await api("/v1/auth/verify", { body: { address, nonce: nonce.nonce, signature,linkX:!!xHandle } });
      saveSession({ address, kind, rdns: kind === "injected" ? rdns : undefined });
    },
    [walletClient, saveSession,xHandle],
  );

  const signInWithX = useCallback(async () => {
    const r = await api<{ authorizeUrl: string }>("/v1/auth/x/start", { body: { returnTo: window.location.pathname.startsWith("/u/") || window.location.pathname==="/signup" ? "/profile" : window.location.pathname } });
    window.location.assign(r.authorizeUrl);
  }, []);

  const disconnect = useCallback(() => {
    if (session?.kind === "walletconnect" && wcPromise) void wcPromise.then((p) => p.disconnect()).catch(() => undefined);
    // Ends the session on the server too, so the cookie is worthless even if it were copied.
    void api("/v1/auth/logout", { method: "POST" }).catch(() => undefined);
    saveSession(null);
  }, [session, saveSession]);

  const signMessage = useCallback(
    async (message: string) => {
      if (!session) throw new Error("Connect your wallet first");
      const { client, account } = await walletClient(session.kind, false, session.rdns);
      return client.signMessage({ account, message });
    },
    [session, walletClient],
  );

  // A WalletConnect session ended from the phone, or switched to another account, signs out here too.
  useEffect(() => {
    if (session?.kind !== "walletconnect" || !config?.walletConnectProjectId) return;
    let p: WcProvider | null = null;
    const onAccounts = (...args: unknown[]) => {
      const accts = (args[0] as string[] | undefined) ?? [];
      if (!accts.length || accts[0]!.toLowerCase() !== session.address.toLowerCase()) saveSession(null);
    };
    const onDisconnect = () => saveSession(null);
    void walletConnectProvider(config.walletConnectProjectId, chain?.id ?? null).then((wc) => {
      p = wc;
      wc.on?.("accountsChanged", onAccounts);
      wc.on?.("disconnect", onDisconnect);
    }).catch(() => undefined);
    return () => {
      p?.removeListener?.("accountsChanged", onAccounts);
      p?.removeListener?.("disconnect", onDisconnect);
    };
  }, [session, config, chain, saveSession]);

  // Switching account inside the wallet must not keep acting as the old address: sign out instead.
  useEffect(() => {
    if (session?.kind !== "injected") return;
    const hit = browserWallets.find((b) => b.rdns === session.rdns) ?? (session.rdns ? null : browserWallets[0]);
    const p = hit?.provider;
    if (!p?.on) return;
    const onAccounts = (...args: unknown[]) => {
      const accts = (args[0] as string[] | undefined) ?? [];
      if (!accts.length || accts[0]!.toLowerCase() !== session.address.toLowerCase()) saveSession(null);
    };
    p.on("accountsChanged", onAccounts);
    return () => p.removeListener?.("accountsChanged", onAccounts);
  }, [session, browserWallets, saveSession]);

  const publicClient = useMemo(() => (chain ? createPublicClient({ chain, transport: http(chain.rpcUrls.default.http[0]) }) : null), [chain]);

  const write = useCallback(
    async (req: WriteReq) => {
      if (!session || !chain || !publicClient) throw new Error("On-chain mode is off");
      // Checked before the wallet is even opened: pinned contract, known function, capped $RLO amounts.
      const checked = guardCall(checkChainConfig(config?.chain), req.address, { functionName: req.functionName, args: req.args });
      const { client, account } = await walletClient(session.kind, true, session.rdns);
      const hash = await client.writeContract({ account, chain, address: checked.to, abi: checked.abi, functionName: checked.functionName as never, args: checked.args as never });
      const r = await publicClient.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error("The transaction failed on chain");
      return hash;
    },
    [session, chain, publicClient, walletClient, config],
  );

  const sendTx = useCallback(
    async (to: Address, data: Hex) => {
      if (!session || !chain || !publicClient) throw new Error("On-chain mode is off");
      const checked = guardCall(checkChainConfig(config?.chain), to, { data });
      const { client, account } = await walletClient(session.kind, true, session.rdns);
      const hash = await client.writeContract({ account, chain, address: checked.to, abi: checked.abi, functionName: checked.functionName as never, args: checked.args as never });
      const r = await publicClient.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error("The transaction failed on chain");
      return hash;
    },
    [session, chain, publicClient, walletClient, config],
  );

  const rloBalance = useCallback(async () => {
    if (!session || !publicClient || !config?.chain) return null;
    return (await publicClient.readContract({ address: config.chain.RloToken as Address, abi: RloTokenAbi, functionName: "balanceOf", args: [session.address] })) as bigint;
  }, [session, publicClient, config]);

  const value: WalletCtx = {
    xHandle,
    config,
    configError,
    address: session?.address ?? null,
    kind: session?.kind ?? null,
    walletConnect: Boolean(config?.walletConnectProjectId),
    walletName: session?.kind === "walletconnect" ? "WalletConnect" : session?.kind === "injected" ? (browserWallets.find((b) => b.rdns === session.rdns)?.name ?? "Browser wallet") : session?.kind === "x" ? "Signed in with X" : null,
    ready,
    me,
    hasInjected,
    browserWallets,
    refreshMe,
    connect,
    signInWithX,
    disconnect,
    signMessage,
    write,
    sendTx,
    rloBalance,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet must be inside WalletProvider");
  return v;
}
