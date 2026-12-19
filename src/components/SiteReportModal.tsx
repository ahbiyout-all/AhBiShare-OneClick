import React, { useEffect, useMemo, useState } from 'react';
import { X, FileText, Copy, Download, ShieldCheck } from 'lucide-react';
import {
  ActiveShare,
  HealthCheckReport,
  LocalNetworkInfo,
  MountedDrive,
  OsNetworkPolicyStatus,
  SharedPrinterInfo,
  SiteReportMetadata,
} from '@/types/share';
import {
  buildSiteReportHtml,
  buildSiteReportText,
  triggerTextDownload,
} from '@/services/siteReportExporter';
import { useI18n } from '@/i18n/I18nContext';

interface SiteReportModalProps {
  isOpen: boolean;
  netInfo: LocalNetworkInfo;
  shares: ActiveShare[];
  mounts: MountedDrive[];
  policyStatus: OsNetworkPolicyStatus | null;
  healthReport: HealthCheckReport | null;
  printers: SharedPrinterInfo[];
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export const SiteReportModal: React.FC<SiteReportModalProps> = ({
  isOpen,
  netInfo,
  shares,
  mounts,
  policyStatus,
  healthReport,
  printers,
  onClose,
  onNotify,
}) => {
  const { tx } = useI18n();
  const [meta, setMeta] = useState<SiteReportMetadata>({
    siteName: '',
    technicianName: '',
    memo: '',
    includeHealthCheck: true,
    includePolicyDetails: true,
    includePrinters: true,
  });

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const reportInput = useMemo(
    () => ({ meta, netInfo, shares, mounts, policyStatus, healthReport, printers }),
    [meta, netInfo, shares, mounts, policyStatus, healthReport, printers]
  );

  const previewText = useMemo(() => (isOpen ? buildSiteReportText(reportInput) : ''), [isOpen, reportInput]);

  if (!isOpen) return null;

  const makeFileSlug = () => {
    const rawDate = new Date().toISOString().slice(0, 10);
    const hostSlug = (netInfo.hostname || 'PC').replace(/[^\w-]+/g, '_');
    return `AhBi_SiteReport_${hostSlug}_${rawDate}`;
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(previewText);
      onNotify?.(tx('요약 리포트 텍스트가 클립보드에 복사되었습니다.', 'Report summary copied to clipboard.'));
    } catch {
      onNotify?.(tx('클립보드 복사에 실패했습니다. 파일 다운로드를 이용해 주세요.', 'Clipboard copy failed. Please use file download.'));
    }
  };

  const handleDownloadTxt = () => {
    triggerTextDownload(previewText, `${makeFileSlug()}.txt`, 'text/plain;charset=utf-8');
    onNotify?.(tx('TXT 요약 리포트를 다운로드했습니다.', 'Downloaded TXT summary report.'));
  };

  const handleDownloadHtml = () => {
    const html = buildSiteReportHtml(reportInput);
    triggerTextDownload(html, `${makeFileSlug()}.html`, 'text/html;charset=utf-8');
    onNotify?.(tx('인쇄·PDF 저장용 HTML 리포트를 다운로드했습니다.', 'Downloaded print/PDF-ready HTML report.'));
  };

  return (
    <div
      id="site-report-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="site-report-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 id="site-report-modal-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                {tx('공유 구성·진단 요약 리포트 내보내기', 'Export Site Setup & Diagnostics Report')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tx('고객사 제출·인수인계용 HTML(PDF 인쇄 가능) 및 TXT 요약 생성', 'Generate handover HTML (print to PDF) and TXT summary')}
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

        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          <div className="px-3.5 py-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              {tx(
                '보안 보호: 비밀번호 및 ABSHARE:// 토큰은 리포트 생성 시 자동으로 제외·마스킹됩니다.',
                'Security: Passwords and ABSHARE:// tokens are automatically excluded/redacted.'
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {tx('현장 / 고객명 (선택)', 'Site / Customer Name (Optional)')}
              </label>
              <input
                type="text"
                value={meta.siteName}
                onChange={(e) => setMeta((prev) => ({ ...prev, siteName: e.target.value }))}
                placeholder={tx('예: (주)OOO 2층 사무실', 'e.g. Acme Corp 2F Office')}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {tx('담당 기사명 (선택)', 'Technician Name (Optional)')}
              </label>
              <input
                type="text"
                value={meta.technicianName}
                onChange={(e) => setMeta((prev) => ({ ...prev, technicianName: e.target.value }))}
                placeholder={tx('예: 홍길동 팀장', 'e.g. Alex Kim')}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {tx('인수인계 메모 (선택)', 'Handover Notes (Optional)')}
            </label>
            <textarea
              rows={2}
              value={meta.memo}
              onChange={(e) => setMeta((prev) => ({ ...prev, memo: e.target.value }))}
              placeholder={tx('예: 재부팅 후 Z: 드라이브 및 공용 프린터 출력 정상 확인 완료', 'e.g. Verified Z: mount and shared printing after reboot')}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={meta.includeHealthCheck}
                onChange={(e) => setMeta((prev) => ({ ...prev, includeHealthCheck: e.target.checked }))}
              />
              {tx('헬스체크 결과 포함', 'Include health check')}
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={meta.includePrinters}
                onChange={(e) => setMeta((prev) => ({ ...prev, includePrinters: e.target.checked }))}
              />
              {tx('프린터 현황 포함', 'Include printers')}
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={meta.includePolicyDetails}
                onChange={(e) => setMeta((prev) => ({ ...prev, includePolicyDetails: e.target.checked }))}
              />
              {tx('OS 정책 상세 포함', 'Include OS policies')}
            </label>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {tx('미리보기 (텍스트)', 'Preview (Plain Text)')}
            </div>
            <pre className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-60 whitespace-pre-wrap break-words">
              {previewText}
            </pre>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex flex-wrap items-center justify-end gap-2">
          <button
            id="btn-copy-site-report"
            type="button"
            onClick={() => void handleCopy()}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            {tx('텍스트 복사', 'Copy Text')}
          </button>
          <button
            id="btn-download-site-report-txt"
            type="button"
            onClick={handleDownloadTxt}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {tx('TXT 저장', 'Download TXT')}
          </button>
          <button
            id="btn-download-site-report-html"
            type="button"
            onClick={handleDownloadHtml}
            className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {tx('HTML 리포트 저장 (PDF 인쇄용)', 'Download HTML (Print to PDF)')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SiteReportModal;
