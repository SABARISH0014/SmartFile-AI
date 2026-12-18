import React from 'react';
import {
  Activity,
  BrainCircuit,
  Clock,
  CopyCheck,
  FolderKanban,
  FolderSearch,
  HardDrive,
  History,
  LayoutDashboard,
  Settings,
} from 'lucide-react';
import type { NavSection } from '../types/smartfile';

export interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'scanner', label: 'Smart Scanner', icon: FolderSearch },
  { id: 'organizer', label: 'File Organizer', icon: FolderKanban },
  { id: 'classification', label: 'AI Classification', icon: BrainCircuit },
  { id: 'duplicates', label: 'Duplicate Finder', icon: CopyCheck },
  { id: 'storage', label: 'Storage Analyzer', icon: HardDrive },
  { id: 'recent', label: 'Recent Files', icon: Clock },
  { id: 'automation', label: 'Automation', icon: Activity },
  { id: 'history', label: 'Organization History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  mode: 'sandbox' | 'desktop';
  pendingApprovalCount: number;
}

export function Sidebar({
  activeSection,
  onSelect,
  mode,
  pendingApprovalCount,
}: SidebarProps) {
  return (
    <aside className="w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1521] flex flex-col justify-between select-none">
      <div>
        <div className="h-14 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800">
          <div className="w-7 h-7 rounded-md bg-blue-600 flex items-center justify-center text-white font-display font-bold text-sm shrink-0">
            SF
          </div>
          <span className="font-display font-semibold text-base tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            SmartFile AI
          </span>
        </div>

        <nav className="p-3 space-y-0.5" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'organizer' && pendingApprovalCount > 0 && (
                  <span
                    className={`text-xs tabular-nums font-mono ${
                      isActive ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {pendingApprovalCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
        <div className="font-medium text-slate-700 dark:text-slate-300">
          {mode === 'desktop' ? 'Windows Desktop Service' : 'Browser Preview Sandbox'}
        </div>
        <div className="leading-relaxed">
          {mode === 'desktop'
            ? 'Local Electron IPC · SQLite storage'
            : 'Isolated sample workspace · Local files untouched'}
        </div>
      </div>
    </aside>
  );
}
