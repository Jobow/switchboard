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
  async rewrites() {
    const api =
      process.env.SWITCHBOARD_API_PROXY?.replace(/\/$/, "") ||
      "http://127.0.0.1:8080";
    return [
      {
        source: "/api/switchboard/:path*",
        destination: `${api}/:path*`,
      },
    ];
  },
};

export default nextConfig;
