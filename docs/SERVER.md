# Server, accounts and security — reference

Companion to [ARCHITECTURE.md](ARCHITECTURE.md) (which explains the *why*, section by section) and [deploy/cal.essenlive.me.md](deploy/cal.essenlive.me.md) (how to run it). This page is the map: how the pieces fit, every route, every table, what protects what, and how to test.

## Overview

```mermaid
flowchart LR
  subgraph Browser["Browser (any client)"]
    UI["UI: reads capabilities"]
    LS["localStorage<br/>(optionally AES-GCM locked)"]
    Cache["Event cache (RAM + disk if no lock)"]
  end
  subgraph Server["Overcal server (Next.js, one container)"]
    Relay["P2P relay<br/>(RAM, 5 min, ciphertext only)"]
    Auth["Auth: accounts + sessions"]
    Owner[("owner DB<br/>webcal-server.sqlite")]
    Users[("one DB per account<br/>webcal-users/id.sqlite")]
    Accts[("accounts DB<br/>webcal-accounts.sqlite")]
    Sched["Aggregation scheduler<br/>(one cycle per account DB)"]
    Feed["/api/feed/token → .ics"]
  end
  ICS["ICS / WebCal sources"]
  CalDAV["CalDAV (Radicale…)"]
  Other["Other device"]

  UI <-->|"settings + events (bearer session)"| Auth
  UI --- LS
  UI --- Cache
  Browser <-->|"encrypted payload"| Relay <--> Other
  Auth --> Accts
  Auth --> Owner
  Auth --> Users
  Sched --> ICS
  Sched --> CalDAV
  Sched --> Owner
  Sched --> Users
  Feed --> Owner
  Feed --> Users
  Auth -->|"create/edit events, MKCALENDAR"| CalDAV
  Browser -.->|"client-only: direct fetch via /api/proxy"| ICS
```

- **Client only**: nothing but the relay and `/api/proxy` is used; state is local, sources are fetched through the proxy.
- **With a server** (`ADMIN_TOKEN` set): settings live on the server (source of truth, one revision per section), the scheduler snapshots every source, events are read from the snapshot, feeds are served from it, and CalDAV sources are writable. Rules are still evaluated in the browser; events are never persisted by the server beyond the last snapshot per source.
- The UI never branches on a "mode": it reads `capabilities` from `GET /api/server/status` (`relay`, `accounts`, `writeEvents`, `createCalendar`, `feeds`).

## Routes

Auth column: **none** = public; **session** = a signed-in account (bearer token or cookie) acting on its own database; **owner** = the owner account (or `ADMIN_TOKEN`); **admin** = `ADMIN_TOKEN` only, acting on the owner's data.

| Route | Methods | Auth | Purpose |
| --- | --- | --- | --- |
| `/api/server/status` | GET | none | Capabilities, whether the server is configured, current username / `isOwner` when signed in. |
| `/api/auth/setup` | POST | admin | Defines (or resets) the owner's passphrase on a fresh server, returns a session. |
| `/api/auth/login` | POST | none (rate-limited) | Username + passphrase → `{ session, token }` and cookie. |
| `/api/auth/register` | POST | invitation code | Creates an account from a single-use invitation. |
| `/api/auth/pair` | POST | session | Issues a one-time pairing code (5 min) to give another device access. |
| `/api/auth/redeem` | POST | pairing code | Trades the code for the account's own revocable session on the new device. |
| `/api/auth/sessions` | GET, DELETE | session | List / revoke the account's devices. |
| `/api/auth/logout` | POST | session | Ends the current session. |
| `/api/accounts` | GET | owner | List accounts. |
| `/api/accounts/invitations` | POST | owner | Create a single-use invitation (7 days). |
| `/api/accounts/[id]` | DELETE | owner | Delete an account and its database. |
| `/api/settings` | GET | session | All sections with their revisions (`connections`, `eventTypes`, `rules`, `presets`, `themes`, `ui`). |
| `/api/settings/[section]` | PUT | session | `{ baseRev, value }`; `409 { rev, value }` when the section moved. |
| `/api/events` | GET, POST, PATCH, DELETE | session | Read the snapshot; create / edit / delete on writable CalDAV endpoints (`If-Match` etag → `412` on conflict; recurring events `422`). |
| `/api/caldav` | POST | session | Add a CalDAV server (one connection per calendar). |
| `/api/calendars` | POST | session | Create a calendar (`MKCALENDAR`) behind an existing connection. |
| `/api/feed/[token]` | GET | opaque token | The preset as `.ics`. Token looked up across accounts, serves only its own preset. |
| `/api/admin/import` | POST | admin | Import a settings export (+ optional `endpoints`) into the owner's data, returns feed URLs. |
| `/api/relay/[room]/[slot]` | PUT, GET | none | P2P mailbox (`init` / `join`), see below. |
| `/api/proxy` | GET | none | Fetches an ICS URL for the browser (blocks private/loopback hosts). |

`/api/*` answers cross-origin only for origins in `CORS_ORIGINS` ([proxy.ts](../src/proxy.ts)).

## Data

Three kinds of SQLite files, all next to each other on the `/data` volume.

**Accounts database** — `webcal-accounts.sqlite` ([accounts/db.ts](../src/server/accounts/db.ts))

| Table | Columns |
| --- | --- |
| `users` | `id`, `username` (unique, case-insensitive), `passphrase_hash`, `is_owner`, `created_at` |
| `sessions` | `id`, `user_id` → users, `token_hash` (sha256, unique), `device_name`, `created_at`, `last_used_at` |
| `pairing_codes` | `code_hash`, `user_id` → users, `expires_at` |
| `invitations` | `code_hash`, `expires_at`, `created_by` |

**Per-account database** — the owner keeps `WEBCAL_SERVER_DB_PATH`; others get `webcal-users/<id>.sqlite` ([config/db.ts](../src/server/config/db.ts))

| Table | Content |
| --- | --- |
| `config` / `config_rev` | One JSON value and one integer revision per settings section. |
| `feed_tokens` | `preset_id` → opaque token. |
| `source_snapshots` | Last aggregated events per connection, `last_synced_at`, `last_error`. |
| `auth`, `sessions`, `pairing_codes` | Legacy single-passphrase tables, kept only so the owner's old data migrates into the accounts database on first start. |

CalDAV passwords are stored inside the settings/endpoint records encrypted with AES-256-GCM (`SECRET_KEY`, [config/secrets.ts](../src/server/config/secrets.ts)).

**Relay** — not a database: an in-memory map of rooms, at most 200, each with an `init` and a `join` slot of up to 2 MB, expiring after 5 minutes, a slot deleted when read.

## Security model

| Who / what | Sees | Cannot |
| --- | --- | --- |
| Relay (and anyone reading its traffic) | Opaque AES-GCM ciphertext, room id, size, timing | Read settings: the key stays in the link's `#fragment`, never sent to a server. |
| Someone with the sync link | Everything the payload holds, including an account offer if the sender ticked it | Reuse it later: relay slots are single-read and expire in 5 min; the account code is one-time. |
| Server operator (host access) | Everything on the volume: settings, snapshots, CalDAV credentials if they also have `SECRET_KEY` | — (self-hosted: you are the operator). |
| `ADMIN_TOKEN` holder | Sets the owner's passphrase, acts on the **owner's** data, creates invitations, deletes accounts | Read another account's data: there is no route for it. |
| A signed-in account | Only its own database: `authenticate()` returns that database, no route takes an account id for data | Reach another account's settings, snapshots or feed tokens; add CalDAV hosts outside `CALDAV_ALLOWED_HOSTS` (owner excepted). |
| Feed URL holder | One preset's events as `.ics` | Anything else; revoking = regenerate the token. |
| Stolen unlocked device | What the browser holds, including the server session token | Be silently permanent: revoke the device in Données › Compte; use the local lock to protect a powered-off device. |
| Stolen locked device | Ciphertext in `localStorage` | Decrypt without the password (PBKDF2-SHA-256, 600k iterations, AES-GCM). No recovery if the password is lost. |

Other protections: login is rate-limited per address and per username (5 failures / 10 min, in memory, so a restart resets it); passphrases are stored as salted scrypt hashes; sessions are stored as sha256 and revocable; cross-origin calls are opt-in and never carry credentials implicitly; the proxy refuses private and loopback targets; CalDAV targets are restricted by `CALDAV_ALLOWED_HOSTS` for non-owners so a user cannot make the server probe its internal network.

Known limits: the rate limiter and the relay are per-process memory (single instance only); the proxy's private-address check does not defend against DNS rebinding; the P2P link is a bearer secret — anyone who gets it in time can join.

## Testing

- `npm test` runs vitest: unit tests for the lock, sync link and client API (jsdom), and `tests/server/*` for auth, accounts, isolation, legacy migration, CORS, relay, settings revisions, rules, feeds and the scheduler, each on a temporary SQLite file.
- `tests/server/caldav.integration.test.ts` needs a real CalDAV server and is skipped otherwise: start a local Radicale (the tests use the user `tester` and a `work` calendar) and run `CALDAV_TEST_URL=<its URL> npm test`.
- There is no committed browser (e2e) suite. The accounts, pairing and CalDAV flows were verified by hand in a browser against `next dev` and a real Radicale; turning that into a Playwright suite is listed in [TODO.md](../TODO.md).
