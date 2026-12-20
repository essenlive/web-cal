/**
 * The web-cal MCP server: one `McpServer` per request (stateless transport, see
 * src/app/api/mcp/route.ts), with tools that call the same server functions the
 * existing REST routes use — no new business logic, just a different façade.
 */

import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SqliteDb } from "../config/db";
import { getConfig, getEndpoints } from "../config/import";
import { connectorFor } from "../connectors";
import { createCaldavConnector } from "../connectors/caldav";
import { addCaldavConnection } from "../config/caldav-accounts";
import { refreshConnection } from "../aggregation/scheduler";
import { listServerEvents } from "../events/query";
import { annotateEvents } from "./annotate";
import { checkSettings } from "../config/check";
import { presetEvents } from "../feeds/ics-writer";
import { APP_GUIDE } from "./guide";
import { getSettings, isSection, isValidSection, putSection, SECTIONS } from "../config/settings";
import { ConnectorError, type EventPatch } from "../connectors/types";
import type { Connection, EventType, Preset, Rule } from "../../types";

const json = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});
const error = (message: string) => ({
  content: [{ type: "text" as const, text: redactUrls(message) }],
  isError: true,
});

/** Source URLs are secrets (private ICS feeds embed a token): the agent never sees them. */
const redactUrls = (text: string) =>
  text.replace(/\b(?:https?|webcal|webcals):\/\/[^\s"'<>)]+/gi, "[url masquée]");

function scrubErrors<T extends Record<string, { lastError: string | null }>>(byConnection: T): T {
  for (const c of Object.values(byConnection))
    if (c.lastError) c.lastError = redactUrls(c.lastError);
  return byConnection;
}

/** Connections as the agent sees them: no `url`. */
function maskConnections<T>(connections: T): T {
  return (
    Array.isArray(connections)
      ? connections.map(({ url: _url, ...rest }: { url?: string }) => rest)
      : connections
  ) as T;
}

/** An agent can't read a source URL, so it can't send it back: keep the stored one for known ids. */
function restoreUrls(db: SqliteDb, value: unknown[]): unknown[] {
  const known = new Map((getConfig(db, "connections") as Connection[]).map((c) => [c.id, c]));
  return value.map((c) => {
    const old = known.get((c as { id?: string })?.id ?? "") as { url?: string } | undefined;
    return old?.url ? { ...(c as object), url: old.url } : c;
  });
}

/** The uid a connection's connector knows an event by (client ids are "<connection>::<uid>"). */
function uidOf(connectionId: string, id: string): string {
  const prefix = `${connectionId}::`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}

function writableConnector(
  db: SqliteDb,
  connectionId: string,
):
  | { error: string }
  | { conn: Connection; connector: NonNullable<ReturnType<typeof connectorFor>> } {
  const conn = (getConfig(db, "connections") as Connection[]).find((c) => c.id === connectionId);
  if (!conn) return { error: "Unknown connection" };
  const connector = connectorFor(db, conn);
  if (!connector) return { error: "Unknown connection" };
  return { conn, connector };
}

export function buildMcpServer(db: SqliteDb): McpServer {
  const server = new McpServer({ name: "web-cal", version: "1.0.0" });

  server.registerTool(
    "describe_app",
    {
      title: "Comprendre l'application",
      description:
        "Sémantique à connaître avant de lire ou d'écrire la configuration : règles (première correspondance), presets (true = masqué), dates, écriture. À lire en premier.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({ content: [{ type: "text" as const, text: APP_GUIDE }] }),
  );

  server.registerTool(
    "preview_preset",
    {
      title: "Prévisualiser un preset",
      description:
        "Événements qu'un preset expose réellement sur une plage de dates (mêmes filtres que son flux .ics publié): titre, lieu, dates, type résolu, présence de notes. Sert à vérifier ce qu'un partage montre.",
      inputSchema: {
        presetId: z.string().describe("Id d'un preset (voir get_settings)."),
        from: z.string().describe("Date ISO de début."),
        to: z.string().describe("Date ISO de fin."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ presetId, from, to }) => {
      const start = new Date(from);
      const end = new Date(to);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()))
        return error("from/to doivent être des dates ISO valides.");
      const preset = (getConfig(db, "presets") as Preset[]).find((p) => p.id === presetId);
      if (!preset) return error("Preset inconnu.");
      const events = presetEvents(db, preset)
        .filter((e) => new Date(e.end) >= start && new Date(e.start) <= end)
        .map((e) => ({
          id: e.id,
          title: e.title,
          start: e.start,
          end: e.end,
          allDay: e.allDay,
          location: e.location,
          type: e.typeLabel,
          hasNotes: !!e.notes,
        }));
      return json({ preset: preset.name, events });
    },
  );

  server.registerTool(
    "check_settings",
    {
      title: "Vérifier la cohérence de la configuration",
      description:
        "Signale les règles orphelines (connexion ou type disparus), les expressions invalides, les règles jamais atteintes, les références périmées des presets et un type par défaut manquant. Ne modifie rien.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () =>
      json(
        checkSettings({
          connections: getConfig(db, "connections") as Connection[],
          eventTypes: getConfig(db, "eventTypes") as EventType[],
          rules: getConfig(db, "rules") as Rule[],
          presets: getConfig(db, "presets") as Preset[],
        }),
      ),
  );

  server.registerTool(
    "get_settings",
    {
      title: "Lire la configuration",
      description:
        "Connexions, règles, types d'événements (styles), thèmes et presets du compte, avec leur révision.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const settings = getSettings(db);
      return json({ ...settings, connections: maskConnections(settings.connections) });
    },
  );

  server.registerTool(
    "update_settings",
    {
      title: "Écrire une section de configuration",
      description:
        `Remplace entièrement une section (${SECTIONS.filter((s) => s !== "ui").join(", ")}) par la valeur donnée. ` +
        "Toujours appeler get_settings juste avant pour repartir de l'état courant et de sa revision (baseRev), " +
        "sous peine d'écraser silencieusement ce qu'on ne connaissait pas.",
      inputSchema: {
        section: z
          .enum(SECTIONS.filter((s) => s !== "ui") as [string, ...string[]])
          .describe("connections | eventTypes | rules | presets | themes"),
        baseRev: z
          .number()
          .int()
          .describe("La revision de cette section telle que vue par le dernier get_settings."),
        value: z
          .unknown()
          .describe(
            "La section complète (tableau pour connections/eventTypes/rules/presets, objet pour themes).",
          ),
      },
      annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ section, baseRev, value }) => {
      if (!isSection(section) || section === "ui") return error("Section inconnue.");
      if (!isValidSection(section, value)) return error("Forme invalide pour cette section.");
      const result = putSection(
        db,
        section,
        baseRev,
        section === "connections" ? restoreUrls(db, value as unknown[]) : value,
      );
      if (!result.ok) {
        const current = section === "connections" ? maskConnections(result.value) : result.value;
        return error(
          `Conflit : la section a changé depuis (revision actuelle ${result.rev}). Valeur actuelle : ${JSON.stringify(current)}`,
        );
      }
      return json({ rev: result.rev });
    },
  );

  server.registerTool(
    "create_caldav_calendar",
    {
      title: "Créer un calendrier CalDAV",
      description:
        "Crée un calendrier sur le serveur CalDAV d'une connexion existante et l'ajoute comme nouvelle connexion.",
      inputSchema: {
        connectionId: z.string().describe("Id d'une connexion CalDAV inscriptible existante."),
        name: z.string().min(1),
        color: z.string().optional().describe("Couleur hex, sinon celle de la connexion source."),
      },
      annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ connectionId, name, color }) => {
      const endpoint = getEndpoints(db).find((e) => e.connectionId === connectionId);
      const source = (getConfig(db, "connections") as Connection[]).find(
        (c) => c.id === connectionId,
      );
      if (!endpoint || !source)
        return error("Cette connexion n'est pas un serveur CalDAV inscriptible.");
      try {
        const created = await createCaldavConnector(endpoint).createCalendar!(
          name,
          color ?? source.color,
        );
        const connection = addCaldavConnection(db, {
          name,
          color: color ?? source.color,
          url: endpoint.url,
          username: endpoint.username,
          password: endpoint.password,
          calendar: created.id,
        });
        await refreshConnection(db, connection);
        return json({ connection: { id: connection.id, name, color: color ?? source.color } });
      } catch (err) {
        return error(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "list_events",
    {
      title: "Lister les événements",
      description:
        "Événements de toutes les connexions (ou d'une seule) sur une plage de dates, avec le type résolu par les règles (eventTypeId, typeLabel, ruleId), recurring et hidden. Heures en UTC ; fin des événements sur la journée exclusive (voir describe_app).",
      inputSchema: {
        from: z.string().describe("Date ISO de début."),
        to: z.string().describe("Date ISO de fin."),
        connectionId: z.string().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ from, to, connectionId }) => {
      const start = new Date(from);
      const end = new Date(to);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()))
        return error("from/to doivent être des dates ISO valides.");
      return json(
        scrubErrors(annotateEvents(db, listServerEvents(db, { start, end }, connectionId))),
      );
    },
  );

  server.registerTool(
    "search_events",
    {
      title: "Rechercher des événements",
      description:
        "Événements d'une plage de dates dont le titre, le lieu ou les notes contiennent le texte recherché (insensible à la casse).",
      inputSchema: {
        from: z.string().describe("Date ISO de début."),
        to: z.string().describe("Date ISO de fin."),
        query: z.string().min(1),
        connectionId: z.string().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ from, to, query, connectionId }) => {
      const start = new Date(from);
      const end = new Date(to);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()))
        return error("from/to doivent être des dates ISO valides.");
      const needle = query.toLowerCase();
      const connections = listServerEvents(db, { start, end }, connectionId);
      for (const conn of Object.values(connections)) {
        conn.events = conn.events.filter((e) =>
          [e.title, e.location, e.notes].some((f) => f?.toLowerCase().includes(needle)),
        );
      }
      return json(scrubErrors(annotateEvents(db, connections)));
    },
  );

  server.registerTool(
    "create_event",
    {
      title: "Créer un événement",
      description: "Crée un événement sur une connexion inscriptible.",
      inputSchema: {
        connectionId: z.string(),
        title: z.string().min(1),
        start: z.string().describe("Date/heure ISO de début."),
        end: z.string().describe("Date/heure ISO de fin."),
        allDay: z.boolean().optional(),
        location: z.string().optional(),
        notes: z.string().optional(),
        calendarId: z
          .string()
          .optional()
          .describe("Sous-calendrier ciblé, si la connexion en a plusieurs."),
      },
      annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ connectionId, title, start, end, allDay, location, notes, calendarId }) => {
      const target = await writableConnector(db, connectionId);
      if ("error" in target) return error(target.error);
      if (!target.connector.createEvent) return error("Cette connexion est en lecture seule.");
      try {
        const uid = await target.connector.createEvent(
          { title, start, end, allDay: allDay === true, location, notes },
          calendarId,
        );
        await refreshConnection(db, target.conn);
        return json({ uid });
      } catch (err) {
        return error(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "update_event",
    {
      title: "Modifier un événement",
      description:
        "Modifie un événement existant. Passer `etag` (reçu via list_events/search_events) pour détecter un changement concurrent ; un événement récurrent est refusé.",
      inputSchema: {
        connectionId: z.string(),
        id: z.string(),
        etag: z.string().optional(),
        patch: z.object({
          title: z.string().optional(),
          start: z.string().optional(),
          end: z.string().optional(),
          allDay: z.boolean().optional(),
          location: z.string().nullable().optional(),
          notes: z.string().nullable().optional(),
        }),
      },
      annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ connectionId, id, etag, patch }) => {
      const target = await writableConnector(db, connectionId);
      if ("error" in target) return error(target.error);
      if (!target.connector.updateEvent) return error("Cette connexion est en lecture seule.");
      try {
        await target.connector.updateEvent(uidOf(target.conn.id, id), patch as EventPatch, etag);
        await refreshConnection(db, target.conn);
        return json({ ok: true });
      } catch (err) {
        return error(
          err instanceof ConnectorError
            ? `${err.message} (${err.status})`
            : err instanceof Error
              ? err.message
              : String(err),
        );
      }
    },
  );

  server.registerTool(
    "delete_event",
    {
      title: "Supprimer un événement",
      description:
        "Supprime un événement. Passer `etag` (reçu via list_events/search_events) pour détecter un changement concurrent.",
      inputSchema: {
        connectionId: z.string(),
        id: z.string(),
        etag: z.string().optional(),
      },
      annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ connectionId, id, etag }) => {
      const target = await writableConnector(db, connectionId);
      if ("error" in target) return error(target.error);
      if (!target.connector.deleteEvent) return error("Cette connexion est en lecture seule.");
      try {
        await target.connector.deleteEvent(uidOf(target.conn.id, id), etag);
        await refreshConnection(db, target.conn);
        return json({ ok: true });
      } catch (err) {
        return error(
          err instanceof ConnectorError
            ? `${err.message} (${err.status})`
            : err instanceof Error
              ? err.message
              : String(err),
        );
      }
    },
  );

  return server;
}
