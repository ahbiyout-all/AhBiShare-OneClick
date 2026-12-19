import {
  ActiveShare,
  HealthCheckItem,
  HealthCheckReport,
  HealthCheckSeverity,
  LocalNetworkInfo,
  MountedDrive,
  OsNetworkPolicyStatus,
  SharedPrinterInfo,
} from '@/types/share';
import { tx } from '@/i18n/localeState';

export interface EvaluateHealthInput {
  netInfo: LocalNetworkInfo;
  shares: ActiveShare[];
  mounts: MountedDrive[];
  policyStatus: OsNetworkPolicyStatus | null;
  printers?: SharedPrinterInfo[];
  spoolerRunning?: boolean | null;
  nowMs?: number;
}

export function evaluateSiteHealth(input: EvaluateHealthInput): HealthCheckReport {
  const { netInfo, shares, mounts, policyStatus, printers = [], spoolerRunning = null } = input;
  const nowMs = input.nowMs ?? Date.now();
  const items: HealthCheckItem[] = [];
  let score = 100;

  // 1. Network & SMB service checks
  if (policyStatus) {
    if (!policyStatus.lanmanServerRunning) {
      score -= 22;
      items.push({
        id: 'svc-lanman-server',
        category: 'network',
        severity: 'critical',
        title: tx('SMB 파일 공유 서버(LanmanServer) 중지됨', 'SMB Server service (LanmanServer) stopped'),
        detail: tx('다른 PC가 이 PC의 공유폴더·프린터에 접속할 수 없습니다.', 'Other PCs cannot access shares or printers on this PC.'),
        recommendation: tx('SMB 진단에서 서비스를 시작하거나 정책 정렬을 실행하세요.', 'Start the service via Diagnostics or align OS policies.'),
        actionKey: 'open_diagnostics',
        actionLabel: tx('SMB 점검', 'Run Diagnostics'),
      });
    } else {
      items.push({
        id: 'svc-lanman-server',
        category: 'network',
        severity: 'healthy',
        title: tx('SMB 서버 서비스 정상 실행', 'SMB Server service running'),
        detail: `LanmanServer · LanmanWorkstation ${policyStatus.lanmanWorkstationRunning ? 'ON' : 'OFF'}`,
      });
    }

    if (policyStatus.networkProfile.toLowerCase().includes('public')) {
      score -= 14;
      items.push({
        id: 'net-profile-public',
        category: 'network',
        severity: 'warning',
        title: tx('네트워크 프로필이 "공용(Public)"으로 설정됨', 'Network profile is set to Public'),
        detail: tx('공용 네트워크에서는 방화벽이 파일·프린터 공유 탐색을 차단할 수 있습니다.', 'Public profile blocks file & printer sharing discovery.'),
        recommendation: tx('OS 호환성 매트릭스에서 개인(Private) 프로필 정책으로 정렬하세요.', 'Align to Private profile in OS Matrix.'),
        actionKey: 'open_matrix',
        actionLabel: tx('매트릭스 열기', 'Open Matrix'),
      });
    } else {
      items.push({
        id: 'net-profile-private',
        category: 'network',
        severity: 'healthy',
        title: tx('네트워크 프로필 정상', 'Network profile OK'),
        detail: policyStatus.networkProfile || 'Private',
      });
    }

    if (policyStatus.firewall445Allowed === false) {
      score -= 16;
      items.push({
        id: 'fw-445-blocked',
        category: 'network',
        severity: 'critical',
        title: tx('방화벽 포트 445 허용 규칙 미감지', 'Firewall port 445 allow rule missing'),
        detail: tx('외부 PC에서 공유폴더 및 공유 프린터 연결 시 시간 초과가 발생합니다.', 'Remote PCs will time out when connecting to shares/printers.'),
        recommendation: tx('SMB 정책 정렬 또는 공유 개설을 다시 실행해 방화벽 규칙을 등록하세요.', 'Run policy alignment or recreate the share to open port 445.'),
        actionKey: 'open_matrix',
        actionLabel: tx('정책 정렬', 'Align Policy'),
      });
    }

    if (policyStatus.pendingRebootFlag) {
      score -= 8;
      items.push({
        id: 'os-pending-reboot',
        category: 'network',
        severity: 'warning',
        title: tx('재부팅 대기 중인 정책 변경 있음', 'System reboot pending'),
        detail: tx('일부 SMB·게스트·RPC 정책 변경은 재부팅 후 완전히 적용됩니다.', 'Some SMB/Guest/RPC policy changes require a reboot to take effect.'),
        recommendation: tx('세팅 완료 후 PC를 한 번 재시작해 최종 점검하세요.', 'Reboot the PC after finishing setup and re-verify.'),
      });
    }
  } else {
    items.push({
      id: 'policy-not-inspected',
      category: 'network',
      severity: 'warning',
      title: tx('OS 정책 상태 미조회', 'OS policy status not inspected yet'),
      detail: tx('정확한 진단을 위해 [다시 점검] 또는 OS 호환성 매트릭스 조회가 필요합니다.', 'Re-run health check or inspect OS Matrix for full diagnostics.'),
      actionKey: 'open_matrix',
      actionLabel: tx('매트릭스 조회', 'Inspect Matrix'),
    });
    score -= 6;
  }

  // 2. Host active shares checks
  if (shares.length === 0) {
    items.push({
      id: 'shares-none',
      category: 'shares',
      severity: 'healthy',
      title: tx('활성 호스트 공유폴더 없음', 'No active host shares'),
      detail: tx('클라이언트 전용 PC이거나 아직 공유폴더를 개설하지 않았습니다.', 'Client-only PC or no folders shared yet.'),
      actionKey: 'open_host',
      actionLabel: tx('공유 개설', 'Host Share'),
    });
  } else {
    let expiringSoon = 0;
    let expiredCount = 0;
    for (const s of shares) {
      if (s.expiresAt) {
        const expMs = new Date(s.expiresAt).getTime();
        if (Number.isFinite(expMs)) {
          if (expMs <= nowMs) expiredCount++;
          else if (expMs - nowMs <= 15 * 60 * 1000) expiringSoon++;
        }
      }
    }
    if (expiredCount > 0) {
      score -= 12;
      items.push({
        id: 'shares-expired',
        category: 'shares',
        severity: 'warning',
        title: tx(`만료 시간이 지난 임시 공유 ${expiredCount}건`, `${expiredCount} temporary share(s) expired`),
        detail: tx('작업 종료 후 보안을 위해 만료된 공유 해제 및 원복을 권장합니다.', 'Revoke expired shares and consider rolling back relaxed policies.'),
        actionKey: 'open_host',
        actionLabel: tx('공유 관리', 'Manage Shares'),
      });
    } else if (expiringSoon > 0) {
      score -= 4;
      items.push({
        id: 'shares-expiring-soon',
        category: 'shares',
        severity: 'warning',
        title: tx(`15분 내 만료 예정 공유 ${expiringSoon}건`, `${expiringSoon} share(s) expiring within 15 min`),
        detail: tx('자동 해제 전 클라이언트 작업 파일 저장 여부를 확인하세요.', 'Confirm client work is saved before auto-revocation.'),
      });
    } else {
      items.push({
        id: 'shares-ok',
        category: 'shares',
        severity: 'healthy',
        title: tx(`호스트 공유폴더 ${shares.length}건 정상 등록`, `${shares.length} host share(s) active`),
        detail: shares.map((s) => `${s.shareName} (${s.authMode === 'guest' ? 'Guest' : 'Account'})`).join(', '),
      });
    }
  }

  // 3. Client mounted drives checks
  const disconnectedDrives = mounts.filter((m) => m.status === 'disconnected');
  const connectedDrives = mounts.filter((m) => m.status === 'connected');
  if (disconnectedDrives.length > 0) {
    score -= Math.min(24, disconnectedDrives.length * 10);
    items.push({
      id: 'drives-disconnected',
      category: 'drives',
      severity: 'critical',
      title: tx(`연결 끊긴 네트워크 드라이브 ${disconnectedDrives.length}개`, `${disconnectedDrives.length} disconnected network drive(s)`),
      detail: disconnectedDrives.map((d) => `${d.driveLetter} (${d.uncPath})`).join(', '),
      recommendation: tx('호스트 PC 전원·IP 변경 여부를 확인하고 원클릭 재연결을 실행하세요.', 'Verify host power/IP and trigger one-click reconnect.'),
      actionKey: 'reconnect_drives',
      actionLabel: tx('드라이브 복구', 'Recover Drives'),
    });
  } else if (connectedDrives.length > 0) {
    items.push({
      id: 'drives-connected',
      category: 'drives',
      severity: 'healthy',
      title: tx(`네트워크 드라이브 ${connectedDrives.length}개 정상 연결`, `${connectedDrives.length} network drive(s) connected`),
      detail: connectedDrives.map((d) => `${d.driveLetter} → ${d.uncPath}`).join(', '),
    });
  } else {
    items.push({
      id: 'drives-none',
      category: 'drives',
      severity: 'healthy',
      title: tx('연결된 네트워크 드라이브 없음', 'No mapped network drives'),
      detail: tx('필요 시 클라이언트 연결 또는 빠른 시작 마법사에서 연결하세요.', 'Connect via Client tab or Quick-Start Wizard if needed.'),
      actionKey: 'open_client',
      actionLabel: tx('드라이브 연결', 'Mount Drive'),
    });
  }

  // 4. Print Spooler & Shared Printers checks
  const effectiveSpooler = spoolerRunning !== null ? spoolerRunning : policyStatus?.printSpoolerRunning ?? null;
  if (effectiveSpooler === false) {
    score -= 10;
    items.push({
      id: 'print-spooler-stopped',
      category: 'printers',
      severity: 'warning',
      title: tx('인쇄 스풀러(Print Spooler) 서비스 중지됨', 'Print Spooler service stopped'),
      detail: tx('프린터 공유 및 네트워크 프린터 연결이 동작하지 않습니다.', 'Printer sharing and network printing require Spooler running.'),
      recommendation: tx('프린터 공유 도구에서 연결 시 자동 시작을 시도하거나 서비스 상태를 점검하세요.', 'Open Printer Sharing or check Windows Services.'),
      actionKey: 'open_printer',
      actionLabel: tx('프린터 공유', 'Printer Sharing'),
    });
  } else if (effectiveSpooler === true) {
    const sharedPrinters = printers.filter((p) => p.isShared || p.isNetworkConnection);
    items.push({
      id: 'print-spooler-ok',
      category: 'printers',
      severity: 'healthy',
      title: tx('인쇄 스풀러 정상 실행', 'Print Spooler running'),
      detail:
        sharedPrinters.length > 0
          ? tx(`공유/연결 프린터 ${sharedPrinters.length}대 감지됨`, `${sharedPrinters.length} shared/network printer(s) detected`)
          : tx('프린터 공유·원격 연결을 바로 사용할 수 있습니다.', 'Ready for printer sharing and one-click connection.'),
      actionKey: 'open_printer',
      actionLabel: tx('프린터 관리', 'Manage Printers'),
    });
  }

  if (netInfo.isElectron && !netInfo.isAdmin) {
    score -= 12;
    items.push({
      id: 'admin-missing',
      category: 'network',
      severity: 'warning',
      title: tx('표준 사용자 권한으로 실행 중', 'Running without Administrator privileges'),
      detail: tx('방화벽·레지스트리·공유 개설 변경 작업이 차단될 수 있습니다.', 'Firewall, registry, and share creation actions may fail.'),
    });
  }

  const boundedScore = Math.max(0, Math.min(100, score));
  const criticalCount = items.filter((i) => i.severity === 'critical').length;
  const warningCount = items.filter((i) => i.severity === 'warning').length;
  const healthyCount = items.filter((i) => i.severity === 'healthy').length;
  const overallStatus: HealthCheckSeverity =
    criticalCount > 0 ? 'critical' : warningCount > 0 ? 'warning' : 'healthy';

  return {
    overallStatus,
    score: boundedScore,
    healthyCount,
    warningCount,
    criticalCount,
    checkedAt: new Date(nowMs).toISOString(),
    items,
  };
}
