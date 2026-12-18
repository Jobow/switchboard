import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Local Ollama streams often exceed the default rewrite proxy budget (~30–90s).
  experimental: {
    proxyTimeout: 1000 * 60 * 5,
  },
  allowedDevOrigins: [
    "127.0.0.1",
    "localhost",
    "192.168.*.*",
    "10.*.*.*",
    "172.*.*.*",
  ],
  // Prefer the App Router proxy at app/api/switchboard/[...path]/route.ts so
  // SSE (/route/stream) flushes incremental events. Rewrites buffer streams and
  // make the UI look hung on "Routing…" during local prompt eval.
};

export default nextConfig;
