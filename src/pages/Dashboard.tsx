import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatCard } from '../components/StatCard';
import { smartfileApi } from '../services/api';
import {
  CHART_COLORS,
  formatBytes,
  formatDateTime,
  statusLabel,
} from '../services/fileService';
import type { DashboardMetrics, NavSection } from '../types/smartfile';

interface DashboardProps {
  mode: 'sandbox' | 'desktop';
  onNavigate: (section: NavSection) => void;
  refreshToken: number;
}

export function Dashboard({ mode, onNavigate, refreshToken }: DashboardProps) {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [runningSample, setRunningSample] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await smartfileApi.getDashboard();
      setMetrics(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshToken]);

  const handleQuickSandboxScan = async () => {
    setRunningSample(true);
    setError(null);
    try {
      const folders = await smartfileApi.selectScanFolders();
      if (folders.length === 0) return;
      await smartfileApi.startScan(folders);
      // Poll briefly until scan finishes
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 250));
        const st = await smartfileApi.getScanStatus();
        if (!st.active) break;
      }
      await smartfileApi.scanDuplicates();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run scan');
    } finally {
      setRunningSample(false);
    }
  };

  if (loading && !metrics) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-6 text-sm text-rose-800 dark:text-rose-200">
        {error}
      </div>
    );
  }

  const hasData = metrics && metrics.totalFilesScanned > 0;

  if (!hasData) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 max-w-3xl">
          <h2 className="text-xl font-display font-semibold text-slate-900 dark:text-slate-100">
            No scanned folders in local SQLite index yet
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {mode === 'desktop'
              ? 'Select one or more Windows folders in Smart Scanner to index metadata, run hybrid classification, detect SHA-256 duplicates, and prepare safe organization.'
              : 'You are viewing SmartFile AI in Browser Preview mode. Local laptop drives cannot be accessed from a hosted browser, so an isolated Sandbox Workspace with real sample files is ready for testing.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('scanner')}
              className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              Open Smart Scanner
            </button>
            {mode === 'sandbox' && (
              <button
                type="button"
                disabled={runningSample}
                onClick={handleQuickSandboxScan}
                className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {runningSample ? 'Scanning Sandbox...' : 'Scan Sample Sandbox Workspace'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const duplicateStatsData = [
    {
      name: 'Unique Files',
      value: Math.max(0, metrics.totalFilesScanned - metrics.duplicateFilesDetected),
    },
    {
      name: 'Extra Duplicates',
      value: metrics.duplicateFilesDetected,
    },
  ];

  const storageChartData = metrics.categoryDistribution.slice(0, 7).map((c) => ({
    category: c.category,
    mb: Math.max(0.01, Math.round((c.bytes / (1024 * 1024)) * 100) / 100),
    bytes: c.bytes,
    count: c.count,
  }));

  const progressChartData = metrics.progressDistribution.map((p) => ({
    status: statusLabel(p.status),
    count: p.count,
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard
          label="Total Files Scanned"
          value={metrics.totalFilesScanned.toLocaleString()}
          detail={
            metrics.latestScan
              ? `Last scan ${formatDateTime(metrics.latestScan.started_at)}`
              : 'Indexed in SQLite'
          }
        />
        <StatCard
          label="Scanned Storage"
          value={formatBytes(metrics.totalStorageBytes)}
          detail={`${metrics.categoryDistribution.length} active categories`}
        />
        <StatCard
          label="Files Organized"
          value={metrics.filesOrganized.toLocaleString()}
          tone="positive"
          detail="Moved safely with undo log"
        />
        <StatCard
          label="Waiting Approval"
          value={metrics.filesWaitingApproval.toLocaleString()}
          tone={metrics.filesWaitingApproval > 0 ? 'warning' : 'default'}
          detail="Ready in File Organizer"
        />
        <StatCard
          label="Duplicates Detected"
          value={metrics.duplicateFilesDetected.toLocaleString()}
          tone={metrics.duplicateFilesDetected > 0 ? 'warning' : 'default'}
          detail={`${metrics.duplicateGroupsCount} SHA-256 groups`}
        />
        <StatCard
          label="Recoverable Space"
          value={formatBytes(metrics.recoverableBytes)}
          tone={metrics.recoverableBytes > 0 ? 'positive' : 'default'}
          detail="Via duplicate quarantine"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                File Distribution by Category
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Scanned file count across classified categories
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('classification')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Review Classification
            </button>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={metrics.categoryDistribution}
                margin={{ top: 8, right: 12, left: -12, bottom: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                <XAxis
                  dataKey="category"
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  interval={0}
                  angle={-22}
                  textAnchor="end"
                  height={50}
                />
                <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
                <Bar dataKey="count" name="Files" radius={[4, 4, 0, 0]}>
                  {metrics.categoryDistribution.map((entry, idx) => (
                    <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Storage Distribution
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Megabytes consumed per primary category
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('storage')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Storage Analyzer
            </button>
          </div>
          <div className="h-64 flex items-center gap-4">
            <div className="w-1/2 h-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={storageChartData}
                    dataKey="bytes"
                    nameKey="category"
                    innerRadius={48}
                    outerRadius={82}
                    paddingAngle={2}
                  >
                    {storageChartData.map((entry, idx) => (
                      <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value) => formatBytes(Number(value))}
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="w-1/2 space-y-2 text-xs">
              {storageChartData.map((item, idx) => (
                <div key={item.category} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 truncate text-slate-700 dark:text-slate-300">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                    />
                    <span className="truncate">{item.category}</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {formatBytes(item.bytes)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                File Organization Progress
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Current workflow state across all indexed files
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('organizer')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Open Organizer
            </button>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={progressChartData}
                margin={{ top: 4, right: 20, left: 24, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#94A3B8' }} allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="status"
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  width={110}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
                <Bar dataKey="count" name="Files" fill="#2563EB" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Duplicate File Statistics
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                SHA-256 content-verified unique vs redundant files
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('duplicates')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Inspect Duplicates
            </button>
          </div>
          <div className="h-56 flex items-center gap-6">
            <div className="w-1/2 h-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={duplicateStatsData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={44}
                    outerRadius={76}
                    paddingAngle={3}
                  >
                    <Cell fill="#2563EB" />
                    <Cell fill="#D97706" />
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="w-1/2 space-y-3 text-xs">
              <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
                <div className="text-slate-500 dark:text-slate-400">Duplicate Groups</div>
                <div className="text-lg font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics.duplicateGroupsCount}
                </div>
              </div>
              <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
                <div className="text-slate-500 dark:text-slate-400">Extra Redundant Copies</div>
                <div className="text-lg font-display font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  {metrics.duplicateFilesDetected}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Potentially Recoverable</div>
                <div className="text-lg font-display font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatBytes(metrics.recoverableBytes)}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Recently Organized Files
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('recent')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              View All
            </button>
          </div>
          {metrics.recentlyOrganized.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              No files have been moved yet. Review suggestions in File Organizer to approve your first batch.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {metrics.recentlyOrganized.map((file) => (
                <div key={file.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {file.name}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 truncate font-mono">
                      {file.organized_path || file.path}
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-slate-500 dark:text-slate-400 tabular-nums">
                    <div>{file.category}</div>
                    <div>{formatBytes(file.size_bytes)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Recent Activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Full History
            </button>
          </div>
          {metrics.recentActivity.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              No file operations recorded yet. Every move, quarantine, and restore is logged here.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {metrics.recentActivity.map((op) => (
                <div key={op.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {op.operation_type.toUpperCase()} · {statusLabel(op.status)}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 truncate font-mono">
                      {op.new_path}
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatDateTime(op.created_at)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
