import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Everything here is per-user and dynamic, so Cache Components is left off.
  output: "standalone",
  // Lets `next dev` be opened through a Cloudflare quick tunnel. Dev only; ignored by `next start`.
  allowedDevOrigins: ["*.trycloudflare.com"],
  serverExternalPackages: ["postgres"],
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
