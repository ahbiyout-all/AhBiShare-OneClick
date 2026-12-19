import React from 'react';
import { Monitor, HardDrive, Printer, Router } from 'lucide-react';
import {
  PeerCategoryCounts,
  PeerCategorySelection,
  PeerDeviceCategory,
  isAllPeerCategoriesSelected,
} from '@/utils/peerDeviceFilter';
import { useI18n } from '@/i18n/I18nContext';

interface PeerDeviceFilterBarProps {
  idPrefix: string;
  selection: PeerCategorySelection;
  counts: PeerCategoryCounts;
  onToggle: (key: 'all' | PeerDeviceCategory) => void;
}

export const PeerDeviceFilterBar: React.FC<PeerDeviceFilterBarProps> = ({
  idPrefix,
  selection,
  counts,
  onToggle,
}) => {
  const { tx } = useI18n();
  const allActive = isAllPeerCategoriesSelected(selection);

  const chipClass = (active: boolean, tone: 'neutral' | 'pc' | 'nas' | 'printer' | 'other') => {
    if (!active) {
      return 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-800 dark:hover:text-slate-200';
    }
    if (tone === 'nas') {
      return 'border-emerald-500/50 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200';
    }
    if (tone === 'printer') {
      return 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200';
    }
    if (tone === 'other') {
      return 'border-slate-400 dark:border-slate-500 bg-slate-200/80 dark:bg-slate-700 text-slate-900 dark:text-slate-100';
    }
    return 'border-indigo-500/50 bg-indigo-500/15 text-indigo-800 dark:text-indigo-200';
  };

  return (
    <div
      id={`peer-filter-bar-${idPrefix}`}
      role="group"
      aria-label={tx('장비 유형 필터', 'Device type filter')}
      className="flex flex-wrap items-center gap-1.5"
    >
      <button
        id={`peer-filter-${idPrefix}-all`}
        type="button"
        aria-pressed={allActive}
        onClick={() => onToggle('all')}
        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${chipClass(
          allActive,
          'neutral'
        )}`}
      >
        <span>{tx('전체', 'All')}</span>
        <span className="tabular-data opacity-80">{counts.all}</span>
      </button>

      <button
        id={`peer-filter-${idPrefix}-pc`}
        type="button"
        aria-pressed={selection.pc}
        onClick={() => onToggle('pc')}
        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${chipClass(
          selection.pc,
          'pc'
        )}`}
      >
        <Monitor className="w-3 h-3 shrink-0" />
        <span>{tx('컴퓨터', 'PC')}</span>
        <span className="tabular-data opacity-80">{counts.pc}</span>
      </button>

      <button
        id={`peer-filter-${idPrefix}-nas`}
        type="button"
        aria-pressed={selection.nas}
        onClick={() => onToggle('nas')}
        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${chipClass(
          selection.nas,
          'nas'
        )}`}
      >
        <HardDrive className="w-3 h-3 shrink-0" />
        <span>NAS</span>
        <span className="tabular-data opacity-80">{counts.nas}</span>
      </button>

      <button
        id={`peer-filter-${idPrefix}-printer`}
        type="button"
        aria-pressed={selection.printer}
        onClick={() => onToggle('printer')}
        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${chipClass(
          selection.printer,
          'printer'
        )}`}
      >
        <Printer className="w-3 h-3 shrink-0" />
        <span>{tx('프린터', 'Printer')}</span>
        <span className="tabular-data opacity-80">{counts.printer}</span>
      </button>

      {(counts.other > 0 || selection.other) && (
        <button
          id={`peer-filter-${idPrefix}-other`}
          type="button"
          aria-pressed={selection.other}
          onClick={() => onToggle('other')}
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${chipClass(
            selection.other,
            'other'
          )}`}
        >
          <Router className="w-3 h-3 shrink-0" />
          <span>{tx('기타', 'Other')}</span>
          <span className="tabular-data opacity-80">{counts.other}</span>
        </button>
      )}
    </div>
  );
};
