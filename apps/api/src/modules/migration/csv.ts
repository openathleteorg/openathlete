/**
 * Reads CSV as exporters write it (RFC 4180): quoted fields may hold
 * commas, quotes doubled, and line breaks. A byte order mark is dropped.
 * Rows come as objects keyed by the header, matched case-insensitively.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const rows = parseRows(text.replace(/^\uFEFF/, ''));
  if (rows.length === 0) return [];
  const header = rows[0].map((name) => name.trim().toLowerCase());
  return rows
    .slice(1)
    .filter((row) => row.some((cell) => cell.trim() !== ''))
    .map((row) =>
      Object.fromEntries(header.map((name, i) => [name, row[i] ?? ''])),
    );
}

/** The header of a CSV, lowercased, without reading the rest */
export function csvHeader(text: string): string[] {
  const [first] = parseRows(text.replace(/^\uFEFF/, '').split(/\r?\n/)[0]);
  return (first ?? []).map((name) => name.trim().toLowerCase());
}

function parseRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
