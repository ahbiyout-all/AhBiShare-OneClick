import {
  ActiveShare,
  HealthCheckReport,
  LocalNetworkInfo,
  MountedDrive,
  OsNetworkPolicyStatus,
  SharedPrinterInfo,
  SiteReportMetadata,
} from '@/types/share';
import { APP_VERSION } from '@/version';
import { getActiveLocale, tx } from '@/i18n/localeState';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function maskSensitiveReportText(raw: string): string {
  return String(raw || '')
    .replace(/ABSHARE:\/\/[A-Za-z0-9+/=_-]+/gi, 'ABSHARE://[REDACTED]')
    .replace(/(\/pass(?:word)?\s*[:=]\s*)("[^"]*"|\S+)/gi, '$1[REDACTED]')
    .replace(/(password|passwd|pwd|secret|token)(\s*[:=]\s*)("[^"]*"|\S+)/gi, '$1$2[REDACTED]');
}

export interface BuildSiteReportInput {
  meta: SiteReportMetadata;
  netInfo: LocalNetworkInfo;
  shares: ActiveShare[];
  mounts: MountedDrive[];
  policyStatus: OsNetworkPolicyStatus | null;
  healthReport: HealthCheckReport | null;
  printers: SharedPrinterInfo[];
}

export function buildSiteReportText(input: BuildSiteReportInput): string {
  const { meta, netInfo, shares, mounts, policyStatus, healthReport, printers } = input;
  const nowStr = new Date().toLocaleString(getActiveLocale() === 'en' ? 'en-US' : 'ko-KR');
  const lines: string[] = [];

  lines.push('================================================================');
  lines.push(`AhBi_Share_OneClick v${APP_VERSION} - ${tx('현장 구성·진단 요약 리포트', 'Site Setup & Diagnostics Report')}`);
  lines.push('================================================================');
  lines.push(`${tx('생성 일시', 'Generated At')}: ${nowStr}`);
  if (meta.siteName.trim()) lines.push(`${tx('현장 / 고객명', 'Site / Customer')}: ${maskSensitiveReportText(meta.siteName.trim())}`);
  if (meta.technicianName.trim()) lines.push(`${tx('담당 기사', 'Technician')}: ${maskSensitiveReportText(meta.technicianName.trim())}`);
  lines.push(`${tx('PC 이름 / IP', 'PC Name / IP')}: ${netInfo.hostname} / ${netInfo.primaryIp} (${netInfo.adapterName})`);
  lines.push(`${tx('OS 정보', 'OS Info')}: ${policyStatus?.osProductName || netInfo.osProductName || 'Windows'} ${policyStatus?.osDisplayVersion || netInfo.osDisplayVersion || ''} (Build ${policyStatus?.osBuild || netInfo.osBuild || '-'})`);
  lines.push(`${tx('보안 안내', 'Security Note')}: ${tx('비밀번호 및 ABSHARE:// 토큰은 리포트에 포함되지 않습니다.', 'Passwords and ABSHARE:// tokens are excluded/redacted.')}`);
  lines.push('');

  if (meta.includeHealthCheck && healthReport) {
    lines.push(`[1] ${tx('헬스체크 요약', 'Health Check Summary')}`);
    lines.push(`- ${tx('종합 점수', 'Score')}: ${healthReport.score}/100 (${healthReport.overallStatus.toUpperCase()})`);
    lines.push(`- ${tx('정상/주의/심각', 'Healthy/Warning/Critical')}: ${healthReport.healthyCount} / ${healthReport.warningCount} / ${healthReport.criticalCount}`);
    for (const item of healthReport.items) {
      lines.push(`  * [${item.severity.toUpperCase()}] ${maskSensitiveReportText(item.title)} - ${maskSensitiveReportText(item.detail)}`);
    }
    lines.push('');
  }

  lines.push(`[2] ${tx('호스트 공유폴더 목록', 'Active Host Shares')} (${shares.length})`);
  if (shares.length === 0) {
    lines.push(`- ${tx('개설된 공유폴더 없음', 'None')}`);
  } else {
    for (const s of shares) {
      lines.push(`- ${s.uncPath} | ${tx('권한', 'Perm')}: ${s.permission} | ${tx('인증', 'Auth')}: ${s.authMode}${s.username ? ` (${s.username})` : ''} | ${tx('경로', 'Path')}: ${s.folderPath}`);
    }
  }
  lines.push('');

  lines.push(`[3] ${tx('클라이언트 연결 드라이브', 'Mounted Network Drives')} (${mounts.length})`);
  if (mounts.length === 0) {
    lines.push(`- ${tx('연결된 드라이브 없음', 'None')}`);
  } else {
    for (const m of mounts) {
      lines.push(`- ${m.driveLetter} -> ${m.uncPath} | ${tx('상태', 'Status')}: ${m.status} | ${tx('인증', 'Auth')}: ${m.authMode}`);
    }
  }
  lines.push('');

  if (meta.includePrinters) {
    lines.push(`[4] ${tx('프린터 공유 및 연결 현황', 'Shared & Network Printers')} (${printers.length})`);
    if (printers.length === 0) {
      lines.push(`- ${tx('조회된 프린터 없음', 'No printers queried yet')}`);
    } else {
      for (const p of printers) {
        const flags = [
          p.isShared ? tx('공유중', 'Shared') : '',
          p.isNetworkConnection ? tx('네트워크 연결', 'Network') : '',
          p.isDefault ? tx('기본', 'Default') : '',
        ].filter(Boolean).join(', ');
        lines.push(`- ${p.name}${p.shareName ? ` (Share: ${p.shareName})` : ''}${flags ? ` [${flags}]` : ''}`);
      }
    }
    lines.push('');
  }

  if (meta.includePolicyDetails && policyStatus) {
    lines.push(`[5] ${tx('OS 네트워크/보안 정책 요약', 'OS Network & Security Policy')}`);
    lines.push(`- NetworkProfile: ${policyStatus.networkProfile}`);
    lines.push(`- SMBv1 Enabled: ${policyStatus.smb1Enabled ? 'Yes' : 'No'}`);
    lines.push(`- SMB Signing (Server/Client): ${policyStatus.smbServerSigningRequired ? 'Required' : 'Optional'} / ${policyStatus.smbClientSigningRequired ? 'Required' : 'Optional'}`);
    lines.push(`- Guest Auth (AllowInsecureGuestAuth): ${policyStatus.allowInsecureGuestAuth ? 'Allowed' : 'Blocked'}`);
    lines.push(`- LanmanServer: ${policyStatus.lanmanServerRunning ? 'Running' : 'Stopped'} | Print Spooler: ${policyStatus.printSpoolerRunning ? 'Running' : 'Stopped'}`);
    lines.push(`- Firewall 445 Allowed: ${policyStatus.firewall445Allowed === false ? 'No' : 'Yes'}`);
    lines.push(`- Pending Reboot: ${policyStatus.pendingRebootFlag ? 'Yes' : 'No'}`);
    lines.push('');
  }

  if (meta.memo.trim()) {
    lines.push(`[${tx('기사 메모 / 인수인계 사항', 'Technician Notes')}]`);
    lines.push(maskSensitiveReportText(meta.memo.trim()));
    lines.push('');
  }

  return lines.join('\n');
}

export function buildSiteReportHtml(input: BuildSiteReportInput): string {
  const { meta, netInfo, shares, mounts, policyStatus, healthReport, printers } = input;
  const nowStr = new Date().toLocaleString(getActiveLocale() === 'en' ? 'en-US' : 'ko-KR');
  const safeSite = escapeHtml(maskSensitiveReportText(meta.siteName.trim() || '-'));
  const safeTech = escapeHtml(maskSensitiveReportText(meta.technicianName.trim() || '-'));
  const safeMemo = escapeHtml(maskSensitiveReportText(meta.memo.trim()));
  const statusColor = (sev: string) =>
    sev === 'critical' ? '#b91c1c' : sev === 'warning' ? '#b45309' : '#047857';

  return `<!DOCTYPE html>
<html lang="${getActiveLocale()}">
<head>
  <meta charset="UTF-8" />
  <title>AhBi_Share_OneClick - ${escapeHtml(tx('현장 구성·진단 요약 리포트', 'Site Setup & Diagnostics Report'))}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Malgun Gothic", sans-serif; color: #0f172a; background: #ffffff; margin: 0; padding: 32px; line-height: 1.5; }
    .container { max-width: 900px; margin: 0 auto; }
    h1 { font-size: 22px; margin: 0 0 6px; color: #0f172a; }
    h2 { font-size: 15px; margin: 24px 0 10px; padding-bottom: 6px; border-bottom: 2px solid #e2e8f0; color: #1e293b; }
    .sub { font-size: 12px; color: #64748b; margin-bottom: 18px; }
    .meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 20px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; font-size: 13px; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; color: #fff; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 6px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; word-break: break-word; }
    th { background: #f1f5f9; font-weight: 700; color: #334155; }
    .notice { margin-top: 10px; font-size: 11.5px; color: #475569; background: #eff6ff; border: 1px solid #bfdbfe; padding: 8px 12px; border-radius: 6px; }
    .memo { white-space: pre-wrap; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; font-size: 13px; }
    .footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="container">
    <h1>AhBi_Share_OneClick v${escapeHtml(APP_VERSION)} · ${escapeHtml(tx('현장 구성·진단 요약 리포트', 'Site Setup & Diagnostics Report'))}</h1>
    <div class="sub">${escapeHtml(tx('생성 일시', 'Generated At'))}: ${escapeHtml(nowStr)}</div>

    <div class="meta-grid">
      <div><strong>${escapeHtml(tx('현장 / 고객명', 'Site / Customer'))}:</strong> ${safeSite}</div>
      <div><strong>${escapeHtml(tx('담당 기사', 'Technician'))}:</strong> ${safeTech}</div>
      <div><strong>${escapeHtml(tx('PC 이름 / IP', 'PC Name / IP'))}:</strong> ${escapeHtml(netInfo.hostname)} / ${escapeHtml(netInfo.primaryIp)}</div>
      <div><strong>${escapeHtml(tx('OS 버전', 'OS Version'))}:</strong> ${escapeHtml(policyStatus?.osProductName || netInfo.osProductName || 'Windows')} ${escapeHtml(policyStatus?.osDisplayVersion || netInfo.osDisplayVersion || '')} (Build ${escapeHtml(String(policyStatus?.osBuild || netInfo.osBuild || '-'))})</div>
    </div>

    <div class="notice">${escapeHtml(tx('보안 안내: 비밀번호 및 ABSHARE:// 원클릭 연결 토큰은 자동으로 제외·마스킹됩니다.', 'Security Note: Passwords and ABSHARE:// connection tokens are automatically excluded/redacted.'))}</div>

    ${meta.includeHealthCheck && healthReport ? `
    <h2>${escapeHtml(tx('1. 헬스체크 요약', '1. Health Check Summary'))} — ${healthReport.score}/100</h2>
    <table>
      <thead><tr><th>${escapeHtml(tx('상태', 'Status'))}</th><th>${escapeHtml(tx('항목', 'Check'))}</th><th>${escapeHtml(tx('상세', 'Detail'))}</th></tr></thead>
      <tbody>
        ${healthReport.items.map((item) => `
          <tr>
            <td><span class="badge" style="background:${statusColor(item.severity)}">${escapeHtml(item.severity.toUpperCase())}</span></td>
            <td>${escapeHtml(maskSensitiveReportText(item.title))}</td>
            <td>${escapeHtml(maskSensitiveReportText(item.detail))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>` : ''}

    <h2>${escapeHtml(tx('2. 호스트 공유폴더 목록', '2. Active Host Shares'))} (${shares.length})</h2>
    <table>
      <thead><tr><th>UNC</th><th>${escapeHtml(tx('경로', 'Folder Path'))}</th><th>${escapeHtml(tx('인증 / 권한', 'Auth / Permission'))}</th></tr></thead>
      <tbody>
        ${shares.length === 0
          ? `<tr><td colspan="3">${escapeHtml(tx('개설된 공유폴더 없음', 'None'))}</td></tr>`
          : shares.map((s) => `<tr><td>${escapeHtml(s.uncPath)}</td><td>${escapeHtml(s.folderPath)}</td><td>${escapeHtml(s.authMode)}${s.username ? ` (${escapeHtml(s.username)})` : ''} / ${escapeHtml(s.permission)}</td></tr>`).join('')}
      </tbody>
    </table>

    <h2>${escapeHtml(tx('3. 클라이언트 연결 드라이브', '3. Mounted Network Drives'))} (${mounts.length})</h2>
    <table>
      <thead><tr><th>${escapeHtml(tx('드라이브', 'Drive'))}</th><th>UNC</th><th>${escapeHtml(tx('상태 / 인증', 'Status / Auth'))}</th></tr></thead>
      <tbody>
        ${mounts.length === 0
          ? `<tr><td colspan="3">${escapeHtml(tx('연결된 드라이브 없음', 'None'))}</td></tr>`
          : mounts.map((m) => `<tr><td>${escapeHtml(m.driveLetter)}</td><td>${escapeHtml(m.uncPath)}</td><td>${escapeHtml(m.status)} / ${escapeHtml(m.authMode)}</td></tr>`).join('')}
      </tbody>
    </table>

    ${meta.includePrinters ? `
    <h2>${escapeHtml(tx('4. 공유 및 네트워크 프린터', '4. Shared & Network Printers'))} (${printers.length})</h2>
    <table>
      <thead><tr><th>${escapeHtml(tx('프린터', 'Printer'))}</th><th>${escapeHtml(tx('공유 이름', 'Share Name'))}</th><th>${escapeHtml(tx('상태', 'Flags'))}</th></tr></thead>
      <tbody>
        ${printers.length === 0
          ? `<tr><td colspan="3">${escapeHtml(tx('조회된 프린터 없음', 'No printers queried yet'))}</td></tr>`
          : printers.map((p) => {
              const flags = [
                p.isShared ? tx('공유중', 'Shared') : '',
                p.isNetworkConnection ? tx('네트워크', 'Network') : '',
                p.isDefault ? tx('기본', 'Default') : '',
              ].filter(Boolean).join(', ') || '-';
              return `<tr><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.shareName || '-')}</td><td>${escapeHtml(flags)}</td></tr>`;
            }).join('')}
      </tbody>
    </table>` : ''}

    ${meta.includePolicyDetails && policyStatus ? `
    <h2>${escapeHtml(tx('5. OS 네트워크·보안 정책 요약', '5. OS Network & Security Policy'))}</h2>
    <table>
      <tbody>
        <tr><th>NetworkProfile</th><td>${escapeHtml(policyStatus.networkProfile)}</td><th>SMBv1</th><td>${policyStatus.smb1Enabled ? 'Enabled' : 'Disabled'}</td></tr>
        <tr><th>Server / Client Signing</th><td>${policyStatus.smbServerSigningRequired ? 'Required' : 'Optional'} / ${policyStatus.smbClientSigningRequired ? 'Required' : 'Optional'}</td><th>Insecure Guest Auth</th><td>${policyStatus.allowInsecureGuestAuth ? 'Allowed' : 'Blocked'}</td></tr>
        <tr><th>LanmanServer / Spooler</th><td>${policyStatus.lanmanServerRunning ? 'Running' : 'Stopped'} / ${policyStatus.printSpoolerRunning ? 'Running' : 'Stopped'}</td><th>Firewall 445 / Reboot</th><td>${policyStatus.firewall445Allowed === false ? 'Blocked' : 'Allowed'} / ${policyStatus.pendingRebootFlag ? 'Pending' : 'OK'}</td></tr>
      </tbody>
    </table>` : ''}

    ${safeMemo ? `<h2>${escapeHtml(tx('기사 메모 / 인수인계 사항', 'Technician Notes'))}</h2><div class="memo">${safeMemo}</div>` : ''}

    <div class="footer">
      <span>AhBi_Share_OneClick · Copyright © 2026 AhBiYout</span>
      <span>${escapeHtml(tx('인쇄(Ctrl+P) → PDF 저장 지원', 'Press Ctrl+P to Save as PDF'))}</span>
    </div>
  </div>
</body>
</html>`;
}

export function triggerTextDownload(content: string, fileName: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
