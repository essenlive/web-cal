/**
 * MCP-only enrichment of `listServerEvents` output. The snapshot carries no display type (that is
 * resolved by the rules engine, never read off the event — see ARCHITECTURE.md "Display rules
 * engine"), so without this an agent sees "meeting" everywhere and has to re-derive types by
 * re-reading the rules. Reuses the exact resolution the `.ics` feeds use (`server/rules/resolve`);
 * the REST `/api/events` payload is left untouched.
 */

import type { SqliteDb } from "../config/db";
import { getConfig } from "../config/import";
import { findMatchingRule } from "../../lib/rules";
import { resolveEventType } from "../rules/resolve";
import type { ServerConnectionEvents } from "../events/query";
import type { CalendarEvent, Connection, EventType, Rule } from "../../types";

export type AnnotatedEvent = CalendarEvent & {
  /** Label of the resolved display type (`eventTypeId` is the resolved id here, not ingestion metadata). */
  typeLabel: string;
  /** The rule that picked the type; its target may be missing, in which case the default type applies. */
  ruleId: string;
  /** One occurrence of a recurring series (its id is "<connection>::<uid>::<recurrenceId>"). */
  recurring: boolean;
  /** Excluded from the calendar views: its connection or its resolved type is hidden. */
  hidden: boolean;
  /** Id of the same event (same iCal UID) already listed under an earlier connection: the one calendar entry shared by several calendars. Absent on the first occurrence. */
  duplicateOf?: string;
};
export type AnnotatedConnection = Omit<ServerConnectionEvents, "events"> & {
  hidden: boolean;
  events: AnnotatedEvent[];
};

export function annotateEvents(
  db: SqliteDb,
  result: Record<string, ServerConnectionEvents>,
): Record<string, AnnotatedConnection> {
  const types = getConfig(db, "eventTypes") as EventType[];
  const rules = getConfig(db, "rules") as Rule[];
  const connections = getConfig(db, "connections") as Connection[];
  const defaultType = types.find((t) => t.isDefault) ?? types[0];
  const getType = (id: string) => types.find((t) => t.id === id);

  const firstSeen = new Map<string, string>(); // "<uid>" (id without its connection prefix) -> id of its first occurrence

  return Object.fromEntries(
    Object.entries(result).map(([connectionId, conn]) => {
      const hidden = !!connections.find((c) => c.id === connectionId)?.hidden;
      const events = conn.events.map((e): AnnotatedEvent => {
        // ponytail: no type configured at all (fresh account) leaves the ingestion value; nothing to resolve against
        const type = defaultType ? resolveEventType(e, getType, rules, defaultType) : undefined;
        const uid = e.id.slice(connectionId.length + 2);
        const first = firstSeen.get(uid);
        if (!first) firstSeen.set(uid, e.id);
        return {
          ...e,
          ...(first ? { duplicateOf: first } : {}),
          eventTypeId: type?.id ?? e.eventTypeId,
          typeLabel: type?.label ?? "",
          ruleId: rules.length ? findMatchingRule(e, rules).id : "",
          recurring: e.id.slice(connectionId.length + 2).includes("::"),
          hidden: hidden || !!type?.hidden,
        };
      });
      return [connectionId, { ...conn, hidden, events }];
    }),
  );
}
