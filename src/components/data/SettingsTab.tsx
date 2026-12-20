"use client";

import { ExportTab } from "./ExportTab";
import { ImportTab } from "./ImportTab";
import { ResetTab } from "./ResetTab";

/** Export, import and reset of the settings, one section each. */
export function SettingsTab() {
  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Exporter</h2>
        <ExportTab />
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Importer</h2>
        <ImportTab />
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Réinitialiser</h2>
        <ResetTab />
      </section>
    </div>
  );
}
