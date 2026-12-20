export const IPV4_FULL_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
export const IPV4_PREFIX_RE = /^(\d{1,3}\.\d{1,3}\.\d{1,3})(?:\.\d{0,3})?$/;
export const IPV4_TRAILING_DOT_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.$/;

export interface SubnetPeerLike {
  ipAddress?: string;
}

export function extractSubnetPrefix(
  subnetPrefix?: string,
  peersOrIps: Array<SubnetPeerLike | string> = []
): string {
  const raw = String(subnetPrefix || '').trim().replace(/\.+$/, '');
  const direct = raw.match(IPV4_PREFIX_RE);
  if (direct) return direct[1];
  for (const entry of peersOrIps) {
    const ip = typeof entry === 'string' ? entry.trim() : String(entry?.ipAddress || '').trim();
    const m = ip.match(IPV4_PREFIX_RE);
    if (m) return m[1];
  }
  return '';
}

export function isIpv4OnSubnet(value: string, prefix: string): boolean {
  const clean = String(value || '').trim();
  if (!prefix || !IPV4_FULL_RE.test(clean)) return false;
  return clean.startsWith(`${prefix}.`);
}

export function isIncompleteIpv4Prefix(value: string): boolean {
  return IPV4_TRAILING_DOT_RE.test(String(value || '').trim());
}

export function formatSubnetExampleIp(subnetPrefix?: string, lastOctet = 10): string {
  const prefix = extractSubnetPrefix(subnetPrefix);
  const safeOctet = Math.max(1, Math.min(254, Math.round(lastOctet)));
  return prefix ? `${prefix}.${safeOctet}` : `192.168.0.${safeOctet}`;
}

export function resolveSubnetDefaultHost(
  defaultHost: string,
  peers: SubnetPeerLike[] = [],
  subnetPrefix?: string,
  options?: { fallbackToPrefixDot?: boolean }
): string {
  const fallbackToPrefixDot = options?.fallbackToPrefixDot !== false;
  const cleanDefault = String(defaultHost || '').trim();
  const prefix = extractSubnetPrefix(subnetPrefix, peers);

  if (cleanDefault) {
    if (!IPV4_FULL_RE.test(cleanDefault)) {
      return cleanDefault;
    }
    if (!prefix || isIpv4OnSubnet(cleanDefault, prefix)) {
      return cleanDefault;
    }
  }

  if (prefix) {
    const sameSubnetPeer = peers.find((p) => isIpv4OnSubnet(String(p.ipAddress || ''), prefix));
    if (sameSubnetPeer?.ipAddress) {
      return sameSubnetPeer.ipAddress.trim();
    }
    return fallbackToPrefixDot ? `${prefix}.` : cleanDefault;
  }

  const firstPeerIp = String(peers[0]?.ipAddress || '').trim();
  return firstPeerIp || cleanDefault;
}
