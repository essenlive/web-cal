import { describe, expect, it } from "vitest";
import { buildSyncLink, generateKey, parseSyncHash } from "./link";

describe("sync link relay", () => {
  it("embeds the relay in the fragment and reads it back", async () => {
    const link = await buildSyncLink("ABCD2345", await generateKey(), "https://cal.example/overcal");
    const parsed = parseSyncHash(new URL(link).hash);
    expect(parsed?.roomId).toBe("ABCD2345");
    expect(parsed?.relay).toBe("https://cal.example/overcal");
  });

  it("has no relay when the page's own server is used", async () => {
    const link = await buildSyncLink("ABCD2345", await generateKey());
    expect(link).not.toContain("relay=");
    expect(parseSyncHash(new URL(link).hash)?.relay).toBe("");
  });
});
