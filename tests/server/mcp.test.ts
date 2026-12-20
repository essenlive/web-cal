import { describe, it, expect } from "vitest";
import { openDb } from "../../src/server/config/db";
import { buildMcpServer } from "../../src/server/mcp/server";
import { putSection } from "../../src/server/config/settings";
import { recordSuccess } from "../../src/server/aggregation/snapshot-store";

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
      expect.arrayContaining(["describe_app", "get_settings", "update_settings", "create_caldav_calendar", "list_events", "search_events", "create_event", "update_event", "delete_event"]),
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

  describe("resolved events", () => {
    const type = (id: string, extra = {}) => ({ id, label: id, color: "#000", icon: "Users", allDayStyle: "block", timedStyle: "block", ...extra });
    const rule = (id: string, matchType: string, matchValue: string, displayTypeId: string) => ({ id, matchType, matchValue, displayTypeId, enabled: true, createdAt: 0 });
    const ev = (id: string, title: string) => ({ id, title, calendarId: "c1", eventTypeId: "", start: "2026-12-21T10:00:00.000Z", end: "2026-12-21T11:00:00.000Z", allDay: false });

    function seed() {
      const db = openDb(":memory:");
      putSection(db, "connections", 0, [{ id: "c1", name: "Perso", color: "#111", type: "webcal", url: "x", hidden: true }]);
      putSection(db, "eventTypes", 0, [type("meeting", { isDefault: true }), type("sport", { hidden: true })]);
      putSection(db, "rules", 0, [rule("r-sport", "name", "bad|squash", "sport"), rule("r-all", "all", "", "meeting")]);
      recordSuccess(db, "c1", [ev("c1::u1", "Badminton"), ev("c1::u2::2026-12-21", "Point hebdo")] as never, 1);
      return db;
    }
    const range = { from: "2026-12-20", to: "2026-12-28" };

    it("list_events returns the type resolved by the rules, the matching rule, recurring and hidden", async () => {
      const server = buildMcpServer(seed());
      const out = textOf(await toolHandler(server, "list_events")(range));
      expect(out.c1.hidden).toBe(true);
      const [bad, point] = out.c1.events;
      expect(bad).toMatchObject({ eventTypeId: "sport", typeLabel: "sport", ruleId: "r-sport", recurring: false, hidden: true });
      expect(point).toMatchObject({ eventTypeId: "meeting", ruleId: "r-all", recurring: true });
    });

    it("search_events carries the same fields", async () => {
      const server = buildMcpServer(seed());
      const out = textOf(await toolHandler(server, "search_events")({ ...range, query: "badminton" }));
      expect(out.c1.events).toHaveLength(1);
      expect(out.c1.events[0]).toMatchObject({ eventTypeId: "sport", ruleId: "r-sport" });
    });

    it("does not break on an account with no types or rules yet", async () => {
      const db = openDb(":memory:");
      putSection(db, "connections", 0, [{ id: "c1", name: "Perso", color: "#111", type: "webcal", url: "x" }]);
      recordSuccess(db, "c1", [ev("c1::u1", "Badminton")] as never, 1);
      const out = textOf(await toolHandler(buildMcpServer(db), "list_events")(range));
      expect(out.c1.events[0]).toMatchObject({ typeLabel: "", ruleId: "", hidden: false });
    });
  });

  it("describe_app states the semantics an agent cannot infer (presets: true = hidden)", async () => {
    const text = (await toolHandler(buildMcpServer(openDb(":memory:")), "describe_app")({})).content[0].text;
    expect(text).toContain("`true` = masqué");
    expect(text).toContain("première règle");
  });
});
