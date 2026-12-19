import { DiscoveredPeer } from '@/types/share';

export type PeerDeviceCategory = 'pc' | 'nas' | 'printer' | 'other';

export interface PeerCategorySelection {
  pc: boolean;
  nas: boolean;
  printer: boolean;
  other: boolean;
}

export interface ClassifiedPeerItem {
  peer: DiscoveredPeer;
  category: PeerDeviceCategory;
  deviceLabel: string;
}

export interface PeerCategoryCounts {
  all: number;
  pc: number;
  nas: number;
  printer: number;
  other: number;
}

export const PEER_CATEGORY_FILTER_KEY = 'ahbishare_peer_category_filter_v2';
export const LEGACY_PEER_FILTER_PC_ONLY_KEY = 'ahbishare_peer_pc_only_v1';
export const PEER_FILTER_SYNC_EVENT = 'ahbishare:peer-filter-changed';

export const DEFAULT_PEER_CATEGORY_SELECTION: PeerCategorySelection = {
  pc: true,
  nas: true,
  printer: false,
  other: false,
};

export const ALL_PEER_CATEGORY_SELECTION: PeerCategorySelection = {
  pc: true,
  nas: true,
  printer: true,
  other: true,
};

export const PC_DEVICE_NAME_RE =
  /(?:^|[-_.\s])(?:desktop|laptop|win\d+|probook|elitebook|thinkpad|ideapad|zenbook|vivobook|galaxybook|galaxy-book|optiplex|latitude|inspiron|vostro)(?:[-_.\s0-9]|$)|(?:^|[-_.\s])(pc|desktop|laptop|notebook|workstation)(?:[-_.\s0-9]|$)/i;

export const PRINTER_DEVICE_NAME_RE =
  /^npi[0-9a-f]{4,}$|(?:^|[-_.\s])(epson|canon|brother|xerox|ricoh|kyocera|konica|lexmark|sharp|oki|printer|mfp|mfc|laserjet|officejet|deskjet|pagewide|ecotank|imageclass|workforce|pixma)(?:[-_.\s0-9]|$)|(?:^|[-_.\s])(hp[-_.](?:m\d{3,4}|laser|officejet|deskjet|pagewide|envy-?prn|mfp|prn|print)|prn|print|mfp|scx|clx|sl-[cm])/i;

export const NAS_DEVICE_NAME_RE =
  /(?:^|[-_.\s])(synology|diskstation|rackstation|ds\d+|rs\d+|qnap|ts-\d+|truenas|freenas|asustor|terramaster|wdmycloud|mycloud|buffalo|linkstation|terastation|samba|nas|storage|fileserver|file-server)(?:[-_.\s0-9]|$)|(?:^|[-_])(nas|ds\d+|rs\d+)\b|^nas\d*$/i;

export const OTHER_APPLIANCE_NAME_RE =
  /(?:^|[-_.\s])(iptime|asus-?(?:router|ap)|rt-(?:ac|ax|be|n)\d*|ax\d+|netgear|tp-?link|archer|deco|mikrotik|unifi|ubnt|omada|openwrt|router|gateway|nvr|dvr|cctv|camera|bravia|webos|tizen|android|iphone|ipad)(?:[-_.\s0-9]|$)|(?:^|[-_])(router|ap|nvr)\b/i;

export function readPeerCategoryFilter(): PeerCategorySelection {
  try {
    const raw = window.localStorage.getItem(PEER_CATEGORY_FILTER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PeerCategorySelection>;
      const next: PeerCategorySelection = {
        pc: parsed.pc !== false,
        nas: parsed.nas !== false,
        printer: Boolean(parsed.printer),
        other: Boolean(parsed.other),
      };
      if (next.pc || next.nas || next.printer || next.other) {
        return next;
      }
      return { ...ALL_PEER_CATEGORY_SELECTION };
    }
    if (window.localStorage.getItem(LEGACY_PEER_FILTER_PC_ONLY_KEY) === 'false') {
      return { ...ALL_PEER_CATEGORY_SELECTION };
    }
  } catch {}
  return { ...DEFAULT_PEER_CATEGORY_SELECTION };
}

export function writePeerCategoryFilter(selection: PeerCategorySelection): void {
  try {
    window.localStorage.setItem(PEER_CATEGORY_FILTER_KEY, JSON.stringify(selection));
  } catch {}
}

export function broadcastPeerCategoryFilter(selection: PeerCategorySelection): void {
  try {
    window.dispatchEvent(new CustomEvent<PeerCategorySelection>(PEER_FILTER_SYNC_EVENT, { detail: selection }));
  } catch {}
}

export function isAllPeerCategoriesSelected(selection: PeerCategorySelection): boolean {
  return selection.pc && selection.nas && selection.printer && selection.other;
}

export function countActivePeerCategories(selection: PeerCategorySelection): number {
  return (selection.pc ? 1 : 0) + (selection.nas ? 1 : 0) + (selection.printer ? 1 : 0) + (selection.other ? 1 : 0);
}

export function togglePeerCategorySelection(
  current: PeerCategorySelection,
  key: 'all' | PeerDeviceCategory
): PeerCategorySelection {
  if (key === 'all') {
    return { ...ALL_PEER_CATEGORY_SELECTION };
  }
  const next: PeerCategorySelection = { ...current, [key]: !current[key] };
  if (!next.pc && !next.nas && !next.printer && !next.other) {
    return { ...ALL_PEER_CATEGORY_SELECTION };
  }
  return next;
}

export function classifyPeerDevices(
  peers: DiscoveredPeer[],
  knownAppHosts: Set<string>,
  tx: (ko: string, en: string) => string
): ClassifiedPeerItem[] {
  return peers.map((peer) => {
    const hostNameClean = String(peer.hostName || '').trim();
    const ipClean = String(peer.ipAddress || '').trim();
    const hostLower = hostNameClean.toLowerCase();
    const ipLower = ipClean.toLowerCase();
    const isKnownAppHost = knownAppHosts.has(ipLower) || (hostLower ? knownAppHosts.has(hostLower) : false);

    let category: PeerDeviceCategory = 'pc';
    let deviceLabel = tx('컴퓨터', 'PC');

    if (PRINTER_DEVICE_NAME_RE.test(hostNameClean)) {
      category = 'printer';
      deviceLabel = tx('프린터', 'Printer');
    } else if (NAS_DEVICE_NAME_RE.test(hostNameClean) && !PC_DEVICE_NAME_RE.test(hostNameClean)) {
      category = 'nas';
      deviceLabel = tx('NAS', 'NAS');
    } else if (OTHER_APPLIANCE_NAME_RE.test(hostNameClean) && !PC_DEVICE_NAME_RE.test(hostNameClean)) {
      category = 'other';
      deviceLabel = tx('기타 장비', 'Other');
    } else if (PC_DEVICE_NAME_RE.test(hostNameClean) || isKnownAppHost || (hostLower && hostLower !== ipLower)) {
      category = 'pc';
      deviceLabel = tx('컴퓨터', 'PC');
    } else if (
      peer.availableShares.length > 0 ||
      peer.authModeHint === 'account' ||
      peer.authModeHint === 'guest'
    ) {
      category = 'pc';
      deviceLabel = tx('컴퓨터(이름 미확인)', 'PC (No DNS)');
    } else {
      category = 'other';
      deviceLabel = tx('기타 장비', 'Other');
    }

    return { peer, category, deviceLabel };
  });
}

export function getPeerCategoryCounts(items: ClassifiedPeerItem[]): PeerCategoryCounts {
  const counts: PeerCategoryCounts = { all: items.length, pc: 0, nas: 0, printer: 0, other: 0 };
  for (const item of items) {
    counts[item.category] += 1;
  }
  return counts;
}

export function filterClassifiedPeers(
  items: ClassifiedPeerItem[],
  selection: PeerCategorySelection
): ClassifiedPeerItem[] {
  return items.filter((item) => selection[item.category]);
}

export function getPeerBadgeClass(category: PeerDeviceCategory): string {
  if (category === 'nas') {
    return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  }
  if (category === 'printer') {
    return 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }
  if (category === 'other') {
    return 'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
  }
  return 'border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300';
}
