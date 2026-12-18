import { useEffect, useState } from 'react';
import { Cpu, Plus, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { smartfileApi } from '../services/api';
import type {
  AppSettings,
  CategoryItem,
  RuntimeInfo,
  UpdateCheckResult,
} from '../types/smartfile';

interface SettingsProps {
  mode: 'sandbox' | 'desktop';
  geminiConfigured: boolean;
  onSettingsUpdated: (settings: AppSettings) => void;
}

export function Settings({ mode, geminiConfigured, onSettingsUpdated }: SettingsProps) {
  const [activeTab, setActiveTab] = useState<'general' | 'categories' | 'about'>('general');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const [excludedFoldersText, setExcludedFoldersText] = useState('');
  const [excludedExtText, setExcludedExtText] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newCatFolder, setNewCatFolder] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      smartfileApi.getSettings(),
      smartfileApi.getCategories(),
      smartfileApi.getRuntimeInfo(),
    ])
      .then(([sRes, cRes, rRes]) => {
        setSettings(sRes.settings);
        setExcludedFoldersText(sRes.settings.excludedFolders.join(', '));
        setExcludedExtText(sRes.settings.excludedExtensions.join(', '));
        setCategories(cRes.categories);
        setRuntime(rRes.runtime);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load settings'));
  }, []);

  const handleSaveSettings = async () => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const payload: AppSettings = {
        ...settings,
        excludedFolders: excludedFoldersText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        excludedExtensions: excludedExtText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const res = await smartfileApi.updateSettings(payload);
      setSettings(res.settings);
      onSettingsUpdated(res.settings);
      setMessage('Settings persisted to SQLite.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateCategory = async (cat: CategoryItem, folderName: string) => {
    try {
      const res = await smartfileApi.updateCategory(cat.id, { folder_name: folderName });
      setCategories((prev) => prev.map((c) => (c.id === cat.id ? res.category : c)));
      setMessage(`Updated folder mapping for ${cat.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update category');
    }
  };

  const handleAddCustomCategory = async () => {
    if (!newCatName.trim()) return;
    setError(null);
    try {
      const res = await smartfileApi.addCategory({
        name: newCatName.trim(),
        folder_name: newCatFolder.trim() || newCatName.trim(),
        description: 'User-defined organization category',
      });
      setCategories((prev) => [...prev, res.category]);
      setNewCatName('');
      setNewCatFolder('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add custom category');
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    try {
      const res = await smartfileApi.checkForUpdates();
      setUpdateCheck(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update check failed');
    } finally {
      setCheckingUpdates(false);
    }
  };

  if (!settings) {
    return (
      <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse" />
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
              activeTab === 'general'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            General & Rules
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
              activeTab === 'categories'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Categories ({categories.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('about')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
              activeTab === 'about'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            About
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

      {activeTab === 'general' && (
        <>
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                Appearance & Organization Paths
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveSettings}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Settings'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Theme
                </label>
                <select
                  value={settings.theme}
                  onChange={(e) =>
                    setSettings({ ...settings, theme: e.target.value as 'dark' | 'light' })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="dark">Dark (Default Desktop)</option>
                  <option value="light">Light</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Default Organization Strategy
                </label>
                <select
                  value={settings.organizeStrategy}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      organizeStrategy: e.target.value as AppSettings['organizeStrategy'],
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="ai_subject">AI Subject & Suggested Folder</option>
                  <option value="category">Category Only</option>
                  <option value="project">Project Group</option>
                  <option value="date">Date (Year / Month)</option>
                  <option value="extension">File Extension</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Default Organization Destination
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={settings.defaultDestination}
                    onChange={(e) =>
                      setSettings({ ...settings, defaultDestination: e.target.value })
                    }
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-slate-900 dark:text-slate-100"
                  />
                  {mode === 'desktop' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const picked = await smartfileApi.selectDestinationFolder(
                          settings.defaultDestination
                        );
                        if (picked) setSettings({ ...settings, defaultDestination: picked });
                      }}
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Browse
                    </button>
                  )}
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Duplicate Quarantine Folder
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={settings.quarantineFolder}
                    onChange={(e) => setSettings({ ...settings, quarantineFolder: e.target.value })}
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-slate-900 dark:text-slate-100"
                  />
                  {mode === 'desktop' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const picked = await smartfileApi.selectDestinationFolder(
                          settings.quarantineFolder
                        );
                        if (picked) setSettings({ ...settings, quarantineFolder: picked });
                      }}
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Browse
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
            <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
              AI Classification & Privacy Controls
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Gemini Flash credentials are managed securely in the server runtime environment (
              {geminiConfigured
                ? 'Gemini service connected'
                : 'Gemini key not configured — using Layer 1 rules'}
              ). Only minimal extracted text snippets are sent when Layer 2 AI is enabled.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="flex items-center gap-2.5 text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.aiEnabled}
                  onChange={(e) => setSettings({ ...settings, aiEnabled: e.target.checked })}
                  className="accent-blue-600"
                />
                Enable Gemini Flash Layer 2 Classification
              </label>

              <label className="flex items-center gap-2.5 text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.offlineMode}
                  onChange={(e) => setSettings({ ...settings, offlineMode: e.target.checked })}
                  className="accent-blue-600"
                />
                Offline Mode (Use Layer 1 Rules Only)
              </label>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Max File Size for AI Text Extraction (MB)
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={settings.maxAiFileSizeMb}
                  onChange={(e) =>
                    setSettings({ ...settings, maxAiFileSizeMb: Number(e.target.value) || 25 })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  AI Batch Size (Files per Request)
                </label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={settings.aiBatchSize}
                  onChange={(e) =>
                    setSettings({ ...settings, aiBatchSize: Number(e.target.value) || 8 })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
            <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
              Scanner Exclusions, Storage & History
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Excluded Folder Names (comma-separated)
                </label>
                <input
                  type="text"
                  value={excludedFoldersText}
                  onChange={(e) => setExcludedFoldersText(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Excluded File Extensions (comma-separated)
                </label>
                <input
                  type="text"
                  value={excludedExtText}
                  onChange={(e) => setExcludedExtText(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Unmodified File Review Threshold (Days)
                </label>
                <input
                  type="number"
                  min={7}
                  max={1825}
                  value={settings.staleThresholdDays}
                  onChange={(e) =>
                    setSettings({ ...settings, staleThresholdDays: Number(e.target.value) || 90 })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Audit History Retention (Days)
                </label>
                <input
                  type="number"
                  min={30}
                  max={3650}
                  value={settings.historyRetentionDays}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      historyRetentionDays: Number(e.target.value) || 365,
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </section>
        </>
      )}

      {activeTab === 'categories' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            Customize Category Folder Names
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {categories.map((cat) => (
              <CategoryEditor key={cat.id} category={cat} onSave={handleUpdateCategory} />
            ))}
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="Custom category name"
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={newCatFolder}
              onChange={(e) => setNewCatFolder(e.target.value)}
              placeholder="Target folder name"
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleAddCustomCategory}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Category
            </button>
          </div>
        </section>
      )}

      {activeTab === 'about' && runtime && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                    {runtime.appName} · System & Architecture Info
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Runtime hardware detection for native Windows ARM64 and x64 builds
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={checkingUpdates}
                onClick={handleCheckUpdates}
                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdates ? 'animate-spin' : ''}`} />
                {checkingUpdates ? 'Checking...' : 'Check for Updates'}
              </button>
            </div>

            {updateCheck && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                {updateCheck.message}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500 dark:text-slate-400">Windows / OS Version</div>
                <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                  {runtime.windowsVersion}
                </div>
              </div>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500 dark:text-slate-400">CPU Architecture</div>
                <div className="mt-1 font-mono font-medium text-slate-900 dark:text-slate-100 uppercase">
                  {runtime.hostArchitecture}
                  {runtime.isEmulated ? ' (Emulating x64 build)' : ' (Native)'}
                </div>
              </div>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500 dark:text-slate-400">Application Version</div>
                <div className="mt-1 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                  v{runtime.appVersion}
                </div>
              </div>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500 dark:text-slate-400">
                  Application Build Architecture
                </div>
                <div className="mt-1 font-mono font-medium text-slate-900 dark:text-slate-100 uppercase">
                  {runtime.buildArchitecture} · Channel {runtime.updateChannel}
                </div>
              </div>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 sm:col-span-2 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Detected Processor & RAM</div>
                  <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                    {runtime.cpuModel}
                  </div>
                </div>
                <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {runtime.cpuCores} Cores · {runtime.totalMemoryGb} GB RAM · Node{' '}
                  {runtime.nodeVersion}
                  {runtime.electronVersion ? ` · Electron ${runtime.electronVersion}` : ''}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Native ARM64 & x64 Dependency Compatibility
              </h3>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {runtime.nativeDependencies.map((dep) => (
                <div
                  key={dep.name}
                  className="px-6 py-3 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">{dep.name}</div>
                    <div className="text-slate-500 dark:text-slate-400">{dep.mechanism}</div>
                  </div>
                  <div className="font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    ARM64: {dep.arm64Status} · x64: {dep.x64Status}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function CategoryEditor({
  category,
  onSave,
}: {
  category: CategoryItem;
  onSave: (cat: CategoryItem, folderName: string) => void;
}) {
  const [folderName, setFolderName] = useState(category.folder_name);
  const dirty = folderName !== category.folder_name;

  return (
    <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
      <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
        {category.name}
      </span>
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={folderName}
          onChange={(e) => setFolderName(e.target.value)}
          className="h-7 px-2 w-36 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-slate-800 dark:text-slate-200"
        />
        {dirty && (
          <button
            type="button"
            onClick={() => onSave(category, folderName)}
            className="h-7 px-2 rounded bg-blue-600 text-white cursor-pointer"
          >
            Save
          </button>
        )}
      </div>
    </div>
  );
}
