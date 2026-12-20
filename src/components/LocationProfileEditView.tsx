import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  FolderOpen,
  HardDrive,
  Laptop,
  Network,
  Plus,
  RotateCcw,
  Save,
  Server,
  Trash2,
} from 'lucide-react';
import {
  ActiveShare,
  AuthMode,
  LocalNetworkInfo,
  LocationClientTargetEntry,
  LocationHostPreset,
  LocationProfileFile,
  PeerAccountGrant,
  PolicyPatchMode,
  PortableHostShareEntry,
  ShareAccessScope,
  SharePermission,
} from '@/types/share';
import {
  generateSecureSharePassword,
  generateUniquePeerUsername,
  validateAccountUsername,
  validateFolderPath,
  validateIsolatedFolderPath,
  validateShareName,
  validateTargetHost,
} from '@/utils/connectionCode';
import { extractSubnetPrefix, formatSubnetExampleIp } from '@/utils/networkSubnet';
import { useI18n } from '@/i18n/I18nContext';

type EditorTab = 'general' | 'shares' | 'clients' | 'preset';

interface LocationProfileEditViewProps {
  profile: LocationProfileFile;
  isCurrentlyActive: boolean;
  netInfo: LocalNetworkInfo;
  activeShares: ActiveShare[];
  isSaving: boolean;
  onSelectFolder?: (currentPath: string) => Promise<string | null>;
  onCancel: () => void;
  onSave: (edited: LocationProfileFile, applyToWorkspace: boolean) => Promise<boolean>;
}

const DRIVE_LETTERS = [
  'Z:', 'Y:', 'X:', 'W:', 'V:', 'U:', 'T:', 'S:', 'R:', 'Q:', 'P:',
  'O:', 'N:', 'M:', 'L:', 'K:', 'J:', 'I:', 'H:', 'G:', 'F:', 'E:', 'D:',
];

const PATCH_MODE_OPTIONS: Array<{ value: '' | PolicyPatchMode; koLabel: string; enLabel: string }> = [
  { value: '', koLabel: '미지정 (기본 동작 유지)', enLabel: 'Unspecified (Keep default behavior)' },
  { value: 'safe_compat', koLabel: '안전 호환 패치 (SMB 서명·탐색 완화)', enLabel: 'Safe Compatibility Patch (Relax SMB signing & discovery)' },
  { value: 'rpc_printer_compat', koLabel: '프린터 RPC 공유 호환 패치', enLabel: 'Printer RPC Sharing Compatibility Patch' },
  { value: 'deep_stack_reset', koLabel: '심층 네트워크 스택 초기화', enLabel: 'Deep Network Stack Reset' },
  { value: 'strict_26h2_default', koLabel: 'Win 11 26H2 보안 기본값 원복', enLabel: 'Restore Win 11 26H2 Security Defaults' },
  { value: 'rpc_printer_default', koLabel: '프린터 RPC 개인정보 인증 기본값 복원', enLabel: 'Restore Printer RPC Privacy Auth Default' },
  { value: 'enable_uac_token_filter', koLabel: 'UAC 원격 관리 토큰 필터 완화 (LocalAccountTokenFilterPolicy=1)', enLabel: 'Relax UAC Remote Token Filter (LocalAccountTokenFilterPolicy=1)' },
  { value: 'disable_uac_token_filter', koLabel: 'UAC 원격 관리 토큰 필터 기본 차단 (LocalAccountTokenFilterPolicy=0)', enLabel: 'Block UAC Remote Token Filter by Default (LocalAccountTokenFilterPolicy=0)' },
  { value: 'enable_smbv1_client', koLabel: 'SMBv1 클라이언트 활성화 (구형 NAS)', enLabel: 'Enable SMBv1 Client (Legacy NAS)' },
  { value: 'legacy_bridge_compat', koLabel: 'Win 7/8 레거시 브릿지 호환', enLabel: 'Win 7/8 Legacy Bridge Compatibility' },
  { value: 'legacy_smb1_enable', koLabel: '레거시 SMB 1.0 호스트·클라이언트 활성화', enLabel: 'Enable Legacy SMB 1.0 Host & Client' },
  { value: 'legacy_bridge_rollback', koLabel: '레거시 브릿지 보안 원복', enLabel: 'Rollback Legacy Bridge Security' },
  { value: 'kir_duplicate_sid_compat', koLabel: '복제 OS 중복 SID 호환 KIR 패치 (1517186191=0)', enLabel: 'Cloned OS Duplicate SID KIR Patch (1517186191=0)' },
];

function formatUpdatedDate(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function nextAvailableDriveLetter(existing: LocationClientTargetEntry[]): string {
  const used = new Set(existing.map((c) => c.driveLetter.replace(/:?$/, ':').toUpperCase()));
  return DRIVE_LETTERS.find((dl) => !used.has(dl)) || 'Z:';
}

function resolveEditScope(
  authMode: AuthMode,
  accessScope?: ShareAccessScope,
  strictSingleUser?: boolean
): ShareAccessScope {
  if (authMode !== 'account') return 'standard';
  if (accessScope === 'single_peer' || accessScope === 'multi_peer' || accessScope === 'standard') {
    return accessScope;
  }
  return strictSingleUser ? 'single_peer' : 'standard';
}

export const LocationProfileEditView: React.FC<LocationProfileEditViewProps> = ({
  profile,
  isCurrentlyActive,
  netInfo,
  activeShares,
  isSaving,
  onSelectFolder,
  onCancel,
  onSave,
}) => {
  const { locale, tx } = useI18n();
  const activeSubnetPrefix = extractSubnetPrefix(netInfo.subnetPrefix, netInfo.primaryIp ? [netInfo.primaryIp] : []);
  const exampleSubnetPrefix = activeSubnetPrefix || '192.168.0';
  const exampleHostIp = formatSubnetExampleIp(activeSubnetPrefix, 10);
  const [activeTab, setActiveTab] = useState<EditorTab>('general');
  const [locationName, setLocationName] = useState(profile.locationName);
  const [description, setDescription] = useState(profile.description || '');
  const [subnetPrefix, setSubnetPrefix] = useState(profile.networkHint?.subnetPrefix || '');
  const [primaryIp, setPrimaryIp] = useState(profile.networkHint?.primaryIp || '');
  const [hostname, setHostname] = useState(profile.networkHint?.hostname || '');
  const [adapterName, setAdapterName] = useState(profile.networkHint?.adapterName || '');
  const [preferredPatchMode, setPreferredPatchMode] = useState<'' | PolicyPatchMode>(
    profile.preferredPatchMode || ''
  );

  const [savedShares, setSavedShares] = useState<PortableHostShareEntry[]>(() =>
    (profile.savedShares || []).map((s) => ({
      ...s,
      ...(Array.isArray(s.allowedPeers) ? { allowedPeers: s.allowedPeers.map((p) => ({ ...p })) } : {}),
    }))
  );
  const [clientTargets, setClientTargets] = useState<LocationClientTargetEntry[]>(() =>
    (profile.clientTargets || []).map((c) => ({ ...c }))
  );
  const [hasHostPreset, setHasHostPreset] = useState<boolean>(Boolean(profile.hostPreset));
  const [hostPreset, setHostPreset] = useState<LocationHostPreset>(() =>
    profile.hostPreset
      ? {
          ...profile.hostPreset,
          ...(Array.isArray(profile.hostPreset.allowedPeers)
            ? { allowedPeers: profile.hostPreset.allowedPeers.map((p) => ({ ...p })) }
            : {}),
        }
      : {
          folderPath: 'C:\\AhBiShared',
          shareName: 'AhBiShared',
          authMode: 'guest',
          permission: 'full',
          username: 'AhBiShare',
          password: '',
          ttlMinutes: undefined,
          autoRevokeOnExpiry: false,
        }
  );

  const [applyToWorkspace, setApplyToWorkspace] = useState<boolean>(isCurrentlyActive);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});

  const togglePasswordVisible = (key: string) => {
    setVisiblePasswords((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleFillCurrentNetwork = () => {
    setSubnetPrefix(netInfo.subnetPrefix);
    setPrimaryIp(netInfo.primaryIp);
    setHostname(netInfo.hostname);
    setAdapterName(netInfo.adapterName || '');
    setValidationError(null);
  };

  const handleBrowseShareFolder = async (idx: number) => {
    if (!onSelectFolder) return;
    const current = savedShares[idx]?.folderPath || 'C:\\AhBiShared';
    const picked = await onSelectFolder(current);
    if (picked) {
      setSavedShares((prev) =>
        prev.map((item, i) => (i === idx ? { ...item, folderPath: picked } : item))
      );
      setValidationError(null);
    }
  };

  const handleBrowsePresetFolder = async () => {
    if (!onSelectFolder) return;
    const picked = await onSelectFolder(hostPreset.folderPath || 'C:\\AhBiShared');
    if (picked) {
      setHostPreset((prev) => ({ ...prev, folderPath: picked }));
      setValidationError(null);
    }
  };

  const handleAddShare = () => {
    const idx = savedShares.length + 1;
    const baseName = idx === 1 ? 'AhBiShared' : `AhBiShared${idx}`;
    setSavedShares((prev) => [
      ...prev,
      {
        sourceHostName: hostname.trim() || netInfo.hostname,
        sourceIp: primaryIp.trim() || netInfo.primaryIp,
        shareName: baseName,
        folderPath: idx === 1 ? 'C:\\AhBiShared' : `C:\\AhBiShared\\Share${idx}`,
        uncPath: `\\\\${primaryIp.trim() || netInfo.primaryIp}\\${baseName}`,
        authMode: 'guest',
        permission: 'full',
        createdAt: new Date().toLocaleTimeString(locale === 'en' ? 'en-US' : 'ko-KR', { hour12: false }),
        updatedAt: new Date().toISOString(),
        connectionCode: '',
      },
    ]);
    setValidationError(null);
  };

  const handleImportActiveShares = () => {
    if (activeShares.length === 0) return;
    setSavedShares((prev) => {
      const existingNames = new Set(prev.map((s) => s.shareName.trim().toLowerCase()));
      const additions: PortableHostShareEntry[] = [];
      for (const sh of activeShares) {
        if (existingNames.has(sh.shareName.trim().toLowerCase())) continue;
        const shScope = resolveEditScope(sh.authMode, sh.accessScope, sh.strictSingleUser);
        const clonedPeers =
          sh.authMode === 'account' && Array.isArray(sh.allowedPeers)
            ? sh.allowedPeers.map((p) => ({ ...p }))
            : undefined;
        additions.push({
          sourceHostName: sh.sourceHostName || netInfo.hostname,
          sourceIp: sh.sourceIp || netInfo.primaryIp,
          shareName: sh.shareName,
          folderPath: sh.folderPath,
          uncPath: sh.uncPath,
          authMode: sh.authMode,
          permission: sh.permission,
          ...(sh.username ? { username: sh.username } : {}),
          ...(sh.restoredPassword ? { password: sh.restoredPassword } : {}),
          ...(sh.authMode === 'account'
            ? {
                accessScope: shScope,
                strictSingleUser: shScope === 'single_peer',
                ...(sh.intendedClientHost ? { intendedClientHost: sh.intendedClientHost } : {}),
                ...(clonedPeers ? { allowedPeers: clonedPeers } : {}),
              }
            : {}),
          createdAt: sh.createdAt,
          updatedAt: sh.updatedAt || new Date().toISOString(),
          ...(typeof sh.ttlMinutes === 'number' && sh.ttlMinutes > 0
            ? { ttlMinutes: sh.ttlMinutes, expiresAt: sh.expiresAt, autoRevokeOnExpiry: sh.autoRevokeOnExpiry }
            : {}),
          connectionCode: sh.connectionCode,
        });
      }
      return [...prev, ...additions];
    });
    setValidationError(null);
  };

  const handleUpdateShare = (idx: number, patch: Partial<PortableHostShareEntry>) => {
    setSavedShares((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const merged: PortableHostShareEntry = { ...item, ...patch };
        if (merged.authMode === 'account') {
          const scope = resolveEditScope(merged.authMode, merged.accessScope, merged.strictSingleUser);
          if (scope === 'single_peer') {
            const existingPeer = merged.allowedPeers?.[0];
            const nextPass = merged.password || '';
            const nextEnc = !nextPass ? merged.encryptedCredentials : undefined;
            merged.allowedPeers = [
              {
                id: existingPeer?.id || 'single-peer',
                username: merged.username || '',
                ...(nextPass ? { password: nextPass } : {}),
                ...(nextEnc ? { encryptedCredentials: nextEnc } : {}),
                permission: merged.permission,
                ...(merged.intendedClientHost?.trim()
                  ? { intendedClientHost: merged.intendedClientHost.trim() }
                  : {}),
              },
            ];
          }
        }
        return merged;
      })
    );
    setValidationError(null);
  };

  const handleUpdateShareScope = (idx: number, nextScope: ShareAccessScope) => {
    setSavedShares((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (nextScope === 'single_peer') {
          const curUser = (item.username || '').trim();
          const nextUser =
            !curUser || curUser.toLowerCase() === 'ahbishare'
              ? generateUniquePeerUsername(item.intendedClientHost || item.shareName || 'Peer')
              : curUser;
          const nextPass =
            item.password || (item.encryptedCredentials ? '' : generateSecureSharePassword(12));
          const nextEnc = !nextPass ? item.encryptedCredentials : undefined;
          return {
            ...item,
            accessScope: 'single_peer',
            strictSingleUser: true,
            username: nextUser,
            password: nextPass,
            ...(nextEnc ? { encryptedCredentials: nextEnc } : { encryptedCredentials: undefined }),
            allowedPeers: [
              {
                id: item.allowedPeers?.[0]?.id || 'single-peer',
                username: nextUser,
                ...(nextPass ? { password: nextPass } : {}),
                ...(nextEnc ? { encryptedCredentials: nextEnc } : {}),
                permission: item.permission,
                ...(item.intendedClientHost?.trim()
                  ? { intendedClientHost: item.intendedClientHost.trim() }
                  : {}),
              },
            ],
          };
        }
        if (nextScope === 'multi_peer') {
          const existingPeers =
            Array.isArray(item.allowedPeers) && item.allowedPeers.length > 0
              ? item.allowedPeers.map((p) => ({ ...p }))
              : [
                  {
                    id: `peer-${Date.now()}-1`,
                    username:
                      (item.username || '').trim() &&
                      (item.username || '').trim().toLowerCase() !== 'ahbishare'
                        ? (item.username || '').trim()
                        : generateUniquePeerUsername('Team1'),
                    ...(item.password
                      ? { password: item.password }
                      : item.encryptedCredentials
                        ? { encryptedCredentials: item.encryptedCredentials }
                        : { password: generateSecureSharePassword(12) }),
                    permission: item.permission,
                    ...(item.intendedClientHost?.trim()
                      ? { intendedClientHost: item.intendedClientHost.trim() }
                      : {}),
                  },
                ];
          const primary = existingPeers[0];
          return {
            ...item,
            accessScope: 'multi_peer',
            strictSingleUser: false,
            username: primary.username,
            password: primary.password || '',
            encryptedCredentials: !primary.password ? primary.encryptedCredentials : undefined,
            permission: primary.permission,
            allowedPeers: existingPeers,
          };
        }
        return {
          ...item,
          accessScope: 'standard',
          strictSingleUser: false,
          intendedClientHost: undefined,
          allowedPeers: undefined,
        };
      })
    );
    setValidationError(null);
  };

  const handleUpdateSharePeers = (idx: number, nextPeers: PeerAccountGrant[]) => {
    setSavedShares((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const primary = nextPeers[0];
        return {
          ...item,
          allowedPeers: nextPeers,
          ...(primary
            ? {
                username: primary.username,
                password: primary.password || '',
                encryptedCredentials: !primary.password ? primary.encryptedCredentials : undefined,
                permission: primary.permission,
              }
            : {}),
        };
      })
    );
    setValidationError(null);
  };

  const handleRemoveShare = (idx: number) => {
    setSavedShares((prev) => prev.filter((_, i) => i !== idx));
    setVisiblePasswords((prev) => {
      const next: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith('share-')) {
          next[k] = v;
        } else {
          const n = parseInt(k.slice(6), 10);
          if (!Number.isNaN(n)) {
            if (n < idx) next[k] = v;
            else if (n > idx) next[`share-${n - 1}`] = v;
          }
        }
      }
      return next;
    });
    setValidationError(null);
  };

  const handleAddClientTarget = () => {
    setClientTargets((prev) => [
      ...prev,
      {
        targetHost: primaryIp.trim() || netInfo.primaryIp || exampleHostIp,
        shareName: savedShares[0]?.shareName || 'AhBiShared',
        driveLetter: nextAvailableDriveLetter(prev),
        authMode: 'guest',
        persistent: true,
      },
    ]);
    setValidationError(null);
  };

  const handleUpdateClientTarget = (idx: number, patch: Partial<LocationClientTargetEntry>) => {
    setClientTargets((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
    setValidationError(null);
  };

  const handleRemoveClientTarget = (idx: number) => {
    setClientTargets((prev) => prev.filter((_, i) => i !== idx));
    setVisiblePasswords((prev) => {
      const next: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith('client-')) {
          next[k] = v;
        } else {
          const n = parseInt(k.slice(7), 10);
          if (!Number.isNaN(n)) {
            if (n < idx) next[k] = v;
            else if (n > idx) next[`client-${n - 1}`] = v;
          }
        }
      }
      return next;
    });
    setValidationError(null);
  };

  const handleCopyFirstShareToPreset = () => {
    const first = savedShares[0];
    if (!first) return;
    const scope = resolveEditScope(first.authMode, first.accessScope, first.strictSingleUser);
    setHasHostPreset(true);
    setHostPreset({
      folderPath: first.folderPath || 'C:\\AhBiShared',
      shareName: first.shareName || 'AhBiShared',
      authMode: first.authMode,
      permission: first.permission,
      username: first.authMode === 'account' ? first.username || 'AhBiShare' : 'AhBiShare',
      password: first.authMode === 'account' ? first.password || '' : '',
      ...(first.authMode === 'account' && first.encryptedCredentials && !first.password
        ? { encryptedCredentials: first.encryptedCredentials }
        : {}),
      ...(first.authMode === 'account'
        ? {
            accessScope: scope,
            strictSingleUser: scope === 'single_peer',
            ...(first.intendedClientHost ? { intendedClientHost: first.intendedClientHost } : {}),
            ...(Array.isArray(first.allowedPeers)
              ? { allowedPeers: first.allowedPeers.map((p) => ({ ...p })) }
              : {}),
          }
        : {}),
      ttlMinutes: first.ttlMinutes,
      autoRevokeOnExpiry: first.autoRevokeOnExpiry,
    });
    setValidationError(null);
  };

  const updateHostPresetState = (patch: Partial<LocationHostPreset>) => {
    setHostPreset((prev) => {
      const merged: LocationHostPreset = { ...prev, ...patch };
      if (merged.authMode === 'account') {
        const scope = resolveEditScope(merged.authMode, merged.accessScope, merged.strictSingleUser);
        if (scope === 'single_peer') {
          const existingPeer = merged.allowedPeers?.[0];
          const nextPass = merged.password || '';
          const nextEnc = !nextPass ? merged.encryptedCredentials : undefined;
          merged.allowedPeers = [
            {
              id: existingPeer?.id || 'single-peer',
              username: merged.username || '',
              ...(nextPass ? { password: nextPass } : {}),
              ...(nextEnc ? { encryptedCredentials: nextEnc } : {}),
              permission: merged.permission,
              ...(merged.intendedClientHost?.trim()
                ? { intendedClientHost: merged.intendedClientHost.trim() }
                : {}),
            },
          ];
        }
      }
      return merged;
    });
    setValidationError(null);
  };

  const handleUpdatePresetScope = (nextScope: ShareAccessScope) => {
    setHostPreset((prev) => {
      if (nextScope === 'single_peer') {
        const curUser = (prev.username || '').trim();
        const nextUser =
          !curUser || curUser.toLowerCase() === 'ahbishare'
            ? generateUniquePeerUsername(prev.intendedClientHost || prev.shareName || 'Peer')
            : curUser;
        const nextPass =
          prev.password || (prev.encryptedCredentials ? '' : generateSecureSharePassword(12));
        const nextEnc = !nextPass ? prev.encryptedCredentials : undefined;
        return {
          ...prev,
          accessScope: 'single_peer',
          strictSingleUser: true,
          username: nextUser,
          password: nextPass,
          ...(nextEnc ? { encryptedCredentials: nextEnc } : { encryptedCredentials: undefined }),
          allowedPeers: [
            {
              id: prev.allowedPeers?.[0]?.id || 'single-peer',
              username: nextUser,
              ...(nextPass ? { password: nextPass } : {}),
              ...(nextEnc ? { encryptedCredentials: nextEnc } : {}),
              permission: prev.permission,
              ...(prev.intendedClientHost?.trim()
                ? { intendedClientHost: prev.intendedClientHost.trim() }
                : {}),
            },
          ],
        };
      }
      if (nextScope === 'multi_peer') {
        const existingPeers =
          Array.isArray(prev.allowedPeers) && prev.allowedPeers.length > 0
            ? prev.allowedPeers.map((p) => ({ ...p }))
            : [
                {
                  id: `peer-${Date.now()}-1`,
                  username:
                    (prev.username || '').trim() &&
                    (prev.username || '').trim().toLowerCase() !== 'ahbishare'
                      ? (prev.username || '').trim()
                      : generateUniquePeerUsername('Team1'),
                  ...(prev.password
                    ? { password: prev.password }
                    : prev.encryptedCredentials
                      ? { encryptedCredentials: prev.encryptedCredentials }
                      : { password: generateSecureSharePassword(12) }),
                  permission: prev.permission,
                  ...(prev.intendedClientHost?.trim()
                    ? { intendedClientHost: prev.intendedClientHost.trim() }
                    : {}),
                },
              ];
        const primary = existingPeers[0];
        return {
          ...prev,
          accessScope: 'multi_peer',
          strictSingleUser: false,
          username: primary.username,
          password: primary.password || '',
          encryptedCredentials: !primary.password ? primary.encryptedCredentials : undefined,
          permission: primary.permission,
          allowedPeers: existingPeers,
        };
      }
      return {
        ...prev,
        accessScope: 'standard',
        strictSingleUser: false,
        intendedClientHost: undefined,
        allowedPeers: undefined,
      };
    });
    setValidationError(null);
  };

  const handleUpdatePresetPeers = (nextPeers: PeerAccountGrant[]) => {
    setHostPreset((prev) => {
      const primary = nextPeers[0];
      return {
        ...prev,
        allowedPeers: nextPeers,
        ...(primary
          ? {
              username: primary.username,
              password: primary.password || '',
              encryptedCredentials: !primary.password ? primary.encryptedCredentials : undefined,
              permission: primary.permission,
            }
          : {}),
      };
    });
    setValidationError(null);
  };

  const validateAndSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = locationName.trim();
    if (!cleanName) {
      setActiveTab('general');
      setValidationError(tx('사용장소 이름을 입력하세요.', 'Enter a location name.'));
      return;
    }

    for (let i = 0; i < savedShares.length; i++) {
      const sh = savedShares[i];
      const normalizedFolder = sh.folderPath.trim().replace(/\//g, '\\');
      const shareNameErr = validateShareName(sh.shareName);
      if (shareNameErr) {
        setActiveTab('shares');
        setValidationError(
          tx(`호스트 공유폴더 #${i + 1}: ${shareNameErr}`, `Host Shared Folder #${i + 1}: ${shareNameErr}`)
        );
        return;
      }
      const shScope = resolveEditScope(sh.authMode, sh.accessScope, sh.strictSingleUser);
      const isIsolatedShare =
        sh.authMode === 'account' && (shScope === 'single_peer' || shScope === 'multi_peer');
      const folderPathErr = isIsolatedShare
        ? validateIsolatedFolderPath(normalizedFolder)
        : validateFolderPath(normalizedFolder);
      if (folderPathErr) {
        setActiveTab('shares');
        setValidationError(
          tx(`호스트 공유폴더 #${i + 1}: ${folderPathErr}`, `Host Shared Folder #${i + 1}: ${folderPathErr}`)
        );
        return;
      }
      if (sh.authMode === 'account') {
        if (shScope === 'multi_peer') {
          const peersList = Array.isArray(sh.allowedPeers) ? sh.allowedPeers : [];
          if (peersList.length === 0) {
            setActiveTab('shares');
            setValidationError(
              tx(
                `호스트 공유폴더 '${sh.shareName}': 팀원 계정을 최소 1명 이상 추가하세요.`,
                `Host Shared Folder '${sh.shareName}': Add at least 1 team member account.`
              )
            );
            return;
          }
          const seenUsers = new Set<string>();
          for (let pIdx = 0; pIdx < peersList.length; pIdx++) {
            const p = peersList[pIdx];
            const pUser = (p.username || '').trim();
            const pUserErr = validateAccountUsername(pUser);
            if (pUserErr) {
              setActiveTab('shares');
              setValidationError(
                tx(
                  `호스트 공유폴더 '${sh.shareName}' 팀원 #${pIdx + 1}: ${pUserErr}`,
                  `Host Shared Folder '${sh.shareName}' Member #${pIdx + 1}: ${pUserErr}`
                )
              );
              return;
            }
            const lower = pUser.toLowerCase();
            if (seenUsers.has(lower)) {
              setActiveTab('shares');
              setValidationError(
                tx(
                  `호스트 공유폴더 '${sh.shareName}': 중복된 팀원 계정 ID '${pUser}'가 있습니다.`,
                  `Host Shared Folder '${sh.shareName}': Duplicate team member username '${pUser}'.`
                )
              );
              return;
            }
            seenUsers.add(lower);
            if (!(p.password || '').trim() && !p.encryptedCredentials) {
              setActiveTab('shares');
              setValidationError(
                tx(
                  `호스트 공유폴더 '${sh.shareName}' 팀원 #${pIdx + 1}(${pUser})의 비밀번호를 입력하세요.`,
                  `Enter a password for host shared folder '${sh.shareName}' member #${pIdx + 1} (${pUser}).`
                )
              );
              return;
            }
          }
        } else {
          const shareUserErr = validateAccountUsername(sh.username || '');
          if (shareUserErr) {
            setActiveTab('shares');
            setValidationError(
              tx(
                `호스트 공유폴더 '${sh.shareName}': ${shareUserErr}`,
                `Host Shared Folder '${sh.shareName}': ${shareUserErr}`
              )
            );
            return;
          }
          if (!(sh.password || '').trim() && !sh.encryptedCredentials) {
            setActiveTab('shares');
            setValidationError(
              tx(
                `호스트 공유폴더 '${sh.shareName}'의 보안 계정 비밀번호를 입력하세요.`,
                `Enter a password for host shared folder '${sh.shareName}'.`
              )
            );
            return;
          }
        }
      }
    }

    const seenDrives = new Set<string>();
    for (let i = 0; i < clientTargets.length; i++) {
      const ct = clientTargets[i];
      const dl = (ct.driveLetter || '').trim().replace(/:?$/, ':').toUpperCase();
      const targetHostErr = validateTargetHost(ct.targetHost);
      if (targetHostErr) {
        setActiveTab('clients');
        setValidationError(
          tx(`클라이언트 드라이브 #${i + 1}: ${targetHostErr}`, `Client Drive #${i + 1}: ${targetHostErr}`)
        );
        return;
      }
      const clientShareErr = validateShareName(ct.shareName);
      if (clientShareErr) {
        setActiveTab('clients');
        setValidationError(
          tx(`클라이언트 드라이브 #${i + 1}: ${clientShareErr}`, `Client Drive #${i + 1}: ${clientShareErr}`)
        );
        return;
      }
      if (!/^[D-Z]:$/.test(dl)) {
        setActiveTab('clients');
        setValidationError(
          tx(
            `클라이언트 드라이브 #${i + 1}의 드라이브 문자가 올바르지 않습니다 (D:~Z:).`,
            `Client Drive #${i + 1} has an invalid drive letter (D:–Z:).`
          )
        );
        return;
      }
      if (seenDrives.has(dl)) {
        setActiveTab('clients');
        setValidationError(
          tx(
            `클라이언트 드라이브에 '${dl}' 문자가 중복 지정되었습니다.`,
            `Drive letter '${dl}' is duplicated across client drives.`
          )
        );
        return;
      }
      if (ct.authMode === 'account' && !(ct.username || '').trim()) {
        setActiveTab('clients');
        setValidationError(
          tx(
            `클라이언트 드라이브 '${dl}'의 접속 계정 이름을 입력하세요.`,
            `Enter a username for client drive '${dl}'.`
          )
        );
        return;
      }
      if (ct.authMode === 'account' && !(ct.password || '').trim() && !ct.encryptedCredentials) {
        setActiveTab('clients');
        setValidationError(
          tx(
            `클라이언트 드라이브 '${dl}'의 접속 비밀번호를 입력하세요.`,
            `Enter a password for client drive '${dl}'.`
          )
        );
        return;
      }
      seenDrives.add(dl);
    }

    if (hasHostPreset) {
      const presetFolder = hostPreset.folderPath.trim().replace(/\//g, '\\');
      const presetShareErr = validateShareName(hostPreset.shareName);
      if (presetShareErr) {
        setActiveTab('preset');
        setValidationError(tx(`호스트 폼 프리셋: ${presetShareErr}`, `Host Form Preset: ${presetShareErr}`));
        return;
      }
      const presetScope = resolveEditScope(
        hostPreset.authMode,
        hostPreset.accessScope,
        hostPreset.strictSingleUser
      );
      const isPresetIsolated =
        hostPreset.authMode === 'account' &&
        (presetScope === 'single_peer' || presetScope === 'multi_peer');
      const presetFolderErr = isPresetIsolated
        ? validateIsolatedFolderPath(presetFolder)
        : validateFolderPath(presetFolder);
      if (presetFolderErr) {
        setActiveTab('preset');
        setValidationError(tx(`호스트 폼 프리셋: ${presetFolderErr}`, `Host Form Preset: ${presetFolderErr}`));
        return;
      }
      if (hostPreset.authMode === 'account') {
        if (presetScope === 'multi_peer') {
          const peersList = Array.isArray(hostPreset.allowedPeers) ? hostPreset.allowedPeers : [];
          if (peersList.length === 0) {
            setActiveTab('preset');
            setValidationError(
              tx(
                '호스트 폼 프리셋: 팀원 계정을 최소 1명 이상 추가하세요.',
                'Host Form Preset: Add at least 1 team member account.'
              )
            );
            return;
          }
          const seenUsers = new Set<string>();
          for (let pIdx = 0; pIdx < peersList.length; pIdx++) {
            const p = peersList[pIdx];
            const pUser = (p.username || '').trim();
            const pUserErr = validateAccountUsername(pUser);
            if (pUserErr) {
              setActiveTab('preset');
              setValidationError(
                tx(
                  `호스트 폼 프리셋 팀원 #${pIdx + 1}: ${pUserErr}`,
                  `Host Form Preset Member #${pIdx + 1}: ${pUserErr}`
                )
              );
              return;
            }
            const lower = pUser.toLowerCase();
            if (seenUsers.has(lower)) {
              setActiveTab('preset');
              setValidationError(
                tx(
                  `호스트 폼 프리셋: 중복된 팀원 계정 ID '${pUser}'가 있습니다.`,
                  `Host Form Preset: Duplicate team member username '${pUser}'.`
                )
              );
              return;
            }
            seenUsers.add(lower);
            if (!(p.password || '').trim() && !p.encryptedCredentials) {
              setActiveTab('preset');
              setValidationError(
                tx(
                  `호스트 폼 프리셋 팀원 #${pIdx + 1}(${pUser})의 비밀번호를 입력하세요.`,
                  `Enter a password for Host Form Preset member #${pIdx + 1} (${pUser}).`
                )
              );
              return;
            }
          }
        } else {
          const presetUserErr = validateAccountUsername(hostPreset.username || '');
          if (presetUserErr) {
            setActiveTab('preset');
            setValidationError(tx(`호스트 폼 프리셋: ${presetUserErr}`, `Host Form Preset: ${presetUserErr}`));
            return;
          }
          if (!(hostPreset.password || '').trim() && !hostPreset.encryptedCredentials) {
            setActiveTab('preset');
            setValidationError(
              tx(
                '호스트 폼 프리셋의 보안 계정 비밀번호를 입력하세요.',
                'Enter a password for the Host Form Preset account.'
              )
            );
            return;
          }
        }
      }
    }

    setValidationError(null);
    const updatedProfile: LocationProfileFile = {
      ...profile,
      locationName: cleanName,
      description: description.trim(),
      networkHint: {
        subnetPrefix: subnetPrefix.trim(),
        primaryIp: primaryIp.trim(),
        hostname: hostname.trim(),
        ...(adapterName.trim() ? { adapterName: adapterName.trim() } : {}),
      },
      savedShares,
      clientTargets,
      ...(hasHostPreset ? { hostPreset } : { hostPreset: undefined }),
      ...(preferredPatchMode ? { preferredPatchMode } : { preferredPatchMode: undefined }),
    };

    await onSave(updatedProfile, applyToWorkspace);
  };

  return (
    <form onSubmit={(e) => void validateAndSubmit(e)} className="flex flex-col flex-1 min-h-0">
      <div className="px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            id="btn-back-location-list"
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {tx('목록으로', 'Back to List')}
          </button>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
              {tx(
                `‘${profile.locationName}’ 프로필 파일 내용 수정`,
                `Edit '${profile.locationName}' Profile File`
              )}
            </h3>
            <p className="tabular-data text-xs text-slate-500 dark:text-slate-400 truncate">
              {profile.profileId}.location.json · {tx('최근 저장', 'Last saved')} {formatUpdatedDate(profile.updatedAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === 'general'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            {tx('기본 · 네트워크', 'General · Network')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('shares')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === 'shares'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span className="tabular-data">{tx(`호스트 공유 (${savedShares.length})`, `Host Shares (${savedShares.length})`)}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('clients')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === 'clients'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span className="tabular-data">{tx(`클라이언트 (${clientTargets.length})`, `Clients (${clientTargets.length})`)}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preset')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === 'preset'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Laptop className="w-3.5 h-3.5" />
            {tx('호스트 프리셋', 'Host Preset')}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-5">
        {validationError && (
          <div
            role="alert"
            className="px-4 py-3 rounded-lg border border-red-300 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-xs font-medium text-red-700 dark:text-red-300"
          >
            {validationError}
          </div>
        )}

        {activeTab === 'general' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="edit-loc-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {tx('사용장소 이름', 'Location Name')}
                </label>
                <input
                  id="edit-loc-name"
                  type="text"
                  value={locationName}
                  onChange={(e) => {
                    setLocationName(e.target.value);
                    setValidationError(null);
                  }}
                  placeholder={tx('예: 청운 본사 사무실, 자택', 'e.g. HQ Office, Home')}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="mt-1 tabular-data text-[11px] text-slate-500 dark:text-slate-400">
                  {tx(
                    `이름을 변경해도 기존 파일 ID(${profile.profileId}.location.json)에 그대로 덮어씁니다.`,
                    `Renaming still updates the same file ID (${profile.profileId}.location.json).`
                  )}
                </p>
              </div>

              <div>
                <label
                  htmlFor="edit-loc-desc"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {tx('메모 (선택)', 'Memo (Optional)')}
                </label>
                <input
                  id="edit-loc-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={tx('예: 디자인실 공유폴더 + NAS Z드라이브', 'e.g. Design team share + NAS Z: drive')}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                    {tx('참고 네트워크 대역 힌트', 'Reference Network Hints')}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tx(
                      '장소 검색·식별 및 기본 호스트 IP 참조에 활용됩니다.',
                      'Used for location matching, identification, and default host IP lookup.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleFillCurrentNetwork}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {tx(
                    `현재 PC 네트워크 정보 적용 (${netInfo.primaryIp})`,
                    `Use Current PC Network (${netInfo.primaryIp})`
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="edit-loc-subnet"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    {tx('서브넷 접두사', 'Subnet Prefix')}
                  </label>
                  <input
                    id="edit-loc-subnet"
                    type="text"
                    value={subnetPrefix}
                    onChange={(e) => setSubnetPrefix(e.target.value)}
                    placeholder={tx(`예: ${exampleSubnetPrefix}`, `e.g. ${exampleSubnetPrefix}`)}
                    className="w-full px-3 py-2 tabular-data text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-loc-ip"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    {tx('주 IP 주소', 'Primary IP')}
                  </label>
                  <input
                    id="edit-loc-ip"
                    type="text"
                    value={primaryIp}
                    onChange={(e) => setPrimaryIp(e.target.value)}
                    placeholder={tx(`예: ${exampleHostIp}`, `e.g. ${exampleHostIp}`)}
                    className="w-full px-3 py-2 tabular-data text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-loc-hostname"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    {tx('호스트 PC 이름', 'Host PC Name')}
                  </label>
                  <input
                    id="edit-loc-hostname"
                    type="text"
                    value={hostname}
                    onChange={(e) => setHostname(e.target.value)}
                    placeholder={tx('예: OFFICE-MAIN-01', 'e.g. OFFICE-MAIN-01')}
                    className="w-full px-3 py-2 tabular-data text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-loc-adapter"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    {tx('어댑터명 (선택)', 'Adapter Name (Optional)')}
                  </label>
                  <input
                    id="edit-loc-adapter"
                    type="text"
                    value={adapterName}
                    onChange={(e) => setAdapterName(e.target.value)}
                    placeholder={tx('예: Ethernet, Wi-Fi', 'e.g. Ethernet, Wi-Fi')}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <label
                htmlFor="edit-loc-patch-mode"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                {tx('선호 OS 네트워크 호환 모드 기록 (선택)', 'Preferred OS Network Compatibility Mode (Optional)')}
              </label>
              <select
                id="edit-loc-patch-mode"
                value={preferredPatchMode}
                onChange={(e) => setPreferredPatchMode(e.target.value as '' | PolicyPatchMode)}
                className="w-full sm:w-96 px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {PATCH_MODE_OPTIONS.map((opt) => (
                  <option key={opt.value || 'none'} value={opt.value}>
                    {locale === 'en' ? opt.enLabel : opt.koLabel}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {activeTab === 'shares' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                  {tx(
                    `일괄 적용 대상 호스트 공유폴더 (${savedShares.length}건)`,
                    `Batch Host Shared Folders (${savedShares.length})`
                  )}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tx(
                    '이 장소 일괄 적용 시 현재 PC에 순서대로 개설·재적용할 공유폴더 목록입니다.',
                    'Shared folders to create or reapply on this PC in sequence when applying this location.'
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeShares.length > 0 && (
                  <button
                    type="button"
                    onClick={handleImportActiveShares}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {tx(
                      `현재 활성 공유(${activeShares.length}) 추가`,
                      `Import Active Shares (${activeShares.length})`
                    )}
                  </button>
                )}
                <button
                  id="btn-edit-add-share"
                  type="button"
                  onClick={handleAddShare}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {tx('공유폴더 추가', 'Add Share')}
                </button>
              </div>
            </div>

            {savedShares.length === 0 ? (
              <div className="py-10 px-4 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl space-y-2">
                <Server className="w-5 h-5 text-slate-400 mx-auto" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {tx('저장된 호스트 공유폴더가 없습니다.', 'No saved host shared folders.')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tx(
                    "클라이언트 전용 장소라면 비워 두거나, 우측 상단의 '공유폴더 추가'를 눌러 추가하세요.",
                    "Leave empty for client-only locations, or click 'Add Share' above to register a folder."
                  )}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {savedShares.map((sh, idx) => {
                  const pwdKey = `share-${idx}`;
                  const showPwd = Boolean(visiblePasswords[pwdKey]);
                  return (
                    <div
                      key={`edit-share-${idx}`}
                      className="p-4 bg-white dark:bg-slate-900/50 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="tabular-data text-xs font-bold text-slate-800 dark:text-slate-200">
                          {tx(`호스트 공유 #${idx + 1}`, `Host Share #${idx + 1}`)} · {sh.shareName || tx('(공유명 미입력)', '(No share name)')}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveShare(idx)}
                          className="px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {tx('항목 삭제', 'Remove')}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('공유 이름', 'Share Name')}
                          </label>
                          <input
                            type="text"
                            value={sh.shareName}
                            onChange={(e) => handleUpdateShare(idx, { shareName: e.target.value })}
                            placeholder={tx('예: AhBiShared', 'e.g. AhBiShared')}
                            className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('로컬 폴더 경로', 'Local Folder Path')}
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={sh.folderPath}
                              onChange={(e) => handleUpdateShare(idx, { folderPath: e.target.value })}
                              placeholder={tx('예: D:\\SharedDocs', 'e.g. D:\\SharedDocs')}
                              className="flex-1 min-w-0 px-3 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            {onSelectFolder && (
                              <button
                                type="button"
                                onClick={() => void handleBrowseShareFolder(idx)}
                                title={tx('폴더 선택', 'Select Folder')}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                {tx('선택', 'Browse')}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('인증 방식', 'Auth Mode')}
                          </label>
                          <select
                            value={sh.authMode}
                            onChange={(e) => {
                              const mode = e.target.value as AuthMode;
                              handleUpdateShare(idx, {
                                authMode: mode,
                                ...(mode === 'account' && !sh.username ? { username: 'AhBiShare' } : {}),
                                ...(mode === 'guest'
                                  ? {
                                      password: '',
                                      encryptedCredentials: undefined,
                                      accessScope: undefined,
                                      strictSingleUser: undefined,
                                      intendedClientHost: undefined,
                                      allowedPeers: undefined,
                                    }
                                  : {}),
                              });
                            }}
                            className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="guest">{tx('무비밀번호 (Guest / 간편)', 'No Password (Guest / Quick)')}</option>
                            <option value="account">{tx('보안 계정 (Account)', 'Secure Account (Account)')}</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('허용 권한', 'Permission')}
                          </label>
                          <select
                            value={sh.permission}
                            onChange={(e) =>
                              handleUpdateShare(idx, { permission: e.target.value as SharePermission })
                            }
                            className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="full">{tx('모든 권한 (읽기/쓰기)', 'Full Access (Read/Write)')}</option>
                            <option value="read">{tx('읽기 전용', 'Read Only')}</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('원본 호스트 / IP', 'Source Host / IP')}
                          </label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={sh.sourceHostName}
                              onChange={(e) =>
                                handleUpdateShare(idx, { sourceHostName: e.target.value })
                              }
                              placeholder={tx('PC명', 'PC Name')}
                              className="w-full px-2.5 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <input
                              type="text"
                              value={sh.sourceIp}
                              onChange={(e) => handleUpdateShare(idx, { sourceIp: e.target.value })}
                              placeholder={tx('IP 주소', 'IP Address')}
                              className="w-full px-2.5 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        </div>
                      </div>

                      {sh.authMode === 'account' && (() => {
                        const shScope = resolveEditScope(sh.authMode, sh.accessScope, sh.strictSingleUser);
                        const peersList = Array.isArray(sh.allowedPeers) ? sh.allowedPeers : [];
                        return (
                          <div className="space-y-3 pt-1">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                  {tx('접근 격리 범위', 'Access Isolation Scope')}
                                </label>
                                <select
                                  value={shScope}
                                  onChange={(e) =>
                                    handleUpdateShareScope(idx, e.target.value as ShareAccessScope)
                                  }
                                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                  <option value="standard">{tx('일반 공용 계정', 'Standard Shared Account')}</option>
                                  <option value="single_peer">{tx('1:1 상대 PC 1대 전용 격리', '1:1 Single Peer Isolation')}</option>
                                  <option value="multi_peer">{tx('사무실 다수 팀원 개별 계정 격리', 'Multi-Peer Team Isolation')}</option>
                                </select>
                              </div>

                              {shScope === 'single_peer' && (
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                    {tx('접속 허용 대상 PC명 (선택)', 'Intended Peer PC Name (Optional)')}
                                  </label>
                                  <input
                                    type="text"
                                    value={sh.intendedClientHost || ''}
                                    onChange={(e) =>
                                      handleUpdateShare(idx, { intendedClientHost: e.target.value })
                                    }
                                    placeholder={tx('예: PC-B, DESIGN-02', 'e.g. PC-B, DESIGN-02')}
                                    className="w-full px-3 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                  />
                                </div>
                              )}
                            </div>

                            {shScope !== 'multi_peer' ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                    {tx('공유 계정명', 'Share Username')}
                                  </label>
                                  <input
                                    type="text"
                                    value={sh.username || ''}
                                    onChange={(e) => handleUpdateShare(idx, { username: e.target.value })}
                                    placeholder={shScope === 'single_peer' ? 'ABPeer_...' : tx('예: AhBiShare', 'e.g. AhBiShare')}
                                    className="w-full px-3 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                    {tx('공유 비밀번호', 'Share Password')}
                                  </label>
                                  <div className="relative">
                                    <input
                                      type={showPwd ? 'text' : 'password'}
                                      value={sh.password || ''}
                                      onChange={(e) => handleUpdateShare(idx, { password: e.target.value })}
                                      placeholder={
                                        sh.encryptedCredentials
                                          ? tx('기존 암호 유지 (변경 시에만 새 암호 입력)', 'Keep existing password (enter only to change)')
                                          : tx('새 비밀번호 입력', 'Enter new password')
                                      }
                                      className="w-full pl-3 pr-9 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => togglePasswordVisible(pwdKey)}
                                      aria-label={showPwd ? tx('비밀번호 숨기기', 'Hide password') : tx('비밀번호 보기', 'Show password')}
                                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                    >
                                      {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-data">
                                    {tx(`팀원 개별 계정 목록 (${peersList.length}명)`, `Team Peer Accounts (${peersList.length})`)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateSharePeers(idx, [
                                        ...peersList,
                                        {
                                          id: `peer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                          username: generateUniquePeerUsername(
                                            `Team${peersList.length + 1}`,
                                            peersList.map((p) => p.username)
                                          ),
                                          password: generateSecureSharePassword(12),
                                          permission: sh.permission,
                                          intendedClientHost: '',
                                        },
                                      ])
                                    }
                                    className="px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
                                    {tx('팀원 추가', 'Add Peer')}
                                  </button>
                                </div>
                                <div className="space-y-2">
                                  {peersList.map((peer, pIdx) => {
                                    const peerPwdKey = `share-${idx}-peer-${pIdx}`;
                                    const showPeerPwd = Boolean(visiblePasswords[peerPwdKey]);
                                    return (
                                      <div
                                        key={peer.id || `${idx}-${pIdx}`}
                                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70"
                                      >
                                        <div className="sm:col-span-3">
                                          <input
                                            type="text"
                                            value={peer.intendedClientHost || ''}
                                            onChange={(e) => {
                                              const next = peersList.map((item, k) =>
                                                k === pIdx ? { ...item, intendedClientHost: e.target.value } : item
                                              );
                                              handleUpdateSharePeers(idx, next);
                                            }}
                                            placeholder={tx('상대 PC명 (선택)', 'Peer PC (opt)')}
                                            className="w-full px-2.5 py-1 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                                          />
                                        </div>
                                        <div className="sm:col-span-3">
                                          <input
                                            type="text"
                                            value={peer.username}
                                            onChange={(e) => {
                                              const next = peersList.map((item, k) =>
                                                k === pIdx ? { ...item, username: e.target.value } : item
                                              );
                                              handleUpdateSharePeers(idx, next);
                                            }}
                                            placeholder="ABPeer_..."
                                            className="w-full px-2.5 py-1 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                                          />
                                        </div>
                                        <div className="sm:col-span-3 relative">
                                          <input
                                            type={showPeerPwd ? 'text' : 'password'}
                                            value={peer.password || ''}
                                            onChange={(e) => {
                                              const next = peersList.map((item, k) =>
                                                k === pIdx ? { ...item, password: e.target.value } : item
                                              );
                                              handleUpdateSharePeers(idx, next);
                                            }}
                                            placeholder={
                                              peer.encryptedCredentials
                                                ? tx('기존 암호 유지', 'Keep saved password')
                                                : tx('비밀번호', 'Password')
                                            }
                                            className="w-full pl-2.5 pr-7 py-1 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => togglePasswordVisible(peerPwdKey)}
                                            aria-label={showPeerPwd ? tx('비밀번호 숨기기', 'Hide password') : tx('비밀번호 보기', 'Show password')}
                                            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                          >
                                            {showPeerPwd ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                          </button>
                                        </div>
                                        <div className="sm:col-span-2">
                                          <select
                                            value={peer.permission}
                                            onChange={(e) => {
                                              const next = peersList.map((item, k) =>
                                                k === pIdx
                                                  ? { ...item, permission: e.target.value as SharePermission }
                                                  : item
                                              );
                                              handleUpdateSharePeers(idx, next);
                                            }}
                                            className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                                          >
                                            <option value="full">{tx('모든 권한', 'Full')}</option>
                                            <option value="read">{tx('읽기 전용', 'Read')}</option>
                                          </select>
                                        </div>
                                        <div className="sm:col-span-1 flex justify-end">
                                          <button
                                            type="button"
                                            disabled={peersList.length <= 1}
                                            onClick={() => {
                                              const next = peersList.filter((_, k) => k !== pIdx);
                                              handleUpdateSharePeers(idx, next);
                                            }}
                                            title={tx('팀원 삭제', 'Remove Peer')}
                                            className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-600 dark:text-slate-300">
                        <label className="inline-flex items-center gap-2">
                          <span>{tx('자동 만료 시간(분):', 'Auto-expiry (min):')}</span>
                          <input
                            type="number"
                            min={0}
                            max={10080}
                            value={sh.ttlMinutes ?? ''}
                            onChange={(e) => {
                              const val = parseInt(e.target.value, 10);
                              const nextTtl = Number.isFinite(val) && val > 0 ? val : undefined;
                              handleUpdateShare(idx, {
                                ttlMinutes: nextTtl,
                                expiresAt: undefined,
                                ...(nextTtl ? {} : { autoRevokeOnExpiry: false }),
                              });
                            }}
                            placeholder={tx('무제한', 'Unlimited')}
                            className="w-24 px-2.5 py-1 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </label>
                        {typeof sh.ttlMinutes === 'number' && sh.ttlMinutes > 0 && (
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(sh.autoRevokeOnExpiry)}
                              onChange={(e) =>
                                handleUpdateShare(idx, { autoRevokeOnExpiry: e.target.checked })
                              }
                              className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>{tx('만료 시 자동 공유 해제', 'Auto-unshare on expiry')}</span>
                          </label>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'clients' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                  {tx(
                    `일괄 적용 대상 클라이언트 드라이브 (${clientTargets.length}건)`,
                    `Batch Client Drives (${clientTargets.length})`
                  )}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tx(
                    '이 장소 일괄 적용 시 자동으로 연결할 원격 공유폴더 및 드라이브 문자 목록입니다.',
                    'Remote shared folders and drive letters to auto-mount when applying this location.'
                  )}
                </p>
              </div>
              <button
                id="btn-edit-add-client"
                type="button"
                onClick={handleAddClientTarget}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {tx('드라이브 연결 추가', 'Add Drive Connection')}
              </button>
            </div>

            {clientTargets.length === 0 ? (
              <div className="py-10 px-4 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl space-y-2">
                <HardDrive className="w-5 h-5 text-slate-400 mx-auto" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {tx('저장된 클라이언트 네트워크 드라이브 대상이 없습니다.', 'No saved client network drive targets.')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tx(
                    "호스트 전용 장소라면 비워 두거나 '드라이브 연결 추가'로 원격 공유 경로를 등록하세요.",
                    "Leave empty for host-only locations, or click 'Add Drive Connection' to register a remote share."
                  )}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {clientTargets.map((ct, idx) => {
                  const pwdKey = `client-${idx}`;
                  const showPwd = Boolean(visiblePasswords[pwdKey]);
                  return (
                    <div
                      key={`edit-client-${idx}`}
                      className="p-4 bg-white dark:bg-slate-900/50 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="tabular-data text-xs font-bold text-slate-800 dark:text-slate-200">
                          {tx(`드라이브 #${idx + 1}`, `Drive #${idx + 1}`)} · {ct.driveLetter} → \\{ct.targetHost || '?'}\{ct.shareName || '?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveClientTarget(idx)}
                          className="px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {tx('항목 삭제', 'Remove')}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('드라이브 문자', 'Drive Letter')}
                          </label>
                          <select
                            value={ct.driveLetter.replace(/:?$/, ':').toUpperCase()}
                            onChange={(e) =>
                              handleUpdateClientTarget(idx, { driveLetter: e.target.value })
                            }
                            className="w-full px-3 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            {DRIVE_LETTERS.map((dl) => (
                              <option key={dl} value={dl}>
                                {dl}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('대상 호스트 IP 또는 PC 이름', 'Target Host IP or PC Name')}
                          </label>
                          <input
                            type="text"
                            value={ct.targetHost}
                            onChange={(e) =>
                              handleUpdateClientTarget(idx, { targetHost: e.target.value })
                            }
                            placeholder={tx(`예: ${exampleHostIp} 또는 MAIN-PC`, `e.g. ${exampleHostIp} or MAIN-PC`)}
                            className="w-full px-3 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('원격 공유 이름', 'Remote Share Name')}
                          </label>
                          <input
                            type="text"
                            value={ct.shareName}
                            onChange={(e) =>
                              handleUpdateClientTarget(idx, { shareName: e.target.value })
                            }
                            placeholder={tx('예: AhBiShared', 'e.g. AhBiShared')}
                            className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('접속 인증 방식', 'Connection Auth Mode')}
                          </label>
                          <select
                            value={ct.authMode}
                            onChange={(e) => {
                              const mode = e.target.value as AuthMode;
                              handleUpdateClientTarget(idx, {
                                authMode: mode,
                                ...(mode === 'guest' ? { password: '', encryptedCredentials: undefined } : {}),
                              });
                            }}
                            className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="guest">{tx('무비밀번호 (Guest / 익명)', 'No Password (Guest / Anonymous)')}</option>
                            <option value="account">{tx('보안 계정 (아이디 · 비밀번호)', 'Secure Account (Username · Password)')}</option>
                          </select>
                        </div>

                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 py-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ct.persistent !== false}
                            onChange={(e) =>
                              handleUpdateClientTarget(idx, { persistent: e.target.checked })
                            }
                            className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
                          />
                          <span>{tx('Windows 재부팅 후에도 드라이브 자동 재연결', 'Auto-reconnect drive after Windows reboot')}</span>
                        </label>
                      </div>

                      {ct.authMode === 'account' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              {tx('접속 계정명', 'Username')}
                            </label>
                            <input
                              type="text"
                              value={ct.username || ''}
                              onChange={(e) =>
                                handleUpdateClientTarget(idx, { username: e.target.value })
                              }
                              placeholder={tx('예: AhBiShare', 'e.g. AhBiShare')}
                              className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              {tx('접속 비밀번호', 'Password')}
                            </label>
                            <div className="relative">
                              <input
                                type={showPwd ? 'text' : 'password'}
                                value={ct.password || ''}
                                onChange={(e) =>
                                  handleUpdateClientTarget(idx, { password: e.target.value })
                                }
                                placeholder={
                                  ct.encryptedCredentials
                                    ? tx('기존 암호 유지 (변경 시에만 입력)', 'Keep existing password (enter only to change)')
                                    : tx('접속 비밀번호 입력', 'Enter password')
                                }
                                className="w-full pl-3 pr-9 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                              <button
                                type="button"
                                onClick={() => togglePasswordVisible(pwdKey)}
                                aria-label={showPwd ? tx('비밀번호 숨기기', 'Hide password') : tx('비밀번호 보기', 'Show password')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                              >
                                {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'preset' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasHostPreset}
                  onChange={(e) => setHasHostPreset(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  {tx(
                    "프로필 '불러오기' 시 호스트 입력 폼에 자동 채울 기본 프리셋 포함",
                    "Include default Host form preset to auto-fill when loading this profile"
                  )}
                </span>
              </label>

              {savedShares.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyFirstShareToPreset}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {tx('첫 번째 공유폴더 값으로 채우기', 'Fill from First Share')}
                </button>
              )}
            </div>

            {!hasHostPreset ? (
              <div className="py-10 px-4 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-500 dark:text-slate-400">
                {tx(
                  '호스트 폼 프리셋이 비활성화되어 있습니다. 위 체크박스를 켜면 프로필 불러오기 시 채울 호스트 폼 값을 직접 지정할 수 있습니다.',
                  'Host form preset is disabled. Enable the checkbox above to configure values auto-filled on profile load.'
                )}
              </div>
            ) : (
              <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/50 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {tx('기본 공유 폴더 경로', 'Default Shared Folder Path')}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={hostPreset.folderPath}
                        onChange={(e) =>
                          setHostPreset((prev) => ({ ...prev, folderPath: e.target.value }))
                        }
                        className="flex-1 min-w-0 px-3 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {onSelectFolder && (
                        <button
                          type="button"
                          onClick={() => void handleBrowsePresetFolder()}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          {tx('선택', 'Browse')}
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {tx('기본 공유 이름', 'Default Share Name')}
                    </label>
                    <input
                      type="text"
                      value={hostPreset.shareName}
                      onChange={(e) =>
                        setHostPreset((prev) => ({ ...prev, shareName: e.target.value }))
                      }
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {tx('인증 방식', 'Auth Mode')}
                    </label>
                    <select
                      value={hostPreset.authMode}
                      onChange={(e) => {
                        const mode = e.target.value as AuthMode;
                        updateHostPresetState({
                          authMode: mode,
                          username:
                            mode === 'account' && !hostPreset.username
                              ? 'AhBiShare'
                              : hostPreset.username,
                          ...(mode === 'guest'
                            ? {
                                password: '',
                                encryptedCredentials: undefined,
                                accessScope: undefined,
                                strictSingleUser: undefined,
                                intendedClientHost: undefined,
                                allowedPeers: undefined,
                              }
                            : {}),
                        });
                      }}
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="guest">{tx('무비밀번호 (Guest)', 'No Password (Guest)')}</option>
                      <option value="account">{tx('보안 계정 (Account)', 'Secure Account (Account)')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {tx('공유 권한', 'Share Permission')}
                    </label>
                    <select
                      value={hostPreset.permission}
                      onChange={(e) =>
                        updateHostPresetState({
                          permission: e.target.value as SharePermission,
                        })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="full">{tx('모든 권한 (읽기/쓰기)', 'Full Access (Read/Write)')}</option>
                      <option value="read">{tx('읽기 전용', 'Read Only')}</option>
                    </select>
                  </div>
                </div>

                {hostPreset.authMode === 'account' && (() => {
                  const presetScope = resolveEditScope(
                    hostPreset.authMode,
                    hostPreset.accessScope,
                    hostPreset.strictSingleUser
                  );
                  const peersList = Array.isArray(hostPreset.allowedPeers) ? hostPreset.allowedPeers : [];
                  return (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            {tx('접근 격리 범위', 'Access Isolation Scope')}
                          </label>
                          <select
                            value={presetScope}
                            onChange={(e) =>
                              handleUpdatePresetScope(e.target.value as ShareAccessScope)
                            }
                            className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="standard">{tx('일반 공용 계정', 'Standard Shared Account')}</option>
                            <option value="single_peer">{tx('1:1 상대 PC 1대 전용 격리', '1:1 Single Peer Isolation')}</option>
                            <option value="multi_peer">{tx('사무실 다수 팀원 개별 계정 격리', 'Multi-Peer Team Isolation')}</option>
                          </select>
                        </div>

                        {presetScope === 'single_peer' && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              {tx('접속 허용 대상 PC명 (선택)', 'Intended Peer PC Name (Optional)')}
                            </label>
                            <input
                              type="text"
                              value={hostPreset.intendedClientHost || ''}
                              onChange={(e) =>
                                updateHostPresetState({ intendedClientHost: e.target.value })
                              }
                              placeholder={tx('예: PC-B, DESIGN-02', 'e.g. PC-B, DESIGN-02')}
                              className="w-full px-3 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        )}
                      </div>

                      {presetScope !== 'multi_peer' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              {tx('계정명', 'Username')}
                            </label>
                            <input
                              type="text"
                              value={hostPreset.username}
                              onChange={(e) =>
                                updateHostPresetState({ username: e.target.value })
                              }
                              placeholder={presetScope === 'single_peer' ? 'ABPeer_...' : 'AhBiShare'}
                              className="w-full px-3 py-1.5 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              {tx('비밀번호', 'Password')}
                            </label>
                            <div className="relative">
                              <input
                                type={visiblePasswords['preset'] ? 'text' : 'password'}
                                value={hostPreset.password}
                                onChange={(e) =>
                                  updateHostPresetState({ password: e.target.value })
                                }
                                placeholder={
                                  hostPreset.encryptedCredentials
                                    ? tx('기존 암호 유지 (변경 시에만 입력)', 'Keep existing password (enter only to change)')
                                    : tx('비밀번호 입력', 'Enter password')
                                }
                                className="w-full pl-3 pr-9 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                              <button
                                type="button"
                                onClick={() => togglePasswordVisible('preset')}
                                aria-label={visiblePasswords['preset'] ? tx('비밀번호 숨기기', 'Hide password') : tx('비밀번호 보기', 'Show password')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                              >
                                {visiblePasswords['preset'] ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-data">
                              {tx(`프리셋 팀원 개별 계정 (${peersList.length}명)`, `Preset Team Peer Accounts (${peersList.length})`)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdatePresetPeers([
                                  ...peersList,
                                  {
                                    id: `peer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                    username: generateUniquePeerUsername(
                                      `Team${peersList.length + 1}`,
                                      peersList.map((p) => p.username)
                                    ),
                                    password: generateSecureSharePassword(12),
                                    permission: hostPreset.permission,
                                    intendedClientHost: '',
                                  },
                                ])
                              }
                              className="px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              {tx('팀원 추가', 'Add Peer')}
                            </button>
                          </div>
                          <div className="space-y-2">
                            {peersList.map((peer, pIdx) => {
                              const peerPwdKey = `preset-peer-${pIdx}`;
                              const showPeerPwd = Boolean(visiblePasswords[peerPwdKey]);
                              return (
                                <div
                                  key={peer.id || `preset-${pIdx}`}
                                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70"
                                >
                                  <div className="sm:col-span-3">
                                    <input
                                      type="text"
                                      value={peer.intendedClientHost || ''}
                                      onChange={(e) => {
                                        const next = peersList.map((item, k) =>
                                          k === pIdx ? { ...item, intendedClientHost: e.target.value } : item
                                        );
                                        handleUpdatePresetPeers(next);
                                      }}
                                      placeholder={tx('상대 PC명 (선택)', 'Peer PC (opt)')}
                                      className="w-full px-2.5 py-1 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                                    />
                                  </div>
                                  <div className="sm:col-span-3">
                                    <input
                                      type="text"
                                      value={peer.username}
                                      onChange={(e) => {
                                        const next = peersList.map((item, k) =>
                                          k === pIdx ? { ...item, username: e.target.value } : item
                                        );
                                        handleUpdatePresetPeers(next);
                                      }}
                                      placeholder="ABPeer_..."
                                      className="w-full px-2.5 py-1 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                                    />
                                  </div>
                                  <div className="sm:col-span-3 relative">
                                    <input
                                      type={showPeerPwd ? 'text' : 'password'}
                                      value={peer.password || ''}
                                      onChange={(e) => {
                                        const next = peersList.map((item, k) =>
                                          k === pIdx ? { ...item, password: e.target.value } : item
                                        );
                                        handleUpdatePresetPeers(next);
                                      }}
                                      placeholder={
                                        peer.encryptedCredentials
                                          ? tx('기존 암호 유지', 'Keep saved password')
                                          : tx('비밀번호', 'Password')
                                      }
                                      className="w-full pl-2.5 pr-7 py-1 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => togglePasswordVisible(peerPwdKey)}
                                      aria-label={showPeerPwd ? tx('비밀번호 숨기기', 'Hide password') : tx('비밀번호 보기', 'Show password')}
                                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                    >
                                      {showPeerPwd ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                    </button>
                                  </div>
                                  <div className="sm:col-span-2">
                                    <select
                                      value={peer.permission}
                                      onChange={(e) => {
                                        const next = peersList.map((item, k) =>
                                          k === pIdx
                                            ? { ...item, permission: e.target.value as SharePermission }
                                            : item
                                        );
                                        handleUpdatePresetPeers(next);
                                      }}
                                      className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                                    >
                                      <option value="full">{tx('모든 권한', 'Full')}</option>
                                      <option value="read">{tx('읽기 전용', 'Read')}</option>
                                    </select>
                                  </div>
                                  <div className="sm:col-span-1 flex justify-end">
                                    <button
                                      type="button"
                                      disabled={peersList.length <= 1}
                                      onClick={() => {
                                        const next = peersList.filter((_, k) => k !== pIdx);
                                        handleUpdatePresetPeers(next);
                                      }}
                                      title={tx('팀원 삭제', 'Remove Peer')}
                                      className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                  <label className="inline-flex items-center gap-2">
                    <span>{tx('기본 만료 시간(분):', 'Default expiry (min):')}</span>
                    <input
                      type="number"
                      min={0}
                      max={10080}
                      value={hostPreset.ttlMinutes ?? ''}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        const nextTtl = Number.isFinite(val) && val > 0 ? val : undefined;
                        setHostPreset((prev) => ({
                          ...prev,
                          ttlMinutes: nextTtl,
                          ...(nextTtl ? {} : { autoRevokeOnExpiry: false }),
                        }));
                      }}
                      placeholder={tx('무제한', 'Unlimited')}
                      className="w-24 px-2.5 py-1 tabular-data text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </label>
                  {typeof hostPreset.ttlMinutes === 'number' && hostPreset.ttlMinutes > 0 && (
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(hostPreset.autoRevokeOnExpiry)}
                        onChange={(e) =>
                          setHostPreset((prev) => ({
                            ...prev,
                            autoRevokeOnExpiry: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{tx('만료 시 자동 공유 해제', 'Auto-unshare on expiry')}</span>
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={applyToWorkspace}
            onChange={(e) => setApplyToWorkspace(e.target.checked)}
            className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
          />
          <span>{tx('저장 후 현재 선택 프로필 및 입력 폼에 즉시 반영', 'Apply immediately to current profile and forms after saving')}</span>
        </label>

        <div className="flex items-center gap-2 shrink-0">
          <button
            id="btn-cancel-location-edit"
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {tx('취소', 'Cancel')}
          </button>
          <button
            id="btn-save-location-edit"
            type="submit"
            disabled={isSaving}
            className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {isSaving ? (
              <>
                <Check className="w-3.5 h-3.5" />
                {tx('저장 중...', 'Saving...')}
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                {tx('변경 내용 저장', 'Save Changes')}
              </>
            )}
          </button>
        </div>
      </div>
    </form>
  );
};
