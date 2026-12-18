import { useEffect, useMemo, useState } from 'react';
import { Check, FolderInput, RefreshCw, SkipForward } from 'lucide-react';
import { smartfileApi } from '../services/api';
import { formatBytes } from '../services/fileService';
import type { NavSection, OrganizationPlanItem, OrganizeStrategy } from '../types/smartfile';

interface OrganizerProps {
  mode: 'sandbox' | 'desktop';
  onOrganized: () => void;
  onNavigate: (section: NavSection) => void;
}

const STRATEGIES: Array<{ id: OrganizeStrategy; label: string }> = [
  { id: 'ai_subject', label: 'AI Subject & Folder' },
  { id: 'category', label: 'Category Only' },
  { id: 'project', label: 'Project Group' },
  { id: 'date', label: 'Year / Month' },
  { id: 'extension', label: 'File Extension' },
];

export function Organizer({ mode, onOrganized, onNavigate }: OrganizerProps) {
  const [destinationRoot, setDestinationRoot] = useState('');
  const [strategy, setStrategy] = useState<OrganizeStrategy>('ai_subject');
  const [planItems, setPlanItems] = useState<OrganizationPlanItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkFolder, setBulkFolder] = useState('');
  const [loading, setLoading] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPreview = async (nextDest?: string, nextStrategy?: OrganizeStrategy) => {
    setLoading(true);
    setError(null);
    try {
      const plan = await smartfileApi.previewOrganization({
        destinationRoot: nextDest || destinationRoot || undefined,
        strategy: nextStrategy || strategy,
      });
      setDestinationRoot(plan.destinationRoot);
      setPlanItems(plan.items);
      setSelectedIds(new Set(plan.items.filter((i) => !i.skip).map((i) => i.fileId)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to build organization plan');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    smartfileApi
      .getSettings()
      .then((res) => {
        setDestinationRoot(res.settings.defaultDestination);
        setStrategy(res.settings.organizeStrategy);
        return loadPreview(res.settings.defaultDestination, res.settings.organizeStrategy);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load settings');
        setLoading(false);
      });
  }, []);

  const handlePickDestination = async () => {
    if (mode === 'desktop') {
      const picked = await smartfileApi.selectDestinationFolder(destinationRoot);
      if (picked) {
        setDestinationRoot(picked);
        await loadPreview(picked, strategy);
      }
    }
  };

  const handleEditItem = (
    fileId: string,
    patch: Partial<Pick<OrganizationPlanItem, 'relativeFolder' | 'fileName' | 'skip'>>
  ) => {
    setPlanItems((prev) =>
      prev.map((item) => (item.fileId === fileId ? { ...item, ...patch } : item))
    );
  };

  const toggleSelect = (fileId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  };

  const selectedItems = useMemo(
    () => planItems.filter((item) => selectedIds.has(item.fileId) && !item.skip),
    [planItems, selectedIds]
  );

  const applyBulkFolder = () => {
    const folder = bulkFolder.trim();
    if (!folder || selectedItems.length === 0) return;
    setPlanItems((prev) =>
      prev.map((item) =>
        selectedIds.has(item.fileId) && !item.skip ? { ...item, relativeFolder: folder } : item
      )
    );
  };

  const folderTreeSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of selectedItems) {
      const folder = item.relativeFolder || item.category;
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [selectedItems]);

  const handleExecute = async () => {
    setExecuting(true);
    setError(null);
    setResultBanner(null);
    try {
      const res = await smartfileApi.executeOrganization({
        destinationRoot,
        items: planItems.map((i) => ({
          ...i,
          skip: i.skip || !selectedIds.has(i.fileId),
        })),
      });
      setShowConfirm(false);
      setResultBanner(
        `Organized ${res.movedCount} file(s) safely (Batch ${res.batchId.slice(0, 8)}). Skipped ${res.skippedCount}, failed ${res.failedCount}.`
      );
      await loadPreview(destinationRoot, strategy);
      onOrganized();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed');
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex-1 min-w-[260px]">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Destination Directory
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={destinationRoot}
                onChange={(e) => setDestinationRoot(e.target.value)}
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {mode === 'desktop' && (
                <button
                  type="button"
                  onClick={handlePickDestination}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FolderInput className="w-3.5 h-3.5" />
                  Browse
                </button>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Choose a regular folder; drive roots and protected system or app folders are blocked.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Organization Strategy
            </label>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              {STRATEGIES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setStrategy(st.id);
                    loadPreview(destinationRoot, st.id);
                  }}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    strategy === st.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadPreview()}
              className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Plan
            </button>
            <button
              type="button"
              disabled={selectedItems.length === 0 || executing}
              onClick={() => setShowConfirm(true)}
              className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              Approve & Organize ({selectedItems.length})
            </button>
          </div>
        </div>

        {resultBanner && (
          <div className="rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-4">
            <span>{resultBanner}</span>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="font-medium underline cursor-pointer whitespace-nowrap"
            >
              View in History / Undo
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
            {error}
          </div>
        )}
      </div>

      {showConfirm && (
        <div className="rounded-xl border border-blue-500/40 bg-blue-50/70 dark:bg-blue-950/20 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Confirm Manual Organization Batch
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {selectedItems.length} file(s) will be moved into {folderTreeSummary.length} folder(s) under{' '}
                <span className="font-mono">{destinationRoot}</span>. Existing files are never overwritten, and every move can be undone.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executing}
                onClick={handleExecute}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {executing ? 'Moving Files...' : 'Confirm & Move Files'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs">
            {folderTreeSummary.map(([folder, count]) => (
              <div
                key={folder}
                className="px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
              >
                <span className="font-mono truncate text-slate-700 dark:text-slate-300">
                  {folder}
                </span>
                <span className="tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {count} file{count === 1 ? '' : 's'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="bulk-destination-folder" className="text-slate-500 dark:text-slate-400">
              Move selected files to subfolder:
            </label>
            <input
              id="bulk-destination-folder"
              type="text"
              value={bulkFolder}
              onChange={(e) => setBulkFolder(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyBulkFolder();
              }}
              placeholder="e.g. Project X/Invoices"
              className="h-8 w-48 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent font-mono text-slate-700 dark:text-slate-300 focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              disabled={!bulkFolder.trim() || selectedItems.length === 0}
              onClick={applyBulkFolder}
              className="h-8 px-3 rounded border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 disabled:opacity-50 cursor-pointer"
            >
              Apply to selected ({selectedItems.length})
            </button>
            <span className="text-slate-500 dark:text-slate-400">
              Inline edits remain available. Conflicting filenames get unique suffixes.
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() =>
                setSelectedIds(new Set(planItems.filter((i) => !i.skip).map((i) => i.fileId)))
              }
              className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-slate-500 hover:underline cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Building organization preview...</div>
        ) : planItems.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No pending files waiting for organization
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Scan folders in Smart Scanner or review already organized batches in Organization History.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('scanner')}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium cursor-pointer"
            >
              Go to Smart Scanner
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50">
                  <th className="py-2.5 px-4 w-10">Use</th>
                  <th className="py-2.5 px-4 font-medium">File Name (Editable)</th>
                  <th className="py-2.5 px-4 font-medium">Suggested Destination Subfolder</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                  <th className="py-2.5 px-4 font-medium text-right">Skip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {planItems.map((item) => (
                  <tr
                    key={item.fileId}
                    className={`${
                      item.skip ? 'opacity-50' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    } transition-colors`}
                  >
                    <td className="py-2.5 px-4">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(item.fileId) && !item.skip}
                        disabled={item.skip}
                        onChange={() => toggleSelect(item.fileId)}
                        className="accent-blue-600"
                      />
                    </td>
                    <td className="py-2 px-4 min-w-[200px]">
                      <input
                        type="text"
                        value={item.fileName}
                        onChange={(e) => handleEditItem(item.fileId, { fileName: e.target.value })}
                        className="w-full px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:border-blue-500"
                      />
                      {item.hasConflict && (
                        <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                          Name collision detected · Auto-suffixed safely
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-4 min-w-[240px]">
                      <input
                        type="text"
                        value={item.relativeFolder}
                        onChange={(e) =>
                          handleEditItem(item.fileId, { relativeFolder: e.target.value })
                        }
                        className="w-full px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent font-mono text-slate-700 dark:text-slate-300 focus:outline-none focus:border-blue-500"
                      />
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {item.category} · {item.classificationSource}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatBytes(item.sizeBytes)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleEditItem(item.fileId, { skip: !item.skip })}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <SkipForward className="w-3 h-3" />
                        {item.skip ? 'Unskip' : 'Skip'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
