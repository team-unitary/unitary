// The hosted Unitary MCP server: https://unitary.cloud/mcp (Streamable HTTP).
// Read-only tools only, so it needs no login. Each request gets its own server, with no session kept between requests.
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { DEFAULT_API, UnitaryApi } from "@unitary/mcp/api";
import { createServer } from "@unitary/mcp/server";

export const dynamic = "force-dynamic";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-protocol-version, mcp-session-id",
  "access-control-expose-headers": "mcp-session-id",
  "access-control-max-age": "86400",
};

const withCors = (res: Response) => {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};

const rpcError = (status: number, message: string) =>
  withCors(Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status }));

export async function POST(req: Request) {
  try {
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    const server = createServer(new UnitaryApi(process.env.NEXT_PUBLIC_API_URL || DEFAULT_API));
    await server.connect(transport);
    return withCors(await transport.handleRequest(req));
  } catch (e) {
    console.error("mcp", e);
    return rpcError(500, "Internal error");
  }
}

// This server keeps no sessions and sends no server-initiated messages, so there is nothing to stream or to close.
const notAllowed = () => {
  const res = rpcError(405, "Method not allowed. Send MCP requests with POST.");
  res.headers.set("allow", "POST, OPTIONS");
  return res;
};
export const GET = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
