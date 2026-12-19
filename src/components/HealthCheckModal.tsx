import React, { useEffect } from 'react';
import { X, RefreshCw, ShieldCheck, AlertTriangle, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { HealthCheckActionKey, HealthCheckReport } from '@/types/share';
import { useI18n } from '@/i18n/I18nContext';

interface HealthCheckModalProps {
  isOpen: boolean;
  report: HealthCheckReport | null;
  isChecking: boolean;
  autoIntervalSec: number;
  onChangeAutoInterval: (sec: number) => void;
  onRunNow: () => void;
  onAction: (action: HealthCheckActionKey) => void;
  onClose: () => void;
}

export const HealthCheckModal: React.FC<HealthCheckModalProps> = ({
  isOpen,
  report,
  isChecking,
  autoIntervalSec,
  onChangeAutoInterval,
  onRunNow,
  onAction,
  onClose,
}) => {
  const { tx } = useI18n();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const badgeIcon =
    !report || report.overallStatus === 'healthy' ? (
      <ShieldCheck className="w-6 h-6 text-emerald-500" />
    ) : report.overallStatus === 'warning' ? (
      <AlertTriangle className="w-6 h-6 text-amber-500" />
    ) : (
      <ShieldAlert className="w-6 h-6 text-red-500" />
    );

  return (
    <div
      id="health-check-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="health-check-modal-title"
      className="ahbi-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ahbi-modal-card w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {badgeIcon}
            <div>
              <h2 id="health-check-modal-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                {tx('공유·드라이브 자동 헬스체크', 'Automated Share & Drive Health Check')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-data">
                {report
                  ? tx(
                      `종합 점수 ${report.score}/100 · 정상 ${report.healthyCount} · 주의 ${report.warningCount} · 심각 ${report.criticalCount}`,
                      `Score ${report.score}/100 · Healthy ${report.healthyCount} · Warning ${report.warningCount} · Critical ${report.criticalCount}`
                    )
                  : tx('점검 결과를 계산하는 중...', 'Calculating health status...')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx('닫기', 'Close')}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-400">
              {tx('자동 점검 주기:', 'Auto-check interval:')}
            </span>
            <select
              id="select-health-check-interval"
              value={autoIntervalSec}
              onChange={(e) => onChangeAutoInterval(Number(e.target.value))}
              className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200"
            >
              <option value={0}>{tx('수동 점검만', 'Manual only')}</option>
              <option value={60}>{tx('1분마다', 'Every 1 min')}</option>
              <option value={300}>{tx('5분마다', 'Every 5 min')}</option>
            </select>
          </div>
          <button
            id="btn-rerun-health-check"
            type="button"
            disabled={isChecking}
            onClick={onRunNow}
            aria-busy={isChecking}
            className={`ahbi-btn-primary px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${isChecking ? 'ahbi-btn-busy ahbi-btn-busy-wave' : ''}`}
          >
            {isChecking ? (
              <span className="ahbi-btn-spinner ahbi-btn-spinner-sm" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{isChecking ? tx('점검 중...', 'Checking...') : tx('지금 다시 점검', 'Re-run Check')}</span>
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-2.5 flex-1">
          {report?.items.map((item) => {
            const borderCls =
              item.severity === 'critical'
                ? 'border-red-500/40 bg-red-500/8'
                : item.severity === 'warning'
                  ? 'border-amber-500/40 bg-amber-500/8'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/30';
            return (
              <div key={item.id} className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${borderCls}`}>
                <div className="flex items-start gap-2.5 min-w-0">
                  {item.severity === 'healthy' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  ) : item.severity === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">{item.title}</div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 break-words">{item.detail}</div>
                    {item.recommendation && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        → {item.recommendation}
                      </div>
                    )}
                  </div>
                </div>
                {item.actionKey && item.actionLabel && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onAction(item.actionKey!);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {item.actionLabel}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default HealthCheckModal;
