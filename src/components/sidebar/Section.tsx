"use client";

/**
 * Collapsible sidebar section header, shared by Sources/Types/Règles/Thème/Presets.
 * Chevron toggles the compact row list (state in useUIStore.collapsedSections,
 * persisted); clicking the label opens the section's management drawer (list);
 * "+" (omitted for Réglages) opens the same drawer straight into the new-item form.
 */

import type { ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useUIStore } from "../../store";
import { cn, SECTION_LABEL } from "../../lib/utils";

export function Section({
  id,
  label,
  onOpen,
  onAdd,
  extra,
  children,
}: {
  id: string;
  label: string;
  onOpen: () => void;
  onAdd?: () => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  const { collapsedSections, toggleSection } = useUIStore();
  const collapsed = !!collapsedSections[id];

  return (
    <div className="px-3 py-3">
      <div className="flex items-center gap-1 px-2 mb-1">
        <button
          onClick={() => toggleSection(id)}
          aria-label={collapsed ? `Développer ${label}` : `Réduire ${label}`}
          className="text-muted-foreground hover:text-foreground shrink-0"
        >
          {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
        </button>
        <button
          onClick={onOpen}
          className={cn("flex-1 min-w-0 text-left truncate hover:text-foreground", SECTION_LABEL)}
        >
          {label}
        </button>
        {extra}
        {onAdd && (
          <button
            onClick={onAdd}
            className="text-muted-foreground hover:text-foreground shrink-0"
            aria-label={`Ajouter : ${label}`}
          >
            <Plus size={12} />
          </button>
        )}
      </div>
      {!collapsed && <div className="space-y-0.5">{children}</div>}
    </div>
  );
}
