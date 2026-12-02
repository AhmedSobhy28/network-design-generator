import type { CablingRow } from '../generators/cabling';
import type { ConnectivityRow } from '../generators/connectivity';

/**
 * Convert cabling rows to RFC 4180 CSV: quoted where needed, CRLF line
 * endings, header row first.
 */
export function cablingToCsv(rows: CablingRow[]): string {
  const header = ['from', 'fromPort', 'to', 'toPort', 'cable', 'cables', 'vlans'];
  const lines = rows.map((r) => [r.from, r.fromPort, r.to, r.toPort, r.cable, String(r.cables), r.vlans]);
  return toCsv(header, lines);
}

/**
 * Convert connectivity matrix rows to RFC 4180 CSV with CRLF endings and a
 * header row.
 */
export function matrixToCsv(rows: ConnectivityRow[]): string {
  const header = ['from', 'to', 'allowed', 'reason', 'pingCommand'];
  const lines = rows.map((r) => [r.from, r.to, r.allowed ? 'yes' : 'no', r.reason, r.pingCommand]);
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
