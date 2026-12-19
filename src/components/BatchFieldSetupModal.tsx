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
  AlertTriangle,
  Layers,
  Eye,
  EyeOff,
} from 'lucide-react';
import { AuthMode, DiscoveredPeer, MountedDrive, PortableHostShareEntry } from '@/types/share';
import { shareBridge } from '@/services/shareBridge';
import {
  connectSharedPrinter,
  listRemotePrinters,
  registerTempCmdkeyCredential,
} from '@/services/fieldToolsBridge';
import { Port445ProbeBar } from '@/components/Port445ProbeBar';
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

interface BatchStepResult {
  id: string;
  kind: 'share' | 'printer';
  label: string;
  status: 'pending' | 'running' | 'success' | 'error';
  detail?: string;
}

interface BatchFieldSetupModalProps {
  isOpen: boolean;
  peers: DiscoveredPeer[];
  existingMounts: MountedDrive[];
  portableShares?: PortableHostShareEntry[];
  defaultHost?: string;
  initialBatchPreset?: BatchFieldPreset | null;
  onClose: () => void;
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

export const BatchFieldSetupModal: React.FC<BatchFieldSetupModalProps> = ({
  isOpen,
  peers,
  existingMounts,
  portableShares = [],
  defaultHost = '',
  initialBatchPreset = null,
  onClose,
  onCompleted,
  onNotify,
}) => {
  const { tx } = useI18n();
  const [targetHost, setTargetHost] = useState(defaultHost);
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
  const [results, setResults] = useState<BatchStepResult[]>([]);
  const [fetchMsg, setFetchMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const appliedPresetKeyRef = useRef<string>('');
  const wasOpenRef = useRef<boolean>(false);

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
    }

    if (initialBatchPreset && appliedPresetKeyRef.current !== initialBatchPreset.key) {
      appliedPresetKeyRef.current = initialBatchPreset.key;
      setResults([]);
      setElapsedMs(null);
      applySharesForHost(initialBatchPreset.targetHost, initialBatchPreset.shareNames || [], {
        authMode: initialBatchPreset.authMode,
        username: initialBatchPreset.username,
        password: initialBatchPreset.password,
        noticeLabel: initialBatchPreset.sourceLabel || initialBatchPreset.targetHostName || initialBatchPreset.targetHost,
      });
    } else if (justOpened && !initialBatchPreset) {
      setFetchMsg(null);
      const seedHost = (defaultHost || targetHost || '').trim();
      if (defaultHost && !targetHost) {
        setTargetHost(defaultHost);
      }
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

  if (!isOpen) return null;

  const usedLetters = new Set([
    ...existingMounts.map((m) => m.driveLetter.toUpperCase()),
    ...shareQueue.map((s) => s.driveLetter.toUpperCase()),
  ]);

  const handleAddShareRow = () => {
    const nextLetter = pickNextFreeLetter(usedLetters);
    setShareQueue((prev) => [
      ...prev,
      { id: `sh-${Date.now()}-${prev.length}`, driveLetter: nextLetter, shareName: '', persistent: true },
    ]);
  };

  const handleAddPrinterRow = () => {
    setPrinterQueue((prev) => [
      ...prev,
      { id: `pr-${Date.now()}-${prev.length}`, shareOrUnc: '', setDefault: prev.length === 0 },
    ]);
  };

  const handleFetchRemoteShares = async () => {
    const host = targetHost.trim();
    if (!host) {
      setFetchMsg({ type: 'err', text: tx('먼저 대상 PC/NAS IP를 입력하세요.', 'Enter a target host/NAS IP first.') });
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
    const host = targetHost.trim();
    if (!host) {
      setFetchMsg({ type: 'err', text: tx('먼저 대상 PC IP를 입력하세요.', 'Enter a target PC IP first.') });
      return;
    }
    setIsLoadingPrinters(true);
    setFetchMsg(null);
    try {
      const res = await listRemotePrinters(host);
      if (res.success && res.printers.length > 0) {
        setPrinterQueue(
          res.printers.map((p, idx) => ({
            id: `pr-auto-${Date.now()}-${idx}`,
            shareOrUnc: p.uncPath || `\\\\${host}\\${p.shareName || p.name}`,
            setDefault: idx === 0,
          }))
        );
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
  const canExecute =
    !isRunning &&
    targetHost.trim().length > 0 &&
    (validShares.length > 0 || validPrinters.length > 0) &&
    (authMode === 'guest' || (username.trim().length > 0 && password.length > 0));

  const handleExecuteBatch = async () => {
    const host = targetHost.trim().replace(/^[\\/]+|[\\/]+$/g, '');
    if (!canExecute || !host) return;
    setIsRunning(true);
    setFetchMsg(null);
    const startMs = Date.now();

    const plan: BatchStepResult[] = [
      ...validShares.map((s) => ({
        id: s.id,
        kind: 'share' as const,
        label: `${s.driveLetter} → \\\\${host}\\${s.shareName.trim()}`,
        status: 'pending' as const,
      })),
      ...validPrinters.map((p) => {
        const unc = p.shareOrUnc.trim().startsWith('\\\\')
          ? p.shareOrUnc.trim()
          : `\\\\${host}\\${p.shareOrUnc.trim()}`;
        return {
          id: p.id,
          kind: 'printer' as const,
          label: `${unc}${p.setDefault ? tx(' (기본)', ' (Default)') : ''}`,
          status: 'pending' as const,
        };
      }),
    ];
    setResults(plan);

    let okCount = 0;
    let failCount = 0;

    if (authMode === 'account' && username.trim() && password) {
      await registerTempCmdkeyCredential({
        targetHost: host,
        username: username.trim(),
        password,
      }).catch(() => undefined);
    }

    for (const s of validShares) {
      setResults((prev) => prev.map((r) => (r.id === s.id ? { ...r, status: 'running' } : r)));
      const mountRes = await shareBridge.runClientOneClick(
        {
          targetHost: host,
          shareName: s.shareName.trim(),
          driveLetter: s.driveLetter,
          authMode,
          username: authMode === 'account' ? username.trim() : '',
          password: authMode === 'account' ? password : '',
          persistent: s.persistent,
        },
        () => undefined
      );
      if (mountRes.success) {
        okCount += 1;
        setResults((prev) =>
          prev.map((r) =>
            r.id === s.id
              ? { ...r, status: 'success', detail: tx('드라이브 연결 완료', 'Mounted') }
              : r
          )
        );
      } else {
        failCount += 1;
        const errStep = mountRes.steps.find((st) => st.status === 'error' && st.error);
        setResults((prev) =>
          prev.map((r) =>
            r.id === s.id
              ? { ...r, status: 'error', detail: errStep?.error || tx('연결 실패', 'Mount failed') }
              : r
          )
        );
      }
    }

    for (const p of validPrinters) {
      const unc = p.shareOrUnc.trim().startsWith('\\\\')
        ? p.shareOrUnc.trim()
        : `\\\\${host}\\${p.shareOrUnc.trim()}`;
      setResults((prev) => prev.map((r) => (r.id === p.id ? { ...r, status: 'running' } : r)));
      const pRes = await connectSharedPrinter(unc, p.setDefault);
      if (pRes.success) {
        okCount += 1;
        setResults((prev) =>
          prev.map((r) =>
            r.id === p.id ? { ...r, status: 'success', detail: pRes.message } : r
          )
        );
      } else {
        failCount += 1;
        setResults((prev) =>
          prev.map((r) =>
            r.id === p.id ? { ...r, status: 'error', detail: pRes.error || pRes.message } : r
          )
        );
      }
    }

    const totalMs = Date.now() - startMs;
    setElapsedMs(totalMs);
    setIsRunning(false);
    const summaryText = tx(
      `일괄 세팅 완료: 성공 ${okCount}건 · 실패 ${failCount}건 (${(totalMs / 1000).toFixed(1)}초)`,
      `Batch setup complete: ${okCount} succeeded · ${failCount} failed (${(totalMs / 1000).toFixed(1)}s)`
    );
    onNotify?.(summaryText);
    onCompleted?.({ okCount, failCount });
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
                  placeholder="192.168.0.10"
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

            <Port445ProbeBar targetHost={targetHost} autoProbe={false} />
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
              {shareQueue.map((item, idx) => (
                <div key={item.id} className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={tx(`드라이브 문자 ${idx + 1}`, `Drive letter ${idx + 1}`)}
                    value={item.driveLetter}
                    onChange={(e) =>
                      setShareQueue((prev) =>
                        prev.map((row) => (row.id === item.id ? { ...row, driveLetter: e.target.value } : row))
                      )
                    }
                    className="w-20 px-2 py-1.5 text-xs tabular-data font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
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
              ))}
            </div>
          </section>

          {/* Multi-printer queue */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <Printer className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{tx('공유 프린터 연결 목록', 'Shared Printers Queue')} ({printerQueue.length})</span>
              </div>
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
            <div className="p-3 space-y-2">
              {printerQueue.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tx('선택 사항: 프린터를 함께 연결하려면 [프린터 불러오기] 또는 [추가]를 누르세요.', 'Optional: click Fetch Printers or Add to connect shared printers in the same pass.')}
                </p>
              ) : (
                printerQueue.map((item) => (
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
                ))
              )}
            </div>
          </section>

          {results.length > 0 && (
            <section id="batch-setup-results" className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden ahbi-collapse-enter">
              {results.map((row) => (
                <div key={row.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs bg-white dark:bg-slate-900">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {row.status === 'running' ? (
                      <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                    ) : row.status === 'success' ? (
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 ahbi-check-draw" />
                    ) : row.status === 'error' ? (
                      <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0 ml-1 mr-1" />
                    )}
                    <span className="font-semibold text-slate-800 dark:text-slate-100 tabular-data truncate">
                      {row.label}
                    </span>
                  </div>
                  <span
                    className={`text-[11px] truncate max-w-[240px] ${
                      row.status === 'success'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : row.status === 'error'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {row.detail ||
                      (row.status === 'running'
                        ? tx('연결 중...', 'Connecting...')
                        : tx('대기 중', 'Pending'))}
                  </span>
                </div>
              ))}
            </section>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-400 tabular-data">
            {elapsedMs !== null
              ? tx(`완료 (${(elapsedMs / 1000).toFixed(1)}초 소요)`, `Done in ${(elapsedMs / 1000).toFixed(1)}s`)
              : tx(
                  `대기: 공유폴더 ${validShares.length}개 · 프린터 ${validPrinters.length}대`,
                  `Queued: ${validShares.length} share(s) · ${validPrinters.length} printer(s)`
                )}
          </div>
          <div className="flex items-center gap-2">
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
