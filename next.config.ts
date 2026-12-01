import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["sharp", "pg", "pg-boss", "imapflow", "mailparser", "web-push", "nodemailer"],
  experimental: { serverActions: { bodySizeLimit: "50mb" } },
};

export default nextConfig;
