import React, { useState, useRef, useEffect } from 'react';
import { FolderOpen, Play, Copy, Check, QrCode, Trash2, RefreshCw, ExternalLink, Clock, Wrench, Plus, ShieldCheck } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  HostConfig,
  ActiveShare,
  PipelineStep,
  LocalNetworkInfo,
  OsNetworkPolicyStatus,
  PeerAccountGrant,
  ShareAccessScope,
} from '@/types/share';
import {
  generateSecureSharePassword,
  generateUniquePeerUsername,
  resolveActiveShareUncPath,
  validateAccountUsername,
  validateShareName,
  validateFolderPath,
  validateIsolatedFolderPath,
} from '@/utils/connectionCode';
import { buildHostGuestUnlockBatchScript } from '@/services/powershellEngine';
import { PipelineTracker } from './PipelineTracker';
import { PresetPasswordGrid } from './PresetPasswordGrid';
import { EmptyPasswordPolicyToggle } from './EmptyPasswordPolicyToggle';
import { useI18n } from '@/i18n/I18nContext';

interface HostPanelProps {
  netInfo: LocalNetworkInfo;
  shares: ActiveShare[];
  steps: PipelineStep[];
  isExecuting: boolean;
  isRefreshing?: boolean;
  nowMs?: number;
  policyStatus?: OsNetworkPolicyStatus | null;
  isTogglingEmptyPasswordPolicy?: boolean;
  initialConfig?: HostConfig;
  pendingHostPreset?: { key: string; config: Partial<HostConfig> } | null;
  onClearPendingHostPreset?: () => void;
  onConfigChange?: (config: HostConfig) => void;
  onSelectFolder: (currentPath: string) => Promise<string | null>;
  onCreateShare: (config: HostConfig) => Promise<void>;
  onRemoveShare: (shareName: string) => Promise<void>;
  onOpenFolder: (path: string) => Promise<void>;
  onRefresh?: () => Promise<void>;
  onOpenTroubleshootWizard?: () => void;
  onToggleBlockEmptyPasswordAccounts?: (block: boolean) => Promise<void>;
}

const TTL_PRESETS: Array<{ koLabel: string; enLabel: string; minutes: number }> = [
  { koLabel: '무제한', enLabel: 'Unlimited', minutes: 0 },
  { koLabel: '30분', enLabel: '30 min', minutes: 30 },
  { koLabel: '1시간', enLabel: '1 hr', minutes: 60 },
  { koLabel: '3시간', enLabel: '3 hrs', minutes: 180 },
];

function formatRemainingTime(
  expiresAt: string | undefined,
  nowMs: number,
  tx: (ko: string, en: string) => string
): { text: string; expired: boolean; soon: boolean } {
  if (!expiresAt) {
    return { text: tx('상시 공유 (무제한)', 'Always On (Unlimited)'), expired: false, soon: false };
  }
  const targetMs = Date.parse(expiresAt);
  if (Number.isNaN(targetMs)) {
    return { text: tx('상시 공유', 'Always On'), expired: false, soon: false };
  }
  const diffSec = Math.floor((targetMs - nowMs) / 1000);
  if (diffSec <= 0) {
    return { text: tx('만료됨 · 해제 대기', 'Expired · Pending Removal'), expired: true, soon: true };
  }
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const formatted = hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  return {
    text: tx(`남은 시간 ${formatted}`, `Remaining ${formatted}`),
    expired: false,
    soon: diffSec <= 300,
  };
}

export const HostPanel: React.FC<HostPanelProps> = ({
  netInfo,
  shares,
  steps,
  isExecuting,
  isRefreshing = false,
  nowMs = Date.now(),
  policyStatus = null,
  isTogglingEmptyPasswordPolicy = false,
  initialConfig,
  pendingHostPreset = null,
  onClearPendingHostPreset,
  onConfigChange,
  onSelectFolder,
  onCreateShare,
  onRemoveShare,
  onOpenFolder,
  onRefresh,
  onOpenTroubleshootWizard,
  onToggleBlockEmptyPasswordAccounts,
}) => {
  const { tx } = useI18n();
  const [config, setConfig] = useState<HostConfig>(() =>
    initialConfig || {
      folderPath: 'C:\\AhBiShared',
      shareName: 'AhBiShared',
      authMode: 'guest',
      permission: 'full',
      username: 'AhBiShare',
      password: generateSecureSharePassword(10),
      ttlMinutes: 0,
      autoRevokeOnExpiry: true,
    }
  );

  const [shareNameCustomized, setShareNameCustomized] = useState(
    Boolean(initialConfig?.shareName && initialConfig.shareName !== 'AhBiShared')
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [qrTarget, setQrTarget] = useState<{ shareName: string; code: string; uncPath: string; label?: string } | null>(null);
  const [selectedLatestPeerIdx, setSelectedLatestPeerIdx] = useState(0);
  const [selectedRowPeerMap, setSelectedRowPeerMap] = useState<Record<string, number>>({});
  const copyTimerRef = useRef<number | null>(null);
  const lastAppliedPresetKeyRef = useRef<string | null>(null);

  const effectiveScope: ShareAccessScope =
    config.authMode !== 'account'
      ? 'standard'
      : config.accessScope || (config.strictSingleUser ? 'single_peer' : 'standard');

  useEffect(() => {
    onConfigChange?.(config);
  }, [config, onConfigChange]);

  useEffect(() => {
    setSelectedLatestPeerIdx(0);
  }, [shares[0]?.shareName, shares[0]?.updatedAt, shares[0]?.allowedPeers?.length]);

  useEffect(() => {
    if (!pendingHostPreset || pendingHostPreset.key === lastAppliedPresetKeyRef.current) return;
    lastAppliedPresetKeyRef.current = pendingHostPreset.key;
    setValidationError(null);
    setConfig((prev) => {
      const nextAuthMode = pendingHostPreset.config.authMode ?? prev.authMode;
      const nextScope: ShareAccessScope =
        nextAuthMode !== 'account'
          ? 'standard'
          : pendingHostPreset.config.accessScope ||
            (pendingHostPreset.config.strictSingleUser ? 'single_peer' : 'standard');
      const nextStrict = nextAuthMode === 'account' && nextScope === 'single_peer';
      const nextIntended =
        nextAuthMode === 'account' && (nextScope === 'single_peer' || nextScope === 'multi_peer')
          ? pendingHostPreset.config.intendedClientHost || undefined
          : undefined;
      const nextPeers =
        nextAuthMode === 'account' && (nextScope === 'single_peer' || nextScope === 'multi_peer')
          ? pendingHostPreset.config.allowedPeers?.map((p) => ({ ...p }))
          : undefined;
      return {
        ...prev,
        ...pendingHostPreset.config,
        authMode: nextAuthMode,
        accessScope: nextScope,
        strictSingleUser: nextStrict,
        intendedClientHost: nextIntended,
        allowedPeers: nextPeers,
        password:
          nextAuthMode === 'account'
            ? pendingHostPreset.config.password || generateSecureSharePassword(12)
            : prev.password,
      };
    });
    setShareNameCustomized(
      Boolean(pendingHostPreset.config.shareName && pendingHostPreset.config.shareName !== 'AhBiShared')
    );
    onClearPendingHostPreset?.();
  }, [pendingHostPreset, onClearPendingHostPreset]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleBrowseFolder = async () => {
    const picked = await onSelectFolder(config.folderPath);
    if (picked) {
      const folderLeaf = picked.split(/[\\/]/).filter(Boolean).pop() || 'AhBiShared';
      const sanitizedLeaf = folderLeaf.replace(/[\\/:*?"<>|]/g, '_') || 'AhBiShared';
      setValidationError(null);
      setConfig((prev) => ({
        ...prev,
        folderPath: picked,
        shareName: !shareNameCustomized ? sanitizedLeaf : prev.shareName,
      }));
    }
  };

  const [copyWarning, setCopyWarning] = useState<string | null>(null);

  const handleCopy = async (text: string, id: string) => {
    setCopyWarning(null);
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {}
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {}
    }
    if (copied) {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopiedCode(id);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedCode(null);
        copyTimerRef.current = null;
      }, 1800);
    } else {
      setCopyWarning(
        tx(
          '브라우저 클립보드 권한이 제한되어 있습니다. 위 연결 코드를 드래그해 직접 복사하세요.',
          'Clipboard access is restricted. Select and copy the connection code above manually.'
        )
      );
    }
  };

  const createPeerGrantRow = (seedLabel: string, existing: PeerAccountGrant[]): PeerAccountGrant => ({
    id: `peer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    username: generateUniquePeerUsername(
      seedLabel,
      existing.map((p) => p.username)
    ),
    password: generateSecureSharePassword(12),
    permission: config.permission,
    intendedClientHost: '',
  });

  const handleScopeChange = (nextScope: ShareAccessScope) => {
    setValidationError(null);
    setConfig((prev) => {
      if (nextScope === 'single_peer') {
        const shouldRegenUser =
          !prev.username.trim() ||
          prev.username.trim().toLowerCase() === 'ahbishare' ||
          !/^ABPeer_/i.test(prev.username.trim());
        const nextUser = shouldRegenUser
          ? generateUniquePeerUsername(prev.intendedClientHost || prev.shareName || 'Peer')
          : prev.username.trim();
        const nextPass =
          !prev.password || prev.password.length < 8 ? generateSecureSharePassword(12) : prev.password;
        return {
          ...prev,
          accessScope: 'single_peer',
          strictSingleUser: true,
          username: nextUser,
          password: nextPass,
        };
      }
      if (nextScope === 'multi_peer') {
        const existingPeers = Array.isArray(prev.allowedPeers) ? prev.allowedPeers : [];
        let seededPeers = existingPeers;
        if (seededPeers.length === 0) {
          const firstUser =
            prev.username.trim() && prev.username.trim().toLowerCase() !== 'ahbishare'
              ? prev.username.trim()
              : generateUniquePeerUsername('Team1');
          const firstPass =
            prev.password && prev.password.length >= 8 ? prev.password : generateSecureSharePassword(12);
          seededPeers = [
            {
              id: `peer-${Date.now()}-1`,
              username: firstUser,
              password: firstPass,
              permission: prev.permission,
              intendedClientHost: prev.intendedClientHost || '',
            },
          ];
        }
        return {
          ...prev,
          accessScope: 'multi_peer',
          strictSingleUser: false,
          allowedPeers: seededPeers,
          username: seededPeers[0].username,
          password: seededPeers[0].password || prev.password,
        };
      }
      return {
        ...prev,
        accessScope: 'standard',
        strictSingleUser: false,
      };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isExecuting || isRefreshing) return;

    const isIsolatedAccount =
      config.authMode === 'account' && (effectiveScope === 'single_peer' || effectiveScope === 'multi_peer');

    const folderErr = isIsolatedAccount
      ? validateIsolatedFolderPath(config.folderPath)
      : validateFolderPath(config.folderPath);
    if (folderErr) {
      setValidationError(folderErr);
      return;
    }
    const shareErr = validateShareName(config.shareName);
    if (shareErr) {
      setValidationError(shareErr);
      return;
    }

    let submitConfig: HostConfig = {
      ...config,
      accessScope: config.authMode === 'account' ? effectiveScope : 'standard',
      strictSingleUser: config.authMode === 'account' && effectiveScope === 'single_peer',
    };

    if (config.authMode === 'account') {
      if (effectiveScope === 'multi_peer') {
        const peersList = Array.isArray(config.allowedPeers) ? config.allowedPeers : [];
        if (peersList.length === 0) {
          setValidationError(
            tx('팀원 계정을 최소 1명 이상 추가하세요.', 'Add at least 1 team member account.')
          );
          return;
        }
        const seenUsers = new Set<string>();
        const cleanedPeers: PeerAccountGrant[] = [];
        for (let i = 0; i < peersList.length; i++) {
          const p = peersList[i];
          const cleanUser = (p.username || '').trim();
          const userErr = validateAccountUsername(cleanUser);
          if (userErr) {
            setValidationError(
              tx(`팀원 #${i + 1} 계정 오류: ${userErr}`, `Member #${i + 1} username error: ${userErr}`)
            );
            return;
          }
          const lower = cleanUser.toLowerCase();
          if (seenUsers.has(lower)) {
            setValidationError(
              tx(
                `중복된 계정 ID '${cleanUser}'가 있습니다. 팀원별 고유 ID를 사용하세요.`,
                `Duplicate username '${cleanUser}'. Assign a unique ID per team member.`
              )
            );
            return;
          }
          seenUsers.add(lower);
          if (!p.password || p.password.length < 4) {
            setValidationError(
              tx(
                `팀원 #${i + 1}(${cleanUser})의 접속 암호를 4자 이상 입력하세요.`,
                `Member #${i + 1} (${cleanUser}) password must be at least 4 characters.`
              )
            );
            return;
          }
          cleanedPeers.push({
            ...p,
            username: cleanUser,
            intendedClientHost: p.intendedClientHost?.trim() || undefined,
          });
        }
        submitConfig = {
          ...submitConfig,
          username: cleanedPeers[0].username,
          password: cleanedPeers[0].password || '',
          permission: cleanedPeers[0].permission,
          allowedPeers: cleanedPeers,
        };
      } else {
        const cleanUser = config.username.trim();
        const userErr = validateAccountUsername(cleanUser);
        if (userErr) {
          setValidationError(userErr);
          return;
        }
        if (!config.password || config.password.length < 4) {
          setValidationError(
            tx('보안 계정 접속 암호는 최소 4자 이상 입력하세요.', 'Account password must be at least 4 characters long.')
          );
          return;
        }
        if (effectiveScope === 'single_peer') {
          submitConfig = {
            ...submitConfig,
            username: cleanUser,
            intendedClientHost: config.intendedClientHost?.trim() || undefined,
            allowedPeers: [
              {
                id: 'single-peer',
                username: cleanUser,
                password: config.password,
                permission: config.permission,
                ...(config.intendedClientHost?.trim()
                  ? { intendedClientHost: config.intendedClientHost.trim() }
                  : {}),
              },
            ],
          };
        }
      }
    }
    setValidationError(null);
    void onCreateShare(submitConfig);
  };

  const latestShare = shares[0] || null;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/60 p-6 space-y-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0 flex-1">
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                {tx('메인 PC 공유폴더 원클릭 개설', 'One-Click Host Shared Folder Setup')}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {tx(
                  '방화벽 포트 445, 네트워크 검색 서비스, NTFS·SMB 권한 설정과 클라이언트용 연결 코드를 한 번에 구성합니다.',
                  'Automatically configures firewall port 445, network discovery, NTFS/SMB permissions, and generates a client connection code.'
                )}
              </p>
              <p className="tabular-data text-xs text-slate-500 dark:text-slate-400 pt-1">
                {tx('현재 호스트', 'Host')}: {netInfo.hostname} · LAN IP: {netInfo.primaryIp} · {netInfo.adapterName}
              </p>
            </div>
            {onRefresh && (
              <button
                id="btn-refresh-host"
                type="button"
                disabled={isRefreshing || isExecuting}
                onClick={() => void onRefresh()}
                className="px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-indigo-500' : ''}`} />
                {isRefreshing ? tx('새로고침 중...', 'Refreshing...') : tx('새로고침', 'Refresh')}
              </button>
            )}
          </div>

          <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label htmlFor="host-folder-path" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {tx('공유할 로컬 폴더 경로', 'Local Folder Path to Share')}
              </label>
              <div className="flex gap-2">
                <input
                  id="host-folder-path"
                  type="text"
                  value={config.folderPath}
                  onChange={(e) => setConfig({ ...config, folderPath: e.target.value })}
                  placeholder="C:\AhBiShared"
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleBrowseFolder}
                  className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4" />
                  {tx('폴더 선택', 'Select Folder')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="host-share-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {tx('네트워크 공유 이름', 'Network Share Name')}
                </label>
                <input
                  id="host-share-name"
                  type="text"
                  value={config.shareName}
                  onChange={(e) => {
                    setShareNameCustomized(Boolean(e.target.value.trim()));
                    setValidationError(null);
                    setConfig({ ...config, shareName: e.target.value });
                  }}
                  placeholder="AhBiShared"
                  className="w-full px-3.5 py-2.5 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {tx('폴더 접근 권한', 'Folder Access Permission')}
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, permission: 'full' })}
                    className={`py-1.5 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      config.permission === 'full'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tx('전체 권한 (쓰기)', 'Full Control (Write)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, permission: 'read' })}
                    className={`py-1.5 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      config.permission === 'read'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tx('읽기 전용', 'Read Only')}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {tx('SMB 공유 인증 방식', 'SMB Share Authentication')}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null);
                    setConfig({ ...config, authMode: 'guest' });
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors sm:whitespace-nowrap cursor-pointer ${
                    config.authMode === 'guest'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tx('간편 무비밀번호 (Guest / Everyone)', 'Passwordless (Guest / Everyone)')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null);
                    setConfig({ ...config, authMode: 'account' });
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors sm:whitespace-nowrap cursor-pointer ${
                    config.authMode === 'account'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tx('보안 계정 (전용 ID · PW + cmdkey)', 'Secure Account (Dedicated ID · PW)')}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {config.authMode === 'guest'
                  ? tx(
                      '가정·사설 LAN에서 암호 입력 없이 모든 PC가 즉시 접근할 수 있도록 익명/게스트 정책을 자동 개방합니다.',
                      'Automatically opens anonymous/guest policies so any PC on a home or private LAN can connect without a password.'
                    )
                  : tx(
                      '호스트에 전용 로컬 계정을 구성하고, 클라이언트 연결 코드에 자격 증명을 포함해 팝업 없이 안전하게 연결합니다.',
                      'Creates a dedicated local account on the host and embeds credentials in the connection code for prompt-free secure access.'
                    )}
              </p>
            </div>

            <EmptyPasswordPolicyToggle
              isBlocked={typeof policyStatus?.limitBlankPasswordUse === 'boolean' ? policyStatus.limitBlankPasswordUse : true}
              isKnown={typeof policyStatus?.limitBlankPasswordUse === 'boolean'}
              guestAccountEnabled={policyStatus?.guestAccountEnabled}
              guestNetworkLogonDenied={policyStatus?.guestNetworkLogonDenied}
              isBusy={isTogglingEmptyPasswordPolicy}
              isDisabled={isExecuting || isRefreshing || !onToggleBlockEmptyPasswordAccounts}
              authMode={config.authMode}
              onToggle={async (nextBlock) => {
                if (!onToggleBlockEmptyPasswordAccounts) return;
                await onToggleBlockEmptyPasswordAccounts(nextBlock);
              }}
              onDownloadBat={() => {
                const batContent = buildHostGuestUnlockBatchScript(config.shareName, config.folderPath).replace(/\r?\n/g, '\r\n');
                const blob = new Blob([batContent], { type: 'text/plain;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'AhBiShare_Host_Unblock.bat';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            />

            {config.authMode === 'account' && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    {tx('접근 격리 범위 (SMB · NTFS)', 'Access Isolation Scope (SMB · NTFS)')}
                  </span>
                  <div
                    id="host-access-scope-selector"
                    className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    <button
                      id="btn-scope-single-peer"
                      type="button"
                      onClick={() => handleScopeChange('single_peer')}
                      className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        effectiveScope === 'single_peer'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {tx('1:1 상대 1명 전용', '1:1 Single Peer')}
                    </button>
                    <button
                      id="btn-scope-multi-peer"
                      type="button"
                      onClick={() => handleScopeChange('multi_peer')}
                      className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        effectiveScope === 'multi_peer'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {tx('팀원 N명 개별 격리', 'Team Multi-Peer')}
                    </button>
                    <button
                      id="btn-scope-standard"
                      type="button"
                      onClick={() => handleScopeChange('standard')}
                      className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        effectiveScope === 'standard'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {tx('일반 공용 계정', 'Standard Shared')}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {effectiveScope === 'single_peer'
                      ? tx(
                          '지정된 상대 계정 1명과 로컬 관리자·SYSTEM만 허용하고 Everyone·Users·Authenticated Users 및 상속 권한을 차단합니다.',
                          'Allows only 1 designated peer account + local Administrators/SYSTEM; strips inheritance and blocks Everyone/Users/Authenticated Users.'
                        )
                      : effectiveScope === 'multi_peer'
                        ? tx(
                            '팀원별로 고유 ID·암호와 읽기/쓰기 권한을 개별 부여하고, 등록되지 않은 다른 사용자·상속 권한은 모두 차단합니다.',
                            'Assigns a unique ID, password, and read/full permission per colleague while blocking all unlisted users and inheritance.'
                          )
                        : tx(
                            '단일 보안 계정으로 접속하며 기존 폴더의 NTFS 상속 권한을 유지합니다.',
                            'Uses a single account while preserving existing folder NTFS inheritance.'
                          )}
                  </p>
                </div>

                {effectiveScope === 'standard' && (
                  <>
                    <PresetPasswordGrid
                      currentUsername={config.username}
                      currentPassword={config.password}
                      onSelectPreset={(username, password) => {
                        setValidationError(null);
                        setConfig((prev) => ({
                          ...prev,
                          username,
                          password,
                        }));
                      }}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                      <div>
                        <label htmlFor="host-acc-user" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {tx('전용 계정 ID', 'Account Username')}
                        </label>
                        <input
                          id="host-acc-user"
                          type="text"
                          value={config.username}
                          onChange={(e) => {
                            setValidationError(null);
                            setConfig({ ...config, username: e.target.value });
                          }}
                          className="w-full px-3.5 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="host-acc-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {tx('접속 암호', 'Password')}
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            id="host-acc-pass"
                            type="text"
                            value={config.password}
                            onChange={(e) => {
                              setValidationError(null);
                              setConfig({ ...config, password: e.target.value });
                            }}
                            className="flex-1 min-w-0 px-3.5 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setValidationError(null);
                              setConfig({ ...config, password: generateSecureSharePassword(10) });
                            }}
                            title={tx('새 암호 생성', 'Generate New Password')}
                            aria-label={tx('새 암호 생성', 'Generate new password')}
                            className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {effectiveScope === 'single_peer' && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="host-acc-user" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {tx('상대 PC 전용 계정 ID (1명)', 'Peer-Only Username (1 User)')}
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            id="host-acc-user"
                            type="text"
                            value={config.username}
                            onChange={(e) => {
                              setValidationError(null);
                              setConfig({ ...config, username: e.target.value });
                            }}
                            className="flex-1 min-w-0 px-3.5 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <button
                            id="btn-regen-single-peer-user"
                            type="button"
                            onClick={() => {
                              setValidationError(null);
                              setConfig({
                                ...config,
                                username: generateUniquePeerUsername(config.intendedClientHost || config.shareName || 'Peer'),
                              });
                            }}
                            title={tx('고유 계정 새로 생성', 'Generate New Unique Account')}
                            aria-label={tx('고유 계정 새로 생성', 'Generate new unique account')}
                            className="px-3 py-2 text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {tx('고유 생성', 'New ID')}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label htmlFor="host-acc-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {tx('자동 발급 암호 (12자)', 'Auto-Issued Password (12 chars)')}
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            id="host-acc-pass"
                            type="text"
                            value={config.password}
                            onChange={(e) => {
                              setValidationError(null);
                              setConfig({ ...config, password: e.target.value });
                            }}
                            className="flex-1 min-w-0 px-3.5 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setValidationError(null);
                              setConfig({ ...config, password: generateSecureSharePassword(12) });
                            }}
                            title={tx('새 암호 발급', 'Generate New Password')}
                            aria-label={tx('새 암호 발급', 'Generate new password')}
                            className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="host-intended-client-host" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        {tx('접속할 상대 PC 이름 (선택 · USB 자동 매칭)', 'Designated Peer PC Name (Optional · USB Auto-Match)')}
                      </label>
                      <input
                        id="host-intended-client-host"
                        type="text"
                        value={config.intendedClientHost || ''}
                        onChange={(e) => {
                          setValidationError(null);
                          setConfig({ ...config, intendedClientHost: e.target.value });
                        }}
                        placeholder={tx('예: DESKTOP-PARTNER (비워 두면 코드·USB를 받은 지정 1명만 접속)', 'e.g., DESKTOP-PARTNER (optional)')}
                        className="w-full px-3.5 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                )}

                {effectiveScope === 'multi_peer' && (() => {
                  const peersList = Array.isArray(config.allowedPeers) ? config.allowedPeers : [];
                  return (
                    <div id="host-multi-peer-list" className="space-y-3 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {tx(`팀원 개별 격리 계정 (${peersList.length}명)`, `Team Isolated Accounts (${peersList.length})`)}
                        </span>
                        <button
                          id="btn-add-peer-grant"
                          type="button"
                          onClick={() => {
                            setValidationError(null);
                            const nextPeer = createPeerGrantRow(`Team${peersList.length + 1}`, peersList);
                            const nextList = [...peersList, nextPeer];
                            setConfig({
                              ...config,
                              allowedPeers: nextList,
                            });
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {tx('팀원 계정 추가', 'Add Peer Account')}
                        </button>
                      </div>

                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                        {peersList.map((peer, idx) => (
                          <div key={peer.id || idx} className="py-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="tabular-data text-xs font-semibold text-slate-700 dark:text-slate-300">
                                {tx(`팀원 #${idx + 1}`, `Peer #${idx + 1}`)}
                              </span>
                              <button
                                id={`btn-remove-peer-${idx}`}
                                type="button"
                                disabled={peersList.length <= 1}
                                onClick={() => {
                                  setValidationError(null);
                                  const nextList = peersList.filter((_, pIdx) => pIdx !== idx);
                                  setConfig({
                                    ...config,
                                    allowedPeers: nextList,
                                    username: nextList[0]?.username || config.username,
                                    password: nextList[0]?.password || config.password,
                                  });
                                }}
                                title={tx('팀원 계정 제거', 'Remove peer account')}
                                className="px-2 py-1 text-xs text-slate-500 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-35 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                {tx('삭제', 'Remove')}
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <div className="flex gap-1">
                                <input
                                  id={`host-peer-user-${idx}`}
                                  type="text"
                                  value={peer.username}
                                  onChange={(e) => {
                                    setValidationError(null);
                                    const nextList = peersList.map((item, pIdx) =>
                                      pIdx === idx ? { ...item, username: e.target.value } : item
                                    );
                                    setConfig({
                                      ...config,
                                      allowedPeers: nextList,
                                      ...(idx === 0 ? { username: e.target.value } : {}),
                                    });
                                  }}
                                  placeholder={tx('계정 ID', 'Username')}
                                  className="flex-1 min-w-0 px-3 py-1.5 text-xs tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setValidationError(null);
                                    const nextUser = generateUniquePeerUsername(
                                      peer.intendedClientHost || `Team${idx + 1}`,
                                      peersList.filter((_, pIdx) => pIdx !== idx).map((p) => p.username)
                                    );
                                    const nextList = peersList.map((item, pIdx) =>
                                      pIdx === idx ? { ...item, username: nextUser } : item
                                    );
                                    setConfig({
                                      ...config,
                                      allowedPeers: nextList,
                                      ...(idx === 0 ? { username: nextUser } : {}),
                                    });
                                  }}
                                  title={tx('고유 ID 재생성', 'Regenerate ID')}
                                  className="px-2 py-1.5 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  ID
                                </button>
                              </div>

                              <div className="flex gap-1">
                                <input
                                  id={`host-peer-pass-${idx}`}
                                  type="text"
                                  value={peer.password || ''}
                                  onChange={(e) => {
                                    setValidationError(null);
                                    const nextList = peersList.map((item, pIdx) =>
                                      pIdx === idx ? { ...item, password: e.target.value } : item
                                    );
                                    setConfig({
                                      ...config,
                                      allowedPeers: nextList,
                                      ...(idx === 0 ? { password: e.target.value } : {}),
                                    });
                                  }}
                                  placeholder={tx('접속 암호', 'Password')}
                                  className="flex-1 min-w-0 px-3 py-1.5 text-xs tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setValidationError(null);
                                    const nextPass = generateSecureSharePassword(12);
                                    const nextList = peersList.map((item, pIdx) =>
                                      pIdx === idx ? { ...item, password: nextPass } : item
                                    );
                                    setConfig({
                                      ...config,
                                      allowedPeers: nextList,
                                      ...(idx === 0 ? { password: nextPass } : {}),
                                    });
                                  }}
                                  title={tx('새 암호 발급', 'Regenerate Password')}
                                  className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <select
                                id={`host-peer-perm-${idx}`}
                                value={peer.permission}
                                onChange={(e) => {
                                  const nextPerm: 'full' | 'read' = e.target.value === 'read' ? 'read' : 'full';
                                  const nextList = peersList.map((item, pIdx) =>
                                    pIdx === idx ? { ...item, permission: nextPerm } : item
                                  );
                                  setConfig({
                                    ...config,
                                    allowedPeers: nextList,
                                    ...(idx === 0 ? { permission: nextPerm } : {}),
                                  });
                                }}
                                className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              >
                                <option value="full">{tx('전체 권한 (읽기/쓰기)', 'Full Control (Read/Write)')}</option>
                                <option value="read">{tx('읽기 전용', 'Read Only')}</option>
                              </select>

                              <input
                                id={`host-peer-host-${idx}`}
                                type="text"
                                value={peer.intendedClientHost || ''}
                                onChange={(e) => {
                                  const nextList = peersList.map((item, pIdx) =>
                                    pIdx === idx ? { ...item, intendedClientHost: e.target.value } : item
                                  );
                                  setConfig({ ...config, allowedPeers: nextList });
                                }}
                                placeholder={tx('팀원 PC 이름 (선택 · USB 자동 매칭)', 'Colleague PC Name (Optional)')}
                                className="w-full px-3 py-1.5 text-xs tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <Clock className="w-3.5 h-3.5 text-indigo-500" />
                  {tx('공유 자동 만료 타이머 (임시 공유 보안)', 'Auto-Expiry Share Timer (Temporary Security)')}
                </span>
                {(config.ttlMinutes || 0) > 0 && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      id="host-ttl-autorevoke"
                      type="checkbox"
                      checked={Boolean(config.autoRevokeOnExpiry)}
                      onChange={(e) => setConfig({ ...config, autoRevokeOnExpiry: e.target.checked })}
                      className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
                    />
                    {tx('만료 시 공유폴더 자동 해제', 'Auto-remove share upon expiry')}
                  </label>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                {TTL_PRESETS.map((preset) => {
                  const active = (config.ttlMinutes || 0) === preset.minutes;
                  return (
                    <button
                      key={preset.minutes}
                      id={`btn-ttl-${preset.minutes}`}
                      type="button"
                      onClick={() => setConfig({ ...config, ttlMinutes: preset.minutes })}
                      className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {tx(preset.koLabel, preset.enLabel)}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {(config.ttlMinutes || 0) > 0
                  ? config.autoRevokeOnExpiry
                    ? tx(
                        `${config.ttlMinutes}분 후 만료 알림이 표시되며 공유폴더가 자동 해제됩니다.`,
                        `An expiry alert appears after ${config.ttlMinutes} min and the share is removed automatically.`
                      )
                    : tx(
                        `${config.ttlMinutes}분 후 만료 알림이 표시되며 1클릭 보안 원복 배너가 표시됩니다.`,
                        `An expiry alert appears after ${config.ttlMinutes} min with a 1-click security rollback banner.`
                      )
                  : tx(
                      '만료 시간 없이 사용자가 직접 공유를 해제할 때까지 유지됩니다.',
                      'Remains active until you manually remove the share.'
                    )}
              </p>
            </div>
          </div>

          {validationError && (
            <div role="alert" className="px-4 py-2.5 rounded-lg border border-red-500/40 bg-red-500/10 text-xs font-medium text-red-700 dark:text-red-300">
              {validationError}
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <span className="tabular-data text-xs text-slate-500 dark:text-slate-400 truncate">
              {tx('UNC 경로', 'UNC Path')}: \\{netInfo.primaryIp}\{config.shareName.trim() || 'AhBiShared'}
            </span>
            <button
              id="btn-host-oneclick"
              type="submit"
              disabled={isExecuting || isRefreshing}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <Play className="w-4 h-4" />
              {isExecuting ? tx('공유 환경 구성 중...', 'Configuring Share...') : tx('원클릭 공유폴더 개설', 'Create Share (1-Click)')}
            </button>
          </div>
        </form>

        <div className="lg:col-span-5 space-y-6">
          {latestShare && (() => {
            const latestPeers =
              latestShare.authMode === 'account' && Array.isArray(latestShare.allowedPeers) && latestShare.allowedPeers.length > 0
                ? latestShare.allowedPeers
                : null;
            const activePeerIdx = latestPeers ? Math.min(selectedLatestPeerIdx, latestPeers.length - 1) : 0;
            const activePeer = latestPeers ? latestPeers[activePeerIdx] : null;
            const displayedCode = activePeer?.connectionCode || latestShare.connectionCode;
            const displayedScope =
              latestShare.authMode === 'account'
                ? latestShare.accessScope || (latestShare.strictSingleUser ? 'single_peer' : 'standard')
                : 'standard';
            const copyKey = activePeer ? `${latestShare.shareName}::${activePeer.username}` : latestShare.shareName;
            const isQrOpen =
              qrTarget?.shareName === latestShare.shareName && qrTarget?.code === displayedCode;
            return (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/60 p-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {tx('클라이언트 전달용 연결 코드', 'Client Connection Code')}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      {latestPeers && latestPeers.length > 1
                        ? tx(
                            '팀원별로 발급된 개별 연결 코드를 선택해 전달하세요.',
                            'Select and share each colleague’s individual connection code.'
                          )
                        : tx(
                            '다른 PC의 클라이언트 화면에 이 코드를 붙여넣으면 한 번의 클릭으로 연결됩니다.',
                            'Paste this code on the Client tab of another PC to connect with one click.'
                          )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setQrTarget(
                        isQrOpen
                          ? null
                          : {
                              shareName: latestShare.shareName,
                              code: displayedCode,
                              uncPath: latestShare.uncPath,
                              label: activePeer
                                ? `${activePeer.username}${activePeer.intendedClientHost ? ` · ${activePeer.intendedClientHost}` : ''}`
                                : undefined,
                            }
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    {tx('QR 보기', 'Show QR')}
                  </button>
                </div>

                {latestPeers && latestPeers.length > 1 && (
                  <div className="space-y-1.5">
                    <label htmlFor="host-latest-peer-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {tx(`팀원별 개별 코드 선택 (${latestPeers.length}명)`, `Select Colleague Code (${latestPeers.length})`)}
                    </label>
                    <select
                      id="host-latest-peer-select"
                      value={activePeerIdx}
                      onChange={(e) => setSelectedLatestPeerIdx(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {latestPeers.map((p, idx) => (
                        <option key={p.id || p.username} value={idx}>
                          {p.intendedClientHost ? `${p.intendedClientHost} · ` : ''}
                          {p.username} ({p.permission === 'full' ? tx('읽기/쓰기', 'Read/Write') : tx('읽기 전용', 'Read Only')})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg max-h-24 overflow-y-auto">
                  <p className="tabular-data text-xs text-slate-800 dark:text-slate-200 break-all select-all">
                    {displayedCode}
                  </p>
                </div>

                {isQrOpen && qrTarget && (
                  <div className="flex flex-col items-center py-3 bg-white rounded-lg border border-slate-200">
                    <QRCodeSVG value={qrTarget.code} size={148} />
                    <span className="mt-2 tabular-data text-xs text-slate-600">
                      {qrTarget.uncPath}
                      {qrTarget.label ? ` · ${qrTarget.label}` : ''}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="tabular-data text-xs text-emerald-700 dark:text-emerald-400">
                    {tx('개설 완료', 'Created')} ·{' '}
                    {latestShare.authMode === 'guest'
                      ? tx('무비밀번호', 'Passwordless')
                      : displayedScope === 'single_peer'
                        ? tx(
                            `1:1 전용(${activePeer?.username || latestShare.username}${latestShare.intendedClientHost ? ` · ${latestShare.intendedClientHost}` : ''})`,
                            `1:1 Isolated (${activePeer?.username || latestShare.username}${latestShare.intendedClientHost ? ` · ${latestShare.intendedClientHost}` : ''})`
                          )
                        : displayedScope === 'multi_peer'
                          ? tx(
                              `팀원 ${latestPeers?.length || 1}명 격리(${activePeer?.username || latestShare.username})`,
                              `${latestPeers?.length || 1} Peers Isolated (${activePeer?.username || latestShare.username})`
                            )
                          : tx(`계정(${latestShare.username})`, `Account (${latestShare.username})`)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(displayedCode, copyKey)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedCode === copyKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCode === copyKey ? tx('복사됨', 'Copied') : tx('연결 코드 복사', 'Copy Connection Code')}
                  </button>
                </div>

                {copyWarning && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">{copyWarning}</p>
                )}
              </div>
            );
          })()}

          <PipelineTracker
            title={tx('호스트 6단계 자동 구성 파이프라인', 'Host 6-Step Auto Setup Pipeline')}
            steps={steps}
            isRunning={isExecuting}
          />

          {(() => {
            const failedHostStep = steps.find((st) => st.status === 'error' && st.error);
            if (!failedHostStep || !onOpenTroubleshootWizard) return null;
            return (
              <div
                id="host-failure-wizard-banner"
                role="alert"
                className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2.5"
              >
                <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  {tx('공유 개설 오류 감지 · 단계별 해결 마법사 준비됨', 'Share Creation Error Detected · Step-by-Step Wizard Ready')}
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  {failedHostStep.error}
                </p>
                <button
                  id="btn-host-failure-open-wizard"
                  type="button"
                  onClick={onOpenTroubleshootWizard}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-500 rounded-lg cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  {tx('단계별 오류 해결 마법사 열기', 'Open Step-by-Step Troubleshoot Wizard')}
                </button>
              </div>
            );
          })()}
        </div>
      </div>

      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/60 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            {tx('활성 공유폴더 목록', 'Active Shared Folders')} ({shares.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {tx('클라이언트 PC로 연결 코드를 복사해 공유를 시작하세요', 'Copy the connection code to a client PC to begin sharing')}
          </span>
        </div>

        {shares.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {tx(
                '아직 개설된 공유폴더가 없습니다. 위 양식에서 폴더를 지정하고 원클릭 공유폴더 개설을 실행하세요.',
                'No shared folders yet. Choose a folder above and run One-Click Host Share Setup.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-6">{tx('공유 이름', 'Share Name')}</th>
                  <th className="py-3 px-4">{tx('로컬 경로 / UNC', 'Local Path / UNC')}</th>
                  <th className="py-3 px-4">{tx('인증 및 권한', 'Auth & Permission')}</th>
                  <th className="py-3 px-4">{tx('생성 시각 / 만료 타이머', 'Created / Expiry Timer')}</th>
                  <th className="py-3 px-6 text-right">{tx('작업', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {shares.map((share) => {
                  const uncTarget = resolveActiveShareUncPath(share, netInfo.primaryIp);
                  const ttlState = formatRemainingTime(share.expiresAt, nowMs, tx);
                  const statusBadge = ttlState.expired
                    ? {
                        label: tx('만료됨', 'Expired'),
                        dotClass: 'bg-red-500',
                        badgeClass: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30',
                        title: tx('공유 만료 시간이 지났습니다', 'Share expiry time has passed'),
                      }
                    : ttlState.soon
                      ? {
                          label: tx('곧 만료', 'Expiring Soon'),
                          dotClass: 'bg-amber-500 animate-pulse',
                          badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
                          title: tx('5분 이내에 공유가 만료됩니다', 'Share will expire within 5 minutes'),
                        }
                      : {
                          label: tx('활성', 'Active'),
                          dotClass: 'bg-emerald-500',
                          badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
                          title: tx('정상적으로 공유가 활성화되어 있습니다', 'Share is active and healthy'),
                        };
                  return (
                  <tr key={share.shareName} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-6 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <span>{share.shareName}</span>
                        <span
                          title={statusBadge.title}
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${statusBadge.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusBadge.dotClass}`} aria-hidden="true" />
                          <span>{statusBadge.label}</span>
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 tabular-data text-xs text-slate-600 dark:text-slate-300">
                      <div>{share.folderPath}</div>
                      <div className="text-slate-400">{share.uncPath}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {share.authMode === 'guest'
                        ? tx('무비밀번호', 'Passwordless')
                        : share.accessScope === 'multi_peer' && Array.isArray(share.allowedPeers) && share.allowedPeers.length > 0
                          ? tx(`팀원 ${share.allowedPeers.length}명 격리`, `${share.allowedPeers.length} Peers Isolated`)
                          : share.accessScope === 'single_peer' || share.strictSingleUser
                            ? tx(
                                `1:1 전용(${share.username}${share.intendedClientHost ? ` · ${share.intendedClientHost}` : ''})`,
                                `1:1 Isolated (${share.username}${share.intendedClientHost ? ` · ${share.intendedClientHost}` : ''})`
                              )
                            : tx(`보안(${share.username})`, `Secure (${share.username})`)}{' '}
                      · {share.permission === 'full' ? tx('전체 권한', 'Full Control') : tx('읽기 전용', 'Read Only')}
                    </td>
                    <td className="py-3 px-4 tabular-data text-xs whitespace-nowrap">
                      <div className="text-slate-500 dark:text-slate-400">{share.createdAt}</div>
                      <div
                        className={`font-semibold ${
                          ttlState.expired
                            ? 'text-red-600 dark:text-red-400'
                            : ttlState.soon
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {ttlState.text}
                      </div>
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {share.authMode === 'account' && Array.isArray(share.allowedPeers) && share.allowedPeers.length > 1 ? (
                          (() => {
                            const rowPeerIdx = Math.min(selectedRowPeerMap[share.shareName] || 0, share.allowedPeers.length - 1);
                            const rowPeer = share.allowedPeers[rowPeerIdx];
                            const rowCopyId = `row-${share.shareName}-${rowPeer.username}`;
                            return (
                              <div className="inline-flex items-center gap-1">
                                <select
                                  aria-label={tx(`${share.shareName} 팀원 코드 선택`, `Select peer code for ${share.shareName}`)}
                                  value={rowPeerIdx}
                                  onChange={(e) =>
                                    setSelectedRowPeerMap((prev) => ({
                                      ...prev,
                                      [share.shareName]: Number(e.target.value),
                                    }))
                                  }
                                  className="max-w-[140px] px-2 py-1 text-xs tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200"
                                >
                                  {share.allowedPeers.map((p, pIdx) => (
                                    <option key={p.id || p.username} value={pIdx}>
                                      {p.intendedClientHost ? `${p.intendedClientHost} · ` : ''}
                                      {p.username}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(rowPeer.connectionCode || share.connectionCode, rowCopyId)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 rounded-md cursor-pointer whitespace-nowrap"
                                >
                                  {copiedCode === rowCopyId ? tx('복사 완료', 'Copied') : tx('코드 복사', 'Copy Code')}
                                </button>
                              </div>
                            );
                          })()
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleCopy(share.connectionCode, `row-${share.shareName}`)}
                            className="px-2.5 py-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 rounded-md cursor-pointer"
                          >
                            {copiedCode === `row-${share.shareName}` ? tx('복사 완료', 'Copied') : tx('코드 복사', 'Copy Code')}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!uncTarget}
                          onClick={() => {
                            if (uncTarget) void onOpenFolder(uncTarget);
                          }}
                          title={
                            uncTarget
                              ? tx(`${uncTarget} UNC 경로를 Windows 탐색기에서 열기`, `Open ${uncTarget} in Windows Explorer`)
                              : tx('유효한 UNC 경로가 없습니다', 'No valid UNC path')
                          }
                          aria-label={tx(`${share.shareName} 탐색기에서 열기`, `Open ${share.shareName} in Explorer`)}
                          className="px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-40 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {tx('탐색기에서 열기', 'Open in Explorer')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onOpenFolder(share.folderPath)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-md cursor-pointer"
                          title={tx('로컬 폴더 열기', 'Open Local Folder')}
                          aria-label={tx(`${share.shareName} 로컬 폴더 열기`, `Open ${share.shareName} local folder`)}
                        >
                          <FolderOpen className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveShare(share.shareName)}
                          className="p-1.5 text-slate-500 hover:text-red-500 rounded-md cursor-pointer"
                          title={tx('공유 해제', 'Remove Share')}
                          aria-label={tx(`${share.shareName} 공유 해제`, `Remove ${share.shareName} share`)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
