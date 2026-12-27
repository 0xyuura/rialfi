// On Vercel the API runs inside this Next app at /api. Locally `pnpm local` runs it as its own server on :8787.
import { after } from "next/server";
import { handle, kick } from "@rialfi/api/vercel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

async function forward(req: Request): Promise<Response> {
  const url = new URL(req.url);
  url.pathname = url.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const res = await handle(new Request(url, { method: req.method, headers: req.headers, body: hasBody ? await req.arrayBuffer() : undefined }));
  // Score anything that is waiting once the response has gone out.
  after(kick);
  return res;
}

export { forward as GET, forward as POST, forward as PATCH, forward as PUT, forward as DELETE, forward as OPTIONS };
