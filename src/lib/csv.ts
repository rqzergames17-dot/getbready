/** RFC 4180 CSV. Also neutralizes spreadsheet formula injection (=, +, -, @). */
export function toCsv(rows: Array<Record<string, string | number | null | undefined>>, headers?: string[]): string {
  const cols = headers ?? Object.keys(rows[0] ?? {});
  const cell = (v: unknown) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n");
}
