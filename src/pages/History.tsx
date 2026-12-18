import { useEffect, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { smartfileApi } from '../services/api';
import { formatBytes, formatDateTime, statusLabel } from '../services/fileService';
import type { OperationLog } from '../types/smartfile';

interface HistoryProps {
  onRestored: () => void;
}

export function History({ onRestored }: HistoryProps) {
  const [operations, setOperations] = useState<OperationLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await smartfileApi.getOperations(300);
      setOperations(res.operations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load operation history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const undoableBatches = useMemo(() => {
    const map = new Map<string, { count: number; createdAt: string }>();
    for (const op of operations) {
      if (op.status === 'completed' && op.operation_type !== 'restore') {
        const cur = map.get(op.batch_id) ?? { count: 0, createdAt: op.created_at };
        cur.count += 1;
        map.set(op.batch_id, cur);
      }
    }
    return Array.from(map.entries());
  }, [operations]);

  const handleUndoOp = async (id: string) => {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      const res = await smartfileApi.undoOperation(id);
      if (res.failedCount > 0) {
        setError(res.failures[0]?.error || 'Undo failed');
      } else {
        setMessage('File physically restored to its original location.');
      }
      await load();
      onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Undo failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleUndoBatch = async (batchId: string) => {
    setBusyId(batchId);
    setError(null);
    setMessage(null);
    try {
      const res = await smartfileApi.undoBatch(batchId);
      setMessage(
        `Batch restore finished: ${res.restoredCount} restored, ${res.failedCount} failed.`
      );
      if (res.failures.length > 0) {
        setError(res.failures[0].error);
      }
      await load();
      onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch undo failed');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {undoableBatches.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
            Active Organization Batches (Full Batch Undo)
          </h2>
          <div className="flex flex-wrap gap-3">
            {undoableBatches.map(([batchId, info]) => (
              <div
                key={batchId}
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2.5 flex items-center gap-4 text-xs"
              >
                <div>
                  <div className="font-mono text-slate-800 dark:text-slate-200">
                    Batch {batchId.slice(0, 8)}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                    {info.count} operation(s) · {formatDateTime(info.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId === batchId}
                  onClick={() => handleUndoBatch(batchId)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Undo Batch
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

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

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Complete SQLite Audit Trail ({operations.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Operations are marked Restored only after physical filesystem restoration succeeds.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading audit trail...</div>
        ) : operations.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No file operations recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50">
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Original Location</th>
                  <th className="py-2.5 px-4 font-medium">New Location</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                  <th className="py-2.5 px-4 font-medium text-right">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {operations.map((op) => {
                  const canUndo =
                    op.status === 'completed' && op.operation_type !== 'restore';
                  return (
                    <tr
                      key={op.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap uppercase">
                        {op.operation_type}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {statusLabel(op.status)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400 max-w-xs truncate">
                        {op.original_path}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-300 max-w-xs truncate">
                        {op.new_path}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatBytes(op.file_size)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(op.created_at)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {canUndo ? (
                          <button
                            type="button"
                            disabled={busyId === op.id}
                            onClick={() => handleUndoOp(op.id)}
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Undo
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
