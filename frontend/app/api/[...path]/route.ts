import type { NextRequest } from "next/server";

/**
 * Same-origin proxy: the browser calls /api/*, this handler forwards to FastAPI.
 *
 * Runtime (server-only) configuration, so one build works in every environment:
 *   BACKEND_INTERNAL_URL  backend origin (default http://127.0.0.1:8000, local dev)
 *   TRUSTED_PROXY_HOPS    reverse proxies in front of Next.js that append to
 *                         X-Forwarded-For (default 0 = none)
 */
export const dynamic = "force-dynamic";

const BACKEND_ORIGIN = (process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const TRUSTED_PROXY_HOPS = Math.max(0, Number.parseInt(process.env.TRUSTED_PROXY_HOPS || "0", 10) || 0);
const MAX_REDIRECTS = 3;

const SKIP_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "expect",
  // Client-controlled. The backend rate-limits by client address, so only a value
  // we derived ourselves may be sent on (see clientAddress).
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-port",
  "x-forwarded-proto",
  "x-real-ip",
]);
const SKIP_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
  "content-length",
]);
const NULL_BODY_STATUS = new Set([204, 205, 304]);

/**
 * Client address as reported by the trusted reverse proxy, or null.
 *
 * Next.js keeps a client-supplied X-Forwarded-For as is, so without a trusted
 * proxy the header proves nothing: forwarding it would let anyone dodge the login
 * rate limit by changing it. With N trusted hops, the Nth entry from the right is
 * the one the outermost trusted proxy wrote.
 */
function clientAddress(request: NextRequest): string | null {
  if (TRUSTED_PROXY_HOPS === 0) return null;
  const chain = (request.headers.get("x-forwarded-for") || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return chain.length >= TRUSTED_PROXY_HOPS ? chain[chain.length - TRUSTED_PROXY_HOPS] : null;
}

async function proxy(request: NextRequest): Promise<Response> {
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!SKIP_REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  const client = clientAddress(request);
  if (client) headers.set("x-forwarded-for", client);

  const hasBody = !["GET", "HEAD"].includes(request.method.toUpperCase());
  const buffer = hasBody ? await request.arrayBuffer() : undefined;
  const init: RequestInit = {
    method: request.method,
    headers,
    body: buffer && buffer.byteLength > 0 ? buffer : undefined,
    redirect: "manual",
    cache: "no-store",
  };

  try {
    let path = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    let upstream = await fetch(`${BACKEND_ORIGIN}${path}`, init);

    // Follow FastAPI's trailing-slash redirects here, so the browser never sees a
    // cross-origin redirect that drops the Authorization header. Only the path is
    // taken from Location: the bearer token can never be sent to another host.
    for (let hop = 0; hop < MAX_REDIRECTS && [307, 308].includes(upstream.status); hop += 1) {
      const location = upstream.headers.get("location");
      if (!location) break;
      const next = new URL(location, `${BACKEND_ORIGIN}${path}`);
      path = `${next.pathname}${next.search}`;
      upstream = await fetch(`${BACKEND_ORIGIN}${path}`, init);
    }

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!SKIP_RESPONSE_HEADERS.has(key.toLowerCase())) responseHeaders.append(key, value);
    });
    // Constructing a Response with a body throws for these statuses.
    const body = NULL_BODY_STATUS.has(upstream.status) ? null : await upstream.arrayBuffer();
    return new Response(body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    // Details go to the server log only; the client must not learn internal hosts.
    console.error(`[api proxy] ${request.method} ${request.nextUrl.pathname} failed:`, err);
    return Response.json({ detail: "The CONTEXTA backend is unreachable. Try again shortly." }, { status: 502 });
  }
}

export {
  proxy as GET,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
  proxy as OPTIONS,
};
