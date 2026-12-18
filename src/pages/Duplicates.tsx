import { useEffect, useState } from 'react';
import { ArchiveRestore, CopyCheck, ShieldCheck } from 'lucide-react';
import { smartfileApi } from '../services/api';
import { formatBytes } from '../services/fileService';
import type { DuplicateGroup } from '../types/smartfile';

interface DuplicatesProps {
  onChanged: () => void;
}

export function Duplicates({ onChanged }: DuplicatesProps) {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [quarantining, setQuarantining] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await smartfileApi.getDuplicates();
      setGroups(res.groups);
      const defaultSelected = new Set<string>();
      for (const g of res.groups) {
        for (const item of g.items) {
          if (!item.is_primary && item.status === 'active') {
            defaultSelected.add(item.id);
          }
        }
      }
      setSelectedItemIds(defaultSelected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load duplicate groups');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleScanDuplicates = async () => {
    setScanning(true);
    setError(null);
    setMessage(null);
    try {
      const res = await smartfileApi.scanDuplicates();
      setMessage(
        `Checked ${res.candidatesChecked} size-matched candidate(s) with SHA-256. Found ${res.groups.length} duplicate group(s) (${formatBytes(res.recoverableBytes)} recoverable).`
      );
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Duplicate scan failed');
    } finally {
      setScanning(false);
    }
  };

  const handleQuarantineSelected = async () => {
    if (selectedItemIds.size === 0) return;
    setQuarantining(true);
    setError(null);
    setMessage(null);
    try {
      const res = await smartfileApi.quarantineDuplicates(Array.from(selectedItemIds));
      setMessage(
        `Moved ${res.quarantined} duplicate file(s) to Quarantine (Batch ${res.batchId.slice(0, 8)}). Originals remain untouched and quarantined files can be restored in History.`
      );
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quarantine failed');
    } finally {
      setQuarantining(false);
    }
  };

  const handleKeep = async (itemId: string) => {
    await smartfileApi.keepDuplicate(itemId);
    await load();
    onChanged();
  };

  const toggleItem = (id: string) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            SHA-256 Content Duplicate Finder
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Compares file sizes first and computes SHA-256 digests only for matching-size candidates. Duplicates are never deleted automatically—review and move extra copies to Quarantine safely.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={scanning}
            onClick={handleScanDuplicates}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <CopyCheck className="w-4 h-4" />
            {scanning ? 'Hashing Candidates...' : 'Scan for Duplicates'}
          </button>

          <button
            type="button"
            disabled={selectedItemIds.size === 0 || quarantining}
            onClick={handleQuarantineSelected}
            className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <ArchiveRestore className="w-4 h-4" />
            {quarantining
              ? 'Quarantining...'
              : `Move Selected to Quarantine (${selectedItemIds.size})`}
          </button>
        </div>
      </div>

      {message && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">
          {message}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          No duplicate file groups detected. Scan your folders and click Scan for Duplicates to verify SHA-256 hashes.
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <div
              key={group.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900/50 text-xs">
                <div className="flex items-center gap-3 font-mono text-slate-700 dark:text-slate-300">
                  <span>SHA-256: {group.sha256_hash.slice(0, 16)}...</span>
                  <span>·</span>
                  <span className="tabular-nums">{group.file_count} copies</span>
                  <span>·</span>
                  <span className="tabular-nums">{formatBytes(group.file_size)} each</span>
                </div>
                <div className="text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
                  Recoverable: {formatBytes(group.recoverable_bytes)}
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {group.items.map((item) => {
                  const isActiveDuplicate = !item.is_primary && item.status === 'active';
                  return (
                    <div
                      key={item.id}
                      className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          disabled={!isActiveDuplicate}
                          checked={selectedItemIds.has(item.id)}
                          onChange={() => toggleItem(item.id)}
                          className="accent-amber-600"
                        />
                        <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                          {item.file_path}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-slate-500 dark:text-slate-400">
                          {item.is_primary
                            ? 'Primary Copy'
                            : item.status === 'quarantined'
                              ? 'Quarantined'
                              : item.status === 'kept'
                                ? 'Marked Keep'
                                : 'Duplicate Copy'}
                        </span>
                        {isActiveDuplicate && (
                          <button
                            type="button"
                            onClick={() => handleKeep(item.id)}
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            Keep
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
