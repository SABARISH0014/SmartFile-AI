export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function formatDateTime(isoOrSql: string | null | undefined): string {
  if (!isoOrSql) return '—';
  const normalized = isoOrSql.includes('T') ? isoOrSql : `${isoOrSql.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrSql;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(isoOrSql: string | null | undefined): string {
  if (!isoOrSql) return '—';
  const normalized = isoOrSql.includes('T') ? isoOrSql : `${isoOrSql.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrSql;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function statusLabel(status: string): string {
  switch (status) {
    case 'scanned':
      return 'Scanned';
    case 'pending_approval':
      return 'Awaiting Approval';
    case 'organized':
      return 'Organized';
    case 'quarantined':
      return 'Quarantined';
    case 'skipped':
      return 'Skipped';
    case 'completed':
      return 'Completed';
    case 'undone':
      return 'Restored';
    case 'failed':
      return 'Failed';
    default:
      return status;
  }
}

export const CHART_COLORS = [
  '#2563EB',
  '#0EA5E9',
  '#16A34A',
  '#D97706',
  '#6366F1',
  '#EC4899',
  '#14B8A6',
  '#F97316',
  '#8B5CF6',
  '#64748B',
  '#06B6D4',
  '#84CC16',
];
