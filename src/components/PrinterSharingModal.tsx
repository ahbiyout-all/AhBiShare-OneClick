import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Printer, RefreshCw, Search, Link2, Share2, CheckCircle2, AlertTriangle, ChevronDown, ShieldAlert, RotateCcw } from 'lucide-react';
import { DiscoveredPeer, SharedPrinterInfo } from '@/types/share';
import {
  applyPointAndPrintRpcFix,
  connectSharedPrinter,
  isPointAndPrintRpcError,
  listLocalPrinters,
  listRemotePrinters,
  setPrinterSharing,
} from '@/services/fieldToolsBridge';
import { PeerDeviceFilterBar } from '@/components/PeerDeviceFilterBar';
import {
  type PeerCategorySelection,
  type PeerDeviceCategory,
  classifyPeerDevices,
  filterClassifiedPeers,
  getPeerBadgeClass,
  getPeerCategoryCounts,
  togglePeerCategorySelection,
} from '@/utils/peerDeviceFilter';
import {
  IPV4_FULL_RE,
  extractSubnetPrefix,
  formatSubnetExampleIp,
  isIncompleteIpv4Prefix,
  isIpv4OnSubnet,
  resolveSubnetDefaultHost,
} from '@/utils/networkSubnet';
import {
  type PrinterPortClassification,
  classifyPrinterPort,
} from '@/utils/printerPortClassifier';
import { useI18n } from '@/i18n/I18nContext';

export { extractSubnetPrefix, isIpv4OnSubnet };

interface PrinterSharingModalProps {
  isOpen: boolean;
  peers: DiscoveredPeer[];
  defaultHost?: string;
  subnetPrefix?: string;
  initialTab?: 'connect' | 'share';
  viewMode?: 'connect' | 'share' | 'both';
  onClose: () => void;
  onPrintersChanged?: (printers: SharedPrinterInfo[], spoolerRunning: boolean) => void;
  onPolicyRefresh?: () => void;
  onNotify?: (msg: string) => void;
}

const PRINTER_MODAL_DEFAULT_FILTER: PeerCategorySelection = {
  pc: true,
  nas: true,
  printer: true,
  other: false,
};

const PRINTER_PEER_SORT_ORDER: Record<PeerDeviceCategory, number> = {
  printer: 0,
  pc: 1,
  nas: 2,
  other: 3,
};

export function resolvePrinterDefaultHost(
  defaultHost: string,
  peers: DiscoveredPeer[],
  subnetPrefix?: string
): string {
  return resolveSubnetDefaultHost(defaultHost, peers, subnetPrefix);
}

export const PrinterSharingModal: React.FC<PrinterSharingModalProps> = ({
  isOpen,
  peers,
  defaultHost = '',
  subnetPrefix = '',
  initialTab = 'connect',
  viewMode = 'both',
  onClose,
  onPrintersChanged,
  onPolicyRefresh,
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

  const resolvedSubnetPrefix = extractSubnetPrefix(subnetPrefix, peers);
  const resolvedDefaultHost = resolvePrinterDefaultHost(defaultHost, peers, resolvedSubnetPrefix);
  const [targetHost, setTargetHost] = useState(resolvedDefaultHost);
  const [remotePrinters, setRemotePrinters] = useState<SharedPrinterInfo[]>([]);
  const [scanningRemote, setScanningRemote] = useState(false);
  const [manualUnc, setManualUnc] = useState('');
  const [setDefaultOnConnect, setSetDefaultOnConnect] = useState(false);
  const [manualUncOpen, setManualUncOpen] = useState(false);
  const [rpcFixOpen, setRpcFixOpen] = useState(false);
  const [rpcFixHighlighted, setRpcFixHighlighted] = useState(false);
  const [rpcFixBusy, setRpcFixBusy] = useState<'compat' | 'default' | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [peerCategoryFilter, setPeerCategoryFilter] = useState<PeerCategorySelection>(() => ({
    ...PRINTER_MODAL_DEFAULT_FILTER,
  }));
  const [networkPrintersOpen, setNetworkPrintersOpen] = useState(false);
  const [virtualPrintersOpen, setVirtualPrintersOpen] = useState(false);
  const [unlockedNetworkPrinters, setUnlockedNetworkPrinters] = useState<Record<string, boolean>>({});
  const autoExpandedNetworkRef = useRef(false);

  const classifiedPeers = useMemo(() => {
    const classified = classifyPeerDevices(peers, new Set(), tx);
    return [...classified].sort((a, b) => {
      const rankDiff = PRINTER_PEER_SORT_ORDER[a.category] - PRINTER_PEER_SORT_ORDER[b.category];
      if (rankDiff !== 0) return rankDiff;
      const aSameSubnet = resolvedSubnetPrefix && isIpv4OnSubnet(a.peer.ipAddress, resolvedSubnetPrefix) ? 0 : 1;
      const bSameSubnet = resolvedSubnetPrefix && isIpv4OnSubnet(b.peer.ipAddress, resolvedSubnetPrefix) ? 0 : 1;
      if (aSameSubnet !== bSameSubnet) return aSameSubnet - bSameSubnet;
      return (a.peer.hostName || a.peer.ipAddress).localeCompare(b.peer.hostName || b.peer.ipAddress);
    });
  }, [peers, resolvedSubnetPrefix, tx]);

  const peerCategoryCounts = useMemo(
    () => getPeerCategoryCounts(classifiedPeers),
    [classifiedPeers]
  );

  const visiblePeers = useMemo(
    () => filterClassifiedPeers(classifiedPeers, peerCategoryFilter),
    [classifiedPeers, peerCategoryFilter]
  );

  const handleTogglePeerCategory = useCallback((key: 'all' | PeerDeviceCategory) => {
    setPeerCategoryFilter((prev) => togglePeerCategorySelection(prev, key));
  }, []);

  const exampleHostIp = formatSubnetExampleIp(resolvedSubnetPrefix, 10);

  const classifiedLocalPrinters = useMemo(() => {
    const items = localPrinters.map((printer) => ({
      printer,
      info: classifyPrinterPort(printer, tx),
    }));
    items.sort((a, b) => {
      if (a.info.sortOrder !== b.info.sortOrder) return a.info.sortOrder - b.info.sortOrder;
      return a.printer.name.localeCompare(b.printer.name);
    });
    return items;
  }, [localPrinters, tx]);

  const sharePrimaryPrinters = useMemo(
    () => classifiedLocalPrinters.filter((x) => !x.info.isDirectNetwork && !x.info.isVirtual && !x.info.isConnection),
    [classifiedLocalPrinters]
  );

  const shareDirectNetworkPrinters = useMemo(
    () => classifiedLocalPrinters.filter((x) => x.info.isDirectNetwork),
    [classifiedLocalPrinters]
  );

  const shareSecondaryPrinters = useMemo(
    () => classifiedLocalPrinters.filter((x) => x.info.isVirtual || x.info.isConnection),
    [classifiedLocalPrinters]
  );

  useEffect(() => {
    if (!isOpen) {
      autoExpandedNetworkRef.current = false;
      return;
    }
    if (!loadingLocal && !autoExpandedNetworkRef.current && localPrinters.length > 0) {
      autoExpandedNetworkRef.current = true;
      const hasSharedDirectNet = shareDirectNetworkPrinters.some((x) => x.printer.isShared);
      if (shareDirectNetworkPrinters.length > 0 && (sharePrimaryPrinters.length === 0 || hasSharedDirectNet)) {
        setNetworkPrintersOpen(true);
      }
    }
  }, [isOpen, loadingLocal, localPrinters.length, shareDirectNetworkPrinters, sharePrimaryPrinters.length]);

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

  const prevResolvedDefaultHostRef = useRef(resolvedDefaultHost);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setTab(viewMode === 'both' ? initialTab : viewMode);
      setStatusMsg(null);
      setRpcFixHighlighted(false);
      setUnlockedNetworkPrinters({});
      setNetworkPrintersOpen(false);
      setVirtualPrintersOpen(false);
      autoExpandedNetworkRef.current = false;
      const nextDefault = resolvePrinterDefaultHost(defaultHost, peers, subnetPrefix);
      const currentTrimmed = targetHost.trim();
      const currentIsOtherSubnetIpv4 =
        Boolean(resolvedSubnetPrefix) &&
        IPV4_FULL_RE.test(currentTrimmed) &&
        !isIpv4OnSubnet(currentTrimmed, resolvedSubnetPrefix);
      if (
        nextDefault &&
        (!currentTrimmed ||
          currentIsOtherSubnetIpv4 ||
          prevResolvedDefaultHostRef.current !== nextDefault)
      ) {
        setTargetHost(nextDefault);
        setRemotePrinters([]);
      }
      prevResolvedDefaultHostRef.current = nextDefault;
      void refreshLocal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialTab, viewMode, defaultHost, subnetPrefix, peers]);

  const isModalBusy = Boolean(busyPrinter) || scanningRemote || Boolean(rpcFixBusy);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isModalBusy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isModalBusy, onClose]);

  if (!isOpen) return null;

  const handleScanRemote = async (hostOverride?: string) => {
    const host = (hostOverride ?? targetHost).trim().replace(/^[\\/]+|[\\/]+$/g, '');
    if (!host) {
      setStatusMsg({ type: 'err', text: tx('대상 PC IP 또는 호스트명을 입력하세요.', 'Enter a target PC IP or hostname.') });
      return;
    }
    if (isIncompleteIpv4Prefix(host)) {
      setStatusMsg({
        type: 'err',
        text: tx(
          `상대 PC IP 끝자리를 입력해 주세요 (예: ${host}10).`,
          `Enter the last octet of the remote PC IP (e.g. ${host}10).`
        ),
      });
      return;
    }
    setScanningRemote(true);
    setRemotePrinters([]);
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
        const errText =
          res.error ||
          tx('원격 프린터를 조회할 수 없습니다. 방화벽·스풀러·인증 상태를 확인하세요.', 'Could not query remote printers. Check firewall, Spooler, and auth.');
        if (isPointAndPrintRpcError(errText)) {
          setRpcFixOpen(true);
          setRpcFixHighlighted(true);
        }
        setStatusMsg({
          type: 'err',
          text: errText,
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
      if (!res.success && isPointAndPrintRpcError(res.error || res.message)) {
        setRpcFixOpen(true);
        setRpcFixHighlighted(true);
      }
      setStatusMsg({ type: res.success ? 'ok' : 'err', text: res.message });
      onNotify?.(res.message);
      if (res.success) {
        await refreshLocal();
      }
    } finally {
      setBusyPrinter(null);
    }
  };

  const handleApplyPointAndPrintFix = async (mode: 'compat' | 'default') => {
    if (rpcFixBusy) return;
    setRpcFixBusy(mode);
    setStatusMsg(null);
    try {
      const res = await applyPointAndPrintRpcFix(mode);
      setStatusMsg({ type: res.success ? 'ok' : 'err', text: res.message });
      if (res.success) {
        setRpcFixHighlighted(false);
        await refreshLocal();
        onPolicyRefresh?.();
      }
      onNotify?.(res.message);
    } finally {
      setRpcFixBusy(null);
    }
  };

  const handleToggleShare = async (printer: SharedPrinterInfo) => {
    const nextEnable = !printer.isShared;
    const rawDraft =
      shareNameDrafts[printer.name] !== undefined
        ? shareNameDrafts[printer.name]
        : printer.shareName || '';
    const shareName = rawDraft.trim();
    if (nextEnable && (!shareName || /[\\/:*?"<>|]/.test(shareName))) {
      setStatusMsg({
        type: 'err',
        text: tx(
          '유효한 프린터 공유 이름을 입력하세요. (공백 불가 및 \\ / : * ? " < > | 제외)',
          'Enter a valid printer share name (non-empty and no \\ / : * ? " < > |).'
        ),
      });
      return;
    }
    const effectiveShareName = shareName || printer.shareName || 'SharedPrinter';
    setBusyPrinter(printer.name);
    setStatusMsg(null);
    try {
      const res = await setPrinterSharing(printer.name, effectiveShareName, nextEnable);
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
        if (e.target === e.currentTarget && !isModalBusy) onClose();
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
              disabled={isModalBusy}
              onClick={onClose}
              aria-label={tx('닫기', 'Close')}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-40"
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
                    placeholder={tx(
                      `예: ${exampleHostIp} 또는 MAIN-PC`,
                      `e.g. ${exampleHostIp} or MAIN-PC`
                    )}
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
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <PeerDeviceFilterBar
                        idPrefix="printer"
                        selection={peerCategoryFilter}
                        counts={peerCategoryCounts}
                        onToggle={handleTogglePeerCategory}
                      />
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {tx('프린터 우선 정렬', 'Printers first')}
                      </span>
                    </div>
                    {visiblePeers.length > 0 ? (
                      <div id="printer-peer-list" className="flex flex-wrap gap-1.5">
                        {visiblePeers.slice(0, 12).map(({ peer: p, category, deviceLabel }) => (
                          <button
                            key={`${p.hostName}-${p.ipAddress}`}
                            type="button"
                            onClick={() => {
                              setTargetHost(p.ipAddress);
                              void handleScanRemote(p.ipAddress);
                            }}
                            className={`px-2.5 py-1 text-[11px] font-medium rounded-md border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                              category === 'printer'
                                ? 'text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/10 border-amber-400/60 hover:border-amber-500'
                                : 'text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 hover:border-indigo-400'
                            }`}
                          >
                            <span className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border leading-none ${getPeerBadgeClass(category)}`}>
                              {deviceLabel}
                            </span>
                            <span className="tabular-data">
                              {p.hostName} ({p.ipAddress})
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {tx(
                          '선택한 유형에 해당하는 탐색 장비가 없습니다. 필터를 변경해 보세요.',
                          'No discovered devices match the selected filter.'
                        )}
                      </div>
                    )}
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

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <button
                  id="btn-toggle-printer-manual-unc"
                  type="button"
                  aria-expanded={manualUncOpen}
                  onClick={() => setManualUncOpen((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-xs font-bold text-slate-900 dark:text-white bg-white dark:bg-slate-900/50 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                >
                  <span>{tx('2. UNC 경로 직접 입력 연결 (고급)', '2. Direct Connect by UNC Path (Advanced)')}</span>
                  <ChevronDown className={`w-4 h-4 text-slate-400 ahbi-timeline-chevron ${manualUncOpen ? 'ahbi-timeline-chevron-open' : ''}`} />
                </button>
                {manualUncOpen && (
                  <div id="printer-manual-unc-panel" className="px-4 pb-4 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 ahbi-collapse-enter">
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
                        placeholder={`\\\\${exampleHostIp}\\Office_HP_M404`}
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
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {localPrinters.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  {tx('이 PC에 설치된 프린터가 감지되지 않았습니다.', 'No installed printers detected on this PC.')}
                </div>
              ) : (
                (() => {
                  const renderPrinterRow = (
                    p: SharedPrinterInfo,
                    info: PrinterPortClassification,
                    opts?: { protectedNetwork?: boolean; unlockIdx?: number }
                  ) => {
                    const busy = busyPrinter === p.name;
                    const isUnlocked = Boolean(unlockedNetworkPrinters[p.name]);
                    const canShowControls =
                      !info.isVirtual &&
                      !info.isConnection &&
                      (!opts?.protectedNetwork || p.isShared || isUnlocked);

                    return (
                      <div
                        key={p.name}
                        data-printer-port-category={info.category}
                        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-900 dark:text-white break-all">{p.name}</span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold ${info.badgeClass}`}
                            >
                              {info.label}
                            </span>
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
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
                            {p.driverName || '-'} · {p.portName || '-'}
                          </div>
                          {opts?.protectedNetwork && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-300/90 leading-snug">
                              {info.guidance}
                            </div>
                          )}
                        </div>

                        {canShowControls ? (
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
                        ) : (
                          opts?.protectedNetwork && (
                            <div className="shrink-0">
                              <button
                                id={`btn-unlock-network-printer-${opts.unlockIdx ?? 0}`}
                                type="button"
                                onClick={() =>
                                  setUnlockedNetworkPrinters((prev) => ({ ...prev, [p.name]: true }))
                                }
                                className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {tx('예외 공유', 'Manual Share')}
                              </button>
                            </div>
                          )
                        )}
                      </div>
                    );
                  };

                  return (
                    <>
                      {/* Primary section: Local USB/LPT & unknown ports */}
                      <div id="share-local-printers-section" className="space-y-2">
                        <div className="flex items-center justify-between px-0.5">
                          <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                            {tx(
                              `로컬 프린터 · 공유 권장 (${sharePrimaryPrinters.length}대)`,
                              `Local Printers · Recommended (${sharePrimaryPrinters.length})`
                            )}
                          </h3>
                        </div>
                        {sharePrimaryPrinters.length === 0 ? (
                          <div className="px-3.5 py-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                            {tx(
                              'USB·LPT로 직접 연결된 로컬 프린터가 없습니다. 아래 WSD·IP 프린터는 별도 공유 없이 각 PC에서 직접 IP로 추가해 사용하세요.',
                              'No USB/LPT local printers detected. Add WSD/IP printers below directly by IP on each PC without sharing.'
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {sharePrimaryPrinters.map(({ printer, info }) => renderPrinterRow(printer, info))}
                          </div>
                        )}
                      </div>

                      {/* Collapsible subsection: Direct network WSD / IP printers (sharing not recommended) */}
                      {shareDirectNetworkPrinters.length > 0 && (
                        <div className="rounded-xl border border-amber-500/35 bg-amber-500/5 dark:bg-amber-500/10 overflow-hidden">
                          <button
                            id="btn-toggle-share-network-printers"
                            type="button"
                            aria-expanded={networkPrintersOpen}
                            onClick={() => setNetworkPrintersOpen((v) => !v)}
                            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-xs font-bold text-slate-900 dark:text-white hover:bg-amber-500/10 cursor-pointer"
                          >
                            <span className="inline-flex flex-wrap items-center gap-2">
                              <span>
                                {tx(
                                  `네트워크 직접 연결 프린터 · WSD/IP (${shareDirectNetworkPrinters.length}대)`,
                                  `Direct Network Printers · WSD/IP (${shareDirectNetworkPrinters.length})`
                                )}
                              </span>
                              <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                {tx('공유 불필요', 'No share needed')}
                              </span>
                            </span>
                            <ChevronDown
                              className={`w-4 h-4 text-slate-400 shrink-0 ahbi-timeline-chevron ${
                                networkPrintersOpen ? 'ahbi-timeline-chevron-open' : ''
                              }`}
                            />
                          </button>
                          {networkPrintersOpen && (
                            <div
                              id="share-network-printers-panel"
                              className="px-3.5 pb-3.5 pt-2 border-t border-amber-500/25 space-y-2.5 ahbi-collapse-enter"
                            >
                              <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-200/90">
                                {tx(
                                  'WSD·IP(Standard TCP/IP) 포트로 설치된 프린터는 이미 네트워크에 직접 연결된 독립 장치이므로 공유 적용이 필요 없습니다. 다른 PC에서도 해당 프린터 IP로 직접 추가하는 것이 가장 안정적이며, 다른 서브넷/VLAN이나 중앙 관리가 필요한 경우에만 "예외 공유"를 사용하세요.',
                                  'Printers installed via WSD or Standard TCP/IP are already independent network devices and do not need sharing. Adding them directly by IP on each PC is most reliable. Use "Manual Share" only for cross-VLAN/subnet or central print management.'
                                )}
                              </p>
                              <div className="space-y-2">
                                {shareDirectNetworkPrinters.map(({ printer, info }, idx) =>
                                  renderPrinterRow(printer, info, { protectedNetwork: true, unlockIdx: idx })
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Collapsible subsection: Virtual & already-remote printers */}
                      {shareSecondaryPrinters.length > 0 && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/20 overflow-hidden">
                          <button
                            id="btn-toggle-share-virtual-printers"
                            type="button"
                            aria-expanded={virtualPrintersOpen}
                            onClick={() => setVirtualPrintersOpen((v) => !v)}
                            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/40 cursor-pointer"
                          >
                            <span>
                              {tx(
                                `가상 프린터 · 원격 연결 (${shareSecondaryPrinters.length}대)`,
                                `Virtual & Remote Connections (${shareSecondaryPrinters.length})`
                              )}
                            </span>
                            <ChevronDown
                              className={`w-4 h-4 text-slate-400 shrink-0 ahbi-timeline-chevron ${
                                virtualPrintersOpen ? 'ahbi-timeline-chevron-open' : ''
                              }`}
                            />
                          </button>
                          {virtualPrintersOpen && (
                            <div
                              id="share-virtual-printers-panel"
                              className="px-3.5 pb-3.5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 ahbi-collapse-enter"
                            >
                              {shareSecondaryPrinters.map(({ printer, info }) =>
                                renderPrinterRow(printer, info)
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  );
                })()
              )}
            </div>
          )}

          {/* Progressive disclosure: Point and Print 0x0000011b / 0x00000709 fix */}
          <section
            className={`rounded-xl border overflow-hidden transition-colors ${
              rpcFixHighlighted
                ? 'border-amber-500/60 bg-amber-500/8 dark:bg-amber-500/12'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30'
            }`}
          >
            <button
              id="btn-toggle-printer-rpc-fix"
              type="button"
              aria-expanded={rpcFixOpen}
              onClick={() => setRpcFixOpen((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-xs font-bold text-slate-900 dark:text-white cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldAlert className={`w-4 h-4 shrink-0 ${rpcFixHighlighted ? 'text-amber-600 dark:text-amber-400' : 'text-indigo-600 dark:text-indigo-400'}`} />
                <span>
                  {tx(
                    'Point and Print 오류(0x0000011b · 0x00000709) 해결 도구',
                    'Point and Print Fix (0x0000011b / 0x00000709)'
                  )}
                </span>
                {rpcFixHighlighted && (
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    {tx('권장', 'Recommended')}
                  </span>
                )}
              </span>
              <ChevronDown className={`w-4 h-4 text-slate-400 ahbi-timeline-chevron ${rpcFixOpen ? 'ahbi-timeline-chevron-open' : ''}`} />
            </button>
            {rpcFixOpen && (
              <div id="printer-rpc-fix-panel" className="px-4 pb-4 pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-3 ahbi-collapse-enter">
                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  {tx(
                    'Windows 10·11 보안 업데이트 이후 발생하는 0x0000011b / 0x00000709 공유 프린터 연결 오류를 해결합니다. RpcAuthnLevelPrivacyEnabled=0, Named Pipes(RpcUseNamedPipeProtocol=1), 방화벽 규칙을 적용하고 인쇄 스풀러(Spooler)를 즉시 재시작합니다.',
                    'Resolves 0x0000011b / 0x00000709 shared printer errors after Windows 10/11 security updates by setting RpcAuthnLevelPrivacyEnabled=0, Named Pipes (RpcUseNamedPipeProtocol=1), firewall access, and restarting Print Spooler.'
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    id="btn-apply-point-and-print-fix"
                    type="button"
                    disabled={Boolean(rpcFixBusy) || Boolean(busyPrinter)}
                    aria-busy={rpcFixBusy === 'compat'}
                    onClick={() => void handleApplyPointAndPrintFix('compat')}
                    className={`ahbi-btn-primary px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      rpcFixBusy === 'compat' ? 'ahbi-btn-busy ahbi-btn-busy-wave' : ''
                    }`}
                  >
                    {rpcFixBusy === 'compat' && <span className="ahbi-btn-spinner ahbi-btn-spinner-sm" aria-hidden="true" />}
                    <span>
                      {rpcFixBusy === 'compat'
                        ? tx('적용 중...', 'Applying...')
                        : tx('0x0000011b · 0x00000709 호환 적용', 'Apply 0x0000011b / 0x00000709 Fix')}
                    </span>
                  </button>
                  <button
                    id="btn-restore-point-and-print-default"
                    type="button"
                    disabled={Boolean(rpcFixBusy) || Boolean(busyPrinter)}
                    aria-busy={rpcFixBusy === 'default'}
                    onClick={() => void handleApplyPointAndPrintFix('default')}
                    className={`ahbi-btn-secondary px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      rpcFixBusy === 'default' ? 'ahbi-btn-busy' : ''
                    }`}
                  >
                    {rpcFixBusy === 'default' ? (
                      <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    <span>{tx('기본 보안 복원', 'Restore Default Security')}</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

export default PrinterSharingModal;
