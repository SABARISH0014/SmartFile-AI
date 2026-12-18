import { useEffect, useState } from 'react';
import { FolderPlus, Pause, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import { smartfileApi } from '../services/api';
import { formatBytes, formatDateTime } from '../services/fileService';
import type { NavSection, SandboxFolderInfo, ScanJob, ScannedFile } from '../types/smartfile';

interface ScannerProps {
  mode: 'sandbox' | 'desktop';
  onScanComplete: () => void;
  onNavigate: (section: NavSection) => void;
}

export function Scanner({ mode, onScanComplete, onNavigate }: ScannerProps) {
  const [selectedFolders, setSelectedFolders] = useState<string[]>([]);
  const [sandboxFolders, setSandboxFolders] = useState<SandboxFolderInfo[]>([]);
  const [scanJob, setScanJob] = useState<ScanJob | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [recentScannedFiles, setRecentScannedFiles] = useState<ScannedFile[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadInitial = async () => {
    try {
      const [statusRes, filesRes] = await Promise.all([
        smartfileApi.getScanStatus(),
        smartfileApi.getFiles({ limit: 50 }),
      ]);
      setIsScanning(statusRes.active);
      setScanJob(statusRes.scan);
      setRecentScannedFiles(filesRes.files);

      if (mode === 'sandbox') {
        const sb = await smartfileApi.getSandboxFolders();
        setSandboxFolders(sb.folders);
        if (selectedFolders.length === 0) {
          setSelectedFolders(sb.folders.map((f) => f.path));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load scanner state');
    }
  };

  useEffect(() => {
    loadInitial();
  }, [mode]);

  useEffect(() => {
    if (!isScanning) return;
    const timer = setInterval(async () => {
      try {
        const st = await smartfileApi.getScanStatus();
        setScanJob(st.scan);
        setIsScanning(st.active);
        if (!st.active) {
          const filesRes = await smartfileApi.getFiles({ limit: 100 });
          setRecentScannedFiles(filesRes.files);
          onScanComplete();
        }
      } catch {
        // ignore transient poll error
      }
    }, 350);
    return () => clearInterval(timer);
  }, [isScanning]);

  const handlePickFolders = async () => {
    setError(null);
    try {
      const picked = await smartfileApi.selectScanFolders();
      if (picked.length > 0) {
        setSelectedFolders((prev) => Array.from(new Set([...prev, ...picked])));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Folder selection failed');
    }
  };

  const handleToggleSandboxFolder = (folderPath: string) => {
    setSelectedFolders((prev) =>
      prev.includes(folderPath) ? prev.filter((p) => p !== folderPath) : [...prev, folderPath]
    );
  };

  const handleStartScan = async () => {
    setError(null);
    if (selectedFolders.length === 0) {
      setError('Select at least one folder before starting the scan.');
      return;
    }
    try {
      const res = await smartfileApi.startScan(selectedFolders);
      setScanJob(res.scan);
      setIsScanning(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start scan');
    }
  };

  const handlePause = async () => {
    await smartfileApi.pauseScan();
    const st = await smartfileApi.getScanStatus();
    setScanJob(st.scan);
  };

  const handleResume = async () => {
    await smartfileApi.resumeScan();
    const st = await smartfileApi.getScanStatus();
    setScanJob(st.scan);
  };

  const handleCancel = async () => {
    await smartfileApi.cancelScan();
    const st = await smartfileApi.getScanStatus();
    setScanJob(st.scan);
    setIsScanning(false);
    onScanComplete();
  };

  const handleResetSandbox = async () => {
    setError(null);
    try {
      const res = await smartfileApi.resetSandbox();
      setSelectedFolders(res.sampleFolders);
      setScanJob(null);
      setRecentScannedFiles([]);
      const sb = await smartfileApi.getSandboxFolders();
      setSandboxFolders(sb.folders);
      onScanComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset sandbox');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
              {mode === 'desktop'
                ? 'Select Local Windows Folders'
                : 'Preview Sandbox Sample Folders'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              {mode === 'desktop'
                ? 'SmartFile AI scans only user-selected folders, skips protected system directories, avoids symlinks outside your selection, and ignores its own output directory.'
                : 'Browser preview operates on isolated sample folders inside a temporary sandbox directory. Your actual Windows drive is never accessed from the browser.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {mode === 'desktop' ? (
              <button
                type="button"
                onClick={handlePickFolders}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4" />
                Add Windows Folders
              </button>
            ) : (
              <button
                type="button"
                onClick={handleResetSandbox}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Sandbox Files
              </button>
            )}
          </div>
        </div>

        {mode === 'sandbox' && sandboxFolders.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {sandboxFolders.map((folder) => {
              const checked = selectedFolders.includes(folder.path);
              return (
                <label
                  key={folder.path}
                  className={`rounded-lg border p-3.5 flex items-start gap-3 cursor-pointer transition-colors ${
                    checked
                      ? 'border-blue-600 bg-blue-600/5 dark:bg-blue-500/10'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleToggleSandboxFolder(folder.path)}
                    className="mt-0.5 accent-blue-600"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {folder.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {folder.itemCount} items · Sandbox sample
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}

        {selectedFolders.length > 0 && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
            {selectedFolders.map((folder) => (
              <div
                key={folder}
                className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
              >
                <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                  {folder}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedFolders((prev) => prev.filter((p) => p !== folder))}
                  className="text-slate-400 hover:text-rose-500 p-1 cursor-pointer shrink-0"
                  title="Remove folder from queue"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            {!isScanning ? (
              <button
                type="button"
                onClick={handleStartScan}
                disabled={selectedFolders.length === 0}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Start Recursive Scan
              </button>
            ) : (
              <>
                {scanJob?.status === 'paused' ? (
                  <button
                    type="button"
                    onClick={handleResume}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Resume
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePause}
                    className="px-4 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCancel}
                  className="px-4 py-2 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5" />
                  Cancel
                </button>
              </>
            )}
          </div>

          {scanJob && (
            <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap items-center gap-3">
              <span>Status: {scanJob.status}</span>
              <span>·</span>
              <span>{scanJob.total_files.toLocaleString()} files indexed</span>
              <span>·</span>
              <span>{formatBytes(scanJob.total_bytes)}</span>
              {scanJob.inaccessible_count > 0 && (
                <>
                  <span>·</span>
                  <span className="text-amber-600 dark:text-amber-400">
                    {scanJob.inaccessible_count} inaccessible skipped
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {scanJob && isScanning && scanJob.current_path && (
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-lg">
            Scanning: {scanJob.current_path}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Indexed Files ({recentScannedFiles.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Metadata, Layer 1 category, and modification timestamps stored in SQLite
            </p>
          </div>
          {recentScannedFiles.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('classification')}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                Run AI Classification
              </button>
              <button
                type="button"
                onClick={() => onNavigate('organizer')}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
              >
                Preview Organization
              </button>
            </div>
          )}
        </div>

        {recentScannedFiles.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No files scanned yet. Select folders above and click Start Recursive Scan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50">
                  <th className="py-2.5 px-4 font-medium">File Name</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium">Location</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                  <th className="py-2.5 px-4 font-medium text-right">Modified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {recentScannedFiles.map((file) => (
                  <tr
                    key={file.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {file.name}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {file.category}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400 max-w-md truncate">
                      {file.path}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatBytes(file.size_bytes)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(file.modified_at)}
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
