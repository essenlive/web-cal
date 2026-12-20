/**
 * Consistency findings over a settings document: references that no longer resolve and rules that
 * can never fire. Pure (takes the sections, returns findings) so any façade can call it — today the
 * MCP `check_settings` tool. Nothing here changes behaviour: a broken rule already falls back to the
 * default type at runtime (see rules/resolve.ts); this only makes that visible.
 */

import { isValidPattern } from "../../lib/rules";
import type { Connection, EventType, Preset, Rule } from "../../types";

export interface Finding {
  code:
    | "rule-source-missing"
    | "rule-type-missing"
    | "rule-bad-pattern"
    | "rule-unreachable"
    | "preset-ref-missing"
    | "default-type";
  message: string;
  /** Id of the rule/preset concerned (absent for document-level findings). */
  ref?: string;
}

export function checkSettings(s: {
  connections: Connection[];
  eventTypes: EventType[];
  rules: Rule[];
  presets: Preset[];
}): Finding[] {
  const out: Finding[] = [];
  const connIds = new Set(s.connections.map((c) => c.id));
  const typeIds = new Set(s.eventTypes.map((t) => t.id));

  const defaults = s.eventTypes.filter((t) => t.isDefault).length;
  if (defaults !== 1)
    out.push({
      code: "default-type",
      message: `${defaults} type(s) par défaut au lieu d'un seul.`,
    });

  let catchAll: Rule | undefined; // first enabled "all": everything after it never fires
  const seen = new Map<string, Rule>(); // "matchType:matchValue" of earlier enabled rules
  for (const r of s.rules) {
    const label = `${r.matchType} « ${r.matchValue} »`;
    if (r.matchType === "source" && !connIds.has(r.matchValue))
      out.push({
        code: "rule-source-missing",
        ref: r.id,
        message: `Règle ${label}: la connexion n'existe plus, elle ne correspond à rien.`,
      });
    if (!typeIds.has(r.displayTypeId))
      out.push({
        code: "rule-type-missing",
        ref: r.id,
        message: `Règle ${label}: son type cible n'existe plus, le type par défaut s'applique.`,
      });
    if (r.matchType === "name" && r.matchValue && !isValidPattern(r.matchValue))
      out.push({
        code: "rule-bad-pattern",
        ref: r.id,
        message: `Règle ${label}: expression régulière invalide, elle ne correspond à rien.`,
      });
    if (!r.enabled) continue;
    const key = `${r.matchType}:${r.matchValue}`;
    if (catchAll)
      out.push({
        code: "rule-unreachable",
        ref: r.id,
        message: `Règle ${label}: placée après la règle « tous les événements » (${catchAll.id}), elle ne s'applique jamais.`,
      });
    else if (seen.has(key))
      out.push({
        code: "rule-unreachable",
        ref: r.id,
        message: `Règle ${label}: identique à une règle précédente (${seen.get(key)!.id}), elle ne s'applique jamais.`,
      });
    seen.set(key, seen.get(key) ?? r);
    if (r.matchType === "all") catchAll ??= r;
  }

  for (const p of s.presets) {
    for (const id of Object.keys(p.connections))
      if (!connIds.has(id))
        out.push({
          code: "preset-ref-missing",
          ref: p.id,
          message: `Preset « ${p.name} »: la connexion ${id} n'existe plus.`,
        });
    for (const id of Object.keys(p.eventTypes))
      if (!typeIds.has(id))
        out.push({
          code: "preset-ref-missing",
          ref: p.id,
          message: `Preset « ${p.name} »: le type ${id} n'existe plus.`,
        });
  }
  return out;
}
