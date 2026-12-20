import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  FolderPlus,
  Printer,
  Play,
  Search,
  Check,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Eye,
  EyeOff,
  RotateCcw,
  XCircle,
  ChevronDown,
  ExternalLink,
  Clock,
  Square,
  Save,
  ShieldAlert,
} from 'lucide-react';
import { AuthMode, DiscoveredPeer, MountedDrive, PipelineStep, PortableHostShareEntry } from '@/types/share';
import { shareBridge } from '@/services/shareBridge';
import {
  applyPointAndPrintRpcFix,
  connectSharedPrinter,
  isPointAndPrintRpcError,
  listRemotePrinters,
  registerTempCmdkeyCredential,
} from '@/services/fieldToolsBridge';
import { Port445ProbeBar } from '@/components/Port445ProbeBar';
import {
  IPV4_FULL_RE,
  extractSubnetPrefix,
  formatSubnetExampleIp,
  isIncompleteIpv4Prefix,
  isIpv4OnSubnet,
  resolveSubnetDefaultHost,
} from '@/utils/networkSubnet';
import { useI18n } from '@/i18n/I18nContext';

export interface BatchFieldPreset {
  key: string;
  targetHost: string;
  targetHostName?: string;
  authMode?: AuthMode;
  username?: string;
  password?: string;
  shareNames?: string[];
  sourceLabel?: string;
}

interface ShareQueueItem {
  id: string;
  driveLetter: string;
  shareName: string;
  persistent: boolean;
}

interface PrinterQueueItem {
  id: string;
  shareOrUnc: string;
  setDefault: boolean;
}

export interface BatchSaveProfilePayload {
  locationName: string;
  description: string;
  targetHost: string;
  authMode: AuthMode;
  username: string;
  password: string;
  shares: Array<{
    driveLetter: string;
    shareName: string;
    persistent: boolean;
  }>;
}

interface BatchStepResult {
  id: string;
  kind: 'share' | 'printer';
  label: string;
  status: 'pending' | 'running' | 'success' | 'error' | 'cancelled';
  phaseText?: string;
  subSteps?: PipelineStep[];
  detail?: string;
  durationMs?: number;
  retryShare?: { driveLetter: string; shareName: string; persistent: boolean };
  retryPrinter?: { unc: string; setDefault: boolean };
}

interface BatchFieldSetupModalProps {
  isOpen: boolean;
  peers: DiscoveredPeer[];
  existingMounts: MountedDrive[];
  portableShares?: PortableHostShareEntry[];
  defaultHost?: string;
  subnetPrefix?: string;
  initialBatchPreset?: BatchFieldPreset | null;
  onClose: () => void;
  onOpenDrive?: (targetPath: string) => void;
  onSaveQueueToProfile?: (payload: BatchSaveProfilePayload) => Promise<boolean>;
  onPolicyRefresh?: () => void;
  onCompleted?: (summary: { okCount: number; failCount: number }) => void;
  onNotify?: (msg: string) => void;
}

const DRIVE_LETTERS = [
  'Z:', 'Y:', 'X:', 'W:', 'V:', 'U:', 'T:', 'S:', 'R:', 'Q:', 'P:', 'O:', 'N:', 'M:', 'L:', 'K:', 'J:', 'I:', 'H:', 'G:', 'F:', 'E:', 'D:',
];

function pickNextFreeLetter(used: Set<string>): string {
  for (const l of DRIVE_LETTERS) {
    if (!used.has(l.toUpperCase())) return l;
  }
  return 'Z:';
}

function formatDurationCompact(ms?: number): string {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return '';
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export const BatchFieldSetupModal: React.FC<BatchFieldSetupModalProps> = ({
  isOpen,
  peers,
  existingMounts,
  portableShares = [],
  defaultHost = '',
  subnetPrefix = '',
  initialBatchPreset = null,
  onClose,
  onOpenDrive,
  onSaveQueueToProfile,
  onPolicyRefresh,
  onCompleted,
  onNotify,
}) => {
  const { tx } = useI18n();
  const resolvedSubnetPrefix = extractSubnetPrefix(subnetPrefix, peers);
  const resolvedDefaultHost = resolveSubnetDefaultHost(defaultHost, peers, resolvedSubnetPrefix);
  const exampleHostIp = formatSubnetExampleIp(resolvedSubnetPrefix, 10);
  const [targetHost, setTargetHost] = useState(resolvedDefaultHost);
  const [authMode, setAuthMode] = useState<AuthMode>('account');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [shareQueue, setShareQueue] = useState<ShareQueueItem[]>([
    { id: 'sh-1', driveLetter: 'Z:', shareName: '', persistent: true },
  ]);
  const [printerQueue, setPrinterQueue] = useState<PrinterQueueItem[]>([]);

  const [isLoadingShares, setIsLoadingShares] = useState(false);
  const [isLoadingPrinters, setIsLoadingPrinters] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [results, setResults] = useState<BatchStepResult[]>([]);
  const [fetchMsg, setFetchMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'error' | 'pending' | 'cancelled'>('all');
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});
  const [probeSectionOpen, setProbeSectionOpen] = useState(false);
  const [printersSectionOpen, setPrintersSectionOpen] = useState(false);
  const [saveProfileOpen, setSaveProfileOpen] = useState(false);
  const [saveProfileName, setSaveProfileName] = useState('');
  const [saveProfileDesc, setSaveProfileDesc] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [rpcFixRowBusy, setRpcFixRowBusy] = useState<string | null>(null);
  const appliedPresetKeyRef = useRef<string>('');
  const wasOpenRef = useRef<boolean>(false);
  const resultsSectionRef = useRef<HTMLElement | null>(null);
  const activeRowRef = useRef<HTMLLIElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLLIElement | null>>({});
  const runStartedAtRef = useRef<number>(0);
  const cancelRequestedRef = useRef<boolean>(false);

  const hostPresets = useMemo(() => {
    const map = new Map<
      string,
      {
        host: string;
        hostName: string;
        shares: string[];
        authMode?: AuthMode;
        username?: string;
        password?: string;
      }
    >();
    const addShare = (
      hostRaw: string,
      hostNameRaw: string,
      shareRaw: string,
      cred?: { authMode?: AuthMode; username?: string; password?: string }
    ) => {
      const host = String(hostRaw || '').trim();
      const sh = String(shareRaw || '').trim();
      if (!host) return;
      const key = host.toLowerCase();
      const existing = map.get(key) || {
        host,
        hostName: String(hostNameRaw || host).trim(),
        shares: [],
      };
      if (hostNameRaw && existing.hostName === existing.host) {
        existing.hostName = hostNameRaw;
      }
      if (sh && !existing.shares.some((s) => s.toLowerCase() === sh.toLowerCase())) {
        existing.shares.push(sh);
      }
      if (cred?.authMode && !existing.authMode) existing.authMode = cred.authMode;
      if (cred?.username && !existing.username) existing.username = cred.username;
      if (cred?.password && !existing.password) existing.password = cred.password;
      map.set(key, existing);
    };

    for (const peer of peers) {
      const peerHint: AuthMode | undefined =
        peer.authModeHint === 'guest' || peer.authModeHint === 'account'
          ? peer.authModeHint
          : undefined;
      if (peer.availableShares.length > 0) {
        for (const sh of peer.availableShares) {
          addShare(peer.ipAddress, peer.hostName, sh, {
            authMode: peerHint,
          });
        }
      } else {
        addShare(peer.ipAddress, peer.hostName, '', { authMode: peerHint });
      }
    }
    for (const entry of portableShares) {
      if (!entry.sourceIp) continue;
      addShare(entry.sourceIp, entry.sourceHostName || entry.sourceIp, entry.shareName, {
        authMode: entry.authMode,
        username: entry.username,
        password: entry.password,
      });
    }
    return Array.from(map.values()).slice(0, 6);
  }, [peers, portableShares]);

  const applySharesForHost = (
    hostRaw: string,
    shareNamesRaw: string[],
    opts?: {
      authMode?: AuthMode;
      username?: string;
      password?: string;
      noticeLabel?: string;
    }
  ) => {
    const cleanHost = hostRaw.trim();
    if (cleanHost) setTargetHost(cleanHost);
    if (opts?.authMode) setAuthMode(opts.authMode);
    if (opts?.username !== undefined) setUsername(opts.username);
    if (opts?.password !== undefined) setPassword(opts.password);

    const uniqueShares: string[] = [];
    const seen = new Set<string>();
    for (const s of shareNamesRaw) {
      const clean = String(s || '').trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      uniqueShares.push(clean);
    }

    if (uniqueShares.length > 0) {
      const hostLower = cleanHost.toLowerCase();
      const unmountedShares = uniqueShares.filter(
        (sh) =>
          !existingMounts.some(
            (m) =>
              m.targetHost.trim().toLowerCase() === hostLower &&
              m.shareName.trim().toLowerCase() === sh.toLowerCase()
          )
      );
      const targetList = unmountedShares.length > 0 ? unmountedShares : uniqueShares;
      const skippedCount = uniqueShares.length - targetList.length;

      const used = new Set(existingMounts.map((m) => m.driveLetter.toUpperCase()));
      const queued: ShareQueueItem[] = targetList.slice(0, 16).map((sh, idx) => {
        const letter = pickNextFreeLetter(used);
        used.add(letter.toUpperCase());
        return {
          id: `sh-preset-${Date.now()}-${idx}`,
          driveLetter: letter,
          shareName: sh,
          persistent: true,
        };
      });
      setShareQueue(queued);
      setResults([]);
      setElapsedMs(null);
      setFetchMsg({
        type: 'ok',
        text: tx(
          `${opts?.noticeLabel || cleanHost}의 공유폴더 ${queued.length}개를 연결 대기열에 자동 등록했습니다${skippedCount > 0 ? ` (이미 연결된 ${skippedCount}개 제외)` : ''}.`,
          `Queued ${queued.length} shared folder(s) from ${opts?.noticeLabel || cleanHost}${skippedCount > 0 ? ` (${skippedCount} already mounted skipped)` : ''}.`
        ),
      });
    }
  };

  useEffect(() => {
    if (!isOpen) {
      appliedPresetKeyRef.current = '';
      wasOpenRef.current = false;
      return;
    }

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (justOpened) {
      setResults([]);
      setElapsedMs(null);
      setStatusFilter('all');
      setExpandedRowIds({});
      setSaveProfileOpen(false);
      setIsCancelling(false);
      cancelRequestedRef.current = false;
      setPrintersSectionOpen(printerQueue.length > 0);
    }

    if (initialBatchPreset && appliedPresetKeyRef.current !== initialBatchPreset.key) {
      appliedPresetKeyRef.current = initialBatchPreset.key;
      setResults([]);
      setElapsedMs(null);
      setStatusFilter('all');
      setExpandedRowIds({});
      applySharesForHost(initialBatchPreset.targetHost, initialBatchPreset.shareNames || [], {
        authMode: initialBatchPreset.authMode,
        username: initialBatchPreset.username,
        password: initialBatchPreset.password,
        noticeLabel: initialBatchPreset.sourceLabel || initialBatchPreset.targetHostName || initialBatchPreset.targetHost,
      });
    } else if (justOpened && !initialBatchPreset) {
      setFetchMsg(null);
      const nextDefault = resolveSubnetDefaultHost(defaultHost, peers, subnetPrefix);
      const currentTrimmed = targetHost.trim();
      const currentIsOtherSubnetIpv4 =
        Boolean(resolvedSubnetPrefix) &&
        IPV4_FULL_RE.test(currentTrimmed) &&
        !isIpv4OnSubnet(currentTrimmed, resolvedSubnetPrefix);
      if (nextDefault && (!currentTrimmed || currentIsOtherSubnetIpv4)) {
        setTargetHost(nextDefault);
      }
      const seedHost = (nextDefault || targetHost || '').trim();
      const matchedPreset = seedHost
        ? hostPresets.find((p) => p.host.toLowerCase() === seedHost.toLowerCase() && p.shares.length >= 2)
        : undefined;
      if (matchedPreset) {
        applySharesForHost(matchedPreset.host, matchedPreset.shares, {
          authMode: matchedPreset.authMode,
          username: matchedPreset.username,
          password: matchedPreset.password,
          noticeLabel: matchedPreset.hostName,
        });
      } else {
        const used = new Set(existingMounts.map((m) => m.driveLetter.toUpperCase()));
        setShareQueue((prev) =>
          prev.length === 1 && !prev[0].shareName
            ? [{ id: 'sh-1', driveLetter: pickNextFreeLetter(used), shareName: '', persistent: true }]
            : prev
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialBatchPreset]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isRunning) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isRunning, onClose]);

  useEffect(() => {
    if (!isOpen || !isRunning) return;
    setLiveElapsedMs(Math.max(0, Date.now() - runStartedAtRef.current));
    const timer = window.setInterval(() => {
      setLiveElapsedMs(Math.max(0, Date.now() - runStartedAtRef.current));
    }, 100);
    return () => window.clearInterval(timer);
  }, [isOpen, isRunning]);

  if (!isOpen) return null;

  const usedLetters = new Set([
    ...existingMounts.map((m) => m.driveLetter.toUpperCase()),
    ...shareQueue.map((s) => s.driveLetter.toUpperCase()),
  ]);

  const duplicateDriveLetters = (() => {
    const counts = new Map<string, number>();
    for (const row of shareQueue) {
      const key = row.driveLetter.toUpperCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const dupes = new Set<string>();
    for (const [k, cnt] of counts.entries()) {
      if (cnt > 1) dupes.add(k);
    }
    return dupes;
  })();

  const resultById = new Map(results.map((r) => [r.id, r]));

  const handleAddShareRow = () => {
    const nextLetter = pickNextFreeLetter(usedLetters);
    setShareQueue((prev) => [
      ...prev,
      { id: `sh-${Date.now()}-${prev.length}`, driveLetter: nextLetter, shareName: '', persistent: true },
    ]);
  };

  const handleAddPrinterRow = () => {
    setPrintersSectionOpen(true);
    setPrinterQueue((prev) => [
      ...prev,
      { id: `pr-${Date.now()}-${prev.length}`, shareOrUnc: '', setDefault: prev.length === 0 },
    ]);
  };

  const handleFetchRemoteShares = async () => {
    const host = targetHost.trim().replace(/^[\\/]+|[\\/]+$/g, '');
    if (!host) {
      setFetchMsg({ type: 'err', text: tx('먼저 대상 PC/NAS IP를 입력하세요.', 'Enter a target host/NAS IP first.') });
      return;
    }
    if (isIncompleteIpv4Prefix(host)) {
      setFetchMsg({
        type: 'err',
        text: tx(
          `대상 PC IP 끝자리를 입력해 주세요 (예: ${host}10).`,
          `Enter the last octet of the target PC IP (e.g. ${host}10).`
        ),
      });
      return;
    }
    setIsLoadingShares(true);
    setFetchMsg(null);
    try {
      const res = await shareBridge.listRemoteShares({
        targetHost: host,
        authMode,
        username: authMode === 'account' ? username.trim() : undefined,
        password: authMode === 'account' ? password : undefined,
      });
      if (res.success && res.shares.length > 0) {
        const used = new Set(existingMounts.map((m) => m.driveLetter.toUpperCase()));
        const nextItems: ShareQueueItem[] = res.shares.slice(0, 12).map((sh, idx) => {
          const letter = pickNextFreeLetter(used);
          used.add(letter.toUpperCase());
          return {
            id: `sh-auto-${Date.now()}-${idx}`,
            driveLetter: letter,
            shareName: sh,
            persistent: true,
          };
        });
        setShareQueue(nextItems);
        setResults([]);
        setElapsedMs(null);
        setFetchMsg({
          type: 'ok',
          text: tx(
            `공유폴더 ${res.shares.length}개를 자동으로 채웠습니다. 필요 없는 항목을 제거한 뒤 일괄 실행하세요.`,
            `Loaded ${res.shares.length} shared folder(s). Remove any unwanted rows, then run batch setup.`
          ),
        });
      } else {
        setFetchMsg({
          type: 'err',
          text: res.message || tx('공유 목록을 불러오지 못했습니다. ID/암호 또는 445 포트를 확인하세요.', 'Could not list shares. Check credentials or port 445.'),
        });
      }
    } finally {
      setIsLoadingShares(false);
    }
  };

  const handleFetchRemotePrinters = async () => {
    const host = targetHost.trim().replace(/^[\\/]+|[\\/]+$/g, '');
    if (!host) {
      setFetchMsg({ type: 'err', text: tx('먼저 대상 PC IP를 입력하세요.', 'Enter a target PC IP first.') });
      return;
    }
    if (isIncompleteIpv4Prefix(host)) {
      setFetchMsg({
        type: 'err',
        text: tx(
          `대상 PC IP 끝자리를 입력해 주세요 (예: ${host}10).`,
          `Enter the last octet of the target PC IP (e.g. ${host}10).`
        ),
      });
      return;
    }
    setIsLoadingPrinters(true);
    setFetchMsg(null);
    try {
      const res = await listRemotePrinters(host);
      if (res.success && res.printers.length > 0) {
        setPrintersSectionOpen(true);
        setPrinterQueue(
          res.printers.map((p, idx) => ({
            id: `pr-auto-${Date.now()}-${idx}`,
            shareOrUnc: p.uncPath || `\\\\${host}\\${p.shareName || p.name}`,
            setDefault: idx === 0,
          }))
        );
        setResults([]);
        setElapsedMs(null);
        setFetchMsg({
          type: 'ok',
          text: tx(
            `공유 프린터 ${res.printers.length}대를 추가했습니다.`,
            `Loaded ${res.printers.length} shared printer(s).`
          ),
        });
      } else {
        setFetchMsg({
          type: 'err',
          text: res.error || tx('원격 공유 프린터를 찾지 못했습니다.', 'No shared printers found on target host.'),
        });
      }
    } finally {
      setIsLoadingPrinters(false);
    }
  };

  const validShares = shareQueue.filter((s) => s.shareName.trim());
  const validPrinters = printerQueue.filter((p) => p.shareOrUnc.trim());
  const validDuplicateDriveLetters = (() => {
    const counts = new Map<string, number>();
    for (const row of validShares) {
      const key = row.driveLetter.toUpperCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const dupes = new Set<string>();
    for (const [k, cnt] of counts.entries()) {
      if (cnt > 1) dupes.add(k);
    }
    return dupes;
  })();
  const hasValidDuplicateLetter = validDuplicateDriveLetters.size > 0;
  const hasRequiredAuth =
    authMode === 'guest' || (username.trim().length > 0 && password.length > 0);
  const canExecute =
    !isRunning &&
    targetHost.trim().length > 0 &&
    !isIncompleteIpv4Prefix(targetHost) &&
    (validShares.length > 0 || validPrinters.length > 0) &&
    hasRequiredAuth &&
    !hasValidDuplicateLetter;

  const focusTimelineRow = (rowId: string, expand = true) => {
    if (expand) {
      setExpandedRowIds((prev) => ({ ...prev, [rowId]: true }));
    }
    window.requestAnimationFrame(() => {
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      rowRefs.current[rowId]?.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'nearest',
      });
    });
  };

  const runBatchItems = async (itemsToRun: BatchStepResult[], cleanHost: string) => {
    if (itemsToRun.length === 0 || !cleanHost) return;
    runStartedAtRef.current = Date.now();
    setLiveElapsedMs(0);
    setIsRunning(true);
    setFetchMsg(null);
    setElapsedMs(null);
    const startMs = Date.now();

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.requestAnimationFrame(() => {
      resultsSectionRef.current?.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'nearest',
      });
    });

    if (authMode === 'account' && username.trim() && password) {
      await registerTempCmdkeyCredential({
        targetHost: cleanHost,
        username: username.trim(),
        password,
      }).catch(() => undefined);
    }

    let latestResultsSnapshot: BatchStepResult[] = [];
    let wasCancelled = false;
    cancelRequestedRef.current = false;
    setIsCancelling(false);
    const updateRow = (id: string, updater: (row: BatchStepResult) => BatchStepResult) => {
      setResults((prev) => {
        const next = prev.map((r) => (r.id === id ? updater(r) : r));
        latestResultsSnapshot = next;
        return next;
      });
    };

    for (let idx = 0; idx < itemsToRun.length; idx++) {
      if (cancelRequestedRef.current) {
        wasCancelled = true;
        const remainingIds = new Set(itemsToRun.slice(idx).map((it) => it.id));
        setResults((prev) => {
          const next = prev.map((r) =>
            remainingIds.has(r.id)
              ? {
                  ...r,
                  status: 'cancelled' as const,
                  phaseText: undefined,
                  detail: tx('사용자 요청으로 실행이 취소되었습니다.', 'Cancelled by user.'),
                }
              : r
          );
          latestResultsSnapshot = next;
          return next;
        });
        break;
      }
      const item = itemsToRun[idx];
      const itemStart = performance.now();
      setExpandedRowIds((prev) => ({ ...prev, [item.id]: true }));

      if (item.kind === 'share' && item.retryShare) {
        const { driveLetter, shareName, persistent } = item.retryShare;
        updateRow(item.id, (r) => ({
          ...r,
          status: 'running',
          phaseText: tx('자격증명 및 공유 경로 준비 중...', 'Preparing credentials and path...'),
          subSteps: undefined,
          detail: undefined,
          durationMs: undefined,
        }));
        window.requestAnimationFrame(() => {
          activeRowRef.current?.scrollIntoView({
            behavior: prefersReducedMotion ? 'auto' : 'smooth',
            block: 'nearest',
          });
        });

        const mountRes = await shareBridge.runClientOneClick(
          {
            targetHost: cleanHost,
            shareName,
            driveLetter,
            authMode,
            username: authMode === 'account' ? username.trim() : '',
            password: authMode === 'account' ? password : '',
            persistent,
          },
          (progressSteps) => {
            const activeSub =
              progressSteps.find((st) => st.status === 'running') ||
              [...progressSteps].reverse().find((st) => st.status !== 'idle');
            const doneSubs = progressSteps.filter((st) => st.status === 'success').length;
            updateRow(item.id, (r) => ({
              ...r,
              subSteps: progressSteps,
              phaseText: activeSub
                ? `${activeSub.title} (${Math.min(doneSubs + (activeSub.status === 'running' ? 1 : 0), progressSteps.length)}/${progressSteps.length})`
                : r.phaseText,
            }));
          }
        );

        const itemDuration = Math.max(1, Math.round(performance.now() - itemStart));
        if (mountRes.success) {
          setExpandedRowIds((prev) => ({ ...prev, [item.id]: false }));
          updateRow(item.id, (r) => ({
            ...r,
            status: 'success',
            subSteps: mountRes.steps,
            phaseText: undefined,
            durationMs: itemDuration,
            detail: tx(`${driveLetter} 드라이브 연결 완료`, `Mounted on ${driveLetter}`),
          }));
        } else {
          setExpandedRowIds((prev) => ({ ...prev, [item.id]: true }));
          const errStep = mountRes.steps.find((st) => st.status === 'error' && st.error);
          updateRow(item.id, (r) => ({
            ...r,
            status: 'error',
            subSteps: mountRes.steps,
            phaseText: errStep?.title,
            durationMs: itemDuration,
            detail: errStep?.error || tx('드라이브 연결 실패', 'Mount failed'),
          }));
        }
      } else if (item.kind === 'printer' && item.retryPrinter) {
        const { unc, setDefault } = item.retryPrinter;
        const preflightStart = performance.now();
        const initialPrinterSteps: PipelineStep[] = [
          {
            id: 'prn-preflight',
            title: tx('UNC 경로 · Print Spooler 점검', 'Check UNC Path & Print Spooler'),
            detail: tx(`대상 경로 ${unc} 형식 및 스풀러 상태 확인`, `Validate ${unc} format and Print Spooler readiness`),
            status: 'running',
          },
          {
            id: 'prn-connect',
            title: tx('공유 프린터 네트워크 연결', 'Connect Shared Printer'),
            detail: tx('Add-Printer / PrintUIEntry 연결 실행', 'Invoke Add-Printer / PrintUIEntry'),
            status: 'idle',
          },
          {
            id: 'prn-default',
            title: setDefault
              ? tx('기본 프린터 지정 및 등록 확인', 'Set Default Printer & Verify')
              : tx('프린터 장치 등록 확정', 'Confirm Printer Registration'),
            detail: setDefault
              ? tx('기본 출력 장치로 자동 지정', 'Assign as Windows default printer')
              : tx('연결 목록 등록 완료 확인', 'Verify queue availability'),
            status: 'idle',
          },
        ];

        updateRow(item.id, (r) => ({
          ...r,
          status: 'running',
          phaseText: `${initialPrinterSteps[0].title} (1/3)`,
          subSteps: initialPrinterSteps,
          detail: undefined,
          durationMs: undefined,
        }));
        window.requestAnimationFrame(() => {
          activeRowRef.current?.scrollIntoView({
            behavior: prefersReducedMotion ? 'auto' : 'smooth',
            block: 'nearest',
          });
        });

        const cleanPrinterUnc = String(unc || '').trim().replace(/\//g, '\\');
        const uncValid = /^\\\\[^\\]+\\.+$/.test(cleanPrinterUnc);
        const preflightDuration = Math.max(1, Math.round(performance.now() - preflightStart));

        if (!uncValid) {
          const failedSteps: PipelineStep[] = [
            {
              ...initialPrinterSteps[0],
              status: 'error',
              durationMs: preflightDuration,
              error: tx(
                `유효하지 않은 프린터 UNC 경로입니다: ${cleanPrinterUnc || '(비어 있음)'}`,
                `Invalid printer UNC path: ${cleanPrinterUnc || '(empty)'}`
              ),
            },
            initialPrinterSteps[1],
            initialPrinterSteps[2],
          ];
          const itemDuration = Math.max(1, Math.round(performance.now() - itemStart));
          setExpandedRowIds((prev) => ({ ...prev, [item.id]: true }));
          updateRow(item.id, (r) => ({
            ...r,
            status: 'error',
            subSteps: failedSteps,
            phaseText: failedSteps[0].title,
            durationMs: itemDuration,
            detail: failedSteps[0].error,
          }));
          continue;
        }

        const step2Start = performance.now();
        const connectingSteps: PipelineStep[] = [
          {
            ...initialPrinterSteps[0],
            status: 'success',
            durationMs: preflightDuration,
            output: tx('UNC 경로 검증 완료', 'UNC syntax verified'),
          },
          {
            ...initialPrinterSteps[1],
            status: 'running',
          },
          initialPrinterSteps[2],
        ];
        updateRow(item.id, (r) => ({
          ...r,
          subSteps: connectingSteps,
          phaseText: `${connectingSteps[1].title} (2/3)`,
        }));

        const pRes = await connectSharedPrinter(cleanPrinterUnc, setDefault);
        const step2Duration = Math.max(1, Math.round(performance.now() - step2Start));
        const itemDuration = Math.max(1, Math.round(performance.now() - itemStart));

        if (pRes.success) {
          const finalSteps: PipelineStep[] = [
            connectingSteps[0],
            {
              ...connectingSteps[1],
              status: 'success',
              durationMs: step2Duration,
              output: pRes.method ? `${pRes.method} · ${cleanPrinterUnc}` : cleanPrinterUnc,
            },
            {
              ...connectingSteps[2],
              status: 'success',
              durationMs: 1,
              output: pRes.message || tx('장치 등록 완료', 'Printer registered'),
            },
          ];
          setExpandedRowIds((prev) => ({ ...prev, [item.id]: false }));
          updateRow(item.id, (r) => ({
            ...r,
            status: 'success',
            subSteps: finalSteps,
            phaseText: undefined,
            durationMs: itemDuration,
            detail: pRes.message || tx('공유 프린터 연결 완료', 'Printer connected'),
          }));
        } else {
          const errText = pRes.error || pRes.message || tx('프린터 연결 실패', 'Printer connection failed');
          const failedSteps: PipelineStep[] = [
            connectingSteps[0],
            {
              ...connectingSteps[1],
              status: 'error',
              durationMs: step2Duration,
              error: errText,
            },
            connectingSteps[2],
          ];
          setExpandedRowIds((prev) => ({ ...prev, [item.id]: true }));
          updateRow(item.id, (r) => ({
            ...r,
            status: 'error',
            subSteps: failedSteps,
            phaseText: connectingSteps[1].title,
            durationMs: itemDuration,
            detail: errText,
          }));
        }
      }
    }

    const totalMs = Date.now() - startMs;
    setElapsedMs(totalMs);
    setLiveElapsedMs(totalMs);
    setIsRunning(false);
    setIsCancelling(false);
    cancelRequestedRef.current = false;

    const okCount = latestResultsSnapshot.filter((r) => r.status === 'success').length;
    const failCount = latestResultsSnapshot.filter((r) => r.status === 'error').length;
    const cancelledCount = latestResultsSnapshot.filter((r) => r.status === 'cancelled').length;
    const summaryText = wasCancelled
      ? tx(
          `일괄 연결 취소됨: 성공 ${okCount}건 · 실패 ${failCount}건 · 취소 ${cancelledCount}건 (${(totalMs / 1000).toFixed(1)}초)`,
          `Batch connect cancelled: ${okCount} succeeded · ${failCount} failed · ${cancelledCount} cancelled (${(totalMs / 1000).toFixed(1)}s)`
        )
      : tx(
          `일괄 연결 완료: 성공 ${okCount}건 · 실패 ${failCount}건 (${(totalMs / 1000).toFixed(1)}초)`,
          `Batch connect complete: ${okCount} succeeded · ${failCount} failed (${(totalMs / 1000).toFixed(1)}s)`
        );
    onNotify?.(summaryText);
    onCompleted?.({ okCount, failCount });
  };

  const handleRequestCancelBatch = () => {
    if (!isRunning || cancelRequestedRef.current) return;
    cancelRequestedRef.current = true;
    setIsCancelling(true);
    setFetchMsg({
      type: 'ok',
      text: tx(
        '취소를 요청했습니다. 현재 진행 중인 항목이 안전하게 완료된 뒤 중지됩니다.',
        'Cancellation requested. Batch will stop safely after the active item completes.'
      ),
    });
  };

  const handleSaveQueueProfile = async () => {
    if (!onSaveQueueToProfile || isSavingProfile) return;
    const host = targetHost.trim().replace(/^[\\/]+|[\\/]+$/g, '');
    const cleanName = saveProfileName.trim();
    if (!host || validShares.length === 0) {
      setFetchMsg({
        type: 'err',
        text: tx(
          '저장할 대상 PC IP와 공유폴더 항목이 최소 1개 이상 필요합니다.',
          'Enter a target host and at least one shared folder row before saving.'
        ),
      });
      return;
    }
    if (!cleanName) {
      setFetchMsg({
        type: 'err',
        text: tx('사용장소 프로필 이름을 입력하세요.', 'Enter a location profile name.'),
      });
      return;
    }
    setIsSavingProfile(true);
    try {
      const ok = await onSaveQueueToProfile({
        locationName: cleanName,
        description: saveProfileDesc.trim(),
        targetHost: host,
        authMode,
        username: authMode === 'account' ? username.trim() : '',
        password: authMode === 'account' ? password : '',
        shares: validShares.map((s) => ({
          driveLetter: s.driveLetter,
          shareName: s.shareName.trim().replace(/^[\\/]+|[\\/]+$/g, ''),
          persistent: s.persistent,
        })),
      });
      if (ok) {
        setSaveProfileOpen(false);
        setSaveProfileName('');
        setSaveProfileDesc('');
        setFetchMsg({
          type: 'ok',
          text: tx(
            `'${cleanName}' 사용장소 프로필(.location.json)에 현재 대기열 ${validShares.length}개를 저장했습니다.`,
            `Saved ${validShares.length} queued share(s) to location profile '${cleanName}'.`
          ),
        });
      }
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleInlineRpcFix = async (rowId: string) => {
    if (rpcFixRowBusy) return;
    setRpcFixRowBusy(rowId);
    try {
      const res = await applyPointAndPrintRpcFix('compat');
      setFetchMsg({ type: res.success ? 'ok' : 'err', text: res.message });
      onNotify?.(res.message);
      if (res.success) {
        onPolicyRefresh?.();
      }
    } finally {
      setRpcFixRowBusy(null);
    }
  };

  const handleExecuteBatch = async () => {
    const host = targetHost.trim().replace(/^[\\/]+|[\\/]+$/g, '');
    if (!canExecute || !host) return;

    const plan: BatchStepResult[] = [
      ...validShares.map((s) => {
        const cleanShareName = s.shareName.trim().replace(/^[\\/]+|[\\/]+$/g, '');
        return {
          id: s.id,
          kind: 'share' as const,
          label: `${s.driveLetter} → \\\\${host}\\${cleanShareName}`,
          status: 'pending' as const,
          retryShare: {
            driveLetter: s.driveLetter,
            shareName: cleanShareName,
            persistent: s.persistent,
          },
        };
      }),
      ...validPrinters.map((p) => {
        const cleanRawUnc = p.shareOrUnc.trim().replace(/\//g, '\\');
        const unc = cleanRawUnc.startsWith('\\\\')
          ? cleanRawUnc
          : `\\\\${host}\\${cleanRawUnc}`;
        return {
          id: p.id,
          kind: 'printer' as const,
          label: `${unc}${p.setDefault ? tx(' (기본)', ' (Default)') : ''}`,
          status: 'pending' as const,
          retryPrinter: {
            unc,
            setDefault: p.setDefault,
          },
        };
      }),
    ];
    setStatusFilter('all');
    setExpandedRowIds({});
    setResults(plan);
    await runBatchItems(plan, host);
  };

  const buildSyncedRetryRow = (r: BatchStepResult, host: string): BatchStepResult | null => {
    if (r.kind === 'share') {
      const currentShare = shareQueue.find((s) => s.id === r.id);
      if (currentShare && !currentShare.shareName.trim()) return null;
      const driveLetter = currentShare?.driveLetter || r.retryShare?.driveLetter || 'Z:';
      const shareName = (currentShare?.shareName.trim() || r.retryShare?.shareName || '').replace(/^[\\/]+|[\\/]+$/g, '');
      const persistent = currentShare ? currentShare.persistent : (r.retryShare?.persistent ?? true);
      if (!shareName) return null;
      return {
        ...r,
        label: `${driveLetter} → \\\\${host}\\${shareName}`,
        status: 'pending',
        phaseText: undefined,
        subSteps: undefined,
        detail: undefined,
        durationMs: undefined,
        retryShare: { driveLetter, shareName, persistent },
      };
    }
    const currentPrinter = printerQueue.find((p) => p.id === r.id);
    if (currentPrinter && !currentPrinter.shareOrUnc.trim()) return null;
    const rawUnc = (currentPrinter?.shareOrUnc.trim() || r.retryPrinter?.unc || '').replace(/\//g, '\\');
    if (!rawUnc) return null;
    const unc = rawUnc.startsWith('\\\\') ? rawUnc : `\\\\${host}\\${rawUnc}`;
    const setDefault = currentPrinter ? currentPrinter.setDefault : (r.retryPrinter?.setDefault ?? false);
    return {
      ...r,
      label: `${unc}${setDefault ? tx(' (기본)', ' (Default)') : ''}`,
      status: 'pending',
      phaseText: undefined,
      subSteps: undefined,
      detail: undefined,
      durationMs: undefined,
      retryPrinter: { unc, setDefault },
    };
  };

  const ensureRetryCredentials = (): boolean => {
    if (hasRequiredAuth) return true;
    setFetchMsg({
      type: 'err',
      text: tx(
        '보안 계정 모드에서 재시도하려면 사용자 ID와 비밀번호를 모두 입력하세요.',
        'Enter both username and password before retrying in account mode.'
      ),
    });
    return false;
  };

  const handleRetryFailed = async () => {
    const host = targetHost.trim().replace(/^[\\/]+|[\\/]+$/g, '');
    if (isRunning || !host || !ensureRetryCredentials()) return;
    const syncedFailedRows: BatchStepResult[] = [];
    for (const r of results) {
      if (r.status !== 'error') continue;
      const synced = buildSyncedRetryRow(r, host);
      if (synced) syncedFailedRows.push(synced);
    }
    if (syncedFailedRows.length === 0) return;

    const syncedById = new Map(syncedFailedRows.map((row) => [row.id, row]));
    setStatusFilter('all');
    setResults((prev) => prev.map((r) => syncedById.get(r.id) || r));
    await runBatchItems(syncedFailedRows, host);
  };

  const handleRetrySingleRow = async (rowId: string) => {
    const host = targetHost.trim().replace(/^[\\/]+|[\\/]+$/g, '');
    if (isRunning || !host || !ensureRetryCredentials()) return;
    const targetRow = results.find((r) => r.id === rowId);
    if (!targetRow) return;
    const synced = buildSyncedRetryRow(targetRow, host);
    if (!synced) return;
    setStatusFilter('all');
    setResults((prev) => prev.map((r) => (r.id === rowId ? synced : r)));
    await runBatchItems([synced], host);
  };

  return (
    <div
      id="batch-field-setup-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-field-setup-title"
      className="ahbi-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isRunning) onClose();
      }}
    >
      <div className="ahbi-modal-card w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="batch-field-setup-title" className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
                {tx('다중 공유폴더·프린터 일괄 원클릭 연결', 'Batch Multi-Share & Printer Connect')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {tx(
                  '한 번의 ID/암호 입력으로 여러 드라이브(D:~Z:)와 공유 프린터를 끊김 없이 순서대로 연결합니다.',
                  'Mount multiple drives (D:-Z:) and shared printers sequentially with one credential set.'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            aria-label={tx('닫기', 'Close')}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="batch-target-host" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {tx('대상 PC / NAS IP 또는 호스트명', 'Target Host / NAS IP or Name')}
                </label>
                <input
                  id="batch-target-host"
                  type="text"
                  value={targetHost}
                  onChange={(e) => setTargetHost(e.target.value)}
                  placeholder={exampleHostIp}
                  className="w-full px-3 py-2 text-xs tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {hostPresets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {hostPresets.map((preset) => (
                      <button
                        key={preset.host}
                        type="button"
                        onClick={() => {
                          if (preset.shares.length > 0) {
                            applySharesForHost(preset.host, preset.shares, {
                              authMode: preset.authMode,
                              username: preset.username,
                              password: preset.password,
                              noticeLabel: preset.hostName,
                            });
                          } else {
                            setTargetHost(preset.host);
                            if (preset.authMode) setAuthMode(preset.authMode);
                            if (preset.username) setUsername(preset.username);
                            if (preset.password) setPassword(preset.password);
                          }
                        }}
                        className="ahbi-btn-secondary px-2 py-0.5 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-indigo-400 cursor-pointer tabular-data"
                      >
                        {preset.hostName} ({preset.host})
                        {preset.shares.length > 0 ? ` · ${preset.shares.length}${tx('폴더', ' shares')}` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {tx('공통 인증 방식', 'Shared Auth Mode')}
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setAuthMode('account')}
                    className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      authMode === 'account'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tx('보안 계정', 'Account')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode('guest')}
                    className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      authMode === 'guest'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tx('게스트(무암호)', 'Guest')}
                  </button>
                </div>
              </div>
            </div>

            {authMode === 'account' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 ahbi-collapse-enter">
                <div>
                  <label htmlFor="batch-cred-user" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {tx('사용자 ID (cmdkey 자동 등록)', 'Username (Auto cmdkey)')}
                  </label>
                  <input
                    id="batch-cred-user"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={tx('예: admin 또는 office_user', 'e.g. admin')}
                    className="w-full px-3 py-2 text-xs tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="batch-cred-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {tx('비밀번호', 'Password')}
                  </label>
                  <div className="relative">
                    <input
                      id="batch-cred-pass"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3 py-2 pr-9 text-xs tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? tx('비밀번호 숨기기', 'Hide password') : tx('비밀번호 표시', 'Show password')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 overflow-hidden">
              <button
                id="btn-batch-toggle-probe"
                type="button"
                aria-expanded={probeSectionOpen}
                onClick={() => setProbeSectionOpen((v) => !v)}
                className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <span>{tx('TCP 445 포트 연결 사전 점검 (선택 사항)', 'TCP 445 Port Pre-Check (Optional)')}</span>
                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 ahbi-timeline-chevron ${probeSectionOpen ? 'ahbi-timeline-chevron-open' : ''}`} />
              </button>
              {probeSectionOpen && (
                <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/70 dark:border-slate-800 ahbi-collapse-enter">
                  <Port445ProbeBar targetHost={targetHost} autoProbe={false} />
                </div>
              )}
            </div>
          </div>

          {fetchMsg && (
            <div
              className={`px-3.5 py-2 rounded-lg border text-xs ahbi-collapse-enter ${
                fetchMsg.type === 'ok'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
              }`}
            >
              {fetchMsg.text}
            </div>
          )}

          {/* Multi-share queue */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <FolderPlus className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{tx('공유폴더 연결 목록', 'Shared Folders Queue')} ({shareQueue.length})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  id="btn-batch-fetch-shares"
                  type="button"
                  disabled={isLoadingShares || isRunning || !targetHost.trim()}
                  onClick={() => void handleFetchRemoteShares()}
                  className={`ahbi-btn-secondary px-2.5 py-1 text-[11px] font-semibold rounded-md border border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                    isLoadingShares ? 'ahbi-btn-busy' : ''
                  }`}
                >
                  {isLoadingShares ? (
                    <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                  ) : (
                    <Search className="w-3 h-3" />
                  )}
                  <span>{tx('공유 목록 불러오기', 'Fetch Shares')}</span>
                </button>
                <button
                  id="btn-batch-add-share"
                  type="button"
                  disabled={isRunning}
                  onClick={handleAddShareRow}
                  className="ahbi-btn-secondary px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3 h-3" />
                  {tx('추가', 'Add')}
                </button>
              </div>
            </div>
            <div className="p-3 space-y-2">
              {shareQueue.map((item, idx) => {
                const isDupLetter = duplicateDriveLetters.has(item.driveLetter.toUpperCase());
                const rowResult = resultById.get(item.id);
                return (
                  <div key={item.id} className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={tx(`드라이브 문자 ${idx + 1}`, `Drive letter ${idx + 1}`)}
                      value={item.driveLetter}
                      onChange={(e) =>
                        setShareQueue((prev) =>
                          prev.map((row) => (row.id === item.id ? { ...row, driveLetter: e.target.value } : row))
                        )
                      }
                      className={`w-20 px-2 py-1.5 text-xs tabular-data font-semibold bg-white dark:bg-slate-900 border rounded-md text-slate-900 dark:text-slate-100 ${
                        isDupLetter ? 'border-amber-500 ring-1 ring-amber-500/40' : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {DRIVE_LETTERS.map((l) => (
                        <option key={l} value={l}>{l}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={item.shareName}
                      onChange={(e) =>
                        setShareQueue((prev) =>
                          prev.map((row) => (row.id === item.id ? { ...row, shareName: e.target.value } : row))
                        )
                      }
                      placeholder={tx('공유폴더명 (예: Public, WorkDocs)', 'Share name (e.g. Public)')}
                      className="flex-1 min-w-[160px] px-3 py-1.5 text-xs tabular-data bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    {isDupLetter && (
                      <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                        {tx('문자 중복', 'Duplicate')}
                      </span>
                    )}
                    {rowResult && (
                      <button
                        type="button"
                        onClick={() => focusTimelineRow(item.id, true)}
                        className={`text-[11px] font-semibold whitespace-nowrap cursor-pointer hover:underline ${
                          rowResult.status === 'success'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : rowResult.status === 'error'
                              ? 'text-rose-700 dark:text-rose-400'
                              : rowResult.status === 'running'
                                ? 'text-indigo-700 dark:text-indigo-300'
                                : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {rowResult.status === 'success'
                          ? tx('✓ 성공', '✓ OK')
                          : rowResult.status === 'error'
                            ? tx('✗ 실패', '✗ Err')
                            : rowResult.status === 'running'
                              ? tx('진행 중', 'Running')
                              : tx('대기', 'Wait')}
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={item.persistent}
                        onChange={(e) =>
                          setShareQueue((prev) =>
                            prev.map((row) => (row.id === item.id ? { ...row, persistent: e.target.checked } : row))
                          )
                        }
                        className="rounded border-slate-300 dark:border-slate-700 text-indigo-600"
                      />
                      {tx('재부팅 유지', 'Persist')}
                    </label>
                    <button
                      type="button"
                      disabled={isRunning || shareQueue.length <= 1}
                      onClick={() => setShareQueue((prev) => prev.filter((row) => row.id !== item.id))}
                      aria-label={tx('항목 제거', 'Remove row')}
                      className="ahbi-btn-danger p-1.5 text-slate-400 hover:text-rose-500 rounded cursor-pointer disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Multi-printer queue (progressive disclosure) */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 overflow-hidden">
            <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <button
                id="btn-batch-toggle-printers"
                type="button"
                aria-expanded={printersSectionOpen}
                onClick={() => setPrintersSectionOpen((v) => !v)}
                className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{tx('공유 프린터 연결 목록 (선택)', 'Shared Printers Queue (Optional)')} ({printerQueue.length})</span>
                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 ahbi-timeline-chevron ${printersSectionOpen ? 'ahbi-timeline-chevron-open' : ''}`} />
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  id="btn-batch-fetch-printers"
                  type="button"
                  disabled={isLoadingPrinters || isRunning || !targetHost.trim()}
                  onClick={() => void handleFetchRemotePrinters()}
                  className={`ahbi-btn-secondary px-2.5 py-1 text-[11px] font-semibold rounded-md border border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                    isLoadingPrinters ? 'ahbi-btn-busy' : ''
                  }`}
                >
                  {isLoadingPrinters ? (
                    <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                  ) : (
                    <Search className="w-3 h-3" />
                  )}
                  <span>{tx('프린터 불러오기', 'Fetch Printers')}</span>
                </button>
                <button
                  id="btn-batch-add-printer"
                  type="button"
                  disabled={isRunning}
                  onClick={handleAddPrinterRow}
                  className="ahbi-btn-secondary px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3 h-3" />
                  {tx('추가', 'Add')}
                </button>
              </div>
            </div>
            {printersSectionOpen && (
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 ahbi-collapse-enter">
              {printerQueue.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tx('선택 사항: 프린터를 함께 연결하려면 [프린터 불러오기] 또는 [추가]를 누르세요.', 'Optional: click Fetch Printers or Add to connect shared printers in the same pass.')}
                </p>
              ) : (
                printerQueue.map((item) => {
                  const rowResult = resultById.get(item.id);
                  return (
                    <div key={item.id} className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={item.shareOrUnc}
                        onChange={(e) =>
                          setPrinterQueue((prev) =>
                            prev.map((row) => (row.id === item.id ? { ...row, shareOrUnc: e.target.value } : row))
                          )
                        }
                        placeholder={tx('공유명 또는 \\\\IP\\프린터명', 'Share name or \\\\IP\\Printer')}
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs tabular-data bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {rowResult && (
                        <button
                          type="button"
                          onClick={() => focusTimelineRow(item.id, true)}
                          className={`text-[11px] font-semibold whitespace-nowrap cursor-pointer hover:underline ${
                            rowResult.status === 'success'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : rowResult.status === 'error'
                                ? 'text-rose-700 dark:text-rose-400'
                                : rowResult.status === 'running'
                                  ? 'text-indigo-700 dark:text-indigo-300'
                                  : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {rowResult.status === 'success'
                            ? tx('✓ 성공', '✓ OK')
                            : rowResult.status === 'error'
                              ? tx('✗ 실패', '✗ Err')
                              : rowResult.status === 'running'
                                ? tx('진행 중', 'Running')
                                : tx('대기', 'Wait')}
                        </button>
                      )}
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={item.setDefault}
                          onChange={(e) =>
                            setPrinterQueue((prev) =>
                              prev.map((row) => (row.id === item.id ? { ...row, setDefault: e.target.checked } : row))
                            )
                          }
                          className="rounded border-slate-300 dark:border-slate-700 text-indigo-600"
                        />
                        {tx('기본 프린터', 'Default')}
                      </label>
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => setPrinterQueue((prev) => prev.filter((row) => row.id !== item.id))}
                        aria-label={tx('프린터 제거', 'Remove printer')}
                        className="ahbi-btn-danger p-1.5 text-slate-400 hover:text-rose-500 rounded cursor-pointer disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
            )}
          </section>

          {onSaveQueueToProfile && saveProfileOpen && (
            <section
              id="batch-save-profile-panel"
              className="rounded-xl border border-indigo-500/35 bg-indigo-500/5 dark:bg-indigo-500/10 p-4 space-y-3 ahbi-collapse-enter"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <Save className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>{tx('현재 대기열을 사용장소 프로필(.location.json)로 저장', 'Save Queue to Location Profile (.location.json)')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSaveProfileOpen(false)}
                  className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {tx('접기', 'Hide')}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  id="input-batch-profile-name"
                  type="text"
                  value={saveProfileName}
                  onChange={(e) => setSaveProfileName(e.target.value)}
                  placeholder={tx('장소 이름 (예: 본사 사무실, A고객사)', 'Location name (e.g. Main Office)')}
                  className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <input
                  id="input-batch-profile-desc"
                  type="text"
                  value={saveProfileDesc}
                  onChange={(e) => setSaveProfileDesc(e.target.value)}
                  placeholder={tx('메모 (선택 사항)', 'Description (optional)')}
                  className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span>
                  {tx(
                    `저장 대상: ${targetHost.trim() || '-'} · 공유폴더 ${validShares.length}개 (AES-256-GCM 암호화)`,
                    `Will save: ${targetHost.trim() || '-'} · ${validShares.length} share(s) (AES-256-GCM encrypted)`
                  )}
                </span>
                <button
                  id="btn-batch-confirm-save-profile"
                  type="button"
                  disabled={isSavingProfile || !saveProfileName.trim() || validShares.length === 0 || !targetHost.trim()}
                  onClick={() => void handleSaveQueueProfile()}
                  className="ahbi-btn-primary px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSavingProfile && <span className="ahbi-btn-spinner ahbi-btn-spinner-sm" aria-hidden="true" />}
                  <span>{tx('프로필 저장', 'Save Profile')}</span>
                </button>
              </div>
            </section>
          )}

          {results.length > 0 && (() => {
            const totalCount = results.length;
            const successCount = results.filter((r) => r.status === 'success').length;
            const errorCount = results.filter((r) => r.status === 'error').length;
            const cancelledCount = results.filter((r) => r.status === 'cancelled').length;
            const finishedCount = successCount + errorCount + cancelledCount;
            const pendingCount = results.filter((r) => r.status === 'pending').length;
            const runningRow = results.find((r) => r.status === 'running');
            const runningSubRatio = (() => {
              if (!runningRow?.subSteps?.length) return 0.35;
              const subDone = runningRow.subSteps.filter((st) => st.status === 'success' || st.status === 'error').length;
              const subActive = runningRow.subSteps.some((st) => st.status === 'running') ? 0.5 : 0;
              return Math.min(0.92, Math.max(0.18, (subDone + subActive) / runningRow.subSteps.length));
            })();
            const progressRatio =
              totalCount === 0
                ? 0
                : Math.min(1, (finishedCount + (runningRow ? runningSubRatio : 0)) / totalCount);
            const progressPct = Math.round(
              ((finishedCount + (runningRow && isRunning ? runningSubRatio * 0.85 : 0)) / Math.max(1, totalCount)) * 100
            );
            const fillColorClass = isRunning
              ? 'bg-indigo-600 ahbi-batch-progress-fill-active'
              : errorCount === 0 && cancelledCount === 0
                ? 'bg-emerald-600'
                : successCount > 0
                  ? 'bg-amber-500'
                  : cancelledCount > 0 && errorCount === 0
                    ? 'bg-slate-500'
                    : 'bg-rose-600';

            const effectiveFilter =
              statusFilter === 'pending' && pendingCount === 0
                ? 'all'
                : statusFilter === 'cancelled' && cancelledCount === 0
                  ? 'all'
                  : statusFilter;
            const filteredResults = results.filter((r) => {
              if (effectiveFilter === 'all') return true;
              if (effectiveFilter === 'pending') return r.status === 'pending' || r.status === 'running';
              return r.status === effectiveFilter;
            });
            const anyExpanded = filteredResults.some((r) => Boolean(expandedRowIds[r.id]));
            const toggleAllExpanded = () => {
              const nextOpen = !anyExpanded;
              const map: Record<string, boolean> = { ...expandedRowIds };
              for (const r of filteredResults) {
                map[r.id] = nextOpen;
              }
              setExpandedRowIds(map);
            };
            const activeElapsedDisplay = isRunning ? liveElapsedMs : elapsedMs;

            return (
              <section
                ref={resultsSectionRef}
                id="batch-setup-results"
                aria-label={tx('일괄 연결 실행 타임라인', 'Batch Connection Timeline')}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 overflow-hidden ahbi-collapse-enter"
              >
                <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/60 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {isRunning ? (
                        <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                      ) : errorCount === 0 ? (
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 ahbi-check-draw" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {isRunning
                            ? tx(
                                `실행 타임라인 진행 중 (${finishedCount}/${totalCount})`,
                                `Running Timeline (${finishedCount}/${totalCount})`
                              )
                            : errorCount === 0 && cancelledCount === 0
                              ? tx(
                                  `전체 연결 성공 (${successCount}/${totalCount})`,
                                  `All Connected (${successCount}/${totalCount})`
                                )
                              : tx(
                                  `실행 결과: 성공 ${successCount}건 · 실패 ${errorCount}건${cancelledCount > 0 ? ` · 취소 ${cancelledCount}건` : ''}`,
                                  `Completed: ${successCount} succeeded · ${errorCount} failed${cancelledCount > 0 ? ` · ${cancelledCount} cancelled` : ''}`
                                )}
                        </div>
                        {isRunning && runningRow && (
                          <div className="text-[11px] text-indigo-700 dark:text-indigo-300 truncate tabular-data">
                            {runningRow.label}
                            {runningRow.phaseText ? ` · ${runningRow.phaseText}` : ''}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {activeElapsedDisplay !== null && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-data">
                          <Clock className="w-3 h-3" />
                          <span>{(activeElapsedDisplay / 1000).toFixed(1)}s</span>
                        </span>
                      )}
                      <span className="tabular-data text-xs font-bold text-indigo-700 dark:text-indigo-300">
                        {progressPct}%
                      </span>
                      {!isRunning && errorCount > 0 && (
                        <button
                          id="btn-batch-retry-failed"
                          type="button"
                          onClick={() => void handleRetryFailed()}
                          className="ahbi-btn-secondary ahbi-btn-icon-spin px-2.5 py-1 text-[11px] font-semibold rounded-md border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{tx(`실패 ${errorCount}건 재시도`, `Retry Failed (${errorCount})`)}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progressPct}
                      className="ahbi-batch-progress-track bg-slate-200 dark:bg-slate-800"
                    >
                      <div
                        className={`ahbi-batch-progress-fill ${fillColorClass}`}
                        style={{ transform: `scaleX(${progressRatio})` }}
                      />
                    </div>

                    {/* Interactive step-by-step jump strip */}
                    <div
                      className="grid gap-1"
                      style={{ gridTemplateColumns: `repeat(${Math.max(1, results.length)}, minmax(0, 1fr))` }}
                      aria-label={tx('항목별 상태 이동 바', 'Per-item progress jump strip')}
                    >
                      {results.map((r, i) => {
                        const segCls =
                          r.status === 'success'
                            ? 'bg-emerald-500 hover:bg-emerald-400'
                            : r.status === 'error'
                              ? 'bg-rose-500 hover:bg-rose-400'
                              : r.status === 'running'
                                ? 'bg-indigo-500 hover:bg-indigo-400'
                                : r.status === 'cancelled'
                                  ? 'bg-amber-400 dark:bg-amber-600 hover:bg-amber-300'
                                  : 'bg-slate-300 dark:bg-slate-700 hover:bg-slate-400 dark:hover:bg-slate-600';
                        const statusWord =
                          r.status === 'success'
                            ? tx('성공', 'Success')
                            : r.status === 'error'
                              ? tx('실패', 'Failed')
                              : r.status === 'running'
                                ? tx('실행 중', 'Running')
                                : r.status === 'cancelled'
                                  ? tx('취소됨', 'Cancelled')
                                  : tx('대기', 'Pending');
                        return (
                          <button
                            key={`seg-${r.id}`}
                            type="button"
                            title={`${String(i + 1).padStart(2, '0')}. ${r.label} — ${statusWord}`}
                            aria-label={`${String(i + 1).padStart(2, '0')}. ${r.label} (${statusWord})`}
                            onClick={() => {
                              if (statusFilter !== 'all' && statusFilter !== r.status) {
                                setStatusFilter('all');
                              }
                              focusTimelineRow(r.id, true);
                            }}
                            className={`ahbi-segment-tile h-2 rounded-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${segCls}`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Interactive status filter tabs & expand/collapse all */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div
                      role="tablist"
                      aria-label={tx('타임라인 결과 필터', 'Timeline result filter')}
                      className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-semibold"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveFilter === 'all'}
                        onClick={() => setStatusFilter('all')}
                        className={`px-2 py-1 rounded-md cursor-pointer tabular-data transition-colors ${
                          effectiveFilter === 'all'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {tx(`전체 ${totalCount}`, `All ${totalCount}`)}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveFilter === 'success'}
                        onClick={() => setStatusFilter('success')}
                        className={`px-2 py-1 rounded-md cursor-pointer tabular-data transition-colors ${
                          effectiveFilter === 'success'
                            ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300'
                        }`}
                      >
                        {tx(`성공 ${successCount}`, `OK ${successCount}`)}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveFilter === 'error'}
                        onClick={() => setStatusFilter('error')}
                        className={`px-2 py-1 rounded-md cursor-pointer tabular-data transition-colors ${
                          effectiveFilter === 'error'
                            ? 'bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-400 shadow-sm'
                            : errorCount > 0
                              ? 'text-rose-600 dark:text-rose-400 hover:text-rose-700'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {tx(`실패 ${errorCount}`, `Failed ${errorCount}`)}
                      </button>
                      {pendingCount > 0 && (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={effectiveFilter === 'pending'}
                          onClick={() => setStatusFilter('pending')}
                          className={`px-2 py-1 rounded-md cursor-pointer tabular-data transition-colors ${
                            effectiveFilter === 'pending'
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {tx(`대기 ${pendingCount}`, `Wait ${pendingCount}`)}
                        </button>
                      )}
                      {cancelledCount > 0 && (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={effectiveFilter === 'cancelled'}
                          onClick={() => setStatusFilter('cancelled')}
                          className={`px-2 py-1 rounded-md cursor-pointer tabular-data transition-colors ${
                            effectiveFilter === 'cancelled'
                              ? 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-300 shadow-sm'
                              : 'text-amber-600 dark:text-amber-400 hover:text-amber-700'
                          }`}
                        >
                          {tx(`취소 ${cancelledCount}`, `Cancelled ${cancelledCount}`)}
                        </button>
                      )}
                    </div>

                    <button
                      id="btn-batch-toggle-all-steps"
                      type="button"
                      onClick={toggleAllExpanded}
                      className="px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <ChevronDown className={`w-3 h-3 ahbi-timeline-chevron ${anyExpanded ? 'ahbi-timeline-chevron-open' : ''}`} />
                      <span>{anyExpanded ? tx('세부 단계 모두 접기', 'Collapse All') : tx('세부 단계 모두 펼치기', 'Expand All')}</span>
                    </button>
                  </div>
                </div>

                {filteredResults.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    {tx('선택한 상태에 해당하는 항목이 없습니다.', 'No items match the selected filter.')}
                  </div>
                ) : (
                  <ol className="p-4 space-y-2.5">
                    {filteredResults.map((row) => {
                      const originalIndex = results.findIndex((item) => item.id === row.id);
                      const isLast = row.id === filteredResults[filteredResults.length - 1]?.id;
                      const isRunningRow = row.status === 'running';
                      const isSuccessRow = row.status === 'success';
                      const isErrorRow = row.status === 'error';
                      const isExpanded = Boolean(expandedRowIds[row.id]);
                      const subSteps = row.subSteps || [];
                      const subDoneCount = subSteps.filter((st) => st.status === 'success').length;
                      const subFailStep = subSteps.find((st) => st.status === 'error');

                      const railColor = isSuccessRow
                        ? 'bg-emerald-500/60'
                        : isErrorRow
                          ? 'bg-rose-500/50'
                          : isRunningRow
                            ? 'bg-indigo-500/60'
                            : 'bg-slate-200 dark:bg-slate-700';

                      const cardSurfaceClass = isRunningRow
                        ? 'border-indigo-500/50 bg-indigo-500/8 dark:bg-indigo-500/12'
                        : isSuccessRow
                          ? 'border-emerald-500/35 bg-emerald-500/5 dark:bg-emerald-500/10'
                          : isErrorRow
                            ? 'border-rose-500/45 bg-rose-500/8 dark:bg-rose-500/12 ahbi-timeline-error-pop'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40';

                      return (
                        <li
                          key={row.id}
                          ref={(el) => {
                            rowRefs.current[row.id] = el;
                            if (isRunningRow) {
                              activeRowRef.current = el;
                            }
                          }}
                          className="relative flex items-stretch gap-3 ahbi-timeline-row-enter"
                        >
                          <div className="relative flex flex-col items-center shrink-0 pt-2.5">
                            <div
                              className={`w-7 h-7 rounded-full border flex items-center justify-center z-10 transition-colors ${
                                isRunningRow
                                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 ahbi-timeline-halo'
                                  : isSuccessRow
                                    ? 'border-emerald-500 bg-emerald-500 text-white'
                                    : isErrorRow
                                      ? 'border-rose-500 bg-rose-500 text-white'
                                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {isRunningRow ? (
                                <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                              ) : isSuccessRow ? (
                                <Check className="w-3.5 h-3.5 ahbi-check-draw" />
                              ) : isErrorRow ? (
                                <XCircle className="w-3.5 h-3.5" />
                              ) : (
                                <span className="tabular-data text-[10px] font-bold">
                                  {String((originalIndex >= 0 ? originalIndex : 0) + 1).padStart(2, '0')}
                                </span>
                              )}
                            </div>
                            {!isLast && (
                              <div
                                aria-hidden="true"
                                className={`w-0.5 flex-1 min-h-[14px] mt-1 rounded-full transition-colors ${railColor}`}
                              />
                            )}
                          </div>

                          <div className={`flex-1 min-w-0 rounded-lg border transition-colors ${cardSurfaceClass}`}>
                            <div className="px-3.5 py-2.5 flex items-start justify-between gap-2">
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  setExpandedRowIds((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
                                }
                                className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {row.kind === 'share' ? (
                                      <FolderPlus className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                                    ) : (
                                      <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                                    )}
                                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-data truncate">
                                      {row.label}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0 text-[11px] tabular-data">
                                    {subSteps.length > 0 && (
                                      <span className="text-slate-500 dark:text-slate-400">
                                        {subDoneCount}/{subSteps.length}
                                        {subFailStep ? tx(' (실패)', ' (Err)') : ''}
                                      </span>
                                    )}
                                    {row.durationMs !== undefined && (
                                      <span className="text-slate-500 dark:text-slate-400">
                                        {formatDurationCompact(row.durationMs)}
                                      </span>
                                    )}
                                    <span
                                      className={`font-bold ${
                                        isRunningRow
                                          ? 'text-indigo-700 dark:text-indigo-300'
                                          : isSuccessRow
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : isErrorRow
                                              ? 'text-rose-700 dark:text-rose-400'
                                              : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      {isRunningRow
                                        ? tx('연결 중', 'Running')
                                        : isSuccessRow
                                          ? tx('성공', 'Success')
                                          : isErrorRow
                                            ? tx('실패', 'Failed')
                                            : row.status === 'cancelled'
                                              ? tx('취소됨', 'Cancelled')
                                              : tx('대기', 'Pending')}
                                    </span>
                                    <ChevronDown
                                      className={`w-3.5 h-3.5 text-slate-400 ahbi-timeline-chevron ${
                                        isExpanded ? 'ahbi-timeline-chevron-open' : ''
                                      }`}
                                    />
                                  </div>
                                </div>

                                {(row.phaseText || row.detail) && (
                                  <p
                                    className={`mt-1 text-[11px] leading-relaxed break-words ${
                                      isErrorRow
                                        ? 'text-rose-700 dark:text-rose-300 font-medium'
                                        : isSuccessRow
                                          ? 'text-emerald-700 dark:text-emerald-300'
                                          : isRunningRow
                                            ? 'text-indigo-700 dark:text-indigo-300'
                                            : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {row.detail || row.phaseText}
                                  </p>
                                )}

                                {!isExpanded && subSteps.length > 0 && (
                                  <div
                                    className="mt-2 grid gap-1"
                                    style={{ gridTemplateColumns: `repeat(${subSteps.length}, minmax(0, 1fr))` }}
                                  >
                                    {subSteps.map((st) => (
                                      <div key={st.id} title={`${st.title}${st.error ? `: ${st.error}` : ''}`} className="space-y-0.5 min-w-0">
                                        <div
                                          className={`h-1.5 rounded-full transition-colors ${
                                            st.status === 'success'
                                              ? 'bg-emerald-500'
                                              : st.status === 'error'
                                                ? 'bg-rose-500'
                                                : st.status === 'running'
                                                  ? 'bg-indigo-500'
                                                  : 'bg-slate-200 dark:bg-slate-700'
                                          }`}
                                        />
                                        <div className="text-[10px] truncate text-slate-500 dark:text-slate-400">
                                          {st.title}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </button>

                              {!isRunning && (isErrorRow || row.status === 'cancelled' || (isSuccessRow && row.kind === 'share' && onOpenDrive && row.retryShare)) && (
                                <div className="flex flex-wrap items-center justify-end gap-1 shrink-0 pt-0.5">
                                  {isErrorRow && row.kind === 'printer' && isPointAndPrintRpcError(row.detail) && (
                                    <button
                                      id={`btn-batch-rpc-fix-${row.id}`}
                                      type="button"
                                      disabled={Boolean(rpcFixRowBusy)}
                                      onClick={() => void handleInlineRpcFix(row.id)}
                                      className="ahbi-btn-secondary px-2 py-1 text-[11px] font-semibold rounded border border-amber-500/45 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                                    >
                                      <ShieldAlert className="w-3 h-3" />
                                      <span>{rpcFixRowBusy === row.id ? tx('적용 중...', 'Fixing...') : tx('0x11b 해결', 'Fix 0x11b')}</span>
                                    </button>
                                  )}
                                  {(isErrorRow || row.status === 'cancelled') && (
                                    <button
                                      id={`btn-batch-retry-item-${row.id}`}
                                      type="button"
                                      onClick={() => void handleRetrySingleRow(row.id)}
                                      className="ahbi-btn-secondary ahbi-btn-icon-spin px-2 py-1 text-[11px] font-semibold rounded border border-rose-500/40 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-700 dark:text-rose-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>{row.status === 'cancelled' ? tx('실행', 'Run') : tx('재시도', 'Retry')}</span>
                                    </button>
                                  )}
                                  {isSuccessRow && row.kind === 'share' && onOpenDrive && row.retryShare && (
                                    <button
                                      id={`btn-batch-open-drive-${row.id}`}
                                      type="button"
                                      onClick={() => onOpenDrive(`${row.retryShare!.driveLetter}\\`)}
                                      className="ahbi-btn-secondary px-2 py-1 text-[11px] font-semibold rounded border border-emerald-500/40 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>{tx('열기', 'Open')}</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            {isExpanded && (
                              <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/70 dark:border-slate-800/80 ahbi-substep-enter">
                                {subSteps.length === 0 ? (
                                  <p className="py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                    {tx('아직 세부 단계가 시작되지 않았습니다. 순서가 되면 실시간으로 표시됩니다.', 'Detailed steps will appear here as this item runs.')}
                                  </p>
                                ) : (
                                  <ol className="space-y-1.5 pt-1.5">
                                    {subSteps.map((st, sIdx) => {
                                      const stepTime = formatDurationCompact(st.durationMs);
                                      return (
                                        <li
                                          key={st.id}
                                          className={`flex items-start gap-2.5 px-2.5 py-1.5 rounded-md border text-[11px] ${
                                            st.status === 'error'
                                              ? 'border-rose-500/35 bg-rose-500/10 text-rose-900 dark:text-rose-200'
                                              : st.status === 'running'
                                                ? 'border-indigo-500/35 bg-indigo-500/10 text-indigo-900 dark:text-indigo-200'
                                                : st.status === 'success'
                                                  ? 'border-emerald-500/25 bg-white/80 dark:bg-slate-900/70 text-slate-700 dark:text-slate-200'
                                                  : 'border-slate-200/70 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 text-slate-400 dark:text-slate-500'
                                          }`}
                                        >
                                          <div className="mt-0.5 shrink-0" aria-hidden="true">
                                            {st.status === 'running' ? (
                                              <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" />
                                            ) : st.status === 'success' ? (
                                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                            ) : st.status === 'error' ? (
                                              <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                                            ) : (
                                              <span className="inline-block w-3 h-3 rounded-full border border-slate-300 dark:border-slate-700" />
                                            )}
                                          </div>
                                          <div className="flex-1 min-w-0">
                                            <div className="flex items-center justify-between gap-2">
                                              <span className="font-semibold">
                                                <span className="tabular-data opacity-70 mr-1">
                                                  {String(sIdx + 1).padStart(2, '0')}.
                                                </span>
                                                {st.title}
                                              </span>
                                              <span className="tabular-data text-[10px] shrink-0 opacity-85">
                                                {st.status === 'running'
                                                  ? tx('진행 중', 'Running')
                                                  : st.status === 'success'
                                                    ? stepTime || tx('성공', 'OK')
                                                    : st.status === 'error'
                                                      ? tx('실패', 'Failed')
                                                      : tx('대기', 'Pending')}
                                              </span>
                                            </div>
                                            {st.detail && (
                                              <p className="mt-0.5 text-[10px] opacity-80 break-words">{st.detail}</p>
                                            )}
                                            {st.output && st.status === 'success' && (
                                              <p className="mt-0.5 text-[10px] font-mono text-emerald-700 dark:text-emerald-400 break-all">
                                                {st.output}
                                              </p>
                                            )}
                                            {st.error && (
                                              <p className="mt-1 text-[10px] font-medium text-rose-700 dark:text-rose-300 break-words">
                                                {st.error}
                                              </p>
                                            )}
                                          </div>
                                        </li>
                                      );
                                    })}
                                  </ol>
                                )}
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            );
          })()}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-400 tabular-data">
            {hasValidDuplicateLetter ? (
              <span className="font-semibold text-amber-700 dark:text-amber-300">
                {tx(
                  `중복 드라이브 문자(${Array.from(validDuplicateDriveLetters).join(', ')})를 수정하세요.`,
                  `Resolve duplicate drive letter(s): ${Array.from(validDuplicateDriveLetters).join(', ')}.`
                )}
              </span>
            ) : isRunning
              ? tx(
                  `실행 경과 ${(liveElapsedMs / 1000).toFixed(1)}초`,
                  `Elapsed ${(liveElapsedMs / 1000).toFixed(1)}s`
                )
              : elapsedMs !== null
                ? tx(`완료 (${(elapsedMs / 1000).toFixed(1)}초 소요)`, `Done in ${(elapsedMs / 1000).toFixed(1)}s`)
                : tx(
                    `대기: 공유폴더 ${validShares.length}개 · 프린터 ${validPrinters.length}대`,
                    `Queued: ${validShares.length} share(s) · ${validPrinters.length} printer(s)`
                  )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onSaveQueueToProfile && !isRunning && (
              <button
                id="btn-batch-save-profile"
                type="button"
                disabled={validShares.length === 0 || !targetHost.trim()}
                onClick={() => {
                  if (!saveProfileOpen && !saveProfileName.trim()) {
                    const matchedPreset = hostPresets.find(
                      (p) => p.host.toLowerCase() === targetHost.trim().toLowerCase()
                    );
                    setSaveProfileName(matchedPreset?.hostName || targetHost.trim());
                  }
                  setSaveProfileOpen((v) => !v);
                }}
                className="ahbi-btn-secondary px-3 py-2 text-xs font-semibold rounded-lg border border-indigo-500/35 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5 shrink-0" />
                <span>{tx('프로필 저장', 'Save to Profile')}</span>
              </button>
            )}
            {isRunning && (
              <button
                id="btn-batch-cancel"
                type="button"
                disabled={isCancelling}
                onClick={handleRequestCancelBatch}
                className="ahbi-btn-secondary px-4 py-2 text-xs font-semibold rounded-lg border border-rose-500/45 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Square className="w-3 h-3 fill-current shrink-0" />
                <span>{isCancelling ? tx('취소 요청됨...', 'Cancelling...') : tx('실행 취소', 'Cancel')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={isRunning}
              onClick={onClose}
              className="ahbi-btn-secondary px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
            >
              {tx('닫기', 'Close')}
            </button>
            <button
              id="btn-execute-batch-setup"
              type="button"
              disabled={!canExecute}
              aria-busy={isRunning}
              onClick={() => void handleExecuteBatch()}
              className={`ahbi-btn-primary px-5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                isRunning ? 'ahbi-btn-busy ahbi-btn-busy-wave' : ''
              }`}
            >
              {isRunning ? (
                <span className="ahbi-btn-spinner" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {isRunning
                  ? tx('일괄 연결 실행 중...', 'Running Batch Connect...')
                  : tx('일괄 원클릭 연결 실행', 'Run Batch Connect (1-Click)')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
