import { createJSONStorage } from "zustand/middleware";

// `window` doesn't exist during Next.js's server render: the getter throws and zustand
// falls back to no storage there.
export const storage = createJSONStorage(() => window.localStorage);
