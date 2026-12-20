import { PrinterActionResult, SharedPrinterInfo } from '@/types/share';
import {
  buildConnectSharedPrinterScript,
  buildDeleteTempCmdkeyScript,
  buildListLocalPrintersScript,
  buildListRemotePrintersScript,
  buildOsCompatibilityPatchScript,
  buildRegisterTempCmdkeyScript,
  buildSetNetworkProfileScript,
  buildSetPrinterSharingScript,
  buildTcp445ProbeScript,
} from '@/services/powershellEngine';
import { tx } from '@/i18n/localeState';

function parseLastJson<T>(raw: string): T | null {
  const txt = String(raw || '').trim();
  if (!txt) return null;
  try {
    return JSON.parse(txt) as T;
  } catch {}
  const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        return JSON.parse(line) as T;
      } catch {}
    }
  }
  const lastBrace = txt.lastIndexOf('{');
  if (lastBrace >= 0) {
    try {
      return JSON.parse(txt.slice(lastBrace)) as T;
    } catch {}
  }
  return null;
}

function hasNativeRunner(): boolean {
  return typeof window !== 'undefined' && typeof window.ahbiShareElectron?.runPowerShell === 'function';
}

const SIM_LOCAL_PRINTERS_KEY = 'ahbishare_sim_local_printers_v2';

const DEFAULT_SIM_PRINTERS: SharedPrinterInfo[] = [
  {
    name: 'HP LaserJet Pro M404dn',
    shareName: 'Office_HP_M404',
    isShared: true,
    isDefault: true,
    portName: 'USB001',
    driverName: 'HP LaserJet Pro M404-M405 PCL-6',
    status: 'Normal',
    isNetworkConnection: false,
  },
  {
    name: 'Samsung SL-M2070 Series',
    shareName: 'Samsung_M2070',
    isShared: false,
    isDefault: false,
    portName: 'USB002',
    driverName: 'Samsung Universal Print Driver 3',
    status: 'Normal',
    isNetworkConnection: false,
  },
  {
    name: 'Canon MF654Cdw (WSD)',
    shareName: '',
    isShared: false,
    isDefault: false,
    portName: 'WSD-a4f19c20-8e3b-4c11-9d2a-112233445566',
    driverName: 'Microsoft IPP Class Driver',
    status: 'Normal',
    isNetworkConnection: false,
  },
  {
    name: 'Brother HL-L2375DW (IP)',
    shareName: '',
    isShared: false,
    isDefault: false,
    portName: 'IP_192.168.0.170',
    driverName: 'Brother Laser Type1 Class Driver',
    status: 'Normal',
    isNetworkConnection: false,
  },
  {
    name: 'Microsoft Print to PDF',
    shareName: '',
    isShared: false,
    isDefault: false,
    portName: 'PORTPROMPT:',
    driverName: 'Microsoft Print To PDF',
    status: 'Normal',
    isNetworkConnection: false,
  },
];

function readSimPrinters(): SharedPrinterInfo[] {
  try {
    const raw = window.localStorage.getItem(SIM_LOCAL_PRINTERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return DEFAULT_SIM_PRINTERS.map((p) => ({ ...p }));
}

function writeSimPrinters(list: SharedPrinterInfo[]): void {
  try {
    window.localStorage.setItem(SIM_LOCAL_PRINTERS_KEY, JSON.stringify(list));
  } catch {}
}

export async function listLocalPrinters(): Promise<{
  success: boolean;
  spoolerRunning: boolean;
  printers: SharedPrinterInfo[];
  error?: string;
}> {
  if (hasNativeRunner()) {
    const res = await window.ahbiShareElectron!.runPowerShell(buildListLocalPrintersScript());
    if (res.success && res.output) {
      const parsed = parseLastJson<{
        success?: boolean;
        spoolerRunning?: boolean;
        printers?: SharedPrinterInfo[];
      }>(res.output);
      if (parsed && Array.isArray(parsed.printers)) {
        return {
          success: true,
          spoolerRunning: Boolean(parsed.spoolerRunning),
          printers: parsed.printers,
        };
      }
    }
    return {
      success: false,
      spoolerRunning: false,
      printers: [],
      error: res.error || tx('로컬 프린터 목록을 불러오지 못했습니다.', 'Failed to list local printers.'),
    };
  }

  await new Promise((r) => setTimeout(r, 150));
  return {
    success: true,
    spoolerRunning: true,
    printers: readSimPrinters(),
  };
}

export async function listRemotePrinters(targetHost: string): Promise<{
  success: boolean;
  targetHost: string;
  printers: SharedPrinterInfo[];
  error?: string;
}> {
  const cleanHost = String(targetHost || '').trim().replace(/^[\\/]+|[\\/]+$/g, '');
  if (!cleanHost) {
    return {
      success: false,
      targetHost: '',
      printers: [],
      error: tx('대상 PC IP 또는 호스트명을 입력하세요.', 'Enter a target PC IP or hostname.'),
    };
  }

  if (hasNativeRunner()) {
    const res = await window.ahbiShareElectron!.runPowerShell(buildListRemotePrintersScript(cleanHost));
    if (res.output) {
      const parsed = parseLastJson<{
        success?: boolean;
        printers?: SharedPrinterInfo[];
        error?: string;
      }>(res.output);
      if (parsed) {
        return {
          success: Boolean(parsed.success),
          targetHost: cleanHost,
          printers: Array.isArray(parsed.printers) ? parsed.printers : [],
          error: parsed.error || undefined,
        };
      }
    }
    return {
      success: false,
      targetHost: cleanHost,
      printers: [],
      error: res.error || tx('원격 공유 프린터 목록을 조회하지 못했습니다.', 'Failed to query remote shared printers.'),
    };
  }

  await new Promise((r) => setTimeout(r, 250));
  return {
    success: true,
    targetHost: cleanHost,
    printers: [
      {
        name: `\\\\${cleanHost}\\Office_HP_M404`,
        shareName: 'Office_HP_M404',
        isShared: true,
        isDefault: false,
        uncPath: `\\\\${cleanHost}\\Office_HP_M404`,
        driverName: 'HP LaserJet Pro M404-M405 PCL-6',
        status: 'Available',
        isNetworkConnection: true,
      },
      {
        name: `\\\\${cleanHost}\\Canon_MF445dw`,
        shareName: 'Canon_MF445dw',
        isShared: true,
        isDefault: false,
        uncPath: `\\\\${cleanHost}\\Canon_MF445dw`,
        driverName: 'Canon Generic Plus UFR II',
        status: 'Available',
        isNetworkConnection: true,
      },
    ],
  };
}

export async function setPrinterSharing(
  printerName: string,
  shareName: string,
  enabled: boolean
): Promise<PrinterActionResult> {
  const cleanName = String(printerName || '').trim();
  const cleanShare = String(shareName || '').trim().replace(/[\\/:*?"<>|]/g, '_');
  if (!cleanName) {
    return {
      success: false,
      message: tx('프린터를 선택해 주세요.', 'Select a printer first.'),
    };
  }
  if (enabled && !cleanShare) {
    return {
      success: false,
      message: tx('공유 이름을 입력해 주세요.', 'Enter a share name.'),
    };
  }

  if (hasNativeRunner()) {
    const res = await window.ahbiShareElectron!.runPowerShell(
      buildSetPrinterSharingScript(cleanName, cleanShare, enabled)
    );
    if (res.output) {
      const parsed = parseLastJson<{
        success?: boolean;
        printerName?: string;
        shareName?: string;
        uncPath?: string;
        method?: string;
        error?: string;
      }>(res.output);
      if (parsed?.success) {
        return {
          success: true,
          printerName: parsed.printerName || cleanName,
          shareName: parsed.shareName || cleanShare,
          uncPath: parsed.uncPath || '',
          method: parsed.method,
          message: enabled
            ? tx(
                `프린터 '${cleanName}' 공유가 활성화되었습니다 (${parsed.uncPath || cleanShare}).`,
                `Sharing enabled for '${cleanName}' (${parsed.uncPath || cleanShare}).`
              )
            : tx(
                `프린터 '${cleanName}' 공유가 해제되었습니다.`,
                `Sharing disabled for '${cleanName}'.`
              ),
        };
      }
      return {
        success: false,
        printerName: cleanName,
        error: parsed?.error || res.error,
        message: parsed?.error || tx('프린터 공유 설정에 실패했습니다.', 'Failed to update printer sharing.'),
      };
    }
    return {
      success: false,
      printerName: cleanName,
      error: res.error,
      message: res.error || tx('프린터 공유 설정에 실패했습니다.', 'Failed to update printer sharing.'),
    };
  }

  await new Promise((r) => setTimeout(r, 200));
  const current = readSimPrinters();
  const next = current.map((p) =>
    p.name === cleanName ? { ...p, isShared: enabled, shareName: enabled ? cleanShare : p.shareName } : p
  );
  writeSimPrinters(next);
  return {
    success: true,
    printerName: cleanName,
    shareName: enabled ? cleanShare : '',
    uncPath: enabled ? `\\\\LOCAL-PC\\${cleanShare}` : '',
    method: 'WebPreview',
    message: enabled
      ? tx(
          `프린터 '${cleanName}' 공유가 활성화되었습니다 (시뮬레이션: \\\\LOCAL-PC\\${cleanShare}).`,
          `Sharing enabled for '${cleanName}' (Preview: \\\\LOCAL-PC\\${cleanShare}).`
        )
      : tx(
          `프린터 '${cleanName}' 공유가 해제되었습니다.`,
          `Sharing disabled for '${cleanName}'.`
        ),
  };
}

export async function connectSharedPrinter(
  uncPath: string,
  setDefault = false
): Promise<PrinterActionResult> {
  const cleanUnc = String(uncPath || '').trim().replace(/\//g, '\\');
  if (!/^\\\\[^\\]+\\.+$/.test(cleanUnc)) {
    return {
      success: false,
      uncPath: cleanUnc,
      message: tx(
        '올바른 공유 프린터 경로(\\\\IP또는PC명\\공유프린터명)를 입력하세요.',
        'Enter a valid shared printer path (\\\\HOST\\PrinterShare).'
      ),
    };
  }

  if (hasNativeRunner()) {
    const res = await window.ahbiShareElectron!.runPowerShell(
      buildConnectSharedPrinterScript(cleanUnc, setDefault)
    );
    if (res.output) {
      const parsed = parseLastJson<{
        success?: boolean;
        uncPath?: string;
        method?: string;
        error?: string;
      }>(res.output);
      if (parsed?.success) {
        return {
          success: true,
          uncPath: parsed.uncPath || cleanUnc,
          method: parsed.method,
          message: tx(
            `공유 프린터 '${cleanUnc}' 연결이 완료되었습니다${setDefault ? ' (기본 프린터 지정됨)' : ''}.`,
            `Connected shared printer '${cleanUnc}'${setDefault ? ' (set as default)' : ''}.`
          ),
        };
      }
      return {
        success: false,
        uncPath: cleanUnc,
        error: parsed?.error || res.error,
        message: parsed?.error || tx('공유 프린터 연결에 실패했습니다.', 'Failed to connect shared printer.'),
      };
    }
    return {
      success: false,
      uncPath: cleanUnc,
      error: res.error,
      message: res.error || tx('공유 프린터 연결에 실패했습니다.', 'Failed to connect shared printer.'),
    };
  }

  await new Promise((r) => setTimeout(r, 300));
  const current = readSimPrinters();
  if (!current.some((p) => p.name.toLowerCase() === cleanUnc.toLowerCase())) {
    current.push({
      name: cleanUnc,
      shareName: cleanUnc.split('\\').pop() || 'Printer',
      isShared: false,
      isDefault: setDefault,
      portName: cleanUnc,
      driverName: 'Point and Print Network Driver',
      status: 'Normal',
      uncPath: cleanUnc,
      isNetworkConnection: true,
    });
  }
  const updated = setDefault
    ? current.map((p) => ({ ...p, isDefault: p.name.toLowerCase() === cleanUnc.toLowerCase() }))
    : current;
  writeSimPrinters(updated);
  return {
    success: true,
    uncPath: cleanUnc,
    method: 'WebPreview',
    message: tx(
      `공유 프린터 '${cleanUnc}' 연결이 완료되었습니다${setDefault ? ' (기본 프린터 지정됨)' : ''}.`,
      `Connected shared printer '${cleanUnc}'${setDefault ? ' (set as default)' : ''}.`
    ),
  };
}

export async function setNetworkProfile(category: 'Private' | 'Public'): Promise<{
  success: boolean;
  category: 'Private' | 'Public';
  message: string;
  error?: string;
}> {
  if (hasNativeRunner()) {
    const res = await window.ahbiShareElectron!.runPowerShell(buildSetNetworkProfileScript(category));
    if (res.output) {
      const parsed = parseLastJson<{ success?: boolean; category?: string; error?: string }>(res.output);
      if (parsed?.success) {
        return {
          success: true,
          category,
          message:
            category === 'Private'
              ? tx('네트워크 프로필을 [개인(Private)]으로 설정했습니다. 파일·프린터 공유 및 PC 탐색이 허용됩니다.', 'Network profile set to Private. File/printer sharing and discovery are now enabled.')
              : tx('네트워크 프로필을 [공용(Public)]으로 설정했습니다. 외부망 보안 차단이 유지됩니다.', 'Network profile set to Public. External network protection stays enabled.'),
        };
      }
      return {
        success: false,
        category,
        error: parsed?.error || res.error,
        message: parsed?.error || tx('네트워크 프로필 변경에 실패했습니다. 관리자 권한을 확인하세요.', 'Failed to change network profile. Check Administrator privileges.'),
      };
    }
    return {
      success: false,
      category,
      error: res.error,
      message: res.error || tx('네트워크 프로필 변경에 실패했습니다.', 'Failed to change network profile.'),
    };
  }

  await new Promise((r) => setTimeout(r, 150));
  return {
    success: true,
    category,
    message:
      category === 'Private'
        ? tx('네트워크 프로필을 [개인(Private)]으로 설정했습니다. (웹 프리뷰)', 'Network profile set to Private. (Preview)')
        : tx('네트워크 프로필을 [공용(Public)]으로 설정했습니다. (웹 프리뷰)', 'Network profile set to Public. (Preview)'),
  };
}

export async function registerTempCmdkeyCredential(params: {
  targetHost: string;
  username: string;
  password: string;
  hostAlias?: string;
}): Promise<{ success: boolean; error?: string }> {
  const cleanHost = String(params.targetHost || '').trim();
  const cleanUser = String(params.username || '').trim();
  const password = String(params.password || '');
  if (!cleanHost || !cleanUser || !password) {
    return { success: false, error: 'Missing credential fields' };
  }
  if (!hasNativeRunner()) {
    return { success: true };
  }
  const res = await window.ahbiShareElectron!.runPowerShell(
    buildRegisterTempCmdkeyScript({
      targetHost: cleanHost,
      username: cleanUser,
      password,
      hostAlias: params.hostAlias,
    })
  );
  if (res.output) {
    const parsed = parseLastJson<{ success?: boolean; error?: string }>(res.output);
    if (parsed) {
      return { success: Boolean(parsed.success), error: parsed.error || undefined };
    }
  }
  return { success: Boolean(res.success), error: res.error || undefined };
}

export async function deleteTempCmdkeyCredential(params: {
  targetHost: string;
  hostAlias?: string;
}): Promise<{ success: boolean; error?: string }> {
  const cleanHost = String(params.targetHost || '').trim();
  if (!cleanHost) return { success: true };
  if (!hasNativeRunner()) {
    return { success: true };
  }
  const res = await window.ahbiShareElectron!.runPowerShell(
    buildDeleteTempCmdkeyScript({
      targetHost: cleanHost,
      hostAlias: params.hostAlias,
    })
  );
  if (res.output) {
    const parsed = parseLastJson<{ success?: boolean; error?: string }>(res.output);
    if (parsed) {
      return { success: Boolean(parsed.success), error: parsed.error || undefined };
    }
  }
  return { success: Boolean(res.success), error: res.error || undefined };
}

export interface Port445ProbeResult {
  reachable: boolean;
  latencyMs: number | null;
  resolvedIp?: string;
  targetHost: string;
  checkedAt: string;
  error?: string;
  unsupportedInBrowser?: boolean;
}

export async function probeHostPort445(targetHost: string, timeoutMs = 1500): Promise<Port445ProbeResult> {
  const cleanHost = String(targetHost || '')
    .trim()
    .replace(/^[\\/]+|[\\/]+$/g, '')
    .split('\\')[0]
    .trim();
  const checkedAt = new Date().toLocaleTimeString();
  if (!cleanHost) {
    return {
      reachable: false,
      latencyMs: null,
      targetHost: '',
      checkedAt,
      error: tx('IP 또는 호스트명을 입력하세요.', 'Enter an IP or hostname.'),
    };
  }
  if (!hasNativeRunner()) {
    return {
      reachable: false,
      latencyMs: null,
      targetHost: cleanHost,
      checkedAt,
      unsupportedInBrowser: true,
      error: tx(
        '웹 미리보기에서는 TCP 445 직접 점검이 제한됩니다. Windows EXE에서 자동 측정됩니다.',
        'Direct TCP 445 probing is restricted in web preview. It runs automatically in the Windows EXE.'
      ),
    };
  }
  const res = await window.ahbiShareElectron!.runPowerShell(buildTcp445ProbeScript(cleanHost, timeoutMs));
  if (res.output) {
    const parsed = parseLastJson<{
      success?: boolean;
      reachable?: boolean;
      latencyMs?: number | null;
      resolvedIp?: string;
      error?: string;
    }>(res.output);
    if (parsed) {
      return {
        reachable: Boolean(parsed.reachable),
        latencyMs: typeof parsed.latencyMs === 'number' ? parsed.latencyMs : null,
        resolvedIp: parsed.resolvedIp || undefined,
        targetHost: cleanHost,
        checkedAt,
        error: parsed.reachable
          ? undefined
          : parsed.error === 'Timeout'
            ? tx('시간 초과 (방화벽 445 차단 또는 PC 전원·네트워크 확인)', 'Timed out (check firewall port 445 or host power)')
            : parsed.error === 'Refused'
              ? tx('연결 거부됨 (파일 및 프린터 공유·SMB 서비스 확인)', 'Connection refused (check SMB / file sharing service)')
              : parsed.error || tx('포트 445 응답 없음', 'Port 445 unreachable'),
      };
    }
  }
  return {
    reachable: false,
    latencyMs: null,
    targetHost: cleanHost,
    checkedAt,
    error: res.error || tx('포트 445 점검 실행 실패', 'Failed to run port 445 probe'),
  };
}

export const POINT_AND_PRINT_ERROR_RE =
  /0x0*11b|0x0*709|RpcAuthnLevelPrivacyEnabled|RpcUseNamedPipeProtocol|Point\s*(?:and|&)\s*Print|프린터\s*RPC|\b(?:1722|1801)\b|0000011b|00000709/i;

export function isPointAndPrintRpcError(message?: string): boolean {
  if (!message) return false;
  return POINT_AND_PRINT_ERROR_RE.test(String(message));
}

export async function applyPointAndPrintRpcFix(
  mode: 'compat' | 'default' = 'compat'
): Promise<{
  success: boolean;
  mode: 'compat' | 'default';
  actions: string[];
  spoolerRestartFailed: boolean;
  message: string;
  error?: string;
}> {
  const patchMode = mode === 'compat' ? 'rpc_printer_compat' : 'rpc_printer_default';
  if (hasNativeRunner()) {
    const res = await window.ahbiShareElectron!.runPowerShell(buildOsCompatibilityPatchScript(patchMode));
    if (res.output) {
      const parsed = parseLastJson<{
        appliedActions?: string[];
        restartedServices?: string[];
        spoolerRestartFailed?: boolean;
        error?: string;
      }>(res.output);
      if (parsed && Array.isArray(parsed.appliedActions)) {
        const spoolerFailed = Boolean(parsed.spoolerRestartFailed);
        return {
          success: true,
          mode,
          actions: parsed.appliedActions,
          spoolerRestartFailed: spoolerFailed,
          message:
            mode === 'compat'
              ? spoolerFailed
                ? tx(
                    '0x0000011b / 0x00000709 호환 정책을 적용했습니다. Spooler 재시작에 실패해 재부팅 후 프린터를 다시 연결하세요.',
                    'Applied 0x0000011b / 0x00000709 compatibility fix. Print Spooler restart failed; reboot before reconnecting.'
                  )
                : tx(
                    'Point and Print(0x0000011b / 0x00000709) 호환 패치 및 Spooler 재시작을 완료했습니다. 이제 프린터를 다시 연결하세요.',
                    'Applied Point and Print (0x0000011b / 0x00000709) fix and restarted Spooler. Retry connecting now.'
                  )
              : tx(
                  '프린터 RPC 및 Point and Print 기본 보안 정책을 복원했습니다.',
                  'Restored default printer RPC and Point and Print security policies.'
                ),
        };
      }
      if (parsed?.error) {
        return {
          success: false,
          mode,
          actions: [],
          spoolerRestartFailed: false,
          error: parsed.error,
          message: parsed.error,
        };
      }
    }
    return {
      success: false,
      mode,
      actions: [],
      spoolerRestartFailed: false,
      error: res.error,
      message:
        res.error ||
        tx(
          '프린터 RPC 정책 적용에 실패했습니다. 관리자 권한 실행 여부를 확인하세요.',
          'Failed to apply printer RPC policy. Confirm Administrator privileges.'
        ),
    };
  }

  await new Promise((r) => setTimeout(r, 250));
  return {
    success: true,
    mode,
    actions:
      mode === 'compat'
        ? [
            tx(
              'RpcAuthnLevelPrivacyEnabled=0 (0x0000011b 해결)',
              'RpcAuthnLevelPrivacyEnabled=0 (0x0000011b fix)'
            ),
            tx(
              'RpcUseNamedPipeProtocol=1, RpcProtocols=7 (0x00000709 해결)',
              'RpcUseNamedPipeProtocol=1, RpcProtocols=7 (0x00000709 fix)'
            ),
            tx('Print Spooler 서비스 재시작 (시뮬레이션)', 'Restarted Print Spooler (Preview)'),
          ]
        : [
            tx(
              'RpcAuthnLevelPrivacyEnabled=1 기본 보안 복원',
              'Restored RpcAuthnLevelPrivacyEnabled=1 default security'
            ),
            tx('Print Spooler 서비스 재시작 (시뮬레이션)', 'Restarted Print Spooler (Preview)'),
          ],
    spoolerRestartFailed: false,
    message:
      mode === 'compat'
        ? tx(
            'Point and Print(0x0000011b / 0x00000709) 호환 패치를 적용했습니다. (웹 프리뷰)',
            'Applied Point and Print (0x0000011b / 0x00000709) fix. (Preview)'
          )
        : tx(
            '프린터 RPC 기본 보안 정책을 복원했습니다. (웹 프리뷰)',
            'Restored default printer RPC security policy. (Preview)'
          ),
  };
}

