"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPublicClient, createWalletClient, custom, defineChain, hexToSignature, http, type Address, type Chain, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { RloTokenAbi } from "@rialfi/core/client";
import { api, setToken, setUnauthorizedHandler, type Me, type RuntimeConfig } from "./api";

type Kind = "injected" | "burner";
interface Session {
  address: Address;
  kind: Kind;
  token: string;
}

interface EthProvider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}
declare global {
  interface Window {
    ethereum?: EthProvider;
  }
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
  ready: boolean;
  me: Me | null;
  hasInjected: boolean;
  refreshMe(): Promise<void>;
  connect(kind: Kind): Promise<void>;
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

function chainFrom(cfg: RuntimeConfig | null): Chain | null {
  if (!cfg?.chain?.rpcUrl) return null;
  return defineChain({
    id: cfg.chain.chainId,
    name: cfg.chain.chainId === 31337 ? "Rialo Devnet (lokal)" : `Rialo ${cfg.chain.chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [cfg.chain.rpcUrl] } },
  });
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
  const [hasInjected, setHasInjected] = useState(false);
  const chain = useMemo(() => chainFrom(config), [config]);

  const saveSession = useCallback((s: Session | null) => {
    setSession(s);
    setToken(s?.token ?? null);
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
    if (!s) setMe(null);
  }, []);

  useEffect(() => {
    setHasInjected(Boolean(window.ethereum));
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

  const walletClient = useCallback(
    async (kind: Kind, needChain: boolean) => {
      if (kind === "burner") {
        const account = privateKeyToAccount(burnerKey());
        // Pass the LocalAccount object (not its address) so viem signs locally instead of calling eth_sign on the RPC.
        return { client: createWalletClient({ account, chain: chain ?? undefined, transport: http(chain?.rpcUrls.default.http[0] ?? "http://127.0.0.1:8545") }), account, address: account.address };
      }
      if (!window.ethereum) throw new Error("No browser wallet found. Use the demo wallet instead.");
      const client = createWalletClient({ chain: chain ?? undefined, transport: custom(window.ethereum) });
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
    [chain],
  );

  const connect = useCallback(
    async (kind: Kind) => {
      const { client, account, address } = await walletClient(kind, false);
      const nonce = await api<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address }, auth: false });
      const signature = await client.signMessage({ account, message: nonce.message });
      const res = await api<{ accessToken: string }>("/v1/auth/verify", { body: { address, nonce: nonce.nonce, signature }, auth: false });
      saveSession({ address, kind, token: res.accessToken });
    },
    [walletClient, saveSession],
  );

  const disconnect = useCallback(() => saveSession(null), [saveSession]);

  const signMessage = useCallback(
    async (message: string) => {
      if (!session) throw new Error("Connect your wallet first");
      const { client, account } = await walletClient(session.kind, false);
      return client.signMessage({ account, message });
    },
    [session, walletClient],
  );

  const publicClient = useMemo(() => (chain ? createPublicClient({ chain, transport: http(chain.rpcUrls.default.http[0]) }) : null), [chain]);

  const write = useCallback(
    async (req: WriteReq) => {
      if (!session || !chain || !publicClient) throw new Error("On-chain mode is off");
      const { client, account } = await walletClient(session.kind, true);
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
      const { client, account } = await walletClient(session.kind, true);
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
      const { client, account, address } = await walletClient(session.kind, true);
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
    ready,
    me,
    hasInjected,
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
