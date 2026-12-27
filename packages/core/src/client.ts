/** Browser-safe subset (no adapters / prompt internals) for the web app. */
export * from "./types";
export * from "./scoring";
export * from "./rlo";
export * from "./checkin";
export { detectPlatform } from "./adapters/index";
export * from "./abis";
export * from "./post-rules";
export { previewDraft } from "./heuristic";
