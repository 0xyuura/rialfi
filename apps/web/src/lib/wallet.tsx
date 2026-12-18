"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPublicClient, createWalletClient, custom, defineChain, hexToSignature, http, type Address, type Chain, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { RloTokenAbi } from "@rialfi/core/client";
import { api, setToken, setUnauthorizedHandler, type Me, type RuntimeConfig } from "./api";

type Kind = "injected" | "burner" | "walletconnect";
interface Session {
  address: Address;
  kind: Kind;
  token: string;
  /** EIP-6963 id (reverse DNS) of the extension used, so later signatures go to the same wallet. */
  rdns?: string;
}

interface EthProvider {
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
      if (!all.length && window.ethereum) all.push({ rdns: LEGACY_RDNS, name: "Browser wallet", icon: null, provider: window.ethereum });
      setList(all);
    };
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent<{ info: { rdns: string; name: string; icon: string }; provider: EthProvider }>).detail;
      if (!d?.info?.rdns || !d.provider) return;
      // Only data: image icons, never remote URLs, so a wallet cannot make the page load arbitrary content.
      const icon = typeof d.info.icon === "string" && d.info.icon.startsWith("data:image/") ? d.info.icon : null;
      found.set(d.info.rdns, { rdns: d.info.rdns, name: d.info.name || d.info.rdns, icon, provider: d.provider });
      publish();
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    publish();
    return () => window.removeEventListener("eip6963:announceProvider", onAnnounce);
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
  connect(kind: Kind, rdns?: string, opts?: { pick?: boolean }): Promise<void>;
  disconnect(): void;
  signMessage(message: string): Promise<Hex>;
  write(req: WriteReq): Promise<Hex>;
  sendTx(to: Address, data: Hex): Promise<Hex>;
  signPermit(spender: Address, value: bigint, deadline: bigint): Promise<{ v: number; r: Hex; s: Hex }>;
  rloBalance(): Promise<bigint | null>;
}

const Ctx = createContext<WalletCtx | null>(null);
const SESSION_KEY = "rialfi.session";
const BURNER_KEY = "rialfi.burnerKey";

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

function burnerKey(): Hex {
  let k = localStorage.getItem(BURNER_KEY) as Hex | null;
  if (!k) {
    k = generatePrivateKey();
    localStorage.setItem(BURNER_KEY, k);
  }
  return k;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const browserWallets = useBrowserWallets();
  const hasInjected = browserWallets.length > 0;
  const chain = useMemo(() => chainFrom(config), [config]);

  const saveSession = useCallback((s: Session | null) => {
    setSession(s);
    setToken(s?.token ?? null);
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
    if (!s) setMe(null);
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const s = JSON.parse(raw) as Session;
        setSession(s);
        setToken(s.token);
      }
    } catch {
      localStorage.removeItem(SESSION_KEY);
    }
    setReady(true);
    api<RuntimeConfig>("/v1/config", { auth: false })
      .then(setConfig)
      .catch((e: Error) => setConfigError(e.message));
    setUnauthorizedHandler(() => saveSession(null));
    return () => setUnauthorizedHandler(null);
  }, [saveSession]);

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
      throw new Error("No browser wallet found. Use the demo wallet instead.");
    },
    [browserWallets],
  );

  const walletClient = useCallback(
    async (kind: Kind, needChain: boolean, rdns?: string, connecting = false, pick = false) => {
      if (kind === "burner") {
        const account = privateKeyToAccount(burnerKey());
        // Pass the LocalAccount object (not its address) so viem signs locally instead of calling eth_sign on the RPC.
        return { client: createWalletClient({ account, chain: chain ?? undefined, transport: http(chain?.rpcUrls.default.http[0] ?? "http://127.0.0.1:8545") }), account, address: account.address };
      }
      let provider: EthProvider;
      if (kind === "walletconnect") {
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
      if (needChain && chain) {
        try {
          await client.switchChain({ id: chain.id });
        } catch {
          await client.addChain({ chain });
        }
      }
      return { client, account, address: account };
    },
    [chain, providerFor, config],
  );

  const connect = useCallback(
    async (kind: Kind, rdns?: string, opts?: { pick?: boolean }) => {
      const { client, account, address } = await walletClient(kind, false, rdns, true, opts?.pick);
      const nonce = await api<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address }, auth: false });
      const signature = await client.signMessage({ account, message: nonce.message });
      const res = await api<{ accessToken: string }>("/v1/auth/verify", { body: { address, nonce: nonce.nonce, signature }, auth: false });
      saveSession({ address, kind, token: res.accessToken, rdns: kind === "injected" ? rdns : undefined });
    },
    [walletClient, saveSession],
  );

  const disconnect = useCallback(() => {
    if (session?.kind === "walletconnect" && wcPromise) void wcPromise.then((p) => p.disconnect()).catch(() => undefined);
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
      const { client, account } = await walletClient(session.kind, true, session.rdns);
      const hash = await client.writeContract({ account, chain, address: req.address, abi: req.abi as never, functionName: req.functionName as never, args: (req.args ?? []) as never });
      const r = await publicClient.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error("The transaction failed on chain");
      return hash;
    },
    [session, chain, publicClient, walletClient],
  );

  const sendTx = useCallback(
    async (to: Address, data: Hex) => {
      if (!session || !chain || !publicClient) throw new Error("On-chain mode is off");
      const { client, account } = await walletClient(session.kind, true, session.rdns);
      const hash = await client.sendTransaction({ account, chain, to, data });
      const r = await publicClient.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error("The transaction failed on chain");
      return hash;
    },
    [session, chain, publicClient, walletClient],
  );

  /** EIP-2612 permit for single-transaction $RLO deposits. */
  const signPermit = useCallback(
    async (spender: Address, value: bigint, deadline: bigint) => {
      if (!session || !chain || !publicClient || !config?.chain) throw new Error("On-chain mode is off");
      const token = config.chain.RloToken as Address;
      const { client, account, address } = await walletClient(session.kind, true, session.rdns);
      const nonce = (await publicClient.readContract({ address: token, abi: RloTokenAbi, functionName: "nonces", args: [address] })) as bigint;
      const sig = await client.signTypedData({
        account,
        domain: { name: "Rialo", version: "1", chainId: chain.id, verifyingContract: token },
        types: { Permit: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] },
        primaryType: "Permit",
        message: { owner: address, spender, value, nonce, deadline },
      });
      const { v, r, s } = hexToSignature(sig);
      return { v: Number(v), r, s };
    },
    [session, chain, publicClient, config, walletClient],
  );

  const rloBalance = useCallback(async () => {
    if (!session || !publicClient || !config?.chain) return null;
    return (await publicClient.readContract({ address: config.chain.RloToken as Address, abi: RloTokenAbi, functionName: "balanceOf", args: [session.address] })) as bigint;
  }, [session, publicClient, config]);

  const value: WalletCtx = {
    config,
    configError,
    address: session?.address ?? null,
    kind: session?.kind ?? null,
    walletConnect: Boolean(config?.walletConnectProjectId),
    walletName: session?.kind === "walletconnect" ? "WalletConnect" : session?.kind === "injected" ? (browserWallets.find((b) => b.rdns === session.rdns)?.name ?? "Browser wallet") : null,
    ready,
    me,
    hasInjected,
    browserWallets,
    refreshMe,
    connect,
    disconnect,
    signMessage,
    write,
    sendTx,
    signPermit,
    rloBalance,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet must be inside WalletProvider");
  return v;
}
