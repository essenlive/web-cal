/** Semicolon-separated + BOM so French Excel opens it with accents and columns intact. */
export function downloadCsv(filename: string, rows: (string | number | boolean)[][]) {
  const cell = (v: string | number | boolean) => `"${String(v).replace(/"/g, '""')}"`;
  const text = "﻿" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
