import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Long local/cloud streams (attachments + TTFT fallback). */
export const maxDuration = 300;

const UPSTREAM =
  process.env.SWITCHBOARD_API_PROXY?.replace(/\/$/, "") ||
  "http://127.0.0.1:8080";

type RouteCtx = { params: Promise<{ path: string[] }> };

function upstreamUrl(req: NextRequest, path: string[]): string {
  const joined = path.map(encodeURIComponent).join("/");
  const search = req.nextUrl.search || "";
  return `${UPSTREAM}/${joined}${search}`;
}

function forwardHeaders(req: NextRequest): Headers {
  const headers = new Headers();
  const allow = [
    "accept",
    "authorization",
    "content-type",
    "cookie",
    "x-request-id",
  ];
  for (const name of allow) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

function responseHeaders(upstream: Response): Headers {
  const headers = new Headers(upstream.headers);
  // Avoid transforming/buffering SSE through intermediaries.
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("transfer-encoding");
  headers.set("Cache-Control", "no-cache, no-transform");
  headers.set("X-Accel-Buffering", "no");
  const contentType = headers.get("content-type") || "";
  if (contentType.includes("text/event-stream")) {
    headers.set("Content-Type", "text/event-stream; charset=utf-8");
    headers.set("Connection", "keep-alive");
    headers.set("Content-Encoding", "none");
  }
  return headers;
}

async function proxy(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const { path } = await ctx.params;
  if (!path?.length) {
    return Response.json({ error: "missing path" }, { status: 400 });
  }

  const init: RequestInit = {
    method: req.method,
    headers: forwardHeaders(req),
    redirect: "manual",
    signal: req.signal,
    cache: "no-store",
  };

  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = req.body;
    // Required by Node fetch when piping a request body stream.
    (init as RequestInit & { duplex: "half" }).duplex = "half";
  }

  const upstream = await fetch(upstreamUrl(req, path), init);
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders(upstream),
  });
}

export async function GET(req: NextRequest, ctx: RouteCtx) {
  return proxy(req, ctx);
}

export async function POST(req: NextRequest, ctx: RouteCtx) {
  return proxy(req, ctx);
}

export async function PUT(req: NextRequest, ctx: RouteCtx) {
  return proxy(req, ctx);
}

export async function PATCH(req: NextRequest, ctx: RouteCtx) {
  return proxy(req, ctx);
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  return proxy(req, ctx);
}
