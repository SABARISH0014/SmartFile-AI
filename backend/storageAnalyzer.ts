import { SmartFileDatabase } from './database.ts';
import { DashboardMetrics, StorageAnalysis } from './types.ts';

export function computeDashboardMetrics(db: SmartFileDatabase): DashboardMetrics {
  const files = db.getFiles({ limit: 2000 });
  const duplicates = db.getDuplicateGroups();
  const operations = db.getOperations(20);
  const latestScan = db.getLatestScan();

  let totalStorageBytes = 0;
  let filesOrganized = 0;
  let filesWaitingApproval = 0;

  const catMap = new Map<string, { count: number; bytes: number }>();
  const statusMap = new Map<string, number>();

  for (const f of files) {
    totalStorageBytes += f.size_bytes;
    if (f.status === 'organized') filesOrganized += 1;
    if (f.status === 'pending_approval' || f.status === 'scanned') filesWaitingApproval += 1;

    const existing = catMap.get(f.category) ?? { count: 0, bytes: 0 };
    existing.count += 1;
    existing.bytes += f.size_bytes;
    catMap.set(f.category, existing);

    statusMap.set(f.status, (statusMap.get(f.status) ?? 0) + 1);
  }

  let duplicateFilesDetected = 0;
  let recoverableBytes = 0;
  for (const g of duplicates) {
    const activeNonPrimary = g.items.filter((i) => !i.is_primary && i.status === 'active');
    duplicateFilesDetected += activeNonPrimary.length;
    recoverableBytes += activeNonPrimary.length * g.file_size;
  }

  const categoryDistribution = Array.from(catMap.entries())
    .map(([category, val]) => ({ category, count: val.count, bytes: val.bytes }))
    .sort((a, b) => b.bytes - a.bytes);

  const progressDistribution = Array.from(statusMap.entries()).map(([status, count]) => ({
    status,
    count,
  }));

  const recentlyOrganized = files
    .filter((f) => f.status === 'organized')
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 8);

  return {
    totalFilesScanned: files.length,
    totalStorageBytes,
    filesOrganized,
    duplicateFilesDetected,
    duplicateGroupsCount: duplicates.length,
    filesWaitingApproval,
    recoverableBytes,
    categoryDistribution,
    progressDistribution,
    recentlyOrganized,
    recentActivity: operations.slice(0, 10),
    latestScan,
  };
}

export function computeStorageAnalysis(db: SmartFileDatabase): StorageAnalysis {
  const files = db.getFiles({ limit: 2000 });
  const settings = db.getSettings();
  const duplicates = db.getDuplicateGroups();
  const emptyFolders = db.getEmptyFolders();
  const snapshots = db.getStorageSnapshots(30);

  let totalScannedBytes = 0;
  const catMap = new Map<string, { count: number; bytes: number }>();

  for (const f of files) {
    totalScannedBytes += f.size_bytes;
    const entry = catMap.get(f.category) ?? { count: 0, bytes: 0 };
    entry.count += 1;
    entry.bytes += f.size_bytes;
    catMap.set(f.category, entry);
  }

  const byCategory = Array.from(catMap.entries())
    .map(([category, val]) => ({
      category,
      count: val.count,
      bytes: val.bytes,
      percentage: totalScannedBytes > 0 ? Math.round((val.bytes / totalScannedBytes) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.bytes - a.bytes);

  const largestFiles = [...files]
    .sort((a, b) => b.size_bytes - a.size_bytes)
    .slice(0, 25);

  const staleCutoffMs = Date.now() - Math.max(1, settings.staleThresholdDays) * 86400_000;
  const unmodifiedFiles = files
    .filter((f) => {
      const mtime = new Date(f.modified_at).getTime();
      return !Number.isNaN(mtime) && mtime < staleCutoffMs;
    })
    .sort((a, b) => a.modified_at.localeCompare(b.modified_at))
    .slice(0, 50);

  let potentialDuplicateBytes = 0;
  for (const g of duplicates) {
    const activeExtras = g.items.filter((i) => !i.is_primary && i.status === 'active').length;
    potentialDuplicateBytes += activeExtras * g.file_size;
  }

  const trends = snapshots.map((s) => ({
    id: s.id,
    date: s.created_at,
    total_files: s.total_files,
    total_bytes: s.total_bytes,
    duplicate_bytes: s.duplicate_bytes,
  }));

  return {
    totalScannedBytes,
    totalFiles: files.length,
    byCategory,
    largestFiles,
    unmodifiedFiles,
    emptyFolders,
    potentialDuplicateBytes,
    trends,
  };
}
