import React from 'react';

interface StatCardProps {
  label: string;
  value: string | number;
  detail: string;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
  action?: React.ReactNode;
}

export function StatCard({
  label,
  value,
  detail,
  tone = 'default',
  action,
}: StatCardProps) {
  const toneColor =
    tone === 'positive'
      ? 'text-emerald-600 dark:text-emerald-400'
      : tone === 'warning'
        ? 'text-amber-600 dark:text-amber-400'
        : tone === 'danger'
          ? 'text-rose-600 dark:text-rose-400'
          : 'text-slate-900 dark:text-slate-100';

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</span>
        {action}
      </div>
      <div className={`text-2xl font-display font-semibold tabular-nums tracking-tight ${toneColor}`}>
        {value}
      </div>
      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{detail}</div>
    </div>
  );
}
