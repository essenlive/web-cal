import { createJSONStorage, type StateStorage } from "zustand/middleware";

// Next.js server-renders "use client" components once for the initial HTML, where
// `localStorage` doesn't exist: the storage must still be an object there (persist
// needs one), it just does nothing.
const safeLocalStorage: StateStorage = {
  getItem: (name) => (typeof window === "undefined" ? null : window.localStorage.getItem(name)),
  setItem: (name, value) => {
    if (typeof window !== "undefined") window.localStorage.setItem(name, value);
  },
  removeItem: (name) => {
    if (typeof window !== "undefined") window.localStorage.removeItem(name);
  },
};

export const storage = createJSONStorage(() => safeLocalStorage);
