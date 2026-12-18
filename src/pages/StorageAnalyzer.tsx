import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatCard } from '../components/StatCard';
import { smartfileApi } from '../services/api';
import { CHART_COLORS, formatBytes, formatShortDate } from '../services/fileService';
import type { StorageAnalysisData } from '../types/smartfile';

export function StorageAnalyzer() {
  const [data, setData] = useState<StorageAnalysisData | null>(null);
  const [activeTab, setActiveTab] = useState<'largest' | 'unmodified' | 'empty'>('largest');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    smartfileApi
      .getStorageAnalysis()
      .then((res) => setData(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to analyze storage'))
      .finally(() => setLoading(false));
  }, []);

  const filteredLargest = useMemo(() => {
    if (!data) return [];
    const base =
      categoryFilter === 'All'
        ? data.largestFiles
        : data.largestFiles.filter((f) => f.category === categoryFilter);
    return [...base].sort((a, b) =>
      sortOrder === 'desc' ? b.size_bytes - a.size_bytes : a.size_bytes - b.size_bytes
    );
  }, [data, categoryFilter, sortOrder]);

  const filteredUnmodified = useMemo(() => {
    if (!data) return [];
    return categoryFilter === 'All'
      ? data.unmodifiedFiles
      : data.unmodifiedFiles.filter((f) => f.category === categoryFilter);
  }, [data, categoryFilter]);

  if (loading) {
    return (
      <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse" />
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-6 text-xs text-rose-700 dark:text-rose-200">
        {error || 'No storage analysis data available.'}
      </div>
    );
  }

  const categories = ['All', ...data.byCategory.map((c) => c.category)];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Scanned Storage"
          value={formatBytes(data.totalScannedBytes)}
          detail={`${data.totalFiles.toLocaleString()} indexed files`}
        />
        <StatCard
          label="Potential Duplicate Storage"
          value={formatBytes(data.potentialDuplicateBytes)}
          tone={data.potentialDuplicateBytes > 0 ? 'warning' : 'default'}
          detail="SHA-256 verified redundant bytes"
        />
        <StatCard
          label="Unmodified Older Files"
          value={data.unmodifiedFiles.length}
          detail="User review recommended · Never auto-deleted"
        />
        <StatCard
          label="Empty Folders"
          value={data.emptyFolders.length}
          detail="Discovered inside scanned directories"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
            Storage Consumed by Category
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Breakdown of scanned bytes across categories
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.byCategory}
                margin={{ top: 8, right: 12, left: 0, bottom: 24 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                <XAxis
                  dataKey="category"
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                  height={50}
                />
                <YAxis
                  tickFormatter={(v) => formatBytes(Number(v))}
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  width={68}
                />
                <Tooltip
                  formatter={(v) => formatBytes(Number(v))}
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
                <Bar dataKey="bytes" name="Storage" radius={[4, 4, 0, 0]}>
                  {data.byCategory.map((entry, idx) => (
                    <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
            Storage Trend Across Scans
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Historical total scanned volume recorded per scan snapshot
          </p>
          {data.trends.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Run at least one scan to record storage history snapshots.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.trends} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(v) => formatShortDate(String(v))}
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                  />
                  <YAxis
                    tickFormatter={(v) => formatBytes(Number(v))}
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                    width={68}
                  />
                  <Tooltip
                    formatter={(v) => formatBytes(Number(v))}
                    labelFormatter={(l) => formatShortDate(String(l))}
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total_bytes"
                    name="Total Bytes"
                    stroke="#2563EB"
                    fill="#2563EB"
                    fillOpacity={0.18}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setActiveTab('largest')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                activeTab === 'largest'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Largest Files ({data.largestFiles.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('unmodified')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                activeTab === 'unmodified'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Not Modified Recently ({data.unmodifiedFiles.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('empty')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                activeTab === 'empty'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Empty Folders ({data.emptyFolders.length})
            </button>
          </div>

          {activeTab !== 'empty' && (
            <div className="flex items-center gap-2 text-xs">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {activeTab === 'largest' && (
                <button
                  type="button"
                  onClick={() => setSortOrder((s) => (s === 'desc' ? 'asc' : 'desc'))}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  Size: {sortOrder === 'desc' ? 'Largest First' : 'Smallest First'}
                </button>
              )}
            </div>
          )}
        </div>

        {activeTab === 'empty' ? (
          data.emptyFolders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No empty folders discovered in the latest scan.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.emptyFolders.map((folder) => (
                <div
                  key={folder.id}
                  className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                >
                  <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                    {folder.path}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">
                    Discovered {formatShortDate(folder.discovered_at)}
                  </span>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50">
                  <th className="py-2.5 px-4 font-medium">File</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium">Location</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                  <th className="py-2.5 px-4 font-medium text-right">Last Modified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(activeTab === 'largest' ? filteredLargest : filteredUnmodified).map((file) => (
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
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {formatBytes(file.size_bytes)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatShortDate(file.modified_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
