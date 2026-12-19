import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Printer, RefreshCw, Search, Link2, Share2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { DiscoveredPeer, SharedPrinterInfo } from '@/types/share';
import {
  connectSharedPrinter,
  listLocalPrinters,
  listRemotePrinters,
  setPrinterSharing,
} from '@/services/fieldToolsBridge';
import { useI18n } from '@/i18n/I18nContext';

interface PrinterSharingModalProps {
  isOpen: boolean;
  peers: DiscoveredPeer[];
  defaultHost?: string;
  initialTab?: 'connect' | 'share';
  viewMode?: 'connect' | 'share' | 'both';
  onClose: () => void;
  onPrintersChanged?: (printers: SharedPrinterInfo[], spoolerRunning: boolean) => void;
  onNotify?: (msg: string) => void;
}

export const PrinterSharingModal: React.FC<PrinterSharingModalProps> = ({
  isOpen,
  peers,
  defaultHost = '',
  initialTab = 'connect',
  viewMode = 'both',
  onClose,
  onPrintersChanged,
  onNotify,
}) => {
  const { tx } = useI18n();
  const resolvedInitialTab: 'connect' | 'share' =
    viewMode === 'both' ? initialTab : viewMode;
  const [tab, setTab] = useState<'connect' | 'share'>(resolvedInitialTab);
  const wasOpenRef = useRef(false);
  const [localPrinters, setLocalPrinters] = useState<SharedPrinterInfo[]>([]);
  const [spoolerRunning, setSpoolerRunning] = useState<boolean>(true);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [shareNameDrafts, setShareNameDrafts] = useState<Record<string, string>>({});
  const [busyPrinter, setBusyPrinter] = useState<string | null>(null);

  const [targetHost, setTargetHost] = useState(defaultHost);
  const [remotePrinters, setRemotePrinters] = useState<SharedPrinterInfo[]>([]);
  const [scanningRemote, setScanningRemote] = useState(false);
  const [manualUnc, setManualUnc] = useState('');
  const [setDefaultOnConnect, setSetDefaultOnConnect] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const refreshLocal = useCallback(async () => {
    setLoadingLocal(true);
    try {
      const res = await listLocalPrinters();
      if (res.success) {
        setLocalPrinters(res.printers);
        setSpoolerRunning(res.spoolerRunning);
        setShareNameDrafts((prev) => {
          const next = { ...prev };
          for (const p of res.printers) {
            if (!next[p.name]) {
              next[p.name] = p.shareName || p.name.replace(/[^\w가-힣-]+/g, '_').slice(0, 32);
            }
          }
          return next;
        });
        onPrintersChanged?.(res.printers, res.spoolerRunning);
      } else {
        setStatusMsg({ type: 'err', text: res.error || tx('로컬 프린터 조회 실패', 'Failed to list local printers') });
      }
    } finally {
      setLoadingLocal(false);
    }
  }, [onPrintersChanged, tx]);

  const prevDefaultHostRef = useRef(defaultHost);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setTab(viewMode === 'both' ? initialTab : viewMode);
      setStatusMsg(null);
      if (defaultHost && (!targetHost || prevDefaultHostRef.current !== defaultHost)) {
        setTargetHost(defaultHost);
        setRemotePrinters([]);
      }
      prevDefaultHostRef.current = defaultHost;
      void refreshLocal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialTab, viewMode, defaultHost]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleScanRemote = async (hostOverride?: string) => {
    const host = (hostOverride ?? targetHost).trim();
    if (!host) {
      setStatusMsg({ type: 'err', text: tx('대상 PC IP 또는 호스트명을 입력하세요.', 'Enter a target PC IP or hostname.') });
      return;
    }
    setScanningRemote(true);
    setStatusMsg(null);
    try {
      const res = await listRemotePrinters(host);
      setRemotePrinters(res.printers);
      if (res.success) {
        setStatusMsg({
          type: 'ok',
          text: tx(
            `${res.targetHost}에서 공유 프린터 ${res.printers.length}대를 확인했습니다.`,
            `Found ${res.printers.length} shared printer(s) on ${res.targetHost}.`
          ),
        });
      } else {
        setStatusMsg({
          type: 'err',
          text: res.error || tx('원격 프린터를 조회할 수 없습니다. 방화벽·스풀러·인증 상태를 확인하세요.', 'Could not query remote printers. Check firewall, Spooler, and auth.'),
        });
      }
    } finally {
      setScanningRemote(false);
    }
  };

  const handleConnect = async (uncPath: string) => {
    setBusyPrinter(uncPath);
    setStatusMsg(null);
    try {
      const res = await connectSharedPrinter(uncPath, setDefaultOnConnect);
      setStatusMsg({ type: res.success ? 'ok' : 'err', text: res.message });
      onNotify?.(res.message);
      if (res.success) {
        await refreshLocal();
      }
    } finally {
      setBusyPrinter(null);
    }
  };

  const handleToggleShare = async (printer: SharedPrinterInfo) => {
    const nextEnable = !printer.isShared;
    const shareName = (shareNameDrafts[printer.name] || printer.shareName || 'SharedPrinter').trim();
    setBusyPrinter(printer.name);
    setStatusMsg(null);
    try {
      const res = await setPrinterSharing(printer.name, shareName, nextEnable);
      setStatusMsg({ type: res.success ? 'ok' : 'err', text: res.message });
      onNotify?.(res.message);
      if (res.success) {
        await refreshLocal();
      }
    } finally {
      setBusyPrinter(null);
    }
  };

  return (
    <div
      id="printer-sharing-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="printer-sharing-modal-title"
      className="ahbi-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ahbi-modal-card w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Printer className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 id="printer-sharing-modal-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                {tab === 'share'
                  ? tx('내 PC 프린터 공유 개설', 'Share Local Printers')
                  : tx('원격 공유 프린터 연결', 'Connect Remote Printer')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tx(
                  'Windows 7~11 호환(Add-Printer / PrintUIEntry) · 인쇄 스풀러:',
                  'Windows 7-11 Compatible (Add-Printer / PrintUIEntry) · Spooler:'
                )}{' '}
                <span className={spoolerRunning ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-red-600 dark:text-red-400 font-semibold'}>
                  {spoolerRunning ? 'Running' : 'Stopped'}
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loadingLocal}
              onClick={() => void refreshLocal()}
              aria-busy={loadingLocal}
              className={`ahbi-btn-secondary ahbi-btn-icon-spin px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${loadingLocal ? 'ahbi-btn-busy' : ''}`}
            >
              {loadingLocal ? (
                <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {tx('새로고침', 'Refresh')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={tx('닫기', 'Close')}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-6 pt-3 flex items-center gap-4 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
          {viewMode !== 'share' && (
            <button
              id="tab-printer-connect"
              type="button"
              onClick={() => setTab('connect')}
              className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 ${viewMode === 'both' ? 'cursor-pointer' : 'cursor-default'} ${
                tab === 'connect'
                  ? 'border-indigo-600 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              {tx('원격 공유 프린터 연결', 'Connect Remote Printer')}
            </button>
          )}
          {viewMode !== 'connect' && (
            <button
              id="tab-printer-share"
              type="button"
              onClick={() => setTab('share')}
              className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 ${viewMode === 'both' ? 'cursor-pointer' : 'cursor-default'} ${
                tab === 'share'
                  ? 'border-indigo-600 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Share2 className="w-3.5 h-3.5" />
              {tx('내 PC 프린터 공유 개방', 'Share Local Printers')} ({localPrinters.length})
            </button>
          )}
        </div>

        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {statusMsg && (
            <div
              role="status"
              className={`px-3.5 py-2.5 rounded-lg text-xs flex items-start gap-2 border ${
                statusMsg.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                  : 'border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-200'
              }`}
            >
              {statusMsg.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {tab === 'connect' ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 space-y-3">
                <label className="block text-xs font-bold text-slate-900 dark:text-white">
                  {tx('1. 상대 PC에서 공유 프린터 찾기', '1. Discover Shared Printers on Remote PC')}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="input-printer-remote-host"
                    type="text"
                    value={targetHost}
                    onChange={(e) => setTargetHost(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !scanningRemote) {
                        e.preventDefault();
                        void handleScanRemote();
                      }
                    }}
                    placeholder={tx('예: 192.168.0.10 또는 MAIN-PC', 'e.g. 192.168.0.10 or MAIN-PC')}
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
                  />
                  <button
                    id="btn-scan-remote-printers"
                    type="button"
                    disabled={scanningRemote}
                    aria-busy={scanningRemote}
                    onClick={() => void handleScanRemote()}
                    className={`ahbi-btn-primary px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      scanningRemote ? 'ahbi-btn-busy ahbi-btn-busy-wave' : ''
                    }`}
                  >
                    {scanningRemote ? (
                      <span className="ahbi-btn-spinner ahbi-btn-spinner-sm" aria-hidden="true" />
                    ) : (
                      <Search className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{scanningRemote ? tx('조회 중...', 'Scanning...') : tx('공유 프린터 조회', 'Scan Printers')}</span>
                  </button>
                </div>

                {peers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {peers.slice(0, 6).map((p) => (
                      <button
                        key={`${p.hostName}-${p.ipAddress}`}
                        type="button"
                        onClick={() => {
                          setTargetHost(p.ipAddress);
                          void handleScanRemote(p.ipAddress);
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-indigo-400 rounded-md cursor-pointer"
                      >
                        {p.hostName} ({p.ipAddress})
                      </button>
                    ))}
                  </div>
                )}

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setDefaultOnConnect}
                    onChange={(e) => setSetDefaultOnConnect(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  {tx('연결 후 기본 프린터로 자동 설정', 'Set as default printer after connecting')}
                </label>
              </div>

              {remotePrinters.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {tx('조회된 원격 공유 프린터', 'Discovered Shared Printers')} ({remotePrinters.length})
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {remotePrinters.map((rp) => {
                      const unc = rp.uncPath || rp.name;
                      const busy = busyPrinter === unc;
                      return (
                        <div key={unc} className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900/60">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white font-mono break-all">{unc}</div>
                            {rp.driverName && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{rp.driverName}</div>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            aria-busy={busy}
                            onClick={() => void handleConnect(unc)}
                            className={`ahbi-btn-primary px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                              busy ? 'ahbi-btn-busy ahbi-btn-busy-wave' : ''
                            }`}
                          >
                            {busy && <span className="ahbi-btn-spinner ahbi-btn-spinner-sm" aria-hidden="true" />}
                            <span>{busy ? tx('연결 중...', 'Connecting...') : tx('원클릭 연결', 'Connect')}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <label className="block text-xs font-bold text-slate-900 dark:text-white">
                  {tx('2. UNC 경로 직접 입력 연결', '2. Direct Connect by UNC Path')}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="input-printer-manual-unc"
                    type="text"
                    value={manualUnc}
                    onChange={(e) => setManualUnc(e.target.value)}
                    onKeyDown={(e) => {
                      const trimmed = manualUnc.trim();
                      if (e.key === 'Enter' && trimmed && busyPrinter !== trimmed) {
                        e.preventDefault();
                        void handleConnect(trimmed);
                      }
                    }}
                    placeholder="\\192.168.0.10\Office_HP_M404"
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
                  />
                  {(() => {
                    const trimmedUnc = manualUnc.trim();
                    const manualBusy = Boolean(trimmedUnc) && busyPrinter === trimmedUnc;
                    return (
                      <button
                        id="btn-connect-manual-printer"
                        type="button"
                        disabled={manualBusy || !trimmedUnc}
                        aria-busy={manualBusy}
                        onClick={() => void handleConnect(trimmedUnc)}
                        className={`ahbi-btn-primary px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                          manualBusy ? 'ahbi-btn-busy ahbi-btn-busy-wave' : ''
                        }`}
                      >
                        {manualBusy && <span className="ahbi-btn-spinner ahbi-btn-spinner-sm" aria-hidden="true" />}
                        <span>{manualBusy ? tx('연결 중...', 'Connecting...') : tx('직접 연결', 'Connect UNC')}</span>
                      </button>
                    );
                  })()}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {localPrinters.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  {tx('이 PC에 설치된 프린터가 감지되지 않았습니다.', 'No installed printers detected on this PC.')}
                </div>
              ) : (
                localPrinters.map((p) => {
                  const busy = busyPrinter === p.name;
                  return (
                    <div
                      key={p.name}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white break-all">{p.name}</span>
                          {p.isDefault && (
                            <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                              [{tx('기본', 'Default')}]
                            </span>
                          )}
                          {p.isShared && (
                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              [{tx('공유중', 'Shared')}]
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {p.driverName || '-'} · {p.portName || '-'}
                        </div>
                      </div>

                      {!p.isNetworkConnection && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <input
                            type="text"
                            aria-label={tx('프린터 공유 이름', 'Printer share name')}
                            value={shareNameDrafts[p.name] || ''}
                            onChange={(e) =>
                              setShareNameDrafts((prev) => ({ ...prev, [p.name]: e.target.value }))
                            }
                            placeholder={tx('공유 이름', 'Share name')}
                            className="w-36 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            aria-busy={busy}
                            onClick={() => void handleToggleShare(p)}
                            className={`${
                              p.isShared
                                ? 'ahbi-btn-secondary text-amber-700 dark:text-amber-300 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20'
                                : 'ahbi-btn-primary text-white bg-indigo-600 hover:bg-indigo-500'
                            } px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                              busy ? 'ahbi-btn-busy ahbi-btn-busy-wave' : ''
                            }`}
                          >
                            {busy && (
                              <span
                                className={
                                  p.isShared
                                    ? 'ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark'
                                    : 'ahbi-btn-spinner ahbi-btn-spinner-sm'
                                }
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {busy
                                ? tx('적용 중...', 'Applying...')
                                : p.isShared
                                  ? tx('공유 해제', 'Unshare')
                                  : tx('공유 개방', 'Share')}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PrinterSharingModal;
