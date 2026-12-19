import React, { useEffect, useState } from 'react';
import {
  X,
  Server,
  Laptop,
  Printer,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  AlertTriangle,
  Activity,
  FileText,
} from 'lucide-react';
import { HealthCheckReport, LocalNetworkInfo } from '@/types/share';
import { useI18n } from '@/i18n/I18nContext';

type WizardTrack = 'host' | 'client' | 'printer';

interface QuickStartFieldWizardProps {
  isOpen: boolean;
  netInfo: LocalNetworkInfo;
  activeShareCount: number;
  mountedDriveCount: number;
  healthReport: HealthCheckReport | null;
  onClose: () => void;
  onGoHost: () => void;
  onGoClient: () => void;
  onOpenPrinterSharing: () => void;
  onOpenMatrix: () => void;
  onOpenHealthCheck: () => void;
  onOpenSiteReport: () => void;
}

export const QuickStartFieldWizard: React.FC<QuickStartFieldWizardProps> = ({
  isOpen,
  netInfo,
  activeShareCount,
  mountedDriveCount,
  healthReport,
  onClose,
  onGoHost,
  onGoClient,
  onOpenPrinterSharing,
  onOpenMatrix,
  onOpenHealthCheck,
  onOpenSiteReport,
}) => {
  const { tx } = useI18n();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [track, setTrack] = useState<WizardTrack>('host');

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const trackCards: Array<{
    id: WizardTrack;
    icon: React.ComponentType<{ className?: string }>;
    title: string;
    desc: string;
    tips: string[];
  }> = [
    {
      id: 'host',
      icon: Server,
      title: tx('메인 PC 폴더 공유 개설', 'Set Up Host Shared Folder'),
      desc: tx('이 PC의 폴더를 다른 PC가 접속할 수 있도록 공유합니다.', 'Share a folder from this PC for LAN clients.'),
      tips: [
        tx('1:1 전용 계정·팀원 다중 계정 또는 게스트 모드를 선택하세요.', 'Choose 1:1 account, team multi-peer, or guest access.'),
        tx('방화벽 포트 445·SMB 정책 자동 적용 후 연결 코드를 발급합니다.', 'Firewall port 445 and SMB policy are applied automatically.'),
        tx('USB를 클라이언트 PC로 옮기면 자동 채우기로 바로 연결됩니다.', 'Move the USB to the client PC for auto-filled mounting.'),
      ],
    },
    {
      id: 'client',
      icon: Laptop,
      title: tx('클라이언트 PC 드라이브 연결', 'Connect Client Network Drive'),
      desc: tx('다른 PC나 NAS 공유폴더를 네트워크 드라이브(Z:)로 마운트합니다.', 'Mount a remote PC or NAS folder as a drive letter.'),
      tips: [
        tx('LAN 탐색 또는 USB 저장 목록에서 공유 PC를 선택하세요.', 'Pick a host from LAN discovery or USB auto-sync.'),
        tx('NAS·보호 PC는 [공유 목록 조회]로 실제 폴더명만 안전하게 가져옵니다.', 'Use Browse to list real shares on NAS or protected PCs.'),
        tx('오류 발생 시 진단 모달이나 USB 오류 전달 마법사를 활용하세요.', 'Use Diagnostics or USB Troubleshoot Wizard on errors.'),
      ],
    },
    {
      id: 'printer',
      icon: Printer,
      title: tx('공유 프린터 원클릭 개방·연결', 'Share or Connect Network Printer'),
      desc: tx('로컬 프린터를 공유하거나 원격 PC 프린터를 바로 추가합니다.', 'Enable sharing on local printers or connect remote printers.'),
      tips: [
        tx('인쇄 스풀러(Spooler) 실행 상태를 자동으로 점검·기동합니다.', 'Print Spooler service is checked and started automatically.'),
        tx('Windows 7~11 호환(Add-Printer / PrintUIEntry 자동 전환)을 지원합니다.', 'Supports Win 7-11 via Add-Printer & PrintUIEntry fallback.'),
        tx('연결 후 기본 프린터 지정까지 한 번에 완료할 수 있습니다.', 'Optionally set the connected printer as default.'),
      ],
    },
  ];

  const activeTrack = trackCards.find((t) => t.id === track) || trackCards[0];

  const launchTrack = () => {
    onClose();
    if (track === 'host') onGoHost();
    else if (track === 'client') onGoClient();
    else onOpenPrinterSharing();
  };

  return (
    <div
      id="quick-start-wizard-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-start-wizard-title"
      className="ahbi-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ahbi-modal-card w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 id="quick-start-wizard-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
              {tx('방문 기사 빠른 시작 마법사', 'Field Tech Quick-Start Wizard')}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {tx(
                `${netInfo.hostname} (${netInfo.primaryIp}) · 현재 공유 ${activeShareCount}건 · 드라이브 ${mountedDriveCount}개`,
                `${netInfo.hostname} (${netInfo.primaryIp}) · ${activeShareCount} share(s) · ${mountedDriveCount} drive(s)`
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx('마법사 닫기', 'Close wizard')}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3 text-xs font-semibold">
          {[
            { num: 1, label: tx('01. 작업 선택', '01. Choose Task') },
            { num: 2, label: tx('02. 사전 점검', '02. Pre-Check') },
            { num: 3, label: tx('03. 바로 실행·인수인계', '03. Launch & Report') },
          ].map((item) => (
            <button
              key={item.num}
              type="button"
              onClick={() => setStep(item.num as 1 | 2 | 3)}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                step === item.num
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {step === 1 && (
            <div className="grid grid-cols-1 gap-3">
              {trackCards.map((card) => {
                const Icon = card.icon;
                const selected = track === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setTrack(card.id)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer flex items-start gap-3.5 ${
                      selected
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white">{card.title}</div>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{card.desc}</p>
                    </div>
                    {selected && <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-1" />}
                  </button>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    {healthReport?.overallStatus === 'healthy' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                    )}
                    {tx('현재 PC 헬스체크 상태', 'Current PC Health Status')}
                  </div>
                  <span className="tabular-data text-xs font-bold text-indigo-600 dark:text-indigo-400">
                    {healthReport ? `${healthReport.score}/100` : tx('미점검', 'Not Checked')}
                  </span>
                </div>
                {healthReport && healthReport.criticalCount + healthReport.warningCount > 0 ? (
                  <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                    {healthReport.items
                      .filter((i) => i.severity !== 'healthy')
                      .slice(0, 4)
                      .map((issue) => (
                        <li key={issue.id} className="flex items-start gap-2">
                          <span
                            className={`font-bold shrink-0 ${
                              issue.severity === 'critical' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            [{issue.severity === 'critical' ? tx('심각', 'ERR') : tx('주의', 'WARN')}]
                          </span>
                          <span>{issue.title}</span>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                    {tx('주요 SMB 서비스와 네트워크 설정에 심각한 차단 항목이 감지되지 않았습니다.', 'No critical blockers detected in SMB services or network policy.')}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenHealthCheck();
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    {tx('상세 헬스체크 열기', 'Open Full Health Check')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMatrix();
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-lg cursor-pointer"
                  >
                    {tx('OS 호환성 매트릭스 보기', 'Open OS Matrix')}
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {activeTrack.title} — {tx('현장 체크포인트', 'Field Checkpoints')}
                </div>
                <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
                  {activeTrack.tips.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                <div className="font-bold">{tx('실행 준비가 완료되었습니다.', 'Ready to proceed.')}</div>
                <p>
                  {tx(
                    '선택한 작업 화면으로 이동해 세팅을 완료한 뒤, 고객사 인수인계용 결과 리포트를 내보낼 수 있습니다.',
                    'Jump into the selected workflow to finish setup, then export a handover summary report for the customer.'
                  )}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  id="btn-wizard-launch-selected"
                  type="button"
                  onClick={launchTrack}
                  className="p-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-left cursor-pointer transition-colors"
                >
                  <div className="text-xs font-bold">{activeTrack.title}</div>
                  <div className="mt-1 text-[11px] text-indigo-100">
                    {tx('바로 해당 화면으로 이동해 실행하기 →', 'Open this tool and start now →')}
                  </div>
                </button>
                <button
                  id="btn-wizard-open-report"
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSiteReport();
                  }}
                  className="p-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-left cursor-pointer transition-colors"
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    {tx('작업 완료 리포트 내보내기', 'Export Handover Report')}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                    {tx('비밀번호 제외 HTML(PDF)·TXT 요약 생성', 'Generate credential-free HTML(PDF)/TXT summary')}
                  </div>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            {tx('이전', 'Back')}
          </button>
          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s))}
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                {tx('다음', 'Next')}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={launchTrack}
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                {tx('작업 화면 열기', 'Launch Workflow')}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default QuickStartFieldWizard;
