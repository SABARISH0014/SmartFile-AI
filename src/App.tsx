/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { AIClassification } from './pages/AIClassification';
import { Automation } from './pages/Automation';
import { Dashboard } from './pages/Dashboard';
import { Duplicates } from './pages/Duplicates';
import { History } from './pages/History';
import { Organizer } from './pages/Organizer';
import { RecentFiles } from './pages/RecentFiles';
import { Scanner } from './pages/Scanner';
import { Settings } from './pages/Settings';
import { StorageAnalyzer } from './pages/StorageAnalyzer';
import { smartfileApi } from './services/api';
import type { AppSettings, EnvironmentHealth, NavSection } from './types/smartfile';

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [health, setHealth] = useState<EnvironmentHealth>({
    ok: true,
    mode: smartfileApi.isDesktopEnv() ? 'desktop' : 'sandbox',
    geminiConfigured: false,
    sandboxRoot: null,
    sampleFolders: [],
    platform: 'win32',
  });
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [offlineMode, setOfflineMode] = useState(false);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [refreshToken, setRefreshToken] = useState(0);

  const syncSummaryState = async () => {
    try {
      const [h, d, s] = await Promise.all([
        smartfileApi.getHealth(),
        smartfileApi.getDashboard(),
        smartfileApi.getSettings(),
      ]);
      setHealth(h);
      setPendingApprovalCount(d.filesWaitingApproval);
      setOfflineMode(s.settings.offlineMode);
      setTheme(s.settings.theme);
    } catch {
      // ignore initial transient load issue
    }
  };

  useEffect(() => {
    syncSummaryState();
  }, [refreshToken]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const handleToggleTheme = async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      await smartfileApi.updateSettings({ theme: next });
    } catch {
      // keep local toggle responsive
    }
  };

  const handleSettingsUpdated = (updated: AppSettings) => {
    setTheme(updated.theme);
    setOfflineMode(updated.offlineMode);
    setRefreshToken((n) => n + 1);
  };

  const triggerRefresh = () => setRefreshToken((n) => n + 1);

  return (
    <div className="min-h-screen h-screen flex overflow-hidden bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <Sidebar
        activeSection={activeSection}
        onSelect={setActiveSection}
        mode={health.mode}
        pendingApprovalCount={pendingApprovalCount}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopBar
          activeSection={activeSection}
          mode={health.mode}
          geminiConfigured={health.geminiConfigured}
          offlineMode={offlineMode}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onQuickScan={() => setActiveSection('scanner')}
        />

        <main className="flex-1 overflow-y-auto p-6">
          <div className="max-w-[1400px] mx-auto">
            {activeSection === 'dashboard' && (
              <Dashboard
                mode={health.mode}
                onNavigate={setActiveSection}
                refreshToken={refreshToken}
              />
            )}
            {activeSection === 'scanner' && (
              <Scanner
                mode={health.mode}
                onScanComplete={triggerRefresh}
                onNavigate={setActiveSection}
              />
            )}
            {activeSection === 'organizer' && (
              <Organizer
                mode={health.mode}
                onOrganized={triggerRefresh}
                onNavigate={setActiveSection}
              />
            )}
            {activeSection === 'classification' && (
              <AIClassification
                geminiConfigured={health.geminiConfigured}
                offlineMode={offlineMode}
                onUpdated={triggerRefresh}
              />
            )}
            {activeSection === 'duplicates' && <Duplicates onChanged={triggerRefresh} />}
            {activeSection === 'storage' && <StorageAnalyzer />}
            {activeSection === 'recent' && <RecentFiles />}
            {activeSection === 'automation' && (
              <Automation mode={health.mode} onActivity={triggerRefresh} />
            )}
            {activeSection === 'history' && <History onRestored={triggerRefresh} />}
            {activeSection === 'settings' && (
              <Settings
                mode={health.mode}
                geminiConfigured={health.geminiConfigured}
                onSettingsUpdated={handleSettingsUpdated}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
