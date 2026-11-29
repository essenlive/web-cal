import { useConnectionStore } from "./connections";
import { useEventTypeStore } from "./event-types";
import { useRuleStore } from "./rules";
import { usePresetStore } from "./presets";
import { useThemeStore } from "./themes";
import { useUIStore } from "./ui";
import { useOnboardingStore } from "./onboarding";
import { useServerStore } from "./server";
import { withoutClockBump } from "../lib/sync/clock";

/** After an unlock the stores re-read their (now decryptable) storage. */
export async function rehydrateStores(): Promise<void> {
  await withoutClockBump(async () => {
    await Promise.all(
      [useConnectionStore, useEventTypeStore, useRuleStore, usePresetStore, useThemeStore, useUIStore, useOnboardingStore, useServerStore].map((s) => s.persist.rehydrate())
    );
  });
}
