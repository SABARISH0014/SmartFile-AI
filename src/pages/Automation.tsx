import { useEffect, useState } from 'react';
import { FilePlus2, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { smartfileApi } from '../services/api';
import { formatDateTime } from '../services/fileService';
import type { AppSettings, MonitorEvent, MonitoringRule } from '../types/smartfile';

interface AutomationProps {
  mode: 'sandbox' | 'desktop';
  onActivity: () => void;
}

export function Automation({ mode, onActivity }: AutomationProps) {
  const [status, setStatus] = useState<{
    running: boolean;
    paused: boolean;
    watchedFolders: string[];
  }>({ running: false, paused: false, watchedFolders: [] });
  const [rules, setRules] = useState<MonitoringRule[]>([]);
  const [events, setEvents] = useState<MonitorEvent[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [newFolder, setNewFolder] = useState('');
  const [newAutoOrganize, setNewAutoOrganize] = useState(false);
  const [sandboxDropName, setSandboxDropName] = useState('Lecture_AI_Agents.txt');
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const load = async () => {
    try {
      const [st, r, ev, s] = await Promise.all([
        smartfileApi.getMonitorStatus(),
        smartfileApi.getMonitorRules(),
        smartfileApi.getMonitorEvents(60),
        smartfileApi.getSettings(),
      ]);
      setStatus(st);
      setRules(r.rules);
      setEvents(ev.events);
      setSettings(s.settings);
      if (mode === 'sandbox' && !newFolder && r.rules.length > 0) {
        setNewFolder(r.rules[0].folder_path);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load automation state');
    }
  };

  useEffect(() => {
    load();
    const interval = setInterval(() => {
      smartfileApi.getMonitorEvents(60).then((ev) => setEvents(ev.events)).catch(() => {});
      smartfileApi.getMonitorStatus().then((st) => setStatus(st)).catch(() => {});
    }, 2500);
    return () => clearInterval(interval);
  }, []);

  const handleToggleGlobalAuto = async () => {
    if (!settings) return;
    setError(null);
    try {
      const next = await smartfileApi.updateSettings({
        autoOrganizeEnabled: !settings.autoOrganizeEnabled,
        monitoringEnabled: !settings.autoOrganizeEnabled ? true : settings.monitoringEnabled,
      });
      setSettings(next.settings);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update automation setting');
    }
  };

  const handlePauseResume = async () => {
    setError(null);
    try {
      const next = status.running
        ? await smartfileApi.pauseMonitor()
        : await smartfileApi.resumeMonitor();
      setStatus(next);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Monitor control failed');
    }
  };

  const handlePickMonitorFolder = async () => {
    if (mode === 'desktop') {
      const picked = await smartfileApi.selectDestinationFolder();
      if (picked) setNewFolder(picked);
    } else {
      const sb = await smartfileApi.getSandboxFolders();
      if (sb.folders.length > 0) {
        setNewFolder(sb.folders[0].path);
      }
    }
  };

  const handleAddRule = async () => {
    if (!newFolder.trim()) return;
    setError(null);
    try {
      await smartfileApi.upsertMonitorRule({
        folderPath: newFolder.trim(),
        enabled: true,
        autoOrganize: newAutoOrganize,
        ignoreTempFiles: true,
        stabilityDelayMs: 1200,
      });
      setBanner('Monitoring rule saved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save rule');
    }
  };

  const handleToggleRule = async (rule: MonitoringRule, field: 'enabled' | 'auto_organize') => {
    await smartfileApi.upsertMonitorRule({
      id: rule.id,
      folderPath: rule.folder_path,
      enabled: field === 'enabled' ? rule.enabled !== 1 : rule.enabled === 1,
      autoOrganize: field === 'auto_organize' ? rule.auto_organize !== 1 : rule.auto_organize === 1,
      ignoreTempFiles: rule.ignore_temp_files === 1,
      stabilityDelayMs: rule.stability_delay_ms,
    });
    await load();
  };

  const handleDeleteRule = async (id: string) => {
    await smartfileApi.deleteMonitorRule(id);
    await load();
  };

  const handleDropSandboxTestFile = async () => {
    if (rules.length === 0) return;
    setError(null);
    try {
      const res = await smartfileApi.simulateSandboxFile({
        folderPath: rules[0].folder_path,
        fileName: sandboxDropName || `Dropped_${Date.now().toString().slice(-4)}.txt`,
      });
      setBanner(`Created sample file at ${res.createdPath}. Watcher will log event shortly.`);
      setTimeout(() => {
        load();
        onActivity();
      }, 1600);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create test file');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            Folder Monitoring & Automatic Organization
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Monitors only user-selected folders, waits for downloads/copies to finish writing, ignores incomplete temporary extensions (.crdownload, .part, .tmp), and never overwrites or deletes files.
          </p>
          <div className="text-xs text-slate-500 dark:text-slate-400 pt-1 tabular-nums">
            Watcher state: {status.running ? 'Active' : status.paused ? 'Paused' : 'Idle'} ·{' '}
            {status.watchedFolders.length} active folder(s)
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleToggleGlobalAuto}
            className={`px-3.5 py-2 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
              settings?.autoOrganizeEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            Auto-Organize: {settings?.autoOrganizeEnabled ? 'Enabled' : 'Manual Approval (Default)'}
          </button>

          <button
            type="button"
            onClick={handlePauseResume}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {status.running ? (
              <>
                <Pause className="w-3.5 h-3.5" /> Pause Monitoring
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" /> Start / Resume Monitoring
              </>
            )}
          </button>
        </div>
      </div>

      {banner && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">
          {banner}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[260px]">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Add Folder to Monitor
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newFolder}
                onChange={(e) => setNewFolder(e.target.value)}
                placeholder={
                  mode === 'desktop' ? 'C:\\Users\\Name\\Downloads' : 'Sandbox folder path'
                }
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handlePickMonitorFolder}
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap"
              >
                {mode === 'desktop' ? 'Browse' : 'Use Sandbox Folder'}
              </button>
            </div>
          </div>

          <label className="h-9 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={newAutoOrganize}
              onChange={(e) => setNewAutoOrganize(e.target.checked)}
              className="accent-blue-600"
            />
            Auto-organize new files in this folder
          </label>

          <button
            type="button"
            onClick={handleAddRule}
            className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Rule
          </button>
        </div>

        {rules.length > 0 && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono text-slate-900 dark:text-slate-100 truncate">
                    {rule.folder_path}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Stability wait: {rule.stability_delay_ms} ms · Last event:{' '}
                    {formatDateTime(rule.last_event_at)}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleRule(rule, 'enabled')}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${
                      rule.enabled === 1
                        ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {rule.enabled === 1 ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleRule(rule, 'auto_organize')}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${
                      rule.auto_organize === 1
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {rule.auto_organize === 1 ? 'Auto-Move On' : 'Detect Only'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRule(rule.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                    title="Delete monitoring rule"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {mode === 'sandbox' && rules.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3 text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              Test live watcher in Sandbox:
            </span>
            <input
              type="text"
              value={sandboxDropName}
              onChange={(e) => setSandboxDropName(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleDropSandboxTestFile}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              Create Sample File in Watched Folder
            </button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
            Monitoring Event Log ({events.length})
          </h3>
        </div>
        {events.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No filesystem events logged yet. Start monitoring to capture newly created or modified files.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {ev.event_type} · {ev.detail}
                  </div>
                  <div className="font-mono text-slate-500 dark:text-slate-400 truncate">
                    {ev.file_path}
                  </div>
                </div>
                <div className="text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  {formatDateTime(ev.created_at)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
