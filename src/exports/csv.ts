import type { CablingRow } from '../generators/cabling';
import type { MatrixRow } from '../generators/matrix';

/**
 * Convert cabling rows to RFC 4180 CSV: quoted where needed, CRLF line
 * endings, header row first.
 */
export function cablingToCsv(rows: CablingRow[]): string {
  const header = ['n', 'from', 'fromPort', 'to', 'toPort', 'cable', 'network', 'note', 'steps'];
  const lines = rows.map((r) => [String(r.n), r.from, r.fromPort, r.to, r.toPort, r.cable, r.network, r.note, r.steps]);
  return toCsv(header, lines);
}

/**
 * Convert ping matrix rows to RFC 4180 CSV with CRLF endings and a header row.
 */
export function matrixToCsv(rows: MatrixRow[]): string {
  const header = ['from', 'fromNetwork', 'to', 'toNetwork', 'target', 'allowed', 'reason', 'pingCommand'];
  const lines = rows.map((r) => [r.from, r.fromNetwork, r.to, r.toNetwork, r.target, r.allowed ? 'yes' : 'no', r.reason, r.pingCommand]);
  return toCsv(header, lines);
}

/** Quote a single field per RFC 4180: wrap and escape when needed. */
function quoteField(field: string): string {
  if (/[",\r\n]/.test(field)) {
    return `"${field.replace(/"/g, '""')}"`;
  }
  return field;
}

/** Join a header and rows into a CRLF-terminated CSV string. */
function toCsv(header: string[], rows: string[][]): string {
  const all = [header, ...rows];
  return all.map((row) => row.map(quoteField).join(',')).join('\r\n') + '\r\n';
}
