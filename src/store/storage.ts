import { createJSONStorage, type StateStorage } from "zustand/middleware";
import { lockAwareStorage } from "../lib/lock/lock";

// Next.js server-renders "use client" components once for the initial HTML,
// where `localStorage` doesn't exist — the lock-aware storage is a no-op there.
// With the local lock off it is plain, synchronous localStorage, as before.
export const storage = createJSONStorage(() => lockAwareStorage as StateStorage);
