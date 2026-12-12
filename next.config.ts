import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // En desarrollo: abrir desde 127.0.0.1 o desde el iPhone en la misma red (IP local de esta Mac).
  allowedDevOrigins: ["127.0.0.1", "192.168.0.158", "*.local"],
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Sólo se empaquetan los íconos y primitivas que se usan.
    optimizePackageImports: ["@phosphor-icons/react", "radix-ui"],
  },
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
