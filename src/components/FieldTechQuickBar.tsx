import React from 'react';
import { Activity, FileText, Printer, Sparkles, ShieldCheck, AlertTriangle, ShieldAlert, Layers } from 'lucide-react';
import { HealthCheckReport } from '@/types/share';
import { useI18n } from '@/i18n/I18nContext';

interface FieldTechQuickBarProps {
  healthReport: HealthCheckReport | null;
  sharedPrinterCount: number;
  printerMode?: 'share' | 'connect' | 'both';
  onOpenQuickStart: () => void;
  onOpenBatchSetup?: () => void;
  onOpenPrinterSharing: () => void;
  onOpenHealthCheck: () => void;
  onOpenSiteReport: () => void;
}

export const FieldTechQuickBar: React.FC<FieldTechQuickBarProps> = ({
  healthReport,
  sharedPrinterCount,
  printerMode = 'both',
  onOpenQuickStart,
  onOpenBatchSetup,
  onOpenPrinterSharing,
  onOpenHealthCheck,
  onOpenSiteReport,
}) => {
  const { tx } = useI18n();
  const printerLabel =
    printerMode === 'share'
      ? tx('프린터 공유 개설', 'Share Printers')
      : printerMode === 'connect'
        ? tx('공유 프린터 연결', 'Connect Printer')
        : tx('프린터 공유·연결', 'Printer Sharing');

  const statusTone = !healthReport
    ? 'text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
    : healthReport.overallStatus === 'critical'
      ? 'text-red-700 dark:text-red-300 border-red-500/40 bg-red-500/10'
      : healthReport.overallStatus === 'warning'
        ? 'text-amber-700 dark:text-amber-300 border-amber-500/40 bg-amber-500/10'
        : 'text-emerald-700 dark:text-emerald-300 border-emerald-500/40 bg-emerald-500/10';

  const StatusIcon = !healthReport
    ? Activity
    : healthReport.overallStatus === 'critical'
      ? ShieldAlert
      : healthReport.overallStatus === 'warning'
        ? AlertTriangle
        : ShieldCheck;

  return (
    <section
      id="field-tech-quick-bar"
      aria-label={tx('현장 기사 빠른 작업 도구', 'Field Technician Quick Tools')}
      className="px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          id="btn-quick-start-wizard"
          type="button"
          onClick={onOpenQuickStart}
          className="ahbi-btn-primary px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{tx('빠른 시작 마법사', 'Quick-Start Wizard')}</span>
        </button>

        {onOpenBatchSetup && (
          <button
            id="btn-open-batch-setup"
            type="button"
            onClick={onOpenBatchSetup}
            className="ahbi-btn-secondary ahbi-btn-icon-pop px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/35 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>{tx('다중 일괄 연결', 'Batch Connect')}</span>
          </button>
        )}

        <button
          id="btn-open-printer-sharing"
          type="button"
          onClick={onOpenPrinterSharing}
          className="ahbi-btn-secondary ahbi-btn-icon-pop px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <Printer className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>{printerLabel}</span>
          {sharedPrinterCount > 0 && (
            <span className="tabular-data text-[11px] font-mono text-slate-500 dark:text-slate-400">
              ({sharedPrinterCount})
            </span>
          )}
        </button>

        <button
          id="btn-open-site-report"
          type="button"
          onClick={onOpenSiteReport}
          className="ahbi-btn-secondary ahbi-btn-icon-pop px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>{tx('결과 리포트 내보내기', 'Export Site Report')}</span>
        </button>
      </div>

      <button
        id="btn-open-health-check"
        type="button"
        onClick={onOpenHealthCheck}
        className={`ahbi-btn-secondary ahbi-btn-icon-pop px-3 py-1.5 text-xs font-semibold rounded-lg border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap tabular-data focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${statusTone}`}
      >
        <StatusIcon className="w-3.5 h-3.5 shrink-0" />
        <span>
          {healthReport
            ? tx(`헬스체크 ${healthReport.score}점`, `Health ${healthReport.score}/100`)
            : tx('헬스체크 실행', 'Run Health Check')}
        </span>
        {healthReport && healthReport.criticalCount > 0 && (
          <span className="text-[11px] font-bold">
            · {tx(`오류 ${healthReport.criticalCount}`, `${healthReport.criticalCount} err`)}
          </span>
        )}
        {healthReport && healthReport.criticalCount === 0 && healthReport.warningCount > 0 && (
          <span className="text-[11px] font-bold">
            · {tx(`주의 ${healthReport.warningCount}`, `${healthReport.warningCount} warn`)}
          </span>
        )}
      </button>
    </section>
  );
};
