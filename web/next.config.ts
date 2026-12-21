import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

// npm workspaces hoist packages (including next) to the repo root.
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

const nextConfig: NextConfig = {
  outputFileTracingRoot: repoRoot,
  // The MCP server is a workspace package shipped as TypeScript; /mcp serves it.
  transpilePackages: ["@unitary/mcp"],
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
