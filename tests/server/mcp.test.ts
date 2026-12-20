import { describe, it, expect } from "vitest";
import { openDb } from "../../src/server/config/db";
import { buildMcpServer } from "../../src/server/mcp/server";

// RegisteredTool.handler isn't in the SDK's public types (internal to McpServer), but it's
// the simplest way to exercise a tool's callback without standing up a transport.
function toolHandler(server: ReturnType<typeof buildMcpServer>, name: string) {
  const tool = (server as unknown as { _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> }> })._registeredTools[name];
  if (!tool) throw new Error(`no such tool: ${name}`);
  return (args: unknown) => tool.handler(args, {});
}

function textOf(result: { content: Array<{ type: "text"; text: string }> }) {
  return JSON.parse(result.content[0].text);
}

describe("MCP server", () => {
  it("registers the expected tools", () => {
    const server = buildMcpServer(openDb(":memory:"));
    const names = Object.keys((server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools);
    expect(names).toEqual(
      expect.arrayContaining(["get_settings", "update_settings", "create_caldav_calendar", "list_events", "search_events", "create_event", "update_event", "delete_event"]),
    );
  });

  it("get_settings reads what update_settings writes, with optimistic concurrency", async () => {
    const db = openDb(":memory:");
    const server = buildMcpServer(db);
    const getSettings = toolHandler(server, "get_settings");
    const updateSettings = toolHandler(server, "update_settings");

    const before = textOf(await getSettings({}));
    expect(before.revs.rules).toBe(0);

    const ok = textOf(await updateSettings({ section: "rules", baseRev: 0, value: [{ id: "r1" }] }));
    expect(ok).toEqual({ rev: 1 });

    const after = textOf(await getSettings({}));
    expect(after.rules).toEqual([{ id: "r1" }]);

    // Stale baseRev: refused, current value reported back.
    const conflict = await updateSettings({ section: "rules", baseRev: 0, value: [{ id: "r2" }] });
    expect(conflict.isError).toBe(true);
    expect(conflict.content[0].text).toContain("Conflit");
    expect(textOf(await getSettings({})).rules).toEqual([{ id: "r1" }]);
  });

  it("update_settings refuses the ui section and a malformed shape", async () => {
    const db = openDb(":memory:");
    const updateSettings = toolHandler(buildMcpServer(db), "update_settings");
    expect((await updateSettings({ section: "ui", baseRev: 0, value: {} })).isError).toBe(true);
    expect((await updateSettings({ section: "rules", baseRev: 0, value: { not: "an array" } })).isError).toBe(true);
  });
});
