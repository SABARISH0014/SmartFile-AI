import { Moon, Sun } from 'lucide-react';
import type { NavSection } from '../types/smartfile';
import { NAV_ITEMS } from './Sidebar';

interface TopBarProps {
  activeSection: NavSection;
  mode: 'sandbox' | 'desktop';
  geminiConfigured: boolean;
  offlineMode: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onQuickScan: () => void;
}

export function TopBar({
  activeSection,
  mode,
  geminiConfigured,
  offlineMode,
  theme,
  onToggleTheme,
  onQuickScan,
}: TopBarProps) {
  const current = NAV_ITEMS.find((n) => n.id === activeSection);

  return (
    <header className="h-14 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1521] px-6 flex items-center justify-between gap-8">
      <div className="flex items-center gap-2 text-sm min-w-0">
        <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
          SmartFile AI
        </span>
        <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
          /
        </span>
        <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
          {current?.label ?? 'Dashboard'}
        </h1>
      </div>

      <div className="hidden md:flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
        <span>{mode === 'desktop' ? 'Local Windows Filesystem' : 'Preview Sandbox Sample Files'}</span>
        <span aria-hidden="true">·</span>
        <span>
          {offlineMode
            ? 'Rule Engine Only (Offline)'
            : geminiConfigured
              ? 'Hybrid Rule + Gemini Flash'
              : 'Rule Engine (Gemini Key Unset)'}
        </span>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
          className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onQuickScan}
          className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          Open Scanner
        </button>
      </div>
    </header>
  );
}
