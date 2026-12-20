/**
 * ServerProvider — reads a connection's events from the Overcal server's aggregation
 * snapshot (GET /api/events). The server is the only way to read a source: the browser
 * never fetches calendars itself.
 */

import { HttpError, type DataProvider } from "./data-provider";
import { BackendError, ServerBackend } from "./backend";
import type { CalendarEvent } from "../types";

export class ServerProvider implements DataProvider {
  private backend: ServerBackend;

  constructor(
    private connectionId: string,
    token: string,
    base = "",
  ) {
    this.backend = new ServerBackend(token, base);
  }

  async getEvents(start: Date, end: Date): Promise<CalendarEvent[]> {
    let entries;
    try {
      entries = await this.backend.events(start, end, this.connectionId);
    } catch (err) {
      if (err instanceof BackendError) throw new HttpError(err.status, err.retryAfterMs);
      throw err;
    }
    // Unknown to the server, or not aggregated yet: nothing to show until its first cycle.
    return entries[this.connectionId]?.events ?? [];
  }
}
