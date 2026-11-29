export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Server mode is opt-in: a client-only instance (no ADMIN_TOKEN) never opens the
  // SQLite file nor starts the aggregation scheduler.
  if (!process.env.ADMIN_TOKEN) return;
  const { getDb } = await import("./server/config/db");
  const { getAccountsDb } = await import("./server/accounts/db");
  const { listUsers, userDb } = await import("./server/accounts/users");
  const { startScheduler } = await import("./server/aggregation/scheduler");
  // One aggregation cycle covers every account, each against its own database. The list is read
  // on every tick so an account created later is picked up without a restart.
  startScheduler(() => {
    const users = listUsers(getAccountsDb());
    return users.length ? users.map((u) => userDb(u)) : [getDb()];
  });
}
