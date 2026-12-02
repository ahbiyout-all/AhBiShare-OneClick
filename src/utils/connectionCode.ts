import { ActiveShare, ConnectionTokenPayload, PeerAccountGrant, ShareAccessScope } from '@/types/share';
import { tx } from '@/i18n/localeState';

const TOKEN_PREFIX = 'ABSHARE://';
const INVALID_SHARE_CHARS = /[\\/:*?"<>|]/;

function encodeUtf8Base64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeUtf8Base64(b64: string): string {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (norm.length % 4)) % 4;
  const padded = norm + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function validateShareName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return tx('공유 폴더 이름을 입력하세요.', 'Enter a shared folder name.');
  if (INVALID_SHARE_CHARS.test(trimmed)) {
    return tx(
      '공유 이름에는 \\ / : * ? " < > | 문자를 사용할 수 없습니다.',
      'Share name cannot contain \\ / : * ? " < > | characters.'
    );
  }
  if (trimmed.length > 80) {
    return tx('공유 이름은 80자 이하로 입력하세요.', 'Share name must be 80 characters or less.');
  }
  return null;
}

export function validateFolderPath(folderPath: string): string | null {
  const trimmed = folderPath.trim().replace(/\//g, '\\');
  if (!trimmed) return tx('공유할 로컬 폴더 경로를 입력하세요.', 'Enter a local folder path to share.');
  if (/^[A-Za-z]:\\*$/.test(trimmed)) {
    return tx(
      '드라이브 루트 전체(예: C:\\)는 직접 공유할 수 없습니다. 하위 폴더(예: C:\\AhBiShared)를 지정하세요.',
      'Entire drive roots (e.g., C:\\) cannot be shared directly. Specify a subfolder (e.g., C:\\AhBiShared).'
    );
  }
  if (!/^[A-Za-z]:\\/.test(trimmed)) {
    return tx(
      '올바른 Windows 절대 경로를 입력하세요 (예: C:\\AhBiShared 또는 D:\\Work).',
      'Enter a valid Windows absolute path (e.g., C:\\AhBiShared or D:\\Work).'
    );
  }
  const withoutDrive = trimmed.slice(2);
  if (/[*?"<>|:]/.test(withoutDrive)) {
    return tx(
      '폴더 경로에 사용할 수 없는 특수문자(: * ? " < > |)가 포함되어 있습니다.',
      'Folder path contains invalid characters (: * ? " < > |).'
    );
  }
  return null;
}

export function validateTargetHost(host: string): string | null {
  const trimmed = host.trim();
  if (!trimmed) return tx('대상 메인 PC의 IP 주소 또는 호스트 이름을 입력하세요.', 'Enter the target host PC IP address or hostname.');
  if (/^-/.test(trimmed) || /[\x00-\x1f\\/:*?"<>|\s;&$`'(){}[\]!]/.test(trimmed)) {
    return tx(
      'IP 주소 또는 호스트 이름에 공백이나 허용되지 않는 특수문자를 포함할 수 없습니다.',
      'IP address or hostname cannot contain spaces or disallowed special characters.'
    );
  }
  return null;
}

export function isValidIpv4Address(value: string): boolean {
  const trimmed = String(value || '').trim();
  return /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(trimmed);
}

export function validateAccountUsername(username: string): string | null {
  const trimmed = username.trim();
  if (!trimmed) return tx('보안 계정 모드에서는 전용 계정 ID를 입력해야 합니다.', 'Account ID is required in Account Auth mode.');
  const lower = trimmed.toLowerCase();
  if (lower === 'guest' || lower === '게스트') {
    return tx(
      'Windows 내장 Guest 계정은 보안 계정 모드에서 비활성화 및 네트워크 로그온이 차단됩니다. 무비밀번호 모드를 사용하거나 Visitor·AhBiShare 등 다른 전용 계정 ID를 입력하세요.',
      'The built-in Windows Guest account is disabled and blocked from network logon in Account mode. Use Guest mode or another dedicated account ID like Visitor or AhBiShare.'
    );
  }
  if (/^-/.test(trimmed) || /["/\\[\]:;|=,+*?<>]/.test(trimmed)) {
    return tx(
      '전용 계정 ID에는 / \\ [ ] : ; | = , + * ? < > " 문자나 선두 하이픈(-)을 사용할 수 없습니다.',
      'Account ID cannot contain / \\ [ ] : ; | = , + * ? < > " or a leading hyphen (-).'
    );
  }
  if (trimmed.length > 20) {
    return tx(
      '전용 계정 ID는 Windows 호환성을 위해 20자 이하로 입력하세요.',
      'Account ID must be 20 characters or less for Windows compatibility.'
    );
  }
  return null;
}

export function validateIsolatedFolderPath(folderPath: string): string | null {
  const baseErr = validateFolderPath(folderPath);
  if (baseErr) return baseErr;
  const normalized = folderPath.trim().replace(/\//g, '\\').replace(/\\+$/, '');
  if (/^[A-Za-z]:$/i.test(normalized)) {
    return tx(
      '1:1 및 팀원 격리 모드는 드라이브 루트(C:\\ 등) 전체에는 적용할 수 없습니다. 하위 전용 폴더를 지정하세요.',
      'Peer-isolated mode cannot strip inheritance on a drive root (such as C:\\). Select a dedicated subfolder.'
    );
  }
  if (
    /^[A-Za-z]:\\Windows(\\|$)/i.test(normalized) ||
    /^[A-Za-z]:\\Program Files( \(x86\))?(\\|$)/i.test(normalized) ||
    /^[A-Za-z]:\\ProgramData(\\|$)/i.test(normalized) ||
    /^[A-Za-z]:\\Users$/i.test(normalized)
  ) {
    return tx(
      'Windows 시스템 보호 경로(Windows, Program Files, ProgramData, Users 루트)에는 1:1/팀원 권한 격리를 적용할 수 없습니다.',
      'Peer-isolated NTFS permission stripping cannot target Windows protected paths (Windows, Program Files, ProgramData, or Users root).'
    );
  }
  return null;
}

export function encodeConnectionCode(payload: ConnectionTokenPayload): string {
  const json = JSON.stringify(payload);
  return `${TOKEN_PREFIX}${encodeUtf8Base64(json)}`;
}

export function decodeConnectionCode(rawCode: string): ConnectionTokenPayload | null {
  const trimmed = rawCode.trim();
  if (!trimmed) return null;

  try {
    if (trimmed.startsWith(TOKEN_PREFIX)) {
      const encoded = trimmed.slice(TOKEN_PREFIX.length).trim();
      const parsed = JSON.parse(decodeUtf8Base64(encoded)) as ConnectionTokenPayload;
      if (parsed && (parsed.ip || parsed.hostName) && parsed.shareName) {
        const ip = String(parsed.ip || parsed.hostName).trim();
        const hostName = String(parsed.hostName || parsed.ip).trim();
        const shareName = String(parsed.shareName).trim();
        if (validateTargetHost(ip) || validateShareName(shareName)) {
          return null;
        }
        const rawScope = parsed.accessScope;
        const accessScope: ShareAccessScope | undefined =
          rawScope === 'single_peer' || rawScope === 'multi_peer' || rawScope === 'standard'
            ? rawScope
            : undefined;
        const intendedClientHost =
          typeof parsed.intendedClientHost === 'string' && parsed.intendedClientHost.trim()
            ? parsed.intendedClientHost.trim()
            : undefined;
        return {
          v: parsed.v || 1,
          hostName,
          ip,
          shareName,
          authMode: parsed.authMode === 'account' ? 'account' : 'guest',
          username: parsed.username ? String(parsed.username) : '',
          password: parsed.password ? String(parsed.password) : '',
          createdAt: parsed.createdAt || new Date().toISOString(),
          ...(accessScope ? { accessScope } : {}),
          ...(typeof parsed.strictSingleUser === 'boolean' ? { strictSingleUser: parsed.strictSingleUser } : {}),
          ...(intendedClientHost ? { intendedClientHost } : {}),
        };
      }
    }

    // Support direct UNC paths like \\192.168.0.10\AhBiShared or \\192.168.0.10\AhBiShared\
    const cleanUnc = trimmed.replace(/[\\/]+$/, '');
    const uncMatch = cleanUnc.match(/^\\\\([^\\]+)\\([^\\]+)$/);
    if (uncMatch) {
      const hostVal = uncMatch[1].trim();
      const shareVal = uncMatch[2].trim();
      if (validateTargetHost(hostVal) || validateShareName(shareVal)) {
        return null;
      }
      return {
        v: 1,
        hostName: hostVal,
        ip: hostVal,
        shareName: shareVal,
        authMode: 'guest',
        createdAt: new Date().toISOString(),
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function generateSecureSharePassword(length = 12): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#%&';
  const buf = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < length; i++) buf[i] = Math.floor(Math.random() * 0xffffffff);
  }
  let result = '';
  for (let i = 0; i < length; i++) {
    result += charset.charAt(buf[i] % charset.length);
  }
  return result;
}

export function generateUniquePeerUsername(seed?: string, existingUsernames: string[] = []): string {
  const existingSet = new Set(existingUsernames.map((u) => String(u || '').trim().toLowerCase()).filter(Boolean));
  const cleanSeed = String(seed || '')
    .replace(/[^A-Za-z0-9_]/g, '')
    .slice(0, 6);
  const tag = cleanSeed || 'Peer';
  const alphaNum = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  for (let attempt = 0; attempt < 32; attempt += 1) {
    const buf = new Uint32Array(4);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(buf);
    } else {
      for (let i = 0; i < 4; i++) buf[i] = Math.floor(Math.random() * 0xffffffff);
    }
    let rand4 = '';
    for (let i = 0; i < 4; i++) {
      rand4 += alphaNum.charAt(buf[i] % alphaNum.length);
    }
    const candidate = `ABPeer_${tag}_${rand4}`.slice(0, 20);
    if (!existingSet.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `ABPeer_${Date.now().toString(36).slice(-8).toUpperCase()}`.slice(0, 20);
}

export interface ResolvedClientCredentials {
  authMode: 'guest' | 'account';
  username: string;
  password: string;
  connectionCode?: string;
  source: 'location_target' | 'portable_share' | 'location_share' | 'active_share' | 'location_preset';
  decryptionFailed?: boolean;
  intendedClientHost?: string;
}

export function resolveClientAccountCredentials(params: {
  targetHost?: string;
  hostCandidates?: string[];
  shareName?: string;
  currentHostName?: string;
  preferredUsername?: string;
  requireAccountOnly?: boolean;
  savedLocationTargets?: Array<{
    targetHost: string;
    shareName: string;
    authMode: 'guest' | 'account';
    username?: string;
    password?: string;
  }>;
  locationSavedShares?: Array<{
    sourceHostName?: string;
    sourceIp?: string;
    shareName: string;
    authMode: 'guest' | 'account';
    username?: string;
    password?: string;
    connectionCode?: string;
    decryptionFailed?: boolean;
    intendedClientHost?: string;
    allowedPeers?: PeerAccountGrant[];
  }>;
  locationHostPreset?: {
    shareName?: string;
    authMode: 'guest' | 'account';
    username?: string;
    password?: string;
    intendedClientHost?: string;
    allowedPeers?: PeerAccountGrant[];
  } | null;
  portableShares?: Array<{
    sourceHostName?: string;
    sourceIp?: string;
    shareName: string;
    authMode: 'guest' | 'account';
    username?: string;
    password?: string;
    connectionCode?: string;
    decryptionFailed?: boolean;
    intendedClientHost?: string;
    allowedPeers?: PeerAccountGrant[];
  }>;
  activeShares?: Array<{
    sourceHostName?: string;
    sourceIp?: string;
    shareName: string;
    authMode: 'guest' | 'account';
    username?: string;
    restoredPassword?: string;
    connectionCode?: string;
    decryptionFailed?: boolean;
    intendedClientHost?: string;
    allowedPeers?: PeerAccountGrant[];
  }>;
}): ResolvedClientCredentials | null {
  const norm = (val?: string) => String(val || '').trim().toLowerCase();
  const hostSet = new Set(
    [params.targetHost, ...(params.hostCandidates || [])]
      .map((h) => norm(h))
      .filter(Boolean)
  );
  const targetShare = norm(params.shareName);
  const currentHostLower = norm(params.currentHostName);
  const preferredUserLower = norm(params.preferredUsername);
  const requireAccount = Boolean(params.requireAccountOnly);

  interface CandidateRecord extends ResolvedClientCredentials {
    hostKeys: string[];
    shareKey: string;
    priorityOrder: number;
  }

  const candidates: CandidateRecord[] = [];
  const collectHostKeys = (host?: string, ip?: string) =>
    [norm(host), norm(ip)].filter(Boolean);

  const pushShareWithPeers = (
    s: {
      sourceHostName?: string;
      sourceIp?: string;
      shareName: string;
      authMode: 'guest' | 'account';
      username?: string;
      password?: string;
      restoredPassword?: string;
      connectionCode?: string;
      decryptionFailed?: boolean;
      intendedClientHost?: string;
      allowedPeers?: PeerAccountGrant[];
    },
    source: CandidateRecord['source'],
    priorityOrder: number
  ) => {
    const authMode = s.authMode === 'account' ? 'account' : 'guest';
    const baseDecoded = s.connectionCode ? decodeConnectionCode(s.connectionCode) : null;
    if (authMode === 'account' && Array.isArray(s.allowedPeers) && s.allowedPeers.length > 0) {
      for (const peer of s.allowedPeers) {
        const peerDecoded = peer.connectionCode ? decodeConnectionCode(peer.connectionCode) : null;
        const password = String(peer.password || peerDecoded?.password || '');
        const username = String(peer.username || peerDecoded?.username || '').trim();
        const hostKeys = collectHostKeys(
          s.sourceHostName || peerDecoded?.hostName || baseDecoded?.hostName,
          s.sourceIp || peerDecoded?.ip || baseDecoded?.ip
        );
        candidates.push({
          authMode,
          username,
          password,
          connectionCode: peer.connectionCode || s.connectionCode,
          source,
          decryptionFailed: peer.decryptionFailed ?? s.decryptionFailed,
          intendedClientHost: peer.intendedClientHost || peerDecoded?.intendedClientHost || s.intendedClientHost,
          hostKeys,
          shareKey: norm(s.shareName),
          priorityOrder,
        });
      }
    }
    const password = authMode === 'account' ? s.password || s.restoredPassword || baseDecoded?.password || '' : '';
    const username = authMode === 'account' ? String(s.username || baseDecoded?.username || '').trim() : '';
    candidates.push({
      authMode,
      username,
      password,
      connectionCode: s.connectionCode,
      source,
      decryptionFailed: s.decryptionFailed,
      intendedClientHost: s.intendedClientHost || baseDecoded?.intendedClientHost,
      hostKeys: collectHostKeys(s.sourceHostName || baseDecoded?.hostName, s.sourceIp || baseDecoded?.ip),
      shareKey: norm(s.shareName),
      priorityOrder,
    });
  };

  for (const t of params.savedLocationTargets || []) {
    const authMode = t.authMode === 'account' ? 'account' : 'guest';
    candidates.push({
      authMode,
      username: authMode === 'account' ? String(t.username || '').trim() : '',
      password: authMode === 'account' ? String(t.password || '') : '',
      source: 'location_target',
      hostKeys: collectHostKeys(t.targetHost),
      shareKey: norm(t.shareName),
      priorityOrder: 1,
    });
  }

  for (const s of params.portableShares || []) {
    pushShareWithPeers(s, 'portable_share', 2);
  }

  for (const s of params.locationSavedShares || []) {
    pushShareWithPeers(s, 'location_share', 3);
  }

  for (const s of params.activeShares || []) {
    pushShareWithPeers(s, 'active_share', 4);
  }

  if (params.locationHostPreset) {
    const hp = params.locationHostPreset;
    const authMode = hp.authMode === 'account' ? 'account' : 'guest';
    if (authMode === 'account' && Array.isArray(hp.allowedPeers) && hp.allowedPeers.length > 0) {
      for (const peer of hp.allowedPeers) {
        candidates.push({
          authMode,
          username: String(peer.username || '').trim(),
          password: String(peer.password || ''),
          connectionCode: peer.connectionCode,
          source: 'location_preset',
          intendedClientHost: peer.intendedClientHost || hp.intendedClientHost,
          hostKeys: [],
          shareKey: norm(hp.shareName),
          priorityOrder: 5,
        });
      }
    }
    candidates.push({
      authMode,
      username: authMode === 'account' ? String(hp.username || '').trim() : '',
      password: authMode === 'account' ? String(hp.password || '') : '',
      source: 'location_preset',
      intendedClientHost: hp.intendedClientHost,
      hostKeys: [],
      shareKey: norm(hp.shareName),
      priorityOrder: 5,
    });
  }

  const accountFiltered = requireAccount ? candidates.filter((c) => c.authMode === 'account') : candidates;
  const filtered = preferredUserLower
    ? accountFiltered.filter((c) => norm(c.username) === preferredUserLower)
    : accountFiltered;
  if (filtered.length === 0) return null;

  const hasHostMatch = (c: CandidateRecord) => c.hostKeys.some((hk) => hostSet.has(hk));
  const sortBest = (list: CandidateRecord[]) =>
    [...list].sort((a, b) => {
      if (currentHostLower) {
        const aIntended = norm(a.intendedClientHost) === currentHostLower ? 1 : 0;
        const bIntended = norm(b.intendedClientHost) === currentHostLower ? 1 : 0;
        if (aIntended !== bIntended) return bIntended - aIntended;
      }
      const aPwd = a.password ? 1 : 0;
      const bPwd = b.password ? 1 : 0;
      if (aPwd !== bPwd) return bPwd - aPwd;
      const aUser = a.username ? 1 : 0;
      const bUser = b.username ? 1 : 0;
      if (aUser !== bUser) return bUser - aUser;
      return a.priorityOrder - b.priorityOrder;
    });

  // 1. Exact host + shareName match
  if (hostSet.size > 0 && targetShare) {
    const exactBoth = filtered.filter((c) => hasHostMatch(c) && c.shareKey === targetShare);
    if (exactBoth.length > 0) return sortBest(exactBoth)[0];
  }

  // When switching explicitly to account mode (requireAccount = true), allow safe fallback matching
  if (requireAccount) {
    // 2. Host matches any account entry
    if (hostSet.size > 0) {
      const hostOnly = filtered.filter((c) => hasHostMatch(c));
      if (hostOnly.length > 0) return sortBest(hostOnly)[0];
    }

    // 3. Exact shareName matches account entry
    if (targetShare) {
      const shareOnly = filtered.filter((c) => c.shareKey === targetShare);
      if (shareOnly.length > 0) return sortBest(shareOnly)[0];
    }

    // 4. Unambiguous single unique account credential with password
    const withPwd = sortBest(filtered.filter((c) => Boolean(c.password)));
    if (withPwd.length > 0) {
      const distinctCreds = new Set(withPwd.map((c) => `${c.username}\0${c.password}`));
      if (distinctCreds.size === 1) {
        return withPwd[0];
      }
    }
  }

  return null;
}

export function resolveActiveShareUncPath(
  share: Pick<ActiveShare, 'uncPath' | 'shareName' | 'sourceIp' | 'sourceHostName'>,
  fallbackHost?: string
): string {
  const rawUnc = String(share.uncPath || '')
    .trim()
    .replace(/\//g, '\\')
    .replace(/^(\\\\[^\\/:*?"<>|\s]+\\[^\\/:*?"<>|]+)\\+$/, '$1');
  if (/^\\\\[^\\/:*?"<>|\s]+\\[^\\/:*?"<>|]+(?:\\.*)?$/.test(rawUnc)) {
    return rawUnc;
  }
  const host = String(share.sourceIp || share.sourceHostName || fallbackHost || '').trim();
  const name = String(share.shareName || '').trim();
  if (host && name && !validateTargetHost(host) && !validateShareName(name)) {
    return `\\\\${host}\\${name}`;
  }
  return '';
}

