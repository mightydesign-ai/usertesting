import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=()" },
  // Browsers only honour this over HTTPS, so it is harmless on http://localhost.
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@usertest/core"],
  poweredByHeader: false,
  async headers() {
    return [
      // The dashboard must not be framed by other sites.
      { source: "/((?!api/v1|snippet).*)", headers: [...securityHeaders, { key: "X-Frame-Options", value: "DENY" }] },
      // The snippet is loaded cross-origin by customer sites.
      { source: "/snippet(.*)", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }, { key: "Cache-Control", value: "public, max-age=300" }] },
    ];
  },
};

export default nextConfig;
