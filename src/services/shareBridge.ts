import {
  AuthMode,
  HostConfig,
  ActiveShare,
  ClientTargetConfig,
  DiscoveredPeer,
  MountedDrive,
  PipelineStep,
  LocalNetworkInfo,
  DiagnosticCheck,
  PingHostResult,
  PortableShareDocument,
  PortableHostShareEntry,
  PortableStorageStatus,
  PortableLoadResult,
  PortableSaveResult,
  PortableEncryptedCredentials,
  OsNetworkPolicyStatus,
  HostPolicySnapshot,
  PendingHostPolicyTask,
  PolicyApplyResult,
  AutoAlignBatchResult,
  PolicyPatchMode,
  RebootJudgment,
  WindowsNetworkEra,
  LegacyRollbackSnapshot,
  LegacyScriptBundle,
  LocationClientTargetEntry,
  LocationHostPreset,
  LocationProfileFile,
  LocationProfileSummary,
  LocationBatchApplyResult,
  LocationBatchApplyItemResult,
  LocationPreflightItemResult,
  LocationPreflightItemStatus,
  LocationPreflightReport,
  LocationPreflightSubCheck,
  ExpertRegistryFetchResult,
  RawSecurityRegistrySnapshot,
  ShareAuthProbeResult,
  ShareAuthProbeVerdict,
  SmartAuthAction,
  SmartAuthConfidence,
  SmartAuthDetectionResult,
  SmartAuthTargetInput,
  TroubleshootTicket,
  TroubleshootStepResolvedSource,
  TroubleshootSyncSummary,
  AppLogStatusInfo,
  BackupTriggerType,
  BackupSnapshotSummary,
  BackupStoreStatus,
  CreateBackupResult,
  RestoreBackupResult,
  AppLocale,
  AppLocaleInfo,
  DriveRecoveryReadiness,
  OfflineDriveRecoveryPlan,
  RemoteShareListResult,
  PeerAccountGrant,
  ShareAccessScope,
} from '@/types/share';
import { formatLocaleTime, tx } from '@/i18n/localeState';
import {
  decodeConnectionCode,
  encodeConnectionCode,
  isValidIpv4Address,
  resolveClientAccountCredentials,
  validateAccountUsername,
  validateFolderPath,
  validateIsolatedFolderPath,
  validateShareName,
  validateTargetHost,
} from '@/utils/connectionCode';
import { APP_VERSION } from '@/version';
import {
  buildHostStepScripts,
  buildClientStepScripts,
  buildRemovePeerUsersScript,
  buildRestoreFolderInheritanceScript,
  buildRollbackScript,
  buildNetworkDiagnosticScript,
  buildLiveStateScript,
  buildOsNetworkPolicyInspectScript,
  buildOsCompatibilityPatchScript,
  buildHostGuestUnlockPsScript,
  buildHostEmptyPasswordBlockPsScript,
  buildRawSecurityRegistryScript,
  buildLocationPreflightScript,
  buildShareAuthProbeScript,
  buildListRemoteSharesScript,
} from '@/services/powershellEngine';
import {
  BuildTroubleshootTicketInput,
  buildTroubleshootTicketDraft,
  getSatisfiedPolicyModesFromStatus,
  reconcileTroubleshootTicketsWithLocalState,
  upsertTroubleshootTicketList,
} from '@/services/troubleshootPlaybook';
import {
  classifyOsEra,
  combineRebootJudgments,
  computeCompatibilityScoreAndIssues,
  deriveRawRegistrySnapshotFromHostSnap,
  deriveRawRegistrySnapshotFromStatus,
  evaluateRebootJudgment,
  formatSnapshotTimestamp,
  getPolicyPatchLabel,
  rawRegistryRecordToSnapshot,
  RawRegistryMapInput,
  toHostPolicySnapshot,
} from '@/services/networkEvolution';

declare global {
  interface Window {
    ahbiShareElectron?: {
      isElectron: boolean;
      isTauri?: boolean;
      runPowerShell: (script: string) => Promise<{ success: boolean; output: string; error: string }>;
      selectFolder: () => Promise<{ canceled: boolean; path: string }>;
      openPath: (targetPath: string) => Promise<{ success: boolean; error: string }>;
      createNetworkShortcut?: (payload: {
        targetHost: string;
        shareName?: string;
        hostName?: string;
      }) => Promise<{
        success: boolean;
        unsupported?: boolean;
        shortcutPath?: string;
        fileName?: string;
        uncTarget?: string;
        desktopDir?: string;
        message?: string;
        error?: string;
      }>;
      getLocalNetworkInfo: () => Promise<{
        hostname: string;
        primaryIp: string;
        adapterName: string;
        subnetPrefix: string;
        isAdmin?: boolean;
        osProductName?: string;
        osDisplayVersion?: string;
        osBuild?: number;
        osEra?: WindowsNetworkEra;
      }>;
      scanLanPeers: (subnetPrefix?: string) => Promise<{ success: boolean; peers: DiscoveredPeer[]; subnetPrefix: string }>;
      pingHost?: (target: string) => Promise<PingHostResult>;
      getPortableStatus?: () => Promise<PortableStorageStatus>;
      loadPortableData?: () => Promise<PortableLoadResult>;
      savePortableData?: (document: PortableShareDocument) => Promise<PortableSaveResult>;
      appendAppLog?: (entry: {
        role: string;
        summary: string;
        status: 'success' | 'error' | 'info' | 'warn';
        detail?: string;
        hostName?: string;
      }) => Promise<{ success: boolean; directory: string; fileName?: string; filePath: string; error?: string }>;
      getAppLogInfo?: (options?: { limit?: number }) => Promise<AppLogStatusInfo>;
      listDataBackups?: () => Promise<BackupStoreStatus>;
      createDataBackup?: (options?: {
        trigger?: BackupTriggerType;
        reason?: string;
        hostName?: string;
        allowDuplicate?: boolean;
      }) => Promise<CreateBackupResult>;
      restoreDataBackup?: (payload: {
        backupId: string;
        hostName?: string;
        skipSafetyBackup?: boolean;
      }) => Promise<RestoreBackupResult>;
      deleteDataBackup?: (payload: { backupId: string }) => Promise<{
        success: boolean;
        deletedBackupId?: string;
        writeProtected?: boolean;
        error?: string;
      }>;
      openBackupFolder?: () => Promise<{
        success: boolean;
        directory: string;
        message: string;
      }>;
      openLicenseFolder?: () => Promise<{
        success: boolean;
        directory: string;
        filesFound: string[];
        message: string;
      }>;
      triggerSystemReboot?: () => Promise<{ success: boolean; message: string }>;
      saveLegacyScripts?: (payload: {
        folderName: string;
        files: Array<{ name: string; content: string }>;
      }) => Promise<{ success: boolean; directory: string; savedFiles: string[]; message: string }>;
      listLocationProfiles?: () => Promise<{
        success: boolean;
        directory: string;
        writable: boolean;
        profiles: LocationProfileSummary[];
      }>;
      saveLocationProfile?: (profile: LocationProfileFile) => Promise<{
        success: boolean;
        profile?: LocationProfileFile;
        summary?: LocationProfileSummary;
        filePath?: string;
        error?: string;
      }>;
      loadLocationProfile?: (profileId: string) => Promise<{
        success: boolean;
        profile?: LocationProfileFile;
        filePath?: string;
        error?: string;
      }>;
      deleteLocationProfile?: (profileId: string) => Promise<{
        success: boolean;
        error?: string;
      }>;
      exportLocationProfileFile?: (profile: LocationProfileFile) => Promise<{
        success: boolean;
        canceled?: boolean;
        filePath?: string;
        message: string;
      }>;
      importLocationProfileFile?: (payload?: { saveToCatalog?: boolean }) => Promise<{
        success: boolean;
        canceled?: boolean;
        profile?: LocationProfileFile;
        filePath?: string;
        savedToCatalog?: boolean;
        message: string;
      }>;
      checkGitHubUpdates?: () => Promise<{
        ok: boolean;
        release?: {
          tagName: string;
          name: string;
          body: string;
          htmlUrl: string;
          publishedAt: string;
          assets?: Array<{ name: string; browserDownloadUrl: string; size: number }>;
        };
        error?: string;
      }>;
      openExternalUrl?: (url: string) => Promise<{ success: boolean; error?: string }>;
      getUpdateRuntimeInfo?: () => Promise<{
        isPackaged: boolean;
        isPortable: boolean;
        canSelfReplace: boolean;
        edition: 'standard' | 'lite' | 'win7';
        currentVersion: string;
        portableExePath: string;
        portableDir: string;
        currentExeName: string;
        reason?: string;
      }>;
      installPortableUpdate?: (payload: {
        downloadUrl: string;
        assetName: string;
        expectedSize?: number;
      }) => Promise<{
        success: boolean;
        cancelled?: boolean;
        oldExePath?: string;
        targetExePath?: string;
        error?: string;
      }>;
      cancelPortableUpdate?: () => Promise<{ success: boolean; cancelled: boolean }>;
      onUpdateProgress?: (
        callback: (progress: {
          phase: 'downloading' | 'verifying' | 'replacing' | 'error' | 'cancelled';
          percent: number;
          downloadedBytes: number;
          totalBytes: number;
          message: string;
        }) => void
      ) => () => void;
      getAppLocaleInfo?: () => Promise<AppLocaleInfo>;
      setAppLocale?: (locale: AppLocale) => Promise<{ success: boolean; currentLocale: AppLocale }>;
    };
  }
}

const STORAGE_SHARES_KEY = 'ahbishare_oneclick_shares_v1';
const STORAGE_MOUNTS_KEY = 'ahbishare_oneclick_mounts_v1';
const STORAGE_PORTABLE_SIM_KEY = 'ahbishare_portable_json_sim_v1';
const STORAGE_LEGACY_ROLLBACK_KEY = 'ahbishare_legacy_rollback_snapshot_v1';
const STORAGE_LOCATIONS_SIM_KEY = 'ahbishare_location_profiles_sim_v1';
const STORAGE_BACKUPS_SIM_KEY = 'ahbishare_data_backups_sim_v1';
const PORTABLE_FILE_NAME = 'AhBiShare_OneClick.portable.json';
const BACKUP_MAX_SNAPSHOTS = 20;

// Simulated Windows 11 24H2 baseline policy state used only in browser preview mode
let webSimPolicyBase: Omit<OsNetworkPolicyStatus, 'compatibilityScore' | 'detectedIssues' | 'checkedAt'> = {
  osProductName: 'Windows 11 Pro',
  osDisplayVersion: '24H2',
  osBuild: 26100,
  osEra: 'win11_24h2',
  osEditionId: 'Professional',
  osUbr: 2608,
  recentHotfixIds: ['KB5046617', 'KB5044284'],
  localAccountTokenFilterEnabled: false,
  smb1ClientFeatureState: 'Disabled',
  msaPinOnlyRisk: false,
  networkProfile: 'Private',
  smb1Enabled: false,
  smbServerSigningRequired: true,
  smbClientSigningRequired: true,
  allowInsecureGuestAuth: false,
  enableInsecureGuestLogons: false,
  guestNetworkLogonDenied: true,
  limitBlankPasswordUse: true,
  restrictNullSessAccess: true,
  restrictAnonymous: false,
  everyoneIncludesAnonymous: false,
  guestAccountEnabled: false,
  firewall445Allowed: true,
  ahbiFirewallRulePresent: false,
  lmCompatibilityLevel: 3,
  ntlmRestrictOutbound: 0,
  netbiosEnabled: true,
  smbEncryptData: false,
  smbRejectUnencryptedAccess: false,
  smb2Enabled: true,
  smb1ServerEnabled: false,
  lanmanServerRunning: true,
  lanmanWorkstationRunning: true,
  fdResPubRunning: true,
  rpcAuthnLevelPrivacyDisabled: false,
  rpcUseNamedPipeProtocol: false,
  rpcProtocols: null,
  pointAndPrintRelaxed: false,
  printSpoolerRunning: true,
  pendingRebootFlag: false,
  forceGuest: false,
  minimumPasswordLength: 0,
  smbBlockNtlm: false,
  smbRequireEncryption: false,
  machineSidPrefix: 'S-1-5-21-19840211-31048211-9401284',
  duplicateSidEvent6167Detected: false,
  kirOverride1517186191: null,
};

// Runtime in-memory credential cache so passwords decrypted from USB or entered on Host PC
// are immediately available for 1-click auto-fill without persisting plaintext passwords to disk.
const runtimeSharePasswordCache = new Map<string, string>();
const runtimeLocationHostPasswordCache = new Map<string, string>();
const runtimeLocationTargetPasswordCache = new Map<string, string>();
let latestPortableDoc: PortableShareDocument = { schemaVersion: 1, updatedAt: '', shares: [] };
let latestPortableStatus: PortableStorageStatus = {
  supported: true,
  mode: 'web-preview',
  directory: 'Web Preview Storage',
  fileName: PORTABLE_FILE_NAME,
  filePath: PORTABLE_FILE_NAME,
  writable: true,
  hasExistingFile: false,
};

function cacheKeyForShare(hostName: string, shareName: string): string {
  return `${hostName.trim().toLowerCase()}::${shareName.trim().toLowerCase()}`;
}

function setCachedPassword(hostName: string, shareName: string, password?: string): void {
  if (!password) return;
  runtimeSharePasswordCache.set(cacheKeyForShare(hostName, shareName), password);
}

function getCachedPassword(hostName: string, shareName: string): string | undefined {
  return runtimeSharePasswordCache.get(cacheKeyForShare(hostName, shareName));
}

function setCachedPeerPassword(hostName: string, shareName: string, peerUsername: string, password?: string): void {
  if (!password || !peerUsername.trim()) return;
  runtimeSharePasswordCache.set(cacheKeyForShare(hostName, `${shareName}::${peerUsername.trim()}`), password);
}

function getCachedPeerPassword(hostName: string, shareName: string, peerUsername: string): string | undefined {
  if (!peerUsername.trim()) return undefined;
  return runtimeSharePasswordCache.get(cacheKeyForShare(hostName, `${shareName}::${peerUsername.trim()}`));
}

function syncPasswordCacheFromPortable(doc: PortableShareDocument, fallbackHost = ''): void {
  if (!doc || !Array.isArray(doc.shares)) return;
  for (const entry of doc.shares) {
    const hostKey = entry.sourceHostName || fallbackHost;
    if (entry.password) {
      setCachedPassword(hostKey, entry.shareName, entry.password);
    }
    if (Array.isArray(entry.allowedPeers)) {
      for (const peer of entry.allowedPeers) {
        if (peer.password && peer.username) {
          setCachedPeerPassword(hostKey, entry.shareName, peer.username, peer.password);
        }
      }
    }
  }
}

const SMART_AUTH_CACHE_TTL_MS = 20_000;
const smartAuthProbeCache = new Map<string, { result: ShareAuthProbeResult; cachedAt: number }>();
const inFlightSmartProbeMap = new Map<string, Promise<ShareAuthProbeResult>>();
const suppressedSmartAuthKeys = new Set<string>();
const SMART_CACHEABLE_VERDICTS = new Set<ShareAuthProbeVerdict>([
  'guest_allowed',
  'account_required',
  'client_guest_blocked',
  'host_guest_denied',
  'share_not_found',
  'smb_protocol_mismatch',
  'existing_session_conflict',
]);

function parseSmartAuthTarget(input: {
  uncPath?: string;
  targetHost?: string;
  shareName?: string;
}): { host: string; share: string } {
  const tryUnc = (raw?: string): { host: string; share: string } | null => {
    const trimmed = String(raw || '')
      .trim()
      .replace(/\//g, '\\')
      .replace(/\\+$/, '');
    const m = trimmed.match(/^\\\\([^\\]+)\\([^\\]+)/);
    if (m) {
      return { host: m[1].trim(), share: m[2].trim() };
    }
    return null;
  };

  let host = String(input.targetHost || '').trim();
  let share = String(input.shareName || '').trim();

  if (host.startsWith('\\\\') || host.startsWith('//')) {
    const parsedFromHost = tryUnc(host);
    if (parsedFromHost) {
      host = parsedFromHost.host;
      if (!share) share = parsedFromHost.share;
    }
  }

  if ((!host || !share) && input.uncPath) {
    const parsedFromUnc = tryUnc(input.uncPath);
    if (parsedFromUnc) {
      if (!host) host = parsedFromUnc.host;
      if (!share) share = parsedFromUnc.share;
    }
  }

  return { host, share };
}

function collectHostCandidatesForSmartAuth(
  targetHost: string,
  peers: DiscoveredPeer[] = []
): string[] {
  const norm = (val?: string) => String(val || '').trim().toLowerCase();
  const targetNorm = norm(targetHost);
  const matchedPeer = targetNorm
    ? peers.find((p) => norm(p.ipAddress) === targetNorm || norm(p.hostName) === targetNorm)
    : undefined;
  return Array.from(
    new Set(
      [targetHost, matchedPeer?.hostName, matchedPeer?.ipAddress]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    )
  );
}

function resolveKnownSmartAuthHint(
  host: string,
  share: string,
  input: Pick<
    SmartAuthTargetInput,
    | 'peers'
    | 'savedLocationTargets'
    | 'locationSavedShares'
    | 'locationHostPreset'
    | 'portableShares'
    | 'activeShares'
  >
): {
  hintAuthMode: AuthMode | null;
  hintSource: string;
  username?: string;
  password?: string;
  credentialSource?: string;
} {
  const hostCandidates = collectHostCandidatesForSmartAuth(host, input.peers);
  const resolvedCreds = resolveClientAccountCredentials({
    targetHost: host,
    hostCandidates,
    shareName: share,
    requireAccountOnly: true,
    savedLocationTargets: input.savedLocationTargets,
    locationSavedShares: input.locationSavedShares,
    locationHostPreset: input.locationHostPreset,
    portableShares: input.portableShares,
    activeShares: input.activeShares,
  });

  let password = resolvedCreds?.password || '';
  let username = resolvedCreds?.username || '';
  let credentialSource = resolvedCreds?.source || '';

  if (!password) {
    for (const candidate of hostCandidates) {
      const cached = getCachedPassword(candidate, share);
      if (cached) {
        password = cached;
        if (!credentialSource) credentialSource = 'runtime_cache';
        break;
      }
    }
  }

  const norm = (v?: string) => String(v || '').trim().toLowerCase();
  const hostSet = new Set(hostCandidates.map(norm));
  const shareLower = norm(share);

  // Check peer shareCode or peer authModeHint
  if (input.peers?.length) {
    const matchedPeer = input.peers.find(
      (p) => hostSet.has(norm(p.ipAddress)) || hostSet.has(norm(p.hostName))
    );
    const exactShareCode = matchedPeer?.shareCodes?.[share];
    if (exactShareCode) {
      const decoded = decodeConnectionCode(exactShareCode);
      if (decoded) {
        return {
          hintAuthMode: decoded.authMode,
          hintSource: tx('탐색된 피어 연결 코드', 'Discovered peer connection code'),
          username: username || decoded.username,
          password: password || decoded.password,
          credentialSource: credentialSource || 'peer_code',
        };
      }
    }
    if (matchedPeer?.authModeHint === 'account' || matchedPeer?.authModeHint === 'guest') {
      return {
        hintAuthMode: matchedPeer.authModeHint,
        hintSource: tx('LAN 피어 탐색 이력', 'LAN peer discovery history'),
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(credentialSource ? { credentialSource } : {}),
      };
    }
  }

  // Check saved location targets or active shares
  const savedTarget = (input.savedLocationTargets || []).find(
    (t) => hostSet.has(norm(t.targetHost)) && norm(t.shareName) === shareLower
  );
  if (savedTarget) {
    return {
      hintAuthMode: savedTarget.authMode,
      hintSource: tx('저장된 사용장소 연결 대상', 'Saved location connection target'),
      username: username || savedTarget.username,
      password: password || savedTarget.password,
      credentialSource: credentialSource || 'location_target',
    };
  }

  const knownShare = [...(input.locationSavedShares || []), ...(input.portableShares || []), ...(input.activeShares || [])].find(
    (s) =>
      norm(s.shareName) === shareLower &&
      (hostSet.has(norm(s.sourceIp)) || hostSet.has(norm(s.sourceHostName)))
  );
  if (knownShare) {
    return {
      hintAuthMode: knownShare.authMode,
      hintSource: tx('저장된 호스트 공유 메타데이터', 'Saved host share metadata'),
      username: username || knownShare.username,
      password: password || ('restoredPassword' in knownShare ? knownShare.restoredPassword : undefined),
      credentialSource: credentialSource || 'saved_share',
    };
  }

  return {
    hintAuthMode: null,
    hintSource: '',
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    ...(credentialSource ? { credentialSource } : {}),
  };
}

function getDefaultMockPeers(): DiscoveredPeer[] {
  const justNow = tx('방금 전', 'Just now');
  return [
    {
      hostName: 'OFFICE-MAIN-01',
      ipAddress: '192.168.0.10',
      latencyMs: 2,
      smbPortOpen: true,
      availableShares: ['WorkDocs', 'MediaPool'],
      authModeHint: 'guest',
      lastSeen: justNow,
    },
    {
      hostName: 'DESIGN-WS-04',
      ipAddress: '192.168.0.24',
      latencyMs: 4,
      smbPortOpen: true,
      availableShares: ['RenderOutput'],
      authModeHint: 'account',
      lastSeen: justNow,
    },
    {
      hostName: 'OFFICE-NAS',
      ipAddress: '192.168.0.50',
      latencyMs: 3,
      smbPortOpen: true,
      availableShares: ['Public', 'Backup'],
      authModeHint: 'account',
      lastSeen: justNow,
    },
  ];
}

function readStore<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function parseLastJsonObject<T>(raw: string): T | null {
  const trimmed = raw.trim().replace(/^\uFEFF/, '');
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const lines = trimmed.split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line.startsWith('{') && line.endsWith('}')) {
        try {
          return JSON.parse(line) as T;
        } catch {}
      }
    }
    const lastEnd = trimmed.lastIndexOf('}');
    if (lastEnd > 0) {
      let pos = trimmed.indexOf('{');
      while (pos !== -1 && pos < lastEnd) {
        try {
          return JSON.parse(trimmed.slice(pos, lastEnd + 1)) as T;
        } catch {
          pos = trimmed.indexOf('{', pos + 1);
        }
      }
    }
    return null;
  }
}

function resolveScopeAndStrict(
  rawScope?: ShareAccessScope,
  strictSingleUser?: boolean
): { accessScope?: ShareAccessScope; strictSingleUser?: boolean } {
  const accessScope: ShareAccessScope | undefined =
    rawScope === 'single_peer' || rawScope === 'multi_peer' || rawScope === 'standard'
      ? rawScope
      : strictSingleUser === true
        ? 'single_peer'
        : undefined;
  const strict =
    accessScope === 'single_peer'
      ? true
      : accessScope === 'multi_peer' || accessScope === 'standard'
        ? false
        : typeof strictSingleUser === 'boolean'
          ? strictSingleUser
          : undefined;
  return { accessScope, strictSingleUser: strict };
}

function stripPasswordFromCode(
  rawCode: string,
  share: Pick<ActiveShare, 'shareName' | 'authMode' | 'username' | 'createdAt' | 'accessScope' | 'strictSingleUser' | 'intendedClientHost'> & {
    hostName?: string;
    ip?: string;
  }
): string {
  const decoded = decodeConnectionCode(rawCode);
  const { accessScope, strictSingleUser } = resolveScopeAndStrict(
    share.accessScope || decoded?.accessScope,
    typeof share.strictSingleUser === 'boolean' ? share.strictSingleUser : decoded?.strictSingleUser
  );
  const intendedClientHost = (share.intendedClientHost || decoded?.intendedClientHost || '').trim() || undefined;
  return encodeConnectionCode({
    v: decoded?.v || 1,
    hostName: decoded?.hostName || share.hostName || '',
    ip: decoded?.ip || share.ip || '',
    shareName: share.shareName,
    authMode: share.authMode,
    username: share.authMode === 'account' ? (share.username || decoded?.username) : undefined,
    createdAt: decoded?.createdAt || share.createdAt || new Date().toISOString(),
    ...(accessScope ? { accessScope } : {}),
    ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
    ...(intendedClientHost ? { intendedClientHost } : {}),
  });
}

function rehydrateCodeWithPassword(
  entry: Pick<
    PortableHostShareEntry,
    'sourceHostName' | 'sourceIp' | 'shareName' | 'authMode' | 'username' | 'createdAt' | 'connectionCode' | 'accessScope' | 'strictSingleUser' | 'intendedClientHost'
  >,
  password?: string
): string {
  const decoded = decodeConnectionCode(entry.connectionCode);
  const { accessScope, strictSingleUser } = resolveScopeAndStrict(
    entry.accessScope || decoded?.accessScope,
    typeof entry.strictSingleUser === 'boolean' ? entry.strictSingleUser : decoded?.strictSingleUser
  );
  const intendedClientHost = (entry.intendedClientHost || decoded?.intendedClientHost || '').trim() || undefined;
  return encodeConnectionCode({
    v: decoded?.v || 1,
    hostName: decoded?.hostName || entry.sourceHostName,
    ip: decoded?.ip || entry.sourceIp,
    shareName: entry.shareName,
    authMode: entry.authMode,
    username: entry.authMode === 'account' ? (entry.username || decoded?.username) : undefined,
    password: entry.authMode === 'account' ? (password || decoded?.password) : undefined,
    createdAt: decoded?.createdAt || entry.createdAt || new Date().toISOString(),
    ...(accessScope ? { accessScope } : {}),
    ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
    ...(intendedClientHost ? { intendedClientHost } : {}),
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const WEB_SIM_SECRET_BYTES = new Uint8Array([
  0x41, 0x68, 0x42, 0x69, 0x53, 0x68, 0x61, 0x72,
  0x65, 0x55, 0x53, 0x42, 0x53, 0x69, 0x6d, 0x4b,
  0x65, 0x79, 0x32, 0x30, 0x32, 0x36, 0x2d, 0x41,
  0x45, 0x53, 0x47, 0x43, 0x4d, 0x32, 0x35, 0x36,
]);

async function getWebSimAesKey(): Promise<CryptoKey | null> {
  try {
    if (typeof window === 'undefined' || !window.crypto?.subtle) return null;
    return await window.crypto.subtle.importKey('raw', WEB_SIM_SECRET_BYTES, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  } catch {
    return null;
  }
}

async function encryptWebSimCredentials(username: string, password: string): Promise<PortableEncryptedCredentials | undefined> {
  const key = await getWebSimAesKey();
  if (!key) return undefined;
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const plainBytes = new TextEncoder().encode(JSON.stringify({ username, password }));
  const cipherBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  const allBytes = new Uint8Array(cipherBuf);
  const ciphertext = allBytes.slice(0, Math.max(0, allBytes.length - 16));
  const tag = allBytes.slice(Math.max(0, allBytes.length - 16));
  return {
    encVersion: 1,
    iv: bytesToBase64(iv),
    tag: bytesToBase64(tag),
    ciphertext: bytesToBase64(ciphertext),
  };
}

async function decryptWebSimCredentials(enc?: PortableEncryptedCredentials): Promise<{ ok: boolean; username: string; password: string }> {
  if (!enc || enc.encVersion !== 1 || !enc.iv || !enc.tag || !enc.ciphertext) {
    return { ok: false, username: '', password: '' };
  }
  const key = await getWebSimAesKey();
  if (!key) return { ok: false, username: '', password: '' };
  try {
    const iv = base64ToBytes(enc.iv);
    const ct = base64ToBytes(enc.ciphertext);
    const tag = base64ToBytes(enc.tag);
    const combined = new Uint8Array(ct.length + tag.length);
    combined.set(ct, 0);
    combined.set(tag, ct.length);
    const ivBuf = new ArrayBuffer(iv.byteLength);
    new Uint8Array(ivBuf).set(iv);
    const combinedBuf = new ArrayBuffer(combined.byteLength);
    new Uint8Array(combinedBuf).set(combined);
    const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBuf }, key, combinedBuf);
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as { username?: string; password?: string };
    return {
      ok: true,
      username: parsed.username ? String(parsed.username) : '',
      password: parsed.password ? String(parsed.password) : '',
    };
  } catch {
    return { ok: false, username: '', password: '' };
  }
}

async function prepareWebAllowedPeersForDisk(
  rawPeers: PeerAccountGrant[] | undefined,
  shareContext: {
    sourceHostName: string;
    sourceIp: string;
    shareName: string;
    createdAt: string;
    authMode: AuthMode;
    accessScope?: ShareAccessScope;
    strictSingleUser?: boolean;
    intendedClientHost?: string;
  }
): Promise<{ diskPeers?: PeerAccountGrant[]; runtimePeers?: PeerAccountGrant[] }> {
  if (shareContext.authMode !== 'account' || !Array.isArray(rawPeers) || rawPeers.length === 0) return {};
  const diskPeers: PeerAccountGrant[] = [];
  const runtimePeers: PeerAccountGrant[] = [];
  for (let i = 0; i < rawPeers.length; i += 1) {
    const p = rawPeers[i];
    const pDecoded = p.connectionCode ? decodeConnectionCode(p.connectionCode) : null;
    const pUser = String(p.username || pDecoded?.username || '').trim();
    if (!pUser) continue;
    let pPass = shareContext.authMode === 'account' ? String(p.password || pDecoded?.password || '') : '';
    let pEnc = shareContext.authMode === 'account' ? p.encryptedCredentials : undefined;
    if (shareContext.authMode === 'account' && !pPass && pEnc) {
      const dec = await decryptWebSimCredentials(pEnc);
      if (dec.ok) pPass = dec.password;
    }
    if (shareContext.authMode === 'account' && !pPass && shareContext.sourceHostName) {
      pPass = getCachedPeerPassword(shareContext.sourceHostName, shareContext.shareName, pUser) || '';
    }
    if (shareContext.authMode === 'account' && pPass) {
      pEnc = (await encryptWebSimCredentials(pUser, pPass)) || pEnc;
    } else if (shareContext.authMode !== 'account') {
      pEnc = undefined;
    }
    const pIntended = String(p.intendedClientHost || pDecoded?.intendedClientHost || '').trim() || undefined;
    const hasEndpoint = Boolean(p.connectionCode || shareContext.sourceHostName || shareContext.sourceIp);
    const sanitizedCode = hasEndpoint
      ? stripPasswordFromCode(p.connectionCode || '', {
          shareName: shareContext.shareName,
          authMode: shareContext.authMode,
          username: pUser,
          createdAt: p.createdAt || shareContext.createdAt,
          hostName: shareContext.sourceHostName,
          ip: shareContext.sourceIp,
          accessScope: shareContext.accessScope,
          strictSingleUser: shareContext.strictSingleUser,
          intendedClientHost: pIntended || shareContext.intendedClientHost,
        })
      : undefined;
    const fullCode = hasEndpoint
      ? rehydrateCodeWithPassword(
          {
            sourceHostName: shareContext.sourceHostName,
            sourceIp: shareContext.sourceIp,
            shareName: shareContext.shareName,
            authMode: shareContext.authMode,
            username: pUser,
            createdAt: p.createdAt || shareContext.createdAt,
            connectionCode: p.connectionCode || '',
            accessScope: shareContext.accessScope,
            strictSingleUser: shareContext.strictSingleUser,
            intendedClientHost: pIntended || shareContext.intendedClientHost,
          },
          pPass || undefined
        )
      : undefined;
    diskPeers.push({
      id: p.id || `peer-${i + 1}`,
      username: pUser,
      permission: p.permission === 'read' ? 'read' : 'full',
      ...(pIntended ? { intendedClientHost: pIntended } : {}),
      ...(p.createdAt ? { createdAt: p.createdAt } : {}),
      ...(pEnc ? { encryptedCredentials: pEnc } : {}),
      ...(sanitizedCode ? { connectionCode: sanitizedCode } : {}),
    });
    runtimePeers.push({
      id: p.id || `peer-${i + 1}`,
      username: pUser,
      ...(pPass ? { password: pPass } : {}),
      permission: p.permission === 'read' ? 'read' : 'full',
      ...(pIntended ? { intendedClientHost: pIntended } : {}),
      ...(p.createdAt ? { createdAt: p.createdAt } : {}),
      ...(pEnc ? { encryptedCredentials: pEnc } : {}),
      ...(fullCode ? { connectionCode: fullCode } : {}),
    });
  }
  return {
    diskPeers: diskPeers.length > 0 ? diskPeers : undefined,
    runtimePeers: runtimePeers.length > 0 ? runtimePeers : undefined,
  };
}

async function hydrateWebAllowedPeers(
  rawPeers: PeerAccountGrant[] | undefined,
  shareContext: {
    sourceHostName: string;
    sourceIp: string;
    shareName: string;
    createdAt: string;
    authMode: AuthMode;
    accessScope?: ShareAccessScope;
    strictSingleUser?: boolean;
    intendedClientHost?: string;
  }
): Promise<PeerAccountGrant[] | undefined> {
  if (shareContext.authMode !== 'account' || !Array.isArray(rawPeers) || rawPeers.length === 0) return undefined;
  const out: PeerAccountGrant[] = [];
  for (let i = 0; i < rawPeers.length; i += 1) {
    const raw = rawPeers[i];
    let pUser = raw.username || '';
    let pPass = shareContext.authMode === 'account' ? raw.password || '' : '';
    let pDecFailed = false;
    if (shareContext.authMode === 'account' && !pPass && raw.encryptedCredentials) {
      const dec = await decryptWebSimCredentials(raw.encryptedCredentials);
      if (dec.ok) {
        pUser = pUser || dec.username;
        pPass = dec.password;
      } else {
        pDecFailed = true;
      }
    }
    const pIntended = (raw.intendedClientHost || '').trim() || undefined;
    const hasEndpoint = Boolean(raw.connectionCode || shareContext.sourceHostName || shareContext.sourceIp);
    const rehydratedCode = hasEndpoint
      ? rehydrateCodeWithPassword(
          {
            sourceHostName: shareContext.sourceHostName,
            sourceIp: shareContext.sourceIp,
            shareName: shareContext.shareName,
            authMode: shareContext.authMode,
            username: pUser,
            createdAt: raw.createdAt || shareContext.createdAt,
            connectionCode: raw.connectionCode || '',
            accessScope: shareContext.accessScope,
            strictSingleUser: shareContext.strictSingleUser,
            intendedClientHost: pIntended || shareContext.intendedClientHost,
          },
          pPass || undefined
        )
      : undefined;
    out.push({
      id: raw.id || `peer-${i + 1}`,
      username: pUser,
      ...(pPass ? { password: pPass } : {}),
      permission: raw.permission === 'read' ? 'read' : 'full',
      ...(pIntended ? { intendedClientHost: pIntended } : {}),
      ...(raw.createdAt ? { createdAt: raw.createdAt } : {}),
      ...(raw.encryptedCredentials ? { encryptedCredentials: raw.encryptedCredentials } : {}),
      ...(rehydratedCode ? { connectionCode: rehydratedCode } : {}),
      ...(pDecFailed ? { decryptionFailed: true } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

async function loadWebPreviewPortable(): Promise<PortableLoadResult> {
  const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_PORTABLE_SIM_KEY) : null;
  if (!raw) {
    const emptyDoc: PortableShareDocument = { schemaVersion: 1, updatedAt: '', shares: [] };
    return {
      success: true,
      document: emptyDoc,
      status: {
        supported: true,
        mode: 'web-preview',
        directory: tx('웹 프리뷰 시뮬레이션 USB 폴더', 'Web Preview Simulated USB Folder'),
        fileName: PORTABLE_FILE_NAME,
        filePath: PORTABLE_FILE_NAME,
        writable: true,
        hasExistingFile: false,
      },
    };
  }

  try {
    const parsed = JSON.parse(raw) as PortableShareDocument;
    const shares: PortableHostShareEntry[] = [];
    for (const item of Array.isArray(parsed.shares) ? parsed.shares : []) {
      let username = item.username || '';
      let password = item.password || '';
      let decryptionFailed = false;
      if (item.authMode === 'account' && item.encryptedCredentials) {
        const dec = await decryptWebSimCredentials(item.encryptedCredentials);
        if (dec.ok) {
          username = username || dec.username;
          password = dec.password;
        } else {
          decryptionFailed = true;
        }
      }
      const isAccountMode = item.authMode === 'account';
      const { accessScope, strictSingleUser } = isAccountMode
        ? resolveScopeAndStrict(item.accessScope, item.strictSingleUser)
        : { accessScope: undefined, strictSingleUser: undefined };
      const cleanIntendedHost = isAccountMode ? item.intendedClientHost?.trim() || undefined : undefined;
      const allowedPeers = isAccountMode
        ? await hydrateWebAllowedPeers(item.allowedPeers, {
            sourceHostName: item.sourceHostName,
            sourceIp: item.sourceIp,
            shareName: item.shareName,
            createdAt: item.createdAt,
            authMode: item.authMode,
            accessScope,
            strictSingleUser,
            intendedClientHost: cleanIntendedHost,
          })
        : undefined;
      shares.push({
        ...item,
        username: username || undefined,
        password: isAccountMode ? password || undefined : undefined,
        encryptedCredentials: isAccountMode ? item.encryptedCredentials : undefined,
        accessScope,
        strictSingleUser,
        intendedClientHost: cleanIntendedHost,
        allowedPeers,
        decryptionFailed: decryptionFailed || undefined,
        connectionCode: rehydrateCodeWithPassword(
          {
            ...item,
            accessScope,
            strictSingleUser,
            intendedClientHost: cleanIntendedHost,
          },
          isAccountMode ? password : undefined
        ),
      });
    }
    const doc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: parsed.updatedAt || '',
      shares,
      ...(parsed.hostPolicies ? { hostPolicies: parsed.hostPolicies } : {}),
      ...(parsed.pendingHostActions ? { pendingHostActions: parsed.pendingHostActions } : {}),
      ...(Array.isArray(parsed.troubleshootTickets) && parsed.troubleshootTickets.length > 0
        ? { troubleshootTickets: parsed.troubleshootTickets }
        : {}),
      ...(parsed.lastClientTarget ? { lastClientTarget: parsed.lastClientTarget } : {}),
    };
    return {
      success: true,
      document: doc,
      status: {
        supported: true,
        mode: 'web-preview',
        directory: tx('웹 프리뷰 시뮬레이션 USB 폴더', 'Web Preview Simulated USB Folder'),
        fileName: PORTABLE_FILE_NAME,
        filePath: PORTABLE_FILE_NAME,
        writable: true,
        hasExistingFile: true,
        lastSyncedAt: doc.updatedAt || undefined,
      },
    };
  } catch {
    return {
      success: false,
      document: { schemaVersion: 1, updatedAt: '', shares: [] },
      status: {
        supported: true,
        mode: 'web-preview',
        directory: tx('웹 프리뷰 시뮬레이션 USB 폴더', 'Web Preview Simulated USB Folder'),
        fileName: PORTABLE_FILE_NAME,
        filePath: PORTABLE_FILE_NAME,
        writable: true,
        hasExistingFile: false,
        corruptedRecovered: true,
      },
    };
  }
}

async function saveWebPreviewPortable(doc: PortableShareDocument): Promise<PortableSaveResult> {
  const nowIso = doc.updatedAt || new Date().toISOString();
  const diskShares: PortableHostShareEntry[] = [];
  const runtimeShares: PortableHostShareEntry[] = [];

  for (const item of doc.shares) {
    const plainPass = item.password || '';
    const plainUser = item.username || '';
    let enc = item.encryptedCredentials;
    if (item.authMode === 'account' && plainPass) {
      enc = await encryptWebSimCredentials(plainUser, plainPass);
    } else if (item.authMode !== 'account') {
      enc = undefined;
    }
    const { accessScope, strictSingleUser } = resolveScopeAndStrict(item.accessScope, item.strictSingleUser);
    const { diskPeers, runtimePeers } = await prepareWebAllowedPeersForDisk(item.allowedPeers, {
      sourceHostName: item.sourceHostName,
      sourceIp: item.sourceIp,
      shareName: item.shareName,
      createdAt: item.createdAt,
      authMode: item.authMode,
      accessScope,
      strictSingleUser,
      intendedClientHost: item.intendedClientHost,
    });
    const sanitizedCode = stripPasswordFromCode(item.connectionCode, {
      shareName: item.shareName,
      authMode: item.authMode,
      username: plainUser,
      createdAt: item.createdAt,
      hostName: item.sourceHostName,
      ip: item.sourceIp,
      accessScope,
      strictSingleUser,
      intendedClientHost: item.intendedClientHost,
    });
    diskShares.push({
      sourceHostName: item.sourceHostName,
      sourceIp: item.sourceIp,
      shareName: item.shareName,
      folderPath: item.folderPath,
      uncPath: item.uncPath,
      authMode: item.authMode,
      permission: item.permission,
      ...(plainUser ? { username: plainUser } : {}),
      ...(enc ? { encryptedCredentials: enc } : {}),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt || nowIso,
      ...(typeof item.ttlMinutes === 'number' && item.ttlMinutes > 0 ? { ttlMinutes: item.ttlMinutes } : {}),
      ...(item.expiresAt ? { expiresAt: item.expiresAt } : {}),
      ...(typeof item.autoRevokeOnExpiry === 'boolean' ? { autoRevokeOnExpiry: item.autoRevokeOnExpiry } : {}),
      ...(accessScope ? { accessScope } : {}),
      ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
      ...(item.intendedClientHost ? { intendedClientHost: item.intendedClientHost } : {}),
      ...(diskPeers ? { allowedPeers: diskPeers } : {}),
      connectionCode: sanitizedCode,
    });
    runtimeShares.push({
      ...item,
      password: plainPass || undefined,
      ...(enc ? { encryptedCredentials: enc } : {}),
      ...(accessScope ? { accessScope } : {}),
      ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
      ...(runtimePeers ? { allowedPeers: runtimePeers } : {}),
      updatedAt: item.updatedAt || nowIso,
      connectionCode: rehydrateCodeWithPassword(item, plainPass),
    });
  }

  const diskDoc: PortableShareDocument = {
    schemaVersion: 1,
    updatedAt: nowIso,
    shares: diskShares,
    ...(doc.hostPolicies ? { hostPolicies: doc.hostPolicies } : {}),
    ...(doc.pendingHostActions ? { pendingHostActions: doc.pendingHostActions } : {}),
    ...(Array.isArray(doc.troubleshootTickets) && doc.troubleshootTickets.length > 0
      ? { troubleshootTickets: doc.troubleshootTickets }
      : {}),
    ...(doc.lastClientTarget ? { lastClientTarget: doc.lastClientTarget } : {}),
  };
  writeStore(STORAGE_PORTABLE_SIM_KEY, diskDoc);

  const runtimeDoc: PortableShareDocument = {
    schemaVersion: 1,
    updatedAt: nowIso,
    shares: runtimeShares,
    ...(doc.hostPolicies ? { hostPolicies: doc.hostPolicies } : {}),
    ...(doc.pendingHostActions ? { pendingHostActions: doc.pendingHostActions } : {}),
    ...(Array.isArray(doc.troubleshootTickets) && doc.troubleshootTickets.length > 0
      ? { troubleshootTickets: doc.troubleshootTickets }
      : {}),
    ...(doc.lastClientTarget ? { lastClientTarget: doc.lastClientTarget } : {}),
  };
  return {
    success: true,
    document: runtimeDoc,
    status: {
      supported: true,
      mode: 'web-preview',
      directory: tx('웹 프리뷰 시뮬레이션 USB 폴더', 'Web Preview Simulated USB Folder'),
      fileName: PORTABLE_FILE_NAME,
      filePath: PORTABLE_FILE_NAME,
      writable: true,
      hasExistingFile: true,
      lastSyncedAt: nowIso,
    },
  };
}

let webLocationOpChain: Promise<unknown> = Promise.resolve();
function runSerializedWebLocationOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = webLocationOpChain.then(() => fn());
  webLocationOpChain = next.catch(() => undefined);
  return next;
}

/**
 * Merges the current machine's ActiveShare list into an existing portable USB document
 * WITHOUT removing or modifying shares saved by other host PCs.
 */
export function mergeHostSharesIntoPortable(
  existingPortableShares: PortableHostShareEntry[],
  currentHostShares: ActiveShare[],
  netInfo: LocalNetworkInfo
): PortableHostShareEntry[] {
  const hostLower = netInfo.hostname.trim().toLowerCase();
  const preservedRemoteShares = existingPortableShares.filter(
    (entry) => (entry.sourceHostName || '').trim().toLowerCase() !== hostLower
  );
  const prevSameHostMap = new Map<string, PortableHostShareEntry>(
    existingPortableShares
      .filter((entry) => (entry.sourceHostName || '').trim().toLowerCase() === hostLower)
      .map((entry) => [entry.shareName.trim().toLowerCase(), entry])
  );

  const nowIso = new Date().toISOString();
  const updatedCurrentEntries: PortableHostShareEntry[] = currentHostShares.map((sh) => {
    const prevPortable = prevSameHostMap.get(sh.shareName.trim().toLowerCase());
    const decodedToken = decodeConnectionCode(sh.connectionCode);
    const { accessScope, strictSingleUser } = resolveScopeAndStrict(
      sh.accessScope || prevPortable?.accessScope || decodedToken?.accessScope,
      typeof sh.strictSingleUser === 'boolean'
        ? sh.strictSingleUser
        : typeof prevPortable?.strictSingleUser === 'boolean'
          ? prevPortable.strictSingleUser
          : decodedToken?.strictSingleUser
    );
    const intendedClientHost =
      (sh.intendedClientHost || prevPortable?.intendedClientHost || decodedToken?.intendedClientHost || '').trim() ||
      undefined;

    const resolvedPassword =
      sh.restoredPassword ||
      getCachedPassword(netInfo.hostname, sh.shareName) ||
      prevPortable?.password ||
      decodedToken?.password ||
      '';
    if (resolvedPassword) {
      setCachedPassword(netInfo.hostname, sh.shareName, resolvedPassword);
    }

    const resolvedUsername = sh.username || prevPortable?.username || decodedToken?.username || '';

    const rawPeers = Array.isArray(sh.allowedPeers) && sh.allowedPeers.length > 0
      ? sh.allowedPeers
      : Array.isArray(prevPortable?.allowedPeers) && prevPortable.allowedPeers.length > 0
        ? prevPortable.allowedPeers
        : undefined;
    const prevPeerMap = new Map<string, PeerAccountGrant>(
      (prevPortable?.allowedPeers || []).map((p) => [p.username.trim().toLowerCase(), p])
    );
    const mergedPeers: PeerAccountGrant[] | undefined =
      sh.authMode === 'account' && rawPeers
        ? rawPeers.map((peer, idx) => {
            const pUser = peer.username.trim();
            const prevPeer = prevPeerMap.get(pUser.toLowerCase());
            const pDecoded = peer.connectionCode ? decodeConnectionCode(peer.connectionCode) : null;
            const pPass =
              peer.password ||
              getCachedPeerPassword(netInfo.hostname, sh.shareName, pUser) ||
              prevPeer?.password ||
              pDecoded?.password ||
              (pUser.toLowerCase() === resolvedUsername.trim().toLowerCase() ? resolvedPassword : '') ||
              '';
            if (pPass && pUser) {
              setCachedPeerPassword(netInfo.hostname, sh.shareName, pUser, pPass);
            }
            const pIntended =
              (peer.intendedClientHost || prevPeer?.intendedClientHost || pDecoded?.intendedClientHost || intendedClientHost || '').trim() ||
              undefined;
            const pCode = encodeConnectionCode({
              v: pDecoded?.v || 1,
              hostName: netInfo.hostname,
              ip: netInfo.primaryIp,
              shareName: sh.shareName,
              authMode: 'account',
              username: pUser || undefined,
              password: pPass || undefined,
              createdAt: pDecoded?.createdAt || peer.createdAt || sh.createdAt || nowIso,
              ...(accessScope ? { accessScope } : {}),
              ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
              ...(pIntended ? { intendedClientHost: pIntended } : {}),
            });
            return {
              id: peer.id || prevPeer?.id || `peer-${idx + 1}`,
              username: pUser,
              ...(pPass ? { password: pPass } : {}),
              permission: peer.permission === 'read' ? 'read' : 'full',
              ...(pIntended ? { intendedClientHost: pIntended } : {}),
              ...(peer.createdAt || prevPeer?.createdAt ? { createdAt: peer.createdAt || prevPeer?.createdAt } : {}),
              connectionCode: pCode,
            };
          })
        : undefined;

    const fullCode = encodeConnectionCode({
      v: decodedToken?.v || 1,
      hostName: netInfo.hostname,
      ip: netInfo.primaryIp,
      shareName: sh.shareName,
      authMode: sh.authMode,
      username: sh.authMode === 'account' ? resolvedUsername || undefined : undefined,
      password: sh.authMode === 'account' ? resolvedPassword || undefined : undefined,
      createdAt: decodedToken?.createdAt || sh.createdAt || nowIso,
      ...(accessScope ? { accessScope } : {}),
      ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
      ...(intendedClientHost ? { intendedClientHost } : {}),
    });

    return {
      sourceHostName: netInfo.hostname,
      sourceIp: netInfo.primaryIp,
      shareName: sh.shareName,
      folderPath: sh.folderPath,
      uncPath: sh.uncPath,
      authMode: sh.authMode,
      permission: sh.permission,
      username: sh.authMode === 'account' ? resolvedUsername || undefined : undefined,
      password: sh.authMode === 'account' ? resolvedPassword || undefined : undefined,
      createdAt: sh.createdAt,
      updatedAt: nowIso,
      ...(typeof sh.ttlMinutes === 'number' && sh.ttlMinutes > 0 ? { ttlMinutes: sh.ttlMinutes } : {}),
      ...(sh.expiresAt ? { expiresAt: sh.expiresAt } : {}),
      ...(typeof sh.autoRevokeOnExpiry === 'boolean' ? { autoRevokeOnExpiry: sh.autoRevokeOnExpiry } : {}),
      ...(accessScope ? { accessScope } : {}),
      ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
      ...(intendedClientHost ? { intendedClientHost } : {}),
      ...(mergedPeers ? { allowedPeers: mergedPeers } : {}),
      connectionCode: fullCode,
    };
  });

  return [...updatedCurrentEntries, ...preservedRemoteShares];
}

export function sortPortableEntriesForClient(
  entries: PortableHostShareEntry[],
  currentHostname: string
): PortableHostShareEntry[] {
  const hostLower = currentHostname.trim().toLowerCase();
  const remote = entries.filter((e) => (e.sourceHostName || '').trim().toLowerCase() !== hostLower);
  const local = entries.filter((e) => (e.sourceHostName || '').trim().toLowerCase() === hostLower);
  return [...remote, ...local];
}

function sanitizeAllowedPeersForLocalStorage(
  peers: PeerAccountGrant[] | undefined,
  share: Pick<ActiveShare, 'shareName' | 'authMode' | 'createdAt' | 'accessScope' | 'strictSingleUser' | 'intendedClientHost'>,
  hostName: string,
  ip: string
): PeerAccountGrant[] | undefined {
  if (share.authMode !== 'account' || !Array.isArray(peers) || peers.length === 0) return undefined;
  return peers.map((p, idx) => ({
    id: p.id || `peer-${idx + 1}`,
    username: p.username,
    permission: p.permission === 'read' ? 'read' : 'full',
    ...(p.intendedClientHost ? { intendedClientHost: p.intendedClientHost } : {}),
    ...(p.createdAt ? { createdAt: p.createdAt } : {}),
    ...(p.encryptedCredentials ? { encryptedCredentials: p.encryptedCredentials } : {}),
    ...(p.connectionCode
      ? {
          connectionCode: stripPasswordFromCode(p.connectionCode, {
            shareName: share.shareName,
            authMode: share.authMode,
            username: p.username,
            createdAt: p.createdAt || share.createdAt,
            hostName,
            ip,
            accessScope: share.accessScope,
            strictSingleUser: share.strictSingleUser,
            intendedClientHost: p.intendedClientHost || share.intendedClientHost,
          }),
        }
      : {}),
  }));
}

function sanitizeLocalShareForStorage(share: ActiveShare, netInfo: LocalNetworkInfo): ActiveShare {
  const isAccountMode = share.authMode === 'account';
  const { accessScope, strictSingleUser } = isAccountMode
    ? resolveScopeAndStrict(share.accessScope, share.strictSingleUser)
    : { accessScope: undefined, strictSingleUser: undefined };
  const intendedClientHost = isAccountMode ? share.intendedClientHost?.trim() || undefined : undefined;
  const hostName = share.sourceHostName || netInfo.hostname;
  const ip = share.sourceIp || netInfo.primaryIp;
  const cleanCode = stripPasswordFromCode(share.connectionCode, {
    shareName: share.shareName,
    authMode: share.authMode,
    username: share.username,
    createdAt: share.createdAt,
    hostName,
    ip,
    accessScope,
    strictSingleUser,
    intendedClientHost,
  });
  const allowedPeers = sanitizeAllowedPeersForLocalStorage(
    share.allowedPeers,
    { ...share, accessScope, strictSingleUser, intendedClientHost },
    hostName,
    ip
  );
  return {
    shareName: share.shareName,
    folderPath: share.folderPath,
    uncPath: share.uncPath,
    authMode: share.authMode,
    permission: share.permission,
    username: share.username,
    createdAt: share.createdAt,
    connectionCode: cleanCode,
    sourceHostName: hostName,
    sourceIp: ip,
    updatedAt: share.updatedAt,
    ...(typeof share.ttlMinutes === 'number' && share.ttlMinutes > 0 ? { ttlMinutes: share.ttlMinutes } : {}),
    ...(share.expiresAt ? { expiresAt: share.expiresAt } : {}),
    ...(typeof share.autoRevokeOnExpiry === 'boolean' ? { autoRevokeOnExpiry: share.autoRevokeOnExpiry } : {}),
    ...(accessScope ? { accessScope } : {}),
    ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
    ...(intendedClientHost ? { intendedClientHost } : {}),
    ...(allowedPeers ? { allowedPeers } : {}),
  };
}

function sanitizeLocationShareForSim(entry: PortableHostShareEntry): PortableHostShareEntry {
  const isAccountMode = entry.authMode === 'account';
  const { accessScope, strictSingleUser } = isAccountMode
    ? resolveScopeAndStrict(entry.accessScope, entry.strictSingleUser)
    : { accessScope: undefined, strictSingleUser: undefined };
  const intendedClientHost = isAccountMode ? entry.intendedClientHost?.trim() || undefined : undefined;
  const cleanCode = stripPasswordFromCode(entry.connectionCode, {
    shareName: entry.shareName,
    authMode: entry.authMode,
    username: entry.username,
    createdAt: entry.createdAt,
    hostName: entry.sourceHostName,
    ip: entry.sourceIp,
    accessScope,
    strictSingleUser,
    intendedClientHost,
  });
  const allowedPeers = sanitizeAllowedPeersForLocalStorage(
    entry.allowedPeers,
    { ...entry, accessScope, strictSingleUser, intendedClientHost },
    entry.sourceHostName,
    entry.sourceIp
  );
  return {
    sourceHostName: entry.sourceHostName,
    sourceIp: entry.sourceIp,
    shareName: entry.shareName,
    folderPath: entry.folderPath,
    uncPath: entry.uncPath,
    authMode: entry.authMode,
    permission: entry.permission,
    ...(entry.username ? { username: entry.username } : {}),
    ...(isAccountMode && entry.encryptedCredentials ? { encryptedCredentials: entry.encryptedCredentials } : {}),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    ...(typeof entry.ttlMinutes === 'number' && entry.ttlMinutes > 0 ? { ttlMinutes: entry.ttlMinutes } : {}),
    ...(entry.expiresAt ? { expiresAt: entry.expiresAt } : {}),
    ...(typeof entry.autoRevokeOnExpiry === 'boolean' ? { autoRevokeOnExpiry: entry.autoRevokeOnExpiry } : {}),
    ...(accessScope ? { accessScope } : {}),
    ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
    ...(intendedClientHost ? { intendedClientHost } : {}),
    ...(allowedPeers ? { allowedPeers } : {}),
    connectionCode: cleanCode,
  };
}

function normalizeLocationProfileId(rawId: string | undefined, locationName: string): string {
  const source = String(rawId || locationName || '').trim() || tx('새 사용장소', 'New Location');
  const fallbackSlug = source
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  if (!/[^\x00-\x7F]/.test(source) && fallbackSlug && /^[a-z0-9]/.test(fallbackSlug)) {
    return fallbackSlug;
  }
  let hash = 0;
  for (let i = 0; i < source.length; i++) {
    hash = (hash * 31 + source.charCodeAt(i)) >>> 0;
  }
  return fallbackSlug
    ? `${fallbackSlug}-${hash.toString(16).padStart(8, '0')}`
    : `loc-${hash.toString(16).padStart(8, '0')}`;
}

export const isElectronRuntime = (): boolean => Boolean(window.ahbiShareElectron?.isElectron);

export const shareBridge = {
  async getLocalNetworkInfo(): Promise<LocalNetworkInfo> {
    if (window.ahbiShareElectron?.getLocalNetworkInfo) {
      const info = await window.ahbiShareElectron.getLocalNetworkInfo();
      const build = info.osBuild || 26100;
      const osEra = info.osEra || classifyOsEra(build, info.osDisplayVersion);
      return {
        hostname: info.hostname,
        primaryIp: info.primaryIp,
        adapterName: info.adapterName,
        subnetPrefix: info.subnetPrefix,
        isElectron: true,
        isAdmin: info.isAdmin ?? true,
        osProductName: info.osProductName || 'Windows',
        osDisplayVersion: info.osDisplayVersion || '',
        osBuild: build,
        osEra,
      };
    }
    return {
      hostname: 'MAIN-HOST-PC',
      primaryIp: '192.168.0.105',
      adapterName: 'Ethernet (Web Preview)',
      subnetPrefix: '192.168.0',
      isElectron: false,
      isAdmin: true,
      osProductName: webSimPolicyBase.osProductName,
      osDisplayVersion: webSimPolicyBase.osDisplayVersion,
      osBuild: webSimPolicyBase.osBuild,
      osEra: webSimPolicyBase.osEra,
    };
  },

  async loadPortableState(netInfo: LocalNetworkInfo): Promise<PortableLoadResult> {
    const res = window.ahbiShareElectron?.loadPortableData
      ? await window.ahbiShareElectron.loadPortableData()
      : await loadWebPreviewPortable();

    latestPortableDoc = res.document;
    latestPortableStatus = res.status;

    for (const entry of res.document.shares) {
      const entryHost = entry.sourceHostName || netInfo.hostname;
      if (entry.password) {
        setCachedPassword(entryHost, entry.shareName, entry.password);
      }
      if (Array.isArray(entry.allowedPeers)) {
        for (const peer of entry.allowedPeers) {
          if (peer.password && peer.username) {
            setCachedPeerPassword(entryHost, entry.shareName, peer.username, peer.password);
          }
        }
      }
    }

    // Rehydrate saved local shares if this PC matches entries from the USB portable file
    const hostLower = netInfo.hostname.trim().toLowerCase();
    const matchingCurrentHostEntries = res.document.shares.filter(
      (s) => (s.sourceHostName || '').trim().toLowerCase() === hostLower
    );
    if (matchingCurrentHostEntries.length > 0) {
      const existingLocal = readStore<ActiveShare[]>(STORAGE_SHARES_KEY, []);
      const existingMap = new Map(existingLocal.map((s) => [s.shareName.toLowerCase(), s]));
      for (const entry of matchingCurrentHostEntries) {
        const key = entry.shareName.toLowerCase();
        const sanitizedLocal: ActiveShare = {
          shareName: entry.shareName,
          folderPath: entry.folderPath,
          uncPath: entry.uncPath,
          authMode: entry.authMode,
          permission: entry.permission,
          username: entry.username,
          createdAt: entry.createdAt,
          connectionCode: entry.connectionCode,
          sourceHostName: entry.sourceHostName,
          sourceIp: entry.sourceIp,
          updatedAt: entry.updatedAt,
          ttlMinutes: entry.ttlMinutes,
          expiresAt: entry.expiresAt,
          autoRevokeOnExpiry: entry.autoRevokeOnExpiry,
          ...(entry.accessScope ? { accessScope: entry.accessScope } : {}),
          ...(typeof entry.strictSingleUser === 'boolean' ? { strictSingleUser: entry.strictSingleUser } : {}),
          ...(entry.intendedClientHost ? { intendedClientHost: entry.intendedClientHost } : {}),
          ...(entry.allowedPeers ? { allowedPeers: entry.allowedPeers } : {}),
          decryptionFailed: entry.decryptionFailed,
        };
        existingMap.set(key, sanitizeLocalShareForStorage(sanitizedLocal, netInfo));
      }
      writeStore(STORAGE_SHARES_KEY, Array.from(existingMap.values()));
    }

    return res;
  },

  getPortableSnapshot(): { document: PortableShareDocument; status: PortableStorageStatus } {
    return { document: latestPortableDoc, status: latestPortableStatus };
  },

  getHostPolicySnapshots(): Record<string, HostPolicySnapshot> {
    return latestPortableDoc.hostPolicies ? { ...latestPortableDoc.hostPolicies } : {};
  },

  getPendingHostActions(): Record<string, PendingHostPolicyTask> {
    return latestPortableDoc.pendingHostActions ? { ...latestPortableDoc.pendingHostActions } : {};
  },

  async savePendingHostPolicyTask(
    taskInput: Omit<PendingHostPolicyTask, 'taskId' | 'createdAt'>
  ): Promise<{ success: boolean; task: PendingHostPolicyTask; pendingHostActions: Record<string, PendingHostPolicyTask> }> {
    const cleanTarget = (taskInput.targetHostName || '').trim() || 'MAIN-HOST-PC';
    const nextTask: PendingHostPolicyTask = {
      taskId: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      targetHostName: cleanTarget,
      ...(taskInput.targetIp ? { targetIp: taskInput.targetIp.trim() } : {}),
      requestedByHostName: (taskInput.requestedByHostName || 'CLIENT-PC').trim(),
      ...(taskInput.requestedByIp ? { requestedByIp: taskInput.requestedByIp.trim() } : {}),
      modes: Array.from(new Set(taskInput.modes || [])),
      includeGuestUnlock: Boolean(taskInput.includeGuestUnlock),
      conflictLabels: Array.from(new Set(taskInput.conflictLabels || [])),
      ...(taskInput.note ? { note: taskInput.note.trim() } : {}),
      createdAt: new Date().toISOString(),
    };
    const nextMap: Record<string, PendingHostPolicyTask> = {};
    for (const [k, v] of Object.entries(latestPortableDoc.pendingHostActions || {})) {
      if (k.trim().toLowerCase() !== cleanTarget.toLowerCase()) {
        nextMap[k] = v;
      }
    }
    nextMap[cleanTarget] = nextTask;

    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: latestPortableDoc.shares,
      ...(latestPortableDoc.hostPolicies ? { hostPolicies: latestPortableDoc.hostPolicies } : {}),
      pendingHostActions: nextMap,
      ...(latestPortableDoc.troubleshootTickets?.length
        ? { troubleshootTickets: latestPortableDoc.troubleshootTickets }
        : {}),
      ...(latestPortableDoc.lastClientTarget ? { lastClientTarget: latestPortableDoc.lastClientTarget } : {}),
    };
    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);
    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return {
      success: res.success,
      task: nextTask,
      pendingHostActions: res.document.pendingHostActions || nextMap,
    };
  },

  async deletePendingHostPolicyTask(
    targetHostName: string
  ): Promise<Record<string, PendingHostPolicyTask>> {
    const cleanLower = (targetHostName || '').trim().toLowerCase();
    const hadTarget = Object.entries(latestPortableDoc.pendingHostActions || {}).some(
      ([k, v]) =>
        k.trim().toLowerCase() === cleanLower ||
        (v.targetHostName || '').trim().toLowerCase() === cleanLower
    );
    if (hadTarget) {
      await this.createDataBackup({
        trigger: 'auto_before_delete',
        reason: tx(
          `호스트 '${targetHostName}' 대기 작업 삭제 직전 자동 백업`,
          `Auto backup before deleting pending task for host '${targetHostName}'`
        ),
      });
    }
    const nextMap: Record<string, PendingHostPolicyTask> = {};
    for (const [k, v] of Object.entries(latestPortableDoc.pendingHostActions || {})) {
      if (
        k.trim().toLowerCase() !== cleanLower &&
        (v.targetHostName || '').trim().toLowerCase() !== cleanLower
      ) {
        nextMap[k] = v;
      }
    }
    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: latestPortableDoc.shares,
      ...(latestPortableDoc.hostPolicies ? { hostPolicies: latestPortableDoc.hostPolicies } : {}),
      ...(Object.keys(nextMap).length > 0 ? { pendingHostActions: nextMap } : {}),
      ...(latestPortableDoc.troubleshootTickets?.length
        ? { troubleshootTickets: latestPortableDoc.troubleshootTickets }
        : {}),
      ...(latestPortableDoc.lastClientTarget ? { lastClientTarget: latestPortableDoc.lastClientTarget } : {}),
    };
    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);
    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return res.document.pendingHostActions || {};
  },

  async reconcilePendingHostActionsWithLocalPolicy(
    netInfo: LocalNetworkInfo,
    policy: OsNetworkPolicyStatus | null
  ): Promise<{
    pendingHostActions: Record<string, PendingHostPolicyTask>;
    resolvedTaskHosts: string[];
    updatedTaskHosts: string[];
  }> {
    const existingMap = latestPortableDoc.pendingHostActions || {};
    const keys = Object.keys(existingMap);
    if (keys.length === 0 || !policy) {
      return {
        pendingHostActions: { ...existingMap },
        resolvedTaskHosts: [],
        updatedTaskHosts: [],
      };
    }

    const hostLower = (netInfo.hostname || '').trim().toLowerCase();
    const { satisfiedModes, guestUnlockSatisfied } = getSatisfiedPolicyModesFromStatus(policy);
    const satisfiedSet = new Set<PolicyPatchMode>(satisfiedModes);

    const nextMap: Record<string, PendingHostPolicyTask> = {};
    const resolvedTaskHosts: string[] = [];
    const updatedTaskHosts: string[] = [];
    let changed = false;

    for (const [k, task] of Object.entries(existingMap)) {
      const isCurrentHost =
        k.trim().toLowerCase() === hostLower ||
        (task.targetHostName || '').trim().toLowerCase() === hostLower;

      if (!isCurrentHost) {
        nextMap[k] = task;
        continue;
      }

      const remainingModes = (task.modes || []).filter((m) => !satisfiedSet.has(m));
      const remainingGuestUnlock = Boolean(task.includeGuestUnlock) && !guestUnlockSatisfied;
      const modesChanged = remainingModes.length !== (task.modes || []).length;
      const guestChanged = remainingGuestUnlock !== Boolean(task.includeGuestUnlock);

      if (!modesChanged && !guestChanged) {
        nextMap[k] = task;
        continue;
      }

      changed = true;
      if (remainingModes.length === 0 && !remainingGuestUnlock) {
        resolvedTaskHosts.push(task.targetHostName || k);
      } else {
        updatedTaskHosts.push(task.targetHostName || k);
        nextMap[k] = {
          ...task,
          modes: remainingModes,
          includeGuestUnlock: remainingGuestUnlock,
        };
      }
    }

    if (!changed) {
      return {
        pendingHostActions: { ...existingMap },
        resolvedTaskHosts: [],
        updatedTaskHosts: [],
      };
    }

    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: latestPortableDoc.shares,
      ...(latestPortableDoc.hostPolicies ? { hostPolicies: latestPortableDoc.hostPolicies } : {}),
      ...(Object.keys(nextMap).length > 0 ? { pendingHostActions: nextMap } : {}),
      ...(latestPortableDoc.troubleshootTickets?.length
        ? { troubleshootTickets: latestPortableDoc.troubleshootTickets }
        : {}),
      ...(latestPortableDoc.lastClientTarget ? { lastClientTarget: latestPortableDoc.lastClientTarget } : {}),
    };
    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);
    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return {
      pendingHostActions: res.document.pendingHostActions || nextMap,
      resolvedTaskHosts,
      updatedTaskHosts,
    };
  },

  async persistHostPolicySnapshot(
    hostName: string,
    policy: OsNetworkPolicyStatus,
    sourceIp?: string
  ): Promise<Record<string, HostPolicySnapshot>> {
    const cleanHost = (hostName || 'MAIN-HOST-PC').trim();
    const snap = toHostPolicySnapshot(cleanHost, policy, sourceIp);
    const nextMap: Record<string, HostPolicySnapshot> = {
      ...(latestPortableDoc.hostPolicies || {}),
      [cleanHost]: snap,
    };
    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: latestPortableDoc.shares,
      hostPolicies: nextMap,
      ...(latestPortableDoc.pendingHostActions ? { pendingHostActions: latestPortableDoc.pendingHostActions } : {}),
      ...(latestPortableDoc.troubleshootTickets?.length
        ? { troubleshootTickets: latestPortableDoc.troubleshootTickets }
        : {}),
      ...(latestPortableDoc.lastClientTarget ? { lastClientTarget: latestPortableDoc.lastClientTarget } : {}),
    };
    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);
    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return res.document.hostPolicies || nextMap;
  },

  async deleteHostPolicySnapshot(
    hostName: string
  ): Promise<Record<string, HostPolicySnapshot>> {
    const cleanLower = (hostName || '').trim().toLowerCase();
    const hadMatch = Object.entries(latestPortableDoc.hostPolicies || {}).some(
      ([k, v]) =>
        k.trim().toLowerCase() === cleanLower ||
        (v.hostName || '').trim().toLowerCase() === cleanLower
    );
    if (hadMatch) {
      await this.createDataBackup({
        trigger: 'auto_before_delete',
        reason: tx(
          `호스트 '${hostName}' 정책 스냅샷 삭제 직전 자동 백업`,
          `Auto backup before deleting policy snapshot for host '${hostName}'`
        ),
      });
    }
    const curMap: Record<string, HostPolicySnapshot> = {};
    for (const [k, v] of Object.entries(latestPortableDoc.hostPolicies || {})) {
      if (k.trim().toLowerCase() !== cleanLower && (v.hostName || '').trim().toLowerCase() !== cleanLower) {
        curMap[k] = v;
      }
    }
    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: latestPortableDoc.shares,
      hostPolicies: curMap,
      ...(latestPortableDoc.pendingHostActions ? { pendingHostActions: latestPortableDoc.pendingHostActions } : {}),
      ...(latestPortableDoc.troubleshootTickets?.length
        ? { troubleshootTickets: latestPortableDoc.troubleshootTickets }
        : {}),
      ...(latestPortableDoc.lastClientTarget ? { lastClientTarget: latestPortableDoc.lastClientTarget } : {}),
    };
    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);
    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return res.document.hostPolicies || curMap;
  },

  async clearAllHostPolicySnapshots(): Promise<Record<string, HostPolicySnapshot>> {
    if (Object.keys(latestPortableDoc.hostPolicies || {}).length > 0) {
      await this.createDataBackup({
        trigger: 'auto_before_reset',
        reason: tx(
          '호스트 정책 스냅샷 전체 초기화 직전 자동 백업',
          'Auto backup before resetting all host policy snapshots'
        ),
      });
    }
    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: latestPortableDoc.shares,
      hostPolicies: {},
      ...(latestPortableDoc.pendingHostActions ? { pendingHostActions: latestPortableDoc.pendingHostActions } : {}),
      ...(latestPortableDoc.troubleshootTickets?.length
        ? { troubleshootTickets: latestPortableDoc.troubleshootTickets }
        : {}),
      ...(latestPortableDoc.lastClientTarget ? { lastClientTarget: latestPortableDoc.lastClientTarget } : {}),
    };
    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);
    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return {};
  },

  async deletePortableHostShare(
    sourceHostName: string,
    shareName: string
  ): Promise<PortableSaveResult> {
    const hostLower = (sourceHostName || '').trim().toLowerCase();
    const shareLower = (shareName || '').trim().toLowerCase();
    const filteredShares = (latestPortableDoc.shares || []).filter((entry) => {
      const eHost = (entry.sourceHostName || '').trim().toLowerCase();
      const eShare = (entry.shareName || '').trim().toLowerCase();
      return !(eHost === hostLower && eShare === shareLower);
    });
    if (filteredShares.length < (latestPortableDoc.shares || []).length) {
      await this.createDataBackup({
        trigger: 'auto_before_delete',
        reason: tx(
          `USB 저장 공유 설정 '${shareName}' (${sourceHostName}) 삭제 직전 자동 백업`,
          `Auto backup before deleting USB share '${shareName}' (${sourceHostName})`
        ),
      });
    }
    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: filteredShares,
      ...(latestPortableDoc.hostPolicies ? { hostPolicies: latestPortableDoc.hostPolicies } : {}),
      ...(latestPortableDoc.pendingHostActions ? { pendingHostActions: latestPortableDoc.pendingHostActions } : {}),
      ...(latestPortableDoc.troubleshootTickets?.length
        ? { troubleshootTickets: latestPortableDoc.troubleshootTickets }
        : {}),
      ...(latestPortableDoc.lastClientTarget ? { lastClientTarget: latestPortableDoc.lastClientTarget } : {}),
    };
    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);
    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return res;
  },

  async persistPortableHostShares(
    currentHostShares: ActiveShare[],
    netInfo: LocalNetworkInfo
  ): Promise<PortableSaveResult> {
    const mergedShares = mergeHostSharesIntoPortable(latestPortableDoc.shares, currentHostShares, netInfo);
    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: mergedShares,
      ...(latestPortableDoc.hostPolicies ? { hostPolicies: latestPortableDoc.hostPolicies } : {}),
      ...(latestPortableDoc.pendingHostActions ? { pendingHostActions: latestPortableDoc.pendingHostActions } : {}),
      ...(latestPortableDoc.troubleshootTickets?.length
        ? { troubleshootTickets: latestPortableDoc.troubleshootTickets }
        : {}),
      ...(latestPortableDoc.lastClientTarget ? { lastClientTarget: latestPortableDoc.lastClientTarget } : {}),
    };

    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);

    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return res;
  },

  async persistPortableLastClientTarget(config: ClientTargetConfig): Promise<PortableSaveResult> {
    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: latestPortableDoc.shares,
      ...(latestPortableDoc.hostPolicies ? { hostPolicies: latestPortableDoc.hostPolicies } : {}),
      ...(latestPortableDoc.pendingHostActions ? { pendingHostActions: latestPortableDoc.pendingHostActions } : {}),
      ...(latestPortableDoc.troubleshootTickets?.length
        ? { troubleshootTickets: latestPortableDoc.troubleshootTickets }
        : {}),
      lastClientTarget: {
        targetHost: config.targetHost.trim(),
        shareName: config.shareName.trim(),
        driveLetter: (config.driveLetter || 'Z:').replace(/:?$/, ':').toUpperCase(),
        authMode: config.authMode,
        updatedAt: new Date().toISOString(),
      },
    };
    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);
    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return res;
  },

  getTroubleshootTickets(): TroubleshootTicket[] {
    return Array.isArray(latestPortableDoc.troubleshootTickets)
      ? [...latestPortableDoc.troubleshootTickets]
      : [];
  },

  async persistTroubleshootTicketList(
    nextTickets: TroubleshootTicket[]
  ): Promise<{ success: boolean; tickets: TroubleshootTicket[]; portableStatus: PortableStorageStatus }> {
    const nextDoc: PortableShareDocument = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      shares: latestPortableDoc.shares,
      ...(latestPortableDoc.hostPolicies ? { hostPolicies: latestPortableDoc.hostPolicies } : {}),
      ...(latestPortableDoc.pendingHostActions ? { pendingHostActions: latestPortableDoc.pendingHostActions } : {}),
      ...(nextTickets.length > 0 ? { troubleshootTickets: nextTickets } : {}),
      ...(latestPortableDoc.lastClientTarget ? { lastClientTarget: latestPortableDoc.lastClientTarget } : {}),
    };
    const res = window.ahbiShareElectron?.savePortableData
      ? await window.ahbiShareElectron.savePortableData(nextDoc)
      : await saveWebPreviewPortable(nextDoc);
    latestPortableDoc = res.document;
    latestPortableStatus = res.status;
    return {
      success: res.success,
      tickets: res.document.troubleshootTickets || nextTickets,
      portableStatus: res.status,
    };
  },

  async recordTroubleshootError(
    input: BuildTroubleshootTicketInput
  ): Promise<{
    success: boolean;
    ticket: TroubleshootTicket;
    tickets: TroubleshootTicket[];
    portableStatus: PortableStorageStatus;
  }> {
    const draft = buildTroubleshootTicketDraft(input);
    const current = this.getTroubleshootTickets();
    const { list, ticket } = upsertTroubleshootTicketList(current, draft);
    const saved = await this.persistTroubleshootTicketList(list);
    return {
      success: saved.success,
      ticket,
      tickets: saved.tickets,
      portableStatus: saved.portableStatus,
    };
  },

  async updateTroubleshootTicket(
    updatedTicket: TroubleshootTicket
  ): Promise<{
    success: boolean;
    ticket: TroubleshootTicket;
    tickets: TroubleshootTicket[];
    portableStatus: PortableStorageStatus;
  }> {
    const current = this.getTroubleshootTickets();
    const found = current.some((t) => t.ticketId === updatedTicket.ticketId);
    const nextList = found
      ? current.map((t) => (t.ticketId === updatedTicket.ticketId ? updatedTicket : t))
      : [updatedTicket, ...current].slice(0, 30);
    const saved = await this.persistTroubleshootTicketList(nextList);
    const finalTicket = saved.tickets.find((t) => t.ticketId === updatedTicket.ticketId) || updatedTicket;
    return {
      success: saved.success,
      ticket: finalTicket,
      tickets: saved.tickets,
      portableStatus: saved.portableStatus,
    };
  },

  async deleteTroubleshootTicket(
    ticketId: string
  ): Promise<{ success: boolean; tickets: TroubleshootTicket[]; portableStatus: PortableStorageStatus }> {
    const current = this.getTroubleshootTickets();
    const target = current.find((t) => t.ticketId === ticketId);
    if (target) {
      await this.createDataBackup({
        trigger: 'auto_before_delete',
        reason: tx(
          `USB 오류 티켓(${target.errorCode} · ${target.shareName}) 삭제 직전 자동 백업`,
          `Auto backup before deleting USB error ticket (${target.errorCode} · ${target.shareName})`
        ),
      });
    }
    const nextList = current.filter((t) => t.ticketId !== ticketId);
    return this.persistTroubleshootTicketList(nextList);
  },

  async clearResolvedTroubleshootTickets(): Promise<{
    success: boolean;
    tickets: TroubleshootTicket[];
    removedCount: number;
    portableStatus: PortableStorageStatus;
  }> {
    const current = this.getTroubleshootTickets();
    const nextList = current.filter((t) => t.status !== 'resolved');
    const removedCount = current.length - nextList.length;
    if (removedCount > 0) {
      await this.createDataBackup({
        trigger: 'auto_before_reset',
        reason: tx(
          `해결 완료된 오류 티켓 ${removedCount}건 일괄 정리 직전 자동 백업`,
          `Auto backup before clearing ${removedCount} resolved ticket(s)`
        ),
      });
    }
    const saved = await this.persistTroubleshootTicketList(nextList);
    return {
      ...saved,
      removedCount,
    };
  },

  async syncTroubleshootTicketsWithLocalState(input: {
    netInfo: LocalNetworkInfo;
    policyStatus: OsNetworkPolicyStatus | null;
    localShares?: ActiveShare[];
    localMounts?: MountedDrive[];
    source: TroubleshootStepResolvedSource;
    justCreatedShareNames?: string[];
    justMountedTargets?: Array<{ targetHost: string; shareName: string }>;
  }): Promise<{
    tickets: TroubleshootTicket[];
    summary: TroubleshootSyncSummary;
    portableStatus: PortableStorageStatus;
  }> {
    const current = this.getTroubleshootTickets();
    const { tickets, summary } = reconcileTroubleshootTicketsWithLocalState({
      tickets: current,
      netInfo: input.netInfo,
      policyStatus: input.policyStatus,
      localShares: input.localShares ?? this.getSavedShares(),
      localMounts: input.localMounts ?? this.getSavedMounts(),
      portableShares: latestPortableDoc.shares || [],
      source: input.source,
      justCreatedShareNames: input.justCreatedShareNames,
      justMountedTargets: input.justMountedTargets,
    });

    if (!summary.changed) {
      return {
        tickets: current,
        summary,
        portableStatus: latestPortableStatus,
      };
    }

    const saved = await this.persistTroubleshootTicketList(tickets);
    return {
      tickets: saved.tickets,
      summary,
      portableStatus: saved.portableStatus,
    };
  },

  getCachedSharePassword(hosts: string[], shareName: string): string | undefined {
    const cleanShare = (shareName || '').trim().toLowerCase();
    if (!cleanShare) return undefined;
    for (const h of hosts) {
      const cleanHost = (h || '').trim();
      if (!cleanHost) continue;
      const hit = getCachedPassword(cleanHost, cleanShare);
      if (hit) return hit;
    }
    const hostSet = new Set(hosts.map((h) => (h || '').trim().toLowerCase()).filter(Boolean));
    for (const ps of latestPortableDoc.shares || []) {
      if ((ps.shareName || '').trim().toLowerCase() !== cleanShare) continue;
      if (
        hostSet.size === 0 ||
        hostSet.has((ps.sourceHostName || '').trim().toLowerCase()) ||
        hostSet.has((ps.sourceIp || '').trim().toLowerCase())
      ) {
        if (ps.password) return ps.password;
        const peerWithPwd = (ps.allowedPeers || []).find((p) => Boolean(p.password));
        if (peerWithPwd?.password) return peerWithPwd.password;
      }
    }
    return undefined;
  },

  async appendAppLog(entry: {
    role: string;
    summary: string;
    status: 'success' | 'error' | 'info' | 'warn';
    detail?: string;
    hostName?: string;
  }): Promise<{ success: boolean; directory: string; fileName?: string; filePath: string; error?: string }> {
    if (window.ahbiShareElectron?.appendAppLog) {
      try {
        return await window.ahbiShareElectron.appendAppLog(entry);
      } catch (err) {
        return {
          success: false,
          directory: '',
          filePath: '',
          error: err instanceof Error ? err.message : tx('로그 기록 IPC 실패', 'Log write IPC failed'),
        };
      }
    }
    return {
      success: false,
      directory: '',
      filePath: '',
    };
  },

  async getAppLogInfo(limit = 100): Promise<AppLogStatusInfo> {
    if (window.ahbiShareElectron?.getAppLogInfo) {
      try {
        return await window.ahbiShareElectron.getAppLogInfo({ limit });
      } catch {}
    }
    return {
      success: false,
      supported: false,
      directory: '',
      currentFileName: '',
      currentFilePath: '',
      writable: false,
      files: [],
      recentLines: [],
    };
  },

  async listDataBackups(): Promise<BackupStoreStatus> {
    if (window.ahbiShareElectron?.listDataBackups) {
      try {
        return await window.ahbiShareElectron.listDataBackups();
      } catch {}
    }
    const rawList = readStore<Array<BackupSnapshotSummary & { portableRaw?: string; locationsRaw?: LocationProfileFile[] }>>(
      STORAGE_BACKUPS_SIM_KEY,
      []
    );
    const snapshots: BackupSnapshotSummary[] = rawList.map(({ portableRaw: _p, locationsRaw: _l, ...summary }) => summary);
    return {
      success: true,
      directory: tx('웹 프리뷰 시뮬레이션 backup 폴더', 'Web Preview Simulated backup Folder'),
      writable: true,
      writeProtected: false,
      maxSnapshots: BACKUP_MAX_SNAPSHOTS,
      snapshots,
    };
  },

  async createDataBackup(options?: {
    trigger?: BackupTriggerType;
    reason?: string;
    hostName?: string;
    allowDuplicate?: boolean;
  }): Promise<CreateBackupResult> {
    if (window.ahbiShareElectron?.createDataBackup) {
      try {
        return await window.ahbiShareElectron.createDataBackup(options || {});
      } catch (err) {
        return {
          success: false,
          directory: '',
          error: err instanceof Error ? err.message : tx('백업 생성 IPC 호출 실패', 'Create backup IPC failed'),
        };
      }
    }

    const trigger: BackupTriggerType = options?.trigger || 'manual';
    const reason = (
      options?.reason ||
      (trigger === 'auto_before_delete'
        ? tx('삭제 직전 자동 보호 백업', 'Auto protection backup before delete')
        : trigger === 'auto_before_modify'
          ? tx('설정 변경 직전 자동 보호 백업', 'Auto protection backup before modification')
          : trigger === 'auto_before_reset'
            ? tx('일괄 정리·초기화 직전 자동 보호 백업', 'Auto protection backup before batch reset')
            : trigger === 'auto_before_restore'
              ? tx('백업 복원 직전 자동 안전 백업', 'Auto safety backup before restore')
              : tx('사용자 수동 백업', 'Manual user backup'))
    ).trim();

    const portableRaw =
      (typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_PORTABLE_SIM_KEY) : null) ||
      JSON.stringify({ schemaVersion: 1, updatedAt: '', shares: [] });
    const locationsRaw = readStore<LocationProfileFile[]>(STORAGE_LOCATIONS_SIM_KEY, []);
    let parsedPortable: PortableShareDocument = { schemaVersion: 1, updatedAt: '', shares: [] };
    try {
      parsedPortable = JSON.parse(portableRaw) as PortableShareDocument;
    } catch {}

    const counts = {
      shareCount: Array.isArray(parsedPortable.shares) ? parsedPortable.shares.length : 0,
      hostPolicyCount: parsedPortable.hostPolicies ? Object.keys(parsedPortable.hostPolicies).length : 0,
      pendingTaskCount: parsedPortable.pendingHostActions ? Object.keys(parsedPortable.pendingHostActions).length : 0,
      ticketCount: Array.isArray(parsedPortable.troubleshootTickets) ? parsedPortable.troubleshootTickets.length : 0,
      locationCount: locationsRaw.length,
    };
    const totalItems =
      counts.shareCount + counts.hostPolicyCount + counts.pendingTaskCount + counts.ticketCount + counts.locationCount;

    if (trigger !== 'manual' && totalItems === 0) {
      return {
        success: true,
        skippedEmpty: true,
        directory: tx('웹 프리뷰 시뮬레이션 backup 폴더', 'Web Preview Simulated backup Folder'),
        prunedCount: 0,
      };
    }

    const canonicalString = JSON.stringify({
      shares: parsedPortable.shares || [],
      hostPolicies: parsedPortable.hostPolicies || {},
      pendingHostActions: parsedPortable.pendingHostActions || {},
      troubleshootTickets: parsedPortable.troubleshootTickets || [],
      lastClientTarget: parsedPortable.lastClientTarget || null,
      locationsRaw,
    });
    let hashAcc = 2166136261;
    for (let i = 0; i < canonicalString.length; i += 1) {
      hashAcc ^= canonicalString.charCodeAt(i);
      hashAcc = Math.imul(hashAcc, 16777619);
    }
    const contentHash = (hashAcc >>> 0).toString(16).padStart(8, '0');

    const existing = readStore<
      Array<BackupSnapshotSummary & { portableRaw?: string; locationsRaw?: LocationProfileFile[] }>
    >(STORAGE_BACKUPS_SIM_KEY, []);

    if (trigger !== 'manual' && !options?.allowDuplicate && existing.length > 0 && existing[0].contentHash === contentHash) {
      const { portableRaw: _p, locationsRaw: _l, ...summary } = existing[0];
      return {
        success: true,
        skippedDuplicate: true,
        directory: tx('웹 프리뷰 시뮬레이션 backup 폴더', 'Web Preview Simulated backup Folder'),
        snapshot: summary,
        prunedCount: 0,
      };
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(
      now.getMinutes()
    )}${pad(now.getSeconds())}`;
    const rand = Math.random().toString(16).slice(2, 8);
    const backupId = `bak-${stamp}-${rand}`;
    const fileName = `AhBiShare_Backup_${stamp}_${rand}.backup.json`;
    const serializedLen = new Blob([canonicalString]).size;

    const entry = {
      backupId,
      fileName,
      filePath: `backup/${fileName}`,
      createdAt: now.toISOString(),
      trigger,
      reason,
      createdByHostName: options?.hostName || 'WEB-PREVIEW-PC',
      contentHash,
      sizeBytes: serializedLen,
      counts,
      portableRaw,
      locationsRaw,
    };

    const nextStored = [entry, ...existing].slice(0, BACKUP_MAX_SNAPSHOTS);
    const prunedCount = Math.max(0, existing.length + 1 - nextStored.length);
    writeStore(STORAGE_BACKUPS_SIM_KEY, nextStored);

    const { portableRaw: _p, locationsRaw: _l, ...summary } = entry;
    return {
      success: true,
      skippedDuplicate: false,
      directory: tx('웹 프리뷰 시뮬레이션 backup 폴더', 'Web Preview Simulated backup Folder'),
      snapshot: summary,
      prunedCount,
    };
  },

  async restoreDataBackup(
    backupId: string,
    options?: { hostName?: string; skipSafetyBackup?: boolean }
  ): Promise<RestoreBackupResult> {
    if (window.ahbiShareElectron?.restoreDataBackup) {
      const res = await window.ahbiShareElectron.restoreDataBackup({
        backupId,
        ...(options || {}),
      });
      if (res.success && res.portableDocument) {
        latestPortableDoc = res.portableDocument;
        if (res.portableStatus) latestPortableStatus = res.portableStatus;
        syncPasswordCacheFromPortable(res.portableDocument);
        this.clearSmartAuthCache();
      }
      return res;
    }

    const existing = readStore<
      Array<BackupSnapshotSummary & { portableRaw?: string; locationsRaw?: LocationProfileFile[] }>
    >(STORAGE_BACKUPS_SIM_KEY, []);
    const matched = existing.find((e) => e.backupId === backupId || e.fileName === backupId);
    if (!matched) {
      return { success: false, error: tx('선택한 백업 스냅샷을 찾을 수 없습니다.', 'Selected backup snapshot could not be found.') };
    }

    let safetyBackup: BackupSnapshotSummary | null = null;
    if (!options?.skipSafetyBackup) {
      const pre = await this.createDataBackup({
        trigger: 'auto_before_restore',
        reason: tx(
          `백업('${matched.reason}') 복원 직전 자동 안전 백업`,
          `Auto safety backup before restoring '${matched.reason}'`
        ),
        hostName: options?.hostName,
      });
      if (pre.success && pre.snapshot) safetyBackup = pre.snapshot;
    }

    if (typeof window !== 'undefined' && matched.portableRaw) {
      window.localStorage.setItem(STORAGE_PORTABLE_SIM_KEY, matched.portableRaw);
    }
    if (Array.isArray(matched.locationsRaw)) {
      writeStore(STORAGE_LOCATIONS_SIM_KEY, matched.locationsRaw);
    }

    const loaded = await loadWebPreviewPortable();
    latestPortableDoc = loaded.document;
    latestPortableStatus = loaded.status;
    syncPasswordCacheFromPortable(loaded.document);
    this.clearSmartAuthCache();

    const locSummaries = await this.listLocationProfiles();
    const { portableRaw: _p, locationsRaw: _l, ...restoredSummary } = matched;
    return {
      success: true,
      restoredSnapshot: restoredSummary,
      safetyBackup,
      portableDocument: loaded.document,
      portableStatus: loaded.status,
      locationProfiles: locSummaries.profiles,
    };
  },

  async deleteDataBackup(backupId: string): Promise<{
    success: boolean;
    deletedBackupId?: string;
    writeProtected?: boolean;
    error?: string;
  }> {
    if (window.ahbiShareElectron?.deleteDataBackup) {
      return await window.ahbiShareElectron.deleteDataBackup({ backupId });
    }
    const existing = readStore<
      Array<BackupSnapshotSummary & { portableRaw?: string; locationsRaw?: LocationProfileFile[] }>
    >(STORAGE_BACKUPS_SIM_KEY, []);
    const filtered = existing.filter((e) => e.backupId !== backupId && e.fileName !== backupId);
    if (filtered.length === existing.length) {
      return { success: false, error: tx('삭제할 백업을 찾을 수 없습니다.', 'Backup snapshot to delete was not found.') };
    }
    writeStore(STORAGE_BACKUPS_SIM_KEY, filtered);
    return { success: true, deletedBackupId: backupId };
  },

  async openBackupFolder(): Promise<{ success: boolean; directory: string; message: string }> {
    if (window.ahbiShareElectron?.openBackupFolder) {
      return await window.ahbiShareElectron.openBackupFolder();
    }
    return {
      success: true,
      directory: tx('웹 프리뷰 시뮬레이션 backup 폴더', 'Web Preview Simulated backup Folder'),
      message: tx(
        '웹 미리보기 모드: Windows 실행 환경에서는 앱 실행 폴더 하위 backup 폴더가 즉시 열립니다.',
        'Web preview mode: on Windows desktop, the backup folder inside the app directory opens directly.'
      ),
    };
  },

  async openLicenseFolder(): Promise<{
    success: boolean;
    directory: string;
    filesFound: string[];
    message: string;
  }> {
    if (window.ahbiShareElectron?.openLicenseFolder) {
      return await window.ahbiShareElectron.openLicenseFolder();
    }
    return {
      success: true,
      directory: tx('웹 프리뷰 환경 (저장소 루트)', 'Web Preview Environment (Repository Root)'),
      filesFound: ['LICENSE', 'NOTICE', 'THIRD-PARTY-NOTICES.md'],
      message: tx(
        '데스크톱 실행 환경에서는 패키징된 LICENSE, NOTICE, THIRD-PARTY-NOTICES.md 폴더가 즉시 열립니다.',
        'On Windows desktop builds, the folder containing packaged LICENSE, NOTICE, and THIRD-PARTY-NOTICES.md opens directly.'
      ),
    };
  },

  async runHostGuestUnlockDirect(
    shareName?: string,
    netInfo?: LocalNetworkInfo
  ): Promise<{ success: boolean; message: string; updatedPolicy?: OsNetworkPolicyStatus }> {
    this.clearSmartAuthCache();
    const resolvedNet = netInfo || (await this.getLocalNetworkInfo());
    const hostLower = (resolvedNet.hostname || '').trim().toLowerCase();
    const shareNames = Array.from(
      new Set(
        [
          shareName || '',
          ...this.getSavedShares().map((s) => s.shareName),
          ...(latestPortableDoc.shares || [])
            .filter((s) => !hostLower || (s.sourceHostName || '').trim().toLowerCase() === hostLower)
            .map((s) => s.shareName),
          'AhBiShared',
        ].filter(Boolean)
      )
    );
    if (window.ahbiShareElectron?.runPowerShell) {
      const res = await window.ahbiShareElectron.runPowerShell(
        buildHostGuestUnlockPsScript(shareNames[0] || 'AhBiShared', shareNames)
      );
      if (!res.success) {
        return {
          success: false,
          message:
            res.error ||
            tx(
              'Guest 무비밀번호 정책 개방에 실패했습니다. 관리자 권한 상태를 확인하세요.',
              'Failed to open passwordless Guest policy. Check administrator privileges.'
            ),
        };
      }
      const updatedPolicy = await this.inspectOsNetworkPolicy(resolvedNet);
      await this.persistHostPolicySnapshot(resolvedNet.hostname, updatedPolicy, resolvedNet.primaryIp);
      return {
        success: true,
        message: tx(
          '호스트 Guest(SID *-501) 무비밀번호 개방·LSA 빈 암호 해제·TCP 445 방화벽 정렬 완료',
          'Host Guest (SID *-501) passwordless unlock, LSA blank password release, and TCP 445 firewall alignment complete'
        ),
        updatedPolicy,
      };
    }
    webSimPolicyBase = {
      ...webSimPolicyBase,
      networkProfile: 'Private',
      allowInsecureGuestAuth: true,
      enableInsecureGuestLogons: true,
      guestNetworkLogonDenied: false,
      limitBlankPasswordUse: false,
      restrictNullSessAccess: false,
      restrictAnonymous: false,
      guestAccountEnabled: true,
      firewall445Allowed: true,
      ahbiFirewallRulePresent: true,
      lanmanServerRunning: true,
    };
    const updatedPolicy = await this.inspectOsNetworkPolicy(resolvedNet);
    await this.persistHostPolicySnapshot(resolvedNet.hostname, updatedPolicy, resolvedNet.primaryIp);
    return {
      success: true,
      message: tx(
        '[웹 프리뷰] 호스트 Guest 무비밀번호·SeDenyNetworkLogonRight·TCP 445 개방 시뮬레이션 적용 완료',
        '[Web Preview] Simulated host Guest passwordless, SeDenyNetworkLogonRight & TCP 445 unlock applied'
      ),
      updatedPolicy,
    };
  },

  async toggleBlockEmptyPasswordAccounts(
    block: boolean,
    shareName?: string,
    netInfo?: LocalNetworkInfo
  ): Promise<{ success: boolean; blocked: boolean; message: string; updatedPolicy?: OsNetworkPolicyStatus }> {
    if (!block) {
      const unlockRes = await this.runHostGuestUnlockDirect(shareName, netInfo);
      return {
        success: unlockRes.success,
        blocked: false,
        message: unlockRes.success
          ? tx(
              '빈 암호 계정 차단을 해제하고 upgradedHostGuestUnblock.bat 정책(LimitBlankPasswordUse=0 · Guest 활성화 · SeDenyNetworkLogonRight 정리 · TCP 445)을 적용했습니다.',
              'Unblocked empty-password accounts and applied upgradedHostGuestUnblock.bat policy (LimitBlankPasswordUse=0, Guest enabled, SeDenyNetworkLogonRight cleared, TCP 445).'
            )
          : unlockRes.message,
        updatedPolicy: unlockRes.updatedPolicy,
      };
    }

    this.clearSmartAuthCache();
    const resolvedNet = netInfo || (await this.getLocalNetworkInfo());
    if (window.ahbiShareElectron?.runPowerShell) {
      const res = await window.ahbiShareElectron.runPowerShell(buildHostEmptyPasswordBlockPsScript());
      if (!res.success) {
        return {
          success: false,
          blocked: false,
          message:
            res.error ||
            tx(
              '빈 암호 계정 네트워크 차단(LimitBlankPasswordUse=1) 적용에 실패했습니다.',
              'Failed to apply empty-password account network block (LimitBlankPasswordUse=1).'
            ),
        };
      }
      const updatedPolicy = await this.inspectOsNetworkPolicy(resolvedNet);
      await this.persistHostPolicySnapshot(resolvedNet.hostname, updatedPolicy, resolvedNet.primaryIp);
      return {
        success: true,
        blocked: true,
        message: tx(
          '빈 암호 계정(Guest 및 로컬 계정) 차단을 활성화했습니다. (LimitBlankPasswordUse=1 · Guest 비활성화)',
          'Enabled empty-password account blocking for Guest and local accounts (LimitBlankPasswordUse=1, Guest disabled).'
        ),
        updatedPolicy,
      };
    }

    webSimPolicyBase = {
      ...webSimPolicyBase,
      limitBlankPasswordUse: true,
      guestAccountEnabled: false,
      guestNetworkLogonDenied: true,
      restrictNullSessAccess: true,
      restrictAnonymous: true,
      everyoneIncludesAnonymous: false,
      allowInsecureGuestAuth: false,
      enableInsecureGuestLogons: false,
    };
    const updatedPolicy = await this.inspectOsNetworkPolicy(resolvedNet);
    await this.persistHostPolicySnapshot(resolvedNet.hostname, updatedPolicy, resolvedNet.primaryIp);
    return {
      success: true,
      blocked: true,
      message: tx(
        '[웹 프리뷰] 빈 암호 계정 차단 활성화 시뮬레이션 완료 (LimitBlankPasswordUse=1 · Guest 비활성화)',
        '[Web Preview] Simulated empty-password account block enabled (LimitBlankPasswordUse=1, Guest disabled)'
      ),
      updatedPolicy,
    };
  },

  async clearConflictingSmbSessions(
    targetHost?: string
  ): Promise<{ success: boolean; message: string }> {
    this.clearSmartAuthCache();
    const cleanHost = (targetHost || '').trim().replace(/^\\\\/, '');
    if (window.ahbiShareElectron?.runPowerShell) {
      const safeHostLiteral = cleanHost.replace(/'/g, "''");
      const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$h = '${safeHostLiteral}'
if ($h) {
  cmdkey.exe /delete:$h | Out-Null
  net.exe use "\\\\$h\\IPC$" /delete /y | Out-Null
  net.exe use "\\\\$h" /delete /y | Out-Null
}
$existing = @(net.exe use 2>&1 | Where-Object { $_ -match '\\\\\\\\' })
foreach ($line in $existing) {
  if ($line -match '(\\\\\\\\[^\\s]+)') {
    $unc = $Matches[1]
    if (-not $h -or $unc -match [regex]::Escape($h)) {
      net.exe use $unc /delete /y | Out-Null
    }
  }
}
Write-Output 'SMB_SESSION_CLEANED'
`.trim();
      const res = await window.ahbiShareElectron.runPowerShell(psScript);
      if (!res.success && !/SMB_SESSION_CLEANED/i.test(res.output || '')) {
        return {
          success: false,
          message:
            res.error ||
            tx(
              'SMB 충돌 세션/자격 증명 정리에 실패했습니다.',
              'Failed to clear conflicting SMB sessions or credentials.'
            ),
        };
      }
      return {
        success: true,
        message: cleanHost
          ? tx(
              `'${cleanHost}' 대상의 기존 SMB 세션 및 cmdkey 자격 증명 캐시를 정리했습니다.`,
              `Cleared existing SMB sessions and cmdkey credential cache for '${cleanHost}'.`
            )
          : tx(
              '기존 충돌 SMB 세션 및 자격 증명 캐시를 정리했습니다.',
              'Cleared existing conflicting SMB sessions and credential cache.'
            ),
      };
    }
    return {
      success: true,
      message: cleanHost
        ? tx(
            `[웹 프리뷰] '${cleanHost}' 대상 충돌 SMB 세션·cmdkey 캐시 정리 시뮬레이션 완료`,
            `[Web Preview] Simulated clearing SMB sessions and cmdkey cache for '${cleanHost}'`
          )
        : tx(
            '[웹 프리뷰] 충돌 SMB 세션·cmdkey 캐시 정리 시뮬레이션 완료',
            '[Web Preview] Simulated clearing conflicting SMB sessions and cmdkey cache'
          ),
    };
  },

  async selectFolder(currentPath: string): Promise<string | null> {
    if (window.ahbiShareElectron?.selectFolder) {
      const res = await window.ahbiShareElectron.selectFolder();
      return res.canceled ? null : res.path;
    }
    return currentPath || 'D:\\SharedWork';
  },

  async openLocalOrUncPath(pathToOpen: string): Promise<{ success: boolean; message: string }> {
    const target = String(pathToOpen || '').trim();
    if (!target) {
      return { success: false, message: tx('열 경로가 비어 있습니다.', 'The path to open is empty.') };
    }
    if (window.ahbiShareElectron?.openPath) {
      const res = await window.ahbiShareElectron.openPath(target);
      return {
        success: res.success,
        message: res.success
          ? tx(`Windows 탐색기에서 열었습니다: ${target}`, `Opened in Windows Explorer: ${target}`)
          : res.error || tx(`경로를 열지 못했습니다: ${target}`, `Could not open path: ${target}`),
      };
    }
    return {
      success: true,
      message: tx(
        `웹 미리보기 모드: Windows 실행 환경에서는 탐색기(${target})가 즉시 열립니다.`,
        `Web preview mode: on Windows desktop, Explorer opens (${target}) directly.`
      ),
    };
  },

  async createIpNetworkShortcut(payload: {
    targetIp: string;
    shareName?: string;
    hostName?: string;
  }): Promise<{
    success: boolean;
    shortcutPath?: string;
    fileName?: string;
    uncTarget: string;
    message: string;
  }> {
    const cleanIp = String(payload.targetIp || '').trim().replace(/^\\\\+/, '');
    const cleanShare = String(payload.shareName || '').trim().replace(/^\\+|\\+$/g, '');
    const cleanHostName = String(payload.hostName || '').trim();

    const hostErr = validateTargetHost(cleanIp);
    if (hostErr) {
      return { success: false, uncTarget: cleanIp, message: hostErr };
    }
    if (cleanShare) {
      const shareErr = validateShareName(cleanShare);
      if (shareErr) {
        return { success: false, uncTarget: `\\\\${cleanIp}\\${cleanShare}`, message: shareErr };
      }
    }

    const uncTarget = cleanShare ? `\\\\${cleanIp}\\${cleanShare}` : `\\\\${cleanIp}`;
    if (window.ahbiShareElectron?.createNetworkShortcut) {
      const res = await window.ahbiShareElectron.createNetworkShortcut({
        targetHost: cleanIp,
        ...(cleanShare ? { shareName: cleanShare } : {}),
        ...(cleanHostName ? { hostName: cleanHostName } : {}),
      });
      return {
        success: Boolean(res?.success),
        ...(res?.shortcutPath ? { shortcutPath: res.shortcutPath } : {}),
        ...(res?.fileName ? { fileName: res.fileName } : {}),
        uncTarget: res?.uncTarget || uncTarget,
        message:
          res?.message ||
          res?.error ||
          (res?.success
            ? tx(`바탕화면에 IP 바로가기(${uncTarget})를 생성했습니다.`, `Created Desktop IP shortcut (${uncTarget}).`)
            : tx(`IP 바로가기 생성에 실패했습니다: ${uncTarget}`, `Failed to create IP shortcut: ${uncTarget}`)),
      };
    }

    const previewFile = `${
      cleanHostName && cleanHostName.toLowerCase() !== cleanIp.toLowerCase()
        ? `${cleanHostName} (${cleanIp})`
        : cleanIp
    }${cleanShare ? ` - ${cleanShare}` : ''}.lnk`;
    return {
      success: true,
      fileName: previewFile,
      uncTarget,
      message: tx(
        `웹 미리보기 모드: Windows 바탕화면에 '${previewFile}' (${uncTarget}) 바로가기가 생성됩니다.`,
        `Web preview mode: '${previewFile}' (${uncTarget}) shortcut would be created on Windows Desktop.`
      ),
    };
  },

  getSavedShares(): ActiveShare[] {
    const shares = readStore<ActiveShare[]>(STORAGE_SHARES_KEY, []);
    return shares.map((s) => {
      const cachedPass = s.sourceHostName ? getCachedPassword(s.sourceHostName, s.shareName) : undefined;
      const { accessScope, strictSingleUser } = resolveScopeAndStrict(s.accessScope, s.strictSingleUser);
      const rehydratedPeers = Array.isArray(s.allowedPeers)
        ? s.allowedPeers.map((peer) => {
            const peerCachedPass =
              s.sourceHostName && peer.username
                ? getCachedPeerPassword(s.sourceHostName, s.shareName, peer.username) || peer.password
                : peer.password;
            const pDecoded = peer.connectionCode ? decodeConnectionCode(peer.connectionCode) : null;
            const pCode = encodeConnectionCode({
              v: pDecoded?.v || 1,
              hostName: pDecoded?.hostName || s.sourceHostName || '',
              ip: pDecoded?.ip || s.sourceIp || '',
              shareName: s.shareName,
              authMode: s.authMode,
              username: peer.username || pDecoded?.username,
              password: peerCachedPass || pDecoded?.password,
              createdAt: pDecoded?.createdAt || peer.createdAt || s.createdAt,
              ...(accessScope ? { accessScope } : {}),
              ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
              ...(peer.intendedClientHost || s.intendedClientHost
                ? { intendedClientHost: peer.intendedClientHost || s.intendedClientHost }
                : {}),
            });
            return {
              ...peer,
              ...(peerCachedPass ? { password: peerCachedPass } : {}),
              connectionCode: pCode,
            };
          })
        : undefined;
      if (!cachedPass && !rehydratedPeers) return s;
      const decoded = decodeConnectionCode(s.connectionCode);
      const rehydrated = encodeConnectionCode({
        v: decoded?.v || 1,
        hostName: decoded?.hostName || s.sourceHostName || '',
        ip: decoded?.ip || s.sourceIp || '',
        shareName: s.shareName,
        authMode: s.authMode,
        username: s.username || decoded?.username,
        password: cachedPass || decoded?.password,
        createdAt: decoded?.createdAt || s.createdAt,
        ...(accessScope ? { accessScope } : {}),
        ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
        ...(s.intendedClientHost || decoded?.intendedClientHost
          ? { intendedClientHost: s.intendedClientHost || decoded?.intendedClientHost }
          : {}),
      });
      return {
        ...s,
        ...(cachedPass ? { restoredPassword: cachedPass } : {}),
        ...(rehydratedPeers ? { allowedPeers: rehydratedPeers } : {}),
        connectionCode: rehydrated,
      };
    });
  },

  getSavedMounts(): MountedDrive[] {
    return readStore<MountedDrive[]>(STORAGE_MOUNTS_KEY, []);
  },

  async syncLiveState(
    netInfo: LocalNetworkInfo
  ): Promise<{ shares: ActiveShare[]; mounts: MountedDrive[]; portable: PortableLoadResult }> {
    const portable = await this.loadPortableState(netInfo);
    const savedShares = this.getSavedShares();
    const savedMounts = readStore<MountedDrive[]>(STORAGE_MOUNTS_KEY, []);
    if (!window.ahbiShareElectron?.runPowerShell) {
      return { shares: savedShares, mounts: savedMounts, portable };
    }

    try {
      const res = await window.ahbiShareElectron.runPowerShell(buildLiveStateScript());
      if (!res.success || !res.output) return { shares: savedShares, mounts: savedMounts, portable };
      const parsed = parseLastJsonObject<{
        shares?: Array<{ shareName: string; folderPath: string }>;
        mappings?: Array<{ driveLetter: string; uncPath: string; status?: string }>;
      }>(res.output);
      if (!parsed) return { shares: savedShares, mounts: savedMounts, portable };

      const liveSharesList = Array.isArray(parsed.shares) ? parsed.shares : [];
      const savedByName = new Map(savedShares.map((s) => [s.shareName.toLowerCase(), s]));
      const mergedShares: ActiveShare[] = liveSharesList.map((live) => {
        const prev = savedByName.get(live.shareName.toLowerCase());
        const expectedUnc = `\\\\${netInfo.primaryIp}\\${live.shareName}`;
        if (prev) {
          const cachedPass = prev.restoredPassword || getCachedPassword(netInfo.hostname, live.shareName);
          const nextFolderPath = live.folderPath || prev.folderPath;
          if (prev.uncPath === expectedUnc && prev.sourceIp === netInfo.primaryIp && prev.folderPath === nextFolderPath) {
            return prev;
          }
          const { accessScope, strictSingleUser } = resolveScopeAndStrict(prev.accessScope, prev.strictSingleUser);
          const updatedPeers = Array.isArray(prev.allowedPeers)
            ? prev.allowedPeers.map((peer) => {
                const pPass = peer.password || getCachedPeerPassword(netInfo.hostname, live.shareName, peer.username);
                return {
                  ...peer,
                  ...(pPass ? { password: pPass } : {}),
                  connectionCode: encodeConnectionCode({
                    v: 1,
                    hostName: netInfo.hostname,
                    ip: netInfo.primaryIp,
                    shareName: live.shareName,
                    authMode: prev.authMode,
                    username: peer.username,
                    password: prev.authMode === 'account' ? pPass : undefined,
                    createdAt: peer.createdAt || prev.createdAt,
                    ...(accessScope ? { accessScope } : {}),
                    ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
                    ...(peer.intendedClientHost || prev.intendedClientHost
                      ? { intendedClientHost: peer.intendedClientHost || prev.intendedClientHost }
                      : {}),
                  }),
                };
              })
            : undefined;
          return {
            ...prev,
            folderPath: nextFolderPath,
            uncPath: expectedUnc,
            sourceHostName: netInfo.hostname,
            sourceIp: netInfo.primaryIp,
            updatedAt: new Date().toISOString(),
            restoredPassword: cachedPass,
            ...(updatedPeers ? { allowedPeers: updatedPeers } : {}),
            connectionCode: encodeConnectionCode({
              v: 1,
              hostName: netInfo.hostname,
              ip: netInfo.primaryIp,
              shareName: live.shareName,
              authMode: prev.authMode,
              username: prev.username,
              password: prev.authMode === 'account' ? cachedPass : undefined,
              createdAt: prev.createdAt,
              ...(accessScope ? { accessScope } : {}),
              ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
              ...(prev.intendedClientHost ? { intendedClientHost: prev.intendedClientHost } : {}),
            }),
          };
        }
        const code = encodeConnectionCode({
          v: 1,
          hostName: netInfo.hostname,
          ip: netInfo.primaryIp,
          shareName: live.shareName,
          authMode: 'guest',
          createdAt: new Date().toISOString(),
        });
        return {
          shareName: live.shareName,
          folderPath: live.folderPath,
          uncPath: expectedUnc,
          authMode: 'guest',
          permission: 'full',
          createdAt: tx('기존 공유', 'Existing Share'),
          sourceHostName: netInfo.hostname,
          sourceIp: netInfo.primaryIp,
          connectionCode: code,
        };
      });

      const liveMappingsList = Array.isArray(parsed.mappings) ? parsed.mappings : [];
      const savedByDrive = new Map(savedMounts.map((m) => [m.driveLetter.toUpperCase(), m]));
      const normalizeUnc = (u: string) => u.trim().replace(/[\\/]+$/, '').toLowerCase();
      const knownSharesForMountMatch: Array<{
        shareName: string;
        sourceHostName?: string;
        sourceIp?: string;
        authMode: AuthMode;
        username?: string;
      }> = [...latestPortableDoc.shares, ...mergedShares];
      const mergedMounts: MountedDrive[] = liveMappingsList.map((live) => {
        const dl = live.driveLetter.toUpperCase();
        const prev = savedByDrive.get(dl);
        const liveStatus: 'connected' | 'disconnected' = live.status === 'OK' ? 'connected' : 'disconnected';
        if (prev && normalizeUnc(prev.uncPath) === normalizeUnc(live.uncPath)) {
          return prev.status === liveStatus ? prev : { ...prev, status: liveStatus };
        }
        const uncParts = live.uncPath.replace(/^\\\\/, '').split('\\');
        const targetHostPart = (uncParts[0] || '').trim();
        const shareNamePart = (uncParts[1] || '').trim();
        const targetHostLower = targetHostPart.toLowerCase();
        const shareNameLower = shareNamePart.toLowerCase();
        const matchedShareMeta = knownSharesForMountMatch.find(
          (entry) =>
            entry.shareName.trim().toLowerCase() === shareNameLower &&
            ((entry.sourceIp || '').trim().toLowerCase() === targetHostLower ||
              (entry.sourceHostName || '').trim().toLowerCase() === targetHostLower)
        );
        const inferredAuthMode: AuthMode = matchedShareMeta?.authMode === 'account' ? 'account' : 'guest';
        return {
          driveLetter: dl,
          uncPath: live.uncPath,
          targetHost: targetHostPart,
          shareName: shareNamePart,
          authMode: inferredAuthMode,
          ...(inferredAuthMode === 'account' && matchedShareMeta?.username
            ? { username: matchedShareMeta.username }
            : {}),
          mountedAt: tx('기존 연결', 'Existing Mount'),
          status: liveStatus,
        };
      });

      writeStore(
        STORAGE_SHARES_KEY,
        mergedShares.map((s) => sanitizeLocalShareForStorage(s, netInfo))
      );
      writeStore(STORAGE_MOUNTS_KEY, mergedMounts);

      // Update portable JSON ONLY if this current PC has live shares OR previously stored shares for itself
      const hostLower = netInfo.hostname.trim().toLowerCase();
      const prevSameHostCount = latestPortableDoc.shares.filter(
        (entry) => (entry.sourceHostName || '').trim().toLowerCase() === hostLower
      ).length;
      if (mergedShares.length > 0 || prevSameHostCount > 0) {
        await this.persistPortableHostShares(mergedShares, netInfo);
      }

      return {
        shares: mergedShares,
        mounts: mergedMounts,
        portable: { success: true, document: latestPortableDoc, status: latestPortableStatus },
      };
    } catch {
      return { shares: savedShares, mounts: savedMounts, portable };
    }
  },

  async runHostOneClick(
    config: HostConfig,
    netInfo: LocalNetworkInfo,
    onProgress: (steps: PipelineStep[]) => void
  ): Promise<{ success: boolean; share?: ActiveShare; steps: PipelineStep[]; portableStatus?: PortableStorageStatus }> {
    const cleanShareName = config.shareName.trim() || 'AhBiShared';
    const cleanShareLower = cleanShareName.toLowerCase();
    const { accessScope, strictSingleUser } =
      config.authMode === 'account'
        ? resolveScopeAndStrict(config.accessScope || 'standard', config.strictSingleUser)
        : { accessScope: undefined, strictSingleUser: undefined };
    const effectiveIntendedHost = (config.intendedClientHost || '').trim() || undefined;

    if (config.authMode === 'account' && accessScope === 'multi_peer') {
      const peersInput = Array.isArray(config.allowedPeers) ? config.allowedPeers : [];
      let invalidReason: string | null = null;
      if (peersInput.length === 0) {
        invalidReason = tx(
          '팀원 격리 공유 모드에서는 최소 1명 이상의 팀원 계정이 필요합니다.',
          'Multi-peer isolated mode requires at least 1 peer account grant.'
        );
      } else {
        const seenLower = new Set<string>();
        const allowSingleFallback = peersInput.length === 1;
        for (let i = 0; i < peersInput.length; i++) {
          const p = peersInput[i];
          const pUser = String(p?.username || '').trim();
          const uErr = validateAccountUsername(pUser);
          if (uErr) {
            invalidReason = `#${i + 1}: ${uErr}`;
            break;
          }
          const lower = pUser.toLowerCase();
          if (seenLower.has(lower)) {
            invalidReason = tx(
              `중복된 팀원 계정 ID('${pUser}')가 있습니다. 팀원별 고유 ID를 사용하세요.`,
              `Duplicate peer account ID '${pUser}'. Assign a unique ID per peer.`
            );
            break;
          }
          seenLower.add(lower);
          const pPwd = p?.password || (allowSingleFallback ? config.password : '') || '';
          if (pPwd.length < 4) {
            invalidReason = tx(
              `팀원 #${i + 1}(${pUser})의 비밀번호를 4자 이상 입력하세요.`,
              `Peer #${i + 1} (${pUser}) password must be at least 4 characters.`
            );
            break;
          }
        }
      }
      if (invalidReason) {
        const failStep: PipelineStep = {
          id: 'h_validate_multi_peer',
          title: tx('팀원 격리 계정 검증', 'Validate Multi-Peer Grants'),
          detail: tx('팀원별 고유 계정 ID·중복 여부·비밀번호 4자 이상을 검증합니다.', 'Validates unique peer IDs and 4+ character passwords.'),
          status: 'error',
          error: invalidReason,
        };
        onProgress([failStep]);
        return { success: false, steps: [failStep] };
      }
    }

    const existingBefore = this.getSavedShares();
    const previousSameShare = existingBefore.find((s) => s.shareName.toLowerCase() === cleanShareLower);
    const otherSharesUsernames = new Set<string>();
    for (const s of existingBefore) {
      if (s.shareName.toLowerCase() === cleanShareLower) continue;
      if (s.username) otherSharesUsernames.add(s.username.trim().toLowerCase());
      for (const p of s.allowedPeers || []) {
        if (p.username) otherSharesUsernames.add(p.username.trim().toLowerCase());
      }
    }

    const activeAccountUsernames = new Set<string>();
    if (config.authMode === 'account') {
      if (accessScope === 'multi_peer' && Array.isArray(config.allowedPeers) && config.allowedPeers.length > 0) {
        for (const p of config.allowedPeers) {
          if (p.username.trim()) activeAccountUsernames.add(p.username.trim().toLowerCase());
        }
      } else if (config.username.trim()) {
        activeAccountUsernames.add(config.username.trim().toLowerCase());
      }
    }
    const revokedPeerUsers: string[] = [];
    if (previousSameShare) {
      const prevNames = [
        previousSameShare.username || '',
        ...(previousSameShare.allowedPeers || []).map((p) => p.username),
      ];
      for (const prevName of prevNames) {
        const cleanPrev = prevName.trim();
        if (!cleanPrev || !/^ABPeer_[A-Za-z0-9_]+$/i.test(cleanPrev)) continue;
        const lowerPrev = cleanPrev.toLowerCase();
        if (!activeAccountUsernames.has(lowerPrev) && !otherSharesUsernames.has(lowerPrev)) {
          revokedPeerUsers.push(cleanPrev);
        }
      }
    }

    const definitions = buildHostStepScripts(config, netInfo.osEra, { revokedPeerUsers });
    const steps: PipelineStep[] = definitions.map((d) => ({
      id: d.id,
      title: d.title,
      detail: d.detail,
      status: 'idle',
    }));
    onProgress([...steps]);

    for (let i = 0; i < definitions.length; i++) {
      steps[i].status = 'running';
      onProgress([...steps]);
      const t0 = performance.now();

      if (window.ahbiShareElectron?.runPowerShell) {
        const res = await window.ahbiShareElectron.runPowerShell(definitions[i].script);
        steps[i].durationMs = Math.round(performance.now() - t0);
        if (!res.success) {
          steps[i].status = 'error';
          steps[i].error = res.error || 'PowerShell execution failed';
          steps[i].output = res.output;
          onProgress([...steps]);
          return { success: false, steps };
        }
        steps[i].status = 'success';
        steps[i].output = res.output || tx('완료', 'Done');
      } else {
        await new Promise((r) => setTimeout(r, 170));
        steps[i].durationMs = Math.round(performance.now() - t0);
        steps[i].status = 'success';
        steps[i].output = tx(`[시뮬레이션 완료] ${definitions[i].title}`, `[Simulation Done] ${definitions[i].title}`);
        if (i === definitions.length - 1) {
          webSimPolicyBase = {
            ...webSimPolicyBase,
            networkProfile: 'Private',
            firewall445Allowed: true,
            ahbiFirewallRulePresent: true,
            ...(config.authMode === 'guest'
              ? {
                  guestAccountEnabled: true,
                  guestNetworkLogonDenied: false,
                  limitBlankPasswordUse: false,
                  restrictNullSessAccess: false,
                  restrictAnonymous: false,
                  everyoneIncludesAnonymous: true,
                  smbServerSigningRequired: false,
                }
              : {}),
          };
        }
      }
      onProgress([...steps]);
    }

    const nowCreatedAt = formatLocaleTime();
    const nowIso = new Date().toISOString();

    let builtPeers: PeerAccountGrant[] | undefined;
    let primaryUser = config.authMode === 'account' ? config.username.trim() : '';
    let primaryPass = config.authMode === 'account' ? config.password : undefined;
    let primaryPermission = config.permission;

    if (config.authMode === 'account' && accessScope === 'multi_peer' && Array.isArray(config.allowedPeers) && config.allowedPeers.length > 0) {
      const validPeersInput = config.allowedPeers.filter((p) => Boolean(p.username.trim()));
      const allowSinglePeerPwdFallback = validPeersInput.length === 1;
      builtPeers = validPeersInput.map((p, idx) => {
          const pUser = p.username.trim();
          const pPass = p.password || (allowSinglePeerPwdFallback ? config.password : '') || '';
          const pIntended = (p.intendedClientHost || effectiveIntendedHost || '').trim() || undefined;
          if (pPass) {
            setCachedPeerPassword(netInfo.hostname, cleanShareName, pUser, pPass);
          }
          const pCode = encodeConnectionCode({
            v: 1,
            hostName: netInfo.hostname,
            ip: netInfo.primaryIp,
            shareName: cleanShareName,
            authMode: 'account',
            username: pUser,
            password: pPass || undefined,
            createdAt: p.createdAt || nowIso,
            accessScope: 'multi_peer',
            strictSingleUser: false,
            ...(pIntended ? { intendedClientHost: pIntended } : {}),
          });
          return {
            id: p.id || `peer-${idx + 1}`,
            username: pUser,
            password: pPass || undefined,
            permission: p.permission === 'read' ? 'read' : 'full',
            ...(pIntended ? { intendedClientHost: pIntended } : {}),
            createdAt: p.createdAt || nowIso,
            connectionCode: pCode,
          };
        });
      if (builtPeers.length > 0) {
        primaryUser = builtPeers[0].username;
        primaryPass = builtPeers[0].password;
        primaryPermission = builtPeers[0].permission;
      }
    }

    if (primaryPass) {
      setCachedPassword(netInfo.hostname, cleanShareName, primaryPass);
    }

    const code =
      builtPeers?.[0]?.connectionCode ||
      encodeConnectionCode({
        v: 1,
        hostName: netInfo.hostname,
        ip: netInfo.primaryIp,
        shareName: cleanShareName,
        authMode: config.authMode,
        username: config.authMode === 'account' ? primaryUser || undefined : undefined,
        password: primaryPass,
        createdAt: nowIso,
        ...(accessScope ? { accessScope } : {}),
        ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
        ...(effectiveIntendedHost ? { intendedClientHost: effectiveIntendedHost } : {}),
      });

    const ttlMinutes = typeof config.ttlMinutes === 'number' && config.ttlMinutes > 0 ? config.ttlMinutes : undefined;
    const expiresAt = ttlMinutes ? new Date(Date.now() + ttlMinutes * 60_000).toISOString() : undefined;
    const autoRevokeOnExpiry = ttlMinutes ? Boolean(config.autoRevokeOnExpiry) : undefined;

    const normalizedFolder = (config.folderPath.trim() || 'C:\\AhBiShared').replace(/\//g, '\\').replace(/\\+$/, '');
    const newShare: ActiveShare = {
      shareName: cleanShareName,
      folderPath: /^[A-Za-z]:$/.test(normalizedFolder) ? `${normalizedFolder}\\` : normalizedFolder,
      uncPath: `\\\\${netInfo.primaryIp}\\${cleanShareName}`,
      authMode: config.authMode,
      permission: primaryPermission,
      username: config.authMode === 'account' ? primaryUser || undefined : undefined,
      createdAt: nowCreatedAt,
      connectionCode: code,
      sourceHostName: netInfo.hostname,
      sourceIp: netInfo.primaryIp,
      updatedAt: nowIso,
      ...(ttlMinutes ? { ttlMinutes, expiresAt, autoRevokeOnExpiry } : {}),
      ...(accessScope ? { accessScope } : {}),
      ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
      ...(effectiveIntendedHost ? { intendedClientHost: effectiveIntendedHost } : {}),
      ...(builtPeers ? { allowedPeers: builtPeers } : {}),
      restoredPassword: primaryPass,
    };

    const existing = this.getSavedShares();
    const updated = [newShare, ...existing.filter((s) => s.shareName.toLowerCase() !== newShare.shareName.toLowerCase())];
    writeStore(
      STORAGE_SHARES_KEY,
      updated.map((s) => sanitizeLocalShareForStorage(s, netInfo))
    );

    const portableSave = await this.persistPortableHostShares(updated, netInfo);
    this.clearSmartAuthCache();

    return { success: true, share: newShare, steps, portableStatus: portableSave.status };
  },

  async removeHostShare(shareName: string, netInfo?: LocalNetworkInfo): Promise<ActiveShare[]> {
    const targetLower = shareName.toLowerCase();
    const beforeShares = this.getSavedShares();
    const removedShare = beforeShares.find((s) => s.shareName.toLowerCase() === targetLower);
    const updated = beforeShares.filter((s) => s.shareName.toLowerCase() !== targetLower);

    if (window.ahbiShareElectron?.runPowerShell) {
      const safe = shareName.replace(/'/g, "''");
      const psErrPrefix = tx('공유 해제 실패', 'Failed to remove share').replace(/'/g, "''");
      const res = await window.ahbiShareElectron.runPowerShell(`
        $p_share = '${safe}'
        if (Get-Command Get-SmbShare -ErrorAction SilentlyContinue) {
          if (Get-SmbShare -Name $p_share -ErrorAction SilentlyContinue) {
            Remove-SmbShare -Name $p_share -Force -ErrorAction Stop
          }
        } else {
          try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
          $script:__rmOut = (& net.exe share $p_share /delete /y 2>&1) -join ' '
          $rmCode = $LASTEXITCODE
          try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
          if ($rmCode -ne 0) {
            $stillShared = (& net.exe share 2>$null | Where-Object { $_ -match ('^' + [regex]::Escape($p_share) + '\\s+') })
            if ($stillShared) { throw ("${psErrPrefix} (" + $p_share + "): " + $script:__rmOut) }
          }
        }
        Write-Output "Removed share"
      `.trim());
      if (!res.success) {
        throw new Error(res.error || tx(`'${shareName}' 공유 해제 실패`, `Failed to remove share '${shareName}'`));
      }

      if (removedShare) {
        const remainingUsers = new Set<string>();
        for (const rem of updated) {
          if (rem.username) remainingUsers.add(rem.username.trim().toLowerCase());
          for (const p of rem.allowedPeers || []) {
            if (p.username) remainingUsers.add(p.username.trim().toLowerCase());
          }
        }
        const unusedPeers = [
          removedShare.username || '',
          ...(removedShare.allowedPeers || []).map((p) => p.username),
        ]
          .map((u) => u.trim())
          .filter((u) => /^ABPeer_[A-Za-z0-9_]+$/i.test(u) && !remainingUsers.has(u.toLowerCase()));
        const normRemovedFolder = removedShare.folderPath.trim().replace(/[\\/]+$/, '').toLowerCase();
        const hasOtherIsolatedOnSameFolder = updated.some(
          (rem) =>
            rem.folderPath.trim().replace(/[\\/]+$/, '').toLowerCase() === normRemovedFolder &&
            rem.authMode === 'account' &&
            (rem.accessScope === 'single_peer' || rem.accessScope === 'multi_peer' || Boolean(rem.strictSingleUser))
        );
        const wasIsolated =
          removedShare.authMode === 'account' &&
          (removedShare.accessScope === 'single_peer' ||
            removedShare.accessScope === 'multi_peer' ||
            Boolean(removedShare.strictSingleUser));
        if (unusedPeers.length > 0) {
          try {
            await window.ahbiShareElectron.runPowerShell(
              buildRemovePeerUsersScript(unusedPeers, removedShare.folderPath, {
                excludeUsers: Array.from(remainingUsers),
                restoreInheritance: !hasOtherIsolatedOnSameFolder,
              })
            );
          } catch {}
        } else if (wasIsolated && !hasOtherIsolatedOnSameFolder && removedShare.folderPath) {
          try {
            await window.ahbiShareElectron.runPowerShell(
              buildRestoreFolderInheritanceScript(removedShare.folderPath, {
                excludeUsers: Array.from(remainingUsers),
              })
            );
          } catch {}
        }
      }
    }
    if (netInfo) {
      runtimeSharePasswordCache.delete(cacheKeyForShare(netInfo.hostname, shareName));
      if (removedShare?.allowedPeers) {
        for (const peer of removedShare.allowedPeers) {
          if (peer.username) {
            runtimeSharePasswordCache.delete(
              cacheKeyForShare(netInfo.hostname, `${shareName}::${peer.username.trim()}`)
            );
          }
        }
      }
      writeStore(
        STORAGE_SHARES_KEY,
        updated.map((s) => sanitizeLocalShareForStorage(s, netInfo))
      );
      await this.persistPortableHostShares(updated, netInfo);
    } else {
      writeStore(STORAGE_SHARES_KEY, updated);
    }
    this.clearSmartAuthCache();
    return updated;
  },

  async scanLanPeers(netInfo: LocalNetworkInfo): Promise<DiscoveredPeer[]> {
    if (window.ahbiShareElectron?.scanLanPeers) {
      const res = await window.ahbiShareElectron.scanLanPeers(netInfo.subnetPrefix);
      return res.peers || [];
    }

    await new Promise((r) => setTimeout(r, 450));
    const localShares = this.getSavedShares();
    const peers: DiscoveredPeer[] = [...getDefaultMockPeers()];

    if (localShares.length > 0) {
      const shareCodes: Record<string, string> = {};
      for (const sh of localShares) {
        shareCodes[sh.shareName] = sh.connectionCode;
      }
      peers.unshift({
        hostName: netInfo.hostname,
        ipAddress: netInfo.primaryIp,
        latencyMs: 1,
        smbPortOpen: true,
        availableShares: localShares.map((s) => s.shareName),
        authModeHint: localShares[0].authMode,
        shareCodes,
        lastSeen: tx('방금 전', 'Just now'),
      });
    }
    return peers;
  },

  async runClientOneClick(
    config: ClientTargetConfig,
    onProgress: (steps: PipelineStep[]) => void,
    osEra?: WindowsNetworkEra
  ): Promise<{ success: boolean; mount?: MountedDrive; steps: PipelineStep[] }> {
    let resolvedTargetHostName = (config.targetHostName || '').trim();
    if (!resolvedTargetHostName) {
      const tgtLower = (config.targetHost || '').trim().toLowerCase();
      const matchedShare = (latestPortableDoc.shares || []).find(
        (s) =>
          (s.sourceIp || '').trim().toLowerCase() === tgtLower ||
          (s.sourceHostName || '').trim().toLowerCase() === tgtLower
      );
      if (matchedShare?.sourceHostName) {
        resolvedTargetHostName = matchedShare.sourceHostName.trim();
      } else {
        const matchedSnap = Object.values(latestPortableDoc.hostPolicies || {}).find(
          (h) =>
            (h.sourceIp || '').trim().toLowerCase() === tgtLower ||
            (h.hostName || '').trim().toLowerCase() === tgtLower
        );
        if (matchedSnap?.hostName) {
          resolvedTargetHostName = matchedSnap.hostName.trim();
        }
      }
    }
    const effectiveConfig: ClientTargetConfig =
      resolvedTargetHostName &&
      resolvedTargetHostName.toLowerCase() !== (config.targetHost || '').trim().toLowerCase()
        ? { ...config, targetHostName: resolvedTargetHostName }
        : config;
    const definitions = buildClientStepScripts(effectiveConfig, osEra);
    const steps: PipelineStep[] = definitions.map((d) => ({
      id: d.id,
      title: d.title,
      detail: d.detail,
      status: 'idle',
    }));
    onProgress([...steps]);

    for (let i = 0; i < definitions.length; i++) {
      steps[i].status = 'running';
      onProgress([...steps]);
      const t0 = performance.now();

      if (window.ahbiShareElectron?.runPowerShell) {
        const res = await window.ahbiShareElectron.runPowerShell(definitions[i].script);
        steps[i].durationMs = Math.round(performance.now() - t0);
        if (!res.success) {
          steps[i].status = 'error';
          steps[i].error = res.error || 'Client command failed';
          steps[i].output = res.output;
          onProgress([...steps]);
          return { success: false, steps };
        }
        steps[i].status = 'success';
        steps[i].output = res.output || tx('완료', 'Done');
      } else {
        await new Promise((r) => setTimeout(r, 170));
        steps[i].durationMs = Math.round(performance.now() - t0);
        steps[i].status = 'success';
        steps[i].output = tx(`[시뮬레이션 완료] ${definitions[i].title}`, `[Simulation Done] ${definitions[i].title}`);
      }
      onProgress([...steps]);
    }

    const normalizedDrive = (config.driveLetter || 'Z:').replace(/:?$/, ':').toUpperCase();
    const trimmedHost = config.targetHost.trim();
    const trimmedShare = config.shareName.trim();
    const trimmedUser = config.authMode === 'account' ? config.username.trim() : '';
    if (config.authMode === 'account' && config.password) {
      setCachedPassword(trimmedHost, trimmedShare, config.password);
    }
    const mount: MountedDrive = {
      driveLetter: normalizedDrive,
      uncPath: `\\\\${trimmedHost}\\${trimmedShare}`,
      targetHost: trimmedHost,
      shareName: trimmedShare,
      authMode: config.authMode,
      ...(trimmedUser ? { username: trimmedUser } : {}),
      mountedAt: formatLocaleTime(),
      status: 'connected',
    };

    const existing = readStore<MountedDrive[]>(STORAGE_MOUNTS_KEY, []);
    const updated = [mount, ...existing.filter((m) => m.driveLetter !== normalizedDrive)];
    writeStore(STORAGE_MOUNTS_KEY, updated);

    await this.persistPortableLastClientTarget(config);
    this.clearSmartAuthCache(trimmedHost, trimmedShare);

    return { success: true, mount, steps };
  },

  async unmountDrive(driveLetter: string): Promise<MountedDrive[]> {
    const clean = driveLetter.trim().replace(/:?$/, ':').toUpperCase();
    if (window.ahbiShareElectron?.runPowerShell) {
      const safeDrive = clean.replace(/'/g, "''");
      const psUnmountErr = tx('드라이브 연결 해제 실패', 'Failed to disconnect drive').replace(/'/g, "''");
      const res = await window.ahbiShareElectron.runPowerShell(`
        $p_drive = '${safeDrive}'
        if (Get-Command Remove-SmbMapping -ErrorAction SilentlyContinue) {
          Remove-SmbMapping -LocalPath $p_drive -Force -UpdateProfile -ErrorAction SilentlyContinue | Out-Null
        }
        try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
        $script:__netDelOut = (& net.exe use $p_drive /delete /y 2>&1) -join ' '
        $delCode = $LASTEXITCODE
        try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
        if ($delCode -ne 0) {
          $stillExists = $false
          if (Get-Command Get-SmbMapping -ErrorAction SilentlyContinue) {
            $stillExists = [bool](Get-SmbMapping -LocalPath $p_drive -ErrorAction SilentlyContinue)
          } else {
            $stillExists = Test-Path ($p_drive + '\\')
          }
          if ($stillExists) { throw ("${psUnmountErr} (" + $p_drive + "): " + $script:__netDelOut) }
        }
        Write-Output "Disconnected drive"
      `.trim());
      if (!res.success) {
        throw new Error(res.error || tx(`${clean} 드라이브 연결 해제 실패`, `Failed to disconnect drive ${clean}`));
      }
    }
    const updated = readStore<MountedDrive[]>(STORAGE_MOUNTS_KEY, []).filter((m) => m.driveLetter.toUpperCase() !== clean);
    writeStore(STORAGE_MOUNTS_KEY, updated);
    this.clearSmartAuthCache();
    return updated;
  },

  async rollbackPolicies(scope: 'host' | 'client', netInfo?: LocalNetworkInfo): Promise<{ success: boolean; message: string }> {
    this.clearSmartAuthCache();
    if (window.ahbiShareElectron?.runPowerShell) {
      const res = await window.ahbiShareElectron.runPowerShell(buildRollbackScript(scope));
      if (!res.success) {
        return {
          success: false,
          message: res.error || tx('원복 명령 실행 실패', 'Failed to execute rollback command'),
        };
      }
      if (scope === 'host') {
        writeStore(STORAGE_SHARES_KEY, []);
        if (netInfo) await this.persistPortableHostShares([], netInfo);
      } else {
        writeStore(STORAGE_MOUNTS_KEY, []);
      }
      return {
        success: true,
        message: res.output || tx('보안 기본값으로 원상복구되었습니다.', 'Restored to security defaults.'),
      };
    }
    await new Promise((r) => setTimeout(r, 300));
    if (scope === 'host') {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        smbServerSigningRequired: true,
        localAccountTokenFilterEnabled: false,
        limitBlankPasswordUse: true,
        restrictNullSessAccess: true,
        restrictAnonymous: true,
        everyoneIncludesAnonymous: false,
        guestNetworkLogonDenied: true,
        guestAccountEnabled: false,
        smbEncryptData: false,
        smbRejectUnencryptedAccess: false,
        ahbiFirewallRulePresent: false,
      };
      writeStore(STORAGE_SHARES_KEY, []);
      if (netInfo) await this.persistPortableHostShares([], netInfo);
    } else {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        smbClientSigningRequired: true,
        allowInsecureGuestAuth: false,
        enableInsecureGuestLogons: false,
      };
      writeStore(STORAGE_MOUNTS_KEY, []);
    }
    return {
      success: true,
      message: scope === 'host'
        ? tx(
            '호스트 공유폴더 해제, 방화벽 폐쇄 및 LSA 익명 차단 정책을 기본값으로 원복했습니다.',
            'Removed host shares, closed firewall rule, and restored LSA anonymous block defaults.'
          )
        : tx(
            '클라이언트 네트워크 드라이브 해제 및 비인증 게스트 접속 차단을 기본값으로 원복했습니다.',
            'Disconnected client network drives and restored insecure guest logon blocking defaults.'
          ),
    };
  },

  async runDiagnostics(): Promise<DiagnosticCheck[]> {
    if (window.ahbiShareElectron?.runPowerShell) {
      const res = await window.ahbiShareElectron.runPowerShell(buildNetworkDiagnosticScript());
      if (res.success && res.output) {
        const d = parseLastJsonObject<{ LanmanWorkstation?: string; LanmanServer?: string; FDResPub?: string }>(res.output);
        if (d) {
          return [
            {
              id: 'ws',
              label: tx('LanmanWorkstation (클라이언트)', 'LanmanWorkstation (Client)'),
              status: d.LanmanWorkstation === 'Running' ? 'pass' : 'warn',
              detail: tx(`서비스 상태: ${d.LanmanWorkstation || 'Unknown'}`, `Service status: ${d.LanmanWorkstation || 'Unknown'}`),
            },
            {
              id: 'srv',
              label: tx('LanmanServer (호스트)', 'LanmanServer (Host)'),
              status: d.LanmanServer === 'Running' ? 'pass' : 'warn',
              detail: tx(`서비스 상태: ${d.LanmanServer || 'Unknown'}`, `Service status: ${d.LanmanServer || 'Unknown'}`),
            },
            {
              id: 'fd',
              label: tx('FDResPub (네트워크 탐색 게시)', 'FDResPub (Network Discovery)'),
              status: d.FDResPub === 'Running' ? 'pass' : 'warn',
              detail: tx(`서비스 상태: ${d.FDResPub || 'Unknown'}`, `Service status: ${d.FDResPub || 'Unknown'}`),
            },
            {
              id: 'dns',
              label: tx('DNS & ARP 테이블 캐시 초기화', 'DNS & ARP Cache Flush'),
              status: 'pass',
              detail: tx('ipconfig /flushdns 및 arp -d * 완료', 'Completed ipconfig /flushdns and arp -d *'),
            },
          ];
        }
      }
    }
    await new Promise((r) => setTimeout(r, 420));
    return [
      {
        id: 'ws',
        label: tx('LanmanWorkstation (SMB 클라이언트)', 'LanmanWorkstation (SMB Client)'),
        status: 'pass',
        detail: tx('Running · SMB 2.0/3.1.1 협상 활성', 'Running · SMB 2.0/3.1.1 negotiation active'),
      },
      {
        id: 'srv',
        label: tx('LanmanServer (SMB 파일 서버)', 'LanmanServer (SMB File Server)'),
        status: 'pass',
        detail: tx('Running · TCP 445 리스닝 정상', 'Running · TCP 445 listening normally'),
      },
      {
        id: 'fd',
        label: tx('FDResPub / fdPHost (네트워크 탐색)', 'FDResPub / fdPHost (Network Discovery)'),
        status: 'pass',
        detail: tx('Running · WS-Discovery 브로드캐스트 활성', 'Running · WS-Discovery broadcast active'),
      },
      {
        id: 'dns',
        label: tx('DNS & ARP 캐시 리프레시', 'DNS & ARP Cache Refresh'),
        status: 'pass',
        detail: tx('이름 해석 및 ARP 캐시 초기화 완료', 'Name resolution and ARP cache flushed'),
      },
    ];
  },

  async pingHost(
    target: string,
    peers: DiscoveredPeer[] = [],
    netInfo?: LocalNetworkInfo
  ): Promise<PingHostResult> {
    const cleanTarget = target.trim();
    const targetErr = validateTargetHost(cleanTarget);
    if (targetErr) {
      throw new Error(targetErr);
    }

    if (window.ahbiShareElectron?.pingHost) {
      return await window.ahbiShareElectron.pingHost(cleanTarget);
    }

    await new Promise((r) => setTimeout(r, 260));
    const lower = cleanTarget.toLowerCase();
    const matchedPeer = peers.find(
      (p) => p.ipAddress.toLowerCase() === lower || p.hostName.toLowerCase() === lower
    );
    const isSelf =
      netInfo &&
      (netInfo.primaryIp.toLowerCase() === lower ||
        netInfo.hostname.toLowerCase() === lower ||
        lower === '127.0.0.1' ||
        lower === 'localhost');

    const baseLatency = matchedPeer ? matchedPeer.latencyMs : isSelf ? 1 : 3;
    const resolvedIp = matchedPeer
      ? matchedPeer.ipAddress
      : isSelf
        ? netInfo?.primaryIp || '127.0.0.1'
        : /^\d+\.\d+\.\d+\.\d+$/.test(cleanTarget)
          ? cleanTarget
          : undefined;
    const sameSubnet =
      Boolean(resolvedIp && netInfo?.subnetPrefix && resolvedIp.startsWith(`${netInfo.subnetPrefix}.`)) ||
      Boolean(matchedPeer) ||
      Boolean(isSelf);

    return {
      target: cleanTarget,
      resolvedIp,
      reachable: sameSubnet,
      avgLatencyMs: sameSubnet ? baseLatency : null,
      minLatencyMs: sameSubnet ? Math.max(1, baseLatency - 1) : null,
      maxLatencyMs: sameSubnet ? baseLatency + 1 : null,
      packetLossPct: sameSubnet ? 0 : 100,
      smbPortOpen: sameSubnet && (matchedPeer ? matchedPeer.smbPortOpen : true),
      detail: sameSubnet
        ? tx(
            `웹 프리뷰 시뮬레이션: ${cleanTarget} 응답(${baseLatency}ms) 및 SMB 포트 445 개방 확인.`,
            `Web preview simulation: ${cleanTarget} replied (${baseLatency}ms) and SMB port 445 is open.`
          )
        : tx(
            `웹 프리뷰 시뮬레이션: ${cleanTarget}은 현재 서브넷(${netInfo?.subnetPrefix || '192.168.0'}.x) 외부이거나 응답이 없습니다.`,
            `Web preview simulation: ${cleanTarget} is outside the current subnet (${netInfo?.subnetPrefix || '192.168.0'}.x) or unreachable.`
          ),
      checkedAt: formatSnapshotTimestamp(new Date().toISOString()),
    };
  },

  async inspectOsNetworkPolicy(netInfo?: LocalNetworkInfo): Promise<OsNetworkPolicyStatus> {
    if (window.ahbiShareElectron?.runPowerShell) {
      const res = await window.ahbiShareElectron.runPowerShell(buildOsNetworkPolicyInspectScript());
      if (res.success && res.output) {
        const parsed = parseLastJsonObject<Partial<OsNetworkPolicyStatus> & { recentHotfixIds?: string[] | string }>(res.output);
        if (parsed) {
          const build = Number(parsed.osBuild) || netInfo?.osBuild || 26100;
          const disp = parsed.osDisplayVersion || netInfo?.osDisplayVersion || '';
          const era = classifyOsEra(build, disp);
          const hotfixes = Array.isArray(parsed.recentHotfixIds)
            ? parsed.recentHotfixIds.map(String)
            : typeof parsed.recentHotfixIds === 'string' && parsed.recentHotfixIds
              ? [parsed.recentHotfixIds]
              : [];
          const smb1Feat: 'Enabled' | 'Disabled' | 'Unknown' =
            parsed.smb1ClientFeatureState === 'Enabled'
              ? 'Enabled'
              : parsed.smb1ClientFeatureState === 'Disabled'
                ? 'Disabled'
                : 'Unknown';
          const base = {
            osProductName: parsed.osProductName || netInfo?.osProductName || 'Windows',
            osDisplayVersion:
              disp ||
              (build > 0 && build < 9200
                ? 'SP1'
                : build >= 9200 && build < 9600
                  ? '8.0'
                  : build >= 9600 && build < 10240
                    ? '8.1'
                    : era === 'win11_25_26h2'
                      ? '25H2/26H2'
                      : era === 'win11_24h2'
                        ? '24H2'
                        : '22H2'),
            osBuild: build,
            osEra: era,
            osEditionId: parsed.osEditionId || 'Professional',
            osUbr: typeof parsed.osUbr === 'number' ? parsed.osUbr : null,
            recentHotfixIds: hotfixes,
            localAccountTokenFilterEnabled: Boolean(parsed.localAccountTokenFilterEnabled),
            smb1ClientFeatureState: smb1Feat,
            msaPinOnlyRisk: Boolean(parsed.msaPinOnlyRisk),
            networkProfile: parsed.networkProfile || 'Unknown',
            smb1Enabled: Boolean(parsed.smb1Enabled),
            smbServerSigningRequired: Boolean(parsed.smbServerSigningRequired),
            smbClientSigningRequired: Boolean(parsed.smbClientSigningRequired),
            allowInsecureGuestAuth: Boolean(parsed.allowInsecureGuestAuth),
            enableInsecureGuestLogons: Boolean(parsed.enableInsecureGuestLogons),
            guestNetworkLogonDenied: Boolean(parsed.guestNetworkLogonDenied),
            limitBlankPasswordUse:
              typeof parsed.limitBlankPasswordUse === 'boolean' ? parsed.limitBlankPasswordUse : undefined,
            restrictNullSessAccess:
              typeof parsed.restrictNullSessAccess === 'boolean' ? parsed.restrictNullSessAccess : undefined,
            restrictAnonymous:
              typeof parsed.restrictAnonymous === 'boolean' ? parsed.restrictAnonymous : undefined,
            everyoneIncludesAnonymous:
              typeof parsed.everyoneIncludesAnonymous === 'boolean'
                ? parsed.everyoneIncludesAnonymous
                : undefined,
            guestAccountEnabled:
              typeof parsed.guestAccountEnabled === 'boolean' ? parsed.guestAccountEnabled : undefined,
            firewall445Allowed:
              typeof parsed.firewall445Allowed === 'boolean' ? parsed.firewall445Allowed : undefined,
            ahbiFirewallRulePresent:
              typeof parsed.ahbiFirewallRulePresent === 'boolean' ? parsed.ahbiFirewallRulePresent : undefined,
            lmCompatibilityLevel: parsed.lmCompatibilityLevel ?? null,
            ntlmRestrictOutbound: parsed.ntlmRestrictOutbound ?? null,
            netbiosEnabled: Boolean(parsed.netbiosEnabled),
            smbEncryptData: Boolean(parsed.smbEncryptData),
            smbRejectUnencryptedAccess: Boolean(parsed.smbRejectUnencryptedAccess),
            smb2Enabled: parsed.smb2Enabled !== undefined ? Boolean(parsed.smb2Enabled) : true,
            smb1ServerEnabled: Boolean(parsed.smb1ServerEnabled),
            lanmanServerRunning: Boolean(parsed.lanmanServerRunning),
            lanmanWorkstationRunning: Boolean(parsed.lanmanWorkstationRunning),
            fdResPubRunning: Boolean(parsed.fdResPubRunning),
            rpcAuthnLevelPrivacyDisabled: Boolean(parsed.rpcAuthnLevelPrivacyDisabled),
            rpcUseNamedPipeProtocol: Boolean(parsed.rpcUseNamedPipeProtocol),
            rpcProtocols: parsed.rpcProtocols ?? null,
            pointAndPrintRelaxed: Boolean(parsed.pointAndPrintRelaxed),
            printSpoolerRunning: parsed.printSpoolerRunning ?? true,
            pendingRebootFlag: Boolean(parsed.pendingRebootFlag),
            forceGuest: typeof parsed.forceGuest === 'boolean' ? parsed.forceGuest : undefined,
            minimumPasswordLength:
              typeof parsed.minimumPasswordLength === 'number' ? parsed.minimumPasswordLength : null,
            smbBlockNtlm: typeof parsed.smbBlockNtlm === 'boolean' ? parsed.smbBlockNtlm : undefined,
            smbRequireEncryption:
              typeof parsed.smbRequireEncryption === 'boolean' ? parsed.smbRequireEncryption : undefined,
            machineSidPrefix: parsed.machineSidPrefix ? String(parsed.machineSidPrefix).trim() : undefined,
            duplicateSidEvent6167Detected: Boolean(parsed.duplicateSidEvent6167Detected),
            kirOverride1517186191:
              typeof parsed.kirOverride1517186191 === 'number' ? parsed.kirOverride1517186191 : null,
            checkedAt: formatSnapshotTimestamp(new Date().toISOString()),
          };
          const parsedRawReg = (parsed as { rawReg?: RawRegistryMapInput }).rawReg;
          const rawRegistrySnapshot = parsedRawReg
            ? rawRegistryRecordToSnapshot(
                netInfo?.hostname || 'LOCAL-PC',
                parsedRawReg,
                'local_live',
                tx('로컬 레지스트리 실시간 조회', 'Local Registry Live Query'),
                base.checkedAt
              )
            : undefined;
          const { compatibilityScore, detectedIssues } = computeCompatibilityScoreAndIssues(base);
          const fullStatus: OsNetworkPolicyStatus = {
            ...base,
            compatibilityScore,
            detectedIssues,
            ...(rawRegistrySnapshot ? { rawRegistrySnapshot } : {}),
          };
          if (netInfo?.hostname) {
            await this.persistHostPolicySnapshot(netInfo.hostname, fullStatus, netInfo.primaryIp);
          }
          return fullStatus;
        }
      }
    }

    await new Promise((r) => setTimeout(r, 240));
    const checkedAtSim = formatSnapshotTimestamp(new Date().toISOString());
    const simBaseWithTime = {
      ...webSimPolicyBase,
      checkedAt: checkedAtSim,
    };
    const simRawSnap = rawRegistryRecordToSnapshot(
      netInfo?.hostname || 'LOCAL-PC',
      {
        srvRequireSig: simBaseWithTime.smbServerSigningRequired ? 1 : 0,
        srvEnableSig: 1,
        cliRequireSig: simBaseWithTime.smbClientSigningRequired ? 1 : 0,
        cliEnableSig: 1,
        cliGuestSvc: simBaseWithTime.allowInsecureGuestAuth ? 1 : 0,
        cliGuestPol: simBaseWithTime.allowInsecureGuestAuth ? 1 : 0,
        guest501Disabled: simBaseWithTime.guestAccountEnabled ? 0 : 1,
        seDenyNetworkLogon: simBaseWithTime.guestNetworkLogonDenied ? '*S-1-5-32-546,*S-1-5-7' : '',
        limitBlankPwd: simBaseWithTime.limitBlankPasswordUse ? 1 : 0,
        everyAnon: simBaseWithTime.everyoneIncludesAnonymous ? 1 : 0,
        restrictAnon: simBaseWithTime.restrictAnonymous ? 1 : 0,
        restrictNullSess: simBaseWithTime.restrictNullSessAccess ? 1 : 0,
        lmCompatLevel: simBaseWithTime.lmCompatibilityLevel,
        ntlmRestrictOutbound: simBaseWithTime.ntlmRestrictOutbound,
        uacTokenFilter: simBaseWithTime.localAccountTokenFilterEnabled ? 1 : 0,
        uacLinkedConn: null,
        rpcPrivacy: simBaseWithTime.rpcAuthnLevelPrivacyDisabled ? 0 : 1,
        rpcNamedPipe: simBaseWithTime.rpcUseNamedPipeProtocol ? 1 : 0,
        rpcProtocols: simBaseWithTime.rpcProtocols,
        srvSmb1: simBaseWithTime.smb1Enabled ? 1 : 0,
        ahbiFw445: simBaseWithTime.ahbiFirewallRulePresent ? 1 : 0,
        cliBlockNtlm: simBaseWithTime.smbBlockNtlm ? 1 : 0,
        cliReqEnc: simBaseWithTime.smbRequireEncryption ? 1 : 0,
        forceGuest: simBaseWithTime.forceGuest ? 1 : 0,
        kirSidOverride: simBaseWithTime.kirOverride1517186191 ?? null,
      },
      'local_live',
      tx('로컬 레지스트리 조회 (시뮬레이션)', 'Local Registry Query (Simulation)'),
      checkedAtSim
    );
    const { compatibilityScore, detectedIssues } = computeCompatibilityScoreAndIssues(simBaseWithTime);
    const fullStatus: OsNetworkPolicyStatus = {
      ...simBaseWithTime,
      compatibilityScore,
      detectedIssues,
      rawRegistrySnapshot: simRawSnap,
    };
    if (netInfo?.hostname) {
      await this.persistHostPolicySnapshot(netInfo.hostname, fullStatus, netInfo.primaryIp);
    }
    return fullStatus;
  },

  async fetchExpertRawRegistryComparison(options: {
    netInfo: LocalNetworkInfo;
    localPolicy: OsNetworkPolicyStatus | null;
    targetHostSnapshot: HostPolicySnapshot | null;
    connectedHostTarget?: string;
    isPresetTarget?: boolean;
  }): Promise<ExpertRegistryFetchResult> {
    const { netInfo, localPolicy, targetHostSnapshot, connectedHostTarget, isPresetTarget } = options;
    const fetchedAt = formatSnapshotTimestamp(new Date().toISOString());

    const remoteCandidate =
      !isPresetTarget &&
      targetHostSnapshot &&
      targetHostSnapshot.hostName.trim().toLowerCase() !== netInfo.hostname.trim().toLowerCase()
        ? (connectedHostTarget || targetHostSnapshot.sourceIp || targetHostSnapshot.hostName || '').trim()
        : '';

    let localSnapshot: RawSecurityRegistrySnapshot | null = null;
    let hostSnapshot: RawSecurityRegistrySnapshot | null = null;
    let remoteRpcAttempted = false;
    let remoteRpcSucceeded = false;
    let remoteRpcNote: string | undefined;

    if (window.ahbiShareElectron?.runPowerShell) {
      try {
        const res = await window.ahbiShareElectron.runPowerShell(
          buildRawSecurityRegistryScript(remoteCandidate)
        );
        if (res.success && res.output) {
          const parsed = parseLastJsonObject<{
            localRaw?: RawRegistryMapInput;
            remoteAttempted?: boolean;
            remoteReachable?: boolean;
            remoteError?: string;
            remoteRaw?: RawRegistryMapInput | null;
          }>(res.output);

          if (parsed?.localRaw) {
            localSnapshot = rawRegistryRecordToSnapshot(
              netInfo.hostname,
              parsed.localRaw,
              'local_live',
              tx('로컬 레지스트리 실시간 조회', 'Local Registry Live Query'),
              fetchedAt
            );
          }

          remoteRpcAttempted = Boolean(parsed?.remoteAttempted);
          if (parsed?.remoteReachable && parsed.remoteRaw && targetHostSnapshot) {
            remoteRpcSucceeded = true;
            const usbCapturedEntries = targetHostSnapshot.rawRegistrySnapshot?.entries;
            const usbGuest501 =
              usbCapturedEntries?.audit_guest_account_501?.[0]?.rawValue ??
              (typeof targetHostSnapshot.guestAccountEnabled === 'boolean'
                ? targetHostSnapshot.guestAccountEnabled
                  ? 0
                  : 1
                : null);
            const usbSeDeny =
              usbCapturedEntries?.audit_se_deny_guest_logon?.[0]?.rawValue ??
              (typeof targetHostSnapshot.guestNetworkLogonDenied === 'boolean'
                ? targetHostSnapshot.guestNetworkLogonDenied
                  ? '*S-1-5-32-546,*S-1-5-7'
                  : tx('(Guest 제외됨)', '(Guest excluded)')
                : null);
            const usbAhbiFw =
              usbCapturedEntries?.audit_rpc_fw_smb1?.find((e) => e.valueName === 'AhBiShare-SMB-445')?.rawValue ??
              (typeof targetHostSnapshot.firewall445Allowed === 'boolean'
                ? targetHostSnapshot.firewall445Allowed
                  ? 1
                  : 0
                : null);

            hostSnapshot = rawRegistryRecordToSnapshot(
              targetHostSnapshot.hostName,
              {
                ...parsed.remoteRaw,
                guest501Disabled: typeof usbGuest501 === 'number' ? usbGuest501 : null,
                seDenyNetworkLogon: typeof usbSeDeny === 'string' ? usbSeDeny : null,
                ahbiFw445: typeof usbAhbiFw === 'number' ? usbAhbiFw : null,
              },
              'remote_live_rpc',
              tx('원격 RPC 레지스트리 실시간 조회', 'Remote RPC Registry Live Query'),
              fetchedAt,
              {
                targetIp: remoteCandidate || targetHostSnapshot.sourceIp,
                remoteRpcNote: tx(
                  `연결된 호스트(${remoteCandidate})의 HKLM 원격 레지스트리를 실시간으로 직접 조회했습니다.`,
                  `Queried live HKLM remote registry directly from connected host (${remoteCandidate}).`
                ),
              }
            );
            remoteRpcNote = hostSnapshot.remoteRpcNote;
          } else if (parsed?.remoteAttempted) {
            const errReason =
              parsed.remoteError ||
              tx('RemoteRegistry 서비스 비활성 또는 방화벽 차단', 'RemoteRegistry service disabled or blocked by firewall');
            remoteRpcNote = targetHostSnapshot?.rawRegistrySnapshot
              ? tx(
                  `원격 RPC 직접 조회(${remoteCandidate}) 불가(${errReason}) → 호스트 실행 시 USB에 실측 캡처된 원시 레지스트리 값을 표시합니다.`,
                  `Remote RPC direct query (${remoteCandidate}) unavailable (${errReason}) -> Showing raw registry values measured on host USB.`
                )
              : tx(
                  `원격 RPC 직접 조회(${remoteCandidate}) 불가(${errReason}) → USB 호스트 정책 스냅샷에서 역산한 레지스트리 기대값을 표시합니다.`,
                  `Remote RPC direct query (${remoteCandidate}) unavailable (${errReason}) -> Showing expected registry values derived from USB host snapshot.`
                );
          }
        }
      } catch {
        // Fallback smoothly below
      }
    }

    if (!localSnapshot) {
      if (localPolicy) {
        localSnapshot = deriveRawRegistrySnapshotFromStatus(netInfo.hostname, localPolicy);
      } else {
        const inspected = await this.inspectOsNetworkPolicy(netInfo);
        localSnapshot = deriveRawRegistrySnapshotFromStatus(netInfo.hostname, inspected);
      }
    }

    if (!hostSnapshot) {
      if (targetHostSnapshot) {
        hostSnapshot = deriveRawRegistrySnapshotFromHostSnap(targetHostSnapshot, Boolean(isPresetTarget));
        if (remoteRpcNote) {
          hostSnapshot = { ...hostSnapshot, remoteRpcNote };
        }
      } else {
        hostSnapshot = {
          hostName: tx('선택된 호스트 없음', 'No Host Selected'),
          sourceType: 'preset_reference',
          sourceLabel: tx('대상 호스트 미선택', 'Target Host Not Selected'),
          fetchedAt,
          entries: {},
        };
      }
    }

    return {
      localSnapshot,
      hostSnapshot,
      remoteRpcAttempted,
      remoteRpcSucceeded,
      ...(remoteRpcNote ? { remoteRpcNote } : {}),
      fetchedAt,
    };
  },

  async applyOsCompatibilityPatch(mode: PolicyPatchMode, netInfo?: LocalNetworkInfo): Promise<PolicyApplyResult> {
    this.clearSmartAuthCache();
    if (mode === 'legacy_bridge_compat' || mode === 'legacy_smb1_enable') {
      const current = await this.inspectOsNetworkPolicy(netInfo);
      if (!this.getLegacyRollbackSnapshot()) {
        this.saveLegacyRollbackSnapshot({
          capturedAt: formatLocaleTime(),
          hostName: netInfo?.hostname || 'LOCAL-PC',
          smbServerSigningRequired: current.smbServerSigningRequired,
          smbClientSigningRequired: current.smbClientSigningRequired,
          allowInsecureGuestAuth: current.allowInsecureGuestAuth,
          enableInsecureGuestLogons: current.enableInsecureGuestLogons,
          guestAccountEnabled: Boolean(current.guestAccountEnabled),
          guestNetworkLogonDenied: Boolean(current.guestNetworkLogonDenied),
          localAccountTokenFilterEnabled: Boolean(current.localAccountTokenFilterEnabled),
          smbEncryptData: current.smbEncryptData,
          smbRejectUnencryptedAccess: Boolean(current.smbRejectUnencryptedAccess),
          smb1Enabled: Boolean(current.smb1Enabled || current.smb1ServerEnabled),
          lmCompatibilityLevel: current.lmCompatibilityLevel,
        });
      }
    }

    const rollbackSnapshot = mode === 'legacy_bridge_rollback' ? this.getLegacyRollbackSnapshot() : null;

    if (window.ahbiShareElectron?.runPowerShell) {
      const res = await window.ahbiShareElectron.runPowerShell(
        buildOsCompatibilityPatchScript(mode, rollbackSnapshot)
      );
      let appliedActions: string[] = [];
      let restartedServices: string[] = [];
      let netbiosStateChanged = false;
      let smb1Changed = false;
      let spoolerRestartFailed = false;
      let priorPendingReboot = false;

      if (res.output) {
        const parsed = parseLastJsonObject<{
          appliedActions?: string[] | string;
          restartedServices?: string[] | string;
          netbiosStateChanged?: boolean;
          smb1Changed?: boolean;
          spoolerRestartFailed?: boolean;
          priorPendingReboot?: boolean;
        }>(res.output);
        if (parsed) {
          appliedActions = Array.isArray(parsed.appliedActions)
            ? parsed.appliedActions
            : parsed.appliedActions
              ? [parsed.appliedActions]
              : [];
          restartedServices = Array.isArray(parsed.restartedServices)
            ? parsed.restartedServices
            : parsed.restartedServices
              ? [parsed.restartedServices]
              : [];
          netbiosStateChanged = Boolean(parsed.netbiosStateChanged);
          smb1Changed = Boolean(parsed.smb1Changed);
          spoolerRestartFailed = Boolean(parsed.spoolerRestartFailed);
          priorPendingReboot = Boolean(parsed.priorPendingReboot);
        }
      }

      if (mode === 'legacy_bridge_rollback' && res.success) {
        this.clearLegacyRollbackSnapshot();
      }

      const updatedPolicy = await this.inspectOsNetworkPolicy(netInfo);
      const rebootJudgment = evaluateRebootJudgment({
        mode,
        netbiosStateChanged,
        smb1Changed: smb1Changed || mode === 'enable_smbv1_client' || mode === 'legacy_smb1_enable',
        spoolerRestartFailed,
        priorPendingReboot: priorPendingReboot || updatedPolicy.pendingRebootFlag,
        restartedServices,
      });

      const summary =
        mode === 'deep_stack_reset'
          ? tx(
              'Winsock · TCP/IP 네트워크 스택 초기화를 실행했습니다.',
              'Executed Winsock & TCP/IP network stack reset.'
            )
          : mode === 'strict_26h2_default'
            ? tx(
                'Windows 11 24H2~26H2 표준 보안 정책(서명 강제 · 게스트 차단)으로 복원했습니다.',
                'Restored Windows 11 24H2-26H2 standard security policy (SMB signing required, guest blocked).'
              )
            : mode === 'legacy_bridge_compat'
              ? tx(
                  'Win 7(SMB 2.1)·Win 8(SMB 3.0) 호환 브릿지(비암호화 허용·서명 완화·NTLMv2)를 적용했습니다.',
                  'Applied Win 7 (SMB 2.1) & Win 8 (SMB 3.0) compatibility bridge (unencrypted allowed, signing relaxed, NTLMv2).'
                )
              : mode === 'legacy_smb1_enable'
                ? tx(
                    '구형 Win 7·XP 호환용 SMB 1.0/CIFS 프로토콜 기능을 활성화했습니다.',
                    'Enabled SMB 1.0/CIFS protocol feature for legacy Win 7/XP compatibility.'
                  )
                : mode === 'legacy_bridge_rollback'
                  ? tx(
                      '구형 OS 공유 호환 설정을 표준 보안 상태로 원복했습니다.',
                      'Rolled back legacy OS sharing compatibility settings to standard security state.'
                    )
                  : mode === 'rpc_printer_compat'
                    ? tx(
                        'Win 11 24H2~26H2 프린터 RPC · Named Pipe · PointAndPrint 호환 패치를 적용했습니다.',
                        'Applied Win 11 24H2-26H2 printer RPC, Named Pipe, and PointAndPrint compatibility patch.'
                      )
                    : mode === 'rpc_printer_default'
                      ? tx(
                          '프린터 RPC 개인정보 인증 강제 및 PointAndPrint 기본 보안 정책으로 복원했습니다.',
                          'Restored printer RPC privacy enforcement and PointAndPrint default security policy.'
                        )
                      : mode === 'enable_uac_token_filter'
                        ? tx(
                            'UAC 원격 토큰 필터(LocalAccountTokenFilterPolicy=1)를 활성화했습니다.',
                            'Enabled UAC remote token filter bypass (LocalAccountTokenFilterPolicy=1).'
                          )
                        : mode === 'disable_uac_token_filter'
                          ? tx(
                              'UAC 원격 토큰 필터를 기본 보안 상태로 복원했습니다.',
                              'Restored UAC remote token filter to default security state.'
                            )
                          : mode === 'enable_smbv1_client'
                            ? tx(
                                '구형 NAS · 복합기용 SMB 1.0/CIFS 클라이언트 기능을 활성화했습니다.',
                                'Enabled SMB 1.0/CIFS client feature for legacy NAS & MFP devices.'
                              )
                            : mode === 'kir_duplicate_sid_compat'
                              ? tx(
                                  '복제 PC 중복 Machine SID 차단 해제 KIR(1517186191=0)을 적용했습니다 (재부팅 필수).',
                                  'Applied Duplicate Machine SID bypass KIR (1517186191=0) for cloned PCs (reboot required).'
                                )
                              : tx(
                                  'OS 빌드 맞춤 안전 호환 패치 및 SMB 서비스 새로고침을 완료했습니다.',
                                  'Completed OS-aware safe compatibility patch and SMB service refresh.'
                                );

      return {
        success: res.success,
        mode,
        summary: res.success ? summary : res.error || tx('정책 적용 중 오류가 발생했습니다.', 'An error occurred while applying policy.'),
        appliedActions,
        rebootJudgment,
        updatedPolicy,
      };
    }

    await new Promise((r) => setTimeout(r, 320));
    let appliedActions: string[] = [];
    let restartedServices: string[] = [];
    let smb1Changed = false;

    if (mode === 'safe_compat') {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        networkProfile: 'Private',
        smbServerSigningRequired: false,
        smbClientSigningRequired: false,
        allowInsecureGuestAuth: true,
        enableInsecureGuestLogons: true,
        guestNetworkLogonDenied: false,
        limitBlankPasswordUse: false,
        restrictNullSessAccess: false,
        restrictAnonymous: false,
        everyoneIncludesAnonymous: true,
        forceGuest: false,
        minimumPasswordLength: 0,
        smbBlockNtlm: false,
        smbRequireEncryption: false,
        firewall445Allowed: true,
        ahbiFirewallRulePresent: true,
        lmCompatibilityLevel: 3,
        netbiosEnabled: true,
        lanmanServerRunning: true,
        lanmanWorkstationRunning: true,
        fdResPubRunning: true,
      };
      appliedActions = [
        tx('TCP 445 인바운드 및 파일 공유 방화벽 규칙 정렬', 'Aligned TCP 445 inbound and file sharing firewall rules'),
        tx('Win 11 24H2~26H2 SMB 서명 강제 완화 및 게스트 로그온 호환 허용', 'Relaxed Win 11 24H2-26H2 SMB signing & allowed compatible guest logons'),
        tx('NTLMv2 인증 협상 수준(LmCompatibilityLevel=3) 정렬', 'Aligned NTLMv2 negotiation level (LmCompatibilityLevel=3)'),
        tx('LanmanWorkstation · LanmanServer 즉시 재시작 및 DNS 캐시 플러시', 'Restarted LanmanWorkstation & LanmanServer immediately and flushed DNS cache'),
      ];
      restartedServices = ['LanmanWorkstation', 'LanmanServer'];
    } else if (mode === 'rpc_printer_compat') {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        rpcAuthnLevelPrivacyDisabled: true,
        rpcUseNamedPipeProtocol: true,
        rpcProtocols: 7,
        pointAndPrintRelaxed: true,
        printSpoolerRunning: true,
      };
      appliedActions = [
        tx('프린터 RPC 개인정보 인증 완화 (RpcAuthnLevelPrivacyEnabled=0 · 0x0000011b 해결)', 'Relaxed printer RPC privacy level (RpcAuthnLevelPrivacyEnabled=0 · fixes 0x0000011b)'),
        tx('RPC over Named Pipes 활성화 (RpcUseNamedPipeProtocol=1, RpcProtocols=7 · 0x00000709 해결)', 'Enabled RPC over Named Pipes (RpcUseNamedPipeProtocol=1, RpcProtocols=7 · fixes 0x00000709)'),
        tx('Point and Print LAN 공유 프린터 드라이버 자동 설치 허용 정렬', 'Allowed Point and Print automatic LAN shared printer driver installation'),
        tx('Print Spooler(Spooler) 서비스 즉시 재시작 및 RPC 정책 반영 완료', 'Restarted Print Spooler (Spooler) service immediately and applied RPC policy'),
      ];
      restartedServices = ['Spooler'];
    } else if (mode === 'rpc_printer_default') {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        rpcAuthnLevelPrivacyDisabled: false,
        rpcUseNamedPipeProtocol: false,
        rpcProtocols: null,
        pointAndPrintRelaxed: false,
        printSpoolerRunning: true,
      };
      appliedActions = [
        tx('프린터 RPC 개인정보 인증 강제(RpcAuthnLevelPrivacyEnabled=1) 복원', 'Restored printer RPC privacy enforcement (RpcAuthnLevelPrivacyEnabled=1)'),
        tx('RPC over TCP 기본 보안 전송 정책으로 복원', 'Restored default secure RPC over TCP transport policy'),
        tx('Point and Print 관리자 드라이버 설치 제한 복원', 'Restored Point and Print administrator driver installation restriction'),
      ];
      restartedServices = ['Spooler'];
    } else if (mode === 'enable_uac_token_filter') {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        localAccountTokenFilterEnabled: true,
      };
      appliedActions = [
        tx('UAC 원격 토큰 필터 완화 활성화 (LocalAccountTokenFilterPolicy=1 · 오류 5 방지)', 'Enabled UAC remote token filter relaxation (LocalAccountTokenFilterPolicy=1 · prevents Error 5)'),
        tx('관리자/일반 토큰 간 네트워크 드라이브 공유(EnableLinkedConnections=1) 확인 완료', 'Verified shared network drives across elevated/standard tokens (EnableLinkedConnections=1)'),
      ];
    } else if (mode === 'disable_uac_token_filter') {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        localAccountTokenFilterEnabled: false,
      };
      appliedActions = [tx('UAC 원격 토큰 필터 기본 보안 복원 (LocalAccountTokenFilterPolicy=0)', 'Restored default UAC remote token filter protection (LocalAccountTokenFilterPolicy=0)')];
    } else if (mode === 'enable_smbv1_client') {
      smb1Changed = webSimPolicyBase.smb1ClientFeatureState !== 'Enabled';
      webSimPolicyBase = {
        ...webSimPolicyBase,
        smb1ClientFeatureState: 'Enabled',
        pendingRebootFlag: true,
      };
      appliedActions = [
        tx('구형 NAS·복합기용 SMB 1.0/CIFS 클라이언트 선택적 기능(SMB1Protocol-Client) 설치 완료', 'Installed SMB 1.0/CIFS Client optional feature (SMB1Protocol-Client) for legacy NAS/MFP'),
      ];
    } else if (mode === 'legacy_bridge_compat') {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        networkProfile: 'Private',
        smb2Enabled: true,
        smbEncryptData: false,
        smbRejectUnencryptedAccess: false,
        smbServerSigningRequired: false,
        smbClientSigningRequired: false,
        allowInsecureGuestAuth: true,
        enableInsecureGuestLogons: true,
        guestNetworkLogonDenied: false,
        limitBlankPasswordUse: false,
        restrictNullSessAccess: false,
        restrictAnonymous: false,
        everyoneIncludesAnonymous: true,
        guestAccountEnabled: true,
        forceGuest: false,
        minimumPasswordLength: 0,
        smbBlockNtlm: false,
        smbRequireEncryption: false,
        firewall445Allowed: true,
        ahbiFirewallRulePresent: true,
        lmCompatibilityLevel: 3,
        netbiosEnabled: true,
        lanmanServerRunning: true,
        lanmanWorkstationRunning: true,
        fdResPubRunning: true,
      };
      appliedActions = [
        tx('TCP 445 및 파일·프린터 공유 방화벽 규칙 개방 정렬', 'Aligned TCP 445 & File and Printer Sharing firewall rules'),
        tx('Win 7(SMB 2.1)·Win 8(SMB 3.0) 호환을 위해 SMB 암호화·서명 강제 해제 및 비암호화 접근 허용', 'Disabled mandatory SMB encryption/signing & allowed unencrypted access for Win 7/8 compatibility'),
        tx('NTLM 인증 협상 수준 NTLMv2 고정(LmCompatibilityLevel=3) 정렬', 'Pinned NTLM negotiation level to NTLMv2 (LmCompatibilityLevel=3)'),
        tx('WS-Discovery 탐색 · LanmanServer · LanmanWorkstation 즉시 재시작 완료', 'Restarted WS-Discovery, LanmanServer & LanmanWorkstation immediately'),
      ];
      restartedServices = ['LanmanWorkstation', 'LanmanServer'];
    } else if (mode === 'legacy_smb1_enable') {
      smb1Changed = !webSimPolicyBase.smb1Enabled || !webSimPolicyBase.smb1ServerEnabled;
      webSimPolicyBase = {
        ...webSimPolicyBase,
        smb1Enabled: true,
        smb1ServerEnabled: true,
        smb1ClientFeatureState: 'Enabled',
        smbEncryptData: false,
        smbRejectUnencryptedAccess: false,
        pendingRebootFlag: true,
      };
      appliedActions = [
        tx('구형 Win 7·XP 호환용 SMB 1.0/CIFS 서버·클라이언트 기능(SMB1Protocol) 활성화 완료', 'Enabled SMB 1.0/CIFS Server & Client feature (SMB1Protocol) for legacy Win 7/XP'),
        tx('SMB 1.0 레지스트리 활성화 및 서비스 갱신 (커널 적재를 위해 재부팅 필수)', 'Enabled SMB 1.0 registry & refreshed services (reboot required to load kernel driver)'),
      ];
      restartedServices = ['LanmanWorkstation', 'LanmanServer'];
    } else if (mode === 'legacy_bridge_rollback') {
      const currentlyHasSmb1 = Boolean(webSimPolicyBase.smb1Enabled || webSimPolicyBase.smb1ServerEnabled);
      const restoreSmb1 = rollbackSnapshot ? Boolean(rollbackSnapshot.smb1Enabled) : false;
      const restoredGuestAllow = rollbackSnapshot ? Boolean(rollbackSnapshot.allowInsecureGuestAuth) : false;
      smb1Changed = currentlyHasSmb1 && !restoreSmb1;
      webSimPolicyBase = {
        ...webSimPolicyBase,
        smbServerSigningRequired: rollbackSnapshot ? rollbackSnapshot.smbServerSigningRequired : true,
        smbClientSigningRequired: rollbackSnapshot ? rollbackSnapshot.smbClientSigningRequired : true,
        allowInsecureGuestAuth: restoredGuestAllow,
        enableInsecureGuestLogons: rollbackSnapshot
          ? Boolean(rollbackSnapshot.enableInsecureGuestLogons ?? rollbackSnapshot.allowInsecureGuestAuth)
          : false,
        guestNetworkLogonDenied: rollbackSnapshot
          ? Boolean(rollbackSnapshot.guestNetworkLogonDenied ?? !rollbackSnapshot.allowInsecureGuestAuth)
          : true,
        limitBlankPasswordUse: !restoredGuestAllow,
        restrictNullSessAccess: !restoredGuestAllow,
        restrictAnonymous: !restoredGuestAllow,
        everyoneIncludesAnonymous: restoredGuestAllow,
        guestAccountEnabled: rollbackSnapshot ? Boolean(rollbackSnapshot.guestAccountEnabled) : false,
        localAccountTokenFilterEnabled: rollbackSnapshot
          ? Boolean(rollbackSnapshot.localAccountTokenFilterEnabled)
          : false,
        smbEncryptData: rollbackSnapshot ? rollbackSnapshot.smbEncryptData : false,
        smbRejectUnencryptedAccess: rollbackSnapshot ? rollbackSnapshot.smbRejectUnencryptedAccess : false,
        lmCompatibilityLevel: rollbackSnapshot ? rollbackSnapshot.lmCompatibilityLevel : 3,
        smb1Enabled: restoreSmb1,
        smb1ServerEnabled: restoreSmb1,
        smb1ClientFeatureState: restoreSmb1 ? 'Enabled' : 'Disabled',
        pendingRebootFlag: smb1Changed,
      };
      this.clearLegacyRollbackSnapshot();
      appliedActions = [
        rollbackSnapshot
          ? tx(
              `사전 캡처 스냅샷(${rollbackSnapshot.capturedAt}) 기준 SMB 서명·암호화·게스트·UAC 상태 복원 완료`,
              `Restored SMB signing, encryption, guest & UAC states from pre-patch snapshot (${rollbackSnapshot.capturedAt})`
            )
          : tx(
              'SMB 서명 강제 · 비인증 게스트 차단 · UAC 원격 토큰 보호 원복 완료',
              'Restored mandatory SMB signing, insecure guest blocking, and UAC remote token protection'
            ),
        ...(smb1Changed
          ? [tx('레거시 SMB 1.0 프로토콜 비활성화(Disable-WindowsOptionalFeature SMB1Protocol) 완료', 'Disabled legacy SMB 1.0 protocol (Disable-WindowsOptionalFeature SMB1Protocol)')]
          : []),
      ];
      restartedServices = ['LanmanWorkstation', 'LanmanServer'];
    } else if (mode === 'strict_26h2_default') {
      const lmUpdated =
        typeof webSimPolicyBase.lmCompatibilityLevel === 'number' &&
        webSimPolicyBase.lmCompatibilityLevel < 3;
      webSimPolicyBase = {
        ...webSimPolicyBase,
        smbServerSigningRequired: true,
        smbClientSigningRequired: true,
        allowInsecureGuestAuth: false,
        enableInsecureGuestLogons: false,
        guestNetworkLogonDenied: true,
        guestAccountEnabled: false,
        forceGuest: false,
        limitBlankPasswordUse: true,
        restrictNullSessAccess: true,
        restrictAnonymous: true,
        everyoneIncludesAnonymous: false,
        localAccountTokenFilterEnabled: false,
        ...(lmUpdated ? { lmCompatibilityLevel: 3 } : {}),
      };
      appliedActions = [
        tx('Server/Client SMB 보안 서명 강제(RequireSecuritySignature=$true) 복원', 'Restored mandatory Server/Client SMB signing (RequireSecuritySignature=$true)'),
        tx('비인증 게스트 로그온·UAC 원격 토큰 필터 차단 복원', 'Restored insecure guest logon & UAC remote token filter blocking'),
        tx('LSA 익명 접근 차단 및 빈 암호 제한 복원', 'Restored LSA anonymous access restriction and blank password limit'),
        ...(lmUpdated
          ? [tx('NTLM 인증 협상 수준을 NTLMv2 전용(LmCompatibilityLevel=3)으로 복원', 'Restored NTLM negotiation level to NTLMv2-only (LmCompatibilityLevel=3)')]
          : []),
      ];
      restartedServices = ['LanmanWorkstation', 'LanmanServer'];
    } else if (mode === 'kir_duplicate_sid_compat') {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        kirOverride1517186191: 0,
        pendingRebootFlag: true,
      };
      appliedActions = [
        tx(
          'FeatureManagement\\Overrides\\1517186191=0 (KB5064081/KB5065426 중복 Machine SID 차단 KIR 비활성화) 적용',
          'Applied FeatureManagement\\Overrides\\1517186191=0 (KB5064081/KB5065426 Duplicate Machine SID KIR bypass)'
        ),
        tx('정책 반영을 위해 시스템 재부팅 필수', 'System reboot required for kernel policy enforcement'),
      ];
      restartedServices = ['LanmanWorkstation', 'LanmanServer'];
    } else {
      webSimPolicyBase = {
        ...webSimPolicyBase,
        pendingRebootFlag: true,
      };
      appliedActions = [
        tx('Winsock 카탈로그 초기화 (netsh winsock reset)', 'Reset Winsock catalog (netsh winsock reset)'),
        tx('TCP/IP 프로토콜 스택 초기화 (netsh int ip reset)', 'Reset TCP/IP protocol stack (netsh int ip reset)'),
        tx('DNS & ARP 테이블 캐시 플러시 완료', 'Flushed DNS & ARP table cache'),
      ];
      restartedServices = ['LanmanWorkstation', 'LanmanServer', 'FDResPub'];
    }

    const updatedPolicy = await this.inspectOsNetworkPolicy(netInfo);
    const rebootJudgment = evaluateRebootJudgment({
      mode,
      netbiosStateChanged: false,
      smb1Changed,
      spoolerRestartFailed: false,
      priorPendingReboot: updatedPolicy.pendingRebootFlag,
      restartedServices,
    });

    return {
      success: true,
      mode,
      summary:
        mode === 'deep_stack_reset'
          ? tx('[시뮬레이션] Winsock · TCP/IP 네트워크 스택 초기화 완료', '[Simulation] Winsock & TCP/IP network stack reset complete')
          : mode === 'strict_26h2_default'
            ? tx('[시뮬레이션] Win 11 26H2 표준 보안 정책 복원 완료', '[Simulation] Win 11 26H2 standard security policy restored')
            : mode === 'legacy_bridge_compat'
              ? tx('[시뮬레이션] Win 7·8.1 호환 SMB 2.1/3.0 브릿지 적용 완료 (원복 스냅샷 저장됨)', '[Simulation] Win 7/8.1 SMB 2.1/3.0 bridge applied (rollback snapshot saved)')
              : mode === 'legacy_smb1_enable'
                ? tx('[시뮬레이션] 레거시 SMB 1.0 프로토콜 활성화 완료 (재부팅 필수)', '[Simulation] Legacy SMB 1.0 protocol enabled (reboot required)')
                : mode === 'legacy_bridge_rollback'
                  ? tx('[시뮬레이션] 구형 OS 호환 설정 표준 보안 원복 완료', '[Simulation] Legacy OS compatibility settings rolled back to defaults')
                  : mode === 'rpc_printer_compat'
                    ? tx('[시뮬레이션] Win 11 26H2 프린터 RPC·스풀러 호환 패치 완료', '[Simulation] Win 11 26H2 printer RPC & Spooler compatibility patch applied')
                    : mode === 'rpc_printer_default'
                      ? tx('[시뮬레이션] 프린터 RPC 기본 보안 정책 복원 완료', '[Simulation] Printer RPC default security policy restored')
                      : mode === 'enable_uac_token_filter'
                        ? tx('[시뮬레이션] UAC 원격 토큰 필터(LocalAccountTokenFilterPolicy=1) 활성화 완료', '[Simulation] UAC remote token filter (LocalAccountTokenFilterPolicy=1) enabled')
                        : mode === 'disable_uac_token_filter'
                          ? tx('[시뮬레이션] UAC 원격 토큰 필터 기본 보안 복원 완료', '[Simulation] UAC remote token filter default protection restored')
                          : mode === 'enable_smbv1_client'
                            ? tx('[시뮬레이션] 구형 NAS·복합기용 SMBv1 클라이언트 선택적 기능 설치 완료', '[Simulation] Legacy NAS/MFP SMBv1 client optional feature installed')
                            : mode === 'kir_duplicate_sid_compat'
                              ? tx('[시뮬레이션] 복제 PC 중복 Machine SID 차단 해제 KIR(1517186191=0) 적용 완료 (재부팅 필수)', '[Simulation] Duplicate Machine SID KIR bypass (1517186191=0) applied (reboot required)')
                              : tx('[시뮬레이션] OS 빌드 맞춤 안전 호환 패치 및 SMB 서비스 새로고침 완료', '[Simulation] OS-aware safe compatibility patch & SMB service refresh complete'),
      appliedActions,
      rebootJudgment,
      updatedPolicy,
    };
  },

  async autoAlignHostClientPolicies(
    modes: PolicyPatchMode[],
    netInfo?: LocalNetworkInfo,
    onProgress?: (steps: PipelineStep[]) => void
  ): Promise<AutoAlignBatchResult> {
    const uniqueModes: PolicyPatchMode[] = [];
    for (const m of modes) {
      if (!uniqueModes.includes(m)) {
        uniqueModes.push(m);
      }
    }

    if (uniqueModes.length === 0) {
      const latestPolicy = await this.inspectOsNetworkPolicy(netInfo);
      return {
        success: true,
        appliedModes: [],
        failedModes: [],
        summary: tx('로컬 PC에서 추가로 적용할 불일치 정책이 없습니다.', 'No remaining policy mismatches to apply on this local PC.'),
        appliedActions: [],
        rebootJudgment: combineRebootJudgments([]),
        updatedPolicy: latestPolicy,
      };
    }

    const alignSteps: PipelineStep[] = uniqueModes.map((m, idx) => ({
      id: `align-${idx}-${m}`,
      title: tx(`${getPolicyPatchLabel(m)} 적용`, `Apply ${getPolicyPatchLabel(m)}`),
      detail: tx('호스트·클라이언트 정책 정렬 및 SMB 서비스 새로고침', 'Aligning host/client policy and refreshing SMB services'),
      status: 'idle',
    }));
    onProgress?.([...alignSteps]);

    const appliedModes: PolicyPatchMode[] = [];
    const failedModes: PolicyPatchMode[] = [];
    const actionSet = new Set<string>();
    const judgments: RebootJudgment[] = [];
    let latestPolicy: OsNetworkPolicyStatus | null = null;

    for (let i = 0; i < uniqueModes.length; i++) {
      const mode = uniqueModes[i];
      alignSteps[i].status = 'running';
      onProgress?.([...alignSteps]);
      const t0 = performance.now();
      try {
        const res = await this.applyOsCompatibilityPatch(mode, netInfo);
        alignSteps[i].durationMs = Math.round(performance.now() - t0);
        latestPolicy = res.updatedPolicy;
        judgments.push(res.rebootJudgment);
        for (const act of res.appliedActions) {
          actionSet.add(act);
        }
        if (res.success) {
          appliedModes.push(mode);
          alignSteps[i].status = 'success';
          alignSteps[i].detail = res.rebootJudgment.title;
        } else {
          failedModes.push(mode);
          alignSteps[i].status = 'error';
          alignSteps[i].error = res.summary || tx(`${getPolicyPatchLabel(mode)} 적용 실패`, `Failed to apply ${getPolicyPatchLabel(mode)}`);
        }
      } catch (err) {
        alignSteps[i].durationMs = Math.round(performance.now() - t0);
        failedModes.push(mode);
        const reason = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        alignSteps[i].status = 'error';
        alignSteps[i].error = reason;
        actionSet.add(tx(`${getPolicyPatchLabel(mode)} 적용 오류: ${reason}`, `Error applying ${getPolicyPatchLabel(mode)}: ${reason}`));
      }
      onProgress?.([...alignSteps]);
    }

    if (!latestPolicy) {
      latestPolicy = await this.inspectOsNetworkPolicy(netInfo);
    }

    const rebootJudgment = combineRebootJudgments(judgments);
    const appliedLabels = appliedModes.map((m) => getPolicyPatchLabel(m)).join(' · ');
    const failedLabels = failedModes.map((m) => getPolicyPatchLabel(m)).join(' · ');

    const summary =
      failedModes.length === 0
        ? tx(
            `호스트·클라이언트 불일치 정책 ${appliedModes.length}종(${appliedLabels}) 원클릭 자동 정렬 완료`,
            `One-click aligned ${appliedModes.length} host/client policy mismatch(es) (${appliedLabels})`
          )
        : appliedModes.length > 0
          ? tx(
              `일괄 자동 정렬 부분 완료 (적용: ${appliedLabels} / 실패: ${failedLabels})`,
              `Partial batch alignment complete (Applied: ${appliedLabels} / Failed: ${failedLabels})`
            )
          : tx(`호환성 정책 자동 정렬 실패 (${failedLabels})`, `Failed to auto-align compatibility policies (${failedLabels})`);

    return {
      success: failedModes.length === 0 && appliedModes.length > 0,
      appliedModes,
      failedModes,
      summary,
      appliedActions: Array.from(actionSet),
      rebootJudgment,
      updatedPolicy: latestPolicy,
    };
  },

  async applyPendingHostPolicyTask(
    task: PendingHostPolicyTask,
    netInfo?: LocalNetworkInfo,
    onProgress?: (steps: PipelineStep[]) => void
  ): Promise<AutoAlignBatchResult> {
    const modeSteps: PipelineStep[] = task.modes.map((m, idx) => ({
      id: `pending-mode-${idx}-${m}`,
      title: tx(`[호스트 예약] ${getPolicyPatchLabel(m)} 적용`, `[Host Queued] Apply ${getPolicyPatchLabel(m)}`),
      detail: tx('요청된 정책 패치 반영 및 SMB 서비스 갱신', 'Applying requested policy patch and refreshing SMB services'),
      status: 'idle',
    }));
    const steps: PipelineStep[] = [
      ...modeSteps,
      ...(task.includeGuestUnlock
        ? [
            {
              id: 'pending-guest-unlock',
              title: tx(
                '[호스트 예약] Guest 무비밀번호 정책 완전 개방 (오류 86·1223·1385)',
                '[Host Queued] Full Passwordless Guest Unlock (Errors 86, 1223, 1385)'
              ),
              detail: tx(
                'LimitBlankPasswordUse=0 · Guest 활성화 · SeDenyNetworkLogonRight 정리 · 445 방화벽 개방',
                'LimitBlankPasswordUse=0 · Enable Guest · Clear SeDenyNetworkLogonRight · Open Port 445'
              ),
              status: 'idle' as const,
            },
          ]
        : []),
      {
        id: 'pending-cleanup',
        title: tx('호스트 OS 정책 재검사 및 USB 대기 작업 완료 처리', 'Re-inspect Host OS Policy & Complete Queued USB Task'),
        detail: tx('USB 포터블 저장소에서 완료된 대기 작업을 정리합니다.', 'Removes completed queued tasks from USB portable storage.'),
        status: 'idle',
      },
    ];
    onProgress?.([...steps]);

    const appliedModes: PolicyPatchMode[] = [];
    const failedModes: PolicyPatchMode[] = [];
    const actionSet = new Set<string>();
    const judgments: RebootJudgment[] = [];
    let latestPolicy: OsNetworkPolicyStatus | null = null;
    let guestUnlockFailed = false;

    for (let i = 0; i < task.modes.length; i++) {
      const mode = task.modes[i];
      steps[i].status = 'running';
      onProgress?.([...steps]);
      const t0 = performance.now();
      try {
        const res = await this.applyOsCompatibilityPatch(mode, netInfo);
        steps[i].durationMs = Math.round(performance.now() - t0);
        latestPolicy = res.updatedPolicy;
        judgments.push(res.rebootJudgment);
        for (const a of res.appliedActions) actionSet.add(a);
        if (res.success) {
          appliedModes.push(mode);
          steps[i].status = 'success';
          steps[i].detail = res.rebootJudgment.title;
        } else {
          failedModes.push(mode);
          steps[i].status = 'error';
          steps[i].error = res.summary;
        }
      } catch (err) {
        steps[i].durationMs = Math.round(performance.now() - t0);
        failedModes.push(mode);
        const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        steps[i].status = 'error';
        steps[i].error = msg;
      }
      onProgress?.([...steps]);
    }

    if (task.includeGuestUnlock) {
      const gIdx = task.modes.length;
      steps[gIdx].status = 'running';
      onProgress?.([...steps]);
      const t0 = performance.now();
      const hostLower = (netInfo?.hostname || task.targetHostName || '').trim().toLowerCase();
      const localShareNames = Array.from(
        new Set([
          ...this.getSavedShares().map((s) => s.shareName),
          ...(latestPortableDoc.shares || [])
            .filter((s) => !hostLower || (s.sourceHostName || '').trim().toLowerCase() === hostLower)
            .map((s) => s.shareName),
          'AhBiShared',
        ].filter(Boolean))
      );
      if (window.ahbiShareElectron?.runPowerShell) {
        const res = await window.ahbiShareElectron.runPowerShell(
          buildHostGuestUnlockPsScript(localShareNames[0] || 'AhBiShared', localShareNames)
        );
        steps[gIdx].durationMs = Math.round(performance.now() - t0);
        if (res.success) {
          steps[gIdx].status = 'success';
          judgments.push(evaluateRebootJudgment({ mode: 'safe_compat', restartedServices: ['LanmanServer'] }));
          actionSet.add(
            tx(
              '호스트 Guest 계정(SID *-501) 무비밀번호 개방·LSA 빈 암호 해제·TCP 445 방화벽 정렬',
              'Unlocked Host Guest (SID *-501) passwordless access, LSA blank password, and TCP 445 firewall'
            )
          );
        } else {
          guestUnlockFailed = true;
          steps[gIdx].status = 'error';
          steps[gIdx].error =
            res.error ||
            tx(
              'Guest 무비밀번호 정책 개방 실패 (관리자 권한 확인 필요)',
              'Failed to unlock passwordless Guest policy (check administrator privileges)'
            );
        }
      } else {
        await new Promise((r) => setTimeout(r, 220));
        steps[gIdx].durationMs = Math.round(performance.now() - t0);
        webSimPolicyBase = {
          ...webSimPolicyBase,
          networkProfile: 'Private',
          allowInsecureGuestAuth: true,
          enableInsecureGuestLogons: true,
          guestNetworkLogonDenied: false,
          limitBlankPasswordUse: false,
          restrictNullSessAccess: false,
          restrictAnonymous: false,
          guestAccountEnabled: true,
          firewall445Allowed: true,
        };
        steps[gIdx].status = 'success';
        judgments.push(evaluateRebootJudgment({ mode: 'safe_compat', restartedServices: ['LanmanServer'] }));
        actionSet.add(
          tx(
            '[시뮬레이션] 호스트 Guest 무비밀번호 정책·빈 암호 제한·445 방화벽 완전 개방 완료',
            '[Simulation] Fully unlocked Host Guest passwordless policy, blank password limit, and TCP 445 firewall'
          )
        );
      }
      onProgress?.([...steps]);
    }

    const cleanIdx = steps.length - 1;
    steps[cleanIdx].status = 'running';
    onProgress?.([...steps]);
    const tClean = performance.now();
    latestPolicy = await this.inspectOsNetworkPolicy(netInfo);
    const allSucceeded = failedModes.length === 0 && !guestUnlockFailed;
    if (allSucceeded) {
      await this.deletePendingHostPolicyTask(task.targetHostName);
      steps[cleanIdx].status = 'success';
      steps[cleanIdx].detail = tx(
        '호스트 스냅샷 갱신 및 USB 대기 작업 완료 제거',
        'Host snapshot updated and queued USB task removed'
      );
    } else {
      steps[cleanIdx].status = 'error';
      steps[cleanIdx].error = tx(
        '일부 단계 실패로 USB 대기 작업을 유지했습니다.',
        'Kept queued USB task because one or more steps failed.'
      );
    }
    steps[cleanIdx].durationMs = Math.round(performance.now() - tClean);
    onProgress?.([...steps]);

    const rebootJudgment = combineRebootJudgments(judgments);
    const summary = allSucceeded
      ? tx(
          `${task.requestedByHostName}에서 예약한 호스트 호환 정책 자동 적용 완료`,
          `Auto-applied host compatibility policies queued by ${task.requestedByHostName}`
        )
      : tx(
          '예약된 호스트 정책 적용 중 일부 오류가 발생했습니다.',
          'Some errors occurred while applying queued host policies.'
        );

    return {
      success: allSucceeded,
      appliedModes,
      failedModes,
      summary,
      appliedActions: Array.from(actionSet),
      rebootJudgment,
      updatedPolicy: latestPolicy,
    };
  },

  async openWindowsUpdateSettings(): Promise<{ success: boolean; message: string }> {
    if (window.ahbiShareElectron?.openPath) {
      const res = await window.ahbiShareElectron.openPath('ms-settings:windowsupdate');
      return {
        success: res.success,
        message: res.success
          ? tx('Windows Update 설정 창을 열었습니다.', 'Opened Windows Update settings.')
          : res.error || tx('Windows Update 설정 창을 열지 못했습니다.', 'Failed to open Windows Update settings.'),
      };
    }
    return {
      success: true,
      message: tx(
        '웹 미리보기 모드: Windows 실행 환경에서는 Windows Update 설정(ms-settings:windowsupdate)이 열립니다.',
        'Web preview mode: on Windows desktop, Windows Update settings (ms-settings:windowsupdate) open directly.'
      ),
    };
  },

  getLegacyRollbackSnapshot(): LegacyRollbackSnapshot | null {
    return readStore<LegacyRollbackSnapshot | null>(STORAGE_LEGACY_ROLLBACK_KEY, null);
  },

  async ensureLegacyRollbackSnapshot(netInfo?: LocalNetworkInfo): Promise<LegacyRollbackSnapshot | null> {
    const existing = this.getLegacyRollbackSnapshot();
    if (existing) return existing;
    const current = await this.inspectOsNetworkPolicy(netInfo);
    const snap: LegacyRollbackSnapshot = {
      capturedAt: formatLocaleTime(),
      hostName: netInfo?.hostname || 'LOCAL-PC',
      smbServerSigningRequired: current.smbServerSigningRequired,
      smbClientSigningRequired: current.smbClientSigningRequired,
      allowInsecureGuestAuth: current.allowInsecureGuestAuth,
      enableInsecureGuestLogons: current.enableInsecureGuestLogons,
      guestAccountEnabled: Boolean(current.guestAccountEnabled),
      guestNetworkLogonDenied: Boolean(current.guestNetworkLogonDenied),
      localAccountTokenFilterEnabled: Boolean(current.localAccountTokenFilterEnabled),
      smbEncryptData: current.smbEncryptData,
      smbRejectUnencryptedAccess: Boolean(current.smbRejectUnencryptedAccess),
      smb1Enabled: Boolean(current.smb1Enabled || current.smb1ServerEnabled),
      lmCompatibilityLevel: current.lmCompatibilityLevel,
    };
    this.saveLegacyRollbackSnapshot(snap);
    return snap;
  },

  saveLegacyRollbackSnapshot(snap: LegacyRollbackSnapshot): void {
    writeStore(STORAGE_LEGACY_ROLLBACK_KEY, snap);
  },

  clearLegacyRollbackSnapshot(): void {
    try {
      window.localStorage.removeItem(STORAGE_LEGACY_ROLLBACK_KEY);
    } catch {}
  },

  async exportLegacyScriptBundle(
    bundle: LegacyScriptBundle
  ): Promise<{ success: boolean; mode: 'usb-folder' | 'web-download'; directory?: string; message: string }> {
    if (window.ahbiShareElectron?.saveLegacyScripts) {
      const res = await window.ahbiShareElectron.saveLegacyScripts({
        folderName: bundle.folderName,
        files: bundle.files.map((f) => ({ name: f.name, content: f.content })),
      });
      return {
        success: res.success,
        mode: 'usb-folder',
        directory: res.directory,
        message: res.message,
      };
    }

    // Web preview fallback: trigger browser downloads cleanly for the bundle files
    return {
      success: true,
      mode: 'web-download',
      message: tx(
        `웹 미리보기 모드: 적용(.bat/.reg)과 원복(.bat/.reg) ${bundle.files.length}개 파일 다운로드를 준비했습니다.`,
        `Web preview mode: prepared ${bundle.files.length} apply/rollback (.bat/.reg) script files for download.`
      ),
    };
  },

  async requestSystemReboot(): Promise<{ success: boolean; message: string }> {
    if (window.ahbiShareElectron?.triggerSystemReboot) {
      return await window.ahbiShareElectron.triggerSystemReboot();
    }
    return {
      success: true,
      message: tx(
        '웹 프리뷰 시뮬레이션: Windows 런타임에서는 5초 후 컴퓨터를 안전하게 재부팅(shutdown /r /t 5)합니다.',
        'Web preview simulation: on Windows runtime, this safely reboots the PC in 5 seconds (shutdown /r /t 5).'
      ),
    };
  },

  exportCrossOsBridgeBundle(): { success: boolean; jsonContent: string; fileName: string; message: string } {
    const shares = this.getSavedShares();
    const mounts = this.getSavedMounts();
    const snapshot = this.getPortableSnapshot();
    const bridgePayload = {
      app: 'AhBi_Share_OneClick',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      shares,
      mounts,
      portableSnapshot: snapshot,
    };
    const jsonContent = JSON.stringify(bridgePayload, null, 2);
    const fileName = 'AhBiShare_CrossOS_Sync_Bridge.json';
    return {
      success: true,
      jsonContent,
      fileName,
      message: tx(
        'Win 10/11과 Win 7/8 레거시 앱 간 양방향 데이터 공유 브릿지 파일이 생성되었습니다.',
        'Generated bidirectional data sync bridge file between Win 10/11 and Win 7/8 legacy builds.'
      ),
    };
  },

  async importCrossOsBridgeData(
    jsonString: string,
    netInfo?: LocalNetworkInfo
  ): Promise<{ success: boolean; countShares: number; countMounts: number; countPolicies: number; message: string }> {
    try {
      const parsed = JSON.parse(jsonString);
      if (!parsed || typeof parsed !== 'object') {
        return {
          success: false,
          countShares: 0,
          countMounts: 0,
          countPolicies: 0,
          message: tx('올바르지 않은 브릿지 JSON 형식입니다.', 'Invalid bridge JSON format.'),
        };
      }

      const hasShares = Array.isArray(parsed.shares);
      const hasMounts = Array.isArray(parsed.mounts);
      const snapDoc = parsed.portableSnapshot?.document;
      const hasSnapshot = Boolean(snapDoc && typeof snapDoc === 'object');

      if (!hasShares && !hasMounts && !hasSnapshot) {
        return {
          success: false,
          countShares: 0,
          countMounts: 0,
          countPolicies: 0,
          message: tx(
            '가져올 공유/마운트/포터블 정책 데이터가 포함되어 있지 않습니다.',
            'No share, mount, or portable policy data found in bridge file.'
          ),
        };
      }

      const resolvedNet = netInfo || (await this.getLocalNetworkInfo());
      const localHostLower = (resolvedNet.hostname || '').trim().toLowerCase();

      let countShares = 0;
      let countMounts = 0;
      let countPolicies = 0;

      const promotedPortableEntries: PortableHostShareEntry[] = [];

      if (hasShares) {
        const validShares = parsed.shares.filter(
          (item: unknown): item is ActiveShare =>
            Boolean(item && typeof item === 'object' && 'shareName' in item && 'uncPath' in item)
        );
        const existingShares = readStore<ActiveShare[]>(STORAGE_SHARES_KEY, []);
        const shareMap = new Map<string, ActiveShare>(
          existingShares.map((s) => [s.shareName.trim().toLowerCase(), sanitizeLocalShareForStorage(s, resolvedNet)])
        );

        for (const sh of validShares) {
          const decodedToken = sh.connectionCode ? decodeConnectionCode(sh.connectionCode) : null;
          const resolvedPassword = sh.restoredPassword || decodedToken?.password || '';
          const entryHost = (sh.sourceHostName || resolvedNet.hostname || 'REMOTE').trim();
          const entryHostLower = entryHost.toLowerCase();
          const isLocalShare = !sh.sourceHostName || entryHostLower === localHostLower;

          if (resolvedPassword) {
            setCachedPassword(entryHost, sh.shareName, resolvedPassword);
          }

          if (isLocalShare) {
            const sanitizedLocal = sanitizeLocalShareForStorage(
              {
                ...sh,
                sourceHostName: entryHost,
                sourceIp: sh.sourceIp || resolvedNet.primaryIp,
              },
              resolvedNet
            );
            shareMap.set(sanitizedLocal.shareName.trim().toLowerCase(), sanitizedLocal);
          }

          const fullCode = rehydrateCodeWithPassword(
            {
              sourceHostName: entryHost,
              sourceIp: sh.sourceIp || resolvedNet.primaryIp,
              shareName: sh.shareName,
              authMode: sh.authMode,
              username: sh.username,
              createdAt: sh.createdAt,
              connectionCode: sh.connectionCode || '',
            },
            resolvedPassword || undefined
          );

          promotedPortableEntries.push({
            sourceHostName: entryHost,
            sourceIp: sh.sourceIp || decodedToken?.ip || resolvedNet.primaryIp,
            shareName: sh.shareName,
            folderPath: sh.folderPath || '',
            uncPath: sh.uncPath,
            authMode: sh.authMode || 'guest',
            permission: sh.permission || 'read',
            username: sh.authMode === 'account' ? sh.username || decodedToken?.username : undefined,
            password: sh.authMode === 'account' ? resolvedPassword || undefined : undefined,
            createdAt: sh.createdAt || formatLocaleTime(),
            updatedAt: sh.updatedAt || new Date().toISOString(),
            ...(typeof sh.ttlMinutes === 'number' && sh.ttlMinutes > 0 ? { ttlMinutes: sh.ttlMinutes } : {}),
            ...(sh.expiresAt ? { expiresAt: sh.expiresAt } : {}),
            ...(typeof sh.autoRevokeOnExpiry === 'boolean' ? { autoRevokeOnExpiry: sh.autoRevokeOnExpiry } : {}),
            connectionCode: fullCode,
          });
        }

        writeStore(STORAGE_SHARES_KEY, Array.from(shareMap.values()));
        countShares = validShares.length;
      }

      if (hasMounts) {
        const validMounts = parsed.mounts.filter(
          (item: unknown): item is MountedDrive =>
            Boolean(item && typeof item === 'object' && 'driveLetter' in item && 'uncPath' in item)
        );
        const existingMounts = readStore<MountedDrive[]>(STORAGE_MOUNTS_KEY, []);
        const mountMap = new Map<string, MountedDrive>(
          existingMounts.map((m) => [m.driveLetter.trim().toUpperCase(), m])
        );
        for (const m of validMounts) {
          mountMap.set(m.driveLetter.trim().toUpperCase(), m);
        }
        writeStore(STORAGE_MOUNTS_KEY, Array.from(mountMap.values()));
        countMounts = validMounts.length;
      }

      if (hasSnapshot || promotedPortableEntries.length > 0) {
        const existingPortable = latestPortableDoc.shares || [];
        const portableMap = new Map<string, PortableHostShareEntry>(
          existingPortable.map((e) => [
            `${(e.sourceHostName || '').trim().toLowerCase()}::${e.shareName.trim().toLowerCase()}`,
            e,
          ])
        );

        for (const entry of promotedPortableEntries) {
          const key = `${(entry.sourceHostName || '').trim().toLowerCase()}::${entry.shareName.trim().toLowerCase()}`;
          portableMap.set(key, entry);
        }

        const importedPortableShares: PortableHostShareEntry[] =
          hasSnapshot && Array.isArray(snapDoc.shares)
            ? snapDoc.shares.filter(
                (item: unknown): item is PortableHostShareEntry =>
                  Boolean(item && typeof item === 'object' && 'shareName' in item && 'sourceHostName' in item)
              )
            : [];
        for (const entry of importedPortableShares) {
          if (entry.password) {
            setCachedPassword(entry.sourceHostName, entry.shareName, entry.password);
          }
          const key = `${(entry.sourceHostName || '').trim().toLowerCase()}::${entry.shareName.trim().toLowerCase()}`;
          portableMap.set(key, entry);
        }

        const importedPolicies: Record<string, HostPolicySnapshot> =
          hasSnapshot && snapDoc.hostPolicies && typeof snapDoc.hostPolicies === 'object'
            ? (snapDoc.hostPolicies as Record<string, HostPolicySnapshot>)
            : {};
        countPolicies = Object.keys(importedPolicies).length;

        const mergedPolicies: Record<string, HostPolicySnapshot> = {
          ...(latestPortableDoc.hostPolicies || {}),
          ...importedPolicies,
        };

        const importedPendingActions: Record<string, PendingHostPolicyTask> =
          hasSnapshot && snapDoc.pendingHostActions && typeof snapDoc.pendingHostActions === 'object'
            ? (snapDoc.pendingHostActions as Record<string, PendingHostPolicyTask>)
            : {};
        const mergedPendingActions: Record<string, PendingHostPolicyTask> = {
          ...(latestPortableDoc.pendingHostActions || {}),
          ...importedPendingActions,
        };

        const importedTickets: TroubleshootTicket[] =
          hasSnapshot && Array.isArray(snapDoc.troubleshootTickets)
            ? (snapDoc.troubleshootTickets as TroubleshootTicket[])
            : [];
        const mergedTicketsMap = new Map<string, TroubleshootTicket>();
        for (const t of latestPortableDoc.troubleshootTickets || []) {
          if (t?.ticketId) mergedTicketsMap.set(t.ticketId, t);
        }
        for (const t of importedTickets) {
          if (t?.ticketId && !mergedTicketsMap.has(t.ticketId)) {
            mergedTicketsMap.set(t.ticketId, t);
          }
        }
        const mergedTickets = Array.from(mergedTicketsMap.values()).slice(0, 30);

        const nextDoc: PortableShareDocument = {
          schemaVersion: 1,
          updatedAt: new Date().toISOString(),
          shares: Array.from(portableMap.values()),
          ...(Object.keys(mergedPolicies).length > 0 ? { hostPolicies: mergedPolicies } : {}),
          ...(Object.keys(mergedPendingActions).length > 0
            ? { pendingHostActions: mergedPendingActions }
            : {}),
          ...(mergedTickets.length > 0 ? { troubleshootTickets: mergedTickets } : {}),
          ...(snapDoc?.lastClientTarget
            ? { lastClientTarget: snapDoc.lastClientTarget }
            : latestPortableDoc.lastClientTarget
              ? { lastClientTarget: latestPortableDoc.lastClientTarget }
              : {}),
        };

        const saveRes = window.ahbiShareElectron?.savePortableData
          ? await window.ahbiShareElectron.savePortableData(nextDoc)
          : await saveWebPreviewPortable(nextDoc);
        latestPortableDoc = saveRes.document;
        latestPortableStatus = saveRes.status;
        if (countShares === 0 && importedPortableShares.length > 0) {
          countShares = importedPortableShares.length;
        }
      }

      return {
        success: true,
        countShares,
        countMounts,
        countPolicies,
        message: tx(
          `브릿지 데이터 가져오기 성공 (공유 ${countShares}건, 마운트 ${countMounts}건, 호스트 정책 ${countPolicies}건 동기화됨)`,
          `Bridge data imported (synced ${countShares} share(s), ${countMounts} mount(s), ${countPolicies} host policy/policies)`
        ),
      };
    } catch (err) {
      return {
        success: false,
        countShares: 0,
        countMounts: 0,
        countPolicies: 0,
        message: tx(
          `브릿지 데이터 파싱 실패: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
          `Failed to parse bridge data: ${err instanceof Error ? err.message : 'Unknown error'}`
        ),
      };
    }
  },

  buildLocationProfileSnapshot(params: {
    profileId?: string;
    locationName: string;
    description?: string;
    netInfo: LocalNetworkInfo;
    includeHost?: boolean;
    includeClient?: boolean;
    includeNetworkHint?: boolean;
    hostConfig?: HostConfig;
    activeShares?: ActiveShare[];
    clientConfig?: ClientTargetConfig;
    mountedDrives?: MountedDrive[];
    preferredPatchMode?: PolicyPatchMode;
    existingCreatedAt?: string;
  }): LocationProfileFile {
    const cleanName = params.locationName.trim() || tx('새 사용장소', 'New Location');
    const profileId = normalizeLocationProfileId(params.profileId, cleanName);
    const nowIso = new Date().toISOString();

    const includeHost = params.includeHost !== false;
    const includeClient = params.includeClient !== false;
    const includeNetworkHint = params.includeNetworkHint !== false;

    const hostPreset: LocationHostPreset | undefined =
      includeHost && params.hostConfig
        ? (() => {
            const isAccountMode = params.hostConfig.authMode === 'account';
            const { accessScope, strictSingleUser } = isAccountMode
              ? resolveScopeAndStrict(params.hostConfig.accessScope, params.hostConfig.strictSingleUser)
              : { accessScope: undefined, strictSingleUser: undefined };
            const intendedClientHost = isAccountMode ? params.hostConfig.intendedClientHost?.trim() || undefined : undefined;
            const allowedPeers =
              isAccountMode &&
              (accessScope === 'single_peer' || accessScope === 'multi_peer') &&
              Array.isArray(params.hostConfig.allowedPeers)
                ? params.hostConfig.allowedPeers
                : undefined;
            return {
              folderPath: params.hostConfig.folderPath,
              shareName: params.hostConfig.shareName,
              authMode: params.hostConfig.authMode,
              permission: params.hostConfig.permission,
              username: params.hostConfig.username,
              password: isAccountMode ? params.hostConfig.password : '',
              ttlMinutes: params.hostConfig.ttlMinutes,
              autoRevokeOnExpiry: params.hostConfig.autoRevokeOnExpiry,
              ...(accessScope ? { accessScope } : {}),
              ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
              ...(intendedClientHost ? { intendedClientHost } : {}),
              ...(allowedPeers ? { allowedPeers } : {}),
            };
          })()
        : undefined;

    const savedShares: PortableHostShareEntry[] = includeHost
      ? (params.activeShares || []).map((sh) => {
          const isAccountMode = sh.authMode === 'account';
          const decoded = decodeConnectionCode(sh.connectionCode);
          const { accessScope, strictSingleUser } = isAccountMode
            ? resolveScopeAndStrict(sh.accessScope, sh.strictSingleUser)
            : { accessScope: undefined, strictSingleUser: undefined };
          const intendedClientHost = isAccountMode ? sh.intendedClientHost?.trim() || undefined : undefined;
          const shHost = sh.sourceHostName || params.netInfo.hostname;
          const shIp = sh.sourceIp || params.netInfo.primaryIp;
          const pwd = isAccountMode
            ? sh.restoredPassword || decoded?.password || getCachedPassword(shHost, sh.shareName) || ''
            : '';
          const rehydratedPeers =
            isAccountMode &&
            (accessScope === 'single_peer' || accessScope === 'multi_peer') &&
            Array.isArray(sh.allowedPeers) &&
            sh.allowedPeers.length > 0
              ? sh.allowedPeers.map((p, idx) => {
                  const pDecoded = p.connectionCode ? decodeConnectionCode(p.connectionCode) : null;
                  const pUser = (p.username || pDecoded?.username || '').trim();
                  const pPass =
                    p.password ||
                    pDecoded?.password ||
                    (pUser ? getCachedPeerPassword(shHost, sh.shareName, pUser) : '') ||
                    (sh.allowedPeers!.length === 1 ? pwd : '');
                  const pIntended = (p.intendedClientHost || pDecoded?.intendedClientHost || intendedClientHost || '').trim() || undefined;
                  return {
                    ...p,
                    id: p.id || `peer-${idx + 1}`,
                    username: pUser,
                    ...(pPass ? { password: pPass } : {}),
                    ...(pIntended ? { intendedClientHost: pIntended } : {}),
                    connectionCode: rehydrateCodeWithPassword(
                      {
                        sourceHostName: shHost,
                        sourceIp: shIp,
                        shareName: sh.shareName,
                        authMode: sh.authMode,
                        username: pUser,
                        createdAt: p.createdAt || sh.createdAt,
                        connectionCode: p.connectionCode || '',
                        accessScope,
                        strictSingleUser,
                        intendedClientHost: pIntended,
                      },
                      pPass || undefined
                    ),
                  };
                })
              : undefined;
          return {
            sourceHostName: shHost,
            sourceIp: shIp,
            shareName: sh.shareName,
            folderPath: sh.folderPath,
            uncPath: sh.uncPath,
            authMode: sh.authMode,
            permission: sh.permission,
            username: sh.username,
            ...(pwd ? { password: pwd } : {}),
            createdAt: sh.createdAt,
            updatedAt: sh.updatedAt || nowIso,
            ...(typeof sh.ttlMinutes === 'number' && sh.ttlMinutes > 0 ? { ttlMinutes: sh.ttlMinutes } : {}),
            ...(sh.expiresAt ? { expiresAt: sh.expiresAt } : {}),
            ...(typeof sh.autoRevokeOnExpiry === 'boolean' ? { autoRevokeOnExpiry: sh.autoRevokeOnExpiry } : {}),
            ...(accessScope ? { accessScope } : {}),
            ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
            ...(intendedClientHost ? { intendedClientHost } : {}),
            ...(rehydratedPeers ? { allowedPeers: rehydratedPeers } : {}),
            connectionCode: rehydrateCodeWithPassword(
              {
                sourceHostName: shHost,
                sourceIp: shIp,
                shareName: sh.shareName,
                authMode: sh.authMode,
                username: sh.username,
                createdAt: sh.createdAt,
                connectionCode: sh.connectionCode,
                accessScope,
                strictSingleUser,
                intendedClientHost,
              },
              pwd || undefined
            ),
          };
        })
      : [];

    const clientMap = new Map<string, LocationClientTargetEntry>();
    if (includeClient) {
      for (const m of params.mountedDrives || []) {
        const dl = m.driveLetter.replace(/:?$/, ':').toUpperCase();
        const formMatch =
          params.clientConfig &&
          params.clientConfig.targetHost.trim().toLowerCase() === m.targetHost.trim().toLowerCase() &&
          params.clientConfig.shareName.trim().toLowerCase() === m.shareName.trim().toLowerCase();
        const resolvedAuthMode: AuthMode =
          formMatch && params.clientConfig?.authMode === 'account' ? 'account' : m.authMode;
        const resolvedClientUsername =
          formMatch && params.clientConfig?.username?.trim()
            ? params.clientConfig.username.trim()
            : m.username || '';
        const cachedClientPwd =
          resolvedAuthMode === 'account'
            ? (formMatch && params.clientConfig?.authMode === 'account' && params.clientConfig.password
                ? params.clientConfig.password
                : getCachedPassword(m.targetHost, m.shareName) || '')
            : '';
        clientMap.set(dl, {
          targetHost: m.targetHost,
          shareName: m.shareName,
          driveLetter: dl,
          authMode: resolvedAuthMode,
          ...(resolvedClientUsername ? { username: resolvedClientUsername } : {}),
          ...(cachedClientPwd ? { password: cachedClientPwd } : {}),
          persistent: formMatch ? params.clientConfig?.persistent !== false : true,
        });
      }
      if (params.clientConfig && params.clientConfig.targetHost.trim() && params.clientConfig.shareName.trim()) {
        const dl = (params.clientConfig.driveLetter || 'Z:').replace(/:?$/, ':').toUpperCase();
        if (!clientMap.has(dl)) {
          clientMap.set(dl, {
            targetHost: params.clientConfig.targetHost.trim(),
            shareName: params.clientConfig.shareName.trim(),
            driveLetter: dl,
            authMode: params.clientConfig.authMode,
            ...(params.clientConfig.username.trim() ? { username: params.clientConfig.username.trim() } : {}),
            ...(params.clientConfig.authMode === 'account' && params.clientConfig.password
              ? { password: params.clientConfig.password }
              : {}),
            persistent: params.clientConfig.persistent,
          });
        }
      }
    }

    return {
      schemaVersion: 1,
      profileId,
      locationName: cleanName,
      description: (params.description || '').trim(),
      networkHint: includeNetworkHint
        ? {
            subnetPrefix: params.netInfo.subnetPrefix,
            primaryIp: params.netInfo.primaryIp,
            hostname: params.netInfo.hostname,
            adapterName: params.netInfo.adapterName,
          }
        : { subnetPrefix: '', primaryIp: '', hostname: '' },
      createdAt: params.existingCreatedAt || nowIso,
      updatedAt: nowIso,
      ...(hostPreset ? { hostPreset } : {}),
      savedShares,
      clientTargets: Array.from(clientMap.values()),
      ...(params.preferredPatchMode ? { preferredPatchMode: params.preferredPatchMode } : {}),
    };
  },

  async listLocationProfiles(): Promise<{
    success: boolean;
    directory: string;
    writable: boolean;
    profiles: LocationProfileSummary[];
  }> {
    if (window.ahbiShareElectron?.listLocationProfiles) {
      return await window.ahbiShareElectron.listLocationProfiles();
    }
    const stored = readStore<LocationProfileFile[]>(STORAGE_LOCATIONS_SIM_KEY, []);
    const summaries: LocationProfileSummary[] = stored
      .map((p) => ({
        profileId: p.profileId,
        locationName: p.locationName,
        description: p.description || '',
        networkHint: p.networkHint || { subnetPrefix: '', primaryIp: '', hostname: '' },
        shareCount: Array.isArray(p.savedShares) ? p.savedShares.length : 0,
        clientTargetCount: Array.isArray(p.clientTargets) ? p.clientTargets.length : 0,
        ...(p.preferredPatchMode ? { preferredPatchMode: p.preferredPatchMode } : {}),
        createdAt: p.createdAt || '',
        updatedAt: p.updatedAt || '',
        fileName: `${p.profileId}.location.json`,
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return {
      success: true,
      directory: tx('웹 브라우저 사용장소 보관함', 'Web Browser Location Vault'),
      writable: true,
      profiles: summaries,
    };
  },

  cacheLocationProfileCredentials(profile: LocationProfileFile): void {
    runtimeLocationHostPasswordCache.delete(profile.profileId);
    const targetPrefix = `${profile.profileId}::`;
    for (const key of Array.from(runtimeLocationTargetPasswordCache.keys())) {
      if (key.startsWith(targetPrefix)) {
        runtimeLocationTargetPasswordCache.delete(key);
      }
    }
    if (profile.hostPreset?.authMode === 'account' && profile.hostPreset.password) {
      runtimeLocationHostPasswordCache.set(profile.profileId, profile.hostPreset.password);
    }
    for (const sh of profile.savedShares || []) {
      const shHost = sh.sourceHostName || 'LOCATION';
      if (sh.authMode === 'account' && sh.password) {
        setCachedPassword(shHost, sh.shareName, sh.password);
      } else {
        runtimeSharePasswordCache.delete(cacheKeyForShare(shHost, sh.shareName));
      }
      if (sh.authMode === 'account' && Array.isArray(sh.allowedPeers)) {
        for (const p of sh.allowedPeers) {
          if (p.password && p.username) {
            setCachedPeerPassword(shHost, sh.shareName, p.username, p.password);
          }
        }
      }
    }
    for (const ct of profile.clientTargets || []) {
      if (ct.authMode === 'account' && ct.password) {
        runtimeLocationTargetPasswordCache.set(
          `${profile.profileId}::${ct.driveLetter.toUpperCase()}`,
          ct.password
        );
        setCachedPassword(ct.targetHost, ct.shareName, ct.password);
      }
    }
  },

  async saveEditedLocationProfile(edited: LocationProfileFile): Promise<{
    success: boolean;
    profile?: LocationProfileFile;
    summary?: LocationProfileSummary;
    filePath?: string;
    error?: string;
  }> {
    const cleanName = edited.locationName.trim() || tx('이름 없는 장소', 'Unnamed Location');
    const nowIso = new Date().toISOString();

    const normalizeFolder = (rawPath: string) => {
      const cleaned = (rawPath.trim() || 'C:\\AhBiShared').replace(/\//g, '\\').replace(/\\+$/, '');
      return /^[A-Za-z]:$/.test(cleaned) ? `${cleaned}\\` : cleaned;
    };

    const normalizedHostPreset: LocationHostPreset | undefined = edited.hostPreset
      ? (() => {
          const authMode = edited.hostPreset.authMode === 'account' ? 'account' : 'guest';
          const permission: 'full' | 'read' = edited.hostPreset.permission === 'read' ? 'read' : 'full';
          const ttlMinutes =
            typeof edited.hostPreset.ttlMinutes === 'number' && edited.hostPreset.ttlMinutes > 0
              ? Math.round(edited.hostPreset.ttlMinutes)
              : undefined;
          const { accessScope, strictSingleUser } =
            authMode === 'account'
              ? resolveScopeAndStrict(edited.hostPreset.accessScope, edited.hostPreset.strictSingleUser)
              : { accessScope: undefined, strictSingleUser: undefined };
          const intendedClientHost =
            authMode === 'account' && (accessScope === 'single_peer' || accessScope === 'multi_peer')
              ? edited.hostPreset.intendedClientHost?.trim() || undefined
              : undefined;
          let username = authMode === 'account' ? edited.hostPreset.username.trim() || 'AhBiShare' : '';
          let password = authMode === 'account' ? edited.hostPreset.password || '' : '';
          let encryptedCredentials =
            authMode === 'account' && !password ? edited.hostPreset.encryptedCredentials : undefined;
          let normalizedPeers: PeerAccountGrant[] | undefined;
          if (authMode === 'account' && accessScope === 'multi_peer') {
            const rawPeers = Array.isArray(edited.hostPreset.allowedPeers) ? edited.hostPreset.allowedPeers : [];
            const cleanedPeers = rawPeers
              .filter((p) => Boolean((p.username || '').trim()))
              .map((p, idx) => {
                const pPass = p.password || '';
                const pIntended = (p.intendedClientHost || '').trim() || undefined;
                return {
                  id: p.id || `peer-${idx + 1}`,
                  username: p.username.trim(),
                  ...(pPass ? { password: pPass } : {}),
                  ...(!pPass && p.encryptedCredentials ? { encryptedCredentials: p.encryptedCredentials } : {}),
                  permission: (p.permission === 'read' ? 'read' : 'full') as 'full' | 'read',
                  ...(pIntended ? { intendedClientHost: pIntended } : {}),
                  ...(p.createdAt ? { createdAt: p.createdAt } : {}),
                };
              });
            if (cleanedPeers.length > 0) {
              normalizedPeers = cleanedPeers;
              username = cleanedPeers[0].username;
              password = cleanedPeers[0].password || '';
              encryptedCredentials = !password ? cleanedPeers[0].encryptedCredentials : undefined;
            }
          } else if (authMode === 'account' && accessScope === 'single_peer') {
            normalizedPeers = [
              {
                id: edited.hostPreset.allowedPeers?.[0]?.id || 'single-peer',
                username,
                ...(password ? { password } : {}),
                ...(!password && encryptedCredentials ? { encryptedCredentials } : {}),
                permission,
                ...(intendedClientHost ? { intendedClientHost } : {}),
              },
            ];
          }
          return {
            folderPath: normalizeFolder(edited.hostPreset.folderPath),
            shareName: edited.hostPreset.shareName.trim() || 'AhBiShared',
            authMode,
            permission: normalizedPeers?.[0]?.permission || permission,
            username,
            password,
            ...(encryptedCredentials ? { encryptedCredentials } : {}),
            ...(ttlMinutes ? { ttlMinutes, autoRevokeOnExpiry: Boolean(edited.hostPreset.autoRevokeOnExpiry) } : {}),
            ...(accessScope ? { accessScope } : {}),
            ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
            ...(intendedClientHost ? { intendedClientHost } : {}),
            ...(normalizedPeers ? { allowedPeers: normalizedPeers } : {}),
          };
        })()
      : undefined;

    const normalizedShares: PortableHostShareEntry[] = (edited.savedShares || [])
      .filter((sh) => sh.shareName.trim() && sh.folderPath.trim())
      .map((sh) => {
        const authMode = sh.authMode === 'account' ? 'account' : 'guest';
        const shareName = sh.shareName.trim();
        const folderPath = normalizeFolder(sh.folderPath);
        const sourceHostName = (sh.sourceHostName || edited.networkHint?.hostname || '').trim();
        const sourceIp = (sh.sourceIp || edited.networkHint?.primaryIp || '').trim();
        const uncHost = sourceIp || sourceHostName || 'localhost';
        const permission: 'full' | 'read' = sh.permission === 'read' ? 'read' : 'full';
        const ttlMinutes =
          typeof sh.ttlMinutes === 'number' && sh.ttlMinutes > 0 ? Math.round(sh.ttlMinutes) : undefined;
        const createdAt = sh.createdAt || formatLocaleTime();
        const { accessScope, strictSingleUser } =
          authMode === 'account'
            ? resolveScopeAndStrict(sh.accessScope, sh.strictSingleUser)
            : { accessScope: undefined, strictSingleUser: undefined };
        const intendedClientHost =
          authMode === 'account' && (accessScope === 'single_peer' || accessScope === 'multi_peer')
            ? sh.intendedClientHost?.trim() || undefined
            : undefined;
        let username = authMode === 'account' ? (sh.username || 'AhBiShare').trim() : undefined;
        let password = authMode === 'account' ? sh.password || undefined : undefined;
        let encryptedCredentials =
          authMode === 'account' && !password ? sh.encryptedCredentials : undefined;
        let normalizedPeers: PeerAccountGrant[] | undefined;

        if (authMode === 'account' && accessScope === 'multi_peer') {
          const rawPeers = Array.isArray(sh.allowedPeers) ? sh.allowedPeers : [];
          const cleaned = rawPeers
            .filter((p) => Boolean((p.username || '').trim()))
            .map((p, idx) => {
              const pUser = p.username.trim();
              const pPass = p.password || undefined;
              const pIntended = (p.intendedClientHost || '').trim() || undefined;
              const pCreatedAt = p.createdAt || createdAt;
              const pPerm: 'full' | 'read' = p.permission === 'read' ? 'read' : 'full';
              return {
                id: p.id || `peer-${idx + 1}`,
                username: pUser,
                ...(pPass ? { password: pPass } : {}),
                ...(!pPass && p.encryptedCredentials ? { encryptedCredentials: p.encryptedCredentials } : {}),
                permission: pPerm,
                ...(pIntended ? { intendedClientHost: pIntended } : {}),
                createdAt: pCreatedAt,
                connectionCode: encodeConnectionCode({
                  v: 1,
                  hostName: sourceHostName,
                  ip: sourceIp,
                  shareName,
                  authMode: 'account',
                  username: pUser,
                  ...(pPass ? { password: pPass } : {}),
                  createdAt: pCreatedAt,
                  accessScope: 'multi_peer',
                  strictSingleUser: false,
                  ...(pIntended ? { intendedClientHost: pIntended } : {}),
                }),
              };
            });
          if (cleaned.length > 0) {
            normalizedPeers = cleaned;
            username = cleaned[0].username;
            password = cleaned[0].password;
            encryptedCredentials = !password ? cleaned[0].encryptedCredentials : undefined;
          }
        } else if (authMode === 'account' && accessScope === 'single_peer' && username) {
          const singleCode = encodeConnectionCode({
            v: 1,
            hostName: sourceHostName,
            ip: sourceIp,
            shareName,
            authMode: 'account',
            username,
            ...(password ? { password } : {}),
            createdAt,
            accessScope: 'single_peer',
            strictSingleUser: true,
            ...(intendedClientHost ? { intendedClientHost } : {}),
          });
          normalizedPeers = [
            {
              id: sh.allowedPeers?.[0]?.id || 'single-peer',
              username,
              ...(password ? { password } : {}),
              ...(!password && encryptedCredentials ? { encryptedCredentials } : {}),
              permission,
              ...(intendedClientHost ? { intendedClientHost } : {}),
              createdAt,
              connectionCode: singleCode,
            },
          ];
        }

        const freshCode =
          normalizedPeers?.[0]?.connectionCode ||
          encodeConnectionCode({
            v: 1,
            hostName: sourceHostName,
            ip: sourceIp,
            shareName,
            authMode,
            ...(username ? { username } : {}),
            ...(password ? { password } : {}),
            createdAt,
            ...(accessScope ? { accessScope } : {}),
            ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
            ...(intendedClientHost ? { intendedClientHost } : {}),
          });
        return {
          sourceHostName,
          sourceIp,
          shareName,
          folderPath,
          uncPath: `\\\\${uncHost}\\${shareName}`,
          authMode,
          permission: normalizedPeers?.[0]?.permission || permission,
          ...(username ? { username } : {}),
          ...(password ? { password } : {}),
          ...(encryptedCredentials ? { encryptedCredentials } : {}),
          createdAt,
          updatedAt: nowIso,
          ...(ttlMinutes
            ? {
                ttlMinutes,
                ...(sh.expiresAt ? { expiresAt: sh.expiresAt } : {}),
                autoRevokeOnExpiry: Boolean(sh.autoRevokeOnExpiry),
              }
            : {}),
          ...(accessScope ? { accessScope } : {}),
          ...(typeof strictSingleUser === 'boolean' ? { strictSingleUser } : {}),
          ...(intendedClientHost ? { intendedClientHost } : {}),
          ...(normalizedPeers ? { allowedPeers: normalizedPeers } : {}),
          connectionCode: freshCode,
        };
      });

    const normalizedClientTargets: LocationClientTargetEntry[] = (edited.clientTargets || [])
      .filter((ct) => ct.targetHost.trim() && ct.shareName.trim())
      .map((ct) => {
        const authMode = ct.authMode === 'account' ? 'account' : 'guest';
        const driveLetter = (ct.driveLetter.trim() || 'Z:').replace(/:?$/, ':').toUpperCase();
        const username = authMode === 'account' ? (ct.username || '').trim() : '';
        const password = authMode === 'account' ? ct.password || '' : '';
        return {
          targetHost: ct.targetHost.trim(),
          shareName: ct.shareName.trim(),
          driveLetter,
          authMode,
          ...(username ? { username } : {}),
          ...(password ? { password } : {}),
          ...(authMode === 'account' && !password && ct.encryptedCredentials
            ? { encryptedCredentials: ct.encryptedCredentials }
            : {}),
          persistent: ct.persistent !== false,
        };
      });

    const normalizedProfile: LocationProfileFile = {
      schemaVersion: 1,
      profileId: normalizeLocationProfileId(edited.profileId, cleanName),
      locationName: cleanName,
      description: (edited.description || '').trim(),
      networkHint: {
        subnetPrefix: (edited.networkHint?.subnetPrefix || '').trim(),
        primaryIp: (edited.networkHint?.primaryIp || '').trim(),
        hostname: (edited.networkHint?.hostname || '').trim(),
        ...(edited.networkHint?.adapterName?.trim()
          ? { adapterName: edited.networkHint.adapterName.trim() }
          : {}),
      },
      createdAt: edited.createdAt || nowIso,
      updatedAt: nowIso,
      ...(normalizedHostPreset ? { hostPreset: normalizedHostPreset } : {}),
      savedShares: normalizedShares,
      clientTargets: normalizedClientTargets,
      ...(edited.preferredPatchMode ? { preferredPatchMode: edited.preferredPatchMode } : {}),
    };

    return await this.saveLocationProfile(normalizedProfile);
  },

  async saveLocationProfile(profile: LocationProfileFile): Promise<{
    success: boolean;
    profile?: LocationProfileFile;
    summary?: LocationProfileSummary;
    filePath?: string;
    error?: string;
  }> {
    if (window.ahbiShareElectron?.saveLocationProfile) {
      const res = await window.ahbiShareElectron.saveLocationProfile(profile);
      if (res.success && res.profile) {
        this.cacheLocationProfileCredentials(res.profile);
      }
      return res;
    }

    return await runSerializedWebLocationOp(async () => {

    let diskHostPreset: LocationHostPreset | undefined;
    let runtimeHostPreset: LocationHostPreset | undefined;
    if (profile.hostPreset) {
      const hp = profile.hostPreset;
      const hpUser = hp.username || '';
      let hpPass = hp.authMode === 'account' ? hp.password || '' : '';
      let hpEnc = hp.authMode === 'account' ? hp.encryptedCredentials : undefined;
      if (hp.authMode === 'account' && !hpPass && hpEnc) {
        const dec = await decryptWebSimCredentials(hpEnc);
        if (dec.ok) {
          hpPass = dec.password;
        }
      }
      if (hp.authMode === 'account' && !hpPass) {
        hpPass = runtimeLocationHostPasswordCache.get(profile.profileId) || '';
      }
      if (hp.authMode === 'account' && hpPass) {
        hpEnc = (await encryptWebSimCredentials(hpUser, hpPass)) || hpEnc;
      } else if (hp.authMode !== 'account') {
        hpEnc = undefined;
      }
      const isHpAccount = hp.authMode === 'account';
      const { accessScope: hpScope, strictSingleUser: hpStrict } = isHpAccount
        ? resolveScopeAndStrict(hp.accessScope, hp.strictSingleUser)
        : { accessScope: undefined, strictSingleUser: undefined };
      const hpIntended = isHpAccount ? hp.intendedClientHost?.trim() || undefined : undefined;
      const { diskPeers: hpDiskPeers, runtimePeers: hpRuntimePeers } = isHpAccount
        ? await prepareWebAllowedPeersForDisk(hp.allowedPeers, {
            sourceHostName: '',
            sourceIp: '',
            shareName: hp.shareName || 'AhBiShared',
            createdAt: '',
            authMode: hp.authMode,
            accessScope: hpScope,
            strictSingleUser: hpStrict,
            intendedClientHost: hpIntended,
          })
        : { diskPeers: undefined, runtimePeers: undefined };
      diskHostPreset = {
        ...hp,
        password: '',
        ...(hpEnc ? { encryptedCredentials: hpEnc } : { encryptedCredentials: undefined }),
        accessScope: hpScope,
        strictSingleUser: hpStrict,
        intendedClientHost: hpIntended,
        allowedPeers: hpDiskPeers,
      };
      runtimeHostPreset = {
        ...hp,
        password: hpPass,
        ...(hpEnc ? { encryptedCredentials: hpEnc } : { encryptedCredentials: undefined }),
        accessScope: hpScope,
        strictSingleUser: hpStrict,
        intendedClientHost: hpIntended,
        allowedPeers: hpRuntimePeers,
      };
    }

    const diskShares: PortableHostShareEntry[] = [];
    const runtimeShares: PortableHostShareEntry[] = [];
    for (const sh of profile.savedShares || []) {
      let shUser = sh.username || '';
      let shPass = sh.authMode === 'account' ? sh.password || '' : '';
      let shEnc = sh.authMode === 'account' ? sh.encryptedCredentials : undefined;
      if (sh.authMode === 'account' && !shPass && shEnc) {
        const dec = await decryptWebSimCredentials(shEnc);
        if (dec.ok) {
          shUser = shUser || dec.username;
          shPass = dec.password;
        }
      }
      if (sh.authMode === 'account' && !shPass && sh.connectionCode) {
        const parsedCode = decodeConnectionCode(sh.connectionCode);
        if (parsedCode?.password) {
          shUser = shUser || parsedCode.username || '';
          shPass = parsedCode.password;
        }
      }
      if (sh.authMode === 'account' && !shPass) {
        shPass =
          getCachedPassword(sh.sourceHostName || 'LOCATION', sh.shareName) ||
          getCachedPassword('LOCATION', sh.shareName) ||
          '';
      }
      if (sh.authMode === 'account' && shPass) {
        shEnc = (await encryptWebSimCredentials(shUser, shPass)) || shEnc;
      } else if (sh.authMode !== 'account') {
        shEnc = undefined;
      }
      const isShAccount = sh.authMode === 'account';
      const { accessScope: shScope, strictSingleUser: shStrict } = isShAccount
        ? resolveScopeAndStrict(sh.accessScope, sh.strictSingleUser)
        : { accessScope: undefined, strictSingleUser: undefined };
      const shIntended = isShAccount ? sh.intendedClientHost?.trim() || undefined : undefined;
      const { diskPeers, runtimePeers } = isShAccount
        ? await prepareWebAllowedPeersForDisk(sh.allowedPeers, {
            sourceHostName: sh.sourceHostName,
            sourceIp: sh.sourceIp,
            shareName: sh.shareName,
            createdAt: sh.createdAt,
            authMode: sh.authMode,
            accessScope: shScope,
            strictSingleUser: shStrict,
            intendedClientHost: shIntended,
          })
        : { diskPeers: undefined, runtimePeers: undefined };
      const cleanDiskShare = sanitizeLocationShareForSim({
        ...sh,
        ...(shUser ? { username: shUser } : {}),
        ...(shEnc ? { encryptedCredentials: shEnc } : { encryptedCredentials: undefined }),
        accessScope: shScope,
        strictSingleUser: shStrict,
        intendedClientHost: shIntended,
        allowedPeers: diskPeers,
      });
      diskShares.push(cleanDiskShare);
      runtimeShares.push({
        ...sh,
        ...(shUser ? { username: shUser } : {}),
        ...(isShAccount && shPass ? { password: shPass } : { password: undefined }),
        ...(shEnc ? { encryptedCredentials: shEnc } : { encryptedCredentials: undefined }),
        accessScope: shScope,
        strictSingleUser: shStrict,
        intendedClientHost: shIntended,
        allowedPeers: runtimePeers,
        connectionCode: shPass
          ? rehydrateCodeWithPassword(
              { ...sh, username: shUser, accessScope: shScope, strictSingleUser: shStrict, intendedClientHost: shIntended },
              shPass
            )
          : sh.connectionCode,
      });
    }

    const diskClientTargets: LocationClientTargetEntry[] = [];
    const runtimeClientTargets: LocationClientTargetEntry[] = [];
    for (const ct of profile.clientTargets || []) {
      const ctUser = ct.username || '';
      const dlUpper = (ct.driveLetter || '').trim().toUpperCase();
      let ctPass = ct.authMode === 'account' ? ct.password || '' : '';
      let ctEnc = ct.authMode === 'account' ? ct.encryptedCredentials : undefined;
      if (ct.authMode === 'account' && !ctPass && ctEnc) {
        const dec = await decryptWebSimCredentials(ctEnc);
        if (dec.ok) {
          ctPass = dec.password;
        }
      }
      if (ct.authMode === 'account' && !ctPass) {
        ctPass =
          runtimeLocationTargetPasswordCache.get(`${profile.profileId}::${dlUpper}`) ||
          getCachedPassword(ct.targetHost, ct.shareName) ||
          '';
      }
      if (ct.authMode === 'account' && ctPass) {
        ctEnc = (await encryptWebSimCredentials(ctUser, ctPass)) || ctEnc;
      } else if (ct.authMode !== 'account') {
        ctEnc = undefined;
      }
      diskClientTargets.push({
        targetHost: ct.targetHost,
        shareName: ct.shareName,
        driveLetter: ct.driveLetter,
        authMode: ct.authMode,
        ...(ctUser ? { username: ctUser } : {}),
        ...(ctEnc ? { encryptedCredentials: ctEnc } : {}),
        persistent: ct.persistent,
      });
      runtimeClientTargets.push({
        ...ct,
        ...(ctPass ? { password: ctPass } : {}),
        ...(ctEnc ? { encryptedCredentials: ctEnc } : {}),
      });
    }

    const sanitizedForSim: LocationProfileFile = {
      ...profile,
      ...(diskHostPreset ? { hostPreset: diskHostPreset } : {}),
      savedShares: diskShares,
      clientTargets: diskClientTargets,
    };
    const runtimeProfile: LocationProfileFile = {
      ...profile,
      ...(runtimeHostPreset ? { hostPreset: runtimeHostPreset } : {}),
      savedShares: runtimeShares,
      clientTargets: runtimeClientTargets,
    };
    const latestExisting = readStore<LocationProfileFile[]>(STORAGE_LOCATIONS_SIM_KEY, []);
    if (latestExisting.some((p) => p.profileId === profile.profileId)) {
      await this.createDataBackup({
        trigger: 'auto_before_modify',
        reason: tx(`사용장소 '${profile.locationName}' 수정 직전 자동 백업`, `Auto-backup before modifying location '${profile.locationName}'`),
      });
    }
    const nextList = [sanitizedForSim, ...latestExisting.filter((p) => p.profileId !== profile.profileId)];
    writeStore(STORAGE_LOCATIONS_SIM_KEY, nextList);
    this.cacheLocationProfileCredentials(runtimeProfile);
    return {
      success: true,
      profile: runtimeProfile,
      summary: {
        profileId: profile.profileId,
        locationName: profile.locationName,
        description: profile.description || '',
        networkHint: profile.networkHint,
        shareCount: profile.savedShares.length,
        clientTargetCount: profile.clientTargets.length,
        ...(profile.preferredPatchMode ? { preferredPatchMode: profile.preferredPatchMode } : {}),
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt,
        fileName: `${profile.profileId}.location.json`,
      },
    };
    });
  },

  async loadLocationProfile(profileId: string): Promise<{
    success: boolean;
    profile?: LocationProfileFile;
    filePath?: string;
    error?: string;
  }> {
    if (window.ahbiShareElectron?.loadLocationProfile) {
      const res = await window.ahbiShareElectron.loadLocationProfile(profileId);
      if (res.success && res.profile) {
        this.cacheLocationProfileCredentials(res.profile);
      }
      return res;
    }

    const stored = readStore<LocationProfileFile[]>(STORAGE_LOCATIONS_SIM_KEY, []);
    const found = stored.find((p) => p.profileId === profileId);
    if (!found) {
      return { success: false, error: tx('해당 사용장소 프로필을 찾을 수 없습니다.', 'The requested location profile was not found.') };
    }

    let hydratedHostPreset: LocationHostPreset | undefined;
    if (found.hostPreset) {
      const hp = found.hostPreset;
      let hpUser = hp.username || '';
      let hpPass = hp.authMode === 'account' ? hp.password || '' : '';
      if (hp.authMode === 'account' && !hpPass && hp.encryptedCredentials) {
        const dec = await decryptWebSimCredentials(hp.encryptedCredentials);
        if (dec.ok) {
          hpUser = hpUser || dec.username;
          hpPass = dec.password;
        }
      }
      if (hp.authMode === 'account' && !hpPass) {
        hpPass = runtimeLocationHostPasswordCache.get(found.profileId) || '';
      }
      const isHpAccount = hp.authMode === 'account';
      const { accessScope: hpScope, strictSingleUser: hpStrict } = isHpAccount
        ? resolveScopeAndStrict(hp.accessScope, hp.strictSingleUser)
        : { accessScope: undefined, strictSingleUser: undefined };
      const hpIntended = isHpAccount ? hp.intendedClientHost?.trim() || undefined : undefined;
      const hydratedHpPeers = isHpAccount
        ? await hydrateWebAllowedPeers(hp.allowedPeers, {
            sourceHostName: '',
            sourceIp: '',
            shareName: hp.shareName || 'AhBiShared',
            createdAt: '',
            authMode: hp.authMode,
            accessScope: hpScope,
            strictSingleUser: hpStrict,
            intendedClientHost: hpIntended,
          })
        : undefined;
      hydratedHostPreset = {
        ...hp,
        username: hpUser,
        password: isHpAccount ? hpPass : '',
        encryptedCredentials: isHpAccount ? hp.encryptedCredentials : undefined,
        accessScope: hpScope,
        strictSingleUser: hpStrict,
        intendedClientHost: hpIntended,
        allowedPeers: hydratedHpPeers,
      };
    }

    const hydratedShares: PortableHostShareEntry[] = [];
    for (const s of found.savedShares || []) {
      let shUser = s.username || '';
      let shPass = s.authMode === 'account' ? s.password || '' : '';
      if (s.authMode === 'account' && !shPass && s.encryptedCredentials) {
        const dec = await decryptWebSimCredentials(s.encryptedCredentials);
        if (dec.ok) {
          shUser = shUser || dec.username;
          shPass = dec.password;
        }
      }
      if (s.authMode === 'account' && !shPass && s.connectionCode) {
        const parsedCode = decodeConnectionCode(s.connectionCode);
        if (parsedCode?.password) {
          shUser = shUser || parsedCode.username || '';
          shPass = parsedCode.password;
        }
      }
      if (s.authMode === 'account' && !shPass) {
        shPass =
          getCachedPassword(s.sourceHostName || 'LOCATION', s.shareName) ||
          getCachedPassword('LOCATION', s.shareName) ||
          '';
      }
      const isShAccount = s.authMode === 'account';
      const { accessScope: shScope, strictSingleUser: shStrict } = isShAccount
        ? resolveScopeAndStrict(s.accessScope, s.strictSingleUser)
        : { accessScope: undefined, strictSingleUser: undefined };
      const shIntended = isShAccount ? s.intendedClientHost?.trim() || undefined : undefined;
      const hydratedPeers = isShAccount
        ? await hydrateWebAllowedPeers(s.allowedPeers, {
            sourceHostName: s.sourceHostName,
            sourceIp: s.sourceIp,
            shareName: s.shareName,
            createdAt: s.createdAt,
            authMode: s.authMode,
            accessScope: shScope,
            strictSingleUser: shStrict,
            intendedClientHost: shIntended,
          })
        : undefined;
      hydratedShares.push({
        ...s,
        ...(shUser ? { username: shUser } : {}),
        ...(isShAccount && shPass ? { password: shPass } : { password: undefined }),
        encryptedCredentials: isShAccount ? s.encryptedCredentials : undefined,
        accessScope: shScope,
        strictSingleUser: shStrict,
        intendedClientHost: shIntended,
        allowedPeers: hydratedPeers,
        connectionCode: shPass
          ? rehydrateCodeWithPassword(
              { ...s, username: shUser, accessScope: shScope, strictSingleUser: shStrict, intendedClientHost: shIntended },
              shPass
            )
          : s.connectionCode,
      });
    }

    const hydratedTargets: LocationClientTargetEntry[] = [];
    for (const ct of found.clientTargets || []) {
      let ctUser = ct.username || '';
      let ctPass = ct.authMode === 'account' ? ct.password || '' : '';
      if (ct.authMode === 'account' && !ctPass && ct.encryptedCredentials) {
        const dec = await decryptWebSimCredentials(ct.encryptedCredentials);
        if (dec.ok) {
          ctUser = ctUser || dec.username;
          ctPass = dec.password;
        }
      }
      if (ct.authMode === 'account' && !ctPass) {
        ctPass =
          runtimeLocationTargetPasswordCache.get(`${found.profileId}::${ct.driveLetter.toUpperCase()}`) ||
          getCachedPassword(ct.targetHost, ct.shareName) ||
          '';
      }
      hydratedTargets.push({
        ...ct,
        ...(ctUser ? { username: ctUser } : {}),
        ...(ct.authMode === 'account' && ctPass ? { password: ctPass } : {}),
      });
    }

    const hydrated: LocationProfileFile = {
      ...found,
      ...(hydratedHostPreset ? { hostPreset: hydratedHostPreset } : {}),
      savedShares: hydratedShares,
      clientTargets: hydratedTargets,
    };
    this.cacheLocationProfileCredentials(hydrated);
    return { success: true, profile: hydrated };
  },

  async deleteLocationProfile(profileId: string): Promise<{ success: boolean; error?: string }> {
    runtimeLocationHostPasswordCache.delete(profileId);
    const targetPrefix = `${profileId}::`;
    for (const key of Array.from(runtimeLocationTargetPasswordCache.keys())) {
      if (key.startsWith(targetPrefix)) {
        runtimeLocationTargetPasswordCache.delete(key);
      }
    }
    if (window.ahbiShareElectron?.deleteLocationProfile) {
      return await window.ahbiShareElectron.deleteLocationProfile(profileId);
    }
    return await runSerializedWebLocationOp(async () => {
      const stored = readStore<LocationProfileFile[]>(STORAGE_LOCATIONS_SIM_KEY, []);
      const targetLoc = stored.find((p) => p.profileId === profileId);
      if (targetLoc) {
        await this.createDataBackup({
          trigger: 'auto_before_delete',
          reason: tx(`사용장소 '${targetLoc.locationName}' 삭제 직전 자동 백업`, `Auto-backup before deleting location '${targetLoc.locationName}'`),
        });
      }
      writeStore(
        STORAGE_LOCATIONS_SIM_KEY,
        stored.filter((p) => p.profileId !== profileId)
      );
      return { success: true };
    });
  },

  async exportLocationProfileFile(profile: LocationProfileFile): Promise<{
    success: boolean;
    canceled?: boolean;
    filePath?: string;
    message: string;
  }> {
    if (window.ahbiShareElectron?.exportLocationProfileFile) {
      return await window.ahbiShareElectron.exportLocationProfileFile(profile);
    }

    const sanitizedExport = {
      ...profile,
      schemaVersion: 1 as const,
      kind: 'ahbishare-location-profile',
      ...(profile.hostPreset
        ? {
            hostPreset: {
              ...profile.hostPreset,
              password: '',
              ...(Array.isArray(profile.hostPreset.allowedPeers)
                ? {
                    allowedPeers: profile.hostPreset.allowedPeers.map((peer) => ({
                      ...peer,
                      password: '',
                      ...(peer.connectionCode
                        ? {
                            connectionCode: stripPasswordFromCode(peer.connectionCode, {
                              shareName: profile.hostPreset!.shareName,
                              authMode: profile.hostPreset!.authMode,
                              username: peer.username,
                              createdAt: peer.createdAt || '',
                              accessScope: profile.hostPreset!.accessScope,
                              strictSingleUser: profile.hostPreset!.strictSingleUser,
                              intendedClientHost: peer.intendedClientHost,
                            }),
                          }
                        : {}),
                    })),
                  }
                : {}),
            },
          }
        : {}),
      savedShares: profile.savedShares.map((s) => sanitizeLocationShareForSim(s)),
      clientTargets: profile.clientTargets.map((ct) => ({
        targetHost: ct.targetHost,
        shareName: ct.shareName,
        driveLetter: ct.driveLetter,
        authMode: ct.authMode,
        ...(ct.username ? { username: ct.username } : {}),
        ...(ct.encryptedCredentials ? { encryptedCredentials: ct.encryptedCredentials } : {}),
        persistent: ct.persistent,
      })),
    };
    const blob = new Blob([JSON.stringify(sanitizedExport, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile.profileId}.location.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return {
      success: true,
      filePath: a.download,
      message: tx(
        `사용장소 '${profile.locationName}' 프로필 파일(${a.download})을 다운로드했습니다.`,
        `Downloaded location '${profile.locationName}' profile file (${a.download}).`
      ),
    };
  },

  async importLocationProfileFile(saveToCatalog = true): Promise<{
    success: boolean;
    canceled?: boolean;
    profile?: LocationProfileFile;
    filePath?: string;
    savedToCatalog?: boolean;
    message: string;
  }> {
    if (window.ahbiShareElectron?.importLocationProfileFile) {
      const res = await window.ahbiShareElectron.importLocationProfileFile({ saveToCatalog });
      if (res.success && res.profile) {
        this.cacheLocationProfileCredentials(res.profile);
      }
      return res;
    }
    return {
      success: false,
      message: tx(
        '브라우저 환경에서는 파일 업로드 input을 통해 JSON을 가져옵니다.',
        'In browser preview mode, JSON is imported via file upload.'
      ),
    };
  },

  async importLocationProfileFromJson(
    jsonText: string,
    saveToCatalog = true
  ): Promise<{
    success: boolean;
    profile?: LocationProfileFile;
    message: string;
  }> {
    try {
      const cleanText = jsonText.replace(/^\uFEFF/, '');
      const parsed = JSON.parse(cleanText) as Partial<LocationProfileFile>;
      if (!parsed || typeof parsed !== 'object' || !parsed.locationName) {
        return {
          success: false,
          message: tx(
            '사용장소 이름(locationName)이 포함된 올바른 프로필 JSON이 아닙니다.',
            'Invalid profile JSON: missing locationName.'
          ),
        };
      }
      const cleanName = String(parsed.locationName).trim();
      const normalized: LocationProfileFile = {
        schemaVersion: 1,
        profileId: normalizeLocationProfileId(parsed.profileId, cleanName),
        locationName: cleanName,
        description: String(parsed.description || ''),
        networkHint: parsed.networkHint || { subnetPrefix: '', primaryIp: '', hostname: '' },
        createdAt: String(parsed.createdAt || new Date().toISOString()),
        updatedAt: String(parsed.updatedAt || new Date().toISOString()),
        ...(parsed.hostPreset ? { hostPreset: parsed.hostPreset } : {}),
        savedShares: Array.isArray(parsed.savedShares) ? parsed.savedShares : [],
        clientTargets: Array.isArray(parsed.clientTargets) ? parsed.clientTargets : [],
        ...(parsed.preferredPatchMode ? { preferredPatchMode: parsed.preferredPatchMode } : {}),
      };
      if (saveToCatalog) {
        const saved = await this.saveLocationProfile(normalized);
        if (!saved.success) {
          return { success: false, message: saved.error || tx('사용장소 목록 등록 실패', 'Failed to register location profile') };
        }
        return {
          success: true,
          profile: saved.profile || normalized,
          message: tx(
            `사용장소 '${normalized.locationName}' 프로필을 가져와 저장했습니다.`,
            `Imported and saved location profile '${normalized.locationName}'.`
          ),
        };
      }
      return {
        success: true,
        profile: normalized,
        message: tx(
          `사용장소 '${normalized.locationName}' 프로필을 불러왔습니다.`,
          `Loaded location profile '${normalized.locationName}'.`
        ),
      };
    } catch (err) {
      return {
        success: false,
        message: tx(
          `JSON 파일 파싱 실패: ${err instanceof Error ? err.message : '형식 오류'}`,
          `Failed to parse JSON file: ${err instanceof Error ? err.message : 'Format error'}`
        ),
      };
    }
  },

  async preflightLocationProfileBatch(
    profile: LocationProfileFile,
    netInfo: LocalNetworkInfo
  ): Promise<LocationPreflightReport> {
    const worstStatus = (statuses: LocationPreflightItemStatus[]): LocationPreflightItemStatus => {
      if (statuses.includes('fail')) return 'fail';
      if (statuses.includes('warning')) return 'warning';
      return 'pass';
    };

    const normalizeUnc = (raw: string) => raw.trim().replace(/[\\/]+$/, '').toLowerCase();
    const normalizeFolder = (raw: string) =>
      raw.trim().replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

    const shares = profile.savedShares || [];
    const clientTargets = profile.clientTargets || [];

    const psShareInputs = shares
      .map((sh, idx) => ({
        idx,
        shareName: (sh.shareName || '').trim(),
        folderPath: (sh.folderPath || '').trim(),
      }))
      .filter((s) => Boolean(s.shareName && s.folderPath));

    const driveLetters = Array.from(
      new Set(
        clientTargets
          .map((ct) => (ct.driveLetter || '').trim().replace(/:?$/, ':').toUpperCase())
          .filter((d) => /^[A-Z]:$/.test(d))
      )
    );

    const uniqueHosts = Array.from(
      new Set(
        clientTargets
          .map((ct) => (ct.targetHost || '').trim())
          .filter((h) => Boolean(h) && !validateTargetHost(h))
      )
    );

    interface PsShareProbe {
      idx: number;
      driveExists?: boolean;
      isReadOnlyDrive?: boolean;
      folderExists?: boolean;
      isFileConflict?: boolean;
      aclReadable?: boolean;
      aclDetail?: string;
      existingSharePath?: string | null;
    }
    interface PsDriveProbe {
      driveLetter: string;
      localDriveType?: string | null;
      mappedUnc?: string | null;
    }
    interface PsPreflightJson {
      isAdmin?: boolean;
      lanmanServerRunning?: boolean;
      lanmanWorkstationRunning?: boolean;
      shares?: PsShareProbe[];
      drives?: PsDriveProbe[];
    }

    const pingPromise = Promise.all(
      uniqueHosts.map(async (host) => {
        try {
          const res = await this.pingHost(host, [], netInfo);
          return [host.toLowerCase(), res] as const;
        } catch {
          return [host.toLowerCase(), null] as const;
        }
      })
    );

    let psData: PsPreflightJson | null = null;
    if (window.ahbiShareElectron?.runPowerShell) {
      try {
        const res = await window.ahbiShareElectron.runPowerShell(
          buildLocationPreflightScript(psShareInputs, driveLetters)
        );
        if (res.success && res.output) {
          psData = parseLastJsonObject<PsPreflightJson>(res.output);
        }
      } catch {}
    }

    const pingEntries = await pingPromise;
    const pingMap = new Map<string, PingHostResult | null>(pingEntries);

    const psShareMap = new Map<number, PsShareProbe>(
      (Array.isArray(psData?.shares) ? psData.shares : []).map((r) => [r.idx, r])
    );
    const psDriveMap = new Map<string, PsDriveProbe>(
      (Array.isArray(psData?.drives) ? psData.drives : []).map((d) => [d.driveLetter.toUpperCase(), d])
    );

    const simActiveShares = readStore<ActiveShare[]>(STORAGE_SHARES_KEY, []);
    const simActiveMounts = readStore<MountedDrive[]>(STORAGE_MOUNTS_KEY, []);

    const isAdmin =
      typeof psData?.isAdmin === 'boolean' ? psData.isAdmin : (netInfo.isAdmin ?? true);
    const srvRunning =
      typeof psData?.lanmanServerRunning === 'boolean' ? psData.lanmanServerRunning : true;
    const wrkRunning =
      typeof psData?.lanmanWorkstationRunning === 'boolean' ? psData.lanmanWorkstationRunning : true;

    const items: LocationPreflightItemResult[] = [];

    // 1. Environment & network context check
    const envChecks: LocationPreflightSubCheck[] = [];
    envChecks.push({
      key: 'admin',
      label: tx('관리자 권한', 'Administrator Privileges'),
      status: isAdmin ? 'pass' : shares.length > 0 ? 'fail' : 'warning',
      detail: isAdmin
        ? tx(
            '관리자 권한으로 실행 중입니다 (방화벽·SMB 공유·네트워크 드라이브 변경 가능).',
            'Running with administrator privileges (firewall, SMB share, and network drive changes allowed).'
          )
        : shares.length > 0
          ? tx(
              '관리자 권한이 아니어서 호스트 공유폴더 개설 및 방화벽 설정이 거부될 수 있습니다. 앱을 관리자 권한으로 다시 실행하세요.',
              'Without administrator privileges, creating host shares and configuring firewall rules may be denied. Relaunch as administrator.'
            )
          : tx(
              '관리자 권한이 아니므로 정책 변경이나 일부 드라이브 매핑이 제한될 수 있습니다.',
              'Without administrator privileges, policy changes or some drive mappings may be restricted.'
            ),
    });
    envChecks.push({
      key: 'smb_services',
      label: tx('Windows SMB 서비스', 'Windows SMB Services'),
      status: srvRunning && wrkRunning ? 'pass' : 'warning',
      detail:
        srvRunning && wrkRunning
          ? tx(
              'Server(LanmanServer) 및 Workstation(LanmanWorkstation) 서비스가 정상 실행 중입니다.',
              'Server (LanmanServer) and Workstation (LanmanWorkstation) services are running normally.'
            )
          : tx(
              `중지된 서비스 감지 (${!srvRunning ? 'LanmanServer ' : ''}${!wrkRunning ? 'LanmanWorkstation' : ''}) — 적용 시 자동 시작을 시도합니다.`,
              `Stopped service detected (${!srvRunning ? 'LanmanServer ' : ''}${!wrkRunning ? 'LanmanWorkstation' : ''}) — will attempt auto-start on apply.`
            ),
    });

    const profileSubnet = (profile.networkHint?.subnetPrefix || '').trim();
    const currentSubnet = (netInfo.subnetPrefix || '').trim();
    if (profileSubnet && currentSubnet) {
      const sameSubnet = profileSubnet.toLowerCase() === currentSubnet.toLowerCase();
      envChecks.push({
        key: 'subnet_match',
        label: tx('네트워크 대역 대조', 'Network Subnet Check'),
        status: sameSubnet ? 'pass' : 'warning',
        detail: sameSubnet
          ? tx(
              `프로필 참고 대역(${profileSubnet}.x)과 현재 PC 대역(${currentSubnet}.x)이 일치합니다.`,
              `Profile reference subnet (${profileSubnet}.x) matches current PC subnet (${currentSubnet}.x).`
            )
          : tx(
              `프로필 참고 대역(${profileSubnet}.x)과 현재 PC 대역(${currentSubnet}.x)이 다릅니다. 올바른 사용장소인지 확인하세요.`,
              `Profile reference subnet (${profileSubnet}.x) differs from current PC subnet (${currentSubnet}.x). Verify you selected the right location.`
            ),
      });
    } else {
      envChecks.push({
        key: 'subnet_match',
        label: tx('네트워크 대역 대조', 'Network Subnet Check'),
        status: 'pass',
        detail: tx(
          `현재 어댑터 ${netInfo.primaryIp} (${netInfo.adapterName}) 환경에서 실행합니다.`,
          `Running on current adapter ${netInfo.primaryIp} (${netInfo.adapterName}).`
        ),
      });
    }

    const envStatus = worstStatus(envChecks.map((c) => c.status));
    items.push({
      kind: 'environment',
      index: 0,
      label: tx(
        `실행 환경 · ${netInfo.hostname} (${netInfo.primaryIp})`,
        `Runtime Environment · ${netInfo.hostname} (${netInfo.primaryIp})`
      ),
      targetDesc: `${netInfo.osProductName || 'Windows'} · ${profile.locationName}`,
      status: envStatus,
      summary:
        envStatus === 'pass'
          ? tx(
              '관리자 권한·SMB 서비스·네트워크 환경이 정상입니다.',
              'Administrator rights, SMB services, and network environment are healthy.'
            )
          : envStatus === 'warning'
            ? tx(
                '네트워크 대역 또는 서비스 상태를 확인하세요.',
                'Check the network subnet or SMB service status.'
              )
            : tx(
                '관리자 권한 부족 등 실행 환경 제약이 감지되었습니다.',
                'Runtime environment restrictions detected (such as missing admin rights).'
              ),
      checks: envChecks,
    });

    // 2. Host savedShares pre-flight checks
    for (let i = 0; i < shares.length; i++) {
      const sh = shares[i];
      const checks: LocationPreflightSubCheck[] = [];
      const shIsIsolated =
        sh.authMode === 'account' &&
        (sh.accessScope === 'single_peer' || sh.accessScope === 'multi_peer' || Boolean(sh.strictSingleUser));
      const shareNameErr = validateShareName(sh.shareName || '');
      const folderPathErr = shIsIsolated
        ? validateIsolatedFolderPath(sh.folderPath || '')
        : validateFolderPath(sh.folderPath || '');

      if (shareNameErr || folderPathErr) {
        checks.push({
          key: 'syntax',
          label: tx('공유명·폴더 경로 형식', 'Share Name & Folder Path Format'),
          status: 'fail',
          detail:
            shareNameErr ||
            folderPathErr ||
            tx('경로 또는 공유 이름이 올바르지 않습니다.', 'Invalid folder path or share name.'),
        });
      } else {
        checks.push({
          key: 'syntax',
          label: tx('공유명·폴더 경로 형식', 'Share Name & Folder Path Format'),
          status: 'pass',
          detail: tx(
            `'${sh.shareName.trim()}' · ${sh.folderPath.trim()} (유효한 Windows 공유 형식)`,
            `'${sh.shareName.trim()}' · ${sh.folderPath.trim()} (Valid Windows share format)`
          ),
        });
      }

      const psProbe = psShareMap.get(i);
      let canAutoProvisionFolder = false;

      if (!folderPathErr) {
        if (psProbe) {
          if (psProbe.isFileConflict) {
            checks.push({
              key: 'path',
              label: tx('로컬 폴더 경로 존재', 'Local Folder Path'),
              status: 'fail',
              detail: tx(
                `지정 경로(${sh.folderPath})에 폴더가 아닌 일반 파일이 이미 존재하여 공유할 수 없습니다.`,
                `A regular file already exists at '${sh.folderPath}' instead of a folder.`
              ),
            });
          } else if (!psProbe.driveExists) {
            checks.push({
              key: 'path',
              label: tx('로컬 폴더 경로 존재', 'Local Folder Path'),
              status: 'fail',
              detail: tx(
                `대상 드라이브가 현재 PC에 연결되어 있지 않습니다 (${sh.folderPath}). 외장 디스크 연결 또는 경로를 확인하세요.`,
                `Target drive is not connected on this PC (${sh.folderPath}). Check external drives or path.`
              ),
            });
          } else if (psProbe.isReadOnlyDrive) {
            checks.push({
              key: 'path',
              label: tx('로컬 폴더 경로 존재', 'Local Folder Path'),
              status: 'fail',
              detail: tx(
                `읽기 전용 광학/가상 드라이브(${sh.folderPath})에는 공유 폴더를 생성·권한 구성할 수 없습니다.`,
                `Cannot create or configure shares on read-only optical/virtual drive (${sh.folderPath}).`
              ),
            });
          } else if (!psProbe.folderExists) {
            canAutoProvisionFolder = true;
            checks.push({
              key: 'path',
              label: tx('로컬 폴더 경로 존재', 'Local Folder Path'),
              status: 'warning',
              detail: tx(
                `폴더가 아직 존재하지 않습니다(${sh.folderPath}). 상위 드라이브는 정상이므로 일괄 적용 시 자동 생성됩니다.`,
                `Folder does not exist yet (${sh.folderPath}). Parent drive is ready and it will be created automatically on apply.`
              ),
            });
          } else {
            checks.push({
              key: 'path',
              label: tx('로컬 폴더 경로 존재', 'Local Folder Path'),
              status: 'pass',
              detail: tx(
                `로컬 폴더 존재 확인됨 (${sh.folderPath}).`,
                `Local folder verified (${sh.folderPath}).`
              ),
            });
          }

          if (psProbe.driveExists && !psProbe.isFileConflict && !psProbe.isReadOnlyDrive) {
            checks.push({
              key: 'acl',
              label: tx('NTFS 접근·권한 부여 가능성', 'NTFS Access & ACL Permissions'),
              status: psProbe.aclReadable ? 'pass' : 'fail',
              detail: psProbe.aclReadable
                ? tx(
                    `폴더 접근 및 ACL 읽기 정상${psProbe.aclDetail ? ` (${psProbe.aclDetail})` : ''}.`,
                    `Folder access and ACL read succeeded${psProbe.aclDetail ? ` (${psProbe.aclDetail})` : ''}.`
                  )
                : tx(
                    `폴더 접근 권한을 읽을 수 없습니다${psProbe.aclDetail ? `: ${psProbe.aclDetail}` : ''}.`,
                    `Unable to read folder ACL permissions${psProbe.aclDetail ? `: ${psProbe.aclDetail}` : ''}.`
                  ),
            });
          }

          if (psProbe.existingSharePath) {
            const sameTarget = normalizeFolder(psProbe.existingSharePath) === normalizeFolder(sh.folderPath);
            checks.push({
              key: 'share_conflict',
              label: tx('기존 SMB 공유 이름 충돌', 'Existing SMB Share Conflict'),
              status: sameTarget ? 'pass' : 'warning',
              detail: sameTarget
                ? tx(
                    `동일 경로(${psProbe.existingSharePath})로 이미 공유 중입니다 — 권한·방화벽을 최신 상태로 갱신합니다.`,
                    `Already shared at '${psProbe.existingSharePath}' — permissions and firewall rules will be refreshed.`
                  )
                : tx(
                    `공유 이름 '${sh.shareName}'이 현재 다른 폴더(${psProbe.existingSharePath})에 연결되어 있어 적용 시 새 경로로 교체됩니다.`,
                    `Share name '${sh.shareName}' currently points to '${psProbe.existingSharePath}' and will be replaced on apply.`
                  ),
            });
          } else {
            checks.push({
              key: 'share_conflict',
              label: tx('기존 SMB 공유 이름 충돌', 'Existing SMB Share Conflict'),
              status: 'pass',
              detail: tx(
                `공유 이름 '${sh.shareName}' 사용 가능 (충돌 없음).`,
                `Share name '${sh.shareName}' is available (no conflict).`
              ),
            });
          }
        } else {
          // Web Preview simulation inspection
          const normPath = normalizeFolder(sh.folderPath || '');
          const existingSim = simActiveShares.find(
            (s) => s.shareName.trim().toLowerCase() === (sh.shareName || '').trim().toLowerCase()
          );
          checks.push({
            key: 'path',
            label: tx('로컬 폴더 경로 형식', 'Local Folder Path Format'),
            status: 'pass',
            detail: tx(
              `웹 프리뷰 검증: 유효한 Windows 경로 형식 (${sh.folderPath}).`,
              `Web preview check: Valid Windows path format (${sh.folderPath}).`
            ),
          });
          if (existingSim) {
            const sameTarget = normalizeFolder(existingSim.folderPath) === normPath;
            checks.push({
              key: 'share_conflict',
              label: tx('기존 SMB 공유 이름 충돌', 'Existing SMB Share Conflict'),
              status: sameTarget ? 'pass' : 'warning',
              detail: sameTarget
                ? tx(
                    `현재 활성 공유(${existingSim.folderPath})와 동일하여 갱신됩니다.`,
                    `Matches current active share (${existingSim.folderPath}) and will be refreshed.`
                  )
                : tx(
                    `기존 활성 공유(${existingSim.folderPath})가 새 경로(${sh.folderPath})로 교체됩니다.`,
                    `Existing active share (${existingSim.folderPath}) will be replaced with '${sh.folderPath}'.`
                  ),
            });
          }
        }
      }

      const decodedPwd = sh.connectionCode ? decodeConnectionCode(sh.connectionCode)?.password || '' : '';
      const resolvedSharePwd =
        sh.password ||
        decodedPwd ||
        getCachedPassword(sh.sourceHostName || netInfo.hostname, sh.shareName) ||
        getCachedPassword(netInfo.hostname, sh.shareName) ||
        getCachedPassword('LOCATION', sh.shareName) ||
        '';
      if (sh.authMode === 'account') {
        const peerList = Array.isArray(sh.allowedPeers) ? sh.allowedPeers : [];
        const isMultiPeer = sh.accessScope === 'multi_peer' || peerList.length > 1;
        const seenPeerLower = new Set<string>();
        let peerIssueDetail: string | null = null;
        const hasValidPeers =
          peerList.length > 0 &&
          peerList.every((peer, idx) => {
            const pUser = (peer.username || '').trim();
            const uErr = validateAccountUsername(pUser);
            if (uErr) {
              peerIssueDetail = `#${idx + 1}: ${uErr}`;
              return false;
            }
            const lower = pUser.toLowerCase();
            if (seenPeerLower.has(lower)) {
              peerIssueDetail = tx(
                `중복된 팀원 계정 ID('${pUser}')가 있습니다. 팀원별 고유 ID로 수정하세요.`,
                `Duplicate peer username '${pUser}'. Assign a unique ID per peer.`
              );
              return false;
            }
            seenPeerLower.add(lower);
            const pCodePwd = peer.connectionCode ? decodeConnectionCode(peer.connectionCode)?.password || '' : '';
            const pPwd =
              peer.password ||
              pCodePwd ||
              getCachedPeerPassword(sh.sourceHostName || netInfo.hostname, sh.shareName, pUser) ||
              getCachedPeerPassword(netInfo.hostname, sh.shareName, pUser) ||
              getCachedPeerPassword('LOCATION', sh.shareName, pUser) ||
              (peerList.length === 1 ? resolvedSharePwd : '');
            return Boolean(pUser && pPwd);
          });
        const singleUser = (sh.username || peerList[0]?.username || '').trim();
        const singleUserErr = !isMultiPeer ? validateAccountUsername(singleUser) : null;
        if (!isMultiPeer && singleUserErr && !peerIssueDetail) {
          peerIssueDetail = singleUserErr;
        }
        const hasCreds = isMultiPeer
          ? hasValidPeers
          : Boolean(!singleUserErr && (resolvedSharePwd || hasValidPeers));
        checks.push({
          key: 'credentials',
          label: tx('보안 계정 자격증명', 'Secure Account Credentials'),
          status: hasCreds ? 'pass' : 'fail',
          detail: hasCreds
            ? isMultiPeer
              ? tx(
                  `팀원 ${peerList.length}명 개별 격리 계정 및 복호화된 비밀번호 준비됨.`,
                  `All ${peerList.length} isolated peer accounts and decrypted passwords are ready.`
                )
              : tx(
                  `계정 '${sh.username || peerList[0]?.username || 'AhBiShare'}' 및 복호화된 비밀번호 준비됨 (${sh.permission === 'full' ? '읽기/쓰기' : '읽기 전용'}).`,
                  `Account '${sh.username || peerList[0]?.username || 'AhBiShare'}' and decrypted password ready (${sh.permission === 'full' ? 'Read/Write' : 'Read-Only'}).`
                )
            : peerIssueDetail ||
              tx(
                '보안 계정 모드의 비밀번호를 복원할 수 없습니다. 프로필 [내용 수정]에서 비밀번호를 입력하세요.',
                'Cannot restore password for Secure Account mode. Enter a password in profile [Edit Details].'
              ),
        });
      } else {
        checks.push({
          key: 'credentials',
          label: tx('무비밀번호 Guest 정책', 'Passwordless Guest Policy'),
          status: 'pass',
          detail: tx(
            `누구나(Guest/Anonymous) ${sh.permission === 'full' ? '읽기/쓰기' : '읽기 전용'} 공유 개설 준비 완료.`,
            `Ready to open Guest/Anonymous ${sh.permission === 'full' ? 'Read/Write' : 'Read-Only'} share.`
          ),
        });
      }

      const itemStatus = worstStatus(checks.map((c) => c.status));
      const failItem = checks.find((c) => c.status === 'fail');
      const warnItem = checks.find((c) => c.status === 'warning');
      items.push({
        kind: 'share',
        index: i,
        label: tx(
          `호스트 공유 #${i + 1}: ${sh.shareName || '(이름 없음)'}`,
          `Host Share #${i + 1}: ${sh.shareName || '(Unnamed)'}`
        ),
        targetDesc: sh.folderPath || tx('(경로 미지정)', '(No path specified)'),
        status: itemStatus,
        summary:
          failItem?.detail ||
          warnItem?.detail ||
          tx('경로·권한·자격증명 검증을 모두 통과했습니다.', 'Passed all path, permission, and credential checks.'),
        canAutoProvisionFolder,
        checks,
      });
    }

    // 3. Client mapped drive targets pre-flight checks
    const seenDriveLetters = new Map<string, number>();
    for (let i = 0; i < clientTargets.length; i++) {
      const ct = clientTargets[i];
      const checks: LocationPreflightSubCheck[] = [];
      const dl = (ct.driveLetter || '').trim().replace(/:?$/, ':').toUpperCase();
      const targetUnc = `\\\\${(ct.targetHost || '').trim()}\\${(ct.shareName || '').trim()}`;

      const hostErr = validateTargetHost(ct.targetHost || '');
      const shareErr = validateShareName(ct.shareName || '');
      const driveFormatOk = /^[D-Z]:$/.test(dl);

      if (hostErr || shareErr || !driveFormatOk) {
        checks.push({
          key: 'syntax',
          label: tx('대상 호스트·공유명·드라이브 형식', 'Target Host, Share Name & Drive Format'),
          status: 'fail',
          detail:
            hostErr ||
            shareErr ||
            tx(
              `올바르지 않은 드라이브 문자입니다 (${ct.driveLetter} · 허용: D:~Z:).`,
              `Invalid drive letter (${ct.driveLetter} · allowed: D: to Z:).`
            ),
        });
      } else {
        checks.push({
          key: 'syntax',
          label: tx('대상 호스트·공유명·드라이브 형식', 'Target Host, Share Name & Drive Format'),
          status: 'pass',
          detail: tx(
            `${dl} → ${targetUnc} (유효한 UNC 및 드라이브 형식)`,
            `${dl} -> ${targetUnc} (Valid UNC & drive format)`
          ),
        });
      }

      if (driveFormatOk) {
        const firstIdx = seenDriveLetters.get(dl);
        if (firstIdx !== undefined) {
          checks.push({
            key: 'duplicate_drive',
            label: tx('프로필 내 드라이브 중복', 'Duplicate Drive in Profile'),
            status: 'fail',
            detail: tx(
              `프로필 내 #${firstIdx + 1} 항목과 드라이브 문자 '${dl}'가 중복 지정되었습니다.`,
              `Drive letter '${dl}' duplicates item #${firstIdx + 1} in this profile.`
            ),
          });
        } else {
          seenDriveLetters.set(dl, i);
        }

        const psDrive = psDriveMap.get(dl);
        if (psDrive) {
          if (psDrive.localDriveType) {
            checks.push({
              key: 'drive_letter',
              label: tx(`로컬 드라이브(${dl}) 점유 상태`, `Local Drive (${dl}) Occupancy`),
              status: 'fail',
              detail: tx(
                `${dl} 드라이브는 현재 PC의 로컬 디스크(${psDrive.localDriveType})로 사용 중이어서 네트워크 드라이브로 연결할 수 없습니다.`,
                `Drive ${dl} is used as a local disk (${psDrive.localDriveType}) on this PC and cannot be mapped as a network drive.`
              ),
            });
          } else if (psDrive.mappedUnc) {
            const sameUnc = normalizeUnc(psDrive.mappedUnc) === normalizeUnc(targetUnc);
            checks.push({
              key: 'drive_letter',
              label: tx(`네트워크 드라이브(${dl}) 점유 상태`, `Network Drive (${dl}) Occupancy`),
              status: sameUnc ? 'pass' : 'warning',
              detail: sameUnc
                ? tx(
                    `${dl}가 이미 동일 경로(${psDrive.mappedUnc})에 연결되어 있습니다 — 자격증명을 갱신해 재연결합니다.`,
                    `${dl} is already mapped to ${psDrive.mappedUnc} — will reconnect with refreshed credentials.`
                  )
                : tx(
                    `${dl}에 다른 공유(${psDrive.mappedUnc})가 연결되어 있어 기존 연결 해제 후 ${targetUnc}로 교체합니다.`,
                    `${dl} is mapped to another share (${psDrive.mappedUnc}); existing mapping will be replaced with ${targetUnc}.`
                  ),
            });
          } else {
            checks.push({
              key: 'drive_letter',
              label: tx(`드라이브 문자(${dl}) 사용 가능`, `Drive Letter (${dl}) Available`),
              status: 'pass',
              detail: tx(
                `${dl} 드라이브 문자가 비어 있어 즉시 할당할 수 있습니다.`,
                `Drive letter ${dl} is free and ready to map.`
              ),
            });
          }
        } else {
          const simMount = simActiveMounts.find((m) => m.driveLetter.toUpperCase() === dl);
          if (simMount) {
            const sameUnc = normalizeUnc(simMount.uncPath) === normalizeUnc(targetUnc);
            checks.push({
              key: 'drive_letter',
              label: tx(`네트워크 드라이브(${dl}) 점유 상태`, `Network Drive (${dl}) Occupancy`),
              status: sameUnc ? 'pass' : 'warning',
              detail: sameUnc
                ? tx(
                    `${dl}가 이미 ${simMount.uncPath}에 연결되어 있습니다.`,
                    `${dl} is already mapped to ${simMount.uncPath}.`
                  )
                : tx(
                    `${dl}의 기존 연결(${simMount.uncPath})을 해제하고 ${targetUnc}로 재연결합니다.`,
                    `Existing mapping on ${dl} (${simMount.uncPath}) will be disconnected and remapped to ${targetUnc}.`
                  ),
            });
          } else {
            checks.push({
              key: 'drive_letter',
              label: tx(`드라이브 문자(${dl}) 사용 가능`, `Drive Letter (${dl}) Available`),
              status: 'pass',
              detail: tx(`${dl} 드라이브 문자 사용 가능합니다.`, `Drive letter ${dl} is available.`),
            });
          }
        }
      }

      if (!hostErr) {
        const pingRes = pingMap.get(ct.targetHost.trim().toLowerCase());
        if (pingRes) {
          if (pingRes.smbPortOpen) {
            checks.push({
              key: 'smb_port',
              label: tx('대상 호스트 · TCP 445 응답', 'Target Host · TCP 445 Reachability'),
              status: 'pass',
              detail: tx(
                `${ct.targetHost} SMB TCP 445 포트 개방 확인됨 (${pingRes.avgLatencyMs !== null ? `${pingRes.avgLatencyMs}ms` : '응답 정상'}).`,
                `${ct.targetHost} SMB TCP port 445 is open (${pingRes.avgLatencyMs !== null ? `${pingRes.avgLatencyMs}ms` : 'OK'}).`
              ),
            });
          } else if (pingRes.reachable) {
            checks.push({
              key: 'smb_port',
              label: tx('대상 호스트 · TCP 445 응답', 'Target Host · TCP 445 Reachability'),
              status: 'warning',
              detail: tx(
                `${ct.targetHost} ICMP 핑은 응답하나 TCP 445(SMB) 포트가 닫혀 있거나 방화벽에 차단되었습니다.`,
                `${ct.targetHost} responds to ICMP ping, but TCP port 445 (SMB) is closed or blocked by firewall.`
              ),
            });
          } else {
            checks.push({
              key: 'smb_port',
              label: tx('대상 호스트 · TCP 445 응답', 'Target Host · TCP 445 Reachability'),
              status: 'warning',
              detail: tx(
                `${ct.targetHost}에 네트워크 응답이 없습니다 (PC 전원 꺼짐 · 다른 서브넷 · 방화벽 차단 가능).`,
                `No network response from ${ct.targetHost} (host powered off, different subnet, or firewall blocking).`
              ),
            });
          }
        } else {
          checks.push({
            key: 'smb_port',
            label: tx('대상 호스트 · TCP 445 응답', 'Target Host · TCP 445 Reachability'),
            status: 'warning',
            detail: tx(
              `${ct.targetHost} 연결 상태 확인을 완료하지 못했습니다.`,
              `Could not complete connectivity check for ${ct.targetHost}.`
            ),
          });
        }
      }

      const resolvedClientPwd =
        ct.password ||
        runtimeLocationTargetPasswordCache.get(`${profile.profileId}::${dl}`) ||
        getCachedPassword(ct.targetHost, ct.shareName) ||
        '';
      if (ct.authMode === 'account') {
        const hasClientCreds = Boolean((ct.username || '').trim() && resolvedClientPwd);
        checks.push({
          key: 'credentials',
          label: tx('접속 계정 자격증명', 'Connection Credentials'),
          status: hasClientCreds ? 'pass' : 'fail',
          detail: hasClientCreds
            ? tx(
                `접속 계정 '${ct.username}' 및 비밀번호가 준비되었습니다 (${ct.persistent ? '재부팅 유지' : '임시 연결'}).`,
                `Account '${ct.username}' and password are ready (${ct.persistent ? 'Persistent' : 'Session-only'}).`
              )
            : tx(
                '보안 계정 모드의 접속 비밀번호가 비어 있습니다. 프로필 [내용 수정]에서 비밀번호를 입력하세요.',
                'Password is empty for Secure Account mode. Enter it in profile [Edit Details].'
              ),
        });
      } else {
        checks.push({
          key: 'credentials',
          label: tx('접속 인증 모드', 'Connection Auth Mode'),
          status: 'pass',
          detail: tx(
            `무비밀번호 Guest 모드로 ${ct.persistent ? '영구' : '세션'} 연결을 시도합니다.`,
            `Will connect in passwordless Guest mode (${ct.persistent ? 'Persistent' : 'Session-only'}).`
          ),
        });
      }

      const itemStatus = worstStatus(checks.map((c) => c.status));
      const failItem = checks.find((c) => c.status === 'fail');
      const warnItem = checks.find((c) => c.status === 'warning');
      items.push({
        kind: 'mount',
        index: i,
        label: tx(
          `네트워크 드라이브 #${i + 1}: ${dl || '(미지정)'}`,
          `Network Drive #${i + 1}: ${dl || '(Unassigned)'}`
        ),
        targetDesc: targetUnc,
        status: itemStatus,
        summary:
          failItem?.detail ||
          warnItem?.detail ||
          tx('드라이브·포트 445·자격증명 검증을 통과했습니다.', 'Passed drive, port 445, and credential checks.'),
        checks,
      });
    }

    const passCount = items.filter((it) => it.status === 'pass').length;
    const warningCount = items.filter((it) => it.status === 'warning').length;
    const failCount = items.filter((it) => it.status === 'fail').length;
    const overallStatus: LocationPreflightItemStatus =
      failCount > 0 ? 'fail' : warningCount > 0 ? 'warning' : 'pass';

    return {
      profileId: profile.profileId,
      locationName: profile.locationName,
      checkedAt: formatLocaleTime(),
      overallStatus,
      isAdmin,
      totalItems: items.length,
      passCount,
      warningCount,
      failCount,
      hasBlockingErrors: failCount > 0,
      items,
    };
  },

  async applyLocationProfileBatch(
    profile: LocationProfileFile,
    netInfo: LocalNetworkInfo,
    callbacks?: {
      onHostSteps?: (steps: PipelineStep[]) => void;
      onClientSteps?: (steps: PipelineStep[]) => void;
      onProgressText?: (text: string) => void;
    }
  ): Promise<LocationBatchApplyResult> {
    const details: LocationBatchApplyItemResult[] = [];
    let appliedShares = 0;
    let failedShares = 0;
    let appliedMounts = 0;
    let failedMounts = 0;

    // 1. Apply saved host shares if present (keep indexing synchronized with App.tsx validShares)
    const validShares = profile.savedShares.filter((s) => Boolean(s.folderPath && s.shareName));
    for (let i = 0; i < validShares.length; i++) {
      const sh = validShares[i];
      callbacks?.onProgressText?.(
        tx(
          `호스트 공유폴더(${i + 1}/${validShares.length}): ${sh.shareName}`,
          `Host share (${i + 1}/${validShares.length}): ${sh.shareName}`
        )
      );
      const decodedCodePwd = sh.connectionCode ? decodeConnectionCode(sh.connectionCode)?.password || '' : '';
      const resolvedSharePwd =
        sh.password ||
        decodedCodePwd ||
        getCachedPassword(sh.sourceHostName || netInfo.hostname, sh.shareName) ||
        getCachedPassword(netInfo.hostname, sh.shareName) ||
        getCachedPassword('LOCATION', sh.shareName) ||
        '';
      const resolvedPeers = Array.isArray(sh.allowedPeers)
        ? sh.allowedPeers.map((peer) => {
            const pUser = (peer.username || '').trim();
            const pCodePwd = peer.connectionCode ? decodeConnectionCode(peer.connectionCode)?.password || '' : '';
            const pPwd =
              peer.password ||
              pCodePwd ||
              getCachedPeerPassword(sh.sourceHostName || netInfo.hostname, sh.shareName, pUser) ||
              getCachedPeerPassword(netInfo.hostname, sh.shareName, pUser) ||
              getCachedPeerPassword('LOCATION', sh.shareName, pUser) ||
              ((sh.allowedPeers?.length || 0) === 1 ? resolvedSharePwd : '');
            return {
              ...peer,
              ...(pPwd ? { password: pPwd } : {}),
            };
          })
        : undefined;
      const isMultiPeer = sh.accessScope === 'multi_peer' || (resolvedPeers?.length || 0) > 1;
      const effectiveSharePwd = !isMultiPeer ? resolvedSharePwd || resolvedPeers?.[0]?.password || '' : '';
      const seenApplyPeerLower = new Set<string>();
      const hasMultiPeerCreds =
        isMultiPeer &&
        Array.isArray(resolvedPeers) &&
        resolvedPeers.length > 0 &&
        resolvedPeers.every((p) => {
          const pUser = (p.username || '').trim();
          if (!pUser || validateAccountUsername(pUser)) return false;
          const lower = pUser.toLowerCase();
          if (seenApplyPeerLower.has(lower)) return false;
          seenApplyPeerLower.add(lower);
          return Boolean(p.password);
        });
      if (sh.authMode === 'account' && (isMultiPeer ? !hasMultiPeerCreds : !effectiveSharePwd)) {
        failedShares++;
        details.push({
          kind: 'share',
          label: `${sh.shareName} (${sh.folderPath})`,
          success: false,
          message: tx(
            '보안 계정 모드의 공유 암호를 복원할 수 없습니다. 암호를 입력해 재개설하거나 장소 프로필을 다시 저장하세요.',
            'Cannot restore share password for Secure Account mode. Re-enter password to recreate share or re-save the location profile.'
          ),
        });
        continue;
      }
      const hostCfg: HostConfig = {
        folderPath: sh.folderPath,
        shareName: sh.shareName,
        authMode: sh.authMode,
        permission: sh.permission,
        username: sh.username || resolvedPeers?.[0]?.username || 'AhBiShare',
        password: isMultiPeer ? resolvedPeers?.[0]?.password || '' : effectiveSharePwd,
        ttlMinutes: sh.ttlMinutes,
        autoRevokeOnExpiry: sh.autoRevokeOnExpiry,
        ...(sh.accessScope ? { accessScope: sh.accessScope } : {}),
        ...(typeof sh.strictSingleUser === 'boolean' ? { strictSingleUser: sh.strictSingleUser } : {}),
        ...(sh.intendedClientHost ? { intendedClientHost: sh.intendedClientHost } : {}),
        ...(resolvedPeers ? { allowedPeers: resolvedPeers } : {}),
      };
      try {
        const res = await this.runHostOneClick(hostCfg, netInfo, (steps) => callbacks?.onHostSteps?.(steps));
        if (res.success) {
          appliedShares++;
          details.push({
            kind: 'share',
            label: `${sh.shareName} (${sh.folderPath})`,
            success: true,
            message: tx('공유폴더 개설 및 방화벽 설정 완료', 'Share folder and firewall configured'),
          });
        } else {
          failedShares++;
          const failedErr = res.steps.find((s) => s.status === 'error' && s.error)?.error;
          details.push({
            kind: 'share',
            label: `${sh.shareName} (${sh.folderPath})`,
            success: false,
            message: failedErr || tx('공유폴더 개설 중 오류가 발생했습니다.', 'An error occurred while creating the share folder.'),
          });
        }
      } catch (err) {
        failedShares++;
        details.push({
          kind: 'share',
          label: `${sh.shareName} (${sh.folderPath})`,
          success: false,
          message: err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error'),
        });
      }
    }

    // 2. Apply saved client network drive targets
    for (let i = 0; i < profile.clientTargets.length; i++) {
      const ct = profile.clientTargets[i];
      callbacks?.onProgressText?.(
        tx(
          `네트워크 드라이브(${i + 1}/${profile.clientTargets.length}): ${ct.driveLetter} → \\\\${ct.targetHost}\\${ct.shareName}`,
          `Network drive (${i + 1}/${profile.clientTargets.length}): ${ct.driveLetter} -> \\\\${ct.targetHost}\\${ct.shareName}`
        )
      );
      const resolvedClientPwd =
        ct.password ||
        runtimeLocationTargetPasswordCache.get(`${profile.profileId}::${ct.driveLetter.toUpperCase()}`) ||
        getCachedPassword(ct.targetHost, ct.shareName) ||
        '';
      if (ct.authMode === 'account' && !resolvedClientPwd) {
        failedMounts++;
        details.push({
          kind: 'mount',
          label: `${ct.driveLetter} (\\\\${ct.targetHost}\\${ct.shareName})`,
          success: false,
          message: tx(
            '보안 계정 모드의 접속 암호가 비어 있습니다. 암호가 저장된 PC에서 실행하거나 연결 폼에 암호를 입력하세요.',
            'Connection password is empty for Secure Account mode. Run on a PC with saved password or enter it in the connection form.'
          ),
        });
        continue;
      }
      const clientCfg: ClientTargetConfig = {
        targetHost: ct.targetHost,
        shareName: ct.shareName,
        driveLetter: ct.driveLetter,
        authMode: ct.authMode,
        username: ct.username || '',
        password: resolvedClientPwd,
        persistent: ct.persistent,
      };
      try {
        const res = await this.runClientOneClick(
          clientCfg,
          (steps) => callbacks?.onClientSteps?.(steps),
          netInfo.osEra
        );
        if (res.success) {
          appliedMounts++;
          details.push({
            kind: 'mount',
            label: `${ct.driveLetter} (\\\\${ct.targetHost}\\${ct.shareName})`,
            success: true,
            message: tx('네트워크 드라이브 연결 완료', 'Network drive connected'),
          });
        } else {
          failedMounts++;
          const failedErr = res.steps.find((s) => s.status === 'error' && s.error)?.error;
          details.push({
            kind: 'mount',
            label: `${ct.driveLetter} (\\\\${ct.targetHost}\\${ct.shareName})`,
            success: false,
            message:
              failedErr ||
              tx(
                '네트워크 드라이브 연결 실패 (대상 PC 전원·LAN·계정 확인 필요)',
                'Network drive connection failed (check target PC power, LAN, and credentials)'
              ),
          });
        }
      } catch (err) {
        failedMounts++;
        details.push({
          kind: 'mount',
          label: `${ct.driveLetter} (\\\\${ct.targetHost}\\${ct.shareName})`,
          success: false,
          message: err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error'),
        });
      }
    }

    const totalAttempted = appliedShares + failedShares + appliedMounts + failedMounts;
    const totalSucceeded = appliedShares + appliedMounts;
    const totalFailed = failedShares + failedMounts;

    const summary =
      totalAttempted === 0
        ? tx(
            `'${profile.locationName}'에 일괄 실행할 공유폴더나 드라이브 항목이 없습니다.`,
            `No share folders or drives to apply in '${profile.locationName}'.`
          )
        : totalFailed === 0
          ? tx(
              `'${profile.locationName}' 일괄 적용 완료 (공유 ${appliedShares}건 · 드라이브 ${appliedMounts}건)`,
              `Applied '${profile.locationName}' batch (${appliedShares} share(s), ${appliedMounts} drive(s))`
            )
          : tx(
              `'${profile.locationName}' 부분 적용 완료 (성공 ${totalSucceeded}건 · 실패 ${totalFailed}건)`,
              `Partially applied '${profile.locationName}' (${totalSucceeded} succeeded, ${totalFailed} failed)`
            );

    return {
      success: totalAttempted > 0 && totalFailed === 0,
      appliedShares,
      failedShares,
      appliedMounts,
      failedMounts,
      summary,
      details,
    };
  },

  clearSmartAuthCache(targetHost?: string, shareName?: string): void {
    if (targetHost && shareName) {
      const key = cacheKeyForShare(targetHost, shareName);
      smartAuthProbeCache.delete(key);
      return;
    }
    smartAuthProbeCache.clear();
  },

  isSmartAuthSuppressed(targetHost: string, shareName: string): boolean {
    const cleanHost = String(targetHost || '').trim();
    const cleanShare = String(shareName || '').trim();
    if (!cleanHost || !cleanShare) return false;
    return suppressedSmartAuthKeys.has(cacheKeyForShare(cleanHost, cleanShare));
  },

  setSmartAuthSuppressed(targetHost: string, shareName: string, suppressed: boolean): void {
    const cleanHost = String(targetHost || '').trim();
    const cleanShare = String(shareName || '').trim();
    if (!cleanHost || !cleanShare) return;
    const key = cacheKeyForShare(cleanHost, cleanShare);
    if (suppressed) {
      suppressedSmartAuthKeys.add(key);
    } else {
      suppressedSmartAuthKeys.delete(key);
    }
  },

  evaluateSmartAuthDecision(
    probe: ShareAuthProbeResult,
    input: Pick<
      SmartAuthTargetInput,
      | 'currentAuthMode'
      | 'hasTypedPassword'
      | 'autoSwitchEnabled'
      | 'suppressed'
      | 'hasValidAbshareToken'
      | 'peers'
      | 'savedLocationTargets'
      | 'locationSavedShares'
      | 'locationHostPreset'
      | 'portableShares'
      | 'activeShares'
    >,
    fromCache = false
  ): SmartAuthDetectionResult {
    const currentAuthMode: AuthMode = input.currentAuthMode === 'account' ? 'account' : 'guest';
    const autoSwitchEnabled = input.autoSwitchEnabled !== false;
    const suppressed =
      Boolean(input.suppressed) ||
      Boolean(
        probe.targetHost &&
          probe.shareName &&
          suppressedSmartAuthKeys.has(cacheKeyForShare(probe.targetHost, probe.shareName))
      );
    const hasValidAbshareToken = Boolean(input.hasValidAbshareToken);
    const hasTypedPassword = Boolean(input.hasTypedPassword);

    const known = resolveKnownSmartAuthHint(probe.targetHost, probe.shareName, input);

    let recommendedAuthMode: AuthMode | null = probe.recommendedAuthMode ?? null;
    let action: SmartAuthAction = 'none';
    let switchToMode: AuthMode | null = null;
    let switchedFromMode: AuthMode | null = null;
    let confidence: SmartAuthConfidence = 'none';
    let reason = probe.detail;

    if (probe.verdict === 'account_required' || probe.verdict === 'host_guest_denied') {
      recommendedAuthMode = 'account';
      confidence = 'confirmed';
      if (currentAuthMode === 'guest') {
        if (autoSwitchEnabled && !suppressed && !hasValidAbshareToken) {
          action = 'auto_switch';
          switchToMode = 'account';
          switchedFromMode = 'guest';
          reason = known.password
            ? tx(
                '대상이 보안 계정 인증을 요구해 보안 계정 모드로 자동 전환하고 저장된 자격증명을 불러왔습니다.',
                'Target requires secure account authentication. Auto-switched to Secure Account mode and loaded saved credentials.'
              )
            : tx(
                '대상이 게스트·익명 접근을 거부해 보안 계정 모드로 자동 전환했습니다.',
                'Target rejected guest/anonymous access. Auto-switched to Secure Account mode.'
              );
        } else {
          action = 'recommend';
          reason = suppressed
            ? tx(
                '사용자가 무비밀번호 유지를 선택했으나 대상 서버는 보안 계정 인증을 권장합니다.',
                'You chose to keep No-Password mode, though the target server recommends Secure Account authentication.'
              )
            : tx(
                '대상이 게스트 접근을 거부했습니다. 보안 계정 모드로 전환하세요.',
                'Target rejected guest access. Switch to Secure Account mode.'
              );
        }
      } else {
        action = 'keep';
        reason = tx(
          '대상 공유폴더의 보안 계정 인증 요구와 현재 연결 모드가 일치합니다.',
          'Current mode matches the target share security requirement (Secure Account).'
        );
      }
    } else if (probe.verdict === 'guest_allowed') {
      recommendedAuthMode = 'guest';
      confidence = 'confirmed';
      if (currentAuthMode === 'account') {
        if (!hasTypedPassword && autoSwitchEnabled && !suppressed && !hasValidAbshareToken) {
          action = 'auto_switch';
          switchToMode = 'guest';
          switchedFromMode = 'account';
          reason = tx(
            '대상이 무비밀번호(Guest) 연결을 허용하여 간편 무비밀번호 모드로 자동 전환했습니다.',
            'Target allows No-Password (Guest) access. Auto-switched to No-Password mode.'
          );
        } else {
          action = 'recommend';
          reason = hasTypedPassword
            ? tx(
                '대상이 무비밀번호 연결을 허용하지만 입력된 암호를 보호하기 위해 자동 전환하지 않았습니다.',
                'Target allows No-Password access, but auto-switch was skipped to preserve your entered password.'
              )
            : tx(
                '대상이 무비밀번호 연결을 허용합니다. 필요 시 무비밀번호 모드로 전환할 수 있습니다.',
                'Target allows No-Password access. You can switch to No-Password mode if needed.'
              );
        }
      } else {
        action = 'keep';
        reason = tx(
          '대상 공유폴더의 무비밀번호 허용 정책과 현재 연결 모드가 일치합니다.',
          'Current mode matches the target share No-Password policy.'
        );
      }
    } else if (probe.verdict === 'client_guest_blocked') {
      recommendedAuthMode = 'account';
      confidence = 'confirmed';
      if (currentAuthMode === 'guest') {
        action = 'recommend';
        reason = tx(
          '로컬 PC의 Win 11 게스트 차단 정책이 활성 상태입니다. 보안 계정으로 연결하거나 호환성 매트릭스에서 게스트 차단을 해제하세요.',
          'Local PC Win 11 insecure guest blocking policy is active. Connect with a Secure Account or unblock guest access in Compatibility Matrix.'
        );
      } else {
        action = 'keep';
        reason = tx(
          '로컬 PC가 게스트 연결을 차단 중이며 현재 보안 계정 모드로 설정되어 있습니다.',
          'Local PC blocks guest access and is currently set to Secure Account mode.'
        );
      }
    } else if (probe.verdict === 'existing_session_conflict' && probe.existingSessionMode) {
      recommendedAuthMode = probe.existingSessionMode;
      confidence = 'confirmed';
      if (currentAuthMode !== probe.existingSessionMode) {
        action = 'recommend';
        reason = tx(
          `이미 연결된 SMB 세션(${
            probe.existingSessionMode === 'account' ? '보안 계정' : '무비밀번호'
          })과 인증 모드를 일치시켜 오류 1219를 방지하는 것을 권장합니다.`,
          `Match the auth mode with the existing SMB session (${
            probe.existingSessionMode === 'account' ? 'Secure Account' : 'No-Password'
          }) to prevent Error 1219.`
        );
      } else {
        action = 'keep';
        reason = tx(
          '기존 활성 SMB 세션과 동일한 인증 모드로 설정되어 있습니다.',
          'Auth mode already matches the existing active SMB session.'
        );
      }
    } else if ((probe.verdict === 'unknown' || probe.verdict === 'unreachable') && known.hintAuthMode) {
      recommendedAuthMode = known.hintAuthMode;
      confidence = 'hint';
      action = currentAuthMode !== known.hintAuthMode ? 'recommend' : 'keep';
      reason = tx(
        `${known.hintSource} 기준으로 ${
          known.hintAuthMode === 'account' ? '보안 계정' : '무비밀번호'
        } 인증 방식이 권장됩니다.`,
        `Based on ${known.hintSource}, ${
          known.hintAuthMode === 'account' ? 'Secure Account' : 'No-Password'
        } authentication is recommended.`
      );
    }

    return {
      probe,
      recommendedAuthMode,
      action,
      switchToMode,
      switchedFromMode,
      confidence,
      reason,
      ...(known.username ? { suggestedUsername: known.username } : {}),
      ...(known.password ? { suggestedPassword: known.password } : {}),
      ...(known.credentialSource ? { credentialSource: known.credentialSource } : {}),
      fromCache,
    };
  },

  async detectSmartShareAuth(input: SmartAuthTargetInput): Promise<SmartAuthDetectionResult> {
    const { host, share } = parseSmartAuthTarget(input);
    const key = host && share ? cacheKeyForShare(host, share) : '';
    const existingCache = key ? smartAuthProbeCache.get(key) : undefined;
    const isCacheFresh =
      !input.forceProbe &&
      Boolean(existingCache && Date.now() - existingCache.cachedAt < SMART_AUTH_CACHE_TTL_MS);

    const probe = await this.probeShareAuthMode(host, share, { force: input.forceProbe });
    return this.evaluateSmartAuthDecision(probe, input, isCacheFresh);
  },

  async probeSmbTarget(
    targetHost: string,
    shareName = 'WorkDocs',
    options?: Partial<SmartAuthTargetInput>
  ): Promise<SmartAuthDetectionResult> {
    return this.detectSmartShareAuth({
      targetHost,
      shareName: shareName.trim() || 'WorkDocs',
      currentAuthMode: options?.currentAuthMode || 'guest',
      hasTypedPassword: options?.hasTypedPassword,
      autoSwitchEnabled: options?.autoSwitchEnabled,
      suppressed: options?.suppressed,
      hasValidAbshareToken: options?.hasValidAbshareToken,
      forceProbe: options?.forceProbe,
      peers: options?.peers,
      savedLocationTargets: options?.savedLocationTargets,
      locationSavedShares: options?.locationSavedShares,
      locationHostPreset: options?.locationHostPreset,
      portableShares: options?.portableShares,
      activeShares: options?.activeShares,
    });
  },

  async probeShareAuthMode(
    targetHost: string,
    shareName: string,
    options?: { force?: boolean }
  ): Promise<ShareAuthProbeResult> {
    const cleanHost = String(targetHost || '').trim();
    const cleanShare = String(shareName || '').trim();
    const targetUnc = `\\\\${cleanHost}\\${cleanShare}`;
    const checkedAt = formatLocaleTime();

    const buildProbeCopy = (
      verdict: ShareAuthProbeVerdict,
      win32Code: number | null,
      recommendedAuthMode: AuthMode | null,
      rawDetail = '',
      existingSessionMode: AuthMode | null = null,
      probeMethod = ''
    ): ShareAuthProbeResult => {
      let summary = tx('인증 방식 미확인', 'Auth Mode Unknown');
      let detail = tx(
        `${targetUnc}의 인증 방식을 확정할 수 없습니다${rawDetail ? ` (${rawDetail})` : ''}. 수동으로 모드를 선택해 연결하세요.`,
        `Could not determine authentication mode for ${targetUnc}${rawDetail ? ` (${rawDetail})` : ''}. Select a mode manually to connect.`
      );
      switch (verdict) {
        case 'guest_allowed':
          summary = tx('무비밀번호 허용', 'No-Password Allowed');
          detail = tx(
            `${targetUnc} 공유폴더가 게스트·익명 접근을 허용합니다. 비밀번호 없이 바로 연결할 수 있습니다.`,
            `${targetUnc} allows guest/anonymous access. You can connect immediately without a password.`
          );
          break;
        case 'account_required':
          summary = tx('보안 계정 필수', 'Secure Account Required');
          detail = tx(
            `${targetUnc} 대상(NAS 또는 호스트)이 게스트·익명 접근을 거부하고 계정 인증을 요구했습니다${
              win32Code ? ` (Win32 오류 ${win32Code})` : ''
            }. 보안 계정 모드로 아이디·암호를 입력해 연결하세요.`,
            `${targetUnc} (NAS or Host) rejected guest access and requested account authentication${
              win32Code ? ` (Win32 error ${win32Code})` : ''
            }. Enter username and password in Secure Account mode.`
          );
          break;
        case 'client_guest_blocked':
          summary = tx('로컬 PC 게스트 차단됨', 'Local PC Guest Blocked');
          detail = tx(
            `현재 PC의 Win 11 24H2~26H2 게스트 차단 정책으로 무비밀번호 확인이 거부되었습니다${
              win32Code ? ` (오류 ${win32Code})` : ''
            }. 보안 계정으로 연결하거나 호환성 매트릭스에서 로컬 게스트 차단을 해제한 뒤 재확인하세요.`,
            `Win 11 24H2–26H2 insecure guest block policy on this PC denied the no-password check${
              win32Code ? ` (error ${win32Code})` : ''
            }. Connect with a Secure Account or unblock guest access in Compatibility Matrix.`
          );
          break;
        case 'host_guest_denied':
          summary = tx('호스트 게스트 로그온 거부', 'Host Guest Logon Denied');
          detail = tx(
            `대상 PC의 로컬 보안 정책(SeDenyNetworkLogonRight)이 게스트 네트워크 로그온을 거부했습니다 (오류 1385). 보안 계정으로 연결하거나 호스트에서 게스트 정책을 개방하세요.`,
            `Target PC local security policy (SeDenyNetworkLogonRight) denied guest network logon (error 1385). Connect with a Secure Account or allow guest logon on the host.`
          );
          break;
        case 'share_not_found':
          summary = tx('공유폴더 없음', 'Share Not Found');
          detail = tx(
            `대상 서버(${cleanHost})는 응답하지만 '${cleanShare}' 공유폴더 이름을 찾을 수 없습니다 (오류 67). 공유 이름 철자와 공유 상태를 확인하세요.`,
            `Target server (${cleanHost}) responded, but share '${cleanShare}' was not found (error 67). Verify share name spelling and status.`
          );
          break;
        case 'existing_session_conflict':
          summary = tx('기존 SMB 세션 활성 중', 'Active SMB Session Exists');
          detail = tx(
            `${cleanHost}에 이미 연결된 SMB 세션(${
              rawDetail || targetUnc
            })을 보호하기 위해 게스트 시험을 생략했습니다${
              existingSessionMode
                ? ` (현재 세션: ${existingSessionMode === 'account' ? '보안 계정' : '무비밀번호'})`
                : ''
            }.`,
            `Skipped guest probe to protect an existing SMB session to ${cleanHost} (${
              rawDetail || targetUnc
            })${
              existingSessionMode
                ? ` (Current session: ${existingSessionMode === 'account' ? 'Secure Account' : 'No-Password'})`
                : ''
            }.`
          );
          break;
        case 'smb_protocol_mismatch':
          summary = tx('SMB 프로토콜 불일치', 'SMB Protocol Mismatch');
          detail = tx(
            `대상 장치와 SMB 암호화·서명 또는 프로토콜 협상에 실패했습니다 (오류 58). OS 호환성 매트릭스 또는 구형 OS 브릿지를 확인하세요.`,
            `SMB encryption, signing, or protocol negotiation failed with target device (error 58). Check OS Compatibility Matrix or Legacy OS Bridge.`
          );
          break;
        case 'unreachable':
          summary = tx('TCP 445 미응답', 'TCP 445 Unreachable');
          detail = tx(
            `${cleanHost}의 SMB 포트(445)에 도달할 수 없습니다. IP 주소, 대상 전원, 또는 방화벽 규칙을 확인하세요.`,
            `Cannot reach SMB port (445) on ${cleanHost}. Check IP address, device power, or firewall rules.`
          );
          break;
        default:
          break;
      }
      return {
        targetHost: cleanHost,
        shareName: cleanShare,
        targetUnc,
        verdict,
        recommendedAuthMode,
        win32Code,
        summary,
        detail,
        existingSessionMode,
        probeMethod,
        checkedAt,
      };
    };

    const hostErr = validateTargetHost(cleanHost);
    const shareErr = validateShareName(cleanShare);
    if (hostErr || shareErr) {
      return buildProbeCopy('unknown', null, null, hostErr || shareErr || tx('입력값 확인 필요', 'Check input values'), null, 'Validation');
    }

    const cacheKey = cacheKeyForShare(cleanHost, cleanShare);
    if (options?.force) {
      smartAuthProbeCache.delete(cacheKey);
    } else {
      const cached = smartAuthProbeCache.get(cacheKey);
      if (cached && Date.now() - cached.cachedAt < SMART_AUTH_CACHE_TTL_MS) {
        return cached.result;
      }
    }

    const existingInFlight = inFlightSmartProbeMap.get(cacheKey);
    if (existingInFlight && !options?.force) {
      return existingInFlight;
    }

    const runProbe = async (): Promise<ShareAuthProbeResult> => {
      let finalResult: ShareAuthProbeResult;

      if (window.ahbiShareElectron?.runPowerShell) {
        const script = buildShareAuthProbeScript(cleanHost, cleanShare);
        const res = await window.ahbiShareElectron.runPowerShell(script);
        if (res.success && res.output) {
          const parsed = parseLastJsonObject<{
            reachable445?: boolean;
            verdict?: ShareAuthProbeVerdict;
            win32Code?: number | null;
            recommendedAuthMode?: AuthMode | null;
            existingSessionMode?: AuthMode | null;
            probeMethod?: string;
            detail?: string;
          }>(res.output);
          if (parsed && parsed.verdict) {
            const code = typeof parsed.win32Code === 'number' ? parsed.win32Code : null;
            const recMode: AuthMode | null =
              parsed.recommendedAuthMode === 'account' || parsed.recommendedAuthMode === 'guest'
                ? parsed.recommendedAuthMode
                : null;
            const sessMode: AuthMode | null =
              parsed.existingSessionMode === 'account' || parsed.existingSessionMode === 'guest'
                ? parsed.existingSessionMode
                : null;
            finalResult = buildProbeCopy(
              parsed.verdict,
              code,
              recMode,
              parsed.detail || '',
              sessMode,
              parsed.probeMethod || ''
            );
          } else {
            finalResult = buildProbeCopy('unknown', null, null, tx('프로브 응답 파싱 실패', 'Failed to parse probe response'), null, 'PowerShell');
          }
        } else {
          finalResult = buildProbeCopy('unknown', null, null, res.error || tx('프로브 응답 파싱 실패', 'Failed to parse probe response'), null, 'PowerShell');
        }
      } else {
        // Web Preview deterministic simulation
        await new Promise((r) => setTimeout(r, 180));
        const lowerHost = cleanHost.toLowerCase();
        const lowerShare = cleanShare.toLowerCase();

        const currentMounts = readStore<MountedDrive[]>(STORAGE_MOUNTS_KEY, []);
        const activeOnHost = currentMounts.find(
          (m) => m.targetHost.trim().toLowerCase() === lowerHost
        );
        if (activeOnHost) {
          finalResult = buildProbeCopy(
            'existing_session_conflict',
            1219,
            activeOnHost.authMode,
            activeOnHost.uncPath,
            activeOnHost.authMode,
            'WebSimSession'
          );
        } else if (lowerHost.endsWith('.254') || lowerHost.includes('offline') || lowerHost.includes('down')) {
          finalResult = buildProbeCopy('unreachable', 53, null, 'TCP 445 timeout', null, 'WebSimTcp');
        } else if (lowerShare.includes('missing') || lowerShare.includes('notfound') || lowerShare === 'none') {
          finalResult = buildProbeCopy('share_not_found', 67, null, 'ERROR_BAD_NET_NAME', null, 'WebSimWNet');
        } else if (lowerShare.includes('err58') || lowerHost.includes('err58')) {
          finalResult = buildProbeCopy('smb_protocol_mismatch', 58, null, 'ERROR_BAD_NET_RESP', null, 'WebSimWNet');
        } else if (lowerHost.includes('hostdenied') || lowerShare.includes('1385')) {
          finalResult = buildProbeCopy('host_guest_denied', 1385, 'account', 'SeDenyNetworkLogonRight', null, 'WebSimWNet');
        } else if (lowerHost.includes('guestblocked') || lowerShare.includes('1272')) {
          finalResult = buildProbeCopy('client_guest_blocked', 1272, 'account', 'AllowInsecureGuestAuth=0', null, 'WebSimWNet');
        } else {
          const savedShares = this.getSavedShares();
          const matchedLocalShare = savedShares.find(
            (s) =>
              s.shareName.toLowerCase() === lowerShare &&
              (!s.sourceIp || s.sourceIp.toLowerCase() === lowerHost || (s.sourceHostName || '').toLowerCase() === lowerHost)
          );
          if (matchedLocalShare) {
            finalResult =
              matchedLocalShare.authMode === 'account'
                ? buildProbeCopy('account_required', 86, 'account', 'Host Share ACL', null, 'WebSimLocal')
                : buildProbeCopy('guest_allowed', 0, 'guest', 'Host Share Guest', null, 'WebSimLocal');
          } else {
            const matchedMockPeer = getDefaultMockPeers().find(
              (p) => p.ipAddress.toLowerCase() === lowerHost || p.hostName.toLowerCase() === lowerHost
            );
            if (matchedMockPeer?.authModeHint === 'account') {
              finalResult = buildProbeCopy('account_required', 86, 'account', 'WNet-Guest:86', null, 'WebSimPeer');
            } else if (matchedMockPeer?.authModeHint === 'guest') {
              finalResult = buildProbeCopy('guest_allowed', 0, 'guest', 'WNet-Guest:0', null, 'WebSimPeer');
            } else if (
              lowerHost === '192.168.219.112' ||
              lowerHost.includes('nas') ||
              lowerHost.includes('synology') ||
              lowerHost.includes('qnap') ||
              lowerShare.includes('movie') ||
              lowerShare.includes('secure') ||
              lowerShare.includes('private') ||
              lowerShare.includes('render')
            ) {
              finalResult = buildProbeCopy(
                'account_required',
                86,
                'account',
                'WNet-Guest:86 | WNet-Null:5',
                null,
                'WebSimWNet'
              );
            } else {
              finalResult = buildProbeCopy('guest_allowed', 0, 'guest', 'WNet-Guest:0', null, 'WebSimWNet');
            }
          }
        }
      }

      if (SMART_CACHEABLE_VERDICTS.has(finalResult.verdict)) {
        smartAuthProbeCache.set(cacheKey, { result: finalResult, cachedAt: Date.now() });
      }
      return finalResult;
    };

    const probePromise = runProbe().finally(() => {
      if (inFlightSmartProbeMap.get(cacheKey) === probePromise) {
        inFlightSmartProbeMap.delete(cacheKey);
      }
    });
    inFlightSmartProbeMap.set(cacheKey, probePromise);
    return probePromise;
  },

  findMatchingLocationProfilesForSubnet(
    profiles: LocationProfileSummary[],
    subnetPrefix: string
  ): LocationProfileSummary[] {
    const clean = String(subnetPrefix || '').trim();
    if (!clean || clean === '127.0.0' || clean === '0.0.0') return [];
    return (profiles || [])
      .filter((p) => String(p.networkHint?.subnetPrefix || '').trim() === clean)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  },

  buildOfflineDriveRecoveryPlans(
    mounts: MountedDrive[],
    input: {
      netInfo: LocalNetworkInfo;
      activeLocationProfile?: LocationProfileFile | null;
      portableShares?: PortableHostShareEntry[];
      activeShares?: ActiveShare[];
      peers?: DiscoveredPeer[];
    }
  ): OfflineDriveRecoveryPlan[] {
    const offlineMounts = (mounts || []).filter((m) => m.status === 'disconnected');
    if (offlineMounts.length === 0) return [];

    const liveSubnet = String(input.netInfo?.subnetPrefix || '').trim();
    const hasValidLiveSubnet = Boolean(liveSubnet && liveSubnet !== '127.0.0' && liveSubnet !== '0.0.0');

    return offlineMounts.map((m) => {
      const cleanUnc = String(m.uncPath || '').replace(/^\\\\+/, '');
      const uncParts = cleanUnc.split('\\').filter(Boolean);
      const targetHost = String(m.targetHost || uncParts[0] || '').trim();
      const shareName = String(m.shareName || uncParts[1] || '').trim();
      const driveLetter = String(m.driveLetter || '').trim().replace(/:?$/, ':').toUpperCase();

      const hostCandidates = collectHostCandidatesForSmartAuth(targetHost, input.peers);
      const hostPrefix = isValidIpv4Address(targetHost) ? targetHost.split('.').slice(0, 3).join('.') : '';
      const isSubnetMismatch = Boolean(hasValidLiveSubnet && hostPrefix && hostPrefix !== liveSubnet);

      const resolvedCreds = resolveClientAccountCredentials({
        targetHost,
        hostCandidates,
        shareName,
        requireAccountOnly: false,
        savedLocationTargets: input.activeLocationProfile?.clientTargets,
        locationSavedShares: input.activeLocationProfile?.savedShares,
        locationHostPreset: input.activeLocationProfile?.hostPreset,
        portableShares: input.portableShares || latestPortableDoc.shares,
        activeShares: input.activeShares,
      });

      let cachedPass = '';
      for (const candidate of hostCandidates) {
        const p = getCachedPassword(candidate, shareName);
        if (p) {
          cachedPass = p;
          break;
        }
      }

      const effectiveAuth: AuthMode =
        m.authMode === 'account' ||
        resolvedCreds?.authMode === 'account' ||
        Boolean(resolvedCreds?.password) ||
        Boolean(cachedPass)
          ? 'account'
          : 'guest';
      const effectiveUser =
        (m.username || resolvedCreds?.username || (effectiveAuth === 'account' ? 'AhBiShare' : '')).trim();
      const effectivePass = resolvedCreds?.password || cachedPass || '';
      const hasStoredPassword = effectiveAuth === 'guest' ? true : Boolean(effectivePass);
      const credentialSource = resolvedCreds?.source || (cachedPass ? 'runtime_cache' : undefined);

      let readiness: DriveRecoveryReadiness;
      let reasonLabel: string;
      if (isSubnetMismatch) {
        readiness = 'subnet_mismatch';
        reasonLabel = tx(
          `이전 네트워크(${hostPrefix}.x) 대상 · 현재 대역(${liveSubnet}.x)과 다름`,
          `Belongs to another subnet (${hostPrefix}.x) · Current is ${liveSubnet}.x`
        );
      } else if (effectiveAuth === 'account' && !hasStoredPassword) {
        readiness = 'needs_password';
        reasonLabel = tx(
          '보안 계정 암호가 USB/캐시에 없어 재입력이 필요합니다',
          'Account password not cached on USB; re-entry required'
        );
      } else {
        readiness = 'ready';
        reasonLabel =
          effectiveAuth === 'guest'
            ? tx('즉시 재연결 가능 (무비밀번호)', 'Ready to reconnect (passwordless)')
            : tx('즉시 재연결 가능 (저장된 자격증명)', 'Ready to reconnect (stored credentials)');
      }

      return {
        driveLetter,
        uncPath: m.uncPath || `\\\\${targetHost}\\${shareName}`,
        targetHost,
        shareName,
        readiness,
        authMode: effectiveAuth,
        username: effectiveUser,
        hasStoredPassword,
        ...(credentialSource ? { credentialSource } : {}),
        ...(input.activeLocationProfile?.locationName
          ? { matchedLocationName: input.activeLocationProfile.locationName }
          : {}),
        reasonLabel,
      };
    });
  },

  async recoverDisconnectedDrive(
    drive: MountedDrive,
    input: {
      netInfo: LocalNetworkInfo;
      activeLocationProfile?: LocationProfileFile | null;
      portableShares?: PortableHostShareEntry[];
      activeShares?: ActiveShare[];
      peers?: DiscoveredPeer[];
    },
    onProgress: (steps: PipelineStep[]) => void,
    osEra?: WindowsNetworkEra
  ): Promise<{ success: boolean; mount?: MountedDrive; steps: PipelineStep[]; error?: string }> {
    const cleanUnc = String(drive.uncPath || '').replace(/^\\\\+/, '');
    const uncParts = cleanUnc.split('\\').filter(Boolean);
    const targetHost = String(drive.targetHost || uncParts[0] || '').trim();
    const shareName = String(drive.shareName || uncParts[1] || '').trim();
    const driveLetter = String(drive.driveLetter || '').trim().replace(/:?$/, ':').toUpperCase();

    if (!targetHost || !shareName || !driveLetter) {
      return {
        success: false,
        steps: [],
        error: tx('드라이브 복구 대상 UNC 경로가 올바르지 않습니다.', 'Invalid target UNC path for drive recovery.'),
      };
    }

    const hostCandidates = collectHostCandidatesForSmartAuth(targetHost, input.peers);
    const resolvedCreds = resolveClientAccountCredentials({
      targetHost,
      hostCandidates,
      shareName,
      requireAccountOnly: false,
      savedLocationTargets: input.activeLocationProfile?.clientTargets,
      locationSavedShares: input.activeLocationProfile?.savedShares,
      locationHostPreset: input.activeLocationProfile?.hostPreset,
      portableShares: input.portableShares || latestPortableDoc.shares,
      activeShares: input.activeShares,
    });

    let recoveredPass = resolvedCreds?.password || '';
    if (!recoveredPass) {
      for (const candidate of hostCandidates) {
        const c = getCachedPassword(candidate, shareName);
        if (c) {
          recoveredPass = c;
          break;
        }
      }
    }

    const authMode: AuthMode =
      drive.authMode === 'account' || resolvedCreds?.authMode === 'account' || Boolean(recoveredPass)
        ? 'account'
        : 'guest';
    const username =
      authMode === 'account'
        ? (drive.username || resolvedCreds?.username || 'AhBiShare').trim()
        : '';

    if (authMode === 'account' && !recoveredPass) {
      return {
        success: false,
        steps: [],
        error: tx(
          `${driveLetter} (${targetHost}\\${shareName}) 드라이브의 저장된 비밀번호를 찾을 수 없습니다.`,
          `No stored password found for ${driveLetter} (${targetHost}\\${shareName}).`
        ),
      };
    }

    const res = await this.runClientOneClick(
      {
        targetHost,
        shareName,
        driveLetter,
        authMode,
        username,
        password: recoveredPass,
        persistent: true,
      },
      onProgress,
      osEra
    );

    const failedStep = res.steps.find((s) => s.status === 'error');
    return {
      ...res,
      ...(failedStep?.error ? { error: failedStep.error } : {}),
    };
  },

  async listRemoteShares(params: {
    targetHost: string;
    authMode: AuthMode;
    username?: string;
    password?: string;
  }): Promise<RemoteShareListResult> {
    const cleanHost = String(params.targetHost || '').trim();
    const hostErr = validateTargetHost(cleanHost);
    if (hostErr) {
      return {
        success: false,
        targetHost: cleanHost,
        shares: [],
        win32Code: null,
        errorCode: 'invalid_host',
        message: hostErr,
      };
    }

    const authMode: AuthMode = params.authMode === 'account' ? 'account' : 'guest';
    const username = String(params.username || '').trim();
    const password = String(params.password || '');

    if (authMode === 'account' && (!username || !password)) {
      return {
        success: false,
        targetHost: cleanHost,
        shares: [],
        win32Code: null,
        errorCode: 'auth_required',
        message: tx(
          '보안 계정 모드에서는 사용자 ID와 암호를 모두 입력한 뒤 공유 목록을 조회하세요.',
          'Enter both username and password in Secure Account mode before browsing remote shares.'
        ),
      };
    }

    if (window.ahbiShareElectron?.runPowerShell) {
      const script = buildListRemoteSharesScript({
        targetHost: cleanHost,
        authMode,
        username,
        password,
      });
      const res = await window.ahbiShareElectron.runPowerShell(script);
      if (res.success && res.output) {
        try {
          const parsed = parseLastJsonObject<{
            success?: boolean;
            shares?: string[] | string;
            win32Code?: number | null;
            errorCode?: RemoteShareListResult['errorCode'];
            method?: string;
            detail?: string;
          }>(res.output);
          if (!parsed) throw new Error('Invalid JSON response from share enumeration');
          const rawShares: string[] = Array.isArray(parsed.shares)
            ? parsed.shares
            : typeof parsed.shares === 'string' && parsed.shares
            ? [parsed.shares]
            : [];
          const cleanShares = Array.from(
            new Set(
              rawShares
                .map((s) => String(s || '').trim())
                .filter((s) => Boolean(s) && !s.endsWith('$'))
            )
          );
          const win32Code = typeof parsed.win32Code === 'number' ? parsed.win32Code : null;
          const errCode = (parsed.errorCode || (parsed.success ? 'ok' : 'error')) as RemoteShareListResult['errorCode'];

          if (parsed.success) {
            return {
              success: true,
              targetHost: cleanHost,
              shares: cleanShares,
              win32Code: 0,
              errorCode: 'ok',
              method: parsed.method || 'NetShareEnum',
              message:
                cleanShares.length > 0
                  ? tx(
                      `${cleanHost}에서 공유폴더 ${cleanShares.length}개를 확인했습니다.`,
                      `Found ${cleanShares.length} shared folder(s) on ${cleanHost}.`
                    )
                  : tx(
                      `${cleanHost} 인증에는 성공했으나 표시 가능한 공유폴더가 없습니다. NAS 권한을 확인하거나 폴더명을 직접 입력하세요.`,
                      `Authenticated to ${cleanHost}, but no visible shared folders were returned. Check NAS permissions or enter the folder name manually.`
                    ),
            };
          }

          let errMsg = tx(
            `${cleanHost} 공유 목록 조회 실패${win32Code ? ` (Win32 오류 ${win32Code})` : ''}.`,
            `Failed to list shares on ${cleanHost}${win32Code ? ` (Win32 Error ${win32Code})` : ''}.`
          );
          if (errCode === 'unreachable') {
            errMsg = tx(
              `${cleanHost}의 SMB 포트(445)에 연결할 수 없습니다. IP 주소와 전원을 확인하세요.`,
              `Cannot reach SMB port (445) on ${cleanHost}. Check IP address and device power.`
            );
          } else if (errCode === 'guest_blocked') {
            errMsg = tx(
              `현재 PC의 게스트 차단 정책으로 익명 조회가 거부되었습니다(오류 ${win32Code || 1272}). 보안 계정 ID·암호를 입력하고 다시 조회하세요.`,
              `Local PC guest policy blocked anonymous listing (Error ${win32Code || 1272}). Enter Secure Account credentials and browse again.`
            );
          } else if (errCode === 'existing_session_conflict') {
            errMsg = tx(
              `${cleanHost}에 이미 다른 계정 세션이 열려 있어(오류 1219) 목록을 조회할 수 없습니다. 기존 연결 해제 후 다시 조회하세요.`,
              `An existing session with different credentials blocks share listing on ${cleanHost} (Error 1219). Disconnect existing sessions and retry.`
            );
          } else if (win32Code === 58) {
            errMsg = tx(
              `${cleanHost}의 SMB 프로토콜·서명·암호화 정책이 맞지 않습니다(오류 58). 구형 NAS라면 [구형 OS 공유] 또는 OS 호환성 매트릭스 정책 정렬 후 다시 시도하세요.`,
              `SMB protocol, signing, or encryption mismatch with ${cleanHost} (Error 58). Align SMB compatibility or use Legacy OS Sharing for older NAS devices.`
            );
          } else if (errCode === 'auth_required') {
            errMsg = authMode === 'guest'
              ? tx(
                  `${cleanHost}가 익명 목록 조회를 거부했습니다(오류 ${win32Code || 5}). 보안 계정의 사용자 ID와 암호를 입력한 뒤 [공유 목록 조회]를 다시 실행하세요.`,
                  `${cleanHost} rejected anonymous share listing (Error ${win32Code || 5}). Enter Secure Account ID/password and click [Browse] again.`
                )
              : tx(
                  `${cleanHost} 인증에 실패했습니다(오류 ${win32Code || 1326}). NAS/PC의 사용자 ID·암호와 공유 목록 조회 권한을 확인하세요.`,
                  `Authentication failed on ${cleanHost} (Error ${win32Code || 1326}). Verify username, password, and NAS permissions.`
                );
          }
          return {
            success: false,
            targetHost: cleanHost,
            shares: [],
            win32Code,
            errorCode: errCode,
            method: parsed.method || undefined,
            message: errMsg,
          };
        } catch {}
      }
      return {
        success: false,
        targetHost: cleanHost,
        shares: [],
        win32Code: null,
        errorCode: 'error',
        message: res.error || tx('원격 공유폴더 목록 조회 중 오류가 발생했습니다.', 'Failed to enumerate remote shared folders.'),
      };
    }

    // Web Preview simulation fallback
    await new Promise((r) => setTimeout(r, 250));
    const localMatch = this.getSavedShares().filter(
      (s) =>
        (s.sourceIp || '').trim().toLowerCase() === cleanHost.toLowerCase() ||
        (s.sourceHostName || '').trim().toLowerCase() === cleanHost.toLowerCase()
    );
    const mockPeerMatch = getDefaultMockPeers().find(
      (p) =>
        p.ipAddress.trim().toLowerCase() === cleanHost.toLowerCase() ||
        p.hostName.trim().toLowerCase() === cleanHost.toLowerCase()
    );
    if (authMode === 'guest' && mockPeerMatch?.authModeHint === 'account' && localMatch.length === 0) {
      return {
        success: false,
        targetHost: cleanHost,
        shares: [],
        win32Code: 5,
        errorCode: 'auth_required',
        method: 'WebPreview',
        message: tx(
          `${cleanHost}가 익명 목록 조회를 거부했습니다(오류 5). 보안 계정의 사용자 ID와 암호를 입력한 뒤 [공유 목록 조회]를 다시 실행하세요.`,
          `${cleanHost} rejected anonymous share listing (Error 5). Enter Secure Account ID/password and click [Browse] again.`
        ),
      };
    }
    const simShares = Array.from(
      new Set([
        ...localMatch.map((s) => s.shareName),
        ...(mockPeerMatch?.availableShares || []),
        ...(localMatch.length === 0 && !mockPeerMatch ? ['Public', 'NAS_Data'] : []),
      ])
    ).filter(Boolean);
    return {
      success: true,
      targetHost: cleanHost,
      shares: simShares,
      win32Code: 0,
      errorCode: 'ok',
      method: 'WebPreview',
      message: tx(
        `${cleanHost}에서 공유폴더 ${simShares.length}개를 확인했습니다.`,
        `Found ${simShares.length} shared folder(s) on ${cleanHost}.`
      ),
    };
  },
};

