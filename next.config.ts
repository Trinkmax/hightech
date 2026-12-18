import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // En desarrollo: abrir desde 127.0.0.1 o desde el iPhone en la misma red (IP local de esta Mac).
  allowedDevOrigins: ["127.0.0.1", "192.168.0.158", "*.local"],
  devIndicators: false,
  // Las fotos de los equipos llevan su versión en la dirección (?v=): se guardan para siempre.
  headers: async () => [{ source: "/equipos/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }],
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
