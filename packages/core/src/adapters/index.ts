import { ENABLED_PLATFORMS, type SocialPlatform } from "../types";
import type { Fetcher, SocialIngestionAdapter } from "./base";
import { XManualAdapter } from "./x-manual";
import { BlueskyAdapter } from "./bluesky";
import { FarcasterAdapter } from "./farcaster";
import { ThreadsAdapter } from "./threads";

export * from "./base";
export { XManualAdapter, syndicationToken } from "./x-manual";
export { BlueskyAdapter } from "./bluesky";
export { FarcasterAdapter } from "./farcaster";
export { ThreadsAdapter } from "./threads";

export interface AdapterRegistryOptions {
  fetcher?: Fetcher;
  farcasterHubUrl?: string;
  blueskyAppView?: string;
}

export function createAdapters(o: AdapterRegistryOptions = {}): Record<SocialPlatform, SocialIngestionAdapter> {
  const f = o.fetcher ?? fetch;
  return {
    x_manual: new XManualAdapter(f),
    bluesky: new BlueskyAdapter(f, o.blueskyAppView),
    farcaster: new FarcasterAdapter(f, o.farcasterHubUrl),
    threads: new ThreadsAdapter(f),
  };
}

/** Detect which adapter owns a pasted URL, among the platforms that are switched on (X only today). */
export function detectPlatform(adapters: Record<SocialPlatform, SocialIngestionAdapter>, url: string, enabled: readonly SocialPlatform[] = ENABLED_PLATFORMS) {
  for (const p of enabled) {
    const a = adapters[p];
    const parsed = a.parseUrl(url);
    if (parsed) return { adapter: a, parsed };
  }
  return null;
}
