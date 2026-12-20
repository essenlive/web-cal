import { authenticate } from "../../../server/auth";
import { buildMcpServer } from "../../../server/mcp/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

export const dynamic = "force-dynamic";

/**
 * MCP endpoint (Streamable HTTP, stateless): a fresh server + transport per request,
 * same `authenticate(request)` as every other route — a device-session bearer token
 * doubles as the credential for a claude.ai custom connector ("static_headers" auth).
 */
async function handle(request: Request): Promise<Response> {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;

  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  const server = buildMcpServer(auth.db);
  await server.connect(transport);
  return transport.handleRequest(request);
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
