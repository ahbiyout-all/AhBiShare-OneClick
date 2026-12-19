import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Radar, Link2, ExternalLink, Unplug, Check, AlertCircle, Usb, X, ArrowLeftRight, MapPin, KeyRound, Copy, Shield, Trash2, Eye, EyeOff, RefreshCw, Wrench, Loader2, Search, Layers } from 'lucide-react';
import {
  ActiveShare,
  AuthMode,
  ClientTargetConfig,
  DiscoveredPeer,
  HostPolicySnapshot,
  LocationClientTargetEntry,
  MountedDrive,
  OfflineDriveRecoveryPlan,
  OsNetworkPolicyStatus,
  PeerAccountGrant,
  PipelineStep,
  PortableHostShareEntry,
  PortableStorageStatus,
  ShareAccessScope,
  ShareAuthProbeResult,
  SmartAuthDetectionResult,
} from '@/types/share';
import { decodeConnectionCode, resolveClientAccountCredentials, validateShareName, validateTargetHost } from '@/utils/connectionCode';
import {
  classifyFailureDiagnostics,
  computeHostClientPolicyDiff,
  findHostPolicySnapshot,
  formatSnapshotTimestamp,
} from '@/services/networkEvolution';
import { buildHostGuestUnlockPsCommand } from '@/services/powershellEngine';
import { shareBridge } from '@/services/shareBridge';
import {
  deleteTempCmdkeyCredential,
  type Port445ProbeResult,
  probeHostPort445,
  registerTempCmdkeyCredential,
} from '@/services/fieldToolsBridge';
import { PipelineTracker } from './PipelineTracker';
import { PresetPasswordGrid } from './PresetPasswordGrid';
import { ShareAuthProbeBar } from './ShareAuthProbeBar';
import { Port445ProbeBar } from './Port445ProbeBar';
import type { BatchFieldPreset } from './BatchFieldSetupModal';
import { useI18n } from '@/i18n/I18nContext';

interface ClientPanelProps {
  peers: DiscoveredPeer[];
  mounts: MountedDrive[];
  steps: PipelineStep[];
  isScanning: boolean;
  isConnecting: boolean;
  isRefreshing?: boolean;
  portableShares?: PortableHostShareEntry[];
  locationSavedShares?: PortableHostShareEntry[];
  locationHostPreset?: any;
  activeShares?: ActiveShare[];
  portableStatus?: PortableStorageStatus;
  currentHostname?: string;
  hostPolicySnapshots?: Record<string, HostPolicySnapshot>;
  localPolicyStatus?: OsNetworkPolicyStatus | null;
  pendingAutoFillEntry?: PortableHostShareEntry | null;
  onClearPendingAutoFill?: () => void;
  onPortableAutoFill?: (entry: PortableHostShareEntry) => void;
  initialConfig?: ClientTargetConfig;
  pendingClientAuthMode?: {
    key: string;
    authMode: 'guest' | 'account';
    switchedFrom?: 'guest' | 'account';
    targetHost?: string;
    shareName?: string;
    smartResult?: SmartAuthDetectionResult;
  } | null;
  pendingLocationTarget?: { key: string; target: LocationClientTargetEntry } | null;
  savedLocationTargets?: LocationClientTargetEntry[];
  activeLocationName?: string;
  onClearPendingClientAuthMode?: () => void;
  onClearPendingLocationTarget?: () => void;
  onConfigChange?: (config: ClientTargetConfig) => void;
  onAbshareTokenValidityChange?: (valid: boolean) => void;
  onOpenMatrix?: () => void;
  onScanLan: () => Promise<void>;
  onRefresh?: () => Promise<void>;
  onConnect: (config: ClientTargetConfig) => Promise<void>;
  onUnmount: (driveLetter: string) => Promise<void>;
  onOpenDrive: (drivePath: string) => Promise<void>;
  onCreateIpShortcut?: (
    targetIp: string,
    shareName?: string,
    hostName?: string
  ) => Promise<{ success: boolean; shortcutPath?: string; fileName?: string; uncTarget: string; message: string }>;
  onPeerSharesDiscovered?: (targetIp: string, shares: string[], authModeHint?: AuthMode) => void;
  onTargetHostChange?: (host: string) => void;
  onOpenDiagnostics?: (errorText?: string) => void;
  onOpenTroubleshootWizard?: () => void;
  onDeleteHostPolicySnapshot?: (hostName: string) => Promise<void>;
  onDeletePortableShare?: (sourceHostName: string, shareName: string) => Promise<void>;
  offlineRecoveryPlans?: OfflineDriveRecoveryPlan[];
  isRecoveringDrives?: boolean;
  recoveringDriveLetter?: string | null;
  onRecoverSingleDrive?: (driveLetter: string) => Promise<void>;
  onRecoverAllOfflineDrives?: () => Promise<void>;
  onCleanAllOfflineDrives?: () => Promise<void>;
  onFillDriveForPassword?: (plan: OfflineDriveRecoveryPlan) => void;
  onOpenBatchMount?: (preset: BatchFieldPreset) => void;
}

const DRIVE_LETTERS = [
  'Z:', 'Y:', 'X:', 'W:', 'V:', 'U:', 'T:', 'S:', 'R:', 'Q:', 'P:', 'O:',
  'N:', 'M:', 'L:', 'K:', 'J:', 'I:', 'H:', 'G:', 'F:', 'E:', 'D:',
];
const AUTO_PROBE_SWITCH_KEY = 'ahbishare_auto_probe_switch';
const TEMP_CLIENT_CRED_KEY = 'ahbishare_temp_client_cred_v1';
const TEMP_CLIENT_CREDS_LIST_KEY = 'ahbishare_temp_client_creds_v1';
const LAST_CLIENT_IDENTITY_KEY = 'ahbishare_last_client_identity_v1';
const PEER_FILTER_PC_ONLY_KEY = 'ahbishare_peer_pc_only_v1';
const MAX_TEMP_CLIENT_CREDS = 5;

const PC_DEVICE_NAME_RE =
  /(?:^|[-_.\s])(?:desktop|laptop|win\d+|probook|elitebook|thinkpad|ideapad|zenbook|vivobook|galaxybook|galaxy-book|optiplex|latitude|inspiron|vostro)(?:[-_.\s0-9]|$)|(?:^|[-_.\s])(pc|desktop|laptop|notebook|workstation)(?:[-_.\s0-9]|$)/i;
const PRINTER_DEVICE_NAME_RE =
  /^npi[0-9a-f]{4,}$|(?:^|[-_.\s])(epson|canon|brother|xerox|ricoh|kyocera|konica|lexmark|sharp|oki|printer|mfp|mfc|laserjet|officejet|deskjet|pagewide|ecotank|imageclass|workforce|pixma)(?:[-_.\s0-9]|$)|(?:^|[-_.\s])(hp[-_.](?:m\d{3,4}|laser|officejet|deskjet|pagewide|envy-?prn|mfp|prn|print)|prn|print|mfp|scx|clx|sl-[cm])/i;
const NAS_OR_APPLIANCE_NAME_RE =
  /(?:^|[-_.\s])(synology|diskstation|ds\d+|rs\d+|qnap|ts-\d+|truenas|freenas|asustor|terramaster|wdmycloud|mycloud|buffalo|linkstation|terastation|iptime|asus-?(?:router|ap|nas)|rt-(?:ac|ax|be|n)\d*|ax\d+|netgear|tp-?link|archer|deco|mikrotik|unifi|ubnt|omada|openwrt|samba|nas|storage|router|gateway|nvr|dvr|cctv|camera|bravia|webos|tizen|android|iphone|ipad)(?:[-_.\s0-9]|$)|(?:^|[-_])(nas|router|ap|nvr)\b|^nas\d*$/i;

interface LastClientIdentity {
  targetHost: string;
  username: string;
  savedAt: string;
}

function readLastClientIdentity(): LastClientIdentity | null {
  try {
    const raw = window.localStorage.getItem(LAST_CLIENT_IDENTITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastClientIdentity>;
    if (!parsed || typeof parsed.username !== 'string' || !parsed.username.trim()) return null;
    return {
      targetHost: String(parsed.targetHost || '').trim(),
      username: parsed.username.trim(),
      savedAt: String(parsed.savedAt || ''),
    };
  } catch {
    return null;
  }
}

function writeLastClientIdentity(identity: LastClientIdentity | null): void {
  try {
    if (!identity) {
      window.localStorage.removeItem(LAST_CLIENT_IDENTITY_KEY);
    } else {
      window.localStorage.setItem(LAST_CLIENT_IDENTITY_KEY, JSON.stringify(identity));
    }
  } catch {}
}

interface TempClientCredential {
  id: string;
  targetHost: string;
  username: string;
  password: string;
  savedAt: string;
}

function makeTempCredId(targetHost: string, username: string): string {
  return `${targetHost.trim().toLowerCase()}::${username.trim().toLowerCase()}`;
}

function normalizeTempCredEntry(raw: Partial<TempClientCredential> | null | undefined): TempClientCredential | null {
  if (!raw || typeof raw.username !== 'string' || !raw.username.trim() || typeof raw.password !== 'string' || !raw.password) {
    return null;
  }
  const targetHost = String(raw.targetHost || '').trim();
  const username = raw.username.trim();
  return {
    id: makeTempCredId(targetHost, username),
    targetHost,
    username,
    password: raw.password,
    savedAt: String(raw.savedAt || new Date().toISOString()),
  };
}

function readTempClientCredList(): TempClientCredential[] {
  try {
    const rawList = window.sessionStorage.getItem(TEMP_CLIENT_CREDS_LIST_KEY);
    if (rawList) {
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .map((item) => normalizeTempCredEntry(item as Partial<TempClientCredential>))
          .filter((item): item is TempClientCredential => item !== null)
          .slice(0, MAX_TEMP_CLIENT_CREDS);
        if (cleaned.length > 0) return cleaned;
      }
    }
    const legacyRaw = window.sessionStorage.getItem(TEMP_CLIENT_CRED_KEY);
    if (legacyRaw) {
      const migrated = normalizeTempCredEntry(JSON.parse(legacyRaw) as Partial<TempClientCredential>);
      if (migrated) return [migrated];
    }
  } catch {}
  return [];
}

function readTempClientCred(): TempClientCredential | null {
  const list = readTempClientCredList();
  return list[0] || null;
}

function writeTempClientCredList(list: TempClientCredential[]): void {
  try {
    if (list.length === 0) {
      window.sessionStorage.removeItem(TEMP_CLIENT_CREDS_LIST_KEY);
      window.sessionStorage.removeItem(TEMP_CLIENT_CRED_KEY);
    } else {
      const trimmed = list.slice(0, MAX_TEMP_CLIENT_CREDS);
      window.sessionStorage.setItem(TEMP_CLIENT_CREDS_LIST_KEY, JSON.stringify(trimmed));
      window.sessionStorage.setItem(TEMP_CLIENT_CRED_KEY, JSON.stringify(trimmed[0]));
    }
  } catch {}
}

function formatTempCredTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
}

interface PortableShareChoice {
  key: string;
  entry: PortableHostShareEntry;
  peer?: PeerAccountGrant;
  effectiveUsername: string;
  effectivePassword: string;
  effectiveCode: string;
  effectiveIntendedHost?: string;
  effectiveScope?: ShareAccessScope;
  isHostMatch: boolean;
}

function makeShareTargetKey(host: string, share: string): string {
  return `${String(host || '').trim().toLowerCase()}::${String(share || '').trim().toLowerCase()}`;
}

export const ClientPanel: React.FC<ClientPanelProps> = ({
  peers,
  mounts,
  steps,
  isScanning,
  isConnecting,
  isRefreshing = false,
  portableShares = [],
  locationSavedShares = [],
  locationHostPreset = null,
  activeShares = [],
  portableStatus,
  currentHostname = '',
  hostPolicySnapshots = {},
  localPolicyStatus = null,
  pendingAutoFillEntry = null,
  onClearPendingAutoFill,
  onPortableAutoFill,
  initialConfig,
  pendingClientAuthMode = null,
  pendingLocationTarget = null,
  savedLocationTargets = [],
  activeLocationName,
  onClearPendingClientAuthMode,
  onClearPendingLocationTarget,
  onConfigChange,
  onAbshareTokenValidityChange,
  onOpenMatrix,
  onScanLan,
  onRefresh,
  onConnect,
  onUnmount,
  onOpenDrive,
  onCreateIpShortcut,
  onPeerSharesDiscovered,
  onTargetHostChange,
  onOpenDiagnostics,
  onOpenTroubleshootWizard,
  onDeleteHostPolicySnapshot,
  onDeletePortableShare,
  offlineRecoveryPlans = [],
  isRecoveringDrives = false,
  recoveringDriveLetter = null,
  onRecoverSingleDrive,
  onRecoverAllOfflineDrives,
  onCleanAllOfflineDrives,
  onFillDriveForPassword,
  onOpenBatchMount,
}) => {
  const { tx } = useI18n();
  const [rawCodeInput, setRawCodeInput] = useState('');
  const [codeParseState, setCodeParseState] = useState<'empty' | 'valid' | 'invalid'>('empty');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [selectedPortableIdx, setSelectedPortableIdx] = useState(0);
  const [portableAppliedKey, setPortableAppliedKey] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [hostCmdCopied, setHostCmdCopied] = useState(false);
  const [confirmingDeletePortable, setConfirmingDeletePortable] = useState(false);
  const [deletingPortable, setDeletingPortable] = useState(false);
  const [deletingPolicySnap, setDeletingPolicySnap] = useState(false);
  const [showClientPass, setShowClientPass] = useState(false);
  const [autoSwitchEnabled, setAutoSwitchEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(AUTO_PROBE_SWITCH_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [probeResult, setProbeResult] = useState<ShareAuthProbeResult | null>(null);
  const [smartResult, setSmartResult] = useState<SmartAuthDetectionResult | null>(null);
  const [isProbingAuth, setIsProbingAuth] = useState(false);
  const [autoSwitchedTo, setAutoSwitchedTo] = useState<'guest' | 'account' | null>(null);
  const [autoSwitchedFrom, setAutoSwitchedFrom] = useState<'guest' | 'account' | null>(null);
  const [shortcutBusyKey, setShortcutBusyKey] = useState<string | null>(null);
  const [shortcutDoneKey, setShortcutDoneKey] = useState<string | null>(null);
  const [peerSelectionNotice, setPeerSelectionNotice] = useState<{ host: string; authModeHint?: AuthMode | 'unknown' } | null>(null);
  const [isolatedCodeNotice, setIsolatedCodeNotice] = useState<{
    scope: ShareAccessScope;
    username?: string;
    intendedClientHost?: string;
  } | null>(null);
  const [isListingShares, setIsListingShares] = useState(false);
  const [remoteShareBrowseState, setRemoteShareBrowseState] = useState<{
    host: string;
    shares: string[];
    message: string;
    isError: boolean;
  } | null>(null);

  const [tempCredList, setTempCredList] = useState<TempClientCredential[]>(() => readTempClientCredList());
  const [revealedTempCredIds, setRevealedTempCredIds] = useState<Record<string, boolean>>({});
  const [lastClientIdentity, setLastClientIdentity] = useState<LastClientIdentity | null>(() => readLastClientIdentity());
  const [credFocusHighlight, setCredFocusHighlight] = useState<'user' | 'pass' | null>(null);
  const tempCachedCred = tempCredList[0] || null;

  const [filterPcOnly, setFilterPcOnly] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(PEER_FILTER_PC_ONLY_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [isCheckingManualIp, setIsCheckingManualIp] = useState(false);
  const [manualIpError, setManualIpError] = useState<string | null>(null);
  const [manualIpCheckResult, setManualIpCheckResult] = useState<{
    host: string;
    probe: Port445ProbeResult;
    shares: string[];
    shareMessage: string;
    requiresAuth: boolean;
  } | null>(null);

  const manualIpInputRef = useRef<HTMLInputElement | null>(null);
  const shareInputRef = useRef<HTMLInputElement | null>(null);
  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const focusRetryTimerRef = useRef<number | null>(null);
  const credHighlightTimerRef = useRef<number | null>(null);
  const hostCmdTimerRef = useRef<number | null>(null);
  const shortcutDoneTimerRef = useRef<number | null>(null);
  const lastAuthModeSwitchKeyRef = useRef<string | null>(null);
  const probeSeqRef = useRef(0);
  const probeTimerRef = useRef<number | null>(null);
  const inFlightProbeRef = useRef<{
    key: string;
    seq: number;
    promise: Promise<ShareAuthProbeResult | null>;
  } | null>(null);
  const completedProbeRef = useRef<{ key: string; result: ShareAuthProbeResult | null } | null>(null);
  const suppressedAutoSwitchKeysRef = useRef<Set<string>>(new Set());

  const mountedSet = new Set(mounts.map((m) => m.driveLetter.toUpperCase()));

  const [config, setConfig] = useState<ClientTargetConfig>(() =>
    initialConfig || {
      targetHost: '192.168.0.10',
      shareName: 'WorkDocs',
      driveLetter: 'Z:',
      authMode: 'guest',
      username: '',
      password: '',
      persistent: true,
    }
  );
  const configRef = useRef(config);
  configRef.current = config;
  const autoSwitchEnabledRef = useRef(autoSwitchEnabled);
  autoSwitchEnabledRef.current = autoSwitchEnabled;
  const rawCodeRef = useRef(rawCodeInput);
  rawCodeRef.current = rawCodeInput;
  const codeParseStateRef = useRef(codeParseState);
  codeParseStateRef.current = codeParseState;
  const lastLocationTargetKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const onAutoSwitchSync = (ev: Event) => {
      const customEv = ev as CustomEvent<boolean>;
      if (typeof customEv.detail === 'boolean') {
        setAutoSwitchEnabled(customEv.detail);
      }
    };
    window.addEventListener('ahbishare:autoswitch-changed', onAutoSwitchSync);
    return () => {
      window.removeEventListener('ahbishare:autoswitch-changed', onAutoSwitchSync);
      if (hostCmdTimerRef.current !== null) {
        window.clearTimeout(hostCmdTimerRef.current);
      }
      if (probeTimerRef.current !== null) {
        window.clearTimeout(probeTimerRef.current);
      }
      if (shortcutDoneTimerRef.current !== null) {
        window.clearTimeout(shortcutDoneTimerRef.current);
      }
      if (focusRetryTimerRef.current !== null) {
        window.clearTimeout(focusRetryTimerRef.current);
      }
      if (credHighlightTimerRef.current !== null) {
        window.clearTimeout(credHighlightTimerRef.current);
      }
      probeSeqRef.current += 1;
      inFlightProbeRef.current = null;
    };
  }, []);

  useEffect(() => {
    onConfigChange?.(config);
  }, [config, onConfigChange]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PEER_FILTER_PC_ONLY_KEY, filterPcOnly ? 'true' : 'false');
    } catch {}
  }, [filterPcOnly]);

  useEffect(() => {
    const valid = rawCodeInput.trim().startsWith('ABSHARE://') && codeParseState === 'valid';
    onAbshareTokenValidityChange?.(valid);
  }, [rawCodeInput, codeParseState, onAbshareTokenValidityChange]);

  // Automatically pick an available drive letter if the currently selected letter becomes occupied
  useEffect(() => {
    const occupied = new Set(mounts.map((m) => m.driveLetter.toUpperCase()));
    setConfig((prev) => {
      if (!occupied.has(prev.driveLetter.toUpperCase())) return prev;
      const nextFree = DRIVE_LETTERS.find((dl) => !occupied.has(dl));
      if (!nextFree || nextFree === prev.driveLetter) return prev;
      return { ...prev, driveLetter: nextFree };
    });
  }, [mounts]);

  useEffect(() => {
    if (!pendingLocationTarget || pendingLocationTarget.key === lastLocationTargetKeyRef.current) return;
    lastLocationTargetKeyRef.current = pendingLocationTarget.key;
    const t = pendingLocationTarget.target;
    if (pendingLocationTarget.key.startsWith('recover-pass-')) {
      const suppressKey = makeShareTargetKey(t.targetHost, t.shareName);
      suppressedAutoSwitchKeysRef.current.add(suppressKey);
      shareBridge.setSmartAuthSuppressed(t.targetHost, t.shareName, true);
    }
    setValidationError(null);
    setRawCodeInput('');
    setCodeParseState('empty');
    setIsolatedCodeNotice(null);
    setAutoSwitchedTo(null);
    setAutoSwitchedFrom(null);
    setConfig({
      targetHost: t.targetHost,
      targetHostName: undefined,
      shareName: t.shareName,
      driveLetter: (t.driveLetter || 'Z:').replace(/:?$/, ':').toUpperCase(),
      authMode: t.authMode,
      username: t.authMode === 'account' ? t.username || '' : '',
      password: t.authMode === 'account' ? t.password || '' : '',
      persistent: t.persistent !== false,
    });
    onClearPendingLocationTarget?.();
  }, [pendingLocationTarget, onClearPendingLocationTarget]);

  const getHostCandidates = useCallback(
    (hostInput?: string, extra: Array<string | undefined> = []): string[] => {
      const norm = (val?: string) => String(val || '').trim().toLowerCase();
      const targetNorm = norm(hostInput);
      const matchedPeer = targetNorm
        ? peers.find((p) => norm(p.ipAddress) === targetNorm || norm(p.hostName) === targetNorm)
        : undefined;
      return Array.from(
        new Set(
          [...extra, matchedPeer?.hostName, matchedPeer?.ipAddress]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        )
      );
    },
    [peers]
  );

  const saveTempClientCred = useCallback((targetHost: string, username: string, password: string) => {
    const cleanHost = targetHost.trim();
    const cleanUser = username.trim();
    if (!cleanUser || !password) return;
    const entry: TempClientCredential = {
      id: makeTempCredId(cleanHost, cleanUser),
      targetHost: cleanHost,
      username: cleanUser,
      password,
      savedAt: new Date().toISOString(),
    };
    setTempCredList((prev) => {
      const next = [entry, ...prev.filter((item) => item.id !== entry.id)].slice(0, MAX_TEMP_CLIENT_CREDS);
      writeTempClientCredList(next);
      return next;
    });
    const nextIdentity: LastClientIdentity = {
      targetHost: cleanHost,
      username: cleanUser,
      savedAt: entry.savedAt,
    };
    setLastClientIdentity(nextIdentity);
    writeLastClientIdentity(nextIdentity);
  }, []);

  const removeSingleTempClientCred = useCallback((entry: TempClientCredential) => {
    let remainingHosts: Set<string> = new Set();
    setTempCredList((prev) => {
      const next = prev.filter((item) => item.id !== entry.id);
      remainingHosts = new Set(next.map((item) => item.targetHost.trim().toLowerCase()).filter(Boolean));
      writeTempClientCredList(next);
      return next;
    });
    setRevealedTempCredIds((prev) => {
      if (!prev[entry.id]) return prev;
      const copy = { ...prev };
      delete copy[entry.id];
      return copy;
    });
    const hostNorm = entry.targetHost.trim().toLowerCase();
    if (entry.targetHost.trim() && !remainingHosts.has(hostNorm)) {
      void deleteTempCmdkeyCredential({
        targetHost: entry.targetHost,
        hostAlias: configRef.current.targetHostName,
      });
    }
    setConfig((prev) => {
      if (prev.username.trim().toLowerCase() === entry.username.trim().toLowerCase() && prev.password === entry.password) {
        return { ...prev, password: '' };
      }
      return prev;
    });
  }, []);

  const clearTempClientCred = useCallback(() => {
    const uniqueHosts = Array.from(
      new Set(
        [...tempCredList.map((item) => item.targetHost.trim()), configRef.current.targetHost.trim()].filter(Boolean)
      )
    );
    setTempCredList([]);
    setRevealedTempCredIds({});
    writeTempClientCredList([]);
    setLastClientIdentity(null);
    writeLastClientIdentity(null);
    for (const h of uniqueHosts) {
      void deleteTempCmdkeyCredential({
        targetHost: h,
        hostAlias: configRef.current.targetHostName,
      });
    }
    setConfig((prev) => ({ ...prev, password: '' }));
  }, [tempCredList]);

  const clearLastClientIdentityOnly = useCallback(() => {
    setLastClientIdentity(null);
    writeLastClientIdentity(null);
  }, []);

  const resetCurrentCredInputs = useCallback(() => {
    setValidationError(null);
    setConfig((prev) => ({
      ...prev,
      username: '',
      password: '',
    }));
    window.setTimeout(() => {
      usernameInputRef.current?.focus();
    }, 20);
  }, []);

  const toggleRevealTempCred = useCallback((id: string) => {
    setRevealedTempCredIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const focusCredentialInput = useCallback((cfgOverride?: Pick<ClientTargetConfig, 'username' | 'password'>) => {
    if (focusRetryTimerRef.current !== null) {
      window.clearTimeout(focusRetryTimerRef.current);
      focusRetryTimerRef.current = null;
    }
    if (credHighlightTimerRef.current !== null) {
      window.clearTimeout(credHighlightTimerRef.current);
      credHighlightTimerRef.current = null;
    }

    const attemptFocus = (attempt: number) => {
      const target = cfgOverride || configRef.current;
      const focusField: 'user' | 'pass' = target.username.trim() ? 'pass' : 'user';
      const el = focusField === 'pass' ? passwordInputRef.current : usernameInputRef.current;
      if (el) {
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch {}
        el.focus();
        try {
          if (focusField === 'user' && el.value) el.select();
        } catch {}
        setCredFocusHighlight(focusField);
        credHighlightTimerRef.current = window.setTimeout(() => {
          setCredFocusHighlight(null);
          credHighlightTimerRef.current = null;
        }, 2600);
        return;
      }
      if (attempt < 3) {
        focusRetryTimerRef.current = window.setTimeout(() => {
          focusRetryTimerRef.current = null;
          attemptFocus(attempt + 1);
        }, 70);
      }
    };

    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => attemptFocus(0));
    } else {
      focusRetryTimerRef.current = window.setTimeout(() => attemptFocus(0), 30);
    }
  }, []);

  const switchToAccountMode = useCallback(
    (hostOverride?: unknown, shareOverride?: unknown) => {
      const targetHost = typeof hostOverride === 'string' ? hostOverride : configRef.current.targetHost;
      const shareName = typeof shareOverride === 'string' ? shareOverride : configRef.current.shareName;
      setValidationError(null);
      const cached = tempCachedCred || readTempClientCred();
      const rememberedId = lastClientIdentity || readLastClientIdentity();
      const hostNorm = targetHost.trim().toLowerCase();
      const cachedMatchesHost =
        cached &&
        (!cached.targetHost ||
          !hostNorm ||
          cached.targetHost.toLowerCase() === hostNorm);
      const idMatchesHost =
        rememberedId &&
        (!rememberedId.targetHost ||
          !hostNorm ||
          rememberedId.targetHost.toLowerCase() === hostNorm);
      const resolved = resolveClientAccountCredentials({
        targetHost,
        hostCandidates: getHostCandidates(targetHost),
        shareName,
        currentHostName: currentHostname,
        requireAccountOnly: true,
        savedLocationTargets,
        locationSavedShares,
        locationHostPreset,
        portableShares,
        activeShares,
      });
      setConfig((prev) => ({
        ...prev,
        authMode: 'account',
        username: prev.username.trim()
          ? prev.username
          : (cachedMatchesHost ? cached.username : '') ||
            resolved?.username ||
            (idMatchesHost ? rememberedId.username : '') ||
            cached?.username ||
            rememberedId?.username ||
            'AhBiShare',
        password: prev.password
          ? prev.password
          : (cachedMatchesHost ? cached.password : '') || resolved?.password || cached?.password || '',
      }));
    },
    [
      tempCachedCred,
      lastClientIdentity,
      getHostCandidates,
      currentHostname,
      savedLocationTargets,
      locationSavedShares,
      locationHostPreset,
      portableShares,
      activeShares,
    ]
  );

  const handleToggleAutoSwitch = (next: boolean) => {
    setAutoSwitchEnabled(next);
    autoSwitchEnabledRef.current = next;
    try {
      window.localStorage.setItem(AUTO_PROBE_SWITCH_KEY, next ? 'true' : 'false');
    } catch {}
    try {
      window.dispatchEvent(new CustomEvent<boolean>('ahbishare:autoswitch-changed', { detail: next }));
    } catch {}
  };

  const runShareAuthProbe = useCallback(
    async (
      hostArg?: string,
      shareArg?: string,
      options?: { manual?: boolean; allowAutoSwitch?: boolean }
    ): Promise<ShareAuthProbeResult | null> => {
      const host = String(hostArg ?? configRef.current.targetHost).trim();
      const share = String(shareArg ?? configRef.current.shareName).trim();
      if (!host || !share || validateTargetHost(host) || validateShareName(share)) {
        completedProbeRef.current = null;
        inFlightProbeRef.current = null;
        setProbeResult(null);
        setSmartResult(null);
        setAutoSwitchedTo(null);
        setAutoSwitchedFrom(null);
        return null;
      }

      if (probeTimerRef.current !== null) {
        window.clearTimeout(probeTimerRef.current);
        probeTimerRef.current = null;
      }

      const key = makeShareTargetKey(host, share);
      if (options?.manual) {
        suppressedAutoSwitchKeysRef.current.delete(key);
        shareBridge.setSmartAuthSuppressed(host, share, false);
        completedProbeRef.current = null;
      }

      const seq = (probeSeqRef.current += 1);
      setIsProbingAuth(true);

      const probeTask = (async (): Promise<ShareAuthProbeResult | null> => {
        try {
          const initialCfg = configRef.current;
          const initialValidAbshare =
            rawCodeRef.current.trim().startsWith('ABSHARE://') && codeParseStateRef.current === 'valid';
          const isSuppressed =
            suppressedAutoSwitchKeysRef.current.has(key) || shareBridge.isSmartAuthSuppressed(host, share);
          const initialDetection = await shareBridge.detectSmartShareAuth({
            targetHost: host,
            shareName: share,
            currentAuthMode: initialCfg.authMode,
            hasTypedPassword: Boolean(initialCfg.password),
            autoSwitchEnabled: options?.allowAutoSwitch !== false && autoSwitchEnabledRef.current,
            suppressed: isSuppressed,
            hasValidAbshareToken: initialValidAbshare,
            forceProbe: Boolean(options?.manual),
            peers,
            savedLocationTargets,
            locationSavedShares,
            locationHostPreset,
            portableShares,
            activeShares,
          });
          if (seq !== probeSeqRef.current) return null;

          const curCfg = configRef.current;
          const stillSameTarget = makeShareTargetKey(curCfg.targetHost, curCfg.shareName) === key;
          const hasValidAbshareToken =
            rawCodeRef.current.trim().startsWith('ABSHARE://') && codeParseStateRef.current === 'valid';
          const decision = stillSameTarget
            ? shareBridge.evaluateSmartAuthDecision(
                initialDetection.probe,
                {
                  currentAuthMode: curCfg.authMode,
                  hasTypedPassword: Boolean(curCfg.password),
                  autoSwitchEnabled: options?.allowAutoSwitch !== false && autoSwitchEnabledRef.current,
                  suppressed:
                    suppressedAutoSwitchKeysRef.current.has(key) || shareBridge.isSmartAuthSuppressed(host, share),
                  hasValidAbshareToken,
                  peers,
                  savedLocationTargets,
                  locationSavedShares,
                  locationHostPreset,
                  portableShares,
                  activeShares,
                },
                initialDetection.fromCache
              )
            : initialDetection;

          completedProbeRef.current = { key, result: decision.probe };
          setIsProbingAuth(false);
          setProbeResult(decision.probe);
          setSmartResult(decision);

          if (stillSameTarget && decision.action === 'auto_switch' && decision.switchToMode) {
            if (decision.switchToMode === 'account') {
              setValidationError(null);
              setConfig((prev) => ({
                ...prev,
                authMode: 'account',
                username: prev.username.trim() ? prev.username : decision.suggestedUsername || 'AhBiShare',
                password: prev.password ? prev.password : decision.suggestedPassword || '',
              }));
              setAutoSwitchedTo('account');
              setAutoSwitchedFrom(decision.switchedFromMode || 'guest');
            } else if (decision.switchToMode === 'guest') {
              setConfig((prev) => ({ ...prev, authMode: 'guest' }));
              setAutoSwitchedTo('guest');
              setAutoSwitchedFrom(decision.switchedFromMode || 'account');
            }
          } else {
            setAutoSwitchedTo(null);
            setAutoSwitchedFrom(null);
          }

          return decision.probe;
        } catch {
          if (seq === probeSeqRef.current) {
            setIsProbingAuth(false);
          }
          return null;
        } finally {
          if (inFlightProbeRef.current?.seq === seq) {
            inFlightProbeRef.current = null;
          }
        }
      })();

      inFlightProbeRef.current = { key, seq, promise: probeTask };
      return probeTask;
    },
    [
      peers,
      savedLocationTargets,
      locationSavedShares,
      locationHostPreset,
      portableShares,
      activeShares,
    ]
  );

  // Debounced auto-probe when user manually edits host or shareName
  useEffect(() => {
    const cleanHost = config.targetHost.trim();
    const cleanShare = config.shareName.trim();
    if (!cleanHost || !cleanShare || validateTargetHost(cleanHost) || validateShareName(cleanShare)) {
      if (probeTimerRef.current !== null) {
        window.clearTimeout(probeTimerRef.current);
        probeTimerRef.current = null;
      }
      probeSeqRef.current += 1;
      inFlightProbeRef.current = null;
      completedProbeRef.current = null;
      setIsProbingAuth(false);
      setProbeResult(null);
      setSmartResult(null);
      setAutoSwitchedTo(null);
      setAutoSwitchedFrom(null);
      return;
    }

    const key = makeShareTargetKey(cleanHost, cleanShare);
    if (inFlightProbeRef.current?.key === key || completedProbeRef.current?.key === key) {
      return;
    }

    setProbeResult(null);
    setSmartResult(null);
    setAutoSwitchedTo(null);
    setAutoSwitchedFrom(null);

    if (probeTimerRef.current !== null) {
      window.clearTimeout(probeTimerRef.current);
    }
    probeTimerRef.current = window.setTimeout(() => {
      probeTimerRef.current = null;
      void runShareAuthProbe(cleanHost, cleanShare);
    }, 650);

    return () => {
      if (probeTimerRef.current !== null) {
        window.clearTimeout(probeTimerRef.current);
        probeTimerRef.current = null;
      }
    };
  }, [config.targetHost, config.shareName, runShareAuthProbe]);

  useEffect(() => {
    if (!pendingClientAuthMode || pendingClientAuthMode.key === lastAuthModeSwitchKeyRef.current) return;
    lastAuthModeSwitchKeyRef.current = pendingClientAuthMode.key;
    if (pendingClientAuthMode.authMode === 'account') {
      switchToAccountMode(pendingClientAuthMode.targetHost, pendingClientAuthMode.shareName);
    } else {
      setValidationError(null);
      setIsolatedCodeNotice(null);
      setConfig((prev) => ({ ...prev, authMode: 'guest' }));
    }
    if (pendingClientAuthMode.smartResult) {
      const hostKey = pendingClientAuthMode.targetHost || configRef.current.targetHost;
      const shareKey = pendingClientAuthMode.shareName || configRef.current.shareName;
      const targetKey = makeShareTargetKey(hostKey, shareKey);
      if (probeTimerRef.current !== null) {
        window.clearTimeout(probeTimerRef.current);
        probeTimerRef.current = null;
      }
      probeSeqRef.current += 1;
      inFlightProbeRef.current = null;
      completedProbeRef.current = { key: targetKey, result: pendingClientAuthMode.smartResult.probe };
      setIsProbingAuth(false);
      setProbeResult(pendingClientAuthMode.smartResult.probe);
      setSmartResult(pendingClientAuthMode.smartResult);
      setAutoSwitchedTo(pendingClientAuthMode.authMode);
      setAutoSwitchedFrom(
        pendingClientAuthMode.switchedFrom ||
          (pendingClientAuthMode.authMode === 'account' ? 'guest' : 'account')
      );
    }
    onClearPendingClientAuthMode?.();
  }, [pendingClientAuthMode, switchToAccountMode, onClearPendingClientAuthMode]);

  const knownAppHosts = useMemo(() => {
    const set = new Set<string>();
    const add = (v?: string) => {
      const clean = String(v || '').trim().toLowerCase();
      if (clean) set.add(clean);
    };
    for (const s of portableShares) {
      add(s.sourceIp);
      add(s.sourceHostName);
    }
    for (const s of locationSavedShares) {
      add(s.sourceIp);
      add(s.sourceHostName);
    }
    for (const s of activeShares) {
      add(s.sourceIp);
      add(s.sourceHostName);
    }
    for (const t of savedLocationTargets) {
      add(t.targetHost);
    }
    return set;
  }, [portableShares, locationSavedShares, activeShares, savedLocationTargets]);

  const classifiedPeers = useMemo(() => {
    return peers.map((peer) => {
      const hostNameClean = String(peer.hostName || '').trim();
      const ipClean = String(peer.ipAddress || '').trim();
      const hostLower = hostNameClean.toLowerCase();
      const ipLower = ipClean.toLowerCase();
      const isKnownAppHost = knownAppHosts.has(ipLower) || (hostLower ? knownAppHosts.has(hostLower) : false);

      let category: 'pc' | 'other' = 'pc';
      let deviceLabel = tx('PC', 'PC');

      if (PRINTER_DEVICE_NAME_RE.test(hostNameClean)) {
        category = 'other';
        deviceLabel = tx('프린터·복합기', 'Printer/MFP');
      } else if (NAS_OR_APPLIANCE_NAME_RE.test(hostNameClean) && !PC_DEVICE_NAME_RE.test(hostNameClean)) {
        category = 'other';
        deviceLabel = tx('NAS·기타 장비', 'NAS/Other');
      } else if (PC_DEVICE_NAME_RE.test(hostNameClean) || isKnownAppHost || (hostLower && hostLower !== ipLower)) {
        category = 'pc';
        deviceLabel = tx('PC', 'PC');
      } else if (
        peer.availableShares.length > 0 ||
        peer.authModeHint === 'account' ||
        peer.authModeHint === 'guest'
      ) {
        category = 'pc';
        deviceLabel = tx('PC(이름 미확인)', 'PC (No DNS)');
      } else {
        category = 'other';
        deviceLabel = tx('기타 장비', 'Other Device');
      }

      return { peer, category, deviceLabel };
    });
  }, [peers, knownAppHosts, tx]);

  const otherPeerCount = useMemo(
    () => classifiedPeers.filter((item) => item.category === 'other').length,
    [classifiedPeers]
  );

  const visiblePeers = useMemo(
    () => (filterPcOnly ? classifiedPeers.filter((item) => item.category === 'pc') : classifiedPeers),
    [classifiedPeers, filterPcOnly]
  );

  const selectablePortableItems = React.useMemo<PortableShareChoice[]>(() => {
    const localHostLower = currentHostname.trim().toLowerCase();
    const list: PortableShareChoice[] = [];
    for (const entry of portableShares) {
      const baseScope =
        entry.accessScope || (entry.strictSingleUser ? 'single_peer' : undefined);
      if (entry.authMode === 'account' && Array.isArray(entry.allowedPeers) && entry.allowedPeers.length > 0) {
        entry.allowedPeers.forEach((peer, pIdx) => {
          const decodedPeerCode = peer.connectionCode ? decodeConnectionCode(peer.connectionCode) : null;
          const intended = (peer.intendedClientHost || entry.intendedClientHost || '').trim() || undefined;
          const isHostMatch = Boolean(localHostLower && intended && intended.toLowerCase() === localHostLower);
          const allowEntryPwdFallback =
            (entry.allowedPeers?.length || 0) <= 1 && entry.accessScope !== 'multi_peer';
          list.push({
            key: `${entry.sourceHostName}::${entry.shareName}::${peer.username}::${pIdx}`,
            entry,
            peer,
            effectiveUsername: peer.username || entry.username || 'AhBiShare',
            effectivePassword:
              peer.password || decodedPeerCode?.password || (allowEntryPwdFallback ? entry.password : '') || '',
            effectiveCode: peer.connectionCode || entry.connectionCode || '',
            effectiveIntendedHost: intended,
            effectiveScope: baseScope || (entry.allowedPeers!.length > 1 ? 'multi_peer' : 'single_peer'),
            isHostMatch,
          });
        });
      } else {
        const decodedEntryCode = entry.connectionCode ? decodeConnectionCode(entry.connectionCode) : null;
        const intended = (entry.intendedClientHost || decodedEntryCode?.intendedClientHost || '').trim() || undefined;
        const isHostMatch = Boolean(localHostLower && intended && intended.toLowerCase() === localHostLower);
        list.push({
          key: `${entry.sourceHostName}::${entry.shareName}::base`,
          entry,
          effectiveUsername: entry.username || decodedEntryCode?.username || '',
          effectivePassword: entry.password || decodedEntryCode?.password || '',
          effectiveCode: entry.connectionCode || '',
          effectiveIntendedHost: intended,
          effectiveScope: baseScope || decodedEntryCode?.accessScope,
          isHostMatch,
        });
      }
    }
    return list.sort((a, b) => Number(b.isHostMatch) - Number(a.isHostMatch));
  }, [portableShares, currentHostname]);

  // Reset dismissal/index cleanly if portable share entries update
  useEffect(() => {
    if (selectablePortableItems.length > 0 && selectedPortableIdx >= selectablePortableItems.length) {
      setSelectedPortableIdx(0);
    }
    if (selectablePortableItems.length > 0) {
      setBannerDismissed(false);
    }
  }, [selectablePortableItems.length, selectedPortableIdx]);

  useEffect(() => {
    onTargetHostChange?.(config.targetHost);
    const cleanHost = config.targetHost.trim().toLowerCase();
    setPeerSelectionNotice((prev) => (prev && prev.host.trim().toLowerCase() !== cleanHost ? null : prev));
    setRemoteShareBrowseState((prev) => (prev && prev.host.trim().toLowerCase() !== cleanHost ? null : prev));
  }, [config.targetHost, onTargetHostChange]);

  const applyPortableChoice = useCallback(
    (choice: PortableShareChoice, notify = true) => {
      const { entry } = choice;
      setValidationError(null);
      const targetHost = entry.sourceIp || entry.sourceHostName;
      const codeToUse = choice.effectiveCode || entry.connectionCode || '';
      const decoded = codeToUse ? decodeConnectionCode(codeToUse) : null;
      const resolved =
        entry.authMode === 'account'
          ? resolveClientAccountCredentials({
              targetHost,
              hostCandidates: getHostCandidates(targetHost, [
                entry.sourceHostName,
                entry.sourceIp,
                decoded?.hostName,
                decoded?.ip,
              ]),
              shareName: entry.shareName,
              currentHostName: currentHostname,
              preferredUsername:
                choice.peer || (entry.allowedPeers?.length || 0) > 1 ? choice.effectiveUsername : undefined,
              requireAccountOnly: true,
              savedLocationTargets,
              locationSavedShares,
              locationHostPreset,
              portableShares,
              activeShares,
            })
          : null;
      const username =
        entry.authMode === 'account'
          ? choice.effectiveUsername || decoded?.username || resolved?.username || 'AhBiShare'
          : '';
      const password =
        entry.authMode === 'account'
          ? choice.effectivePassword || decoded?.password || resolved?.password || ''
          : '';

      if (
        entry.authMode === 'account' &&
        (choice.effectiveScope === 'single_peer' || choice.effectiveScope === 'multi_peer')
      ) {
        setIsolatedCodeNotice({
          scope: choice.effectiveScope,
          username,
          intendedClientHost: choice.effectiveIntendedHost,
        });
      } else {
        setIsolatedCodeNotice(null);
      }

      setAutoSwitchedTo(null);
      setAutoSwitchedFrom(null);
      setConfig((prev) => ({
        ...prev,
        targetHost,
        targetHostName: (entry.sourceHostName || decoded?.hostName || '').trim() || undefined,
        shareName: entry.shareName,
        authMode: entry.authMode,
        username,
        password,
      }));
      if (codeToUse) {
        setRawCodeInput(codeToUse);
        setCodeParseState(decodeConnectionCode(codeToUse) ? 'valid' : 'empty');
      } else {
        setRawCodeInput('');
        setCodeParseState('empty');
      }
      setPortableAppliedKey(`${choice.key}::${entry.updatedAt}`);
      if (notify) {
        onPortableAutoFill?.(entry);
      }
    },
    [
      getHostCandidates,
      currentHostname,
      savedLocationTargets,
      locationSavedShares,
      locationHostPreset,
      portableShares,
      activeShares,
      onPortableAutoFill,
    ]
  );

  useEffect(() => {
    if (pendingAutoFillEntry) {
      const matchIdx = selectablePortableItems.findIndex(
        (item) =>
          item.entry.shareName === pendingAutoFillEntry.shareName &&
          item.entry.sourceHostName === pendingAutoFillEntry.sourceHostName
      );
      const chosenItem =
        matchIdx >= 0
          ? selectablePortableItems[matchIdx]
          : {
              key: `${pendingAutoFillEntry.sourceHostName}::${pendingAutoFillEntry.shareName}::pending`,
              entry: pendingAutoFillEntry,
              effectiveUsername: pendingAutoFillEntry.username || '',
              effectivePassword: pendingAutoFillEntry.password || '',
              effectiveCode: pendingAutoFillEntry.connectionCode || '',
              effectiveIntendedHost: pendingAutoFillEntry.intendedClientHost,
              effectiveScope:
                pendingAutoFillEntry.accessScope ||
                (pendingAutoFillEntry.strictSingleUser ? 'single_peer' : undefined),
              isHostMatch: false,
            };
      if (matchIdx >= 0) setSelectedPortableIdx(matchIdx);
      setBannerDismissed(false);
      applyPortableChoice(chosenItem, false);
      onClearPendingAutoFill?.();
    }
  }, [pendingAutoFillEntry, selectablePortableItems, applyPortableChoice, onClearPendingAutoFill]);

  const handleCodeChange = (val: string) => {
    setRawCodeInput(val);
    setValidationError(null);
    if (!val.trim()) {
      setCodeParseState('empty');
      setIsolatedCodeNotice(null);
      return;
    }
    const decoded = decodeConnectionCode(val);
    if (decoded) {
      setCodeParseState('valid');
      setAutoSwitchedTo(null);
      setAutoSwitchedFrom(null);
      const resolved =
        decoded.authMode === 'account'
          ? resolveClientAccountCredentials({
              targetHost: decoded.ip || decoded.hostName,
              hostCandidates: getHostCandidates(decoded.ip || decoded.hostName, [decoded.ip, decoded.hostName]),
              shareName: decoded.shareName,
              currentHostName: currentHostname,
              preferredUsername: decoded.username || undefined,
              requireAccountOnly: true,
              savedLocationTargets,
              locationSavedShares,
              locationHostPreset,
              portableShares,
              activeShares,
            })
          : null;
      const finalUsername = decoded.username || resolved?.username || '';
      const resolvedScope: ShareAccessScope | undefined =
        decoded.accessScope || (decoded.strictSingleUser ? 'single_peer' : undefined);
      if (
        decoded.authMode === 'account' &&
        (resolvedScope === 'single_peer' || resolvedScope === 'multi_peer')
      ) {
        setIsolatedCodeNotice({
          scope: resolvedScope,
          username: finalUsername || undefined,
          intendedClientHost: decoded.intendedClientHost,
        });
      } else {
        setIsolatedCodeNotice(null);
      }
      setConfig((prev) => ({
        ...prev,
        targetHost: decoded.ip || decoded.hostName,
        targetHostName: decoded.hostName ? decoded.hostName.trim() : undefined,
        shareName: decoded.shareName,
        authMode: decoded.authMode,
        username: finalUsername,
        password: decoded.password || resolved?.password || '',
      }));
    } else {
      setCodeParseState('invalid');
      setIsolatedCodeNotice(null);
    }
  };

  const handleSelectPeerShare = (peer: DiscoveredPeer, shareName: string) => {
    setValidationError(null);
    setPeerSelectionNotice(null);
    setIsolatedCodeNotice(null);
    setAutoSwitchedTo(null);
    setAutoSwitchedFrom(null);
    const exactCode = peer.shareCodes?.[shareName];
    if (exactCode) {
      handleCodeChange(exactCode);
      return;
    }
    setRawCodeInput('');
    setCodeParseState('empty');
    const targetHost = peer.ipAddress;
    const resolved = resolveClientAccountCredentials({
      targetHost,
      hostCandidates: getHostCandidates(targetHost, [peer.hostName]),
      shareName,
      currentHostName: currentHostname,
      requireAccountOnly: peer.authModeHint === 'account',
      savedLocationTargets,
      locationSavedShares,
      locationHostPreset,
      portableShares,
      activeShares,
    });
    const authMode = peer.authModeHint === 'account' || resolved?.authMode === 'account' ? 'account' : 'guest';
    const nextCfg: ClientTargetConfig = {
      ...configRef.current,
      targetHost,
      targetHostName: peer.hostName ? peer.hostName.trim() : undefined,
      shareName,
      authMode,
      username: authMode === 'account' ? resolved?.username || 'AhBiShare' : '',
      password: authMode === 'account' ? resolved?.password || '' : '',
    };
    configRef.current = nextCfg;
    setConfig(nextCfg);
    void runShareAuthProbe(targetHost, shareName);
  };

  const handleSelectPeerHostOnly = (peer: DiscoveredPeer) => {
    const targetHost = peer.ipAddress;
    const hostKeys = new Set(
      [peer.ipAddress, peer.hostName].map((v) => String(v || '').trim().toLowerCase()).filter(Boolean)
    );
    const knownSavedShare =
      savedLocationTargets.find((t) => hostKeys.has(t.targetHost.trim().toLowerCase()) && t.shareName.trim())?.shareName ||
      locationSavedShares.find(
        (s) =>
          (hostKeys.has((s.sourceIp || '').trim().toLowerCase()) ||
            hostKeys.has((s.sourceHostName || '').trim().toLowerCase())) &&
          s.shareName.trim()
      )?.shareName ||
      portableShares.find(
        (s) =>
          (hostKeys.has((s.sourceIp || '').trim().toLowerCase()) ||
            hostKeys.has((s.sourceHostName || '').trim().toLowerCase())) &&
          s.shareName.trim()
      )?.shareName ||
      activeShares.find(
        (s) =>
          (hostKeys.has((s.sourceIp || '').trim().toLowerCase()) ||
            hostKeys.has((s.sourceHostName || '').trim().toLowerCase())) &&
          s.shareName.trim()
      )?.shareName;

    if (knownSavedShare) {
      handleSelectPeerShare(peer, knownSavedShare.trim());
      return;
    }

    setValidationError(null);
    setIsolatedCodeNotice(null);
    setRawCodeInput('');
    setCodeParseState('empty');
    setAutoSwitchedTo(null);
    setAutoSwitchedFrom(null);
    setProbeResult(null);
    setSmartResult(null);
    setRemoteShareBrowseState(null);
    completedProbeRef.current = null;
    inFlightProbeRef.current = null;
    probeSeqRef.current += 1;
    setIsProbingAuth(false);

    const resolved = resolveClientAccountCredentials({
      targetHost,
      hostCandidates: getHostCandidates(targetHost, [peer.hostName]),
      shareName: '',
      currentHostName: currentHostname,
      requireAccountOnly: peer.authModeHint === 'account',
      savedLocationTargets,
      locationSavedShares,
      locationHostPreset,
      portableShares,
      activeShares,
    });
    const samePreviousHost = configRef.current.targetHost.trim().toLowerCase() === targetHost.trim().toLowerCase();
    const authMode: AuthMode =
      peer.authModeHint === 'account' || resolved?.authMode === 'account'
        ? 'account'
        : samePreviousHost
        ? configRef.current.authMode
        : 'guest';
    const nextCfg: ClientTargetConfig = {
      ...configRef.current,
      targetHost,
      targetHostName: peer.hostName ? peer.hostName.trim() : undefined,
      shareName: '',
      authMode,
      username:
        authMode === 'account'
          ? (samePreviousHost && configRef.current.username.trim()
              ? configRef.current.username
              : resolved?.username || '')
          : '',
      password:
        authMode === 'account'
          ? (samePreviousHost && configRef.current.password ? configRef.current.password : resolved?.password || '')
          : '',
    };
    configRef.current = nextCfg;
    setConfig(nextCfg);
    setPeerSelectionNotice({ host: targetHost, authModeHint: peer.authModeHint });
    window.setTimeout(() => {
      shareInputRef.current?.focus();
    }, 0);
  };

  const handleBrowseRemoteShares = async () => {
    if (isListingShares || isConnecting || isRefreshing) return;
    let cur = configRef.current;
    const cleanHost = cur.targetHost.trim();
    const hostErr = validateTargetHost(cleanHost);
    if (hostErr) {
      setValidationError(hostErr);
      return;
    }

    if (cur.authMode === 'account' && (!cur.username.trim() || !cur.password)) {
      const hostNorm = cleanHost.toLowerCase();
      const matchingTemp =
        tempCredList.find((item) => item.targetHost.trim().toLowerCase() === hostNorm) ||
        tempCredList.find((item) => !item.targetHost.trim()) ||
        null;
      if (matchingTemp) {
        cur = {
          ...cur,
          username: cur.username.trim() || matchingTemp.username,
          password: cur.password || matchingTemp.password,
        };
        configRef.current = cur;
        setConfig(cur);
      } else {
        const remembered = lastClientIdentity || readLastClientIdentity();
        const nextUser =
          cur.username.trim() ||
          (remembered && (!remembered.targetHost || remembered.targetHost.toLowerCase() === hostNorm)
            ? remembered.username
            : '');
        if (nextUser && !cur.username.trim()) {
          cur = { ...cur, username: nextUser };
          configRef.current = cur;
          setConfig(cur);
        }
        setRemoteShareBrowseState({
          host: cleanHost,
          shares: [],
          isError: true,
          message: nextUser
            ? tx(
                `기억된 계정 ID(${nextUser})의 비밀번호를 입력한 뒤 [목록 조회]를 눌러 주세요.`,
                `Enter the password for remembered ID (${nextUser}), then click [Browse].`
              )
            : tx(
                '보안 계정 ID와 암호를 모두 입력한 뒤 [목록 조회]를 눌러 NAS/PC의 실제 공유폴더를 불러오세요.',
                'Enter both Secure Account ID and password, then click [Browse] to list actual shares on the NAS/PC.'
              ),
        });
        focusCredentialInput(cur);
        return;
      }
    }

    setValidationError(null);
    setIsListingShares(true);
    try {
      const res = await shareBridge.listRemoteShares({
        targetHost: cleanHost,
        authMode: cur.authMode,
        username: cur.username,
        password: cur.password,
      });
      if (res.success) {
        if (cur.authMode === 'account' && cur.username.trim() && cur.password) {
          saveTempClientCred(cleanHost, cur.username, cur.password);
          void registerTempCmdkeyCredential({
            targetHost: cleanHost,
            hostAlias: cur.targetHostName,
            username: cur.username,
            password: cur.password,
          });
        }
        setPeerSelectionNotice(null);
        setRemoteShareBrowseState({
          host: cleanHost,
          shares: res.shares,
          message: res.message,
          isError: false,
        });
        if (res.shares.length > 0) {
          onPeerSharesDiscovered?.(cleanHost, res.shares, cur.authMode);
          if (res.shares.length === 1 && !configRef.current.shareName.trim()) {
            const singleShare = res.shares[0];
            const nextCfg = { ...configRef.current, shareName: singleShare };
            configRef.current = nextCfg;
            setConfig(nextCfg);
            void runShareAuthProbe(cleanHost, singleShare);
          }
        }
      } else {
        if ((res.errorCode === 'auth_required' || res.errorCode === 'guest_blocked') && cur.authMode === 'guest') {
          switchToAccountMode(cleanHost, cur.shareName);
          const remembered = lastClientIdentity || readLastClientIdentity();
          focusCredentialInput({
            username: tempCachedCred?.username || remembered?.username || cur.username,
            password: tempCachedCred?.password || cur.password,
          });
        }
        setRemoteShareBrowseState({
          host: cleanHost,
          shares: [],
          message: res.message,
          isError: true,
        });
      }
    } finally {
      setIsListingShares(false);
    }
  };

  const handleCheckManualIp = async () => {
    if (isCheckingManualIp || isConnecting || isRefreshing) return;
    const raw = configRef.current.targetHost.trim();
    const uncMatch = raw.replace(/\//g, '\\').match(/^\\\\([^\\]+)(?:\\([^\\]+))?/);
    const cleanHost = (uncMatch ? uncMatch[1] : raw).replace(/^[\\/]+|[\\/]+$/g, '').trim();
    const parsedShare = uncMatch?.[2]?.trim() || '';

    const hostErr = validateTargetHost(cleanHost);
    if (hostErr) {
      setManualIpError(hostErr);
      setManualIpCheckResult(null);
      manualIpInputRef.current?.focus();
      return;
    }

    const previousHostNorm = configRef.current.targetHost.trim().toLowerCase();
    const hostChanged = cleanHost.toLowerCase() !== previousHostNorm;

    setManualIpError(null);
    setValidationError(null);
    setPeerSelectionNotice(null);
    setRemoteShareBrowseState(null);
    if (hostChanged) {
      setProbeResult(null);
      setSmartResult(null);
      setAutoSwitchedTo(null);
      setAutoSwitchedFrom(null);
      setIsolatedCodeNotice(null);
      completedProbeRef.current = null;
    }

    let activeCfg: ClientTargetConfig = {
      ...configRef.current,
      targetHost: cleanHost,
      targetHostName: undefined,
      shareName: parsedShare || (hostChanged ? '' : configRef.current.shareName),
    };

    if (activeCfg.authMode === 'account' && (!activeCfg.username.trim() || !activeCfg.password)) {
      const hostNorm = cleanHost.toLowerCase();
      const matchingTemp =
        tempCredList.find((item) => item.targetHost.trim().toLowerCase() === hostNorm) ||
        tempCredList.find((item) => !item.targetHost.trim()) ||
        null;
      if (matchingTemp) {
        activeCfg = {
          ...activeCfg,
          username: activeCfg.username.trim() || matchingTemp.username,
          password: activeCfg.password || matchingTemp.password,
        };
      } else {
        const resolved = resolveClientAccountCredentials({
          targetHost: cleanHost,
          hostCandidates: getHostCandidates(cleanHost),
          shareName: activeCfg.shareName,
          currentHostName: currentHostname,
          requireAccountOnly: true,
          savedLocationTargets,
          locationSavedShares,
          locationHostPreset,
          portableShares,
          activeShares,
        });
        if (resolved?.username && resolved?.password) {
          activeCfg = {
            ...activeCfg,
            username: activeCfg.username.trim() || resolved.username,
            password: activeCfg.password || resolved.password,
          };
        }
      }
    }

    configRef.current = activeCfg;
    setConfig(activeCfg);
    setIsCheckingManualIp(true);
    try {
      const probe = await probeHostPort445(cleanHost, 2000);
      if (!probe.reachable && !probe.unsupportedInBrowser) {
        setManualIpCheckResult({
          host: cleanHost,
          probe,
          shares: [],
          shareMessage:
            probe.error ||
            tx(
              'TCP 445 포트 응답이 없습니다. 대상 PC 전원, 같은 네트워크, Windows 방화벽(445) 허용 여부를 확인하세요.',
              'TCP 445 did not respond. Check target PC power, network reachability, and firewall port 445.'
            ),
          requiresAuth: false,
        });
        return;
      }

      const res = await shareBridge.listRemoteShares({
        targetHost: cleanHost,
        authMode: activeCfg.authMode,
        username: activeCfg.username,
        password: activeCfg.password,
      });

      if (res.success) {
        if (activeCfg.authMode === 'account' && activeCfg.username.trim() && activeCfg.password) {
          saveTempClientCred(cleanHost, activeCfg.username, activeCfg.password);
          void registerTempCmdkeyCredential({
            targetHost: cleanHost,
            hostAlias: activeCfg.targetHostName,
            username: activeCfg.username,
            password: activeCfg.password,
          });
        }
        if (res.shares.length > 0) {
          onPeerSharesDiscovered?.(cleanHost, res.shares, activeCfg.authMode);
          if (res.shares.length === 1 && !configRef.current.shareName.trim()) {
            const singleShare = res.shares[0];
            const nextCfg = { ...configRef.current, shareName: singleShare };
            configRef.current = nextCfg;
            setConfig(nextCfg);
            void runShareAuthProbe(cleanHost, singleShare);
          }
        }
        setManualIpCheckResult({
          host: cleanHost,
          probe,
          shares: res.shares,
          shareMessage: res.message,
          requiresAuth: false,
        });
      } else {
        const needsAuth = res.errorCode === 'auth_required' || res.errorCode === 'guest_blocked';
        setManualIpCheckResult({
          host: cleanHost,
          probe,
          shares: [],
          shareMessage: res.message,
          requiresAuth: needsAuth,
        });
      }
    } finally {
      setIsCheckingManualIp(false);
    }
  };

  const handleTriggerIpShortcut = async (
    key: string,
    targetIp: string,
    shareName?: string,
    hostName?: string
  ) => {
    if (!onCreateIpShortcut || shortcutBusyKey) return;
    setShortcutBusyKey(key);
    try {
      const res = await onCreateIpShortcut(targetIp, shareName, hostName);
      if (res.success) {
        setShortcutDoneKey(key);
        if (shortcutDoneTimerRef.current !== null) {
          window.clearTimeout(shortcutDoneTimerRef.current);
        }
        shortcutDoneTimerRef.current = window.setTimeout(() => {
          setShortcutDoneKey(null);
          shortcutDoneTimerRef.current = null;
        }, 2500);
      }
    } finally {
      setShortcutBusyKey(null);
    }
  };

  const handleCopyHostGuestCmd = useCallback(async () => {
    const cmd = buildHostGuestUnlockPsCommand(configRef.current.shareName);
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(cmd);
        ok = true;
      }
    } catch {}
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = cmd;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {}
    }
    if (ok) {
      if (hostCmdTimerRef.current !== null) {
        window.clearTimeout(hostCmdTimerRef.current);
      }
      setHostCmdCopied(true);
      hostCmdTimerRef.current = window.setTimeout(() => {
        setHostCmdCopied(false);
        hostCmdTimerRef.current = null;
      }, 2000);
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isConnecting || isRefreshing) return;
    const hostErr = validateTargetHost(config.targetHost);
    if (hostErr) {
      setValidationError(hostErr);
      return;
    }
    const shareErr = validateShareName(config.shareName);
    if (shareErr) {
      setValidationError(shareErr);
      return;
    }

    const targetKey = makeShareTargetKey(config.targetHost, config.shareName);
    const hasValidAbshareToken =
      rawCodeInput.trim().startsWith('ABSHARE://') && codeParseState === 'valid';
    if (
      config.authMode === 'guest' &&
      autoSwitchEnabled &&
      !suppressedAutoSwitchKeysRef.current.has(targetKey) &&
      !shareBridge.isSmartAuthSuppressed(config.targetHost, config.shareName) &&
      !hasValidAbshareToken
    ) {
      let preProbe: ShareAuthProbeResult | null = null;
      if (inFlightProbeRef.current?.key === targetKey) {
        preProbe = await inFlightProbeRef.current.promise;
      } else if (completedProbeRef.current?.key !== targetKey) {
        preProbe = await runShareAuthProbe(config.targetHost, config.shareName);
      }
      if (preProbe && (preProbe.verdict === 'account_required' || preProbe.verdict === 'host_guest_denied')) {
        setValidationError(
          tx(
            '대상 공유폴더가 보안 계정 인증을 요구해 보안 계정 모드로 자동 전환했습니다. 아이디·암호를 확인한 뒤 [원클릭 공유폴더 연결]을 다시 실행하세요.',
            'Target share requires account authentication, so auth mode switched to Secure Account. Verify username and password, then click [Connect Share (1-Click)] again.'
          )
        );
        return;
      }
    }

    if (config.authMode === 'account') {
      if (!config.username.trim()) {
        setValidationError(
          tx('보안 계정 연결 모드에서는 사용자 ID를 입력하세요.', 'Enter a username in Secure Account mode.')
        );
        focusCredentialInput(config);
        return;
      }
      if (!config.password) {
        setValidationError(
          tx('보안 계정 연결 모드에서는 접속 암호를 입력하세요.', 'Enter a password in Secure Account mode.')
        );
        focusCredentialInput(config);
        return;
      }
      saveTempClientCred(config.targetHost, config.username, config.password);
    }
    setValidationError(null);
    void onConnect(config);
  };

  const activePortableChoice =
    selectablePortableItems.length > 0
      ? selectablePortableItems[Math.min(selectedPortableIdx, selectablePortableItems.length - 1)]
      : null;
  const activePortableEntry = activePortableChoice?.entry || null;
  const isRemotePortable =
    Boolean(activePortableEntry && currentHostname) &&
    (activePortableEntry?.sourceHostName || '').trim().toLowerCase() !== currentHostname.trim().toLowerCase();
  const currentEntryKey = activePortableChoice
    ? `${activePortableChoice.key}::${activePortableEntry?.updatedAt || ''}`
    : null;
  const isPortableApplied = Boolean(currentEntryKey && portableAppliedKey === currentEntryKey);

  useEffect(() => {
    setConfirmingDeletePortable(false);
  }, [currentEntryKey]);

  const matchedHostPolicy = findHostPolicySnapshot(
    hostPolicySnapshots,
    activePortableEntry?.sourceHostName
  );
  const portablePolicyConflicts = React.useMemo(() => {
    if (!matchedHostPolicy || !localPolicyStatus) return [];
    return computeHostClientPolicyDiff(matchedHostPolicy, localPolicyStatus).filter(
      (item) => item.status === 'conflict'
    );
  }, [matchedHostPolicy, localPolicyStatus]);

  const driveLetterOptions = React.useMemo(() => {
    const seen = new Set<string>(DRIVE_LETTERS);
    const list = [...DRIVE_LETTERS];
    const extra = [
      config.driveLetter,
      ...savedLocationTargets.map((t) => t.driveLetter),
      ...mounts.map((m) => m.driveLetter),
    ];
    for (const raw of extra) {
      const normalized = String(raw || '').trim().replace(/:?$/, ':').toUpperCase();
      if (/^[A-Z]:$/.test(normalized) && !seen.has(normalized)) {
        seen.add(normalized);
        list.push(normalized);
      }
    }
    return list;
  }, [config.driveLetter, savedLocationTargets, mounts]);

  const sessionConflictMount = React.useMemo(() => {
    const hostNorm = config.targetHost.trim().toLowerCase();
    const hostNameNorm = (config.targetHostName || '').trim().toLowerCase();
    if (!hostNorm && !hostNameNorm) return null;
    const candidateHosts = new Set(
      getHostCandidates(config.targetHost, [config.targetHostName || ''])
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean)
    );
    if (hostNorm) candidateHosts.add(hostNorm);
    if (hostNameNorm) candidateHosts.add(hostNameNorm);
    const stripUserDomain = (raw?: string) => (raw || '').trim().toLowerCase().replace(/^.*\\/, '');
    const desiredUserLower = config.authMode === 'account' ? stripUserDomain(config.username) : '';
    return (
      mounts.find((m) => {
        const mHost = (m.targetHost || '').trim().toLowerCase();
        if (!candidateHosts.has(mHost)) return false;
        if (m.authMode !== config.authMode) return true;
        if (config.authMode === 'account') {
          const mUser = stripUserDomain(m.username);
          return Boolean(mUser && desiredUserLower && mUser !== desiredUserLower);
        }
        return false;
      }) || null
    );
  }, [mounts, config.targetHost, config.targetHostName, config.authMode, config.username, getHostCandidates]);

  return (
    <div className="space-y-8">
      {activePortableChoice && activePortableEntry && !bannerDismissed && (
        <section
          id="portable-usb-banner"
          aria-label={tx('USB 포터블 공유 데이터 감지 알림', 'USB portable share data detection banner')}
          className="border border-indigo-500/35 bg-indigo-500/5 dark:bg-indigo-500/10 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="p-2 rounded-lg bg-indigo-600/15 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5">
              <Usb className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  {isRemotePortable
                    ? tx('USB에서 메인 PC 공유 데이터가 감지되었습니다', 'Host PC Share Data Detected on USB')
                    : tx('USB 포터블 저장소의 공유 데이터가 감지되었습니다', 'Share Data Detected in USB Portable Storage')}
                </h3>
                {activePortableChoice.isHostMatch && (
                  <span className="tabular-data text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    · {tx('본 PC 전용 지정됨', 'Designated for This PC')}
                  </span>
                )}
                {portableStatus?.fileName && (
                  <span className="tabular-data text-xs text-slate-500 dark:text-slate-400">
                    · {portableStatus.fileName}
                  </span>
                )}
              </div>

              <p className="tabular-data text-xs text-slate-700 dark:text-slate-300 break-all">
                {tx('원본 PC', 'Source PC')}: {activePortableEntry.sourceHostName || '-'} · {activePortableEntry.uncPath || `\\\\${activePortableEntry.sourceIp}\\${activePortableEntry.shareName}`} ·{' '}
                {activePortableEntry.authMode === 'account'
                  ? activePortableEntry.decryptionFailed
                    ? tx(
                        `보안 계정 (${activePortableChoice.effectiveUsername || '-'} · 암호 재입력 필요)`,
                        `Secure Account (${activePortableChoice.effectiveUsername || '-'} · Re-enter password)`
                      )
                    : tx(
                        `보안 계정 (${activePortableChoice.effectiveUsername || '-'} · 암호화 비밀번호 자동 복원)`,
                        `Secure Account (${activePortableChoice.effectiveUsername || '-'} · Encrypted password restored)`
                      )
                  : tx('간편 무비밀번호', 'Passwordless')}
                {activePortableChoice.effectiveScope === 'single_peer'
                  ? tx(' · 1:1 전용 격리', ' · 1:1 Isolated')
                  : activePortableChoice.effectiveScope === 'multi_peer'
                    ? tx(' · 팀원 개별 격리', ' · Team Peer Isolated')
                    : ''}
                {activePortableChoice.effectiveIntendedHost
                  ? ` · ${tx('대상 PC', 'Peer PC')}: ${activePortableChoice.effectiveIntendedHost}`
                  : ''}
                {activePortableEntry.updatedAt ? ` · ${tx('기록 일시', 'Recorded')}: ${formatSnapshotTimestamp(activePortableEntry.updatedAt)}` : ''}
              </p>

              {selectablePortableItems.length > 1 && (
                <div className="pt-1.5 flex flex-wrap items-center gap-2">
                  <label htmlFor="portable-share-select" className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    {tx(`저장된 공유 항목 (${selectablePortableItems.length}개):`, `Saved Shares (${selectablePortableItems.length}):`)}
                  </label>
                  <select
                    id="portable-share-select"
                    value={selectedPortableIdx}
                    onChange={(e) => {
                      setSelectedPortableIdx(Number(e.target.value));
                      setPortableAppliedKey(null);
                      setConfirmingDeletePortable(false);
                    }}
                    className="px-2.5 py-1 text-xs tabular-data bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {selectablePortableItems.map((choice, idx) => {
                      const entry = choice.entry;
                      const ts = entry.updatedAt ? formatSnapshotTimestamp(entry.updatedAt) : '';
                      const acctLabel =
                        entry.authMode === 'account'
                          ? `${choice.effectiveUsername || tx('보안 계정', 'Account')}${choice.effectiveIntendedHost ? ` → ${choice.effectiveIntendedHost}` : ''}`
                          : tx('무비밀번호', 'Passwordless');
                      return (
                        <option key={`${choice.key}-${idx}`} value={idx}>
                          {choice.isHostMatch ? `[${tx('본 PC 지정', 'Matched')}] ` : ''}
                          {entry.sourceHostName || entry.sourceIp} · \\{entry.sourceIp}\{entry.shareName} ({acctLabel}) {ts ? `[${ts}]` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {isPortableApplied && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 pt-0.5">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  {tx(
                    '연결 정보가 아래 입력 폼에 자동 채워졌습니다. [원클릭 공유폴더 연결]을 실행하세요.',
                    'Connection info has been filled in below. Click [Connect Share (1-Click)] to connect.'
                  )}
                </p>
              )}

              {portablePolicyConflicts.length > 0 && (
                <div className="pt-1 flex flex-wrap items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {tx(
                      `호스트(${matchedHostPolicy?.hostName || activePortableEntry.sourceHostName}${matchedHostPolicy?.capturedAt ? ` · ${formatSnapshotTimestamp(matchedHostPolicy.capturedAt)} 감지` : ''})와 OS/SMB/RPC 정책 불일치 ${portablePolicyConflicts.length}건 감지 (${portablePolicyConflicts.map((c) => c.label).join(', ')})`,
                      `${portablePolicyConflicts.length} OS/SMB/RPC policy conflict(s) with host (${matchedHostPolicy?.hostName || activePortableEntry.sourceHostName}${matchedHostPolicy?.capturedAt ? ` · captured ${formatSnapshotTimestamp(matchedHostPolicy.capturedAt)}` : ''}): ${portablePolicyConflicts.map((c) => c.label).join(', ')}`
                    )}
                  </span>
                  {onOpenMatrix && (
                    <button
                      id="btn-portable-policy-diff"
                      type="button"
                      onClick={onOpenMatrix}
                      className="font-semibold underline underline-offset-2 hover:text-amber-600 dark:hover:text-amber-200 cursor-pointer"
                    >
                      {tx('매트릭스에서 맞추기', 'Align in Matrix')}
                    </button>
                  )}
                  {onDeleteHostPolicySnapshot && (matchedHostPolicy?.hostName || activePortableEntry.sourceHostName) && (
                    <button
                      id="btn-portable-delete-policy-snap"
                      type="button"
                      disabled={deletingPolicySnap}
                      onClick={async () => {
                        setDeletingPolicySnap(true);
                        try {
                          await onDeleteHostPolicySnapshot(matchedHostPolicy?.hostName || activePortableEntry.sourceHostName);
                        } finally {
                          setDeletingPolicySnap(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 rounded cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      {deletingPolicySnap ? tx('삭제 중...', 'Deleting...') : tx('감지 스냅샷 삭제', 'Delete Snapshot')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-end md:self-center">
            <button
              id="btn-portable-autofill"
              type="button"
              onClick={() => applyPortableChoice(activePortableChoice, true)}
              className="ahbi-btn-primary px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              {isPortableApplied ? tx('연결 정보 다시 채우기', 'Refill Connection Info') : tx('원클릭 자동 채우기', '1-Click Auto-Fill')}
            </button>
            {onOpenBatchMount && (() => {
              const hostIpLower = (activePortableEntry.sourceIp || '').trim().toLowerCase();
              const hostNameLower = (activePortableEntry.sourceHostName || '').trim().toLowerCase();
              const seen = new Set<string>();
              const sameHostShares: string[] = [];
              for (const choice of selectablePortableItems) {
                const e = choice.entry;
                const ipMatch = hostIpLower && (e.sourceIp || '').trim().toLowerCase() === hostIpLower;
                const nameMatch = hostNameLower && (e.sourceHostName || '').trim().toLowerCase() === hostNameLower;
                if ((ipMatch || nameMatch) && e.shareName.trim()) {
                  const key = e.shareName.trim().toLowerCase();
                  if (!seen.has(key)) {
                    seen.add(key);
                    sameHostShares.push(e.shareName.trim());
                  }
                }
              }
              if (sameHostShares.length < 2) return null;
              return (
                <button
                  id="btn-portable-batch-fill"
                  type="button"
                  onClick={() =>
                    onOpenBatchMount({
                      key: `portable-${Date.now()}-${activePortableEntry.sourceIp}`,
                      targetHost: activePortableEntry.sourceIp || activePortableEntry.sourceHostName,
                      targetHostName: activePortableEntry.sourceHostName,
                      authMode: activePortableEntry.authMode,
                      username: activePortableChoice.effectiveUsername || '',
                      password: activePortableChoice.effectivePassword || '',
                      shareNames: sameHostShares,
                      sourceLabel: activePortableEntry.sourceHostName || activePortableEntry.sourceIp,
                    })
                  }
                  className="ahbi-btn-secondary ahbi-btn-icon-pop px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 border border-indigo-500/40 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>{tx(`이 PC 공유 ${sameHostShares.length}개 일괄 연결`, `Batch Mount All (${sameHostShares.length})`)}</span>
                </button>
              );
            })()}
            {onDeletePortableShare && (
              confirmingDeletePortable ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    id="btn-confirm-delete-portable"
                    type="button"
                    disabled={deletingPortable}
                    onClick={async () => {
                      setDeletingPortable(true);
                      try {
                        await onDeletePortableShare(activePortableEntry.sourceHostName, activePortableEntry.shareName);
                        setPortableAppliedKey(null);
                      } finally {
                        setDeletingPortable(false);
                        setConfirmingDeletePortable(false);
                      }
                    }}
                    className="px-2.5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-500 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {tx('삭제 확인', 'Confirm Delete')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingDeletePortable(false)}
                    className="px-2 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    {tx('취소', 'Cancel')}
                  </button>
                </div>
              ) : (
                <button
                  id="btn-delete-portable-entry"
                  type="button"
                  onClick={() => setConfirmingDeletePortable(true)}
                  aria-label={tx('선택된 포터블 공유 항목 삭제', 'Delete selected portable share entry')}
                  title={tx('현재 선택된 포터블 공유 항목 삭제', 'Delete currently selected portable share entry')}
                  className="p-2 text-slate-500 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-500/10 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label={tx('USB 감지 배너 닫기', 'Close USB detection banner')}
              title={tx('배너 닫기', 'Close banner')}
              className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/60 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                  {tx('클라이언트 PC 원클릭 연결', 'One-Click Client Share Connection')}
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {tx(
                    '메인 PC에서 복사한 연결 코드를 붙여넣거나 같은 네트워크의 PC를 자동 탐색해 즉시 연결합니다.',
                    'Paste the connection code copied from the host PC or scan your LAN to connect immediately.'
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onRefresh && (
                  <button
                    id="btn-refresh-client"
                    type="button"
                    onClick={() => void onRefresh()}
                    disabled={isRefreshing || isConnecting || isScanning}
                    aria-busy={isRefreshing}
                    className={`ahbi-btn-secondary ahbi-btn-icon-spin px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${isRefreshing ? 'ahbi-btn-busy' : ''}`}
                  >
                    {isRefreshing ? (
                      <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    {isRefreshing ? tx('새로고침 중...', 'Refreshing...') : tx('새로고침', 'Refresh')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void onScanLan()}
                  disabled={isScanning || isRefreshing}
                  aria-busy={isScanning}
                  className={`ahbi-btn-secondary ahbi-btn-icon-pop px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${isScanning ? 'ahbi-btn-busy' : ''}`}
                >
                  {isScanning ? (
                    <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                  ) : (
                    <Radar className="w-4 h-4" />
                  )}
                  {isScanning ? tx('LAN 스캔 중...', 'Scanning LAN...') : tx('LAN PC 자동 탐색', 'Auto-Scan LAN PCs')}
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <label htmlFor="client-conn-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {tx('연결 코드 또는 UNC 경로 붙여넣기 (ABSHARE://... 또는 \\\\IP\\공유명)', 'Paste Connection Code or UNC Path (ABSHARE://... or \\\\IP\\Share)')}
              </label>
              <input
                id="client-conn-code"
                type="text"
                value={rawCodeInput}
                onChange={(e) => handleCodeChange(e.target.value)}
                placeholder={tx(
                  'ABSHARE://... 코드를 붙여넣으면 서버 IP·공유명·계정 정보가 자동 입력됩니다',
                  'Paste ABSHARE://... code to auto-fill server IP, share name, and credentials'
                )}
                className="w-full px-3.5 py-2.5 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {codeParseState === 'valid' && (
                <div className="mt-1.5 space-y-1">
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    {tx('연결 코드 확인 완료 · 대상:', 'Connection code verified · Target:')} \\{config.targetHost}\{config.shareName} (
                    {rawCodeInput.trim().startsWith('ABSHARE://')
                      ? config.authMode === 'account'
                        ? tx('보안 계정 포함', 'Account Included')
                        : tx('무비밀번호 모드', 'Passwordless Mode')
                      : config.authMode === 'account'
                        ? tx('보안 계정 모드', 'Secure Account Mode')
                        : tx('무비밀번호 모드', 'Passwordless Mode')}
                    )
                  </p>
                  {isolatedCodeNotice && (
                    <p id="client-isolated-code-notice" className="text-xs text-indigo-700 dark:text-indigo-300 tabular-data">
                      {isolatedCodeNotice.scope === 'single_peer'
                        ? tx(
                            `1:1 전용 격리 계정(${isolatedCodeNotice.username || '-'})${isolatedCodeNotice.intendedClientHost ? ` · 대상 PC: ${isolatedCodeNotice.intendedClientHost}` : ''} 자동 입력됨`,
                            `Auto-filled 1:1 isolated peer account (${isolatedCodeNotice.username || '-'})${isolatedCodeNotice.intendedClientHost ? ` · Peer PC: ${isolatedCodeNotice.intendedClientHost}` : ''}`
                          )
                        : tx(
                            `팀원 개별 격리 계정(${isolatedCodeNotice.username || '-'})${isolatedCodeNotice.intendedClientHost ? ` · 대상 PC: ${isolatedCodeNotice.intendedClientHost}` : ''} 자동 입력됨`,
                            `Auto-filled team isolated peer account (${isolatedCodeNotice.username || '-'})${isolatedCodeNotice.intendedClientHost ? ` · Peer PC: ${isolatedCodeNotice.intendedClientHost}` : ''}`
                          )}
                    </p>
                  )}
                </div>
              )}
              {codeParseState === 'invalid' && (
                <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {tx(
                    '유효한 ABSHARE:// 코드 또는 \\\\서버\\공유명 형식이 아닙니다. 아래에서 직접 입력할 수 있습니다.',
                    'Not a valid ABSHARE:// code or \\\\Server\\Share format. You can enter details manually below.'
                  )}
                </p>
              )}
            </div>

            <div id="client-manual-ip-box" className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="client-manual-ip-input" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {tx('수동 IP / 호스트명 직접 입력 확인', 'Manual IP / Hostname Check')}
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tx('자동 탐색에 안 뜰 때 IP를 넣고 TCP 445·공유폴더를 바로 확인합니다', 'Enter IP directly to test TCP 445 and list shares')}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <input
                    ref={manualIpInputRef}
                    id="client-manual-ip-input"
                    type="text"
                    value={config.targetHost}
                    onChange={(e) => {
                      const rawVal = e.target.value;
                      setManualIpError(null);
                      setValidationError(null);
                      setIsolatedCodeNotice(null);
                      if (rawCodeInput) {
                        setRawCodeInput('');
                        setCodeParseState('empty');
                      }
                      const uncMatch = rawVal.trim().replace(/\//g, '\\').match(/^\\\\([^\\]+)\\([^\\]+)/);
                      if (uncMatch) {
                        setConfig({
                          ...config,
                          targetHost: uncMatch[1].trim(),
                          targetHostName: undefined,
                          shareName: uncMatch[2].trim(),
                        });
                      } else {
                        setConfig({ ...config, targetHost: rawVal, targetHostName: undefined });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCheckManualIp();
                      }
                    }}
                    placeholder={tx('예: 192.168.0.10 또는 MAIN-PC (Enter로 바로 확인)', 'e.g. 192.168.0.10 or MAIN-PC (Press Enter to check)')}
                    className="w-full pl-3.5 pr-8 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {config.targetHost && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfig({ ...config, targetHost: '', targetHostName: undefined });
                        setManualIpError(null);
                        setManualIpCheckResult(null);
                        manualIpInputRef.current?.focus();
                      }}
                      aria-label={tx('IP 입력 비우기', 'Clear IP input')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  id="btn-client-manual-ip-check"
                  type="button"
                  disabled={isCheckingManualIp || isConnecting || isRefreshing || !config.targetHost.trim()}
                  aria-busy={isCheckingManualIp}
                  onClick={() => void handleCheckManualIp()}
                  className={`ahbi-btn-secondary ahbi-btn-icon-pop px-4 py-2 text-xs font-semibold rounded-lg border border-indigo-500/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                    isCheckingManualIp ? 'ahbi-btn-busy' : ''
                  }`}
                >
                  {isCheckingManualIp ? (
                    <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                  ) : (
                    <Search className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{isCheckingManualIp ? tx('확인 중...', 'Checking...') : tx('IP 연결 확인', 'Check IP')}</span>
                </button>
              </div>

              {manualIpError && (
                <p id="client-manual-ip-error" className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{manualIpError}</span>
                </p>
              )}

              {manualIpCheckResult &&
                manualIpCheckResult.host.toLowerCase() ===
                  config.targetHost
                    .trim()
                    .replace(/\//g, '\\')
                    .replace(/^[\\/]+|[\\/]+$/g, '')
                    .split('\\')[0]
                    .trim()
                    .toLowerCase() && (
                  <div
                    id="client-manual-ip-result"
                    role="status"
                    className={`px-3.5 py-2.5 rounded-lg border text-xs space-y-2 ${
                      manualIpCheckResult.probe.reachable || manualIpCheckResult.shares.length > 0
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                        : manualIpCheckResult.probe.unsupportedInBrowser
                          ? 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold min-w-0">
                        {manualIpCheckResult.probe.reachable || manualIpCheckResult.shares.length > 0 ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 ahbi-check-draw" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        )}
                        <span className="tabular-data truncate">
                          {manualIpCheckResult.probe.reachable
                            ? tx(
                                `${manualIpCheckResult.host} 연결 가능 (TCP 445 열림 · ${manualIpCheckResult.probe.latencyMs ?? 1}ms${manualIpCheckResult.probe.resolvedIp && manualIpCheckResult.probe.resolvedIp !== manualIpCheckResult.host ? ` · ${manualIpCheckResult.probe.resolvedIp}` : ''})`,
                                `${manualIpCheckResult.host} reachable (TCP 445 open · ${manualIpCheckResult.probe.latencyMs ?? 1}ms)`
                              )
                            : manualIpCheckResult.probe.unsupportedInBrowser
                              ? manualIpCheckResult.probe.error || tx('웹 미리보기 환경', 'Web preview mode')
                              : tx(`${manualIpCheckResult.host} TCP 445 응답 없음`, `${manualIpCheckResult.host} TCP 445 unreachable`)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          id="btn-manual-ip-open-explorer"
                          type="button"
                          onClick={() => void onOpenDrive(`\\\\${manualIpCheckResult.host}`)}
                          className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-indigo-500 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{tx('IP 열기', 'Open IP')}</span>
                        </button>
                        {onCreateIpShortcut && (
                          <button
                            id="btn-manual-ip-shortcut"
                            type="button"
                            disabled={shortcutBusyKey !== null}
                            onClick={() =>
                              void handleTriggerIpShortcut(
                                `manual::${manualIpCheckResult.host}`,
                                manualIpCheckResult.host
                              )
                            }
                            className={`px-2 py-1 text-[11px] font-medium rounded-md border inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50 ${
                              shortcutDoneKey === `manual::${manualIpCheckResult.host}`
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-indigo-500'
                            }`}
                          >
                            {shortcutBusyKey === `manual::${manualIpCheckResult.host}` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : shortcutDoneKey === `manual::${manualIpCheckResult.host}` ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Link2 className="w-3 h-3" />
                            )}
                            <span>
                              {shortcutDoneKey === `manual::${manualIpCheckResult.host}`
                                ? tx('생성됨', 'Created')
                                : tx('IP 바로가기', 'IP Shortcut')}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {manualIpCheckResult.shares.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] opacity-85">
                          {tx(`공유폴더 ${manualIpCheckResult.shares.length}개:`, `${manualIpCheckResult.shares.length} share(s):`)}
                        </span>
                        {manualIpCheckResult.shares.map((sh) => {
                          const isSelected =
                            config.targetHost.trim().toLowerCase() === manualIpCheckResult.host.toLowerCase() &&
                            config.shareName.trim().toLowerCase() === sh.toLowerCase();
                          return (
                            <button
                              key={`manual-sh-${sh}`}
                              type="button"
                              onClick={() => {
                                const nextCfg = {
                                  ...configRef.current,
                                  targetHost: manualIpCheckResult.host,
                                  shareName: sh,
                                };
                                configRef.current = nextCfg;
                                setConfig(nextCfg);
                                void runShareAuthProbe(manualIpCheckResult.host, sh);
                              }}
                              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-indigo-500'
                              }`}
                            >
                              {sh}
                            </button>
                          );
                        })}
                        {onOpenBatchMount && manualIpCheckResult.shares.length >= 2 && (
                          <button
                            id="btn-manual-ip-batch-mount"
                            type="button"
                            onClick={() => {
                              onOpenBatchMount({
                                key: `manual-${Date.now()}-${manualIpCheckResult.host}`,
                                targetHost: manualIpCheckResult.host,
                                targetHostName: config.targetHostName,
                                authMode: config.authMode,
                                username: config.authMode === 'account' ? config.username.trim() : '',
                                password: config.authMode === 'account' ? config.password : '',
                                shareNames: manualIpCheckResult.shares,
                                sourceLabel: manualIpCheckResult.host,
                              });
                            }}
                            className="ahbi-btn-secondary px-2.5 py-1 text-xs font-semibold rounded-md border border-indigo-500/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Layers className="w-3 h-3 shrink-0" />
                            <span>{tx(`일괄 연결 (${manualIpCheckResult.shares.length})`, `Mount All (${manualIpCheckResult.shares.length})`)}</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-90">
                        <span>
                          {manualIpCheckResult.requiresAuth
                            ? tx(
                                '익명 목록 조회가 차단되어 있습니다. 아래에서 [보안 계정] ID·암호를 입력한 뒤 [목록 조회]를 누르거나 공유 폴더 이름을 직접 입력하세요.',
                                'Anonymous listing is blocked. Enter Secure Account credentials below and click [Browse], or enter the share name directly.'
                              )
                            : manualIpCheckResult.shareMessage}
                        </span>
                        {manualIpCheckResult.requiresAuth && (
                          <button
                            type="button"
                            onClick={() => {
                              switchToAccountMode(manualIpCheckResult.host, configRef.current.shareName);
                              focusCredentialInput(configRef.current);
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 cursor-pointer whitespace-nowrap"
                          >
                            {tx('보안 계정 입력으로 이동', 'Enter Credentials')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
            </div>

            {savedLocationTargets.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    {activeLocationName
                      ? tx(`'${activeLocationName}' 저장 연결 대상`, `Saved Targets for '${activeLocationName}'`)
                      : tx('저장된 장소 연결 대상', 'Saved Location Targets')}{' '}
                    ({savedLocationTargets.length})
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {tx('항목을 클릭하면 아래 입력란에 즉시 채워집니다', 'Click an item to fill the fields below')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {savedLocationTargets.map((target, idx) => (
                    <button
                      key={`${target.driveLetter}-${target.targetHost}-${target.shareName}-${idx}`}
                      type="button"
                      onClick={() => {
                        setValidationError(null);
                        setIsolatedCodeNotice(null);
                        setRawCodeInput('');
                        setCodeParseState('empty');
                        setAutoSwitchedTo(null);
                        setAutoSwitchedFrom(null);
                        const resolved = target.authMode === 'account' ? resolveClientAccountCredentials({
                          targetHost: target.targetHost,
                          hostCandidates: getHostCandidates(target.targetHost),
                          shareName: target.shareName,
                          currentHostName: currentHostname,
                          requireAccountOnly: true,
                          savedLocationTargets,
                          locationSavedShares,
                          locationHostPreset,
                          portableShares,
                          activeShares,
                        }) : null;
                        setConfig({
                          targetHost: target.targetHost,
                          targetHostName: undefined,
                          shareName: target.shareName,
                          driveLetter: target.driveLetter,
                          authMode: target.authMode,
                          username: target.authMode === 'account' ? target.username || resolved?.username || 'AhBiShare' : '',
                          password: target.authMode === 'account' ? target.password || resolved?.password || '' : '',
                          persistent: target.persistent !== false,
                        });
                      }}
                      className="px-3 py-1.5 text-xs tabular-data font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 border border-slate-300 dark:border-slate-700 hover:border-indigo-400 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {target.driveLetter} · \\{target.targetHost}\{target.shareName}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tx('탐색된 로컬 네트워크 공유 PC', 'Discovered LAN Share PCs')} (
                    {filterPcOnly && otherPeerCount > 0
                      ? `${visiblePeers.length}/${peers.length}`
                      : peers.length}
                    )
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {tx('공유 폴더를 클릭하면 연결 대상이 자동 선택됩니다', 'Click a share to auto-select the connection target')}
                  </span>
                </div>

                <label
                  htmlFor="chk-peer-pc-only"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-indigo-400 transition-colors"
                >
                  <input
                    id="chk-peer-pc-only"
                    type="checkbox"
                    checked={filterPcOnly}
                    onChange={(e) => setFilterPcOnly(e.target.checked)}
                    className="w-3.5 h-3.5 accent-indigo-600 rounded cursor-pointer"
                  />
                  <span>{tx('컴퓨터(PC)만 보기', 'Computers (PC) only')}</span>
                  {otherPeerCount > 0 && (
                    <span className="tabular-data text-[11px] text-slate-500 dark:text-slate-400">
                      · {filterPcOnly
                        ? tx(`기타 ${otherPeerCount}대 숨김`, `${otherPeerCount} hidden`)
                        : tx(`기타 ${otherPeerCount}대 포함`, `${otherPeerCount} other`)}
                    </span>
                  )}
                </label>
              </div>

              {peers.length === 0 ? (
                <div className="py-6 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-lg">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tx(
                      '감지된 SMB(445) 호스트가 없습니다. [LAN PC 자동 탐색]을 누르거나 위 수동 IP 확인 칸에 직접 입력하세요.',
                      'No SMB (445) hosts detected. Click [Auto-Scan LAN PCs] or use the manual IP check box above.'
                    )}
                  </p>
                </div>
              ) : visiblePeers.length === 0 ? (
                <div className="py-6 px-4 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-lg space-y-2.5">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {tx(
                      `탐색된 ${peers.length}대 모두 NAS·프린터 등 기타 네트워크 장비로 분류되어 [컴퓨터(PC)만 보기] 필터로 숨겨졌습니다.`,
                      `All ${peers.length} detected host(s) were classified as NAS/printer/other devices and hidden by the PC-only filter.`
                    )}
                  </p>
                  <button
                    id="btn-show-hidden-other-peers"
                    type="button"
                    onClick={() => setFilterPcOnly(false)}
                    className="ahbi-btn-secondary px-3 py-1.5 text-xs font-semibold rounded-lg border border-indigo-500/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 cursor-pointer"
                  >
                    {tx(`숨겨진 장비 ${peers.length}대 모두 보기`, `Show all ${peers.length} device(s)`)}
                  </button>
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                        <th className="py-2.5 px-3">{tx('PC / IP 주소', 'PC / IP Address')}</th>
                        <th className="py-2.5 px-3">{tx('공유 폴더 선택', 'Select Shared Folder')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('응답 / IP 연결', 'Latency / IP Shortcut')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {visiblePeers.map(({ peer, category, deviceLabel }, idx) => (
                        <tr key={peer.ipAddress} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-3 align-top">
                            <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                              <span>{peer.hostName}</span>
                              {!filterPcOnly && (
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                                    category === 'pc'
                                      ? 'border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                                      : 'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {deviceLabel}
                                </span>
                              )}
                            </div>
                            <div className="tabular-data text-slate-500 dark:text-slate-400">
                              {peer.ipAddress}
                              {peer.authModeHint === 'account' && (
                                <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                                  {' '}· {tx('계정 인증 추정', 'Account Auth Likely')}
                                </span>
                              )}
                              {peer.authModeHint === 'guest' && (
                                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                  {' '}· {tx('무비밀번호 응답', 'Passwordless Ready')}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap gap-1.5">
                              {peer.availableShares.length > 0 ? (
                                <>
                                  {peer.availableShares.map((sh) => {
                                    const isSelected = config.targetHost === peer.ipAddress && config.shareName === sh;
                                    return (
                                      <button
                                        key={sh}
                                        type="button"
                                        onClick={() => handleSelectPeerShare(peer, sh)}
                                        className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                          isSelected
                                            ? 'bg-indigo-600 text-white border-indigo-600'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-500'
                                        }`}
                                      >
                                        {sh}
                                      </button>
                                    );
                                  })}
                                  {onOpenBatchMount && peer.availableShares.length >= 2 && (
                                    <button
                                      id={`btn-peer-batch-mount-${idx}`}
                                      type="button"
                                      onClick={() => {
                                        const resolved = resolveClientAccountCredentials({
                                          targetHost: peer.ipAddress,
                                          hostCandidates: [peer.ipAddress, peer.hostName],
                                          shareName: peer.availableShares[0],
                                          currentHostName: currentHostname,
                                          requireAccountOnly: true,
                                          savedLocationTargets,
                                          locationSavedShares,
                                          locationHostPreset,
                                          portableShares,
                                          activeShares,
                                        });
                                        const hintedMode: AuthMode | undefined =
                                          peer.authModeHint === 'guest' || peer.authModeHint === 'account'
                                            ? peer.authModeHint
                                            : undefined;
                                        const mode: AuthMode =
                                          hintedMode ||
                                          (resolved?.username || config.username.trim() ? 'account' : config.authMode);
                                        onOpenBatchMount({
                                          key: `peer-${Date.now()}-${peer.ipAddress}`,
                                          targetHost: peer.ipAddress,
                                          targetHostName: peer.hostName,
                                          authMode: mode,
                                          username: mode === 'account' ? resolved?.username || config.username.trim() : '',
                                          password: mode === 'account' ? resolved?.password || config.password : '',
                                          shareNames: peer.availableShares,
                                          sourceLabel: peer.hostName || peer.ipAddress,
                                        });
                                      }}
                                      className="ahbi-btn-secondary px-2.5 py-1 text-xs font-semibold rounded-md border border-indigo-500/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                                    >
                                      <Layers className="w-3 h-3 shrink-0" />
                                      <span>{tx(`일괄 연결 (${peer.availableShares.length})`, `Mount All (${peer.availableShares.length})`)}</span>
                                    </button>
                                  )}
                                </>
                              ) : (
                                <div className="space-y-1">
                                  <button
                                    id={`btn-peer-select-host-${idx}`}
                                    type="button"
                                    onClick={() => handleSelectPeerHostOnly(peer)}
                                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                      config.targetHost.trim() === peer.ipAddress
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-500'
                                    }`}
                                  >
                                    {tx('IP 선택 (폴더 직접 입력)', 'Select IP (Enter Folder)')}
                                  </button>
                                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                                    {tx(
                                      '익명 목록 조회 차단 · 폴더명 직접 입력 또는 아래 계정으로 조회',
                                      'Anonymous list blocked · enter folder name or browse with auth'
                                    )}
                                  </p>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right align-top">
                            <div className="flex flex-col items-end gap-1.5">
                              <span className="tabular-data text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {peer.latencyMs}ms
                              </span>
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                {onCreateIpShortcut && (
                                  <button
                                    id={`btn-peer-ip-shortcut-${idx}`}
                                    type="button"
                                    disabled={shortcutBusyKey !== null}
                                    onClick={() =>
                                      void handleTriggerIpShortcut(
                                        `ip::${peer.ipAddress}`,
                                        peer.ipAddress,
                                        undefined,
                                        peer.hostName
                                      )
                                    }
                                    title={tx(
                                      `바탕화면에 \\\\${peer.ipAddress} IP 바로가기(.lnk) 생성`,
                                      `Create Desktop shortcut (.lnk) for \\\\${peer.ipAddress}`
                                    )}
                                    className={`px-2 py-1 text-xs font-medium rounded-md border inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                                      shortcutDoneKey === `ip::${peer.ipAddress}`
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-500'
                                    }`}
                                  >
                                    {shortcutBusyKey === `ip::${peer.ipAddress}` ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : shortcutDoneKey === `ip::${peer.ipAddress}` ? (
                                      <Check className="w-3 h-3" />
                                    ) : (
                                      <Link2 className="w-3 h-3" />
                                    )}
                                    {shortcutDoneKey === `ip::${peer.ipAddress}`
                                      ? tx('생성됨', 'Created')
                                      : tx('IP 바로가기', 'IP Shortcut')}
                                  </button>
                                )}
                                <button
                                  id={`btn-peer-ip-open-${idx}`}
                                  type="button"
                                  onClick={() => void onOpenDrive(`\\\\${peer.ipAddress}`)}
                                  title={tx(
                                    `탐색기로 \\\\${peer.ipAddress} 열기`,
                                    `Open \\\\${peer.ipAddress} in Explorer`
                                  )}
                                  className="px-2 py-1 text-xs font-medium rounded-md border bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-500 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  {tx('IP 열기', 'Open IP')}
                                </button>
                              </div>
                              {onCreateIpShortcut &&
                                config.targetHost.trim() === peer.ipAddress &&
                                config.shareName.trim() && (
                                  <button
                                    id={`btn-peer-share-shortcut-${idx}`}
                                    type="button"
                                    disabled={shortcutBusyKey !== null}
                                    onClick={() =>
                                      void handleTriggerIpShortcut(
                                        `share::${peer.ipAddress}::${config.shareName.trim()}`,
                                        peer.ipAddress,
                                        config.shareName.trim(),
                                        peer.hostName
                                      )
                                    }
                                    title={tx(
                                      `바탕화면에 \\\\${peer.ipAddress}\\${config.shareName.trim()} 공유 바로가기(.lnk) 생성`,
                                      `Create Desktop shortcut (.lnk) for \\\\${peer.ipAddress}\\${config.shareName.trim()}`
                                    )}
                                    className={`px-2 py-1 text-xs font-medium rounded-md border inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                                      shortcutDoneKey === `share::${peer.ipAddress}::${config.shareName.trim()}`
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                        : 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/35 hover:bg-indigo-500/20'
                                    }`}
                                  >
                                    {shortcutBusyKey === `share::${peer.ipAddress}::${config.shareName.trim()}` ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : shortcutDoneKey === `share::${peer.ipAddress}::${config.shareName.trim()}` ? (
                                      <Check className="w-3 h-3" />
                                    ) : (
                                      <Link2 className="w-3 h-3" />
                                    )}
                                    {shortcutDoneKey === `share::${peer.ipAddress}::${config.shareName.trim()}`
                                      ? tx('공유 바로가기 생성됨', 'Share Shortcut Created')
                                      : tx(
                                          `\\\\IP\\${config.shareName.trim()} 바로가기`,
                                          `\\\\IP\\${config.shareName.trim()} Shortcut`
                                        )}
                                  </button>
                                )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/60 p-6 space-y-5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="client-target-host" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {tx('메인 PC IP 또는 이름', 'Host PC IP or Name')}
                </label>
                <input
                  id="client-target-host"
                  type="text"
                  value={config.targetHost}
                  onChange={(e) => {
                    setValidationError(null);
                    setIsolatedCodeNotice(null);
                    if (rawCodeInput) {
                      setRawCodeInput('');
                      setCodeParseState('empty');
                    }
                    const rawVal = e.target.value;
                    const uncMatch = rawVal.trim().replace(/\//g, '\\').match(/^\\\\([^\\]+)\\([^\\]+)/);
                    if (uncMatch) {
                      setConfig({
                        ...config,
                        targetHost: uncMatch[1].trim(),
                        targetHostName: undefined,
                        shareName: uncMatch[2].trim(),
                      });
                    } else {
                      setConfig({ ...config, targetHost: rawVal, targetHostName: undefined });
                    }
                  }}
                  onBlur={() => {
                    const key = makeShareTargetKey(config.targetHost, config.shareName);
                    if (inFlightProbeRef.current?.key !== key && completedProbeRef.current?.key !== key) {
                      void runShareAuthProbe(config.targetHost, config.shareName);
                    }
                  }}
                  placeholder={tx('예: 192.168.0.10 또는 MAIN-PC', 'e.g. 192.168.0.10 or MAIN-PC')}
                  className="w-full px-3.5 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="client-share-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tx('공유 폴더 이름', 'Shared Folder Name')}
                  </label>
                  <button
                    id="btn-client-browse-shares"
                    type="button"
                    disabled={isListingShares || isConnecting || isRefreshing || !config.targetHost.trim()}
                    onClick={() => void handleBrowseRemoteShares()}
                    title={tx(
                      '입력한 IP/NAS의 실제 공유폴더 목록을 불러옵니다 (인증 필요 시 보안 계정 입력 후 조회)',
                      'Browse real shared folders on this IP/NAS (enter credentials first if required)'
                    )}
                    aria-busy={isListingShares}
                    className={`ahbi-btn-secondary ahbi-btn-icon-pop inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 rounded cursor-pointer disabled:opacity-50 ${isListingShares ? 'ahbi-btn-busy' : ''}`}
                  >
                    {isListingShares ? (
                      <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
                    ) : (
                      <Search className="w-3 h-3" />
                    )}
                    {isListingShares ? tx('조회 중...', 'Browsing...') : tx('목록 조회', 'Browse')}
                  </button>
                </div>
                <input
                  ref={shareInputRef}
                  id="client-share-name"
                  type="text"
                  value={config.shareName}
                  placeholder={tx('실제 공유폴더명 입력 (예: Public)', 'Actual share name (e.g. Public)')}
                  onChange={(e) => {
                    setValidationError(null);
                    setIsolatedCodeNotice(null);
                    if (peerSelectionNotice) setPeerSelectionNotice(null);
                    if (rawCodeInput) {
                      setRawCodeInput('');
                      setCodeParseState('empty');
                    }
                    setConfig({ ...config, shareName: e.target.value });
                  }}
                  onBlur={() => {
                    const key = makeShareTargetKey(config.targetHost, config.shareName);
                    if (inFlightProbeRef.current?.key !== key && completedProbeRef.current?.key !== key) {
                      void runShareAuthProbe(config.targetHost, config.shareName);
                    }
                  }}
                  className="w-full px-3.5 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="client-drive-letter" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {tx('연결 드라이브 문자', 'Drive Letter')}
                </label>
                <select
                  id="client-drive-letter"
                  value={config.driveLetter}
                  onChange={(e) => setConfig({ ...config, driveLetter: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {driveLetterOptions.map((dl) => (
                    <option key={dl} value={dl}>
                      {tx(`${dl} 드라이브${mountedSet.has(dl) ? ' (연결됨)' : ''}`, `${dl} Drive${mountedSet.has(dl) ? ' (Mounted)' : ''}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Port445ProbeBar targetHost={config.targetHost} />

            {peerSelectionNotice &&
              peerSelectionNotice.host.trim().toLowerCase() === config.targetHost.trim().toLowerCase() && (
              <div
                id="client-peer-manual-share-notice"
                role="status"
                className="px-4 py-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  {tx(
                    `${peerSelectionNotice.host} 장치가 익명 공유 목록 조회를 허용하지 않아 가짜 기본 폴더명을 넣지 않았습니다. NAS/PC의 실제 공유폴더 이름을 입력하거나, 보안 계정을 입력한 뒤 [목록 조회]를 눌러 실제 폴더를 선택하세요.`,
                    `${peerSelectionNotice.host} blocks anonymous share listing, so no fake default folder was inserted. Enter the real share name or enter credentials and click [Browse].`
                  )}
                </span>
              </div>
            )}

            {remoteShareBrowseState &&
              remoteShareBrowseState.host.trim().toLowerCase() === config.targetHost.trim().toLowerCase() && (
              <div
                id="client-remote-share-browse-result"
                role="status"
                className={`px-4 py-3 rounded-lg border text-xs space-y-2 ${
                  remoteShareBrowseState.isError
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                    : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                <div className="font-semibold">{remoteShareBrowseState.message}</div>
                {remoteShareBrowseState.shares.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium opacity-80">
                      {tx('실제 공유폴더 선택:', 'Pick real share:')}
                    </span>
                    {remoteShareBrowseState.shares.map((sh) => {
                      const active = config.shareName.trim().toLowerCase() === sh.toLowerCase();
                      return (
                        <button
                          key={sh}
                          type="button"
                          onClick={() => {
                            setValidationError(null);
                            setPeerSelectionNotice(null);
                            if (rawCodeInput) {
                              setRawCodeInput('');
                              setCodeParseState('empty');
                            }
                            const nextCfg = { ...configRef.current, shareName: sh };
                            if (nextCfg.authMode === 'account' && (!nextCfg.username.trim() || !nextCfg.password)) {
                              const cached = tempCachedCred || readTempClientCred();
                              if (cached) {
                                nextCfg.username = nextCfg.username.trim() || cached.username;
                                nextCfg.password = nextCfg.password || cached.password;
                              }
                            }
                            configRef.current = nextCfg;
                            setConfig(nextCfg);
                            void runShareAuthProbe(nextCfg.targetHost.trim(), sh);
                            if (nextCfg.authMode === 'account' && (!nextCfg.username.trim() || !nextCfg.password)) {
                              focusCredentialInput(nextCfg);
                            }
                          }}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700 hover:border-indigo-500'
                          }`}
                        >
                          {sh}
                        </button>
                      );
                    })}
                    {onOpenBatchMount && remoteShareBrowseState.shares.length >= 2 && (
                      <button
                        id="btn-browse-batch-mount"
                        type="button"
                        onClick={() =>
                          onOpenBatchMount({
                            key: `browse-${Date.now()}-${config.targetHost}`,
                            targetHost: config.targetHost.trim(),
                            targetHostName: config.targetHostName,
                            authMode: config.authMode,
                            username: config.authMode === 'account' ? config.username.trim() : '',
                            password: config.authMode === 'account' ? config.password : '',
                            shareNames: remoteShareBrowseState.shares,
                            sourceLabel: config.targetHostName || config.targetHost.trim(),
                          })
                        }
                        className="ahbi-btn-secondary px-2.5 py-1 text-xs font-semibold rounded-md border border-indigo-500/45 bg-indigo-600 text-white hover:bg-indigo-500 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Layers className="w-3 h-3 shrink-0" />
                        <span>{tx(`조회된 ${remoteShareBrowseState.shares.length}개 일괄 연결`, `Batch Mount All (${remoteShareBrowseState.shares.length})`)}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <ShareAuthProbeBar
                idPrefix="client"
                probeResult={probeResult}
                smartResult={smartResult}
                isProbing={isProbingAuth}
                autoSwitchEnabled={autoSwitchEnabled}
                autoSwitchedTo={autoSwitchedTo}
                currentAuthMode={config.authMode}
                targetHost={config.targetHost}
                shareName={config.shareName}
                disabled={isConnecting || isRefreshing}
                onToggleAutoSwitch={handleToggleAutoSwitch}
                onManualProbe={() => {
                  void runShareAuthProbe(config.targetHost, config.shareName, { manual: true });
                }}
                onSwitchToAccount={() => {
                  setAutoSwitchedTo(null);
                  setAutoSwitchedFrom(null);
                  switchToAccountMode(config.targetHost, config.shareName);
                }}
                onSwitchToGuest={() => {
                  setAutoSwitchedTo(null);
                  setAutoSwitchedFrom(null);
                  setIsolatedCodeNotice(null);
                  setValidationError(null);
                  setConfig((prev) => ({ ...prev, authMode: 'guest' }));
                }}
                onUndoAutoSwitch={() => {
                  const key = makeShareTargetKey(config.targetHost, config.shareName);
                  suppressedAutoSwitchKeysRef.current.add(key);
                  shareBridge.setSmartAuthSuppressed(config.targetHost, config.shareName, true);
                  if (autoSwitchedFrom) {
                    setConfig((prev) => ({ ...prev, authMode: autoSwitchedFrom }));
                  }
                  setAutoSwitchedTo(null);
                  setAutoSwitchedFrom(null);
                  setValidationError(null);
                }}
                onOpenMatrix={onOpenMatrix}
                onCopyHostGuestCmd={() => {
                  void handleCopyHostGuestCmd();
                }}
                hostCmdCopied={hostCmdCopied}
              />
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null);
                    setIsolatedCodeNotice(null);
                    setAutoSwitchedTo(null);
                    setAutoSwitchedFrom(null);
                    setConfig({ ...config, authMode: 'guest' });
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors sm:whitespace-nowrap cursor-pointer ${
                    config.authMode === 'guest'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tx('무비밀번호 (Win11 0x80070035 자동 해제)', 'Passwordless (Auto Win11 0x80070035 Fix)')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoSwitchedTo(null);
                    setAutoSwitchedFrom(null);
                    switchToAccountMode();
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors sm:whitespace-nowrap cursor-pointer ${
                    config.authMode === 'account'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tx('보안 계정 (cmdkey 자동 등록)', 'Secure Account (Auto cmdkey)')}
                </button>
              </div>

              {config.authMode === 'account' && (
                <div className="space-y-3 pt-1">
                  <div
                    id="client-temp-cred-manager"
                    className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-950/60 overflow-hidden"
                  >
                    <div className="px-3.5 py-2 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <KeyRound className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {tx('임시 자격증명 관리', 'Temporary Credentials')}
                        </span>
                        <span className="text-[11px] tabular-data font-medium text-indigo-700 dark:text-indigo-300">
                          {tempCredList.length}/{MAX_TEMP_CLIENT_CREDS}
                        </span>
                        <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {tx('· 현재 세션 한정 (종료 시 자동 삭제)', '· Session only (cleared on close)')}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {(config.username || config.password) && (
                          <button
                            id="btn-clear-current-cred-inputs"
                            type="button"
                            onClick={resetCurrentCredInputs}
                            className="ahbi-btn-secondary px-2 py-0.5 text-[11px] font-semibold rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                          >
                            {tx('입력 초기화', 'Clear Inputs')}
                          </button>
                        )}
                        {tempCredList.length > 0 && (
                          <button
                            id="btn-reset-all-temp-creds"
                            type="button"
                            onClick={clearTempClientCred}
                            className="ahbi-btn-danger px-2 py-0.5 text-[11px] font-semibold rounded border border-rose-500/35 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 cursor-pointer inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            {tx('전체 초기화', 'Reset All')}
                          </button>
                        )}
                      </div>
                    </div>

                    {tempCredList.length === 0 ? (
                      lastClientIdentity ? (
                        <div
                          id="client-reboot-identity-hint"
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700 dark:text-slate-300"
                        >
                          <div className="min-w-0">
                            {tx(
                              `재부팅·재실행으로 임시 비밀번호는 자동 비워졌습니다. 직전 ID: ${lastClientIdentity.username}${lastClientIdentity.targetHost ? ` (${lastClientIdentity.targetHost})` : ''}`,
                              `Temp password was cleared on close/reboot. Last ID: ${lastClientIdentity.username}${lastClientIdentity.targetHost ? ` (${lastClientIdentity.targetHost})` : ''}`
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              id="btn-apply-last-identity"
                              type="button"
                              onClick={() => {
                                const nextCfg = {
                                  ...configRef.current,
                                  targetHost: configRef.current.targetHost.trim()
                                    ? configRef.current.targetHost
                                    : lastClientIdentity.targetHost,
                                  username: lastClientIdentity.username,
                                };
                                configRef.current = nextCfg;
                                setConfig(nextCfg);
                                focusCredentialInput(nextCfg);
                              }}
                              className="ahbi-btn-secondary px-2 py-0.5 text-[11px] font-semibold rounded border border-indigo-500/40 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 cursor-pointer"
                            >
                              {tx('ID 적용·암호 입력', 'Fill ID & Focus Password')}
                            </button>
                            <button
                              type="button"
                              onClick={clearLastClientIdentityOnly}
                              className="px-2 py-0.5 text-[11px] font-semibold rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              {tx('삭제', 'Forget')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="px-3.5 py-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {tx(
                            '연결 또는 [목록 조회] 시 입력한 ID·임시 비밀번호가 이곳에 보관됩니다(USB·디스크 미저장).',
                            'IDs and temporary passwords entered during browse/connect appear here for quick reuse (never saved to USB/disk).'
                          )}
                        </div>
                      )
                    ) : (
                      <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                        {tempCredList.map((entry, idx) => {
                          const revealed = Boolean(revealedTempCredIds[entry.id]);
                          const timeLabel = formatTempCredTime(entry.savedAt);
                          return (
                            <div
                              key={entry.id}
                              id={idx === 0 ? 'client-temp-cred-banner' : undefined}
                              className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                                <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-data truncate max-w-[140px]">
                                  {entry.username}
                                </span>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-data truncate max-w-[140px]">
                                  {entry.targetHost || tx('공통', 'Any host')}
                                </span>
                                <span className="inline-flex items-center gap-1 text-[11px] tabular-data text-slate-600 dark:text-slate-300">
                                  <span>{revealed ? entry.password : '••••••••'}</span>
                                  <button
                                    type="button"
                                    onClick={() => toggleRevealTempCred(entry.id)}
                                    aria-label={
                                      revealed
                                        ? tx('임시 비밀번호 숨기기', 'Hide temporary password')
                                        : tx('임시 비밀번호 보기', 'Show temporary password')
                                    }
                                    className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                  >
                                    {revealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                  </button>
                                </span>
                                {timeLabel && (
                                  <span className="text-[10px] tabular-data text-slate-400 dark:text-slate-500">
                                    {timeLabel}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  id={idx === 0 ? 'btn-apply-temp-cred' : undefined}
                                  type="button"
                                  onClick={() => {
                                    setValidationError(null);
                                    setConfig((prev) => ({
                                      ...prev,
                                      targetHost: prev.targetHost.trim() ? prev.targetHost : entry.targetHost,
                                      username: entry.username,
                                      password: entry.password,
                                    }));
                                  }}
                                  className="ahbi-btn-secondary px-2 py-0.5 text-[11px] font-semibold rounded border border-indigo-500/40 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 cursor-pointer"
                                >
                                  {tx('적용', 'Reuse')}
                                </button>
                                <button
                                  id={idx === 0 ? 'btn-clear-temp-cred' : undefined}
                                  type="button"
                                  onClick={() => removeSingleTempClientCred(entry)}
                                  className="ahbi-btn-danger px-2 py-0.5 text-[11px] font-semibold rounded border border-rose-500/35 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  {tx('제거', 'Remove')}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label htmlFor="client-acc-user" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {tx('전용 계정 ID', 'Account Username')}
                      </label>
                      {credFocusHighlight === 'user' && (
                        <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                          {tx('← 여기에 ID 입력', '← Enter ID here')}
                        </span>
                      )}
                    </div>
                    <input
                      ref={usernameInputRef}
                      id="client-acc-user"
                      type="text"
                      value={config.username}
                      onChange={(e) => {
                        setValidationError(null);
                        setConfig({ ...config, username: e.target.value });
                      }}
                      placeholder={tx('사용자 ID (예: AhBiShare)', 'Username (e.g., AhBiShare)')}
                      className={`w-full px-3.5 py-2 text-sm tabular-data bg-slate-50 dark:bg-slate-950 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-shadow ${
                        credFocusHighlight === 'user'
                          ? 'border-2 border-indigo-500 ring-2 ring-indigo-500/30'
                          : 'border border-slate-300 dark:border-slate-700'
                      }`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label htmlFor="client-acc-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {tx('공유 계정 암호', 'Account Password')}
                      </label>
                      <div className="flex items-center gap-2">
                        {credFocusHighlight === 'pass' && (
                          <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                            {tx('← 여기에 암호 입력', '← Enter password here')}
                          </span>
                        )}
                        {Boolean(config.targetHost.trim() && config.username.trim() && config.password && remoteShareBrowseState?.isError) && (
                          <button
                            id="btn-retry-browse-with-cred"
                            type="button"
                            disabled={isListingShares}
                            onClick={() => void handleBrowseRemoteShares()}
                            className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer disabled:opacity-50"
                          >
                            {tx('목록 조회', 'Browse')}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="relative">
                      <input
                        ref={passwordInputRef}
                        id="client-acc-pass"
                        type={showClientPass ? 'text' : 'password'}
                        value={config.password}
                        onChange={(e) => {
                          setValidationError(null);
                          setConfig({ ...config, password: e.target.value });
                        }}
                        placeholder={tx('공유 계정 암호', 'Account Password')}
                        className={`w-full px-3.5 py-2 pr-10 text-sm tabular-data bg-slate-50 dark:bg-slate-950 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-shadow ${
                          credFocusHighlight === 'pass'
                            ? 'border-2 border-indigo-500 ring-2 ring-indigo-500/30'
                            : 'border border-slate-300 dark:border-slate-700'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowClientPass(!showClientPass)}
                        aria-label={showClientPass ? tx('비밀번호 숨기기', 'Hide password') : tx('비밀번호 표시', 'Show password')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showClientPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
            </div>

            {sessionConflictMount && (
              <div
                id="client-error-1219-warning"
                role="alert"
                className="px-4 py-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {tx(
                    `Windows 다중 계정 세션 충돌(Error 1219) 주의: 현재 '${sessionConflictMount.driveLetter}' 드라이브가 같은 서버(${sessionConflictMount.targetHost})에 다른 인증(${sessionConflictMount.authMode === 'guest' ? '무비밀번호' : sessionConflictMount.username || '다른 계정'})으로 연결되어 있습니다. 연결 전 기존 드라이브를 먼저 해제하거나 동일 계정으로 맞추세요.`,
                    `Windows multi-session conflict (Error 1219) notice: Drive '${sessionConflictMount.driveLetter}' is already connected to '${sessionConflictMount.targetHost}' using a different credential (${sessionConflictMount.authMode === 'guest' ? 'Passwordless' : sessionConflictMount.username || 'other account'}). Disconnect the existing drive first or use the same credential.`
                  )}
                </span>
              </div>
            )}

            {validationError && (
              <div role="alert" className="px-4 py-2.5 rounded-lg border border-red-500/40 bg-red-500/10 text-xs font-medium text-red-700 dark:text-red-300">
                {validationError}
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.persistent}
                  onChange={(e) => setConfig({ ...config, persistent: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
                />
                {tx('재부팅 후에도 드라이브 연결 유지', 'Reconnect at sign-in (persistent)')}
              </label>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onOpenBatchMount && (
                  <button
                    id="btn-client-batch-open"
                    type="button"
                    disabled={isConnecting || isRefreshing}
                    onClick={() => {
                      const cleanHost = config.targetHost.trim();
                      const hostLower = cleanHost.toLowerCase();
                      const matchedPeer = peers.find(
                        (p) =>
                          p.ipAddress.trim().toLowerCase() === hostLower ||
                          p.hostName.trim().toLowerCase() === hostLower
                      );
                      const browseShares =
                        remoteShareBrowseState &&
                        remoteShareBrowseState.host.trim().toLowerCase() === hostLower
                          ? remoteShareBrowseState.shares
                          : [];
                      const mergedShares = Array.from(
                        new Set([
                          ...(matchedPeer?.availableShares || []),
                          ...browseShares,
                          ...(config.shareName.trim() ? [config.shareName.trim()] : []),
                        ])
                      );
                      onOpenBatchMount({
                        key: `form-${Date.now()}-${cleanHost}`,
                        targetHost: cleanHost || peers[0]?.ipAddress || '',
                        targetHostName: config.targetHostName || matchedPeer?.hostName,
                        authMode: config.authMode,
                        username: config.authMode === 'account' ? config.username.trim() : '',
                        password: config.authMode === 'account' ? config.password : '',
                        shareNames: mergedShares.length > 0 ? mergedShares : matchedPeer?.availableShares || [],
                        sourceLabel: config.targetHostName || matchedPeer?.hostName || cleanHost,
                      });
                    }}
                    className="ahbi-btn-secondary ahbi-btn-icon-pop px-3.5 py-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/35 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>{tx('다중 일괄 연결', 'Batch Mount')}</span>
                  </button>
                )}
                <button
                  id="btn-client-oneclick"
                  type="submit"
                  disabled={isConnecting || isRefreshing}
                  aria-busy={isConnecting}
                  className={`ahbi-btn-primary px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${isConnecting ? 'ahbi-btn-busy ahbi-btn-busy-wave' : ''}`}
                >
                  {isConnecting ? (
                    <span className="ahbi-btn-spinner" aria-hidden="true" />
                  ) : (
                    <Link2 className="w-4 h-4 shrink-0" />
                  )}
                  <span>{isConnecting ? tx('드라이브 연결 중...', 'Connecting Drive...') : tx('원클릭 공유폴더 연결', 'Connect Share (1-Click)')}</span>
                </button>
              </div>
            </div>
          </form>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <PipelineTracker
            title={tx('클라이언트 5단계 연결·복구 파이프라인', 'Client 5-Step Connect & Repair Pipeline')}
            steps={steps}
            isRunning={isConnecting}
          />

          {(() => {
            const failedStep = steps.find((st) => st.status === 'error' && st.error);
            const diag = failedStep ? classifyFailureDiagnostics(failedStep.error) : null;
            if (!diag) return null;
            return (
              <div
                id="client-failure-diagnostic-banner"
                role="alert"
                className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    {tx('연결 실패 처방 가이드', 'Connection Failure Guide')} · {diag.title}
                  </span>
                  <span className="tabular-data text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    {diag.code}
                  </span>
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  {diag.detail}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {diag.isHostAuthOrGuestIssue ? (
                    <>
                      {onOpenDiagnostics && (
                        <button
                          id="btn-failure-open-diag"
                          type="button"
                          onClick={() => onOpenDiagnostics(failedStep?.error)}
                          className="ahbi-btn-primary ahbi-btn-amber inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-500 rounded-lg cursor-pointer shadow-sm"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          {tx('통합 해결 가이드 & 도구 열기', 'Open Fix Guide & Tools')}
                        </button>
                      )}
                      <button
                        id="btn-failure-switch-account"
                        type="button"
                        onClick={switchToAccountMode}
                        className="ahbi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-indigo-300 dark:border-indigo-700 rounded-lg cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        {tx('보안 계정 모드로 즉시 전환', 'Switch to Secure Account Mode')}
                      </button>
                      <button
                        id="btn-failure-copy-host-cmd"
                        type="button"
                        onClick={() => void handleCopyHostGuestCmd()}
                        className={`ahbi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 rounded-lg cursor-pointer ${hostCmdCopied ? 'ahbi-btn-success-pop' : ''}`}
                      >
                        {hostCmdCopied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {hostCmdCopied ? tx('복구 명령 복사됨!', 'Fix Command Copied!') : tx('호스트 원클릭 복구 명령 복사', 'Copy Host 1-Click Fix Command')}
                      </button>
                    </>
                  ) : (
                    onOpenMatrix && (
                      <button
                        id="btn-failure-open-matrix"
                        type="button"
                        onClick={onOpenMatrix}
                        className="ahbi-btn-primary ahbi-btn-amber inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-500 rounded-lg cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        {diag.actionLabel}
                      </button>
                    )
                  )}
                  {onOpenTroubleshootWizard && (
                    <button
                      id="btn-failure-open-wizard"
                      type="button"
                      onClick={onOpenTroubleshootWizard}
                      className="ahbi-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg cursor-pointer shadow-sm"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      {tx('단계별 해결 마법사 열기', 'Open Step-by-Step Troubleshoot Wizard')}
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/60 overflow-hidden">
        {(() => {
          const disconnectedMounts = mounts.filter((m) => m.status === 'disconnected');
          const planByDrive = new Map(
            offlineRecoveryPlans.map((p) => [p.driveLetter.toUpperCase(), p])
          );
          const readyRecoveryCount = disconnectedMounts.filter(
            (m) => planByDrive.get(m.driveLetter.toUpperCase())?.readiness === 'ready'
          ).length;

          return (
            <>
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {tx('연결된 네트워크 드라이브', 'Connected Network Drives')} ({mounts.length})
                  </h3>
                  {disconnectedMounts.length > 0 ? (
                    <span className="tabular-data text-xs font-medium text-amber-700 dark:text-amber-300">
                      · {tx(`오프라인 ${disconnectedMounts.length}건`, `${disconnectedMounts.length} offline`)}
                      {readyRecoveryCount > 0
                        ? tx(` · 즉시 복구 가능 ${readyRecoveryCount}건`, ` · ${readyRecoveryCount} ready to reconnect`)
                        : ''}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {tx('연결 완료 즉시 Windows 탐색기에서 바로 사용할 수 있습니다', 'Available immediately in Windows Explorer once mounted')}
                    </span>
                  )}
                </div>

                {disconnectedMounts.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onRecoverAllOfflineDrives && readyRecoveryCount > 0 && (
                      <button
                        id="btn-recover-all-offline"
                        type="button"
                        onClick={() => void onRecoverAllOfflineDrives()}
                        disabled={isRecoveringDrives || isConnecting}
                        aria-busy={isRecoveringDrives && !recoveringDriveLetter}
                        className={`ahbi-btn-primary px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${isRecoveringDrives && !recoveringDriveLetter ? 'ahbi-btn-busy ahbi-btn-busy-wave' : ''}`}
                      >
                        {isRecoveringDrives && !recoveringDriveLetter ? (
                          <span className="ahbi-btn-spinner ahbi-btn-spinner-sm" aria-hidden="true" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        {tx(
                          `끊긴 드라이브 일괄 복구 (${readyRecoveryCount})`,
                          `Reconnect All Offline (${readyRecoveryCount})`
                        )}
                      </button>
                    )}
                    {onCleanAllOfflineDrives && (
                      <button
                        id="btn-clean-offline-drives"
                        type="button"
                        onClick={() => void onCleanAllOfflineDrives()}
                        disabled={isRecoveringDrives || isConnecting}
                        className="ahbi-btn-danger px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                        {tx(
                          `오프라인 정리 (${disconnectedMounts.length})`,
                          `Clean Offline (${disconnectedMounts.length})`
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {mounts.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {tx(
                      '연결된 네트워크 드라이브가 없습니다. 상단에서 메인 PC를 선택하거나 연결 코드를 입력해 연결하세요.',
                      'No network drives connected. Select a host PC or enter a connection code above.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-6">{tx('드라이브', 'Drive')}</th>
                        <th className="py-3 px-4">{tx('네트워크 UNC 경로', 'Network UNC Path')}</th>
                        <th className="py-3 px-4">{tx('인증 모드', 'Auth Mode')}</th>
                        <th className="py-3 px-4">{tx('연결 시각', 'Connected At')}</th>
                        <th className="py-3 px-6 text-right">{tx('작업', 'Actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                      {mounts.map((m) => {
                        const driveKey = m.driveLetter.toUpperCase();
                        const driveIdToken = m.driveLetter.replace(':', '').toUpperCase();
                        const plan = m.status === 'disconnected' ? planByDrive.get(driveKey) : undefined;
                        const isThisRecovering =
                          isRecoveringDrives &&
                          (!recoveringDriveLetter || recoveringDriveLetter.toUpperCase() === driveKey);

                        return (
                          <tr key={m.driveLetter} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-3 px-6 tabular-data font-bold whitespace-nowrap align-top">
                              <span className={m.status === 'connected' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                                {m.driveLetter}
                              </span>
                              {m.status === 'disconnected' && (
                                <span className="ml-2 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                                  {tx('(오프라인)', '(Offline)')}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 tabular-data text-xs text-slate-700 dark:text-slate-300 align-top">
                              <div>{m.uncPath}</div>
                              {plan?.reasonLabel && (
                                <div className="mt-1 font-sans text-[11px] text-amber-700 dark:text-amber-300">
                                  {plan.reasonLabel}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap align-top">
                              {m.authMode === 'guest' ? tx('간편 무비밀번호', 'Passwordless') : tx('보안 계정 (cmdkey)', 'Secure Account (cmdkey)')}
                            </td>
                            <td className="py-3 px-4 tabular-data text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap align-top">
                              {m.mountedAt}
                            </td>
                            <td className="py-3 px-6 text-right whitespace-nowrap align-top">
                              <div className="inline-flex items-center gap-2">
                                {m.status === 'disconnected' && plan?.readiness === 'ready' && onRecoverSingleDrive && (
                                  <button
                                    id={`btn-reconnect-drive-${driveIdToken}`}
                                    type="button"
                                    onClick={() => void onRecoverSingleDrive(m.driveLetter)}
                                    disabled={isRecoveringDrives || isConnecting}
                                    className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 rounded-md inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    {isThisRecovering ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <RefreshCw className="w-3.5 h-3.5" />
                                    )}
                                    {tx('재연결', 'Reconnect')}
                                  </button>
                                )}
                                {m.status === 'disconnected' && plan?.readiness === 'needs_password' && onFillDriveForPassword && (
                                  <button
                                    id={`btn-fill-drive-pass-${driveIdToken}`}
                                    type="button"
                                    onClick={() => onFillDriveForPassword(plan)}
                                    disabled={isRecoveringDrives || isConnecting}
                                    className="px-2.5 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-md inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <KeyRound className="w-3.5 h-3.5" />
                                    {tx('암호 입력', 'Enter Password')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void onOpenDrive(`${m.driveLetter}\\`)}
                                  className="px-3 py-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  {tx('탐색기 열기', 'Open Explorer')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void onUnmount(m.driveLetter)}
                                  disabled={isRecoveringDrives}
                                  className="px-2.5 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 rounded-md inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Unplug className="w-3.5 h-3.5" />
                                  {tx('연결 해제', 'Disconnect')}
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
            </>
          );
        })()}
      </section>
    </div>
  );
};
