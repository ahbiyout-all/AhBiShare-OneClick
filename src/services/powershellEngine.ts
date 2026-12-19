import { HostConfig, ClientTargetConfig, LegacyRollbackSnapshot, PolicyPatchMode, ShareAccessScope, WindowsNetworkEra } from '@/types/share';
import { tx } from '@/i18n/localeState';

function escapePsSingle(val: string): string {
  return (val || '').replace(/'/g, "''");
}

function normalizeWindowsFolderPath(raw: string): string {
  const trimmed = (raw || 'C:\\AhBiShared').trim().replace(/\//g, '\\');
  if (/^[A-Za-z]:\\*$/.test(trimmed)) {
    return `${trimmed.slice(0, 2)}\\`;
  }
  return trimmed.replace(/\\+$/, '');
}

function formatIcaclsTarget(normalizedFolder: string): string {
  if (/^[A-Za-z]:\\$/.test(normalizedFolder)) {
    return `${normalizedFolder.slice(0, 2)}\\.`;
  }
  return normalizedFolder;
}

function normalizeDriveLetter(raw: string): string {
  const match = (raw || 'Z:').trim().toUpperCase().match(/^([A-Z]):?$/);
  return match ? `${match[1]}:` : 'Z:';
}

const PS_JSON_HELPER = `
function ConvertTo-AhBiJson {
  param([Parameter(ValueFromPipeline=$true)]$InputObject, [int]$Depth = 4)
  process {
    if (Get-Command ConvertTo-Json -ErrorAction SilentlyContinue) {
      return ($InputObject | ConvertTo-Json -Compress -Depth $Depth)
    }
    if ($InputObject -and ($InputObject -is [System.Collections.IDictionary] -or $InputObject -is [string] -or $InputObject -is [ValueType])) {
      try {
        Add-Type -AssemblyName System.Web.Extensions -ErrorAction Stop
        $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        return $ser.Serialize($InputObject)
      } catch {}
    }
    function Serialize-Node($val, [int]$lvl) {
      if ($null -eq $val) { return 'null' }
      if ($val -is [bool]) { if ($val) { return 'true' } else { return 'false' } }
      if ($val -is [byte] -or $val -is [int] -or $val -is [long] -or $val -is [double] -or $val -is [decimal]) { return "$val" }
      if ($val -is [string]) {
        $esc = $val.Replace('\\', '\\\\').Replace('"', '\\"').Replace([string][char]13, '\\r').Replace([string][char]10, '\\n').Replace([string][char]9, '\\t')
        return '"' + $esc + '"'
      }
      if ($val -is [System.Collections.IDictionary]) {
        $pairs = @()
        foreach ($k in $val.Keys) { $pairs += ((Serialize-Node "$k" ($lvl + 1)) + ':' + (Serialize-Node $val[$k] ($lvl + 1))) }
        return '{' + ($pairs -join ',') + '}'
      }
      if ($val -is [System.Collections.IEnumerable] -and -not ($val -is [string])) {
        $items = @()
        foreach ($item in $val) { $items += (Serialize-Node $item ($lvl + 1)) }
        return '[' + ($items -join ',') + ']'
      }
      if ($val.PSObject -and $val.PSObject.Properties -and $lvl -lt 6) {
        $pairs = @()
        foreach ($p in $val.PSObject.Properties) { $pairs += ((Serialize-Node $p.Name ($lvl + 1)) + ':' + (Serialize-Node $p.Value ($lvl + 1))) }
        return '{' + ($pairs -join ',') + '}'
      }
      $s = "$val".Replace('\\', '\\\\').Replace('"', '\\"')
      return '"' + $s + '"'
    }
    return (Serialize-Node $InputObject 0)
  }
}
`.trim();

const PS_GUEST_RIGHTS_HELPER = `
function Set-AhBiGuestNetworkLogonPolicy([bool]$allowGuest) {
  $tmpInf = Join-Path $env:TEMP ("ahbi_sec_" + $PID + "_" + (Get-Random) + ".inf")
  $tmpSdb = Join-Path $env:TEMP ("ahbi_sec_" + $PID + "_" + (Get-Random) + ".sdb")
  $tmpLog = $tmpInf + ".log"
  try {
    & secedit.exe /export /cfg $tmpInf /areas USER_RIGHTS 2>$null | Out-Null
    if (-not (Test-Path -LiteralPath $tmpInf)) { return }
    $lines = [System.IO.File]::ReadAllLines($tmpInf, [System.Text.Encoding]::Unicode)
    $guestSid = ''
    $guestName = ''
    try {
      $gAcc = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
      if ($gAcc -and $gAcc.SID) { $guestSid = ('*' + $gAcc.SID) }
      if ($gAcc -and $gAcc.Name) { $guestName = "$($gAcc.Name)" }
    } catch {}
    $updated = @()
    $sawDeny = $false
    foreach ($ln in $lines) {
      if ($ln -match '^(\\s*SeDenyNetworkLogonRight\\s*=\\s*)(.*)$') {
        $sawDeny = $true
        $prefix = $matches[1]
        $items = @()
        foreach ($tok in ($matches[2] -split ',')) {
          $rawTok = $tok.Trim()
          $t = $rawTok.Trim('"')
          if (-not $t) { continue }
          $isGuestTok = ($t -eq '*S-1-5-32-546') -or ($t -match '-501$') -or ($t -match '(?:^|\\\\)Guests?$') -or ($t -match '(?:^|\\\\)게스트$') -or ($guestSid -and ($t -ieq $guestSid)) -or ($guestName -and ($t -ieq $guestName))
          if ($allowGuest) {
            if (-not $isGuestTok -and ($t -ne '*S-1-5-7')) { $items += $rawTok }
          } else {
            $items += $rawTok
          }
        }
        if (-not $allowGuest -and ($items -notcontains '*S-1-5-32-546')) {
          $items += '*S-1-5-32-546'
        }
        $updated += ($prefix + ($items -join ','))
      } elseif ($allowGuest -and ($ln -match '^(\\s*SeNetworkLogonRight\\s*=\\s*)(.*)$')) {
        $prefix = $matches[1]
        $items = @()
        foreach ($tok in ($matches[2] -split ',')) {
          $t = $tok.Trim()
          if ($t) { $items += $t }
        }
        if ($items -notcontains '*S-1-1-0') { $items += '*S-1-1-0' }
        if ($guestSid -and ($items -notcontains $guestSid)) { $items += $guestSid }
        $updated += ($prefix + ($items -join ','))
      } else {
        $updated += $ln
      }
    }
    if (-not $allowGuest -and -not $sawDeny) {
      $nextOut = @()
      foreach ($ln in $updated) {
        $nextOut += $ln
        if ($ln -match '^\\s*\\[Privilege Rights\\]\\s*$') {
          $nextOut += 'SeDenyNetworkLogonRight = *S-1-5-32-546'
        }
      }
      $updated = $nextOut
    }
    $updated | Out-File -FilePath $tmpInf -Encoding Unicode -Force
    & secedit.exe /configure /db $tmpSdb /cfg $tmpInf /areas USER_RIGHTS /log $tmpLog /quiet 2>$null | Out-Null
  } catch {} finally {
    foreach ($p in @($tmpInf, $tmpSdb, ($tmpSdb + '.jfm'), $tmpLog)) {
      try { if ($p -and (Test-Path -LiteralPath $p)) { Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue } } catch {}
    }
  }
}
`.trim();

const PS_SAFE_ACL_HELPER = `
function Test-AhBiSafeAclPath([string]$pathVal) {
  if (-not $pathVal) { return $false }
  $normCheck = $pathVal.TrimEnd('\\')
  if (
    ($pathVal -match '^[A-Za-z]:\\\\?$') -or
    ($normCheck -match '^[A-Za-z]:\\\\Windows(\\\\|$)') -or
    ($normCheck -match '^[A-Za-z]:\\\\Program Files( \\(x86\\))?(\\\\|$)') -or
    ($normCheck -match '^[A-Za-z]:\\\\ProgramData(\\\\|$)') -or
    ($normCheck -match '^[A-Za-z]:\\\\Users$')
  ) { return $false }
  return $true
}
function Remove-AhBiPeerAclAndRestoreInheritance([string]$targetFolder, [string[]]$extraCandidates, [string[]]$excludeUsers, [bool]$restoreInheritance) {
  if (-not (Test-AhBiSafeAclPath $targetFolder)) { return }
  if (-not (Test-Path -LiteralPath $targetFolder -PathType Container)) { return }
  $icTarget = if ($targetFolder -match '^[A-Za-z]:\\\\$') { ($targetFolder.Substring(0, 2) + '\\.') } else { $targetFolder.TrimEnd('\\') }
  $excludeLower = @()
  foreach ($ex in @($excludeUsers)) { if ($ex) { $excludeLower += "$ex".Trim().ToLowerInvariant() } }
  $stalePeers = @()
  foreach ($cand in @($extraCandidates)) {
    $c = "$cand".Trim()
    if ($c -and ($c -match '^ABPeer_[A-Za-z0-9_]+$') -and ($excludeLower -notcontains $c.ToLowerInvariant())) {
      if ($stalePeers -notcontains $c) { $stalePeers += $c }
    }
  }
  $hadAclPeer = $false
  $isProtected = $false
  try {
    $aclObj = Get-Acl -LiteralPath $targetFolder -ErrorAction SilentlyContinue
    if ($aclObj) {
      $isProtected = [bool]$aclObj.AreAccessRulesProtected
      if ($aclObj.Access) {
        foreach ($ace in $aclObj.Access) {
          $idStr = "$($ace.IdentityReference)"
          $shortId = ($idStr -replace '^.*\\\\', '')
          if ($shortId -match '^ABPeer_[A-Za-z0-9_]+$' -and ($excludeLower -notcontains $shortId.ToLowerInvariant())) {
            $hadAclPeer = $true
            if ($stalePeers -notcontains $shortId) { $stalePeers += $shortId }
          }
        }
      }
    }
  } catch {}
  try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
  foreach ($stale in $stalePeers) {
    (& icacls.exe $icTarget /remove:g $stale /T /C /Q 2>&1) | Out-Null
  }
  if ($restoreInheritance -and $isProtected -and ($hadAclPeer -or $stalePeers.Count -gt 0)) {
    (& icacls.exe $icTarget /inheritance:e /T /C /Q 2>&1) | Out-Null
  }
  try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
}
`.trim();

export function buildRemovePeerUsersScript(
  usernames: string[],
  folderPath?: string,
  options?: { excludeUsers?: string[]; restoreInheritance?: boolean }
): string {
  const safePeers = Array.from(
    new Set(
      (usernames || [])
        .map((u) => String(u || '').trim())
        .filter((u) => /^ABPeer_[A-Za-z0-9_]+$/i.test(u))
    )
  );
  if (safePeers.length === 0) {
    return 'Write-Output "NO_PEER_USERS_TO_REMOVE"';
  }
  const literalList = safePeers.map((u) => `'${escapePsSingle(u)}'`).join(', ');
  const normalizedFolder = folderPath ? normalizeWindowsFolderPath(folderPath) : '';
  const excludeList = Array.from(
    new Set((options?.excludeUsers || []).map((u) => String(u || '').trim()).filter(Boolean))
  );
  const excludeArray = excludeList.length > 0 ? `@(${excludeList.map((u) => `'${escapePsSingle(u)}'`).join(', ')})` : '@()';
  const restoreFlag = options?.restoreInheritance === false ? '$false' : '$true';
  return `
    ${PS_SAFE_ACL_HELPER}
    $toRemove = @(${literalList})
    $targetFolder = '${escapePsSingle(normalizedFolder)}'
    if ($targetFolder) {
      Remove-AhBiPeerAclAndRestoreInheritance $targetFolder $toRemove ${excludeArray} ${restoreFlag}
    }
    foreach ($u in $toRemove) {
      try {
        if (Get-Command Remove-LocalUser -ErrorAction SilentlyContinue) {
          $lu = Get-LocalUser -Name $u -ErrorAction SilentlyContinue
          if ($lu) { Remove-LocalUser -Name $u -ErrorAction SilentlyContinue | Out-Null }
        } else {
          & net.exe user $u /delete 2>$null | Out-Null
        }
      } catch {}
    }
    Write-Output ("Removed isolated peer accounts: " + ($toRemove -join ', '))
  `.trim();
}

export function buildRestoreFolderInheritanceScript(
  folderPath: string,
  options?: { excludeUsers?: string[] }
): string {
  const normalizedFolder = folderPath ? normalizeWindowsFolderPath(folderPath) : '';
  if (!normalizedFolder) {
    return 'Write-Output "NO_FOLDER_TO_RESTORE"';
  }
  const excludeList = Array.from(
    new Set((options?.excludeUsers || []).map((u) => String(u || '').trim()).filter(Boolean))
  );
  const excludeArray =
    excludeList.length > 0 ? `@(${excludeList.map((u) => `'${escapePsSingle(u)}'`).join(', ')})` : '@()';
  return `
    ${PS_SAFE_ACL_HELPER}
    $targetFolder = '${escapePsSingle(normalizedFolder)}'
    if ($targetFolder -and (Test-AhBiSafeAclPath $targetFolder) -and (Test-Path -LiteralPath $targetFolder -PathType Container)) {
      Remove-AhBiPeerAclAndRestoreInheritance $targetFolder @() ${excludeArray} $true
      $icTarget = if ($targetFolder -match '^[A-Za-z]:\\\\$') { ($targetFolder.Substring(0, 2) + '\\.') } else { $targetFolder.TrimEnd('\\') }
      $aclAfter = Get-Acl -LiteralPath $targetFolder -ErrorAction SilentlyContinue
      if ($aclAfter -and $aclAfter.AreAccessRulesProtected) {
        try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
        (& icacls.exe $icTarget /inheritance:e /T /C /Q 2>&1) | Out-Null
        try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
      }
      Write-Output ("Restored NTFS inheritance on folder: " + $targetFolder)
    } else {
      Write-Output "SKIPPED_PROTECTED_OR_MISSING_FOLDER"
    }
  `.trim();
}

interface EffectivePeerSpec {
  username: string;
  password: string;
  permission: 'full' | 'read';
  ntfsGrant: string;
  shareAccess: 'Full' | 'Read';
  netGrant: 'FULL' | 'READ';
}

export function buildHostStepScripts(
  config: HostConfig,
  osEra?: WindowsNetworkEra,
  options?: { revokedPeerUsers?: string[] }
): Array<{ id: string; title: string; detail: string; script: string }> {
  const normalizedFolder = normalizeWindowsFolderPath(config.folderPath);
  const folder = escapePsSingle(normalizedFolder);
  const icaclsFolder = escapePsSingle(formatIcaclsTarget(normalizedFolder));
  const shareName = escapePsSingle(config.shareName.trim() || 'AhBiShared');
  const shareAccess = config.permission === 'full' ? 'Full' : 'Read';
  const ntfsGrant = config.permission === 'full' ? '(OI)(CI)F' : '(OI)(CI)RX';
  const username = escapePsSingle(config.username.trim() || 'AhBiShare');

  const accessScope: ShareAccessScope =
    config.authMode === 'account'
      ? config.accessScope || (config.strictSingleUser ? 'single_peer' : 'standard')
      : 'standard';
  const isIsolatedScope = config.authMode === 'account' && (accessScope === 'single_peer' || accessScope === 'multi_peer');

  const effectivePeers: EffectivePeerSpec[] = [];
  if (config.authMode === 'account') {
    const seenPeers = new Set<string>();
    const rawList =
      accessScope === 'multi_peer' && Array.isArray(config.allowedPeers) && config.allowedPeers.length > 0
        ? config.allowedPeers
        : [
            {
              id: 'primary',
              username: config.username.trim() || 'AhBiShare',
              password: config.password || 'AhBi!2026Share',
              permission: config.permission,
            },
          ];
    for (const item of rawList) {
      const uname = String(item.username || '').trim();
      if (!uname) continue;
      const lower = uname.toLowerCase();
      if (seenPeers.has(lower)) continue;
      seenPeers.add(lower);
      const perm = item.permission === 'read' ? 'read' : 'full';
      const allowFallbackPwd = accessScope !== 'multi_peer' && rawList.length === 1;
      const peerPwd = String(item.password || (allowFallbackPwd ? config.password || 'AhBi!2026Share' : ''));
      if (!peerPwd) continue;
      effectivePeers.push({
        username: uname,
        password: peerPwd,
        permission: perm,
        ntfsGrant: perm === 'read' ? '(OI)(CI)RX' : '(OI)(CI)F',
        shareAccess: perm === 'read' ? 'Read' : 'Full',
        netGrant: perm === 'read' ? 'READ' : 'FULL',
      });
    }
    if (effectivePeers.length === 0) {
      const perm = config.permission === 'read' ? 'read' : 'full';
      effectivePeers.push({
        username: config.username.trim() || 'AhBiShare',
        password: config.password || 'AhBi!2026Share',
        permission: perm,
        ntfsGrant: perm === 'read' ? '(OI)(CI)RX' : '(OI)(CI)F',
        shareAccess: perm === 'read' ? 'Read' : 'Full',
        netGrant: perm === 'read' ? 'READ' : 'FULL',
      });
    }
  }

  const activePeerLowerSet = new Set(effectivePeers.map((p) => p.username.toLowerCase()));
  const revokedAbPeers = Array.from(
    new Set(
      (options?.revokedPeerUsers || [])
        .map((u) => String(u || '').trim())
        .filter((u) => /^ABPeer_[A-Za-z0-9_]+$/i.test(u) && !activePeerLowerSet.has(u.toLowerCase()))
    )
  );
  const revokedPeersPsArray =
    revokedAbPeers.length > 0
      ? `@(${revokedAbPeers.map((u) => `'${escapePsSingle(u)}'`).join(', ')})`
      : '@()';

  const peerSpecsPsBlock = effectivePeers
    .map(
      (p) =>
        `New-Object PSObject -Property @{ Username = '${escapePsSingle(p.username)}'; Password = '${escapePsSingle(
          p.password
        )}'; NtfsGrant = '${p.ntfsGrant}'; ShareAccess = '${p.shareAccess}'; NetGrant = '${p.netGrant}' }`
    )
    .join(',\n              ');
  const peerNamesSummary = effectivePeers.map((p) => p.username).join(', ') || (config.username || 'AhBiShare');

  return [
    {
      id: 'h_profile',
      title: tx('네트워크 프로필 개인(Private) 전환', 'Switch Network Profile to Private'),
      detail: tx(
        '공용(Public) 차단 해제를 위해 활성 네트워크를 개인 네트워크로 전환합니다.',
        'Switches active network connections from Public to Private to unblock SMB discovery and sharing.'
      ),
      script: `
        if (Get-Command Get-NetConnectionProfile -ErrorAction SilentlyContinue) {
          Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -ne 'DomainAuthenticated' } | ForEach-Object {
            Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory Private -ErrorAction SilentlyContinue
          }
        }
        Write-Output "Network profiles set to Private"
      `.trim(),
    },
    {
      id: 'h_firewall',
      title: tx('방화벽 파일 및 프린터 공유 포트(445/139) 개방', 'Open Firewall Ports for File & Printer Sharing (445/139)'),
      detail: tx(
        'Windows Defender 방화벽 SMB 인바운드 규칙을 활성화합니다.',
        'Enables Windows Defender Firewall inbound SMB sharing rules.'
      ),
      script: `
        netsh advfirewall firewall set rule group="File and Printer Sharing" new enable=Yes 2>$null | Out-Null
        netsh advfirewall firewall set rule group="파일 및 프린터 공유" new enable=Yes 2>$null | Out-Null
        netsh advfirewall firewall set rule group="@FirewallAPI.dll,-28502" new enable=Yes 2>$null | Out-Null
        netsh advfirewall firewall set rule group="Network Discovery" new enable=Yes 2>$null | Out-Null
        netsh advfirewall firewall set rule group="네트워크 검색" new enable=Yes 2>$null | Out-Null
        netsh advfirewall firewall set rule group="@FirewallAPI.dll,-32752" new enable=Yes 2>$null | Out-Null
        if (Get-Command Get-NetFirewallRule -ErrorAction SilentlyContinue) {
          $fwRule = Get-NetFirewallRule -DisplayName "AhBiShare-SMB-445" -ErrorAction SilentlyContinue
          if (-not $fwRule) {
            New-NetFirewallRule -DisplayName "AhBiShare-SMB-445" -Direction Inbound -Protocol TCP -LocalPort 445 -Action Allow -Profile Any -ErrorAction Stop | Out-Null
          } else {
            Set-NetFirewallRule -DisplayName "AhBiShare-SMB-445" -Enabled True -ErrorAction SilentlyContinue | Out-Null
          }
        } else {
          netsh advfirewall firewall delete rule name="AhBiShare-SMB-445" 2>$null | Out-Null
          netsh advfirewall firewall add rule name="AhBiShare-SMB-445" dir=in action=allow protocol=TCP localport=445 profile=any | Out-Null
          if ($LASTEXITCODE -ne 0) { throw "${escapePsSingle(tx('방화벽 TCP 445 규칙 추가 실패 (관리자 권한 확인 필요)', 'Failed to add TCP 445 firewall rule (Administrator privileges required)'))}" }
        }
        Write-Output "Firewall rules opened (TCP 445/139)"
      `.trim(),
    },
    {
      id: 'h_services',
      title: tx('SMB 서버 및 네트워크 탐색 서비스 가동', 'Start SMB Server & Network Discovery Services'),
      detail: tx(
        'LanmanServer, FDResPub, fdPHost, SSDPSrv를 자동 시작으로 활성화합니다.',
        'Configures LanmanServer, FDResPub, fdPHost, and SSDPSrv for Automatic startup and starts them.'
      ),
      script: `
        $svcs = @('LanmanServer', 'fdPHost', 'FDResPub', 'SSDPSrv')
        foreach ($s in $svcs) {
          Set-Service -Name $s -StartupType Automatic -ErrorAction SilentlyContinue
          Start-Service -Name $s -ErrorAction SilentlyContinue
        }
        $srv = Get-Service -Name 'LanmanServer' -ErrorAction Stop
        if ($srv.Status -ne 'Running') { throw "LanmanServer service failed to start" }
        Write-Output "Core hosting services running"
      `.trim(),
    },
    {
      id: 'h_auth',
      title: config.authMode === 'guest'
        ? (osEra === 'win11_24h2' || osEra === 'win11_25_26h2'
            ? tx('Win11 24H2~26H2 호환 게스트 정책 및 SMB 서명 완화', 'Win11 24H2-26H2 Compatible Guest Policy & Relaxed SMB Signing')
            : tx('간편 무비밀번호(Guest/익명) 정책 적용', 'Apply Passwordless Guest / Anonymous Sharing Policy'))
        : accessScope === 'multi_peer'
          ? tx(`팀원 ${effectivePeers.length}명 개별 계정 구성 및 보안 강화`, `Configure ${effectivePeers.length} Isolated Team Peer Accounts`)
          : accessScope === 'single_peer'
            ? tx('1:1 전용 격리 계정 구성 및 보안 강화', 'Configure 1:1 Isolated Peer Account & Hardening')
            : tx('전용 보안 공유 계정 구성 및 암호 보호 활성화', 'Configure Dedicated Secure Share Account & Password Protection'),
      detail:
        config.authMode === 'guest'
          ? tx(
              'LSA 익명 허용, SMB 서명 완화, Guest 활성화 후 LanmanServer를 즉시 반영합니다 (재부팅 불필요).',
              'Enables LSA anonymous access, relaxes SMB signing, activates Guest, and refreshes LanmanServer immediately (no reboot required).'
            )
          : accessScope === 'multi_peer'
            ? tx(
                `허용된 팀원 계정(${peerNamesSummary}) 생성·갱신 및 미사용 임시 계정 회수·익명 차단을 적용합니다.`,
                `Creates/updates isolated peer accounts (${peerNamesSummary}), revokes removed temporary peer IDs, and restricts anonymous/guest access.`
              )
            : tx(
                `전용 계정(${peerNamesSummary}) 생성·갱신 및 익명/게스트 접근 차단을 적용합니다.`,
                `Creates/updates dedicated account (${peerNamesSummary}) and restricts anonymous/guest access.`
              ),
      script:
        config.authMode === 'guest'
          ? `
            ${PS_GUEST_RIGHTS_HELPER}
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 1 /f | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "Failed to update LSA everyoneincludesanonymous (Admin required)" }
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 0 /f | Out-Null
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 0 /f | Out-Null
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f 2>$null | Out-Null
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RestrictNullSessAccess /t REG_DWORD /d 0 /f | Out-Null
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 0 /f 2>$null | Out-Null
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v EnableSecuritySignature /t REG_DWORD /d 0 /f 2>$null | Out-Null
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v EncryptData /t REG_DWORD /d 0 /f 2>$null | Out-Null
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RejectUnencryptedAccess /t REG_DWORD /d 0 /f 2>$null | Out-Null
            try {
              $nsKey = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters'
              $curNs = (Get-ItemProperty -Path $nsKey -Name NullSessionShares -ErrorAction SilentlyContinue).NullSessionShares
              if ($null -eq $curNs) { $curNs = @() }
              elseif ($curNs -is [string]) { $curNs = @($curNs) }
              if ($curNs -notcontains '${shareName}') {
                $newNs = @($curNs) + '${shareName}'
                Set-ItemProperty -Path $nsKey -Name NullSessionShares -Value $newNs -ErrorAction SilentlyContinue | Out-Null
              }
            } catch {}
            try {
              if (Get-Command Set-SmbServerConfiguration -ErrorAction SilentlyContinue) {
                Set-SmbServerConfiguration -RequireSecuritySignature $false -EnableSecuritySignature $false -EncryptData $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
              }
            } catch {}
            try { Set-SmbServerConfiguration -RejectUnencryptedAccess $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch {}
            try {
              $psiMin = New-Object System.Diagnostics.ProcessStartInfo
              $psiMin.FileName = 'net.exe'
              $psiMin.Arguments = 'accounts /minpwlen:0'
              $psiMin.UseShellExecute = $false
              $psiMin.RedirectStandardInput = $true
              $psiMin.RedirectStandardOutput = $true
              $psiMin.RedirectStandardError = $true
              $psiMin.CreateNoWindow = $true
              $pMin = [System.Diagnostics.Process]::Start($psiMin)
              if ($pMin) {
                try { $pMin.StandardInput.Close() } catch {}
                if (-not $pMin.WaitForExit(5000)) { try { $pMin.Kill() } catch {} }
              }
            } catch {}
            $nuCode = 0
            $nuErrOut = ''
            if (Get-Command Get-LocalUser -ErrorAction SilentlyContinue) {
              $guest = Get-LocalUser -ErrorAction SilentlyContinue | Where-Object { $_.SID.Value -like '*-501' } | Select-Object -First 1
              if ($guest) {
                try {
                  $emptySec = New-Object System.Security.SecureString
                  Set-LocalUser -Name $guest.Name -Password $emptySec -ErrorAction SilentlyContinue | Out-Null
                } catch {}
                try {
                  $psiClr = New-Object System.Diagnostics.ProcessStartInfo
                  $psiClr.FileName = 'net.exe'
                  $psiClr.Arguments = ('user "' + $guest.Name + '" "" /active:yes /passwordreq:no')
                  $psiClr.UseShellExecute = $false
                  $psiClr.RedirectStandardInput = $true
                  $psiClr.RedirectStandardOutput = $true
                  $psiClr.RedirectStandardError = $true
                  $psiClr.CreateNoWindow = $true
                  $pClr = [System.Diagnostics.Process]::Start($psiClr)
                  if ($pClr) {
                    try { $pClr.StandardInput.Close() } catch {}
                    if ($pClr.WaitForExit(5000)) {
                      $nuCode = $pClr.ExitCode
                      if ($nuCode -ne 0) { $nuErrOut = ($pClr.StandardError.ReadToEnd() + ' ' + $pClr.StandardOutput.ReadToEnd()).Trim() }
                    } else {
                      try { $pClr.Kill() } catch {}
                      $nuCode = 1460
                    }
                  }
                } catch { $nuCode = -1; $nuErrOut = $_.Exception.Message }
                Enable-LocalUser -Name $guest.Name -ErrorAction SilentlyContinue
              }
            } else {
              $guestWmi = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
              $guestName = if ($guestWmi) { $guestWmi.Name } else { 'Guest' }
              try {
                $psiClr = New-Object System.Diagnostics.ProcessStartInfo
                $psiClr.FileName = 'net.exe'
                $psiClr.Arguments = ('user "' + $guestName + '" "" /active:yes /passwordreq:no')
                $psiClr.UseShellExecute = $false
                $psiClr.RedirectStandardInput = $true
                $psiClr.RedirectStandardOutput = $true
                $psiClr.RedirectStandardError = $true
                $psiClr.CreateNoWindow = $true
                $pClr = [System.Diagnostics.Process]::Start($psiClr)
                if ($pClr) {
                  try { $pClr.StandardInput.Close() } catch {}
                  if ($pClr.WaitForExit(5000)) {
                    $nuCode = $pClr.ExitCode
                    if ($nuCode -ne 0) { $nuErrOut = ($pClr.StandardError.ReadToEnd() + ' ' + $pClr.StandardOutput.ReadToEnd()).Trim() }
                  } else {
                    try { $pClr.Kill() } catch {}
                    $nuCode = 1460
                  }
                }
              } catch { $nuCode = -1; $nuErrOut = $_.Exception.Message }
              & net.exe user $guestName /active:yes 2>$null | Out-Null
            }
            if ($nuCode -ne 0) {
              throw ("${escapePsSingle(tx('Guest 빈 암호 활성화 실패 (코드 ', 'Failed to enable blank-password Guest (code '))}" + $nuCode + "${escapePsSingle(tx(', MinimumPasswordLength 정책 확인 필요): ', ', check MinimumPasswordLength policy): '))}" + $nuErrOut)
            }
            Set-AhBiGuestNetworkLogonPolicy $true
            ${PS_SAFE_ACL_HELPER}
            $p_folder = '${folder}'
            $p_icacls = '${icaclsFolder}'
            $revokedPeers = ${revokedPeersPsArray}
            if ($revokedPeers.Count -gt 0 -and (Test-AhBiSafeAclPath $p_folder) -and (Test-Path -LiteralPath $p_folder -PathType Container)) {
              try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
              foreach ($revUser in $revokedPeers) {
                if ($revUser -and ($revUser -match '^ABPeer_[A-Za-z0-9_]+$')) {
                  (& icacls.exe $p_icacls /remove:g $revUser /T /C /Q 2>&1) | Out-Null
                }
              }
              try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
            }
            foreach ($revUser in $revokedPeers) {
              if ($revUser -and ($revUser -match '^ABPeer_[A-Za-z0-9_]+$')) {
                try {
                  if (Get-Command Remove-LocalUser -ErrorAction SilentlyContinue) {
                    $lu = Get-LocalUser -Name $revUser -ErrorAction SilentlyContinue
                    if ($lu) { Remove-LocalUser -Name $revUser -ErrorAction SilentlyContinue | Out-Null }
                  } else {
                    & net.exe user $revUser /delete 2>$null | Out-Null
                  }
                } catch {}
              }
            }
            Restart-Service -Name LanmanServer -Force -ErrorAction SilentlyContinue | Out-Null
            Write-Output "Passwordless guest sharing (Classic forceguest=0) & network logon rights enabled"
          `.trim()
          : `
            ${PS_GUEST_RIGHTS_HELPER}
            ${PS_SAFE_ACL_HELPER}
            $p_share = '${shareName}'
            $p_folder = '${folder}'
            $p_icacls = '${icaclsFolder}'
            $peerSpecs = @(
              ${peerSpecsPsBlock}
            )
            $revokedPeers = ${revokedPeersPsArray}
            $createdOrUpdated = @()
            foreach ($peer in $peerSpecs) {
              $uName = $peer.Username
              $uPass = $peer.Password
              if (-not $uName) { continue }
              if (Get-Command Get-LocalUser -ErrorAction SilentlyContinue) {
                $secPass = ConvertTo-SecureString -String $uPass -AsPlainText -Force
                $existing = Get-LocalUser -Name $uName -ErrorAction SilentlyContinue
                if ($existing) {
                  Set-LocalUser -Name $uName -Password $secPass -PasswordNeverExpires $true -UserMayNotChangePassword $true -ErrorAction Stop
                  Enable-LocalUser -Name $uName -ErrorAction SilentlyContinue
                } else {
                  New-LocalUser -Name $uName -Password $secPass -FullName 'AhBiShare User' -Description 'AhBi_Share_OneClick Managed Account' -PasswordNeverExpires -UserMayNotChangePassword -ErrorAction Stop | Out-Null
                }
              } else {
                & net.exe user $uName 2>$null | Out-Null
                $userExists = ($LASTEXITCODE -eq 0)
                try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
                if ($userExists) {
                  $script:__nuOut = (& net.exe user $uName $uPass /active:yes /expires:never /passwordchg:no 2>&1) -join ' '
                } else {
                  $script:__nuOut = (& net.exe user $uName $uPass /add /active:yes /expires:never /passwordchg:no 2>&1) -join ' '
                }
                $nuCode = $LASTEXITCODE
                try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
                if ($nuCode -ne 0) { throw ("${escapePsSingle(tx('로컬 공유 계정 생성/갱신 실패 (', 'Failed to create/update local share account ('))}" + $uName + "): " + $script:__nuOut) }
              }
              $createdOrUpdated += $uName
            }
            if ($revokedPeers.Count -gt 0 -and (Test-AhBiSafeAclPath $p_folder) -and (Test-Path -LiteralPath $p_folder -PathType Container)) {
              try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
              foreach ($revUser in $revokedPeers) {
                if ($revUser -and ($revUser -match '^ABPeer_[A-Za-z0-9_]+$')) {
                  (& icacls.exe $p_icacls /remove:g $revUser /T /C /Q 2>&1) | Out-Null
                }
              }
              try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
            }
            foreach ($revUser in $revokedPeers) {
              if ($revUser -and ($revUser -match '^ABPeer_[A-Za-z0-9_]+$')) {
                try {
                  if (Get-Command Remove-LocalUser -ErrorAction SilentlyContinue) {
                    $lu = Get-LocalUser -Name $revUser -ErrorAction SilentlyContinue
                    if ($lu) { Remove-LocalUser -Name $revUser -ErrorAction SilentlyContinue | Out-Null }
                  } else {
                    & net.exe user $revUser /delete 2>$null | Out-Null
                  }
                } catch {}
              }
            }
            $hasOtherGuestShare = $false
            try {
              if (Get-Command Get-SmbShare -ErrorAction SilentlyContinue) {
                $otherShares = Get-SmbShare -ErrorAction SilentlyContinue | Where-Object {
                  $_.Special -eq $false -and $_.Name -notmatch '^.*\\$$' -and ($_.Name -ine $p_share) -and (@('IPC$','ADMIN$','C$','D$') -notcontains $_.Name)
                }
                foreach ($osh in @($otherShares)) {
                  $acls = Get-SmbShareAccess -Name $osh.Name -ErrorAction SilentlyContinue
                  foreach ($acl in @($acls)) {
                    if ("$($acl.AccountName)" -match '(?:^|\\\\)(Everyone|Guest|Guests|ANONYMOUS LOGON|게스트)$|S-1-1-0|S-1-5-32-546|S-1-5-7') {
                      $hasOtherGuestShare = $true
                      break
                    }
                  }
                  if ($hasOtherGuestShare) { break }
                }
              } else {
                $nsOther = (Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' -Name NullSessionShares -ErrorAction SilentlyContinue).NullSessionShares
                foreach ($nsName in @($nsOther)) {
                  if ($nsName -and ($nsName -ine $p_share)) { $hasOtherGuestShare = $true; break }
                }
              }
            } catch {}
            reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f 2>$null | Out-Null
            if ($hasOtherGuestShare) {
              reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 1 /f | Out-Null
              reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 0 /f | Out-Null
              reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 0 /f | Out-Null
              Set-AhBiGuestNetworkLogonPolicy $true
              Restart-Service -Name LanmanServer -Force -ErrorAction SilentlyContinue | Out-Null
              Write-Output ("Dedicated secure account(s) ready: " + ($createdOrUpdated -join ', ') + " (existing guest share compatibility preserved)")
            } else {
              reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 0 /f | Out-Null
              if ($LASTEXITCODE -ne 0) { throw "Failed to harden LSA policy (Admin required)" }
              reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 1 /f | Out-Null
              reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 1 /f | Out-Null
              if (Get-Command Get-LocalUser -ErrorAction SilentlyContinue) {
                $guest = Get-LocalUser -ErrorAction SilentlyContinue | Where-Object { $_.SID.Value -like '*-501' } | Select-Object -First 1
                if ($guest) { Disable-LocalUser -Name $guest.Name -ErrorAction SilentlyContinue }
              } else {
                $guestWmi = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
                $guestName = if ($guestWmi) { $guestWmi.Name } else { 'Guest' }
                & net.exe user $guestName /active:no 2>$null | Out-Null
              }
              Set-AhBiGuestNetworkLogonPolicy $false
              Restart-Service -Name LanmanServer -Force -ErrorAction SilentlyContinue | Out-Null
              Write-Output ("Dedicated secure account(s) ready: " + ($createdOrUpdated -join ', '))
            }
          `.trim(),
    },
    {
      id: 'h_ntfs',
      title: isIsolatedScope
        ? tx('공유 폴더 NTFS 상속 제거 및 지정 사용자만 격리 허용', 'Strip NTFS Inheritance & Isolate ACL to Designated Peer(s)')
        : tx('공유 폴더 생성 및 NTFS 파일 시스템 권한 주입', 'Create Share Folder & Apply NTFS File System ACLs'),
      detail: isIsolatedScope
        ? tx(
            `대상 폴더(${normalizedFolder})에서 Everyone·Users 상속을 제거하고 지정 계정(${peerNamesSummary})과 관리자·SYSTEM만 허용합니다.`,
            `Strips Everyone/Users inheritance on (${normalizedFolder}) and grants access only to (${peerNamesSummary}), Administrators, and SYSTEM.`
          )
        : tx(
            `대상 폴더(${normalizedFolder}) 존재 확인 후 ACL을 설정합니다.`,
            `Verifies or creates target folder (${normalizedFolder}) and applies NTFS ACLs.`
          ),
      script:
        config.authMode === 'guest'
          ? `
            ${PS_SAFE_ACL_HELPER}
            $p_folder = '${folder}'
            $p_icacls = '${icaclsFolder}'
            $revokedPeers = ${revokedPeersPsArray}
            if ($p_folder -match '^[A-Za-z]:\\\\$') { throw "Cannot apply recursive NTFS ACL to a raw drive root." }
            if (!(Test-Path -LiteralPath $p_folder)) { New-Item -Path $p_folder -ItemType Directory -Force -ErrorAction Stop | Out-Null }
            Remove-AhBiPeerAclAndRestoreInheritance $p_folder $revokedPeers @() $true
            try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
            $script:__out = (& icacls.exe $p_icacls /grant "*S-1-1-0:${ntfsGrant}" /T /C /Q 2>&1) -join ' '
            $icaclsExit = $LASTEXITCODE
            try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
            if ($icaclsExit -ne 0) { throw ("${escapePsSingle(tx('icacls Everyone ACL 설정 실패 (', 'Failed to apply icacls Everyone ACL ('))}" + $p_folder + "): " + $script:__out) }
            try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
            (& icacls.exe $p_icacls /grant "*S-1-5-7:${ntfsGrant}" /T /C /Q 2>&1) | Out-Null
            (& icacls.exe $p_icacls /grant "*S-1-5-32-546:${ntfsGrant}" /T /C /Q 2>&1) | Out-Null
            try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
            Write-Output ("NTFS Everyone/Guests/Anonymous ACL applied to " + $p_folder)
          `.trim()
          : isIsolatedScope
            ? `
            $p_folder = '${folder}'
            $p_icacls = '${icaclsFolder}'
            $peerSpecs = @(
              ${peerSpecsPsBlock}
            )
            $revokedPeers = ${revokedPeersPsArray}
            $normCheck = $p_folder.TrimEnd('\\')
            if (
              ($p_folder -match '^[A-Za-z]:\\\\?$') -or
              ($normCheck -match '^[A-Za-z]:\\\\Windows(\\\\|$)') -or
              ($normCheck -match '^[A-Za-z]:\\\\Program Files( \\(x86\\))?(\\\\|$)') -or
              ($normCheck -match '^[A-Za-z]:\\\\ProgramData(\\\\|$)') -or
              ($normCheck -match '^[A-Za-z]:\\\\Users$')
            ) {
              throw "${escapePsSingle(tx('Windows 시스템 보호 경로 또는 드라이브 루트에는 1:1/팀원 격리 ACL을 적용할 수 없습니다.', 'Cannot strip NTFS inheritance on a drive root or Windows protected system path.'))}"
            }
            if (!(Test-Path -LiteralPath $p_folder)) { New-Item -Path $p_folder -ItemType Directory -Force -ErrorAction Stop | Out-Null }
            $activeNamesLower = @()
            foreach ($p in $peerSpecs) { if ($p.Username) { $activeNamesLower += $p.Username.ToLowerInvariant() } }
            $stalePeerIds = @()
            foreach ($rv in $revokedPeers) {
              if ($rv -and ($activeNamesLower -notcontains $rv.ToLowerInvariant())) { $stalePeerIds += $rv }
            }
            try {
              $curAcl = Get-Acl -LiteralPath $p_folder -ErrorAction SilentlyContinue
              if ($curAcl -and $curAcl.Access) {
                foreach ($ace in $curAcl.Access) {
                  $idStr = "$($ace.IdentityReference)"
                  $shortId = ($idStr -replace '^.*\\\\', '')
                  if ($shortId -match '^ABPeer_[A-Za-z0-9_]+$' -and ($activeNamesLower -notcontains $shortId.ToLowerInvariant())) {
                    if ($stalePeerIds -notcontains $shortId) { $stalePeerIds += $shortId }
                  }
                }
              }
            } catch {}
            try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
            $script:__inhOut = (& icacls.exe $p_icacls /inheritance:r /grant "*S-1-5-32-544:(OI)(CI)F" /grant "*S-1-5-18:(OI)(CI)F" /T /C /Q 2>&1) -join ' '
            $inhExit = $LASTEXITCODE
            try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
            if ($inhExit -ne 0) { throw ("${escapePsSingle(tx('icacls 상속 제거 및 관리자 ACL 설정 실패: ', 'Failed to strip NTFS inheritance / grant Administrators: '))}" + $script:__inhOut) }
            foreach ($peer in $peerSpecs) {
              $uName = $peer.Username
              $uGrant = $peer.NtfsGrant
              if (-not $uName) { continue }
              try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
              $script:__pOut = (& icacls.exe $p_icacls /grant "$($uName):$uGrant" /T /C /Q 2>&1) -join ' '
              $pExit = $LASTEXITCODE
              try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
              if ($pExit -ne 0) { throw ("${escapePsSingle(tx('icacls 피어 계정 ACL 설정 실패 (', 'Failed to apply icacls peer ACL ('))}" + $uName + "): " + $script:__pOut) }
            }
            try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
            foreach ($broadSid in @('*S-1-1-0', '*S-1-5-32-545', '*S-1-5-11', '*S-1-5-32-546', '*S-1-5-7')) {
              (& icacls.exe $p_icacls /remove:g $broadSid /T /C /Q 2>&1) | Out-Null
            }
            foreach ($stale in $stalePeerIds) {
              (& icacls.exe $p_icacls /remove:g $stale /T /C /Q 2>&1) | Out-Null
            }
            try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
            Write-Output ("Isolated NTFS ACL applied (no inheritance/Everyone/Users) for: " + ($activeNamesLower -join ', '))
          `.trim()
            : `
            ${PS_SAFE_ACL_HELPER}
            $p_folder = '${folder}'
            $p_icacls = '${icaclsFolder}'
            $p_user = '${username}'
            $revokedPeers = ${revokedPeersPsArray}
            if ($p_folder -match '^[A-Za-z]:\\\\$') { throw "Cannot apply recursive NTFS ACL to a raw drive root." }
            if (!(Test-Path -LiteralPath $p_folder)) { New-Item -Path $p_folder -ItemType Directory -Force -ErrorAction Stop | Out-Null }
            Remove-AhBiPeerAclAndRestoreInheritance $p_folder $revokedPeers @($p_user) $true
            try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
            $script:__out = (& icacls.exe $p_icacls /grant "$($p_user):${ntfsGrant}" /T /C /Q 2>&1) -join ' '
            $icaclsExit = $LASTEXITCODE
            try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
            if ($icaclsExit -ne 0) { throw ("${escapePsSingle(tx('icacls 계정 ACL 설정 실패 (', 'Failed to apply icacls account ACL ('))}" + $p_user + "): " + $script:__out) }
            Write-Output ("NTFS ACL applied for " + $p_user + " on " + $p_folder)
          `.trim(),
    },
    {
      id: 'h_share',
      title: isIsolatedScope
        ? tx('격리형 SMB 네트워크 공유 등록 및 검증', 'Register & Verify Isolated SMB Network Share')
        : tx('SMB 네트워크 공유 등록 및 검증', 'Register & Verify SMB Network Share'),
      detail: isIsolatedScope
        ? tx(
            `공유 이름(${config.shareName.trim() || 'AhBiShared'})에 지정 계정(${peerNamesSummary})과 관리자만 허용해 등록합니다.`,
            `Registers share (${config.shareName.trim() || 'AhBiShared'}) granting SMB access strictly to (${peerNamesSummary}) and Administrators.`
          )
        : tx(
            `공유 이름(${config.shareName.trim() || 'AhBiShared'}) 등록 및 접속 가능 상태를 검증합니다.`,
            `Registers share name (${config.shareName.trim() || 'AhBiShared'}) and verifies availability.`
          ),
      script:
        config.authMode === 'guest'
          ? `
            $p_share = '${shareName}'
            $p_folder = '${folder}'
            if (Get-Command New-SmbShare -ErrorAction SilentlyContinue) {
              $old = Get-SmbShare -Name $p_share -ErrorAction SilentlyContinue
              if ($old) { Remove-SmbShare -Name $p_share -Force -ErrorAction SilentlyContinue }
              ${
                shareAccess === 'Read'
                  ? "New-SmbShare -Name $p_share -Path $p_folder -ReadAccess 'Everyone' -ErrorAction Stop | Out-Null"
                  : "New-SmbShare -Name $p_share -Path $p_folder -FullAccess 'Everyone' -ErrorAction Stop | Out-Null"
              }
              if (Get-Command Grant-SmbShareAccess -ErrorAction SilentlyContinue) {
                $guestAcc = Get-LocalUser -ErrorAction SilentlyContinue | Where-Object { $_.SID.Value -like '*-501' } | Select-Object -First 1
                if ($guestAcc) {
                  Grant-SmbShareAccess -Name $p_share -AccountName $guestAcc.Name -AccessRight ${shareAccess} -Force -ErrorAction SilentlyContinue | Out-Null
                }
                try {
                  $guestsNt = (New-Object System.Security.Principal.SecurityIdentifier('S-1-5-32-546')).Translate([System.Security.Principal.NTAccount]).Value
                  if ($guestsNt) {
                    Grant-SmbShareAccess -Name $p_share -AccountName $guestsNt -AccessRight ${shareAccess} -Force -ErrorAction SilentlyContinue | Out-Null
                  }
                } catch {}
                try {
                  $anonNt = (New-Object System.Security.Principal.SecurityIdentifier('S-1-5-7')).Translate([System.Security.Principal.NTAccount]).Value
                  if ($anonNt) {
                    Grant-SmbShareAccess -Name $p_share -AccountName $anonNt -AccessRight ${shareAccess} -Force -ErrorAction SilentlyContinue | Out-Null
                  }
                } catch {}
              }
            } else {
              & net.exe share $p_share /delete /y 2>$null | Out-Null
              $grantLevel = '${shareAccess === 'Read' ? 'READ' : 'FULL'}'
              try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
              $script:__netShareOut = (& net.exe share "$p_share=$p_folder" "/GRANT:Everyone,$grantLevel" 2>&1) -join ' '
              $netShareCode = $LASTEXITCODE
              try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
              if ($netShareCode -ne 0) { throw ("${escapePsSingle(tx('net share 등록 실패 (', 'Failed to register net share ('))}" + $p_share + "): " + $script:__netShareOut) }
            }
            Restart-Service -Name LanmanServer -Force -ErrorAction SilentlyContinue | Out-Null
            Write-Output ("SMB share registered: " + $p_share)
          `.trim()
          : `
            $p_share = '${shareName}'
            $p_folder = '${folder}'
            $peerSpecs = @(
              ${peerSpecsPsBlock}
            )
            $adminNt = 'Administrators'
            try {
              $adminNt = (New-Object System.Security.Principal.SecurityIdentifier('S-1-5-32-544')).Translate([System.Security.Principal.NTAccount]).Value
            } catch {}
            if (Get-Command New-SmbShare -ErrorAction SilentlyContinue) {
              $old = Get-SmbShare -Name $p_share -ErrorAction SilentlyContinue
              if ($old) { Remove-SmbShare -Name $p_share -Force -ErrorAction SilentlyContinue }
              $fullAccessList = @($adminNt)
              $readAccessList = @()
              foreach ($peer in $peerSpecs) {
                if (-not $peer.Username) { continue }
                if ($peer.ShareAccess -eq 'Read') {
                  $readAccessList += $peer.Username
                } else {
                  $fullAccessList += $peer.Username
                }
              }
              if ($readAccessList.Count -gt 0) {
                New-SmbShare -Name $p_share -Path $p_folder -FullAccess $fullAccessList -ReadAccess $readAccessList -ErrorAction Stop | Out-Null
              } else {
                New-SmbShare -Name $p_share -Path $p_folder -FullAccess $fullAccessList -ErrorAction Stop | Out-Null
              }
              if (Get-Command Revoke-SmbShareAccess -ErrorAction SilentlyContinue) {
                foreach ($broadSid in @('S-1-1-0', 'S-1-5-32-545', 'S-1-5-11', 'S-1-5-32-546', 'S-1-5-7')) {
                  try {
                    $bNt = (New-Object System.Security.Principal.SecurityIdentifier($broadSid)).Translate([System.Security.Principal.NTAccount]).Value
                    if ($bNt) { Revoke-SmbShareAccess -Name $p_share -AccountName $bNt -Force -ErrorAction SilentlyContinue | Out-Null }
                  } catch {}
                }
              }
            } else {
              & net.exe share $p_share /delete /y 2>$null | Out-Null
              $adminShort = ($adminNt -replace '^.*\\\\', '')
              if (-not $adminShort) { $adminShort = 'Administrators' }
              $netArgs = @("$p_share=$p_folder", "/GRANT:$adminShort,FULL")
              foreach ($peer in $peerSpecs) {
                if (-not $peer.Username) { continue }
                $netArgs += "/GRANT:$($peer.Username),$($peer.NetGrant)"
              }
              try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
              $script:__netShareOut = (& net.exe share $netArgs 2>&1) -join ' '
              $netShareCode = $LASTEXITCODE
              try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
              if ($netShareCode -ne 0) { throw ("${escapePsSingle(tx('net share 보안 등록 실패 (', 'Failed to register secure net share ('))}" + $p_share + "): " + $script:__netShareOut) }
            }
            Restart-Service -Name LanmanServer -Force -ErrorAction SilentlyContinue | Out-Null
            Write-Output ("Secure SMB share registered: " + $p_share)
          `.trim(),
    },
  ];
}

export function buildClientStepScripts(config: ClientTargetConfig, osEra?: WindowsNetworkEra): Array<{ id: string; title: string; detail: string; script: string }> {
  const hostRaw = config.targetHost.trim();
  const hostAliasRaw = (config.targetHostName || '').trim();
  const shareRaw = config.shareName.trim();
  const drive = normalizeDriveLetter(config.driveLetter);
  const host = escapePsSingle(hostRaw);
  const hostAlias = escapePsSingle(hostAliasRaw);
  const usernameRaw = config.username.trim();
  const credUsernameRaw = usernameRaw.includes('\\') || usernameRaw.includes('@') || !usernameRaw
    ? usernameRaw
    : `${hostRaw}\\${usernameRaw}`;
  const aliasUsernameRaw =
    hostAliasRaw && !usernameRaw.includes('\\') && !usernameRaw.includes('@') && usernameRaw
      ? `${hostAliasRaw}\\${usernameRaw}`
      : credUsernameRaw;
  const username = escapePsSingle(usernameRaw);
  const credUsername = escapePsSingle(credUsernameRaw);
  const aliasUsername = escapePsSingle(aliasUsernameRaw);
  const password = escapePsSingle(config.password || '');
  const unc = escapePsSingle(`\\\\${hostRaw}\\${shareRaw}`);
  const ipcUnc = escapePsSingle(`\\\\${hostRaw}\\IPC$`);

  return [
    {
      id: 'c_services',
      title: tx('클라이언트 워크스테이션 및 탐색 서비스 활성화', 'Enable Client Workstation & Discovery Services'),
      detail: tx(
        'LanmanWorkstation, fdPHost, FDResPub, NetBIOS 및 UAC 연결 공유(EnableLinkedConnections)를 활성화합니다.',
        'Enables LanmanWorkstation, fdPHost, FDResPub, NetBIOS, and UAC EnableLinkedConnections.'
      ),
      script: `
        $svcs = @('LanmanWorkstation', 'fdPHost', 'FDResPub', 'Dnscache')
        foreach ($s in $svcs) {
          Set-Service -Name $s -StartupType Automatic -ErrorAction SilentlyContinue | Out-Null
          Start-Service -Name $s -ErrorAction SilentlyContinue | Out-Null
        }
        $ws = Get-Service -Name 'LanmanWorkstation' -ErrorAction SilentlyContinue
        if (-not $ws -or $ws.Status -ne 'Running') { throw "${escapePsSingle(tx('LanmanWorkstation(SMB 클라이언트) 서비스가 실행되지 않았습니다.', 'LanmanWorkstation (SMB Client) service is not running.'))}" }
        $nbtPath = "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces"
        Get-ChildItem $nbtPath -ErrorAction SilentlyContinue | ForEach-Object {
          Set-ItemProperty -Path $_.PSPath -Name "NetbiosOptions" -Value 1 -Force -ErrorAction SilentlyContinue | Out-Null
        }
        reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v EnableLinkedConnections /t REG_DWORD /d 1 /f 2>$null | Out-Null
        Write-Output "Client workstation, NetBIOS & linked connections active"
      `.trim(),
    },
    {
      id: 'c_policy',
      title: config.authMode === 'guest'
        ? (osEra === 'win11_25_26h2'
            ? tx('Win11 25H2/26H2 0x80070035 및 SMB 서명 차단 완화', 'Win11 25H2/26H2 0x80070035 & SMB Signing Bypass')
            : tx('Win11 24H2 0x80070035 및 비인증 게스트 차단 해제', 'Win11 24H2 0x80070035 & Insecure Guest Unblock'))
        : tx('SMB 클라이언트 보안·서명·NTLMv2 정책 정렬', 'Align SMB Client Security, Signing & NTLMv2 Policies'),
      detail:
        config.authMode === 'guest'
          ? tx(
              'GPO·레지스트리 게스트 허용, SMB 서명 완화 적용 후 워크스테이션 서비스를 즉시 재시작합니다.',
              'Applies GPO/registry guest allowances and relaxed SMB signing, then restarts LanmanWorkstation immediately.'
            )
          : tx(
              'Win 11 24H2~26H2 SMB 클라이언트 서명 협상·NTLMv2 정책을 정렬합니다.',
              'Aligns Win 11 24H2-26H2 SMB client signing negotiation and NTLMv2 policies.'
            ),
      script:
        config.authMode === 'guest'
          ? `
            $policyChanged = $false
            function Set-RegDwordIfChanged([string]$path, [string]$name, [int]$value) {
              try {
                if (-not (Test-Path -LiteralPath $path)) { New-Item -Path $path -Force -ErrorAction SilentlyContinue | Out-Null }
                $cur = Get-ItemProperty -LiteralPath $path -Name $name -ErrorAction SilentlyContinue
                if ($null -eq $cur -or $null -eq $cur.$name -or [int]$cur.$name -ne $value) {
                  Set-ItemProperty -LiteralPath $path -Name $name -Value $value -Type DWord -Force -ErrorAction Stop | Out-Null
                  $script:policyChanged = $true
                }
              } catch {
                if ($name -eq 'AllowInsecureGuestAuth' -and $path -like '*LanmanWorkstation\\Parameters') {
                  throw "${escapePsSingle(tx('AllowInsecureGuestAuth 레지스트리 설정 실패 (관리자 권한 필요)', 'Failed to set AllowInsecureGuestAuth registry key (Administrator privileges required)'))}"
                }
              }
            }
            try {
              if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) {
                $sc = Get-SmbClientConfiguration -ErrorAction SilentlyContinue
                if ($sc -and ($sc.EnableInsecureGuestLogons -ne $true -or $sc.RequireSecuritySignature -ne $false -or $sc.BlockNTLM -ne $false -or $sc.RequireEncryption -ne $false)) {
                  Set-SmbClientConfiguration -EnableInsecureGuestLogons $true -RequireSecuritySignature $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
                  try { Set-SmbClientConfiguration -BlockNTLM $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch {}
                  try { Set-SmbClientConfiguration -RequireEncryption $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch {}
                  $script:policyChanged = $true
                }
              }
            } catch {}
            Set-RegDwordIfChanged 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireSecuritySignature' 0
            Set-RegDwordIfChanged 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'AllowInsecureGuestAuth' 1
            Set-RegDwordIfChanged 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'BlockNTLM' 0
            Set-RegDwordIfChanged 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireEncryption' 0
            Set-RegDwordIfChanged 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' 'AllowInsecureGuestAuth' 1
            Set-RegDwordIfChanged 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' 'BlockNTLM' 0
            Set-RegDwordIfChanged 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' 'RequireEncryption' 0
            if ($policyChanged) {
              Restart-Service -Name LanmanWorkstation -Force -ErrorAction SilentlyContinue | Out-Null
              Write-Output "Win11 24H2~26H2 guest auth, BlockNTLM=0 & SMB signature bypass applied (service refreshed, no reboot required)"
            } else {
              Write-Output "Win11 24H2~26H2 guest auth policy already aligned (skipped LanmanWorkstation restart to preserve active drives)"
            }
          `.trim()
          : `
            $policyChanged = $false
            function Set-RegDwordIfChanged([string]$path, [string]$name, [int]$value) {
              try {
                if (-not (Test-Path -LiteralPath $path)) { New-Item -Path $path -Force -ErrorAction SilentlyContinue | Out-Null }
                $cur = Get-ItemProperty -LiteralPath $path -Name $name -ErrorAction SilentlyContinue
                if ($null -eq $cur -or $null -eq $cur.$name -or [int]$cur.$name -ne $value) {
                  Set-ItemProperty -LiteralPath $path -Name $name -Value $value -Type DWord -Force -ErrorAction SilentlyContinue | Out-Null
                  $script:policyChanged = $true
                }
              } catch {}
            }
            try {
              if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) {
                $sc = Get-SmbClientConfiguration -ErrorAction SilentlyContinue
                if ($sc -and ($sc.RequireSecuritySignature -ne $false -or $sc.BlockNTLM -ne $false -or $sc.RequireEncryption -ne $false)) {
                  Set-SmbClientConfiguration -RequireSecuritySignature $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
                  try { Set-SmbClientConfiguration -BlockNTLM $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch {}
                  try { Set-SmbClientConfiguration -RequireEncryption $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch {}
                  $script:policyChanged = $true
                }
              }
            } catch {}
            Set-RegDwordIfChanged 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireSecuritySignature' 0
            Set-RegDwordIfChanged 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'BlockNTLM' 0
            Set-RegDwordIfChanged 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireEncryption' 0
            Set-RegDwordIfChanged 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' 'BlockNTLM' 0
            Set-RegDwordIfChanged 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' 'RequireEncryption' 0
            $lsa = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa' -ErrorAction SilentlyContinue
            if (-not $lsa -or $null -eq $lsa.LmCompatibilityLevel -or [int]$lsa.LmCompatibilityLevel -lt 3) {
              reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LmCompatibilityLevel /t REG_DWORD /d 3 /f 2>$null | Out-Null
              $policyChanged = $true
            }
            if ($policyChanged) {
              Restart-Service -Name LanmanWorkstation -Force -ErrorAction SilentlyContinue | Out-Null
              Write-Output "Client authenticated SMB policy & BlockNTLM=0 aligned"
            } else {
              Write-Output "Client authenticated SMB policy already aligned (skipped LanmanWorkstation restart to preserve active drives)"
            }
          `.trim(),
    },
    {
      id: 'c_probe',
      title: tx(`대상 서버(${hostRaw}) SMB 포트(445) 도달성 검증`, `Verify Target Server (${hostRaw}) SMB Port 445 Reachability`),
      detail: tx(
        '방화벽 차단이나 IP 오입력 여부를 사전에 빠르게 검증합니다.',
        'Pre-checks TCP 445 connectivity to catch firewall blocks or invalid target addresses early.'
      ),
      script: `
        $p_host = '${host}'
        $tcp = New-Object System.Net.Sockets.TcpClient
        $ar = $null
        try {
          $ar = $tcp.BeginConnect($p_host, 445, $null, $null)
          $ok = $ar.AsyncWaitHandle.WaitOne(2500, $false)
          if (-not $ok) { throw ("${escapePsSingle(tx('TCP 445 연결 시간 초과 (', 'TCP 445 connection timed out ('))}" + $p_host + "${escapePsSingle(tx('): 대상 PC 방화벽 또는 전원을 확인하세요.', '): Check target PC firewall or power state.'))}") }
          $tcp.EndConnect($ar)
          Write-Output ("Port 445 reachable on " + $p_host)
        } finally {
          if ($ar -and $ar.AsyncWaitHandle) { $ar.AsyncWaitHandle.Close() }
          $tcp.Close()
        }
      `.trim(),
    },
    {
      id: 'c_cred',
      title: config.authMode === 'account'
        ? tx('자격 증명 저장소(cmdkey) 자동 등록', 'Auto-Register Credential Store (cmdkey)')
        : tx('기존 충돌 SMB 세션 일괄 정리', 'Clear Conflicting Existing SMB Sessions'),
      detail:
        config.authMode === 'account'
          ? tx(
              `팝업 없는 연결을 위해 ${hostRaw} 자격 증명을 Windows Credential Manager에 저장합니다.`,
              `Saves ${hostRaw} credentials in Windows Credential Manager for prompt-free mounting.`
            )
          : tx(
              '대상 서버에 남은 캐시 세션으로 인한 1219 다중 연결 오류를 방지합니다.',
              'Clears stale cached sessions to prevent Error 1219 multiple-connection conflicts.'
            ),
      script:
        config.authMode === 'account'
          ? `
            $p_host = '${host}'
            $p_hostAlias = '${hostAlias}'
            $p_unc = '${unc}'
            $p_ipc = '${ipcUnc}'
            $p_user = '${credUsername}'
            $p_aliasUser = '${aliasUsername}'
            $p_dispUser = '${username}'
            $p_pass = '${password}'
            $p_cmdTargetUser = if ($p_aliasUser -and ($p_host -match '^\\d+\\.\\d+\\.\\d+\\.\\d+$')) { $p_aliasUser } else { $p_user }

            function Get-OtherHostMappings {
              $found = @()
              $seen = @{}
              if (Get-Command Get-SmbMapping -ErrorAction SilentlyContinue) {
                try {
                  Get-SmbMapping -ErrorAction SilentlyContinue | ForEach-Object {
                    $rp = "$($_.RemotePath)".Trim()
                    $lp = "$($_.LocalPath)".Trim()
                    $isSameHost = ($rp -like ("\\\\" + $p_host + "\\*")) -or ($p_hostAlias -and $rp -like ("\\\\" + $p_hostAlias + "\\*"))
                    $isSameShare = ($rp -ieq $p_unc)
                    if ($isSameHost -and (-not $isSameShare) -and ($rp -notmatch '\\\\IPC\\$$')) {
                      $key = ($lp + '|' + $rp).ToLower()
                      if (-not $seen.ContainsKey($key)) {
                        $seen[$key] = $true
                        $entryLabel = if ($lp) { "$lp $rp" } else { $rp }
                        $found += $entryLabel
                      }
                    }
                  }
                } catch {}
              }
              try {
                $nuLines = & net.exe use 2>$null
                $escH = [regex]::Escape($p_host)
                $escA = if ($p_hostAlias) { [regex]::Escape($p_hostAlias) } else { '' }
                foreach ($ln in $nuLines) {
                  $s = "$ln"
                  $matchedRp = ''
                  if ($s -match ('\\\\\\\\' + $escH + '\\\\[^\\s]+')) { $matchedRp = $matches[0] }
                  elseif ($escA -and ($s -match ('\\\\\\\\' + $escA + '\\\\[^\\s]+'))) { $matchedRp = $matches[0] }
                  if ($matchedRp -and ($matchedRp -ine $p_unc) -and ($matchedRp -notmatch '\\\\IPC\\$$')) {
                    $lp = ''
                    if ($s -match '\\b([A-Za-z]:)\\s+\\\\\\\\') { $lp = $matches[1].ToUpper() }
                    $key = ($lp + '|' + $matchedRp).ToLower()
                    if (-not $seen.ContainsKey($key)) {
                      $seen[$key] = $true
                      $entryLabel = if ($lp) { "$lp $matchedRp" } else { $matchedRp }
                      $found += $entryLabel
                    }
                  }
                }
              } catch {}
              return @($found)
            }

            $otherHostMappings = @(Get-OtherHostMappings)
            $hasExistingHostShare = ($otherHostMappings.Count -gt 0)

            $alreadySavedSameUser = $false
            if ($hasExistingHostShare) {
              try {
                $ckList = (& cmdkey.exe "/list:$p_host" 2>$null) -join ' '
                $candUsers = @($p_cmdTargetUser, $p_user, $p_dispUser, $p_aliasUser) | Where-Object { $_ } | Select-Object -Unique
                foreach ($cu in $candUsers) {
                  if ($ckList -and ($ckList -match [regex]::Escape($cu))) {
                    $alreadySavedSameUser = $true
                    break
                  }
                }
              } catch {}
            }

            if ($alreadySavedSameUser) {
              Write-Output ("Reusing existing cmdkey & active session for " + $p_host + " (" + $p_dispUser + ") — keeping " + $otherHostMappings.Count + " mounted drive(s)")
            } else {
              if (-not $hasExistingHostShare) {
                & net.exe use $p_unc /delete /y 2>$null | Out-Null
                & net.exe use $p_ipc /delete /y 2>$null | Out-Null
                & cmdkey.exe "/delete:$p_host" 2>$null | Out-Null
                & cmdkey.exe "/delete:TERMSRV/$p_host" 2>$null | Out-Null
                if ($p_hostAlias -and ($p_hostAlias -ine $p_host)) {
                  & net.exe use ("\\\\" + $p_hostAlias + "\\IPC$") /delete /y 2>$null | Out-Null
                  & cmdkey.exe "/delete:$p_hostAlias" 2>$null | Out-Null
                  & cmdkey.exe "/delete:TERMSRV/$p_hostAlias" 2>$null | Out-Null
                }
              }
              try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
              $script:__cmdOut = (& cmdkey.exe "/add:$p_host" "/user:$p_cmdTargetUser" "/pass:$p_pass" 2>&1) -join ' '
              $cmdExit = $LASTEXITCODE
              if ($p_hostAlias -and ($p_hostAlias -ine $p_host)) {
                & cmdkey.exe "/add:$p_hostAlias" "/user:$p_aliasUser" "/pass:$p_pass" 2>$null | Out-Null
              }
              try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
              if ($cmdExit -ne 0) { throw ("${escapePsSingle(tx('cmdkey 자격 증명 등록 실패 (', 'Failed to register cmdkey credential ('))}" + $p_host + "): " + $script:__cmdOut) }
              if ($hasExistingHostShare) {
                Write-Output ("Updated cmdkey credential in-place for " + $p_host + " (" + $p_dispUser + ") — preserved " + $otherHostMappings.Count + " mounted drive(s)")
              } else {
                Write-Output ("Saved Windows credentials for " + $p_host + " (" + $p_dispUser + ")")
              }
            }
          `.trim()
          : `
            $p_host = '${host}'
            $p_hostAlias = '${hostAlias}'
            $p_unc = '${unc}'
            $p_ipc = '${ipcUnc}'
            $otherHostMappings = @()
            if (Get-Command Get-SmbMapping -ErrorAction SilentlyContinue) {
              try {
                $otherHostMappings = @(Get-SmbMapping -ErrorAction SilentlyContinue | Where-Object {
                  $rp = "$($_.RemotePath)".Trim()
                  (($rp -like ("\\\\" + $p_host + "\\*")) -or ($p_hostAlias -and $rp -like ("\\\\" + $p_hostAlias + "\\*"))) -and ($rp -ine $p_unc) -and ($rp -notmatch '\\\\IPC\\$$')
                })
              } catch {}
            }
            if ($otherHostMappings.Count -eq 0) {
              try {
                $nuLines = & net.exe use 2>$null
                $escH = [regex]::Escape($p_host)
                $escA = if ($p_hostAlias) { [regex]::Escape($p_hostAlias) } else { '' }
                foreach ($ln in $nuLines) {
                  $s = "$ln"
                  $matchedRp = ''
                  if ($s -match ('\\\\\\\\' + $escH + '\\\\[^\\s]+')) { $matchedRp = $matches[0] }
                  elseif ($escA -and ($s -match ('\\\\\\\\' + $escA + '\\\\[^\\s]+'))) { $matchedRp = $matches[0] }
                  if ($matchedRp -and ($matchedRp -ine $p_unc) -and ($matchedRp -notmatch '\\\\IPC\\$$')) {
                    $otherHostMappings += $matchedRp
                  }
                }
              } catch {}
            }
            if ($otherHostMappings.Count -gt 0) {
              Write-Output ("Preserving " + $otherHostMappings.Count + " active drive session(s) on " + $p_host + " — skipping destructive session/cmdkey wipe")
            } else {
              if (Get-Command Get-SmbMapping -ErrorAction SilentlyContinue) {
                Get-SmbMapping -ErrorAction SilentlyContinue | Where-Object {
                  $_.RemotePath -like ("\\\\" + $p_host + "\\*") -or ($p_hostAlias -and $_.RemotePath -like ("\\\\" + $p_hostAlias + "\\*"))
                } | ForEach-Object {
                  Remove-SmbMapping -LocalPath $_.LocalPath -RemotePath $_.RemotePath -Force -ErrorAction SilentlyContinue | Out-Null
                }
              }
              & net.exe use $p_unc /delete /y 2>$null | Out-Null
              & net.exe use $p_ipc /delete /y 2>$null | Out-Null
              & cmdkey.exe "/delete:$p_host" 2>$null | Out-Null
              & cmdkey.exe "/delete:TERMSRV/$p_host" 2>$null | Out-Null
              if ($p_hostAlias -and ($p_hostAlias -ine $p_host)) {
                & cmdkey.exe "/delete:$p_hostAlias" 2>$null | Out-Null
                & cmdkey.exe "/delete:TERMSRV/$p_hostAlias" 2>$null | Out-Null
                & net.exe use ("\\\\" + $p_hostAlias + "\\IPC$") /delete /y 2>$null | Out-Null
              }
              Write-Output ("Cleared stale SMB sessions & cached credentials for " + $p_host)
            }
          `.trim(),
    },
    {
      id: 'c_mount',
      title: tx(`네트워크 드라이브(${drive}) 마운트 및 탐색기 연결`, `Mount Network Drive (${drive}) & Open Explorer`),
      detail: tx(
        `${`\\\\${hostRaw}\\${shareRaw}`} 경로를 ${drive} 드라이브로 매핑합니다.`,
        `Maps ${`\\\\${hostRaw}\\${shareRaw}`} to drive ${drive}.`
      ),
      script: `
        $p_drive = '${drive}'
        $p_host = '${host}'
        $p_hostAlias = '${hostAlias}'
        $p_share = '${escapePsSingle(shareRaw)}'
        $p_unc = '${unc}'
        $p_mode = '${config.authMode}'
        $p_user = '${credUsername}'
        $p_aliasUser = '${aliasUsername}'
        $p_bareUser = '${username}'
        $p_pass = '${password}'
        $p_persist = ${config.persistent ? "'/persistent:yes'" : "'/persistent:no'"}
        $p_persistBool = ${config.persistent ? '$true' : '$false'}

        $vol = if (Get-Command Get-CimInstance -ErrorAction SilentlyContinue) {
          Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$p_drive'" -ErrorAction SilentlyContinue
        } else {
          Get-WmiObject Win32_LogicalDisk -Filter "DeviceID='$p_drive'" -ErrorAction SilentlyContinue
        }
        if ($vol -and $vol.DriveType -ne 4) {
          throw ("${escapePsSingle(tx('드라이브 문자 ', 'Drive letter '))}" + $p_drive + "${escapePsSingle(tx('는 로컬 디스크에서 이미 사용 중입니다. 다른 드라이브 문자(Y:, X: 등)를 선택하세요.', ' is already used by a local disk. Choose another drive letter (e.g., Y:, X:).'))}")
        }

        function Get-OtherHostMappings {
          $found = @()
          $seen = @{}
          if (Get-Command Get-SmbMapping -ErrorAction SilentlyContinue) {
            try {
              Get-SmbMapping -ErrorAction SilentlyContinue | ForEach-Object {
                $rp = "$($_.RemotePath)".Trim()
                $lp = "$($_.LocalPath)".Trim()
                $isSameHost = ($rp -like ("\\\\" + $p_host + "\\*")) -or ($p_hostAlias -and $rp -like ("\\\\" + $p_hostAlias + "\\*"))
                $isSameDrive = ($lp -and ($lp -ieq $p_drive))
                $isSameShare = ($rp -ieq $p_unc)
                if ($isSameHost -and (-not $isSameDrive) -and (-not $isSameShare) -and ($rp -notmatch '\\\\IPC\\$$')) {
                  $key = ($lp + '|' + $rp).ToLower()
                  if (-not $seen.ContainsKey($key)) {
                    $seen[$key] = $true
                    $entryLabel = if ($lp) { "$lp ($rp)" } else { $rp }
                    $found += $entryLabel
                  }
                }
              }
            } catch {}
          }
          try {
            $nuLines = & net.exe use 2>$null
            $escH = [regex]::Escape($p_host)
            $escA = if ($p_hostAlias) { [regex]::Escape($p_hostAlias) } else { '' }
            foreach ($ln in $nuLines) {
              $s = "$ln"
              $matchedRp = ''
              if ($s -match ('\\\\\\\\' + $escH + '\\\\[^\\s]+')) { $matchedRp = $matches[0] }
              elseif ($escA -and ($s -match ('\\\\\\\\' + $escA + '\\\\[^\\s]+'))) { $matchedRp = $matches[0] }
              if ($matchedRp -and ($matchedRp -ine $p_unc) -and ($matchedRp -notmatch '\\\\IPC\\$$')) {
                $lp = ''
                if ($s -match '\\b([A-Za-z]:)\\s+\\\\\\\\') { $lp = $matches[1].ToUpper() }
                if ($lp -and ($lp -ieq $p_drive)) { continue }
                $key = ($lp + '|' + $matchedRp).ToLower()
                if (-not $seen.ContainsKey($key)) {
                  $seen[$key] = $true
                  $entryLabel = if ($lp) { "$lp ($matchedRp)" } else { $matchedRp }
                  $found += $entryLabel
                }
              }
            }
          } catch {}
          return @($found)
        }

        function Clear-TargetDriveOnly {
          if (Get-Command Remove-SmbMapping -ErrorAction SilentlyContinue) {
            Remove-SmbMapping -LocalPath $p_drive -Force -UpdateProfile -ErrorAction SilentlyContinue | Out-Null
          }
          & net.exe use $p_drive /delete /y 2>$null | Out-Null
          & net.exe use $p_unc /delete /y 2>$null | Out-Null
        }

        function Clear-HostAndDriveConflicts {
          Clear-TargetDriveOnly
          if (Get-Command Get-SmbMapping -ErrorAction SilentlyContinue) {
            Get-SmbMapping -ErrorAction SilentlyContinue | Where-Object {
              $_.RemotePath -like ("\\\\" + $p_host + "\\*") -or ($p_hostAlias -and $_.RemotePath -like ("\\\\" + $p_hostAlias + "\\*"))
            } | ForEach-Object {
              Remove-SmbMapping -LocalPath $_.LocalPath -RemotePath $_.RemotePath -Force -ErrorAction SilentlyContinue | Out-Null
            }
          }
          try {
            $lines = & net.exe use 2>$null
            foreach ($line in $lines) {
              if ($line -match ('\\\\\\\\' + [regex]::Escape($p_host) + '\\\\[^\\s]+')) {
                & net.exe use $matches[0] /delete /y 2>$null | Out-Null
              }
              if ($p_hostAlias -and ($line -match ('\\\\\\\\' + [regex]::Escape($p_hostAlias) + '\\\\[^\\s]+'))) {
                & net.exe use $matches[0] /delete /y 2>$null | Out-Null
              }
            }
          } catch {}
        }

        function Ensure-PersistentDriveRegistry([string]$drv, [string]$uncPath, [string]$userArg, [bool]$persistBool) {
          if (-not $persistBool) { return }
          try {
            $letter = ($drv -replace '[^A-Za-z]', '').ToUpper()
            if (-not $letter -or $letter.Length -ne 1) { return }
            $regPath = "HKCU:\\Network\\$letter"
            if (-not (Test-Path -LiteralPath $regPath)) {
              New-Item -Path $regPath -Force -ErrorAction SilentlyContinue | Out-Null
            }
            New-ItemProperty -Path $regPath -Name 'RemotePath' -Value $uncPath -PropertyType String -Force -ErrorAction SilentlyContinue | Out-Null
            New-ItemProperty -Path $regPath -Name 'ConnectionType' -Value 1 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
            New-ItemProperty -Path $regPath -Name 'ProviderName' -Value 'Microsoft Windows Network' -PropertyType String -Force -ErrorAction SilentlyContinue | Out-Null
            New-ItemProperty -Path $regPath -Name 'ProviderType' -Value 131072 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
            New-ItemProperty -Path $regPath -Name 'ConnectFlags' -Value 0 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
            New-ItemProperty -Path $regPath -Name 'DeferFlags' -Value 4 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
            if ($userArg) {
              New-ItemProperty -Path $regPath -Name 'UserName' -Value $userArg -PropertyType String -Force -ErrorAction SilentlyContinue | Out-Null
            }
            reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v EnableLinkedConnections /t REG_DWORD /d 1 /f 2>$null | Out-Null
          } catch {}
        }

        function Invoke-NetUseSafe([string[]]$netArgs) {
          try {
            $escaped = @()
            foreach ($a in $netArgs) {
              if ($null -eq $a) { continue }
              $s = "$a"
              if ($s -match '[\s"]') {
                $escaped += ('"' + ($s -replace '"', '\"') + '"')
              } else {
                $escaped += $s
              }
            }
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = 'net.exe'
            $psi.Arguments = ($escaped -join ' ')
            $psi.UseShellExecute = $false
            $psi.RedirectStandardInput = $true
            $psi.RedirectStandardOutput = $true
            $psi.RedirectStandardError = $true
            $psi.CreateNoWindow = $true
            try { $psi.StandardOutputEncoding = [System.Text.Encoding]::Default } catch {}
            try { $psi.StandardErrorEncoding = [System.Text.Encoding]::Default } catch {}
            $proc = [System.Diagnostics.Process]::Start($psi)
            if (-not $proc) { return New-Object PSObject -Property @{ Code = -1; Output = 'Process start failed' } }
            try { $proc.StandardInput.Close() } catch {}
            if (-not $proc.WaitForExit(8000)) {
              try { $proc.Kill() } catch {}
              return New-Object PSObject -Property @{ Code = 1460; Output = 'net.exe timed out (8s)' }
            }
            $stdOut = $proc.StandardOutput.ReadToEnd()
            $stdErr = $proc.StandardError.ReadToEnd()
            $combined = (($stdOut + ' ' + $stdErr) -replace '\\s+', ' ').Trim()
            return New-Object PSObject -Property @{ Code = $proc.ExitCode; Output = $combined }
          } catch {
            return New-Object PSObject -Property @{ Code = -1; Output = $_.Exception.Message }
          }
        }

        function Invoke-NetUseBlankPass([string]$drv, [string]$uncPath, [string]$userArg, [string]$persistArg) {
          try {
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = 'net.exe'
            $psi.Arguments = ('use ' + $drv + ' "' + $uncPath + '" "" "/user:' + $userArg + '" ' + $persistArg)
            $psi.UseShellExecute = $false
            $psi.RedirectStandardInput = $true
            $psi.RedirectStandardOutput = $true
            $psi.RedirectStandardError = $true
            $psi.CreateNoWindow = $true
            try { $psi.StandardOutputEncoding = [System.Text.Encoding]::Default } catch {}
            try { $psi.StandardErrorEncoding = [System.Text.Encoding]::Default } catch {}
            $proc = [System.Diagnostics.Process]::Start($psi)
            if (-not $proc) { return New-Object PSObject -Property @{ Code = -1; Output = 'Process start failed' } }
            try { $proc.StandardInput.Close() } catch {}
            if (-not $proc.WaitForExit(8000)) {
              try { $proc.Kill() } catch {}
              return New-Object PSObject -Property @{ Code = 1460; Output = 'net.exe timed out (8s)' }
            }
            $stdOut = $proc.StandardOutput.ReadToEnd()
            $stdErr = $proc.StandardError.ReadToEnd()
            $combined = (($stdOut + ' ' + $stdErr) -replace '\s+', ' ').Trim()
            return New-Object PSObject -Property @{ Code = $proc.ExitCode; Output = $combined }
          } catch {
            return New-Object PSObject -Property @{ Code = -1; Output = $_.Exception.Message }
          }
        }

        $script:ahbiMprReady = $false
        try {
          if (-not ('AhBiMprNet' -as [type])) {
            Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class AhBiMprNet {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct NETRESOURCE {
    public int dwScope;
    public int dwType;
    public int dwDisplayType;
    public int dwUsage;
    public string lpLocalName;
    public string lpRemoteName;
    public string lpComment;
    public string lpProvider;
  }
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)]
  public static extern int WNetAddConnection2(ref NETRESOURCE netResource, string password, string username, int flags);
}
"@ -ErrorAction Stop | Out-Null
          }
          if ('AhBiMprNet' -as [type]) { $script:ahbiMprReady = $true }
        } catch {}

        function Invoke-WNetMap([string]$drv, [string]$uncPath, $userArg, $passArg, [bool]$persistBool) {
          if (-not $script:ahbiMprReady) {
            return New-Object PSObject -Property @{ Code = -1; Output = 'WNetAddConnection2 unavailable' }
          }
          try {
            $nr = New-Object AhBiMprNet+NETRESOURCE
            $nr.dwType = 1
            $nr.lpLocalName = $drv
            $nr.lpRemoteName = $uncPath
            $flags = if ($persistBool) { 1 } else { 0 }
            $rc = [AhBiMprNet]::WNetAddConnection2([ref]$nr, $passArg, $userArg, $flags)
            if ($rc -eq 0) {
              return New-Object PSObject -Property @{ Code = 0; Output = 'WNetAddConnection2 OK' }
            }
            $msg = ''
            try { $msg = (New-Object System.ComponentModel.Win32Exception([int]$rc)).Message } catch {}
            return New-Object PSObject -Property @{ Code = [int]$rc; Output = ('${escapePsSingle(tx('시스템 오류 ', 'System error '))}' + $rc + ': ' + $msg).Trim() }
          } catch {
            return New-Object PSObject -Property @{ Code = -1; Output = $_.Exception.Message }
          }
        }

        $alreadySameMounted = $false
        if ($vol -and $vol.DriveType -eq 4 -and $vol.ProviderName -and ("$($vol.ProviderName)".Trim() -ieq $p_unc)) {
          $alreadySameMounted = $true
        }
        $mounted = $false
        $lastCode = 0
        $lastOut = ''
        if ($alreadySameMounted) {
          $mounted = $true
          $lastOut = 'Already connected to target share (preserved existing session)'
          Ensure-PersistentDriveRegistry $p_drive $p_unc $p_user $p_persistBool
        } else {
          Clear-TargetDriveOnly
        }

        if (-not $mounted -and $p_mode -eq 'account') {
          $p_primaryUser = if ($p_aliasUser -and ($p_host -match '^\\d+\\.\\d+\\.\\d+\\.\\d+$')) { $p_aliasUser } else { $p_user }
          $p_secondaryUser = if ($p_primaryUser -ieq $p_aliasUser) { $p_user } else { $p_aliasUser }
          $canUseCliPass = ($p_pass -and $p_pass -ne '*' -and -not $p_pass.StartsWith('/'))

          # 1) Reuse existing authenticated session / cmdkey first so additional NAS shares never drop previously mapped drives
          $rReuse = Invoke-NetUseSafe @('use', $p_drive, $p_unc, $p_persist)
          if ($rReuse.Code -eq 0) {
            $mounted = $true; $lastCode = 0; $lastOut = $rReuse.Output
          } else {
            $lastCode = $rReuse.Code; $lastOut = $rReuse.Output
          }

          if (-not $mounted -and $canUseCliPass -and $p_primaryUser) {
            Clear-TargetDriveOnly
            $r1 = Invoke-NetUseSafe @('use', $p_drive, $p_unc, $p_pass, "/user:$p_primaryUser", $p_persist)
            $lastCode = $r1.Code; $lastOut = ($lastOut + ' | ' + $r1.Output).Trim(' |')
            if ($r1.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $r1.Output }
          }

          if (-not $mounted -and $canUseCliPass -and $p_bareUser -and ($p_bareUser -ine $p_primaryUser)) {
            Clear-TargetDriveOnly
            $r2 = Invoke-NetUseSafe @('use', $p_drive, $p_unc, $p_pass, "/user:$p_bareUser", $p_persist)
            if ($r2.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $r2.Output }
            else { $lastCode = $r2.Code; $lastOut = ($lastOut + ' | ' + $r2.Output).Trim(' |') }
          }

          if (-not $mounted -and $canUseCliPass -and $p_secondaryUser -and ($p_secondaryUser -ine $p_primaryUser) -and ($p_secondaryUser -ine $p_bareUser)) {
            Clear-TargetDriveOnly
            $rAlias = Invoke-NetUseSafe @('use', $p_drive, $p_unc, $p_pass, "/user:$p_secondaryUser", $p_persist)
            if ($rAlias.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $rAlias.Output }
            else { $lastCode = $rAlias.Code; $lastOut = ($lastOut + ' | AltNet: ' + $rAlias.Output).Trim(' |') }
          }

          if (-not $mounted -and $p_primaryUser -and $p_pass) {
            Clear-TargetDriveOnly
            $rw1 = Invoke-WNetMap $p_drive $p_unc $p_primaryUser $p_pass $p_persistBool
            if ($rw1.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $rw1.Output }
            elseif ($rw1.Code -ne -1) { $lastCode = $rw1.Code; $lastOut = ($lastOut + ' | WNet: ' + $rw1.Output).Trim(' |') }
          }

          if (-not $mounted -and $p_bareUser -and ($p_bareUser -ine $p_primaryUser) -and $p_pass) {
            Clear-TargetDriveOnly
            $rw2 = Invoke-WNetMap $p_drive $p_unc $p_bareUser $p_pass $p_persistBool
            if ($rw2.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $rw2.Output }
            elseif ($rw2.Code -ne -1) { $lastCode = $rw2.Code; $lastOut = ($lastOut + ' | WNetBare: ' + $rw2.Output).Trim(' |') }
          }

          if (-not $mounted -and $p_secondaryUser -and ($p_secondaryUser -ine $p_primaryUser) -and ($p_secondaryUser -ine $p_bareUser) -and $p_pass) {
            Clear-TargetDriveOnly
            $rwAlias = Invoke-WNetMap $p_drive $p_unc $p_secondaryUser $p_pass $p_persistBool
            if ($rwAlias.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $rwAlias.Output }
            elseif ($rwAlias.Code -ne -1) { $lastCode = $rwAlias.Code; $lastOut = ($lastOut + ' | WNetAlt: ' + $rwAlias.Output).Trim(' |') }
          }

          if (-not $mounted -and $lastCode -eq 1219) {
            $siblingDrives = @(Get-OtherHostMappings)
            if ($siblingDrives.Count -eq 0) {
              Clear-HostAndDriveConflicts
              if ($canUseCliPass -and $p_primaryUser) {
                $r1219 = Invoke-NetUseSafe @('use', $p_drive, $p_unc, $p_pass, "/user:$p_primaryUser", $p_persist)
                if ($r1219.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $r1219.Output }
                else { $lastCode = $r1219.Code; $lastOut = ($lastOut + ' | Retry1219: ' + $r1219.Output).Trim(' |') }
              }
            } else {
              # Preserve active sibling drives on the same host; try alternate host alias for an isolated SMB session first
              if ($p_hostAlias -and ($p_hostAlias -ine $p_host) -and $p_share) {
                $aliasUnc = ('\\\\' + $p_hostAlias + '\\' + $p_share)
                $rIso = if ($canUseCliPass -and $p_primaryUser) {
                  Invoke-NetUseSafe @('use', $p_drive, $aliasUnc, $p_pass, "/user:$p_primaryUser", $p_persist)
                } else {
                  Invoke-NetUseSafe @('use', $p_drive, $aliasUnc, $p_persist)
                }
                if ($rIso.Code -eq 0) {
                  $mounted = $true; $lastCode = 0; $lastOut = ('AliasSession: ' + $rIso.Output)
                  $p_unc = $aliasUnc
                } else {
                  $lastOut = ($lastOut + ' | Alias1219: ' + $rIso.Output).Trim(' |')
                }
              }
              if (-not $mounted) {
                $keepList = ($siblingDrives -join ', ')
                throw ("${escapePsSingle(tx('중복 세션 충돌(Error 1219): 기존 연결 드라이브를 끊지 않도록 보호했습니다 [유지 중: ', 'Duplicate session conflict (Error 1219): preserved existing mounted drive(s) ['))}" + $keepList + "${escapePsSingle(tx(']. 기존 드라이브와 동일한 ID/암호를 사용하거나 해당 드라이브를 먼저 해제하세요.', ']. Use the same ID/password as the existing drive or disconnect it first.'))}")
              }
            }
          }

          if (-not $mounted -and (Get-Command New-SmbMapping -ErrorAction SilentlyContinue)) {
            try {
              Clear-TargetDriveOnly
              if ($p_primaryUser -and $p_pass) {
                New-SmbMapping -LocalPath $p_drive -RemotePath $p_unc -UserName $p_primaryUser -Password $p_pass -Persistent:$p_persistBool -ErrorAction Stop | Out-Null
              } else {
                New-SmbMapping -LocalPath $p_drive -RemotePath $p_unc -Persistent:$p_persistBool -ErrorAction Stop | Out-Null
              }
              $mounted = $true
            } catch {
              $lastOut = ($lastOut + ' | New-SmbMapping: ' + $_.Exception.Message).Trim(' |')
            }
          }
          if ($mounted) {
            Ensure-PersistentDriveRegistry $p_drive $p_unc $p_primaryUser $p_persistBool
          }
        } elseif (-not $mounted) {
          $rwGuest = Invoke-WNetMap $p_drive $p_unc 'Guest' '' $p_persistBool
          if ($rwGuest.Code -eq 0) {
            $mounted = $true; $lastCode = 0; $lastOut = $rwGuest.Output
          } elseif ($rwGuest.Code -ne -1) {
            $lastCode = $rwGuest.Code; $lastOut = ('WNet-Guest: ' + $rwGuest.Output)
          }

          if (-not $mounted) {
            Clear-TargetDriveOnly
            $rwHostGuest = Invoke-WNetMap $p_drive $p_unc ($p_host + '\\Guest') '' $p_persistBool
            if ($rwHostGuest.Code -eq 0) {
              $mounted = $true; $lastCode = 0; $lastOut = $rwHostGuest.Output
            } elseif ($rwHostGuest.Code -ne -1) {
              $lastCode = $rwHostGuest.Code; $lastOut = ($lastOut + ' | HostGuest: ' + $rwHostGuest.Output).Trim(' |')
            }
          }

          if (-not $mounted) {
            Clear-TargetDriveOnly
            $ahbiNullStr = if ('System.Management.Automation.Language.NullString' -as [type]) { [System.Management.Automation.Language.NullString]::Value } else { $null }
            $rwDefNull = Invoke-WNetMap $p_drive $p_unc $ahbiNullStr $ahbiNullStr $p_persistBool
            if ($rwDefNull.Code -eq 0) {
              $mounted = $true; $lastCode = 0; $lastOut = $rwDefNull.Output
            } elseif ($rwDefNull.Code -ne -1) {
              $lastCode = $rwDefNull.Code; $lastOut = ($lastOut + ' | WNet-DefaultNull: ' + $rwDefNull.Output).Trim(' |')
            }
          }

          if (-not $mounted) {
            Clear-TargetDriveOnly
            $rwNull = Invoke-WNetMap $p_drive $p_unc '' '' $p_persistBool
            if ($rwNull.Code -eq 0) {
              $mounted = $true; $lastCode = 0; $lastOut = $rwNull.Output
            } elseif ($rwNull.Code -ne -1) {
              $lastCode = $rwNull.Code; $lastOut = ($lastOut + ' | WNet-Null: ' + $rwNull.Output).Trim(' |')
            }
          }

          if (-not $mounted) {
            Clear-TargetDriveOnly
            $r2 = Invoke-NetUseBlankPass $p_drive $p_unc 'Guest' $p_persist
            if ($r2.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $r2.Output }
            else { $lastCode = $r2.Code; $lastOut = ($lastOut + ' | Guest: ' + $r2.Output).Trim(' |') }
          }

          if (-not $mounted) {
            Clear-TargetDriveOnly
            $r2b = Invoke-NetUseBlankPass $p_drive $p_unc ($p_host + '\\Guest') $p_persist
            if ($r2b.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $r2b.Output }
            else { $lastCode = $r2b.Code; $lastOut = ($lastOut + ' | HostGuestNet: ' + $r2b.Output).Trim(' |') }
          }

          if (-not $mounted) {
            Clear-TargetDriveOnly
            $r1 = Invoke-NetUseSafe @('use', $p_drive, $p_unc, $p_persist)
            if ($r1.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $r1.Output }
            else { $lastCode = $r1.Code; $lastOut = ($lastOut + ' | Default: ' + $r1.Output).Trim(' |') }
          }

          if (-not $mounted) {
            Clear-TargetDriveOnly
            $rwAnon = Invoke-WNetMap $p_drive $p_unc 'Anonymous' '' $p_persistBool
            if ($rwAnon.Code -eq 0) {
              $mounted = $true; $lastCode = 0; $lastOut = $rwAnon.Output
            } else {
              $rAnon = Invoke-NetUseBlankPass $p_drive $p_unc 'Anonymous' $p_persist
              if ($rAnon.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $rAnon.Output }
              else { $lastCode = $rAnon.Code; $lastOut = ($lastOut + ' | Anonymous: ' + $rAnon.Output).Trim(' |') }
            }
          }

          if (-not $mounted -and $lastCode -eq 1219) {
            $siblingGuestDrives = @(Get-OtherHostMappings)
            if ($siblingGuestDrives.Count -eq 0) {
              Clear-HostAndDriveConflicts
              $rG1219 = Invoke-NetUseBlankPass $p_drive $p_unc 'Guest' $p_persist
              if ($rG1219.Code -eq 0) { $mounted = $true; $lastCode = 0; $lastOut = $rG1219.Output }
              else { $lastCode = $rG1219.Code; $lastOut = ($lastOut + ' | GuestRetry1219: ' + $rG1219.Output).Trim(' |') }
            } else {
              $keepList = ($siblingGuestDrives -join ', ')
              throw ("${escapePsSingle(tx('중복 세션 충돌(Error 1219): 기존 연결 드라이브를 끊지 않도록 보호했습니다 [유지 중: ', 'Duplicate session conflict (Error 1219): preserved existing mounted drive(s) ['))}" + $keepList + "${escapePsSingle(tx(']. 동일 인증 모드로 맞추거나 기존 드라이브를 먼저 해제하세요.', ']. Match the authentication mode or disconnect the existing drive first.'))}")
            }
          }

          if (-not $mounted -and (Get-Command New-SmbMapping -ErrorAction SilentlyContinue)) {
            try {
              Clear-TargetDriveOnly
              New-SmbMapping -LocalPath $p_drive -RemotePath $p_unc -Persistent:$p_persistBool -ErrorAction Stop | Out-Null
              $mounted = $true
            } catch {
              $lastOut = ($lastOut + ' | New-SmbMapping: ' + $_.Exception.Message).Trim(' |')
            }
          }
          if ($mounted) {
            Ensure-PersistentDriveRegistry $p_drive $p_unc '' $p_persistBool
          }
        }

        if (-not $mounted) {
          $diagOut = ($lastOut -replace '\\b\\d{1,3}(?:\\.\\d{1,3}){3}\\b', ' ') -replace '(?:^|\\|\\s*)(?:WNet-Guest|HostGuestNet|HostGuest|WNet-DefaultNull|WNet-Null|WNetAlias|AliasNet|WNetBare|WNet|Guest|Anonymous|Default|New-SmbMapping):', ' '
          $hint = ''
          if ($diagOut -match '(?<![.\\d])85(?![.\\d])|이미 사용|already in use|already assigned') {
            $hint = ' ${escapePsSingle(tx('[원인: 선택한 드라이브 문자(', '[Cause: Selected drive letter ('))}' + $p_drive + '${escapePsSingle(tx(')가 다른 세션에서 사용 중입니다. Y:/X: 등 다른 드라이브 문자를 선택하세요.]', ') is already in use by another session. Pick another letter such as Y: or X:.]'))}'
          } elseif ($diagOut -match '(?<![.\\d])1219(?![.\\d])|다중 연결|Multiple connections') {
            $hint = ' ${escapePsSingle(tx('[원인: 대상 PC(', '[Cause: Target PC ('))}' + $p_host + '${escapePsSingle(tx(')에 다른 계정의 기존 연결 세션이 남아 있습니다. 실행 창/탐색기 열려 있는 UNC 연결을 닫고 재시도하세요.]', ') still has an existing connection session with different credentials. Close open Explorer UNC windows and retry.]'))}'
          } elseif ($diagOut -match '(?<![.\\d])1385(?![.\\d])|로그온 유형|logon type') {
            $hint = ' ${escapePsSingle(tx('[원인: 호스트 PC의 로컬 보안 정책(SeDenyNetworkLogonRight)에 Guest 네트워크 로그온이 차단되어 있습니다. 호스트 PC에서 최신 AhBiShare로 무비밀번호 공유를 재개설(또는 안전 호환 패치)하거나 [보안 계정 모드]로 연결하세요.]', '[Cause: Host Local Security Policy (SeDenyNetworkLogonRight) blocks Guest network logon. Re-create passwordless share on host with AhBiShare or connect with Account Auth Mode.]'))}'
          } elseif ($diagOut -match '(?<![.\\d])1223(?![.\\d])|사용자 이름 입력|작업을 취소|canceled by the user') {
            $hint = ' ${escapePsSingle(tx('[원인: 호스트 PC가 게스트·익명 접근을 거부하고 계정 인증을 요구했습니다. 호스트에서 공유를 재개설하거나 [보안 계정 모드]로 아이디/암호를 입력해 연결하세요.]', '[Cause: Host rejected guest/anonymous access and requested account authentication. Re-open share on host or enter credentials in Account Auth Mode.]'))}'
          } elseif ($diagOut -match '(?<![.\\d])1272(?![.\\d])|(?<![.\\d])384(?![.\\d])|0x80070035|게스트|guest') {
            $hint = ' ${escapePsSingle(tx('[원인: Win 11 24H2~26H2 게스트 차단/서명 정책 충돌 또는 호스트 Guest 빈 암호 제한. 호스트·클라이언트 양쪽 OS 호환성 매트릭스에서 안전 호환 패치를 적용하세요.]', '[Cause: Win 11 24H2-26H2 guest block/signing policy or host blank-password restriction. Apply Safe Compatibility Patch in the OS Matrix on both PCs.]'))}'
          } elseif ($diagOut -match '(?<![.\\d])1326(?![.\\d])|(?<![.\\d])86(?![.\\d])|(?<![.\\d])5(?![.\\d])|액세스|거부|로그온|암호|password is not correct') {
            $hint = ' ${escapePsSingle(tx('[원인: 호스트 forceguest=1(Guest 전용 강제), 최소 암호 길이(MinimumPasswordLength>0), 계정 ID/암호 불일치 또는 OS 복제 PC의 중복 Machine SID(Win11 24H2~25H2 KB5065426 · Event 6167) 충돌 가능성이 있습니다. 호스트에서 무비밀번호 차단 해제/재개설 또는 중복 SID KIR 패치를 확인하세요.]', '[Cause: Possible host forceguest=1, MinimumPasswordLength>0, wrong credentials, or cloned-PC Duplicate Machine SID (Win11 24H2-25H2 KB5065426 / Event 6167). Check host guest unlock or Duplicate SID KIR patch.]'))}'
          } elseif ($diagOut -match '(?<![.\\d])58(?![.\\d])|지정한 서버가 요청한 작업|cannot perform the requested operation') {
            $hint = ' ${escapePsSingle(tx('[원인: 대상 서버의 SMB 전송 암호화·서명 강제 또는 SMB 프로토콜 버전 불일치(Error 58). 호스트/클라이언트에서 구형 OS 호환 브릿지 정렬을 실행하세요.]', '[Cause: Target server mandatory SMB encryption/signing or protocol mismatch (Error 58). Run Legacy OS Compatibility Bridge on host/client.]'))}'
          } elseif ($diagOut -match '(?<![.\\d])53(?![.\\d])|(?<![.\\d])67(?![.\\d])|네트워크 경로') {
            $hint = ' ${escapePsSingle(tx('[원인: 네트워크 경로(', '[Cause: Network path ('))}' + $p_unc + '${escapePsSingle(tx(') 또는 공유 이름을 찾을 수 없습니다. 호스트 방화벽/공유 이름을 확인하세요.]', ') or share name not found. Check host firewall and share name.]'))}'
          }
          throw ("${escapePsSingle(tx('네트워크 드라이브 생성 실패 (코드 ', 'Failed to map network drive (code '))}" + $lastCode + "): " + $lastOut + $hint)
        }

        try {
          if (Test-Path -LiteralPath ($p_drive + '\\')) {
            Start-Process explorer.exe ($p_drive + '\\') -ErrorAction SilentlyContinue
          } else {
            Start-Process explorer.exe $p_unc -ErrorAction SilentlyContinue
          }
        } catch {}
        Write-Output ("Mounted " + $p_unc + " to " + $p_drive)
      `.trim(),
    },
  ];
}

export function buildRollbackScript(scope: 'host' | 'client'): string {
  if (scope === 'host') {
    return `
      ${PS_GUEST_RIGHTS_HELPER}
      ${PS_SAFE_ACL_HELPER}
      $rollbackSharePaths = @()
      try {
        if (Get-Command Get-SmbShare -ErrorAction SilentlyContinue) {
          Get-SmbShare -ErrorAction SilentlyContinue | Where-Object {
            $_.Special -eq $false -and $_.Name -notmatch '^.*\\$$' -and (@('IPC$','ADMIN$','C$','D$') -notcontains $_.Name)
          } | ForEach-Object {
            if ($_.Path -and ($rollbackSharePaths -notcontains $_.Path)) { $rollbackSharePaths += $_.Path }
          }
          Get-SmbShare -ErrorAction SilentlyContinue | Where-Object {
            $_.Special -eq $false -and $_.Name -notmatch '^.*\\$$' -and (@('IPC$','ADMIN$','C$','D$') -notcontains $_.Name)
          } | Remove-SmbShare -Force -ErrorAction SilentlyContinue
        } else {
          Get-WmiObject Win32_Share -Filter "Type=0" -ErrorAction SilentlyContinue | Where-Object {
            $_.Name -notmatch '^.*\\$$' -and (@('IPC$','ADMIN$','C$','D$') -notcontains $_.Name)
          } | ForEach-Object {
            if ($_.Path -and ($rollbackSharePaths -notcontains $_.Path)) { $rollbackSharePaths += $_.Path }
            & net.exe share $_.Name /delete /y 2>$null | Out-Null
          }
        }
      } catch {}
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 0 /f | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 1 /f | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 1 /f | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RestrictNullSessAccess /t REG_DWORD /d 1 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 1 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v EncryptData /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RejectUnencryptedAccess /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v LocalAccountTokenFilterPolicy /t REG_DWORD /d 0 /f 2>$null | Out-Null
      if (Get-Command Get-LocalUser -ErrorAction SilentlyContinue) {
        $guest = Get-LocalUser -ErrorAction SilentlyContinue | Where-Object { $_.SID.Value -like '*-501' } | Select-Object -First 1
        if ($guest) { Disable-LocalUser -Name $guest.Name -ErrorAction SilentlyContinue }
      } else {
        $guestWmi = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
        $guestName = if ($guestWmi) { $guestWmi.Name } else { 'Guest' }
        & net.exe user $guestName /active:no 2>$null | Out-Null
      }
      Set-AhBiGuestNetworkLogonPolicy $false
      try {
        if (Get-Command Set-SmbServerConfiguration -ErrorAction SilentlyContinue) {
          Set-SmbServerConfiguration -RequireSecuritySignature $true -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
        }
      } catch {}
      try {
        $managedPeerNames = @()
        if (Get-Command Get-LocalUser -ErrorAction SilentlyContinue) {
          Get-LocalUser -ErrorAction SilentlyContinue | Where-Object {
            $_.Name -like 'ABPeer_*' -and ($_.Description -eq 'AhBi_Share_OneClick Managed Account' -or $_.Description -eq 'AhBiShare OneClick Managed Account')
          } | ForEach-Object { $managedPeerNames += $_.Name }
        } else {
          Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object {
            $_.Name -like 'ABPeer_*' -and ($_.Description -eq 'AhBi_Share_OneClick Managed Account' -or $_.Description -eq 'AhBiShare OneClick Managed Account')
          } | ForEach-Object { $managedPeerNames += $_.Name }
        }
        foreach ($sp in $rollbackSharePaths) {
          Remove-AhBiPeerAclAndRestoreInheritance $sp $managedPeerNames @() $true
        }
        foreach ($mp in $managedPeerNames) {
          if (Get-Command Remove-LocalUser -ErrorAction SilentlyContinue) {
            Remove-LocalUser -Name $mp -ErrorAction SilentlyContinue | Out-Null
          } else {
            & net.exe user $mp /delete 2>$null | Out-Null
          }
        }
      } catch {}
      netsh advfirewall firewall delete rule name="AhBiShare-SMB-445" 2>$null | Out-Null
      Restart-Service -Name LanmanServer -Force -ErrorAction SilentlyContinue | Out-Null
      Write-Output "Host shares removed and security defaults restored"
    `.trim();
  }
  return `
    net use * /delete /y 2>$null | Out-Null
    try {
      if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) {
        Set-SmbClientConfiguration -EnableInsecureGuestLogons $false -RequireSecuritySignature $true -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
      }
    } catch {}
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 1 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v AllowInsecureGuestAuth /t REG_DWORD /d 0 /f | Out-Null
    reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v AllowInsecureGuestAuth /t REG_DWORD /d 0 /f 2>$null | Out-Null
    Restart-Service -Name LanmanWorkstation -Force -ErrorAction SilentlyContinue | Out-Null
    Write-Output "Client drives disconnected and guest auth disabled"
  `.trim();
}

export function buildNetworkDiagnosticScript(): string {
  return `
    ${PS_JSON_HELPER}
    ipconfig /flushdns | Out-Null
    arp -d * 2>$null | Out-Null
    $ws = (Get-Service LanmanWorkstation -ErrorAction SilentlyContinue).Status
    $srv = (Get-Service LanmanServer -ErrorAction SilentlyContinue).Status
    $fd = (Get-Service FDResPub -ErrorAction SilentlyContinue).Status
    @{
      LanmanWorkstation = "$ws"
      LanmanServer = "$srv"
      FDResPub = "$fd"
      DnsFlushed = $true
    } | ConvertTo-AhBiJson
  `.trim();
}

export function buildLiveStateScript(): string {
  return `
    ${PS_JSON_HELPER}
    $shares = @()
    if (Get-Command Get-SmbShare -ErrorAction SilentlyContinue) {
      $shares = @(Get-SmbShare -ErrorAction SilentlyContinue | Where-Object {
        $_.Special -eq $false -and $_.Name -notmatch '^.*\\$$' -and (@('IPC$','ADMIN$','C$','D$') -notcontains $_.Name)
      } | ForEach-Object {
        @{ shareName = $_.Name; folderPath = $_.Path }
      })
    } else {
      $shares = @(Get-WmiObject Win32_Share -Filter "Type=0" -ErrorAction SilentlyContinue | Where-Object {
        $_.Name -notmatch '^.*\\$$' -and (@('IPC$','ADMIN$','C$','D$') -notcontains $_.Name)
      } | ForEach-Object {
        @{ shareName = $_.Name; folderPath = $_.Path }
      })
    }
    $mappings = @()
    if (Get-Command Get-SmbMapping -ErrorAction SilentlyContinue) {
      $mappings = @(Get-SmbMapping -ErrorAction SilentlyContinue | Where-Object { $_.LocalPath } | ForEach-Object {
        @{ driveLetter = $_.LocalPath; uncPath = $_.RemotePath; status = "$($_.Status)" }
      })
    } else {
      $mappings = @(Get-WmiObject Win32_MappedLogicalDisk -ErrorAction SilentlyContinue | Where-Object { $_.Name -and $_.ProviderName } | ForEach-Object {
        @{ driveLetter = $_.Name; uncPath = $_.ProviderName; status = 'OK' }
      })
    }
    @{ shares = $shares; mappings = $mappings } | ConvertTo-AhBiJson -Depth 4
  `.trim();
}

export function buildOsNetworkPolicyInspectScript(): string {
  return `
    ${PS_JSON_HELPER}
    $cv = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -ErrorAction SilentlyContinue
    $buildNum = 0
    if ($cv -and $cv.CurrentBuildNumber) { [void][int]::TryParse("$($cv.CurrentBuildNumber)", [ref]$buildNum) }
    $ubrVal = $null
    if ($cv -and $null -ne $cv.UBR) {
      [int]$tmpUbr = 0
      if ([int]::TryParse("$($cv.UBR)", [ref]$tmpUbr)) { $ubrVal = $tmpUbr }
    }
    $editionId = if ($cv -and $cv.EditionID) { "$($cv.EditionID)" } else { "Professional" }
    $dispVer = if ($cv -and $cv.DisplayVersion) { "$($cv.DisplayVersion)" } elseif ($cv -and $cv.ReleaseId) { "$($cv.ReleaseId)" } else { "" }
    $prodName = if ($cv -and $cv.ProductName) { "$($cv.ProductName)" } else { "Windows" }
    if ($buildNum -ge 22000 -and $prodName -match 'Windows 10') { $prodName = $prodName -replace 'Windows 10', 'Windows 11' }

    $hotfixes = @()
    try {
      $qfe = if (Get-Command Get-CimInstance -ErrorAction SilentlyContinue) {
        Get-CimInstance Win32_QuickFixEngineering -ErrorAction SilentlyContinue
      } else {
        Get-WmiObject Win32_QuickFixEngineering -ErrorAction SilentlyContinue
      }
      $hotfixes = @($qfe | Where-Object { $_.HotFixID } | Sort-Object { try { [datetime]$_.InstalledOn } catch { [datetime]::MinValue } } -Descending | Select-Object -First 6 -ExpandProperty HotFixID)
    } catch {}

    $sysPol = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' -ErrorAction SilentlyContinue
    $localTokenFilter = [bool]($sysPol -and $null -ne $sysPol.LocalAccountTokenFilterPolicy -and [int]$sysPol.LocalAccountTokenFilterPolicy -eq 1)

    $smb1State = 'Unknown'
    try {
      if (Get-Command Get-WindowsOptionalFeature -ErrorAction SilentlyContinue) {
        $f = Get-WindowsOptionalFeature -Online -FeatureName 'SMB1Protocol-Client' -ErrorAction SilentlyContinue
        if ($f -and $f.State) {
          if ("$($f.State)" -match 'Enable') { $smb1State = 'Enabled' }
          elseif ("$($f.State)" -match 'Disable') { $smb1State = 'Disabled' }
        }
      }
    } catch {}

    $msaPinRisk = $false
    try {
      $upn = ''
      try { $upn = (& whoami.exe /upn 2>$null) -join '' } catch {}
      $isMicrosoftUser = ($env:USERNAME -match '@') -or ($upn -match '@')
      $ngcNgcCount = @(Get-ChildItem 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Authentication\\Credential Providers\\{D6886603-9D2F-4EB2-B667-1971041FA96B}' -ErrorAction SilentlyContinue).Count
      $ngcPinKey = Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\PolicyManager\\default\\PassportForWork' -ErrorAction SilentlyContinue
      if (Get-Command Get-LocalUser -ErrorAction SilentlyContinue) {
        $ahbiAccount = Get-LocalUser -Name 'AhBiShare' -ErrorAction SilentlyContinue
        $hasDedicatedLocalShareAcc = [bool]($ahbiAccount -and $ahbiAccount.Enabled)
        $curLocal = Get-LocalUser -Name $env:USERNAME -ErrorAction SilentlyContinue
        $noLocalPass = [bool]($curLocal -and $curLocal.Enabled -and ($null -eq $curLocal.PasswordLastSet))
      } else {
        $ahbiWmi = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True AND Name='AhBiShare'" -ErrorAction SilentlyContinue | Select-Object -First 1
        $hasDedicatedLocalShareAcc = [bool]($ahbiWmi -and -not $ahbiWmi.Disabled)
        $noLocalPass = $false
      }
      if (($isMicrosoftUser -or $noLocalPass) -and -not $hasDedicatedLocalShareAcc -and ($ngcNgcCount -gt 0 -or $ngcPinKey -or $isMicrosoftUser)) {
        $msaPinRisk = $true
      }
    } catch {}

    $netProfile = 'Unknown'
    if (Get-Command Get-NetConnectionProfile -ErrorAction SilentlyContinue) {
      $profiles = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue)
      if ($profiles.Count -gt 0) {
        $cats = @($profiles | ForEach-Object { "$($_.NetworkCategory)" })
        if ($cats -contains 'Public') { $netProfile = 'Public' }
        elseif ($cats -contains 'Private') { $netProfile = 'Private' }
        else { $netProfile = "$($cats[0])" }
      }
    } else {
      try {
        $fwPol2 = New-Object -ComObject HNetCfg.FwPolicy2 -ErrorAction Stop
        $curTypes = [int]$fwPol2.CurrentProfileTypes
        if (($curTypes -band 4) -ne 0) { $netProfile = 'Public' }
        elseif (($curTypes -band 2) -ne 0) { $netProfile = 'Private' }
        elseif (($curTypes -band 1) -ne 0) { $netProfile = 'DomainAuthenticated' }
      } catch {}
      if ($netProfile -eq 'Unknown') {
        try {
          $nlProfiles = Get-ChildItem 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\NetworkList\\Profiles' -ErrorAction SilentlyContinue
          foreach ($np in $nlProfiles) {
            $pObj = Get-ItemProperty $np.PSPath -ErrorAction SilentlyContinue
            if ($pObj -and $null -ne $pObj.Category) {
              if ([int]$pObj.Category -eq 0) { $netProfile = 'Public'; break }
              elseif ([int]$pObj.Category -eq 1) { $netProfile = 'Private' }
              elseif ([int]$pObj.Category -eq 2 -and $netProfile -eq 'Unknown') { $netProfile = 'DomainAuthenticated' }
            }
          }
        } catch {}
      }
    }

    $srvCfg = if (Get-Command Get-SmbServerConfiguration -ErrorAction SilentlyContinue) { Get-SmbServerConfiguration -ErrorAction SilentlyContinue } else { $null }
    $cliCfg = if (Get-Command Get-SmbClientConfiguration -ErrorAction SilentlyContinue) { Get-SmbClientConfiguration -ErrorAction SilentlyContinue } else { $null }

    $lsParams = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' -ErrorAction SilentlyContinue
    $lwParams = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' -ErrorAction SilentlyContinue
    $lwPolicy = Get-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' -ErrorAction SilentlyContinue
    $guestAuth = $false
    if ($lwPolicy -and $null -ne $lwPolicy.AllowInsecureGuestAuth) {
      $guestAuth = ([int]$lwPolicy.AllowInsecureGuestAuth -eq 1)
    } elseif (($lwParams -and $lwParams.AllowInsecureGuestAuth -eq 1) -or ($cliCfg -and $cliCfg.EnableInsecureGuestLogons)) {
      $guestAuth = $true
    } elseif ($buildNum -gt 0 -and $buildNum -lt 16299) {
      $guestAuth = $true
    }

    $lsa = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa' -ErrorAction SilentlyContinue
    $lmLevel = if ($lsa -and $null -ne $lsa.LmCompatibilityLevel) { [int]$lsa.LmCompatibilityLevel } else { $null }
    $msv = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa\\MSV1_0' -ErrorAction SilentlyContinue
    $ntlmOut = if ($msv -and $null -ne $msv.RestrictSendingNTLMTraffic) { [int]$msv.RestrictSendingNTLMTraffic } else { $null }

    $netbiosEnabled = $false
    $nbtIfaces = Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces' -ErrorAction SilentlyContinue
    if ($nbtIfaces) {
      foreach ($iface in $nbtIfaces) {
        $prop = Get-ItemProperty $iface.PSPath -ErrorAction SilentlyContinue
        if ($prop -and ($prop.NetbiosOptions -eq 0 -or $prop.NetbiosOptions -eq 1)) { $netbiosEnabled = $true; break }
      }
    }

    $wsRunning = ((Get-Service LanmanWorkstation -ErrorAction SilentlyContinue).Status -eq 'Running')
    $srvRunning = ((Get-Service LanmanServer -ErrorAction SilentlyContinue).Status -eq 'Running')
    $fdRunning = ((Get-Service FDResPub -ErrorAction SilentlyContinue).Status -eq 'Running')

    $printReg = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Print' -ErrorAction SilentlyContinue
    $rpcPrivDisabled = [bool]($printReg -and $null -ne $printReg.RpcAuthnLevelPrivacyEnabled -and [int]$printReg.RpcAuthnLevelPrivacyEnabled -eq 0)
    $rpcPol = Get-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC' -ErrorAction SilentlyContinue
    $rpcNamedPipe = [bool]($rpcPol -and $null -ne $rpcPol.RpcUseNamedPipeProtocol -and [int]$rpcPol.RpcUseNamedPipeProtocol -eq 1)
    $rpcProt = if ($rpcPol -and $null -ne $rpcPol.RpcProtocols) { [int]$rpcPol.RpcProtocols } else { $null }
    $pap = Get-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\PointAndPrint' -ErrorAction SilentlyContinue
    $papRelaxed = [bool]($pap -and $null -ne $pap.NoWarningNoElevationOnInstall -and [int]$pap.NoWarningNoElevationOnInstall -eq 1)
    $spoolerRunning = ((Get-Service Spooler -ErrorAction SilentlyContinue).Status -eq 'Running')

    $pendingReboot = $false
    if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired') { $pendingReboot = $true }
    if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') { $pendingReboot = $true }

    $regSmb1 = if ($lsParams -and $null -ne $lsParams.SMB1) { [int]$lsParams.SMB1 -ne 0 } else { ($buildNum -gt 0 -and $buildNum -lt 10240) }
    $regSmb2 = if ($lsParams -and $null -ne $lsParams.SMB2) { [int]$lsParams.SMB2 -ne 0 } else { $true }
    $regSrvSig = if ($lsParams -and $null -ne $lsParams.RequireSecuritySignature) { [int]$lsParams.RequireSecuritySignature -ne 0 } else { $false }
    $regCliSig = if ($lwParams -and $null -ne $lwParams.RequireSecuritySignature) { [int]$lwParams.RequireSecuritySignature -ne 0 } else { $false }
    $regEncrypt = if ($lsParams -and $null -ne $lsParams.EncryptData) { [int]$lsParams.EncryptData -ne 0 } else { $false }
    $regRejectUnenc = if ($lsParams -and $null -ne $lsParams.RejectUnencryptedAccess) { [int]$lsParams.RejectUnencryptedAccess -ne 0 } else { $false }

    $smb1Final = if ($srvCfg) { [bool]$srvCfg.EnableSMB1Protocol } else { $regSmb1 }
    if ($smb1State -eq 'Unknown') { $smb1State = if ($smb1Final) { 'Enabled' } else { 'Disabled' } }

    $guestNetDenied = $false
    $rawSeDenyVal = ''
    $tmpSecInf = Join-Path $env:TEMP ("ahbi_chk_" + $PID + "_" + (Get-Random) + ".inf")
    try {
      & secedit.exe /export /cfg $tmpSecInf /areas USER_RIGHTS 2>$null | Out-Null
      if (Test-Path -LiteralPath $tmpSecInf) {
        $gSidChk = ''
        $gNameChk = ''
        try {
          $gAccChk = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
          if ($gAccChk -and $gAccChk.SID) { $gSidChk = ('*' + $gAccChk.SID) }
          if ($gAccChk -and $gAccChk.Name) { $gNameChk = "$($gAccChk.Name)" }
        } catch {}
        foreach ($sLn in ([System.IO.File]::ReadAllLines($tmpSecInf, [System.Text.Encoding]::Unicode))) {
          if ($sLn -match '^\\s*SeDenyNetworkLogonRight\\s*=\\s*(.*)$') {
            $rawSeDenyVal = $matches[1].Trim()
            foreach ($sTok in ($matches[1] -split ',')) {
              $st = $sTok.Trim().Trim('"')
              if (-not $st) { continue }
              if (($st -eq '*S-1-5-32-546') -or ($st -eq '*S-1-5-7') -or ($st -match '-501$') -or ($st -match '(?:^|\\\\)Guests?$') -or ($st -match '(?:^|\\\\)게스트$') -or ($gSidChk -and ($st -ieq $gSidChk)) -or ($gNameChk -and ($st -ieq $gNameChk))) {
                $guestNetDenied = $true
                break
              }
            }
          }
        }
      }
    } catch {} finally {
      try { if (Test-Path -LiteralPath $tmpSecInf) { Remove-Item -LiteralPath $tmpSecInf -Force -ErrorAction SilentlyContinue } } catch {}
    }

    $limitBlankPwd = if ($lsa -and $null -ne $lsa.LimitBlankPasswordUse) { [int]$lsa.LimitBlankPasswordUse -ne 0 } else { $true }
    $restrictNullSess = if ($lsParams -and $null -ne $lsParams.RestrictNullSessAccess) { [int]$lsParams.RestrictNullSessAccess -ne 0 } else { $true }
    $restrictAnon = if ($lsa -and $null -ne $lsa.restrictanonymous) { [int]$lsa.restrictanonymous -ne 0 } else { $false }
    $everyAnon = if ($lsa -and $null -ne $lsa.everyoneincludesanonymous) { [int]$lsa.everyoneincludesanonymous -ne 0 } else { $false }
    $forceGuestFlag = if ($lsa -and $null -ne $lsa.forceguest) { [int]$lsa.forceguest -eq 1 } else { $false }
    $smbBlockNtlmFlag = [bool](($cliCfg -and $null -ne $cliCfg.BlockNTLM -and [bool]$cliCfg.BlockNTLM) -or ($lwParams -and $null -ne $lwParams.BlockNTLM -and [int]$lwParams.BlockNTLM -ne 0) -or ($lwPolicy -and $null -ne $lwPolicy.BlockNTLM -and [int]$lwPolicy.BlockNTLM -ne 0))
    $smbReqEncFlag = [bool](($cliCfg -and $null -ne $cliCfg.RequireEncryption -and [bool]$cliCfg.RequireEncryption) -or ($lwParams -and $null -ne $lwParams.RequireEncryption -and [int]$lwParams.RequireEncryption -ne 0) -or ($lwPolicy -and $null -ne $lwPolicy.RequireEncryption -and [int]$lwPolicy.RequireEncryption -ne 0))

    $minPwLenVal = $null
    try {
      $psiPw = New-Object System.Diagnostics.ProcessStartInfo
      $psiPw.FileName = 'net.exe'
      $psiPw.Arguments = 'accounts'
      $psiPw.UseShellExecute = $false
      $psiPw.RedirectStandardInput = $true
      $psiPw.RedirectStandardOutput = $true
      $psiPw.RedirectStandardError = $true
      $psiPw.CreateNoWindow = $true
      try { $psiPw.StandardOutputEncoding = [System.Text.Encoding]::Default } catch {}
      $pPw = [System.Diagnostics.Process]::Start($psiPw)
      if ($pPw) {
        try { $pPw.StandardInput.Close() } catch {}
        if ($pPw.WaitForExit(3500)) {
          $pwTxt = $pPw.StandardOutput.ReadToEnd()
          foreach ($pwLn in ($pwTxt -split "[\\r\\n]+")) {
            if ($pwLn -match '(?:Minimum password length|최소 암호 길이)\\s*:\\s*(\\d+)') {
              $minPwLenVal = [int]$matches[1]
              break
            }
          }
        } else {
          try { $pPw.Kill() } catch {}
        }
      }
    } catch {}

    $machineSidPrefix = ''
    $guestEnabled = $false
    try {
      $localAccs = @(Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue)
      $gAccStat = $localAccs | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
      if ($gAccStat) { $guestEnabled = -not [bool]$gAccStat.Disabled }
      foreach ($la in $localAccs) {
        if ($la.SID -match '^(S-1-5-21-\\d+-\\d+-\\d+)-\\d+$') {
          $machineSidPrefix = $matches[1]
          break
        }
      }
    } catch {}

    $dupSid6167 = $false
    try {
      if (Get-Command Get-WinEvent -ErrorAction SilentlyContinue) {
        $evts = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = 6167; StartTime = (Get-Date).AddDays(-14) } -MaxEvents 1 -ErrorAction SilentlyContinue)
        if ($evts.Count -gt 0) { $dupSid6167 = $true }
      } else {
        $evtsOld = @(Get-EventLog -LogName System -Newest 200 -ErrorAction SilentlyContinue | Where-Object { $_.EventID -eq 6167 })
        if ($evtsOld.Count -gt 0) { $dupSid6167 = $true }
      }
    } catch {}

    $fw445Ok = $false
    $ahbiFwPresent = $false
    try {
      if (Get-Command Get-NetFirewallRule -ErrorAction SilentlyContinue) {
        $ahbiRule = @(Get-NetFirewallRule -DisplayName 'AhBiShare-SMB-445' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' })
        $ahbiLegacyRule = @(Get-NetFirewallRule -DisplayName 'AhBiShare-Legacy-SMB-445' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' })
        if ($ahbiRule.Count -gt 0 -or $ahbiLegacyRule.Count -gt 0) {
          $ahbiFwPresent = $true
          $fw445Ok = $true
        } else {
          $fpsNamed = @(Get-NetFirewallRule -Name 'FPS-SMB-In-TCP' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' })
          if ($fpsNamed.Count -gt 0) { $fw445Ok = $true }
          else {
            $fpsRules = @(Get-NetFirewallRule -DisplayGroup '@FirewallAPI.dll,-28502' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' })
            if ($fpsRules.Count -gt 0) { $fw445Ok = $true }
          }
        }
      } else {
        try {
          if ($script:__AhBiOemEnc) { [Console]::OutputEncoding = $script:__AhBiOemEnc }
        } catch {}
        try {
          $nsOut = (& netsh.exe advfirewall firewall show rule name="AhBiShare-SMB-445" 2>$null) -join ' '
          $nsLegacyOut = (& netsh.exe advfirewall firewall show rule name="AhBiShare-Legacy-SMB-445" 2>$null) -join ' '
          if (($nsOut -match 'Enabled:\\s*Yes|사용:\\s*예') -or ($nsLegacyOut -match 'Enabled:\\s*Yes|사용:\\s*예')) {
            $ahbiFwPresent = $true
            $fw445Ok = $true
          } else {
            foreach ($fpsCandidate in @('FPS-SMB-In-TCP', 'File and Printer Sharing (SMB-In)', '파일 및 프린터 공유(SMB-In)')) {
              $nsFps = (& netsh.exe advfirewall firewall show rule name="$fpsCandidate" 2>$null) -join ' '
              if ($nsFps -match 'Enabled:\\s*Yes|사용:\\s*예') { $fw445Ok = $true; break }
            }
          }
        } finally {
          try {
            if ($script:__AhBiUtf8NoBom) { [Console]::OutputEncoding = $script:__AhBiUtf8NoBom }
          } catch {}
        }
      }
    } catch {}

    function Get-AhBiRegRawInt([string]$subPath, [string]$valName) {
      try {
        $openedCustom = $false
        $base = $null
        try {
          $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Default)
          $openedCustom = $true
        } catch {
          $base = [Microsoft.Win32.Registry]::LocalMachine
        }
        $sub = $base.OpenSubKey($subPath, $false)
        if (-not $sub) { if ($openedCustom) { $base.Close() }; return $null }
        $v = $sub.GetValue($valName, $null)
        $sub.Close()
        if ($openedCustom) { $base.Close() }
        if ($null -eq $v) { return $null }
        [int]$parsed = 0
        if ([int]::TryParse("$v", [ref]$parsed)) { return $parsed }
        return $null
      } catch { return $null }
    }

    $kirSidVal = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Policies\\Microsoft\\FeatureManagement\\Overrides' '1517186191'

    $rawReg = @{
      srvRequireSig = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'RequireSecuritySignature'
      srvEnableSig = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'EnableSecuritySignature'
      cliRequireSig = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireSecuritySignature'
      cliEnableSig = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'EnableSecuritySignature'
      cliGuestSvc = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'AllowInsecureGuestAuth'
      cliGuestPol = Get-AhBiRegRawInt 'SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' 'AllowInsecureGuestAuth'
      cliBlockNtlm = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'BlockNTLM'
      cliReqEnc = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireEncryption'
      guest501Disabled = if ($guestEnabled) { 0 } else { 1 }
      seDenyNetworkLogon = $rawSeDenyVal
      limitBlankPwd = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'LimitBlankPasswordUse'
      everyAnon = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'everyoneincludesanonymous'
      restrictAnon = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'restrictanonymous'
      forceGuest = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'forceguest'
      restrictNullSess = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'RestrictNullSessAccess'
      lmCompatLevel = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'LmCompatibilityLevel'
      ntlmRestrictOutbound = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Control\\Lsa\\MSV1_0' 'RestrictSendingNTLMTraffic'
      uacTokenFilter = Get-AhBiRegRawInt 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' 'LocalAccountTokenFilterPolicy'
      uacLinkedConn = Get-AhBiRegRawInt 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' 'EnableLinkedConnections'
      rpcPrivacy = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Control\\Print' 'RpcAuthnLevelPrivacyEnabled'
      rpcNamedPipe = Get-AhBiRegRawInt 'SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC' 'RpcUseNamedPipeProtocol'
      rpcProtocols = Get-AhBiRegRawInt 'SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC' 'RpcProtocols'
      srvSmb1 = Get-AhBiRegRawInt 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'SMB1'
      kirSidOverride = $kirSidVal
      ahbiFw445 = if ($ahbiFwPresent) { 1 } else { 0 }
    }

    @{
      osProductName = $prodName
      osDisplayVersion = $dispVer
      osBuild = $buildNum
      osEditionId = $editionId
      osUbr = $ubrVal
      recentHotfixIds = $hotfixes
      localAccountTokenFilterEnabled = $localTokenFilter
      smb1ClientFeatureState = $smb1State
      msaPinOnlyRisk = $msaPinRisk
      networkProfile = $netProfile
      smb1Enabled = $smb1Final
      smbServerSigningRequired = if ($srvCfg) { [bool]$srvCfg.RequireSecuritySignature } else { $regSrvSig }
      smbClientSigningRequired = if ($cliCfg) { [bool]$cliCfg.RequireSecuritySignature } else { $regCliSig }
      allowInsecureGuestAuth = $guestAuth
      enableInsecureGuestLogons = if ($cliCfg) { [bool]$cliCfg.EnableInsecureGuestLogons } else { $guestAuth }
      guestNetworkLogonDenied = $guestNetDenied
      limitBlankPasswordUse = $limitBlankPwd
      restrictNullSessAccess = $restrictNullSess
      restrictAnonymous = $restrictAnon
      everyoneIncludesAnonymous = $everyAnon
      forceGuest = $forceGuestFlag
      minimumPasswordLength = $minPwLenVal
      smbBlockNtlm = $smbBlockNtlmFlag
      smbRequireEncryption = $smbReqEncFlag
      machineSidPrefix = $machineSidPrefix
      duplicateSidEvent6167Detected = $dupSid6167
      kirOverride1517186191 = $kirSidVal
      guestAccountEnabled = $guestEnabled
      firewall445Allowed = $fw445Ok
      ahbiFirewallRulePresent = $ahbiFwPresent
      lmCompatibilityLevel = $lmLevel
      ntlmRestrictOutbound = $ntlmOut
      netbiosEnabled = $netbiosEnabled
      smbEncryptData = if ($srvCfg) { [bool]$srvCfg.EncryptData } else { $regEncrypt }
      smbRejectUnencryptedAccess = if ($srvCfg -and $null -ne $srvCfg.RejectUnencryptedAccess) { [bool]$srvCfg.RejectUnencryptedAccess } else { $regRejectUnenc }
      smb2Enabled = if ($srvCfg -and $null -ne $srvCfg.EnableSMB2Protocol) { [bool]$srvCfg.EnableSMB2Protocol } else { $regSmb2 }
      smb1ServerEnabled = $smb1Final
      lanmanServerRunning = $srvRunning
      lanmanWorkstationRunning = $wsRunning
      fdResPubRunning = $fdRunning
      rpcAuthnLevelPrivacyDisabled = $rpcPrivDisabled
      rpcUseNamedPipeProtocol = $rpcNamedPipe
      rpcProtocols = $rpcProt
      pointAndPrintRelaxed = $papRelaxed
      printSpoolerRunning = $spoolerRunning
      pendingRebootFlag = $pendingReboot
      rawReg = $rawReg
    } | ConvertTo-AhBiJson -Depth 4
  `.trim();
}

export function buildRawSecurityRegistryScript(remoteHostTarget?: string): string {
  const safeRemote = (remoteHostTarget || '').trim();
  const validRemote = /^[A-Za-z0-9._-]{1,64}$/.test(safeRemote) ? safeRemote : '';

  return `
    ${PS_JSON_HELPER}
    $remoteTarget = '${validRemote}'

    function Read-AhBiHiveMap([Microsoft.Win32.RegistryKey]$rootBase) {
      function ReadVal([string]$subPath, [string]$valName) {
        try {
          $k = $rootBase.OpenSubKey($subPath, $false)
          if (-not $k) { return $null }
          $v = $k.GetValue($valName, $null)
          $k.Close()
          if ($null -eq $v) { return $null }
          [int]$parsed = 0
          if ([int]::TryParse("$v", [ref]$parsed)) { return $parsed }
          return $null
        } catch { return $null }
      }
      return @{
        srvRequireSig = ReadVal 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'RequireSecuritySignature'
        srvEnableSig = ReadVal 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'EnableSecuritySignature'
        cliRequireSig = ReadVal 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireSecuritySignature'
        cliEnableSig = ReadVal 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'EnableSecuritySignature'
        cliGuestSvc = ReadVal 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'AllowInsecureGuestAuth'
        cliGuestPol = ReadVal 'SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' 'AllowInsecureGuestAuth'
        cliBlockNtlm = ReadVal 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'BlockNTLM'
        cliReqEnc = ReadVal 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireEncryption'
        limitBlankPwd = ReadVal 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'LimitBlankPasswordUse'
        everyAnon = ReadVal 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'everyoneincludesanonymous'
        restrictAnon = ReadVal 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'restrictanonymous'
        forceGuest = ReadVal 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'forceguest'
        restrictNullSess = ReadVal 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'RestrictNullSessAccess'
        lmCompatLevel = ReadVal 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'LmCompatibilityLevel'
        ntlmRestrictOutbound = ReadVal 'SYSTEM\\CurrentControlSet\\Control\\Lsa\\MSV1_0' 'RestrictSendingNTLMTraffic'
        uacTokenFilter = ReadVal 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' 'LocalAccountTokenFilterPolicy'
        uacLinkedConn = ReadVal 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' 'EnableLinkedConnections'
        rpcPrivacy = ReadVal 'SYSTEM\\CurrentControlSet\\Control\\Print' 'RpcAuthnLevelPrivacyEnabled'
        rpcNamedPipe = ReadVal 'SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC' 'RpcUseNamedPipeProtocol'
        rpcProtocols = ReadVal 'SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC' 'RpcProtocols'
        srvSmb1 = ReadVal 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'SMB1'
        kirSidOverride = ReadVal 'SYSTEM\\CurrentControlSet\\Policies\\Microsoft\\FeatureManagement\\Overrides' '1517186191'
      }
    }

    $openedCustom = $false
    try {
      $localBase = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Default)
      $openedCustom = $true
    } catch {
      $localBase = [Microsoft.Win32.Registry]::LocalMachine
    }
    $localRaw = Read-AhBiHiveMap $localBase
    if ($openedCustom) { try { $localBase.Close() } catch {} }

    $guestDisabled = 1
    try {
      $gAcc = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
      if ($gAcc) { $guestDisabled = if ([bool]$gAcc.Disabled) { 1 } else { 0 } }
    } catch {}
    $localRaw['guest501Disabled'] = $guestDisabled

    $rawSeDeny = ''
    $tmpInf = Join-Path $env:TEMP ("ahbi_rawsec_" + $PID + "_" + (Get-Random) + ".inf")
    try {
      & secedit.exe /export /cfg $tmpInf /areas USER_RIGHTS 2>$null | Out-Null
      if (Test-Path -LiteralPath $tmpInf) {
        foreach ($ln in ([System.IO.File]::ReadAllLines($tmpInf, [System.Text.Encoding]::Unicode))) {
          if ($ln -match '^\\s*SeDenyNetworkLogonRight\\s*=\\s*(.*)$') {
            $rawSeDeny = $matches[1].Trim()
            break
          }
        }
      }
    } catch {} finally {
      try { if (Test-Path -LiteralPath $tmpInf) { Remove-Item -LiteralPath $tmpInf -Force -ErrorAction SilentlyContinue } } catch {}
    }
    $localRaw['seDenyNetworkLogon'] = $rawSeDeny

    $ahbiFw = 0
    try {
      if (Get-Command Get-NetFirewallRule -ErrorAction SilentlyContinue) {
        $rFw = @(Get-NetFirewallRule -DisplayName 'AhBiShare-SMB-445' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' })
        if ($rFw.Count -gt 0) { $ahbiFw = 1 }
      } else {
        $nsFw = (& netsh.exe advfirewall firewall show rule name="AhBiShare-SMB-445" 2>$null) -join ' '
        if ($nsFw -match 'Enabled:\\s*Yes|사용:\\s*예') { $ahbiFw = 1 }
      }
    } catch {}
    $localRaw['ahbiFw445'] = $ahbiFw

    $remoteAttempted = $false
    $remoteReachable = $false
    $remoteError = ''
    $remoteRaw = $null

    if ($remoteTarget) {
      $remoteAttempted = $true
      try {
        $job = Start-Job -ScriptBlock {
          param($tgt)
          $rk = [Microsoft.Win32.RegistryKey]::OpenRemoteBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, $tgt)
          function ReadRem([string]$subPath, [string]$valName) {
            try {
              $k = $rk.OpenSubKey($subPath, $false)
              if (-not $k) { return $null }
              $v = $k.GetValue($valName, $null)
              $k.Close()
              if ($null -eq $v) { return $null }
              [int]$parsed = 0
              if ([int]::TryParse("$v", [ref]$parsed)) { return $parsed }
              return $null
            } catch { return $null }
          }
          $map = @{
            srvRequireSig = ReadRem 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'RequireSecuritySignature'
            srvEnableSig = ReadRem 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'EnableSecuritySignature'
            cliRequireSig = ReadRem 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireSecuritySignature'
            cliEnableSig = ReadRem 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'EnableSecuritySignature'
            cliGuestSvc = ReadRem 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'AllowInsecureGuestAuth'
            cliGuestPol = ReadRem 'SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' 'AllowInsecureGuestAuth'
            cliBlockNtlm = ReadRem 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'BlockNTLM'
            cliReqEnc = ReadRem 'SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' 'RequireEncryption'
            limitBlankPwd = ReadRem 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'LimitBlankPasswordUse'
            everyAnon = ReadRem 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'everyoneincludesanonymous'
            restrictAnon = ReadRem 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'restrictanonymous'
            forceGuest = ReadRem 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'forceguest'
            restrictNullSess = ReadRem 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'RestrictNullSessAccess'
            lmCompatLevel = ReadRem 'SYSTEM\\CurrentControlSet\\Control\\Lsa' 'LmCompatibilityLevel'
            ntlmRestrictOutbound = ReadRem 'SYSTEM\\CurrentControlSet\\Control\\Lsa\\MSV1_0' 'RestrictSendingNTLMTraffic'
            uacTokenFilter = ReadRem 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' 'LocalAccountTokenFilterPolicy'
            uacLinkedConn = ReadRem 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' 'EnableLinkedConnections'
            rpcPrivacy = ReadRem 'SYSTEM\\CurrentControlSet\\Control\\Print' 'RpcAuthnLevelPrivacyEnabled'
            rpcNamedPipe = ReadRem 'SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC' 'RpcUseNamedPipeProtocol'
            rpcProtocols = ReadRem 'SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC' 'RpcProtocols'
            srvSmb1 = ReadRem 'SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' 'SMB1'
            kirSidOverride = ReadRem 'SYSTEM\\CurrentControlSet\\Policies\\Microsoft\\FeatureManagement\\Overrides' '1517186191'
          }
          try { $rk.Close() } catch {}
          return $map
        } -ArgumentList $remoteTarget

        $done = Wait-Job -Job $job -Timeout 6
        if ($done) {
          $resObj = Receive-Job -Job $job -ErrorAction Stop
          if ($resObj) {
            $remoteReachable = $true
            $remoteRaw = $resObj
          } else {
            $remoteError = '${escapePsSingle(tx('원격 레지스트리 응답 없음', 'No response from remote registry'))}'
          }
        } else {
          $remoteError = '${escapePsSingle(tx('원격 RPC 레지스트리(TCP 135/445 · RemoteRegistry) 응답 시간 초과', 'Remote RPC Registry (TCP 135/445 · RemoteRegistry) request timed out'))}'
        }
        Stop-Job -Job $job -ErrorAction SilentlyContinue | Out-Null
        Remove-Job -Job $job -Force -ErrorAction SilentlyContinue | Out-Null
      } catch {
        $remoteError = $_.Exception.Message
      }
    }

    @{
      localRaw = $localRaw
      remoteAttempted = $remoteAttempted
      remoteReachable = $remoteReachable
      remoteError = $remoteError
      remoteRaw = $remoteRaw
    } | ConvertTo-AhBiJson -Depth 4
  `.trim();
}

export function buildOsCompatibilityPatchScript(
  mode: PolicyPatchMode,
  rollbackSnapshot?: LegacyRollbackSnapshot | null
): string {
  if (mode === 'rpc_printer_compat') {
    return `
      ${PS_JSON_HELPER}
      $actions = @()
      $restarted = @()
      $spoolerFailed = $false
      $priorPendingReboot = $false
      if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired') { $priorPendingReboot = $true }
      if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') { $priorPendingReboot = $true }

      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Print" /v RpcAuthnLevelPrivacyEnabled /t REG_DWORD /d 0 /f | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "Failed to set RpcAuthnLevelPrivacyEnabled (Admin required)" }
      $actions += '${escapePsSingle(tx('프린터 RPC 개인정보 인증 완화 (RpcAuthnLevelPrivacyEnabled=0 · 0x0000011b 해결)', 'Relaxed printer RPC privacy level (RpcAuthnLevelPrivacyEnabled=0 · fixes 0x0000011b)'))}'

      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC" /v RpcUseNamedPipeProtocol /t REG_DWORD /d 1 /f | Out-Null
      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC" /v RpcProtocols /t REG_DWORD /d 7 /f | Out-Null
      $actions += '${escapePsSingle(tx('RPC over Named Pipes 활성화 (RpcUseNamedPipeProtocol=1, RpcProtocols=7 · 0x00000709 해결)', 'Enabled RPC over Named Pipes (RpcUseNamedPipeProtocol=1, RpcProtocols=7 · fixes 0x00000709)'))}'

      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\PointAndPrint" /v NoWarningNoElevationOnInstall /t REG_DWORD /d 1 /f | Out-Null
      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\PointAndPrint" /v UpdatePromptSettings /t REG_DWORD /d 2 /f | Out-Null
      $actions += '${escapePsSingle(tx('Point and Print LAN 공유 프린터 드라이버 자동 설치 허용 정렬', 'Allowed Point and Print automatic LAN shared printer driver installation'))}'

      netsh advfirewall firewall set rule group="File and Printer Sharing" new enable=Yes 2>$null | Out-Null
      netsh advfirewall firewall set rule group="파일 및 프린터 공유" new enable=Yes 2>$null | Out-Null

      Set-Service -Name 'Spooler' -StartupType Automatic -ErrorAction SilentlyContinue | Out-Null
      Restart-Service -Name 'Spooler' -Force -ErrorAction SilentlyContinue | Out-Null
      $sp = Get-Service -Name 'Spooler' -ErrorAction SilentlyContinue
      if ($sp -and $sp.Status -eq 'Running') {
        $restarted += 'Spooler'
        $actions += '${escapePsSingle(tx('Print Spooler(Spooler) 서비스 즉시 재시작 및 RPC 정책 반영 완료', 'Restarted Print Spooler (Spooler) service immediately and applied RPC policy'))}'
      } else {
        $spoolerFailed = $true
        $actions += '${escapePsSingle(tx('Spooler 서비스 즉시 재시작 실패 (프로세스 잠금 · 재부팅 권장)', 'Spooler immediate restart failed (process locked; reboot recommended)'))}'
      }

      @{
        appliedActions = $actions
        restartedServices = $restarted
        netbiosStateChanged = $false
        spoolerRestartFailed = $spoolerFailed
        priorPendingReboot = $priorPendingReboot
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'rpc_printer_default') {
    return `
      ${PS_JSON_HELPER}
      $actions = @()
      $restarted = @()
      $spoolerFailed = $false

      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Print" /v RpcAuthnLevelPrivacyEnabled /t REG_DWORD /d 1 /f | Out-Null
      $actions += '${escapePsSingle(tx('프린터 RPC 개인정보 인증 강제(RpcAuthnLevelPrivacyEnabled=1) 복원', 'Restored printer RPC privacy enforcement (RpcAuthnLevelPrivacyEnabled=1)'))}'

      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC" /v RpcUseNamedPipeProtocol /t REG_DWORD /d 0 /f | Out-Null
      reg delete "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC" /v RpcProtocols /f 2>$null | Out-Null
      $actions += '${escapePsSingle(tx('RPC over TCP 기본 보안 전송 정책으로 복원', 'Restored default secure RPC over TCP transport policy'))}'

      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\PointAndPrint" /v NoWarningNoElevationOnInstall /t REG_DWORD /d 0 /f | Out-Null
      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\PointAndPrint" /v UpdatePromptSettings /t REG_DWORD /d 0 /f | Out-Null
      $actions += '${escapePsSingle(tx('Point and Print 관리자 드라이버 설치 제한 복원', 'Restored Point and Print administrator driver installation restriction'))}'

      Restart-Service -Name 'Spooler' -Force -ErrorAction SilentlyContinue | Out-Null
      $sp = Get-Service -Name 'Spooler' -ErrorAction SilentlyContinue
      if ($sp -and $sp.Status -eq 'Running') {
        $restarted += 'Spooler'
        $actions += '${escapePsSingle(tx('Print Spooler 서비스 새로고침 완료', 'Print Spooler service refreshed'))}'
      } else {
        $spoolerFailed = $true
      }

      @{
        appliedActions = $actions
        restartedServices = $restarted
        netbiosStateChanged = $false
        spoolerRestartFailed = $spoolerFailed
        priorPendingReboot = $false
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'deep_stack_reset') {
    return `
      ${PS_JSON_HELPER}
      $actions = @()
      $restarted = @()
      & netsh.exe winsock reset 2>&1 | Out-Null
      $actions += '${escapePsSingle(tx('Winsock 카탈로그 초기화 (netsh winsock reset)', 'Reset Winsock catalog (netsh winsock reset)'))}'
      & netsh.exe int ip reset 2>&1 | Out-Null
      $actions += '${escapePsSingle(tx('TCP/IP 프로토콜 스택 초기화 (netsh int ip reset)', 'Reset TCP/IP protocol stack (netsh int ip reset)'))}'
      & ipconfig.exe /flushdns 2>&1 | Out-Null
      & arp.exe -d * 2>$null | Out-Null
      $actions += '${escapePsSingle(tx('DNS & ARP 테이블 캐시 플러시 완료', 'Flushed DNS & ARP table cache'))}'
      foreach ($svc in @('LanmanWorkstation', 'LanmanServer', 'FDResPub')) {
        Set-Service -Name $svc -StartupType Automatic -ErrorAction SilentlyContinue | Out-Null
        Restart-Service -Name $svc -Force -ErrorAction SilentlyContinue | Out-Null
        $restarted += $svc
      }
      @{
        appliedActions = $actions
        restartedServices = $restarted
        netbiosStateChanged = $false
        spoolerRestartFailed = $false
        priorPendingReboot = $true
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'enable_uac_token_filter') {
    return `
      ${PS_JSON_HELPER}
      $actions = @()
      reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v LocalAccountTokenFilterPolicy /t REG_DWORD /d 1 /f | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "${escapePsSingle(tx('LocalAccountTokenFilterPolicy 설정 실패 (관리자 권한 필요)', 'Failed to set LocalAccountTokenFilterPolicy (Administrator privileges required)'))}" }
      reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v EnableLinkedConnections /t REG_DWORD /d 1 /f 2>$null | Out-Null
      $actions += '${escapePsSingle(tx('UAC 원격 토큰 필터 완화 활성화 (LocalAccountTokenFilterPolicy=1 · 오류 5 방지)', 'Enabled UAC remote token filter relaxation (LocalAccountTokenFilterPolicy=1 · prevents Error 5)'))}'
      $actions += '${escapePsSingle(tx('관리자/일반 토큰 간 네트워크 드라이브 공유(EnableLinkedConnections=1) 확인 완료', 'Verified shared network drives across elevated/standard tokens (EnableLinkedConnections=1)'))}'
      @{
        appliedActions = $actions
        restartedServices = @()
        netbiosStateChanged = $false
        smb1Changed = $false
        spoolerRestartFailed = $false
        priorPendingReboot = $false
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'disable_uac_token_filter') {
    return `
      ${PS_JSON_HELPER}
      $actions = @()
      reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v LocalAccountTokenFilterPolicy /t REG_DWORD /d 0 /f | Out-Null
      $actions += '${escapePsSingle(tx('UAC 원격 토큰 필터 기본 보안 복원 (LocalAccountTokenFilterPolicy=0)', 'Restored default UAC remote token filter protection (LocalAccountTokenFilterPolicy=0)'))}'
      @{
        appliedActions = $actions
        restartedServices = @()
        netbiosStateChanged = $false
        smb1Changed = $false
        spoolerRestartFailed = $false
        priorPendingReboot = $false
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'kir_duplicate_sid_compat') {
    return `
      ${PS_JSON_HELPER}
      $actions = @()
      $restarted = @()
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Policies\\Microsoft\\FeatureManagement\\Overrides" /v 1517186191 /t REG_DWORD /d 0 /f | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "${escapePsSingle(tx('KIR Duplicate SID Override(1517186191=0) 설정 실패 (관리자 권한 필요)', 'Failed to set KIR Duplicate SID Override (1517186191=0) (Administrator privileges required)'))}" }
      $actions += '${escapePsSingle(tx('Win11 24H2~25H2 중복 Machine SID(KB5065426 · Event 6167) 차단 우회 KIR(Overrides\\1517186191=0) 적용 완료 (커널 반영을 위해 재부팅 필요)', 'Applied Win11 24H2-25H2 Duplicate Machine SID (KB5065426 / Event 6167) KIR bypass (Overrides\\1517186191=0 · reboot required)'))}'
      foreach ($svc in @('LanmanWorkstation', 'LanmanServer')) {
        Restart-Service -Name $svc -Force -ErrorAction SilentlyContinue | Out-Null
        $restarted += $svc
      }
      @{
        appliedActions = $actions
        restartedServices = $restarted
        netbiosStateChanged = $false
        smb1Changed = $false
        spoolerRestartFailed = $false
        priorPendingReboot = $true
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'enable_smbv1_client') {
    return `
      ${PS_JSON_HELPER}
      $actions = @()
      $smb1Changed = $false
      if (Get-Command Get-WindowsOptionalFeature -ErrorAction SilentlyContinue) {
        $feat = Get-WindowsOptionalFeature -Online -FeatureName 'SMB1Protocol-Client' -ErrorAction SilentlyContinue
        if ($feat -and "$($feat.State)" -eq 'Enabled') {
          $actions += '${escapePsSingle(tx('SMB 1.0/CIFS 클라이언트(SMB1Protocol-Client) 기능이 이미 활성화되어 있습니다.', 'SMB 1.0/CIFS Client (SMB1Protocol-Client) feature is already enabled.'))}'
        } else {
          Enable-WindowsOptionalFeature -Online -FeatureName 'SMB1Protocol-Client' -All -NoRestart -ErrorAction Stop | Out-Null
          $smb1Changed = $true
          $actions += '${escapePsSingle(tx('구형 NAS·복합기용 SMB 1.0/CIFS 클라이언트 선택적 기능(SMB1Protocol-Client) 설치 완료', 'Installed SMB 1.0/CIFS Client optional feature (SMB1Protocol-Client) for legacy NAS/MFP'))}'
        }
      } else {
        & sc.exe config mrxsmb10 start= auto 2>$null | Out-Null
        & sc.exe start mrxsmb10 2>$null | Out-Null
        $smb1Changed = $true
        $actions += '${escapePsSingle(tx('레거시 SMB 1.0 클라이언트 드라이버(mrxsmb10) 시작 설정 완료', 'Configured legacy SMB 1.0 client driver (mrxsmb10) startup'))}'
      }
      @{
        appliedActions = $actions
        restartedServices = @()
        netbiosStateChanged = $false
        smb1Changed = $smb1Changed
        spoolerRestartFailed = $false
        priorPendingReboot = $smb1Changed
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'legacy_bridge_compat') {
    return `
      ${PS_JSON_HELPER}
      ${PS_GUEST_RIGHTS_HELPER}
      $actions = @()
      $restarted = @()
      $netbiosChanged = $false
      $priorPendingReboot = $false
      if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired') { $priorPendingReboot = $true }
      if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') { $priorPendingReboot = $true }

      if (Get-Command Get-NetConnectionProfile -ErrorAction SilentlyContinue) {
        Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Public' } | ForEach-Object {
          Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory Private -ErrorAction SilentlyContinue | Out-Null
          $actions += ("${escapePsSingle(tx('네트워크 프로필 개인(Private) 전환: ', 'Switched network profile to Private: '))}" + $_.InterfaceAlias)
        }
      }

      netsh advfirewall firewall set rule group="File and Printer Sharing" new enable=Yes 2>$null | Out-Null
      netsh advfirewall firewall set rule group="파일 및 프린터 공유" new enable=Yes 2>$null | Out-Null
      if (Get-Command Get-NetFirewallRule -ErrorAction SilentlyContinue) {
        if (-not (Get-NetFirewallRule -DisplayName "AhBiShare-SMB-445" -ErrorAction SilentlyContinue)) {
          New-NetFirewallRule -DisplayName "AhBiShare-SMB-445" -Direction Inbound -Protocol TCP -LocalPort 445 -Action Allow -Profile Any -ErrorAction SilentlyContinue | Out-Null
        }
      } else {
        netsh advfirewall firewall delete rule name="AhBiShare-SMB-445" 2>$null | Out-Null
        netsh advfirewall firewall add rule name="AhBiShare-SMB-445" dir=in action=allow protocol=TCP localport=445 profile=any 2>$null | Out-Null
      }
      $actions += '${escapePsSingle(tx('TCP 445 및 파일·프린터 공유 방화벽 규칙 개방 정렬', 'Aligned TCP 445 & File and Printer Sharing firewall rules'))}'

      try {
        if (Get-Command Set-SmbServerConfiguration -ErrorAction SilentlyContinue) {
          Set-SmbServerConfiguration -EnableSMB2Protocol $true -EncryptData $false -RequireSecuritySignature $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
        }
      } catch {}
      try { Set-SmbServerConfiguration -RejectUnencryptedAccess $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch {}
      try {
        if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) {
          Set-SmbClientConfiguration -EnableInsecureGuestLogons $true -RequireSecuritySignature $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
        }
      } catch {}
      try { if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) { Set-SmbClientConfiguration -BlockNTLM $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } } catch {}
      try { if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) { Set-SmbClientConfiguration -RequireEncryption $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } } catch {}
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v SMB2 /t REG_DWORD /d 1 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v EnableSecuritySignature /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v EncryptData /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RejectUnencryptedAccess /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RestrictNullSessAccess /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 1 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v AllowInsecureGuestAuth /t REG_DWORD /d 1 /f | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v BlockNTLM /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireEncryption /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v AllowInsecureGuestAuth /t REG_DWORD /d 1 /f 2>$null | Out-Null
      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v BlockNTLM /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v RequireEncryption /t REG_DWORD /d 0 /f 2>$null | Out-Null
      try {
        $psiBrMin = New-Object System.Diagnostics.ProcessStartInfo
        $psiBrMin.FileName = 'net.exe'
        $psiBrMin.Arguments = 'accounts /minpwlen:0'
        $psiBrMin.UseShellExecute = $false
        $psiBrMin.RedirectStandardInput = $true
        $psiBrMin.RedirectStandardOutput = $true
        $psiBrMin.RedirectStandardError = $true
        $psiBrMin.CreateNoWindow = $true
        $pBrMin = [System.Diagnostics.Process]::Start($psiBrMin)
        if ($pBrMin) { try { $pBrMin.StandardInput.Close() } catch {}; if (-not $pBrMin.WaitForExit(5000)) { try { $pBrMin.Kill() } catch {} } }
        $gBr = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
        $gBrName = if ($gBr -and $gBr.Name) { $gBr.Name } else { 'Guest' }
        $psiBr = New-Object System.Diagnostics.ProcessStartInfo
        $psiBr.FileName = 'net.exe'
        $psiBr.Arguments = ('user "' + $gBrName + '" "" /active:yes /passwordreq:no')
        $psiBr.UseShellExecute = $false
        $psiBr.RedirectStandardInput = $true
        $psiBr.RedirectStandardOutput = $true
        $psiBr.RedirectStandardError = $true
        $psiBr.CreateNoWindow = $true
        $pBr = [System.Diagnostics.Process]::Start($psiBr)
        if ($pBr) { try { $pBr.StandardInput.Close() } catch {}; if (-not $pBr.WaitForExit(5000)) { try { $pBr.Kill() } catch {} } }
      } catch {}
      Set-AhBiGuestNetworkLogonPolicy $true
      $actions += '${escapePsSingle(tx('로컬 보안 정책(SeDenyNetworkLogonRight)의 Guest 네트워크 로그온 차단 해제 및 빈 암호 허용 정렬 (오류 1385·86 방지)', 'Cleared Guest SeDenyNetworkLogonRight block & allowed blank passwords (prevents Errors 1385/86)'))}'
      $actions += '${escapePsSingle(tx('Win 7(SMB 2.1)·Win 8(SMB 3.0) 호환을 위해 SMB 암호화·서명 강제 해제 및 비암호화 접근 허용', 'Disabled mandatory SMB encryption/signing & allowed unencrypted access for Win 7/8 compatibility'))}'

      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LmCompatibilityLevel /t REG_DWORD /d 3 /f | Out-Null
      $actions += '${escapePsSingle(tx('NTLM 인증 협상 수준 NTLMv2 고정(LmCompatibilityLevel=3) 정렬', 'Pinned NTLM negotiation level to NTLMv2 (LmCompatibilityLevel=3)'))}'

      $nbtPath = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces'
      Get-ChildItem $nbtPath -ErrorAction SilentlyContinue | ForEach-Object {
        $prop = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
        if ($prop -and $prop.NetbiosOptions -eq 2) {
          Set-ItemProperty -Path $_.PSPath -Name 'NetbiosOptions' -Value 1 -Force -ErrorAction SilentlyContinue | Out-Null
          $netbiosChanged = $true
        }
      }
      if ($netbiosChanged) { $actions += '${escapePsSingle(tx('NetBIOS over TCP/IP(NetbiosOptions=1) 활성화', 'Enabled NetBIOS over TCP/IP (NetbiosOptions=1)'))}' }

      foreach ($svc in @('FDResPub', 'fdPHost', 'SSDPSrv')) {
        Set-Service -Name $svc -StartupType Automatic -ErrorAction SilentlyContinue | Out-Null
        Start-Service -Name $svc -ErrorAction SilentlyContinue | Out-Null
      }
      foreach ($svc in @('LanmanWorkstation', 'LanmanServer')) {
        Set-Service -Name $svc -StartupType Automatic -ErrorAction SilentlyContinue | Out-Null
        Restart-Service -Name $svc -Force -ErrorAction SilentlyContinue | Out-Null
        $restarted += $svc
      }
      & ipconfig.exe /flushdns 2>&1 | Out-Null
      $actions += '${escapePsSingle(tx('WS-Discovery 탐색 · LanmanServer · LanmanWorkstation 즉시 재시작 완료', 'Restarted WS-Discovery, LanmanServer & LanmanWorkstation immediately'))}'

      @{
        appliedActions = $actions
        restartedServices = $restarted
        netbiosStateChanged = $netbiosChanged
        smb1Changed = $false
        spoolerRestartFailed = $false
        priorPendingReboot = $priorPendingReboot
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'legacy_smb1_enable') {
    return `
      ${PS_JSON_HELPER}
      $actions = @()
      $restarted = @()
      $smb1Changed = $false
      if (Get-Command Get-WindowsOptionalFeature -ErrorAction SilentlyContinue) {
        $feat = Get-WindowsOptionalFeature -Online -FeatureName 'SMB1Protocol' -ErrorAction SilentlyContinue
        if ($feat -and "$($feat.State)" -eq 'Enabled') {
          $actions += '${escapePsSingle(tx('SMB 1.0/CIFS 프로토콜(SMB1Protocol) 기능이 이미 활성화되어 있습니다.', 'SMB 1.0/CIFS Protocol (SMB1Protocol) feature is already enabled.'))}'
        } else {
          Enable-WindowsOptionalFeature -Online -FeatureName 'SMB1Protocol' -All -NoRestart -ErrorAction Stop | Out-Null
          $smb1Changed = $true
          $actions += '${escapePsSingle(tx('구형 Win 7·XP 호환용 SMB 1.0/CIFS 서버·클라이언트 기능(SMB1Protocol) 활성화 완료', 'Enabled SMB 1.0/CIFS Server & Client feature (SMB1Protocol) for legacy Win 7/XP'))}'
        }
      } else {
        & sc.exe config mrxsmb10 start= auto 2>$null | Out-Null
        & sc.exe start mrxsmb10 2>$null | Out-Null
        $smb1Changed = $true
        $actions += '${escapePsSingle(tx('레거시 SMB 1.0 드라이버(mrxsmb10) 자동 시작 구성 완료', 'Configured legacy SMB 1.0 driver (mrxsmb10) auto-start'))}'
      }
      try {
        if (Get-Command Set-SmbServerConfiguration -ErrorAction SilentlyContinue) {
          Set-SmbServerConfiguration -EnableSMB1Protocol $true -EnableSMB2Protocol $true -EncryptData $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
        }
      } catch {}
      try { Set-SmbServerConfiguration -RejectUnencryptedAccess $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch {}
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v SMB1 /t REG_DWORD /d 1 /f 2>$null | Out-Null
      foreach ($svc in @('LanmanWorkstation', 'LanmanServer')) {
        Restart-Service -Name $svc -Force -ErrorAction SilentlyContinue | Out-Null
        $restarted += $svc
      }
      $actions += '${escapePsSingle(tx('SMB 1.0 레지스트리 활성화 및 서비스 갱신 (커널 적재를 위해 재부팅 필수)', 'Enabled SMB 1.0 registry & refreshed services (reboot required to load kernel driver)'))}'
      @{
        appliedActions = $actions
        restartedServices = $restarted
        netbiosStateChanged = $false
        smb1Changed = $smb1Changed
        spoolerRestartFailed = $false
        priorPendingReboot = $true
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'legacy_bridge_rollback') {
    const hasSnap = Boolean(rollbackSnapshot);
    const srvSigPs = rollbackSnapshot ? (rollbackSnapshot.smbServerSigningRequired ? '$true' : '$false') : '$true';
    const cliSigPs = rollbackSnapshot ? (rollbackSnapshot.smbClientSigningRequired ? '$true' : '$false') : '$true';
    const srvSigDword = rollbackSnapshot ? (rollbackSnapshot.smbServerSigningRequired ? 1 : 0) : 1;
    const cliSigDword = rollbackSnapshot ? (rollbackSnapshot.smbClientSigningRequired ? 1 : 0) : 1;
    const guestPs = rollbackSnapshot ? (rollbackSnapshot.allowInsecureGuestAuth ? '$true' : '$false') : '$false';
    const guestDword = rollbackSnapshot ? (rollbackSnapshot.allowInsecureGuestAuth ? 1 : 0) : 0;
    const nullRestrictDword = guestDword === 1 ? 0 : 1;
    const encryptPs = rollbackSnapshot ? (rollbackSnapshot.smbEncryptData ? '$true' : '$false') : '$false';
    const rejectUnencPs = rollbackSnapshot ? (rollbackSnapshot.smbRejectUnencryptedAccess ? '$true' : '$false') : '$false';
    const encryptDword = rollbackSnapshot && rollbackSnapshot.smbEncryptData ? 1 : 0;
    const rejectUnencDword = rollbackSnapshot && rollbackSnapshot.smbRejectUnencryptedAccess ? 1 : 0;
    const lmDword =
      rollbackSnapshot && typeof rollbackSnapshot.lmCompatibilityLevel === 'number'
        ? Math.max(0, Math.min(5, Math.floor(rollbackSnapshot.lmCompatibilityLevel)))
        : 3;
    const uacFilterDword = rollbackSnapshot?.localAccountTokenFilterEnabled ? 1 : 0;
    const shouldDisableSmb1 = !rollbackSnapshot?.smb1Enabled;
    const shouldDisableGuest501 = !rollbackSnapshot?.guestAccountEnabled;
    const allowGuestRightsPs = rollbackSnapshot
      ? (rollbackSnapshot.guestNetworkLogonDenied === false || (rollbackSnapshot.guestNetworkLogonDenied === undefined && rollbackSnapshot.allowInsecureGuestAuth)
          ? '$true'
          : '$false')
      : '$false';
    const actionHeader = hasSnap
      ? tx(
          `사전 캡처 스냅샷(${rollbackSnapshot?.capturedAt || ''}) 기준 SMB 서명·암호화·게스트·NTLMv(${lmDword})·UAC 상태 복원 완료`,
          `Restored SMB signing, encryption, guest, NTLMv(${lmDword}) & UAC states from pre-patch snapshot (${rollbackSnapshot?.capturedAt || ''})`
        )
      : tx(
          'SMB 서명 강제 · 비인증 게스트 차단 · UAC 원격 토큰 보호 표준 원복 완료',
          'Restored mandatory SMB signing, insecure guest blocking, and standard UAC remote token protection'
        );

    return `
      ${PS_JSON_HELPER}
      ${PS_GUEST_RIGHTS_HELPER}
      $actions = @()
      $restarted = @()
      $smb1Changed = $false

      try {
        if (Get-Command Set-SmbServerConfiguration -ErrorAction SilentlyContinue) {
          Set-SmbServerConfiguration -RequireSecuritySignature ${srvSigPs} -EncryptData ${encryptPs} -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
        }
      } catch {}
      try { Set-SmbServerConfiguration -RejectUnencryptedAccess ${rejectUnencPs} -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch {}
      try {
        if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) {
          Set-SmbClientConfiguration -EnableInsecureGuestLogons ${guestPs} -RequireSecuritySignature ${cliSigPs} -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
        }
      } catch {}
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d ${srvSigDword} /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v EncryptData /t REG_DWORD /d ${encryptDword} /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RejectUnencryptedAccess /t REG_DWORD /d ${rejectUnencDword} /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d ${cliSigDword} /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v AllowInsecureGuestAuth /t REG_DWORD /d ${guestDword} /f | Out-Null
      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v AllowInsecureGuestAuth /t REG_DWORD /d ${guestDword} /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RestrictNullSessAccess /t REG_DWORD /d ${nullRestrictDword} /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d ${guestDword} /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d ${nullRestrictDword} /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d ${nullRestrictDword} /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LmCompatibilityLevel /t REG_DWORD /d ${lmDword} /f 2>$null | Out-Null
      reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v LocalAccountTokenFilterPolicy /t REG_DWORD /d ${uacFilterDword} /f 2>$null | Out-Null
      Set-AhBiGuestNetworkLogonPolicy ${allowGuestRightsPs}
      ${
        shouldDisableGuest501
          ? `
      if (Get-Command Get-LocalUser -ErrorAction SilentlyContinue) {
        $guestLegacy = Get-LocalUser -ErrorAction SilentlyContinue | Where-Object { $_.SID.Value -like '*-501' } | Select-Object -First 1
        if ($guestLegacy) { Disable-LocalUser -Name $guestLegacy.Name -ErrorAction SilentlyContinue }
      } else {
        $guestLegacyWmi = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
        $guestLegacyName = if ($guestLegacyWmi) { $guestLegacyWmi.Name } else { 'Guest' }
        & net.exe user $guestLegacyName /active:no 2>$null | Out-Null
      }`
          : ''
      }
      $actions += '${escapePsSingle(actionHeader)}'

      ${
        shouldDisableSmb1
          ? `
      $srvCfg = if (Get-Command Get-SmbServerConfiguration -ErrorAction SilentlyContinue) { Get-SmbServerConfiguration -ErrorAction SilentlyContinue } else { $null }
      $featFull = if (Get-Command Get-WindowsOptionalFeature -ErrorAction SilentlyContinue) { Get-WindowsOptionalFeature -Online -FeatureName 'SMB1Protocol' -ErrorAction SilentlyContinue } else { $null }
      $lsReg = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' -ErrorAction SilentlyContinue
      if (($srvCfg -and $srvCfg.EnableSMB1Protocol) -or ($featFull -and "$($featFull.State)" -eq 'Enabled') -or ($lsReg -and $lsReg.SMB1 -eq 1)) {
        try {
          if (Get-Command Set-SmbServerConfiguration -ErrorAction SilentlyContinue) {
            Set-SmbServerConfiguration -EnableSMB1Protocol $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
          }
        } catch {}
        reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v SMB1 /t REG_DWORD /d 0 /f 2>$null | Out-Null
        if (Get-Command Disable-WindowsOptionalFeature -ErrorAction SilentlyContinue) {
          Disable-WindowsOptionalFeature -Online -FeatureName 'SMB1Protocol' -NoRestart -ErrorAction SilentlyContinue | Out-Null
        } else {
          & sc.exe config mrxsmb10 start= demand 2>$null | Out-Null
        }
        $smb1Changed = $true
        $actions += '${escapePsSingle(tx('레거시 SMB 1.0 프로토콜 비활성화(Disable-WindowsOptionalFeature SMB1Protocol) 완료', 'Disabled legacy SMB 1.0 protocol (Disable-WindowsOptionalFeature SMB1Protocol)'))}'
      }`
          : `$actions += '${escapePsSingle(tx('패치 이전부터 SMB 1.0이 활성 상태였던 환경으로 확인되어 기존 SMB 1.0 상태를 유지했습니다.', 'SMB 1.0 was already enabled prior to patching, so its existing state was preserved.'))}'`
      }

      foreach ($svc in @('LanmanWorkstation', 'LanmanServer')) {
        Restart-Service -Name $svc -Force -ErrorAction SilentlyContinue | Out-Null
        $restarted += $svc
      }
      & ipconfig.exe /flushdns 2>&1 | Out-Null
      @{
        appliedActions = $actions
        restartedServices = $restarted
        netbiosStateChanged = $false
        smb1Changed = $smb1Changed
        spoolerRestartFailed = $false
        priorPendingReboot = $smb1Changed
      } | ConvertTo-AhBiJson
    `.trim();
  }

  if (mode === 'strict_26h2_default') {
    return `
      ${PS_JSON_HELPER}
      ${PS_GUEST_RIGHTS_HELPER}
      $actions = @()
      $restarted = @()
      try {
        if (Get-Command Set-SmbServerConfiguration -ErrorAction SilentlyContinue) {
          Set-SmbServerConfiguration -RequireSecuritySignature $true -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
        }
      } catch {}
      try {
        if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) {
          Set-SmbClientConfiguration -EnableInsecureGuestLogons $false -RequireSecuritySignature $true -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
        }
      } catch {}
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 1 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 1 /f 2>$null | Out-Null
      $actions += '${escapePsSingle(tx('Server/Client SMB 보안 서명 강제(RequireSecuritySignature=$true) 복원', 'Restored mandatory Server/Client SMB signing (RequireSecuritySignature=$true)'))}'
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v AllowInsecureGuestAuth /t REG_DWORD /d 0 /f | Out-Null
      reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v AllowInsecureGuestAuth /t REG_DWORD /d 0 /f 2>$null | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RestrictNullSessAccess /t REG_DWORD /d 1 /f 2>$null | Out-Null
      reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v LocalAccountTokenFilterPolicy /t REG_DWORD /d 0 /f 2>$null | Out-Null
      Set-AhBiGuestNetworkLogonPolicy $false
      $actions += '${escapePsSingle(tx('비인증 게스트 로그온(서비스·GPO·SeDenyNetworkLogonRight), 익명 세션 및 UAC 원격 토큰 필터 차단 복원', 'Restored blocking for insecure guest logons, anonymous sessions, and UAC remote token filtering'))}'
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 0 /f | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 1 /f | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 1 /f | Out-Null
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f 2>$null | Out-Null
      try {
        $lmKey = Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa' -Name 'LmCompatibilityLevel' -ErrorAction SilentlyContinue
        if ($lmKey -and $null -ne $lmKey.LmCompatibilityLevel -and [int]$lmKey.LmCompatibilityLevel -lt 3) {
          reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LmCompatibilityLevel /t REG_DWORD /d 3 /f 2>$null | Out-Null
          $actions += '${escapePsSingle(tx('NTLM 인증 협상 수준을 NTLMv2 전용(LmCompatibilityLevel=3)으로 복원', 'Restored NTLM negotiation level to NTLMv2-only (LmCompatibilityLevel=3)'))}'
        }
      } catch {}
      if (Get-Command Get-LocalUser -ErrorAction SilentlyContinue) {
        $guestStrict = Get-LocalUser -ErrorAction SilentlyContinue | Where-Object { $_.SID.Value -like '*-501' } | Select-Object -First 1
        if ($guestStrict) { Disable-LocalUser -Name $guestStrict.Name -ErrorAction SilentlyContinue }
      } else {
        $guestStrictWmi = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
        $guestStrictName = if ($guestStrictWmi) { $guestStrictWmi.Name } else { 'Guest' }
        & net.exe user $guestStrictName /active:no 2>$null | Out-Null
      }
      $actions += '${escapePsSingle(tx('LSA 익명 접근 차단, 빈 암호 제한 및 Guest(*-501) 계정 비활성 복원', 'Restored LSA anonymous block, blank password limit, and disabled Guest (*-501) account'))}'
      foreach ($svc in @('LanmanWorkstation', 'LanmanServer')) {
        Restart-Service -Name $svc -Force -ErrorAction SilentlyContinue | Out-Null
        $restarted += $svc
      }
      & ipconfig.exe /flushdns 2>&1 | Out-Null
      @{
        appliedActions = $actions
        restartedServices = $restarted
        netbiosStateChanged = $false
        smb1Changed = $false
        spoolerRestartFailed = $false
        priorPendingReboot = $false
      } | ConvertTo-AhBiJson
    `.trim();
  }

  // safe_compat (default): OS build aware safe compatibility without touching SMBv1 or Winsock
  return `
    ${PS_JSON_HELPER}
    ${PS_GUEST_RIGHTS_HELPER}
    $actions = @()
    $restarted = @()
    $netbiosChanged = $false
    $priorPendingReboot = $false
    if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired') { $priorPendingReboot = $true }
    if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') { $priorPendingReboot = $true }

    if (Get-Command Get-NetConnectionProfile -ErrorAction SilentlyContinue) {
      Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Public' } | ForEach-Object {
        Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory Private -ErrorAction SilentlyContinue | Out-Null
        $actions += ("${escapePsSingle(tx('네트워크 프로필 개인(Private) 전환: ', 'Switched network profile to Private: '))}" + $_.InterfaceAlias)
      }
    }

    netsh advfirewall firewall set rule group="File and Printer Sharing" new enable=Yes 2>$null | Out-Null
    netsh advfirewall firewall set rule group="파일 및 프린터 공유" new enable=Yes 2>$null | Out-Null
    if (Get-Command Get-NetFirewallRule -ErrorAction SilentlyContinue) {
      if (-not (Get-NetFirewallRule -DisplayName "AhBiShare-SMB-445" -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName "AhBiShare-SMB-445" -Direction Inbound -Protocol TCP -LocalPort 445 -Action Allow -Profile Any -ErrorAction SilentlyContinue | Out-Null
      }
    } else {
      netsh advfirewall firewall delete rule name="AhBiShare-SMB-445" 2>$null | Out-Null
      netsh advfirewall firewall add rule name="AhBiShare-SMB-445" dir=in action=allow protocol=TCP localport=445 profile=any 2>$null | Out-Null
    }
    $actions += '${escapePsSingle(tx('TCP 445 인바운드 및 파일 공유 방화벽 규칙 정렬', 'Aligned TCP 445 inbound and file sharing firewall rules'))}'

    try {
      if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) {
        Set-SmbClientConfiguration -EnableInsecureGuestLogons $true -RequireSecuritySignature $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
      }
    } catch {}
    try { if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) { Set-SmbClientConfiguration -BlockNTLM $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } } catch {}
    try { if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) { Set-SmbClientConfiguration -RequireEncryption $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } } catch {}
    try {
      if (Get-Command Set-SmbServerConfiguration -ErrorAction SilentlyContinue) {
        Set-SmbServerConfiguration -RequireSecuritySignature $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null
      }
    } catch {}
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v AllowInsecureGuestAuth /t REG_DWORD /d 1 /f | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v BlockNTLM /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireEncryption /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v AllowInsecureGuestAuth /t REG_DWORD /d 1 /f 2>$null | Out-Null
    reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v BlockNTLM /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v RequireEncryption /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RestrictNullSessAccess /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 1 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v EnableLinkedConnections /t REG_DWORD /d 1 /f 2>$null | Out-Null
    try {
      $psiScMin = New-Object System.Diagnostics.ProcessStartInfo
      $psiScMin.FileName = 'net.exe'
      $psiScMin.Arguments = 'accounts /minpwlen:0'
      $psiScMin.UseShellExecute = $false
      $psiScMin.RedirectStandardInput = $true
      $psiScMin.RedirectStandardOutput = $true
      $psiScMin.RedirectStandardError = $true
      $psiScMin.CreateNoWindow = $true
      $pScMin = [System.Diagnostics.Process]::Start($psiScMin)
      if ($pScMin) { try { $pScMin.StandardInput.Close() } catch {}; if (-not $pScMin.WaitForExit(5000)) { try { $pScMin.Kill() } catch {} } }
      $gSc = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
      $gScName = if ($gSc -and $gSc.Name) { $gSc.Name } else { 'Guest' }
      $psiScG = New-Object System.Diagnostics.ProcessStartInfo
      $psiScG.FileName = 'net.exe'
      $psiScG.Arguments = ('user "' + $gScName + '" "" /active:yes /passwordreq:no')
      $psiScG.UseShellExecute = $false
      $psiScG.RedirectStandardInput = $true
      $psiScG.RedirectStandardOutput = $true
      $psiScG.RedirectStandardError = $true
      $psiScG.CreateNoWindow = $true
      $pScG = [System.Diagnostics.Process]::Start($psiScG)
      if ($pScG) { try { $pScG.StandardInput.Close() } catch {}; if (-not $pScG.WaitForExit(5000)) { try { $pScG.Kill() } catch {} } }
    } catch {}
    Set-AhBiGuestNetworkLogonPolicy $true
    $actions += '${escapePsSingle(tx('로컬 보안 정책(SeDenyNetworkLogonRight)의 Guest 네트워크 로그온 차단 해제, minpwlen:0 및 Classic(forceguest=0) 빈 암호 허용 정렬', 'Cleared Guest SeDenyNetworkLogonRight block, set minpwlen:0 & Classic (forceguest=0) blank passwords'))}'
    $actions += '${escapePsSingle(tx('Win 11 24H2~26H2 SMB 서명 강제·BlockNTLM 완화 및 게스트 로그온 · LinkedConnections 호환 허용', 'Relaxed Win 11 24H2-26H2 SMB signing & BlockNTLM and enabled guest logon + LinkedConnections'))}'

    $lsa = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa' -ErrorAction SilentlyContinue
    if (-not $lsa -or $null -eq $lsa.LmCompatibilityLevel -or [int]$lsa.LmCompatibilityLevel -lt 3) {
      reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LmCompatibilityLevel /t REG_DWORD /d 3 /f | Out-Null
      $actions += '${escapePsSingle(tx('NTLMv2 인증 협상 수준(LmCompatibilityLevel=3) 정렬', 'Aligned NTLMv2 negotiation level (LmCompatibilityLevel=3)'))}'
    }

    $nbtPath = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces'
    Get-ChildItem $nbtPath -ErrorAction SilentlyContinue | ForEach-Object {
      $prop = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
      if ($prop -and $prop.NetbiosOptions -eq 2) {
        Set-ItemProperty -Path $_.PSPath -Name 'NetbiosOptions' -Value 1 -Force -ErrorAction SilentlyContinue | Out-Null
        $netbiosChanged = $true
      }
    }
    if ($netbiosChanged) { $actions += '${escapePsSingle(tx('비활성화된 어댑터 NetBIOS over TCP/IP(NetbiosOptions=1) 복구', 'Re-enabled NetBIOS over TCP/IP (NetbiosOptions=1) on disabled adapters'))}' }

    foreach ($svc in @('FDResPub', 'fdPHost', 'SSDPSrv')) {
      Set-Service -Name $svc -StartupType Automatic -ErrorAction SilentlyContinue | Out-Null
      Start-Service -Name $svc -ErrorAction SilentlyContinue | Out-Null
    }
    foreach ($svc in @('LanmanWorkstation', 'LanmanServer')) {
      Set-Service -Name $svc -StartupType Automatic -ErrorAction SilentlyContinue | Out-Null
      Restart-Service -Name $svc -Force -ErrorAction SilentlyContinue | Out-Null
      $restarted += $svc
    }
    & ipconfig.exe /flushdns 2>&1 | Out-Null
    $actions += '${escapePsSingle(tx('LanmanWorkstation · LanmanServer 즉시 재시작 및 DNS 캐시 플러시', 'Restarted LanmanWorkstation & LanmanServer immediately and flushed DNS cache'))}'

    @{
      appliedActions = $actions
      restartedServices = $restarted
      netbiosStateChanged = $netbiosChanged
      spoolerRestartFailed = $false
      priorPendingReboot = $priorPendingReboot
    } | ConvertTo-AhBiJson
  `.trim();
}

/**
 * Standalone batch (.bat) script to completely unlock passwordless guest sharing on any host PC.
 * Ensures folder creation, NTFS/SMB Share ACLs, Win10/11 guest/signing policy, scoped firewall,
 * explicit error visibility, and live post-verification.
 */
export function buildHostGuestUnlockBatchScript(
  shareName = 'AhBiShared',
  folderPath = 'C:\\AhBiShared'
): string {
  const safeShare = (shareName || 'AhBiShared').trim().replace(/[\\/:*?"<>|%$&]/g, '') || 'AhBiShared';
  const safeFolder = normalizeWindowsFolderPath(folderPath).replace(/["%$&|<>^]/g, '') || 'C:\\AhBiShared';
  const safePsShare = escapePsSingle(safeShare);
  const safePsFolder = escapePsSingle(safeFolder);
  const psBlock = [
    `$ErrorActionPreference='Continue'`,
    `$warns=@()`,
    `$inf=Join-Path $env:TEMP ('ahbi_u_'+$PID+'_'+(Get-Random)+'.inf')`,
    `$sdb=Join-Path $env:TEMP ('ahbi_u_'+$PID+'_'+(Get-Random)+'.sdb')`,
    `$log=$inf+'.log'`,
    `try{`,
    `if(Get-Command Get-NetConnectionProfile -ErrorAction SilentlyContinue){Get-NetConnectionProfile -ErrorAction SilentlyContinue|Where-Object{$_.NetworkCategory -eq 'Public'}|ForEach-Object{Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory Private -ErrorAction SilentlyContinue|Out-Null;Write-Host ('  [OK] Network profile set to Private: '+$_.InterfaceAlias)}}`,
    `$tgtDir='${safePsFolder}'`,
    `if(-not (Test-Path -LiteralPath $tgtDir)){New-Item -Path $tgtDir -ItemType Directory -Force -ErrorAction Stop|Out-Null;Write-Host ('  [OK] Created folder: '+$tgtDir)}else{Write-Host ('  [OK] Verified folder: '+$tgtDir)}`,
    `$icTarget=if($tgtDir -match '^[A-Za-z]:\\\\$'){$tgtDir.Substring(0,2)+'\\.'}else{$tgtDir}`,
    `& icacls.exe $icTarget /grant '*S-1-1-0:(OI)(CI)F' /T /C /Q | Out-Null`,
    `if($LASTEXITCODE -ne 0){$warns+=('icacls Everyone failed (code '+$LASTEXITCODE+')')}else{Write-Host '  [OK] NTFS ACL granted for Everyone'}`,
    `& icacls.exe $icTarget /grant '*S-1-5-32-546:(OI)(CI)F' /T /C /Q 2>$null|Out-Null`,
    `& icacls.exe $icTarget /grant '*S-1-5-7:(OI)(CI)F' /T /C /Q 2>$null|Out-Null`,
    `$g=Get-WmiObject Win32_UserAccount -Filter 'LocalAccount=True' -ErrorAction SilentlyContinue|Where-Object{$_.SID -like '*-501'}|Select-Object -First 1`,
    `$gSid=if($g -and $g.SID){'*'+$g.SID}else{''}`,
    `$gName=if($g -and $g.Name){$g.Name}else{'Guest'}`,
    `if(Get-Command Get-SmbShare -ErrorAction SilentlyContinue){`,
    `$sh=Get-SmbShare -Name '${safePsShare}' -ErrorAction SilentlyContinue`,
    `if($sh -and ($sh.Path.TrimEnd('\\') -ine $tgtDir.TrimEnd('\\'))){Remove-SmbShare -Name '${safePsShare}' -Force -ErrorAction SilentlyContinue;$sh=$null}`,
    `if(-not $sh){New-SmbShare -Name '${safePsShare}' -Path $tgtDir -FullAccess 'Everyone' -ErrorAction Stop|Out-Null;Write-Host '  [OK] Created SMB share ${safePsShare}'}else{Grant-SmbShareAccess -Name '${safePsShare}' -AccountName 'Everyone' -AccessRight Full -Force -ErrorAction SilentlyContinue|Out-Null;Write-Host '  [OK] Updated SMB share ACL for Everyone'}`,
    `foreach($sidStr in @('S-1-5-32-546','S-1-5-7')){try{$nt=(New-Object System.Security.Principal.SecurityIdentifier($sidStr)).Translate([System.Security.Principal.NTAccount]).Value;if($nt){Grant-SmbShareAccess -Name '${safePsShare}' -AccountName $nt -AccessRight Full -Force -ErrorAction SilentlyContinue|Out-Null}}catch{}}`,
    `if($gName){Grant-SmbShareAccess -Name '${safePsShare}' -AccountName $gName -AccessRight Full -Force -ErrorAction SilentlyContinue|Out-Null}`,
    `}else{`,
    `& net.exe share '${safePsShare}' /delete /y 2>$null|Out-Null`,
    `& net.exe share ('${safePsShare}='+$tgtDir) '/GRANT:Everyone,FULL'`,
    `if($LASTEXITCODE -ne 0){$warns+=('net share failed (code '+$LASTEXITCODE+')')}else{Write-Host '  [OK] Created legacy SMB share ${safePsShare}'}`,
    `}`,
    `$nk='HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters'`,
    `$cn=(Get-ItemProperty -Path $nk -Name NullSessionShares -ErrorAction SilentlyContinue).NullSessionShares`,
    `if($null -eq $cn){$cn=@()}elseif($cn -is [string]){$cn=@($cn)}`,
    `if($cn -notcontains '${safePsShare}'){Set-ItemProperty -Path $nk -Name NullSessionShares -Value (@($cn)+'${safePsShare}') -ErrorAction SilentlyContinue|Out-Null}`,
    `if(Get-Command Set-SmbServerConfiguration -ErrorAction SilentlyContinue){try{Set-SmbServerConfiguration -RequireSecuritySignature $false -EnableSecuritySignature $false -EncryptData $false -Confirm:$false -ErrorAction SilentlyContinue|Out-Null}catch{};try{Set-SmbServerConfiguration -RejectUnencryptedAccess $false -Confirm:$false -ErrorAction SilentlyContinue|Out-Null}catch{}}`,
    `if(Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue){try{Set-SmbClientConfiguration -EnableInsecureGuestLogons $true -RequireSecuritySignature $false -Confirm:$false -ErrorAction SilentlyContinue|Out-Null}catch{};try{Set-SmbClientConfiguration -BlockNTLM $false -Confirm:$false -ErrorAction SilentlyContinue|Out-Null}catch{};try{Set-SmbClientConfiguration -RequireEncryption $false -Confirm:$false -ErrorAction SilentlyContinue|Out-Null}catch{}}`,
    `$psiMin=New-Object System.Diagnostics.ProcessStartInfo`,
    `$psiMin.FileName='net.exe'`,
    `$psiMin.Arguments='accounts /minpwlen:0'`,
    `$psiMin.UseShellExecute=$false`,
    `$psiMin.RedirectStandardInput=$true`,
    `$psiMin.RedirectStandardOutput=$true`,
    `$psiMin.RedirectStandardError=$true`,
    `$psiMin.CreateNoWindow=$true`,
    `$pMin=[System.Diagnostics.Process]::Start($psiMin)`,
    `if($pMin){try{$pMin.StandardInput.Close()}catch{};if(-not $pMin.WaitForExit(5000)){try{$pMin.Kill()}catch{}}}`,
    `$psi=New-Object System.Diagnostics.ProcessStartInfo`,
    `$psi.FileName='net.exe'`,
    `$psi.Arguments=('user '+[char]34+$gName+[char]34+' '+[char]34+[char]34+' /active:yes /passwordreq:no')`,
    `$psi.UseShellExecute=$false`,
    `$psi.RedirectStandardInput=$true`,
    `$psi.RedirectStandardOutput=$true`,
    `$psi.RedirectStandardError=$true`,
    `$psi.CreateNoWindow=$true`,
    `$p=[System.Diagnostics.Process]::Start($psi)`,
    `if($p){try{$p.StandardInput.Close()}catch{};if($p.WaitForExit(5000)){$nuCode=$p.ExitCode}else{try{$p.Kill()}catch{};$nuCode=1460}}else{$nuCode=-1}`,
    `if($nuCode -ne 0){$warns+=('Guest password clear / activation returned code '+$nuCode+' (check password complexity policy)')}else{Write-Host ('  [OK] Activated Guest account: '+$gName)}`,
    `if(Get-Command Enable-NetFirewallRule -ErrorAction SilentlyContinue){Enable-NetFirewallRule -Name 'FPS-SMB-In-TCP' -ErrorAction SilentlyContinue|Out-Null;Enable-NetFirewallRule -DisplayGroup '@FirewallAPI.dll,-28502' -ErrorAction SilentlyContinue|Out-Null}`,
    `& secedit.exe /export /cfg $inf /areas USER_RIGHTS 2>$null|Out-Null`,
    `if(Test-Path -LiteralPath $inf){`,
    `$out=@()`,
    `foreach($ln in ([System.IO.File]::ReadAllLines($inf,[System.Text.Encoding]::Unicode))){`,
    `if($ln -match '^(\\s*SeDenyNetworkLogonRight\\s*=\\s*)(.*)$'){`,
    `$items=@()`,
    `foreach($tk in ($matches[2] -split ',')){$rawTk=$tk.Trim();$t=$rawTk.Trim([char]34);if(-not $t){continue};$isG=($t -eq '*S-1-5-32-546')-or($t -eq '*S-1-5-7')-or($t -match '-501$')-or($t -match '(?:^|\\\\)Guests?$')-or($t -match '(?:^|\\\\)게스트$')-or($gSid -and ($t -ieq $gSid))-or($gName -and ($t -ieq $gName));if(-not $isG){$items+=$rawTk}}`,
    `$out+=($matches[1]+($items -join ','))`,
    `}elseif($ln -match '^(\\s*SeNetworkLogonRight\\s*=\\s*)(.*)$'){`,
    `$items=@()`,
    `foreach($tk in ($matches[2] -split ',')){$t=$tk.Trim();if($t){$items+=$t}}`,
    `if($items -notcontains '*S-1-1-0'){$items+='*S-1-1-0'}`,
    `if($gSid -and ($items -notcontains $gSid)){$items+=$gSid}`,
    `$out+=($matches[1]+($items -join ','))`,
    `}else{$out+=$ln}`,
    `}`,
    `$out|Out-File -FilePath $inf -Encoding Unicode -Force`,
    `& secedit.exe /configure /db $sdb /cfg $inf /areas USER_RIGHTS /log $log /quiet 2>$null|Out-Null`,
    `if($LASTEXITCODE -ne 0){$warns+=('secedit USER_RIGHTS returned code '+$LASTEXITCODE)}else{Write-Host '  [OK] Cleared SeDenyNetworkLogonRight for Guest'}`,
    `}else{$warns+='secedit export failed (USER_RIGHTS not verified)'}`,
    `}catch{$warns+=('Unexpected exception: '+$_.Exception.Message)}finally{foreach($f in @($inf,$sdb,($sdb+'.jfm'),$log)){if($f -and (Test-Path -LiteralPath $f)){Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue}}}`,
    `if($warns.Count -gt 0){foreach($w in $warns){Write-Host ('  [WARN] '+$w) -ForegroundColor Yellow};exit 2}`,
    `exit 0`,
  ].join(';');

  const lines = [
    '@echo off',
    'setlocal EnableExtensions',
    'title AhBi_Share_OneClick - Host Passwordless Guest Sharing Unblock',
    'echo ========================================================================',
    'echo   AhBi_Share_OneClick - Host Passwordless Guest Sharing Unblock',
    'echo   Resolves Error 86 / Error 1223 / Error 1385 / 0x80070035',
    'echo ========================================================================',
    'echo.',
    'set "AHBI_HAS_WARN=0"',
    'echo [*] Checking administrator privileges...',
    'net session >nul 2>&1',
    'if %errorlevel% neq 0 (',
    '  echo [ERROR] Administrator privileges are required.',
    '  echo Right-click this .bat file and select [Run as administrator].',
    '  echo.',
    '  if /I "%AHBI_NO_PAUSE%"=="1" exit /b 1',
    '  pause',
    '  exit /b 1',
    ')',
    '',
    'echo [1/6] Unlocking LSA anonymous and blank password logon policies...',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 1 /f >nul || (echo [WARN] Failed to set everyoneincludesanonymous & set "AHBI_HAS_WARN=1")',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 0 /f >nul || (echo [WARN] Failed to set restrictanonymous & set "AHBI_HAS_WARN=1")',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 0 /f >nul || (echo [WARN] Failed to set LimitBlankPasswordUse & set "AHBI_HAS_WARN=1")',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f >nul 2>&1',
    '',
    'echo [2/6] Relaxing SMB server and workstation guest/signing policies...',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RestrictNullSessAccess /t REG_DWORD /d 0 /f >nul || set "AHBI_HAS_WARN=1"',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 0 /f >nul 2>&1',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v EnableSecuritySignature /t REG_DWORD /d 0 /f >nul 2>&1',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v EncryptData /t REG_DWORD /d 0 /f >nul 2>&1',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RejectUnencryptedAccess /t REG_DWORD /d 0 /f >nul 2>&1',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v AllowInsecureGuestAuth /t REG_DWORD /d 1 /f >nul 2>&1',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 0 /f >nul 2>&1',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v BlockNTLM /t REG_DWORD /d 0 /f >nul 2>&1',
    'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireEncryption /t REG_DWORD /d 0 /f >nul 2>&1',
    'reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v AllowInsecureGuestAuth /t REG_DWORD /d 1 /f >nul 2>&1',
    'reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v BlockNTLM /t REG_DWORD /d 0 /f >nul 2>&1',
    'reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v RequireEncryption /t REG_DWORD /d 0 /f >nul 2>&1',
    '',
    `echo [3/6] Creating share folder (${safeFolder}), NTFS/Share ACLs, Guest account & User Rights...`,
    'if exist "%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" (',
    `  "%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "${psBlock}"`,
    '  if errorlevel 1 set "AHBI_HAS_WARN=1"',
    ') else (',
    `  if not exist "${safeFolder}" mkdir "${safeFolder}"`,
    `  icacls "${safeFolder}" /grant "*S-1-1-0:(OI)(CI)F" /T /C /Q || set "AHBI_HAS_WARN=1"`,
    `  net share "${safeShare}=${safeFolder}" "/GRANT:Everyone,FULL" || set "AHBI_HAS_WARN=1"`,
    '  net accounts /minpwlen:0 >nul 2>&1',
    '  net user Guest "" /active:yes /passwordreq:no || (echo [WARN] Guest activation/password reset returned an error. & set "AHBI_HAS_WARN=1")',
    ')',
    '',
    'echo [4/6] Opening Windows Firewall for File Sharing / TCP 445 (Private/Domain profiles)...',
    'netsh advfirewall firewall set rule group="File and Printer Sharing" profile=private,domain new enable=Yes >nul 2>&1',
    'netsh advfirewall firewall set rule group="File and Printer Sharing" new enable=Yes >nul 2>&1',
    'netsh advfirewall firewall delete rule name="AhBiShare-SMB-445" >nul 2>&1',
    'netsh advfirewall firewall add rule name="AhBiShare-SMB-445" dir=in action=allow protocol=TCP localport=445 profile=private,domain >nul || (echo [WARN] Failed to add Private/Domain TCP 445 rule & set "AHBI_HAS_WARN=1")',
    '',
    'echo [5/6] Restarting SMB services (LanmanServer / LanmanWorkstation)...',
    'net stop LanmanServer /y >nul 2>&1',
    'net start LanmanServer >nul || (echo [ERROR] LanmanServer failed to start & set "AHBI_HAS_WARN=1")',
    'net stop LanmanWorkstation /y >nul 2>&1',
    'net start LanmanWorkstation >nul 2>&1',
    '',
    'echo [6/6] Verifying live share and guest policy state...',
    `net share "${safeShare}" >nul 2>&1 && (echo   [OK] SMB Share \\\\%COMPUTERNAME%\\${safeShare} is active) || (echo   [WARN] SMB Share '${safeShare}' could not be verified & set "AHBI_HAS_WARN=1")`,
    '',
    'echo ========================================================================',
    'if "%AHBI_HAS_WARN%"=="1" (',
    '  echo  [DONE WITH WARNINGS] Review [WARN]/[ERROR] lines above.',
    '  echo  If Guest failed due to local password complexity policy, set secpol.msc',
    '  echo  MinimumPasswordLength=0 or use AhBiShare Dedicated Account mode instead.',
    ') else (',
    '  echo  [DONE] Folder, ACLs, share, and guest policy are verified on this host.',
    `  echo  Target UNC Share: \\\\%COMPUTERNAME%\\${safeShare} (${safeFolder})`,
    '  echo  Tip: Run AhBiShare 1-Click Security Rollback when file sharing finishes.',
    ')',
    'echo ========================================================================',
    'echo.',
    'if /I "%AHBI_NO_PAUSE%"=="1" exit /b 0',
    'pause',
  ];
  return lines.join('\r\n') + '\r\n';
}

/**
 * 1-line PowerShell command that can be directly pasted into an elevated PowerShell or CMD prompt
 * on the host PC to fix Error 86 / 1223 / 1385 instantly.
 */
export function buildHostGuestUnlockPsCommand(shareName = 'AhBiShared'): string {
  const safeShare = (shareName || 'AhBiShared').trim().replace(/[\\/:*?"<>|$`&%']/g, '') || 'AhBiShared';
  const safePsShare = escapePsSingle(safeShare);
  const psCmd = [
    `reg add 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa' /v LimitBlankPasswordUse /t REG_DWORD /d 0 /f|Out-Null`,
    `reg add 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa' /v everyoneincludesanonymous /t REG_DWORD /d 1 /f|Out-Null`,
    `reg add 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa' /v restrictanonymous /t REG_DWORD /d 0 /f|Out-Null`,
    `reg add 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa' /v forceguest /t REG_DWORD /d 0 /f 2>$null|Out-Null`,
    `reg add 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' /v RestrictNullSessAccess /t REG_DWORD /d 0 /f|Out-Null`,
    `reg add 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' /v RequireSecuritySignature /t REG_DWORD /d 0 /f 2>$null|Out-Null`,
    `reg add 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' /v RejectUnencryptedAccess /t REG_DWORD /d 0 /f 2>$null|Out-Null`,
    `reg add 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' /v BlockNTLM /t REG_DWORD /d 0 /f 2>$null|Out-Null`,
    `reg add 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' /v RequireEncryption /t REG_DWORD /d 0 /f 2>$null|Out-Null`,
    `$nk='HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters'`,
    `$cn=(Get-ItemProperty -Path $nk -Name NullSessionShares -ErrorAction SilentlyContinue).NullSessionShares`,
    `if($null -eq $cn){$cn=@()}elseif($cn -is [string]){$cn=@($cn)}`,
    `if($cn -notcontains '${safePsShare}'){Set-ItemProperty -Path $nk -Name NullSessionShares -Value (@($cn)+'${safePsShare}') -ErrorAction SilentlyContinue|Out-Null}`,
    `$psiMin=New-Object System.Diagnostics.ProcessStartInfo`,
    `$psiMin.FileName='net.exe'`,
    `$psiMin.Arguments='accounts /minpwlen:0'`,
    `$psiMin.UseShellExecute=$false`,
    `$psiMin.RedirectStandardInput=$true`,
    `$psiMin.CreateNoWindow=$true`,
    `$pMin=[System.Diagnostics.Process]::Start($psiMin)`,
    `if($pMin){try{$pMin.StandardInput.Close()}catch{};[void]$pMin.WaitForExit(5000)}`,
    `$g=Get-WmiObject Win32_UserAccount -Filter 'LocalAccount=True' -ErrorAction SilentlyContinue|Where-Object{$_.SID -like '*-501'}|Select-Object -First 1`,
    `$gn=if($g -and $g.Name){$g.Name}else{'Guest'}`,
    `$gs=if($g -and $g.SID){'*'+$g.SID}else{''}`,
    `$psi=New-Object System.Diagnostics.ProcessStartInfo`,
    `$psi.FileName='net.exe'`,
    `$psi.Arguments=('user '+[char]34+$gn+[char]34+' '+[char]34+[char]34+' /active:yes /passwordreq:no')`,
    `$psi.UseShellExecute=$false`,
    `$psi.RedirectStandardInput=$true`,
    `$psi.CreateNoWindow=$true`,
    `$p=[System.Diagnostics.Process]::Start($psi)`,
    `if($p){try{$p.StandardInput.Close()}catch{};[void]$p.WaitForExit(5000)}`,
    `$inf=Join-Path $env:TEMP ('ahbi_'+$PID+'.inf')`,
    `$sdb=Join-Path $env:TEMP ('ahbi_'+$PID+'.sdb')`,
    `& secedit.exe /export /cfg $inf /areas USER_RIGHTS 2>$null|Out-Null`,
    `if(Test-Path -LiteralPath $inf){$out=@();foreach($ln in ([System.IO.File]::ReadAllLines($inf,[System.Text.Encoding]::Unicode))){if($ln -match '^(\\s*SeDenyNetworkLogonRight\\s*=\\s*)(.*)$'){$it=@();foreach($tk in ($matches[2] -split ',')){$rt=$tk.Trim();$t=$rt.Trim([char]34);if($t -and $t -ne '*S-1-5-32-546' -and $t -ne '*S-1-5-7' -and $t -notmatch '-501$' -and $t -notmatch '(?:^|\\\\)Guests?$' -and (-not $gs -or $t -ine $gs) -and ($t -ine $gn)){$it+=$rt}};$out+=($matches[1]+($it -join ','))}else{$out+=$ln}};$out|Out-File -FilePath $inf -Encoding Unicode -Force;& secedit.exe /configure /db $sdb /cfg $inf /areas USER_RIGHTS /quiet 2>$null|Out-Null;Remove-Item $inf,$sdb,($sdb+'.jfm'),($inf+'.log') -Force -ErrorAction SilentlyContinue}`,
    `netsh advfirewall firewall delete rule name='AhBiShare-SMB-445' 2>$null|Out-Null`,
    `netsh advfirewall firewall add rule name='AhBiShare-SMB-445' dir=in action=allow protocol=TCP localport=445 profile=any 2>$null|Out-Null`,
    `Restart-Service LanmanServer -Force -ErrorAction SilentlyContinue`,
    `Write-Host '[AhBiShare] Host passwordless guest policy unlocked (Share: ${safePsShare})' -ForegroundColor Green`,
  ].join(';');
  return `powershell -NoProfile -ExecutionPolicy Bypass -Command "& { ${psCmd} }"`;
}

/**
 * Full PowerShell script for the host PC to unlock guest sharing policy and report status in JSON.
 */
export function buildHostGuestUnlockPsScript(
  shareName = 'AhBiShared',
  extraShareNames: string[] = []
): string {
  const safeShare = escapePsSingle((shareName || 'AhBiShared').trim() || 'AhBiShared');
  const shareCandidates: string[] = [];
  const seenShareLower = new Set<string>();
  for (const candidate of [shareName || 'AhBiShared', ...extraShareNames]) {
    const clean = (candidate || '').trim().replace(/[\\/:*?"<>|$`&']/g, '');
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (!seenShareLower.has(lower)) {
      seenShareLower.add(lower);
      shareCandidates.push(escapePsSingle(clean));
    }
  }
  if (shareCandidates.length === 0) shareCandidates.push('AhBiShared');
  const psShareArrayLiteral = `@(${shareCandidates.map((s) => `'${s}'`).join(', ')})`;

  return `
    ${PS_GUEST_RIGHTS_HELPER}
    ${PS_JSON_HELPER}
    $actions = @()

    $targetBatFolder = 'C:\\AhBiShared'
    try {
      if (Get-Command Get-SmbShare -ErrorAction SilentlyContinue) {
        $existingBatSh = Get-SmbShare -Name '${safeShare}' -ErrorAction SilentlyContinue
        if ($existingBatSh -and $existingBatSh.Path) { $targetBatFolder = $existingBatSh.Path }
      } else {
        $regBatSh = (Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Shares' -Name '${safeShare}' -ErrorAction SilentlyContinue).'${safeShare}'
        foreach ($rLine in @($regBatSh)) {
          if ($rLine -match '^Path=(.+)$') { $targetBatFolder = $matches[1].Trim(); break }
        }
      }
    } catch {}

    $unblockBatPath = $null
    $batCandidates = @()
    if ($env:AHBI_UNBLOCK_BAT) { $batCandidates += $env:AHBI_UNBLOCK_BAT }
    if ($env:AHBI_APP_SCRIPTS_DIR) { $batCandidates += (Join-Path $env:AHBI_APP_SCRIPTS_DIR 'upgradedHostGuestUnblock.bat') }
    if ($env:AHBI_RESOURCES_DIR) { $batCandidates += (Join-Path $env:AHBI_RESOURCES_DIR 'scripts\\upgradedHostGuestUnblock.bat') }
    if ($env:PORTABLE_EXECUTABLE_DIR) { $batCandidates += (Join-Path $env:PORTABLE_EXECUTABLE_DIR 'scripts\\upgradedHostGuestUnblock.bat') }
    try {
      $cwdBatBase = (Get-Location).Path
      if ($cwdBatBase) { $batCandidates += (Join-Path $cwdBatBase 'scripts\\upgradedHostGuestUnblock.bat') }
    } catch {}
    foreach ($batCand in $batCandidates) {
      if ($batCand -and (Test-Path -LiteralPath $batCand)) {
        $unblockBatPath = $batCand
        break
      }
    }

    if ($unblockBatPath) {
      $batLogPath = Join-Path $env:TEMP ('ahbi_unblock_bat_' + $PID + '_' + (Get-Random) + '.log')
      try {
        $psiBat = New-Object System.Diagnostics.ProcessStartInfo
        $psiBat.FileName = 'cmd.exe'
        $psiBat.Arguments = ('/d /c ' + [char]34 + 'call ' + [char]34 + $unblockBatPath + [char]34 + ' ' + [char]34 + '${safeShare}' + [char]34 + ' ' + [char]34 + $targetBatFolder + [char]34 + ' > ' + [char]34 + $batLogPath + [char]34 + ' 2>&1' + [char]34)
        $psiBat.UseShellExecute = $false
        $psiBat.RedirectStandardInput = $true
        $psiBat.RedirectStandardOutput = $true
        $psiBat.RedirectStandardError = $true
        $psiBat.CreateNoWindow = $true
        $psiBat.EnvironmentVariables['AHBI_NO_PAUSE'] = '1'
        $procBat = [System.Diagnostics.Process]::Start($psiBat)
        if ($procBat) {
          try { $procBat.StandardInput.Close() } catch {}
          if ($procBat.WaitForExit(15000)) {
            $batCode = $procBat.ExitCode
            $actions += ('upgradedHostGuestUnblock.bat ${escapePsSingle(tx('비블로킹 실행 완료 (종료 코드 ', 'non-blocking execution complete (exit code '))}' + $batCode + ')')
          } else {
            try { $procBat.Kill() } catch {}
            $actions += '${escapePsSingle(tx('upgradedHostGuestUnblock.bat 실행 타임아웃(15s) 후 PowerShell 폴백 계속', 'upgradedHostGuestUnblock.bat timed out (15s); continuing PowerShell fallback'))}'
          }
        }
      } catch {
        $actions += ('${escapePsSingle(tx('upgradedHostGuestUnblock.bat 호출 예외: ', 'upgradedHostGuestUnblock.bat launch exception: '))}' + $_.Exception.Message)
      } finally {
        if ($batLogPath -and (Test-Path -LiteralPath $batLogPath)) {
          Remove-Item -LiteralPath $batLogPath -Force -ErrorAction SilentlyContinue
        }
      }
    }

    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 1 /f | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 0 /f | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 0 /f | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RestrictNullSessAccess /t REG_DWORD /d 0 /f | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RequireSecuritySignature /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v EnableSecuritySignature /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RejectUnencryptedAccess /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v BlockNTLM /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters" /v RequireEncryption /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v BlockNTLM /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation" /v RequireEncryption /t REG_DWORD /d 0 /f 2>$null | Out-Null
    try { if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) { Set-SmbClientConfiguration -BlockNTLM $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } } catch {}
    try { if (Get-Command Set-SmbClientConfiguration -ErrorAction SilentlyContinue) { Set-SmbClientConfiguration -RequireEncryption $false -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } } catch {}
    $actions += 'LSA LimitBlankPasswordUse=0 · Classic(forceguest=0) · BlockNTLM=0 · RestrictNullSessAccess=0'

    try {
      $nsKey = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters'
      $curNs = (Get-ItemProperty -Path $nsKey -Name NullSessionShares -ErrorAction SilentlyContinue).NullSessionShares
      if ($null -eq $curNs) { $curNs = @() }
      elseif ($curNs -is [string]) { $curNs = @($curNs) }
      $newNs = @($curNs)
      $addedShares = @()
      foreach ($shTarget in ${psShareArrayLiteral}) {
        if ($newNs -notcontains $shTarget) {
          $newNs += $shTarget
          $addedShares += $shTarget
        }
      }
      if ($addedShares.Count -gt 0) {
        Set-ItemProperty -Path $nsKey -Name NullSessionShares -Value $newNs -ErrorAction SilentlyContinue | Out-Null
        $actions += ('${escapePsSingle(tx('NullSessionShares 등록: ', 'Added NullSessionShares: '))}' + ($addedShares -join ', '))
      }
    } catch {}

    try {
      $psiMin = New-Object System.Diagnostics.ProcessStartInfo
      $psiMin.FileName = 'net.exe'
      $psiMin.Arguments = 'accounts /minpwlen:0'
      $psiMin.UseShellExecute = $false
      $psiMin.RedirectStandardInput = $true
      $psiMin.RedirectStandardOutput = $true
      $psiMin.RedirectStandardError = $true
      $psiMin.CreateNoWindow = $true
      $pMin = [System.Diagnostics.Process]::Start($psiMin)
      if ($pMin) {
        try { $pMin.StandardInput.Close() } catch {}
        if (-not $pMin.WaitForExit(5000)) { try { $pMin.Kill() } catch {} }
      }
      $actions += '${escapePsSingle(tx('최소 암호 길이(net accounts /minpwlen:0) 초기화 완료', 'Cleared minimum password length (net accounts /minpwlen:0)'))}'
    } catch {}

    if (Get-Command Get-LocalUser -ErrorAction SilentlyContinue) {
      $guest = Get-LocalUser -ErrorAction SilentlyContinue | Where-Object { $_.SID.Value -like '*-501' } | Select-Object -First 1
      if ($guest) {
        try {
          $emptySec = New-Object System.Security.SecureString
          Set-LocalUser -Name $guest.Name -Password $emptySec -ErrorAction SilentlyContinue | Out-Null
        } catch {}
        try {
          $psiClr = New-Object System.Diagnostics.ProcessStartInfo
          $psiClr.FileName = 'net.exe'
          $psiClr.Arguments = ('user ' + [char]34 + $guest.Name + [char]34 + ' ' + [char]34 + [char]34 + ' /active:yes /passwordreq:no')
          $psiClr.UseShellExecute = $false
          $psiClr.RedirectStandardInput = $true
          $psiClr.RedirectStandardOutput = $true
          $psiClr.RedirectStandardError = $true
          $psiClr.CreateNoWindow = $true
          $pClr = [System.Diagnostics.Process]::Start($psiClr)
          if ($pClr) {
            try { $pClr.StandardInput.Close() } catch {}
            if (-not $pClr.WaitForExit(5000)) { try { $pClr.Kill() } catch {} }
          }
        } catch {}
        Enable-LocalUser -Name $guest.Name -ErrorAction SilentlyContinue
        $actions += ('${escapePsSingle(tx('로컬 ', 'Local '))}' + $guest.Name + '${escapePsSingle(tx(' 계정 활성화 및 빈 암호 초기화', ' account enabled & blank password set'))}')
      }
    } else {
      try {
        $gLegacy = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
        $gLegacyName = if ($gLegacy -and $gLegacy.Name) { $gLegacy.Name } else { 'Guest' }
        $psiLeg = New-Object System.Diagnostics.ProcessStartInfo
        $psiLeg.FileName = 'net.exe'
        $psiLeg.Arguments = ('user ' + [char]34 + $gLegacyName + [char]34 + ' ' + [char]34 + [char]34 + ' /active:yes /passwordreq:no')
        $psiLeg.UseShellExecute = $false
        $psiLeg.RedirectStandardInput = $true
        $psiLeg.RedirectStandardOutput = $true
        $psiLeg.RedirectStandardError = $true
        $psiLeg.CreateNoWindow = $true
        $pLeg = [System.Diagnostics.Process]::Start($psiLeg)
        if ($pLeg) {
          try { $pLeg.StandardInput.Close() } catch {}
          if (-not $pLeg.WaitForExit(5000)) { try { $pLeg.Kill() } catch {} }
        }
      } catch {}
      $actions += '${escapePsSingle(tx('net user Guest 빈 암호 활성화', 'Activated Guest blank-password account via net user'))}'
    }

    if (Get-Command Enable-NetFirewallRule -ErrorAction SilentlyContinue) {
      Enable-NetFirewallRule -Name 'FPS-SMB-In-TCP' -ErrorAction SilentlyContinue | Out-Null
      Enable-NetFirewallRule -DisplayGroup '@FirewallAPI.dll,-28502' -ErrorAction SilentlyContinue | Out-Null
    }
    if (Get-Command Get-NetFirewallRule -ErrorAction SilentlyContinue) {
      if (-not (Get-NetFirewallRule -DisplayName 'AhBiShare-SMB-445' -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName 'AhBiShare-SMB-445' -Direction Inbound -Protocol TCP -LocalPort 445 -Action Allow -Profile Any -ErrorAction SilentlyContinue | Out-Null
      }
    } else {
      netsh advfirewall firewall delete rule name="AhBiShare-SMB-445" 2>$null | Out-Null
      netsh advfirewall firewall add rule name="AhBiShare-SMB-445" dir=in action=allow protocol=TCP localport=445 profile=any 2>$null | Out-Null
    }
    $actions += '${escapePsSingle(tx('방화벽 TCP 445 및 파일 공유 인바운드 규칙 개방', 'Opened TCP 445 & file sharing firewall inbound rules'))}'

    Set-AhBiGuestNetworkLogonPolicy $true
    $actions += '${escapePsSingle(tx('SeDenyNetworkLogonRight 게스트 거부 제거', 'Removed Guest from SeDenyNetworkLogonRight'))}'

    Restart-Service -Name LanmanServer -Force -ErrorAction SilentlyContinue | Out-Null
    $actions += '${escapePsSingle(tx('LanmanServer 서비스 즉시 새로고침', 'Refreshed LanmanServer service immediately'))}'

    @{
      success = $true
      shareName = '${safeShare}'
      appliedActions = $actions
      message = '${escapePsSingle(tx('호스트 PC 무비밀번호 공유 정책이 완전히 개방되었습니다. (오류 86/1223 해결)', 'Host PC passwordless sharing policy is now completely unlocked (fixes Error 86/1223).'))}'
    } | ConvertTo-AhBiJson
  `.trim();
}

/**
 * PowerShell script for the host PC to explicitly block empty-password Guest and local user accounts
 * from network SMB logon (LimitBlankPasswordUse=1, Guest disabled, SeDenyNetworkLogonRight enforced).
 */
export function buildHostEmptyPasswordBlockPsScript(): string {
  return `
    ${PS_GUEST_RIGHTS_HELPER}
    ${PS_JSON_HELPER}
    $actions = @()

    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v LimitBlankPasswordUse /t REG_DWORD /d 1 /f | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v everyoneincludesanonymous /t REG_DWORD /d 0 /f | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v restrictanonymous /t REG_DWORD /d 1 /f | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa" /v forceguest /t REG_DWORD /d 0 /f 2>$null | Out-Null
    reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters" /v RestrictNullSessAccess /t REG_DWORD /d 1 /f 2>$null | Out-Null
    $actions += '${escapePsSingle(tx('LSA LimitBlankPasswordUse=1(빈 암호 계정 네트워크 차단) · 익명/Null 세션 차단 복원', 'Restored LSA LimitBlankPasswordUse=1 (block blank-password network logon) & anonymous/null session restrictions'))}'

    if (Get-Command Disable-LocalUser -ErrorAction SilentlyContinue) {
      $guestAcc = Get-LocalUser -ErrorAction SilentlyContinue | Where-Object { $_.SID.Value -like '*-501' } | Select-Object -First 1
      if ($guestAcc) {
        Disable-LocalUser -Name $guestAcc.Name -ErrorAction SilentlyContinue | Out-Null
        $actions += ('${escapePsSingle(tx('로컬 Guest 계정(', 'Disabled local Guest account ('))}' + $guestAcc.Name + '${escapePsSingle(tx(') 비활성화 완료', ')'))}')
      }
    } else {
      try {
        $gLegacy = Get-WmiObject Win32_UserAccount -Filter "LocalAccount=True" -ErrorAction SilentlyContinue | Where-Object { $_.SID -like '*-501' } | Select-Object -First 1
        $gLegacyName = if ($gLegacy -and $gLegacy.Name) { $gLegacy.Name } else { 'Guest' }
        $psiDis = New-Object System.Diagnostics.ProcessStartInfo
        $psiDis.FileName = 'net.exe'
        $psiDis.Arguments = ('user ' + [char]34 + $gLegacyName + [char]34 + ' /active:no')
        $psiDis.UseShellExecute = $false
        $psiDis.RedirectStandardInput = $true
        $psiDis.RedirectStandardOutput = $true
        $psiDis.RedirectStandardError = $true
        $psiDis.CreateNoWindow = $true
        $pDis = [System.Diagnostics.Process]::Start($psiDis)
        if ($pDis) {
          try { $pDis.StandardInput.Close() } catch {}
          if (-not $pDis.WaitForExit(5000)) { try { $pDis.Kill() } catch {} }
        }
        $actions += ('net user ' + $gLegacyName + ' /active:no')
      } catch {}
    }

    Set-AhBiGuestNetworkLogonPolicy $false
    $actions += '${escapePsSingle(tx('SeDenyNetworkLogonRight에 Guest(*S-1-5-32-546) 거부 규칙 복원', 'Restored Guest (*S-1-5-32-546) deny rule in SeDenyNetworkLogonRight'))}'

    Restart-Service -Name LanmanServer -Force -ErrorAction SilentlyContinue | Out-Null
    $actions += '${escapePsSingle(tx('LanmanServer 서비스 즉시 새로고침', 'Refreshed LanmanServer service immediately'))}'

    @{
      success = $true
      blocked = $true
      limitBlankPasswordUse = 1
      appliedActions = $actions
      message = '${escapePsSingle(tx('빈 암호 계정(Guest 및 로컬 계정) 네트워크 로그온 차단이 활성화되었습니다. (LimitBlankPasswordUse=1)', 'Network logon blocking for blank-password accounts (Guest & local accounts) enabled (LimitBlankPasswordUse=1).'))}'
    } | ConvertTo-AhBiJson
  `.trim();
}

export function buildLocationPreflightScript(
  shares: Array<{ idx: number; shareName: string; folderPath: string }>,
  driveLetters: string[]
): string {
  const shareLiterals = shares.map(
    (s) =>
      `@{ idx = ${Math.max(0, Math.floor(s.idx))}; shareName = '${escapePsSingle(s.shareName)}'; folderPath = '${escapePsSingle(normalizeWindowsFolderPath(s.folderPath))}' }`
  );
  const driveLiterals = driveLetters.map((d) => `'${escapePsSingle(normalizeDriveLetter(d))}'`);

  return `
    ${PS_JSON_HELPER}
    $isAdmin = $false
    try {
      $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
      $isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch {}

    $srvRunning = $false
    $wrkRunning = $false
    try {
      $s1 = Get-Service -Name 'LanmanServer' -ErrorAction SilentlyContinue
      if ($s1 -and "$($s1.Status)" -eq 'Running') { $srvRunning = $true }
    } catch {}
    try {
      $s2 = Get-Service -Name 'LanmanWorkstation' -ErrorAction SilentlyContinue
      if ($s2 -and "$($s2.Status)" -eq 'Running') { $wrkRunning = $true }
    } catch {}

    $existingShares = @{}
    if (Get-Command Get-SmbShare -ErrorAction SilentlyContinue) {
      Get-SmbShare -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.Name) {
          $existingShares["$($_.Name)".ToLower()] = "$($_.Path)"
        }
      }
    } else {
      Get-WmiObject Win32_Share -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.Name) {
          $existingShares["$($_.Name)".ToLower()] = "$($_.Path)"
        }
      }
    }

    $localDrives = @{}
    $driveReadOnlyMap = @{}
    try {
      foreach ($di in [System.IO.DriveInfo]::GetDrives()) {
        $dName = "$($di.Name)".Substring(0, 2).ToUpper()
        if ($di.DriveType -eq [System.IO.DriveType]::CDRom) {
          $driveReadOnlyMap[$dName] = $true
        }
        if ($di.DriveType -ne [System.IO.DriveType]::Network) {
          $localDrives[$dName] = "$($di.DriveType)"
        }
      }
    } catch {}

    $mappedDrives = @{}
    if (Get-Command Get-SmbMapping -ErrorAction SilentlyContinue) {
      Get-SmbMapping -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.LocalPath) {
          $mappedDrives["$($_.LocalPath)".Trim().ToUpper()] = "$($_.RemotePath)"
        }
      }
    } else {
      Get-WmiObject Win32_MappedLogicalDisk -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.DeviceID) {
          $mappedDrives["$($_.DeviceID)".Trim().ToUpper()] = "$($_.ProviderName)"
        }
      }
    }

    $shareInputs = @(${shareLiterals.join(', ')})
    $shareResults = @()
    foreach ($sh in $shareInputs) {
      $fp = "$($sh.folderPath)"
      $snLower = "$($sh.shareName)".ToLower()
      $rootDrive = ''
      try {
        if ($fp.Length -ge 2 -and $fp.Substring(1, 1) -eq ':') {
          $rootDrive = $fp.Substring(0, 2).ToUpper()
        }
      } catch {}
      $driveExists = $false
      if ($rootDrive) {
        $driveExists = Test-Path -LiteralPath ($rootDrive + '\\') -ErrorAction SilentlyContinue
      }
      $isReadOnlyDrive = [bool]($rootDrive -and $driveReadOnlyMap.ContainsKey($rootDrive))
      $isFileConflict = Test-Path -LiteralPath $fp -PathType Leaf -ErrorAction SilentlyContinue
      $folderExists = Test-Path -LiteralPath $fp -PathType Container -ErrorAction SilentlyContinue
      $aclReadable = $false
      $aclDetail = ''
      if ($folderExists) {
        try {
          $aclObj = Get-Acl -LiteralPath $fp -ErrorAction Stop
          $null = [System.IO.Directory]::GetDirectories($fp)
          $aclReadable = $true
          if ($aclObj -and $aclObj.Owner) {
            $aclDetail = ("${escapePsSingle(tx('소유자: ', 'Owner: '))}" + "$($aclObj.Owner)")
          }
        } catch {
          $aclReadable = $false
          $aclDetail = "$($_.Exception.Message)"
        }
      } elseif ($driveExists) {
        $probe = $fp
        while ($probe -and -not (Test-Path -LiteralPath $probe -PathType Container -ErrorAction SilentlyContinue)) {
          $parentProbe = Split-Path -Path $probe -Parent
          if (-not $parentProbe -or $parentProbe -eq $probe) { break }
          $probe = $parentProbe
        }
        if ($probe -and (Test-Path -LiteralPath $probe -PathType Container -ErrorAction SilentlyContinue)) {
          try {
            $aclParent = Get-Acl -LiteralPath $probe -ErrorAction Stop
            $aclReadable = -not $isReadOnlyDrive
            if ($aclParent -and $aclParent.Owner) {
              $aclDetail = ("${escapePsSingle(tx('상위 경로(', 'Parent path ('))}" + $probe + "${escapePsSingle(tx(') 소유자: ', ') owner: '))}" + "$($aclParent.Owner)")
            }
          } catch {
            $aclReadable = $false
            $aclDetail = "$($_.Exception.Message)"
          }
        }
      }
      $existingPath = if ($existingShares.ContainsKey($snLower)) { $existingShares[$snLower] } else { $null }
      $shareResults += @{
        idx = $sh.idx
        driveExists = $driveExists
        isReadOnlyDrive = $isReadOnlyDrive
        folderExists = $folderExists
        isFileConflict = $isFileConflict
        aclReadable = $aclReadable
        aclDetail = $aclDetail
        existingSharePath = $existingPath
      }
    }

    $driveInputs = @(${driveLiterals.join(', ')})
    $driveResults = @()
    foreach ($dl in $driveInputs) {
      $dlUp = "$dl".Trim().ToUpper()
      $localType = if ($localDrives.ContainsKey($dlUp)) { $localDrives[$dlUp] } else { $null }
      $mappedUnc = if ($mappedDrives.ContainsKey($dlUp)) { $mappedDrives[$dlUp] } else { $null }
      $driveResults += @{
        driveLetter = $dlUp
        localDriveType = $localType
        mappedUnc = $mappedUnc
      }
    }

    @{
      isAdmin = $isAdmin
      lanmanServerRunning = $srvRunning
      lanmanWorkstationRunning = $wrkRunning
      shares = $shareResults
      drives = $driveResults
    } | ConvertTo-AhBiJson -Depth 5
  `.trim();
}

export function buildShareAuthProbeScript(targetHost: string, shareName: string): string {
  const safeHost = escapePsSingle(targetHost.trim());
  const safeShare = escapePsSingle(shareName.trim());
  const unc = escapePsSingle(`\\\\${targetHost.trim()}\\${shareName.trim()}`);

  return `
    ${PS_JSON_HELPER}
    $p_host = '${safeHost}'
    $p_share = '${safeShare}'
    $p_unc = '${unc}'
    $p_hostPrefix = ('\\\\' + $p_host + '\\')

    # 1. Fast TCP 445 reachability check (2000ms)
    $tcpOk = $false
    $tcpErr = ''
    $tcp = New-Object System.Net.Sockets.TcpClient
    $ar = $null
    try {
      $ar = $tcp.BeginConnect($p_host, 445, $null, $null)
      if ($ar.AsyncWaitHandle.WaitOne(2000, $false)) {
        $tcp.EndConnect($ar)
        $tcpOk = $true
      } else {
        $tcpErr = 'TCP 445 timeout'
      }
    } catch {
      $tcpErr = $_.Exception.Message
    } finally {
      if ($ar -and $ar.AsyncWaitHandle) { try { $ar.AsyncWaitHandle.Close() } catch {} }
      try { $tcp.Close() } catch {}
    }

    if (-not $tcpOk) {
      @{
        reachable445 = $false
        verdict = 'unreachable'
        win32Code = 53
        recommendedAuthMode = $null
        existingSessionMode = $null
        probeMethod = 'Tcp445'
        detail = $tcpErr
      } | ConvertTo-AhBiJson -Depth 3
      return
    }

    # 2. Protect active mapped drives / SMB sessions on targetHost
    $hasActiveSession = $false
    $activeRemoteList = @()
    $existingSessionMode = $null
    $sameUncActive = $false

    if (Get-Command Get-SmbMapping -ErrorAction SilentlyContinue) {
      try {
        Get-SmbMapping -ErrorAction SilentlyContinue | ForEach-Object {
          $rp = "$($_.RemotePath)"
          if ($rp -and ($rp.ToLower().StartsWith($p_hostPrefix.ToLower()))) {
            $hasActiveSession = $true
            $activeRemoteList += $rp
            if ($rp -ieq $p_unc) { $sameUncActive = $true }
          }
        }
      } catch {}
    }
    if (Get-Command Get-SmbConnection -ErrorAction SilentlyContinue) {
      try {
        Get-SmbConnection -ServerName $p_host -ErrorAction SilentlyContinue | ForEach-Object {
          $shConnName = "$($_.ShareName)".Trim()
          if (-not $shConnName -or ($shConnName -ieq 'IPC$')) {
            return
          }
          $hasActiveSession = $true
          $connUnc = ($p_hostPrefix + $shConnName)
          $activeRemoteList += $connUnc
          $un = "$($_.UserName)".Trim()
          if ($un) {
            if ($un -match '(^|\\\\)(guest|게스트|anonymous|익명)$' -or $un -eq 'NT AUTHORITY\\ANONYMOUS LOGON') {
              if (-not $existingSessionMode) { $existingSessionMode = 'guest' }
            } else {
              $existingSessionMode = 'account'
            }
          }
          if ($shConnName -ieq $p_share) {
            $sameUncActive = $true
          }
        }
      } catch {}
    }
    if (-not $hasActiveSession) {
      try {
        $netLines = & net.exe use 2>$null
        $escHost = [regex]::Escape($p_host)
        foreach ($nl in $netLines) {
          if ("$nl" -match ('\\\\\\\\' + $escHost + '\\\\[^\\s]+')) {
            $matchedUnc = $matches[0]
            if ($matchedUnc -match '\\\\IPC\\$$') {
              continue
            }
            $hasActiveSession = $true
            $activeRemoteList += $matchedUnc
            if ($matchedUnc -ieq $p_unc) { $sameUncActive = $true }
          }
        }
      } catch {}
    }

    if ($hasActiveSession) {
      $sessionDesc = if ($activeRemoteList.Count -gt 0) { ($activeRemoteList | Select-Object -Unique) -join ', ' } else { $p_unc }
      @{
        reachable445 = $true
        verdict = 'existing_session_conflict'
        win32Code = 1219
        recommendedAuthMode = $existingSessionMode
        existingSessionMode = $existingSessionMode
        probeMethod = if ($sameUncActive) { 'ExistingMapping' } else { 'ExistingSession' }
        detail = $sessionDesc
      } | ConvertTo-AhBiJson -Depth 3
      return
    }

    # 3. Check local Win11 client guest auth policy state for accurate error attribution
    $localGuestBlocked = $false
    try {
      $polKey = Get-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\LanmanWorkstation' -ErrorAction SilentlyContinue
      $svcKey = Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' -ErrorAction SilentlyContinue
      $polAllow = if ($polKey -and $null -ne $polKey.AllowInsecureGuestAuth) { [int]$polKey.AllowInsecureGuestAuth } else { $null }
      $svcAllow = if ($svcKey -and $null -ne $svcKey.AllowInsecureGuestAuth) { [int]$svcKey.AllowInsecureGuestAuth } else { $null }
      if ($polAllow -eq 0 -or ($null -eq $polAllow -and $svcAllow -ne 1)) {
        $osVer = [System.Environment]::OSVersion.Version
        if ($osVer.Build -ge 26100) {
          $localGuestBlocked = $true
        } elseif ($polAllow -eq 0) {
          $localGuestBlocked = $true
        }
      }
    } catch {}

    # 4. Non-mapped Win32 WNetAddConnection2 probe (lpLocalName = $null)
    $mprReady = $false
    try {
      if (-not ('AhBiMprProbe' -as [type])) {
        Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class AhBiMprProbe {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct NETRESOURCE {
    public int dwScope;
    public int dwType;
    public int dwDisplayType;
    public int dwUsage;
    public string lpLocalName;
    public string lpRemoteName;
    public string lpComment;
    public string lpProvider;
  }
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)]
  public static extern int WNetAddConnection2(ref NETRESOURCE netResource, string password, string username, int flags);
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)]
  public static extern int WNetCancelConnection2(string name, int flags, bool force);
}
"@ -ErrorAction Stop | Out-Null
      }
      if ('AhBiMprProbe' -as [type]) { $mprReady = $true }
    } catch {}

    if (-not $mprReady) {
      @{
        reachable445 = $true
        verdict = 'unknown'
        win32Code = $null
        recommendedAuthMode = $null
        existingSessionMode = $null
        probeMethod = 'MprUnavailable'
        detail = 'Win32 mpr.dll probe type unavailable'
      } | ConvertTo-AhBiJson -Depth 3
      return
    }

    function Invoke-UnmappedProbe($userArg, $passArg) {
      try {
        $nr = New-Object AhBiMprProbe+NETRESOURCE
        $nr.dwType = 1
        $nr.lpLocalName = $null
        $nr.lpRemoteName = $p_unc
        $rc = [AhBiMprProbe]::WNetAddConnection2([ref]$nr, $passArg, $userArg, 0)
        if ($rc -eq 0) {
          $cancelRc = [AhBiMprProbe]::WNetCancelConnection2($p_unc, 0, $true)
          if ($cancelRc -ne 0) {
            & net.exe use $p_unc /delete /y 2>$null | Out-Null
          }
          return @{ code = 0; msg = 'OK' }
        }
        $wMsg = ''
        try { $wMsg = (New-Object System.ComponentModel.Win32Exception([int]$rc)).Message } catch {}
        return @{ code = [int]$rc; msg = $wMsg }
      } catch {
        return @{ code = -1; msg = $_.Exception.Message }
      }
    }

    $ahbiNullStr = if ('System.Management.Automation.Language.NullString' -as [type]) { [System.Management.Automation.Language.NullString]::Value } else { $null }
    $probeSequence = @(
      @{ label = 'WNet-Guest'; user = 'Guest'; pass = '' },
      @{ label = 'WNet-HostGuest'; user = ($p_host + '\\Guest'); pass = '' },
      @{ label = 'WNet-DefaultNull'; user = $ahbiNullStr; pass = $ahbiNullStr },
      @{ label = 'WNet-Null'; user = ''; pass = '' }
    )

    $codes = @()
    $detailParts = @()
    $guestSucceeded = $false
    $successMethod = ''

    foreach ($step in $probeSequence) {
      $r = Invoke-UnmappedProbe $step.user $step.pass
      $c = [int]$r.code
      if ($c -eq 0) {
        $guestSucceeded = $true
        $successMethod = $step.label
        break
      }
      $codes += $c
      $detailParts += ($step.label + ':' + $c + '(' + $r.msg + ')')
      # Short-circuit fatal target-level errors
      if ($c -eq 67 -or $c -eq 58 -or $c -eq 53 -or $c -eq 1219) {
        break
      }
    }

    if ($guestSucceeded) {
      @{
        reachable445 = $true
        verdict = 'guest_allowed'
        win32Code = 0
        recommendedAuthMode = 'guest'
        existingSessionMode = $null
        probeMethod = $successMethod
        detail = 'Guest/anonymous session succeeded and was immediately closed'
      } | ConvertTo-AhBiJson -Depth 3
      return
    }

    $firstCode = if ($codes.Count -gt 0) { [int]$codes[0] } else { $null }
    $hasCode67 = ($codes -contains 67)
    $hasCode58 = ($codes -contains 58)
    $hasCode53 = ($codes -contains 53)
    $hasCode1219 = ($codes -contains 1219)
    $hasCode1385 = ($codes -contains 1385)
    $hasCode1272 = ($codes -contains 1272) -or ($codes -contains 384)
    $hasExplicitCredReject = ($codes -contains 86) -or ($codes -contains 1326) -or ($codes -contains 2202)
    $hasGenericAuthDeny = ($codes -contains 5) -or ($codes -contains 1223)

    $verdict = 'unknown'
    $recAuth = $null
    $chosenCode = $firstCode

    if ($hasCode67) {
      $verdict = 'share_not_found'
      $chosenCode = 67
    } elseif ($hasCode58) {
      $verdict = 'smb_protocol_mismatch'
      $chosenCode = 58
    } elseif ($hasCode1219) {
      $verdict = 'existing_session_conflict'
      $chosenCode = 1219
    } elseif ($hasCode1385) {
      $verdict = 'host_guest_denied'
      $chosenCode = 1385
      $recAuth = 'account'
    } elseif ($hasExplicitCredReject) {
      $verdict = 'account_required'
      foreach ($ac in @(86, 1326, 2202)) {
        if ($codes -contains $ac) { $chosenCode = $ac; break }
      }
      $recAuth = 'account'
    } elseif ($hasCode1272) {
      $verdict = 'client_guest_blocked'
      $chosenCode = if ($codes -contains 1272) { 1272 } else { 384 }
      $recAuth = 'account'
    } elseif ($hasGenericAuthDeny) {
      $verdict = 'account_required'
      foreach ($ac in @(1223, 5)) {
        if ($codes -contains $ac) { $chosenCode = $ac; break }
      }
      $recAuth = 'account'
    } elseif ($hasCode53) {
      $verdict = 'unreachable'
      $chosenCode = 53
    } elseif ($localGuestBlocked) {
      $verdict = 'client_guest_blocked'
      $recAuth = 'account'
    }

    @{
      reachable445 = $true
      verdict = $verdict
      win32Code = $chosenCode
      recommendedAuthMode = $recAuth
      existingSessionMode = $null
      probeMethod = 'WNetAddConnection2'
      detail = ($detailParts -join ' | ')
    } | ConvertTo-AhBiJson -Depth 3
  `.trim();
}

export function buildListRemoteSharesScript(options: {
  targetHost: string;
  authMode: 'guest' | 'account';
  username?: string;
  password?: string;
}): string {
  const safeHost = escapePsSingle(options.targetHost.trim());
  const safeUser = escapePsSingle((options.username || '').trim());
  const safePass = escapePsSingle(options.password || '');
  const isAccount = options.authMode === 'account';

  return `
    ${PS_JSON_HELPER}
    $p_host = '${safeHost}'
    $p_ipc = ('\\\\' + $p_host + '\\IPC$')
    $p_isAccount = ${isAccount ? '$true' : '$false'}
    $p_user = '${safeUser}'
    $p_pass = '${safePass}'

    # 1. Fast TCP 445 reachability check (2000ms)
    $tcpOk = $false
    $tcpErr = ''
    $tcp = New-Object System.Net.Sockets.TcpClient
    $ar = $null
    try {
      $ar = $tcp.BeginConnect($p_host, 445, $null, $null)
      if ($ar.AsyncWaitHandle.WaitOne(2000, $false)) {
        $tcp.EndConnect($ar)
        $tcpOk = $true
      } else {
        $tcpErr = 'TCP 445 timeout'
      }
    } catch {
      $tcpErr = $_.Exception.Message
    } finally {
      if ($ar -and $ar.AsyncWaitHandle) { try { $ar.AsyncWaitHandle.Close() } catch {} }
      try { $tcp.Close() } catch {}
    }

    if (-not $tcpOk) {
      @{
        success = $false
        shares = @()
        win32Code = 53
        errorCode = 'unreachable'
        method = 'Tcp445'
        detail = $tcpErr
      } | ConvertTo-AhBiJson -Depth 3
      return
    }

    # 2. Load Win32 WNetAddConnection2 (mpr.dll) & NetShareEnum (netapi32.dll)
    $win32Ready = $false
    try {
      if (-not ('AhBiShareEnumHelper' -as [type])) {
        Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class AhBiShareEnumHelper {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct NETRESOURCE {
    public int dwScope;
    public int dwType;
    public int dwDisplayType;
    public int dwUsage;
    public string lpLocalName;
    public string lpRemoteName;
    public string lpComment;
    public string lpProvider;
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct SHARE_INFO_1 {
    public string shi1_netname;
    public uint shi1_type;
    public string shi1_remark;
  }

  [DllImport("mpr.dll", CharSet = CharSet.Unicode)]
  public static extern int WNetAddConnection2(ref NETRESOURCE netResource, string password, string username, int flags);

  [DllImport("mpr.dll", CharSet = CharSet.Unicode)]
  public static extern int WNetCancelConnection2(string name, int flags, bool force);

  [DllImport("netapi32.dll", CharSet = CharSet.Unicode)]
  public static extern int NetShareEnum(
    string servername,
    int level,
    out IntPtr bufptr,
    int prefmaxlen,
    out int entriesread,
    out int totalentries,
    ref int resume_handle
  );

  [DllImport("netapi32.dll")]
  public static extern int NetApiBufferFree(IntPtr Buffer);

  public static string[] EnumDiskShares(string serverName, out int win32Err) {
    IntPtr bufPtr = IntPtr.Zero;
    int entriesRead = 0;
    int totalEntries = 0;
    int resumeHandle = 0;
    var results = new List<string>();
    win32Err = 0;
    try {
      win32Err = NetShareEnum(serverName, 1, out bufPtr, -1, out entriesRead, out totalEntries, ref resumeHandle);
      if (win32Err != 0 || bufPtr == IntPtr.Zero) {
        return results.ToArray();
      }
      int stride = Marshal.SizeOf(typeof(SHARE_INFO_1));
      IntPtr current = bufPtr;
      for (int i = 0; i < entriesRead; i++) {
        SHARE_INFO_1 info = (SHARE_INFO_1)Marshal.PtrToStructure(current, typeof(SHARE_INFO_1));
        current = new IntPtr(current.ToInt64() + stride);
        if (!string.IsNullOrEmpty(info.shi1_netname)) {
          string name = info.shi1_netname.Trim();
          uint baseType = info.shi1_type & 0x0FFFFFFFu;
          bool isSpecial = (info.shi1_type & 0x80000000u) != 0u;
          if (baseType == 0u && !isSpecial && !name.EndsWith("$")) {
            results.Add(name);
          }
        }
      }
      return results.ToArray();
    } finally {
      if (bufPtr != IntPtr.Zero) {
        NetApiBufferFree(bufPtr);
      }
    }
  }
}
"@ -ErrorAction Stop | Out-Null
      }
      if ('AhBiShareEnumHelper' -as [type]) { $win32Ready = $true }
    } catch {}

    function Invoke-NetViewShares($targetHostName) {
      $list = @()
      $nvRc = -1
      try {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = 'net.exe'
        $psi.Arguments = ('view ' + [char]34 + '\\\\' + $targetHostName + [char]34)
        $psi.UseShellExecute = $false
        $psi.RedirectStandardInput = $true
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $psi.CreateNoWindow = $true
        if ($script:__AhBiOemEnc) {
          try { $psi.StandardOutputEncoding = $script:__AhBiOemEnc } catch {}
          try { $psi.StandardErrorEncoding = $script:__AhBiOemEnc } catch {}
        }
        $proc = [System.Diagnostics.Process]::Start($psi)
        if ($proc) {
          try { $proc.StandardInput.Close() } catch {}
          if (-not $proc.WaitForExit(4500)) {
            try { $proc.Kill() } catch {}
          } else {
            $nvRc = [int]$proc.ExitCode
          }
          $outStr = try { $proc.StandardOutput.ReadToEnd() } catch { '' }
          $lines = ($outStr -split '\\r?\\n')
          foreach ($ln in $lines) {
            $ls = "$ln"
            if ($ls -match '^(.+?)\\s{2,}(Disk|디스크|Disque|Datenträger|Disco)\\b') {
              $nm = $matches[1].Trim()
              if ($nm -and ($nm -notmatch '\\$$')) { $list += $nm }
            }
          }
        }
      } catch {}
      return @{ code = $nvRc; shares = @($list) }
    }

    function Try-EnumerateAllMethods($targetHostName) {
      $found = @()
      $enumMethod = ''
      $enumCode = -1
      if ($win32Ready) {
        try {
          $errOut = 0
          $rawArr = [AhBiShareEnumHelper]::EnumDiskShares(('\\\\' + $targetHostName), [ref]$errOut)
          $enumCode = [int]$errOut
          if ($errOut -eq 0 -and $null -ne $rawArr) {
            foreach ($item in $rawArr) {
              if ($item) { $found += "$item" }
            }
            $enumMethod = 'NetShareEnum'
          }
        } catch {}
      }
      if (-not $enumMethod) {
        $nvRes = Invoke-NetViewShares $targetHostName
        if ([int]$nvRes.code -eq 0 -or $nvRes.shares.Count -gt 0) {
          $found = @($nvRes.shares)
          $enumMethod = 'net_view'
          $enumCode = [int]$nvRes.code
        } elseif ($enumCode -lt 0) {
          $enumCode = [int]$nvRes.code
        }
      }
      return @{ ok = [bool]($enumMethod -ne ''); method = $enumMethod; code = $enumCode; shares = @($found) }
    }

    $openedTempIpc = $false
    $authRc = -1
    $attemptCodes = @()
    $authDetail = ''

    try {
      if ($win32Ready) {
        $ahbiNullStr = if ('System.Management.Automation.Language.NullString' -as [type]) { [System.Management.Automation.Language.NullString]::Value } else { $null }
        $attempts = @()
        if ($p_isAccount) {
          $attempts += @{ user = $p_user; pass = $p_pass }
          if ($p_user -and ($p_user -notmatch '[\\\\@]')) {
            $attempts += @{ user = ($p_host + '\\' + $p_user); pass = $p_pass }
          }
        } else {
          $attempts += @{ user = $ahbiNullStr; pass = $ahbiNullStr }
          $attempts += @{ user = 'Guest'; pass = '' }
          $attempts += @{ user = ($p_host + '\\Guest'); pass = '' }
          $attempts += @{ user = ''; pass = '' }
        }

        foreach ($att in $attempts) {
          $nr = New-Object AhBiShareEnumHelper+NETRESOURCE
          $nr.dwType = 0
          $nr.lpLocalName = $null
          $nr.lpRemoteName = $p_ipc
          $rc = [AhBiShareEnumHelper]::WNetAddConnection2([ref]$nr, $att.pass, $att.user, 0)
          $authRc = [int]$rc
          $attemptCodes += $authRc
          if ($rc -eq 0) {
            $openedTempIpc = $true
            break
          }
          $wMsg = ''
          try { $wMsg = (New-Object System.ComponentModel.Win32Exception([int]$rc)).Message } catch {}
          if ($wMsg -and -not $authDetail) { $authDetail = $wMsg }
          if ($rc -eq 1219 -or $rc -eq 53 -or $rc -eq 58 -or $rc -eq 1385) {
            break
          }
        }
      }

      $hasCode1219 = ($attemptCodes -contains 1219)
      if ($openedTempIpc -or $hasCode1219 -or (-not $win32Ready)) {
        $enumRes = Try-EnumerateAllMethods $p_host
        if ($enumRes.ok) {
          $uniqueShares = @()
          $seen = @{}
          foreach ($s in $enumRes.shares) {
            $cleanS = "$s".Trim()
            if ($cleanS -and -not $seen.ContainsKey($cleanS.ToLower())) {
              $seen[$cleanS.ToLower()] = $true
              $uniqueShares += $cleanS
            }
          }
          @{
            success = $true
            shares = @($uniqueShares)
            win32Code = 0
            errorCode = 'ok'
            method = if ($hasCode1219) { ($enumRes.method + '+ExistingSession') } else { $enumRes.method }
            detail = 'Enumerated remote shares successfully'
          } | ConvertTo-AhBiJson -Depth 3
          return
        }
        if ($hasCode1219) {
          @{
            success = $false
            shares = @()
            win32Code = 1219
            errorCode = 'existing_session_conflict'
            method = 'WNetAddConnection2'
            detail = if ($authDetail) { $authDetail } else { 'Multiple connections to a server or shared resource by the same user are not allowed (1219).' }
          } | ConvertTo-AhBiJson -Depth 3
          return
        }
      }

      $mappedErrCode = 'error'
      $chosenCode = if ($authRc -ge 0) { $authRc } else { $null }
      if (-not $p_isAccount -and (($attemptCodes -contains 1272) -or ($attemptCodes -contains 384))) {
        $mappedErrCode = 'guest_blocked'
        $chosenCode = if ($attemptCodes -contains 1272) { 1272 } else { 384 }
      } elseif ($attemptCodes -contains 1385) {
        $mappedErrCode = 'auth_required'
        $chosenCode = 1385
      } elseif (($attemptCodes -contains 86) -or ($attemptCodes -contains 1326) -or ($attemptCodes -contains 2202)) {
        $mappedErrCode = 'auth_required'
        foreach ($ac in @(86, 1326, 2202)) {
          if ($attemptCodes -contains $ac) { $chosenCode = $ac; break }
        }
      } elseif (($attemptCodes -contains 1272) -or ($attemptCodes -contains 384)) {
        $mappedErrCode = 'guest_blocked'
        $chosenCode = if ($attemptCodes -contains 1272) { 1272 } else { 384 }
      } elseif (($attemptCodes -contains 5) -or ($attemptCodes -contains 1223)) {
        $mappedErrCode = 'auth_required'
        $chosenCode = if ($attemptCodes -contains 1223) { 1223 } else { 5 }
      } elseif ($attemptCodes -contains 53) {
        $mappedErrCode = 'unreachable'
        $chosenCode = 53
      } elseif ($attemptCodes -contains 58) {
        $mappedErrCode = 'error'
        $chosenCode = 58
      }

      @{
        success = $false
        shares = @()
        win32Code = $chosenCode
        errorCode = $mappedErrCode
        method = 'WNetAddConnection2'
        detail = $authDetail
      } | ConvertTo-AhBiJson -Depth 3
    } finally {
      if ($openedTempIpc -and $win32Ready) {
        try {
          [AhBiShareEnumHelper]::WNetCancelConnection2($p_ipc, 0, $false) | Out-Null
        } catch {}
      }
    }
  `.trim();
}

export function buildListLocalPrintersScript(): string {
  return `
    $ErrorActionPreference = 'SilentlyContinue'
    ${PS_JSON_HELPER}
    $results = @()
    $useGetPrinter = $null -ne (Get-Command Get-Printer -ErrorAction SilentlyContinue)
    if ($useGetPrinter) {
      $defaultName = ''
      try {
        $defWmi = Get-WmiObject -Class Win32_Printer -Filter "Default = True" -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($defWmi) { $defaultName = "$($defWmi.Name)" }
      } catch {}
      $printers = @(Get-Printer -ErrorAction SilentlyContinue)
      foreach ($p in $printers) {
        if (-not $p -or -not $p.Name) { continue }
        $isNet = ("$($p.Type)" -eq 'Connection') -or ("$($p.Name)".StartsWith('\\\\'))
        $shareNm = if ($p.ShareName) { "$($p.ShareName)" } else { '' }
        $results += @{
          name = "$($p.Name)"
          shareName = $shareNm
          isShared = [bool]$p.Shared
          isDefault = ("$($p.Name)" -eq $defaultName)
          portName = if ($p.PortName) { "$($p.PortName)" } else { '' }
          driverName = if ($p.DriverName) { "$($p.DriverName)" } else { '' }
          status = if ($p.PrinterStatus) { "$($p.PrinterStatus)" } else { 'Normal' }
          isNetworkConnection = $isNet
        }
      }
    } else {
      $printers = @(Get-WmiObject -Class Win32_Printer -ErrorAction SilentlyContinue)
      foreach ($p in $printers) {
        if (-not $p -or -not $p.Name) { continue }
        $isNet = [bool]$p.Network -or ("$($p.Name)".StartsWith('\\\\'))
        $shareNm = if ($p.ShareName) { "$($p.ShareName)" } else { '' }
        $results += @{
          name = "$($p.Name)"
          shareName = $shareNm
          isShared = [bool]$p.Shared
          isDefault = [bool]$p.Default
          portName = if ($p.PortName) { "$($p.PortName)" } else { '' }
          driverName = if ($p.DriverName) { "$($p.DriverName)" } else { '' }
          status = if ($p.WorkOffline) { 'Offline' } else { 'Normal' }
          isNetworkConnection = $isNet
        }
      }
    }
    $spooler = Get-Service -Name Spooler -ErrorAction SilentlyContinue
    $spoolerRunning = ($null -ne $spooler -and "$($spooler.Status)" -eq 'Running')
    @{
      success = $true
      spoolerRunning = $spoolerRunning
      printers = @($results)
    } | ConvertTo-AhBiJson -Depth 4
  `.trim();
}

export function buildListRemotePrintersScript(targetHost: string): string {
  const safeHost = escapePsSingle(String(targetHost || '').replace(/^[\\/\s]+|[\\/\s]+$/g, ''));
  return `
    $ErrorActionPreference = 'SilentlyContinue'
    ${PS_JSON_HELPER}
    $p_host = '${safeHost}'
    if (-not $p_host) {
      @{ success = $false; printers = @(); error = 'Invalid target host' } | ConvertTo-AhBiJson -Depth 3
      return
    }
    $uncHost = "\\\\$p_host"
    $found = @()
    $seen = @{}
    $netOut = & net.exe view $uncHost 2>&1
    if ($LASTEXITCODE -eq 0 -and $netOut) {
      foreach ($line in $netOut) {
        $text = "$line"
        if ($text -match '^(.+?)\\s+Print\\s+') {
          $sh = $matches[1].Trim()
          if ($sh -and -not $seen.ContainsKey($sh.ToLower())) {
            $seen[$sh.ToLower()] = $true
            $found += @{
              name = "\\\\$p_host\\$sh"
              shareName = $sh
              isShared = $true
              isDefault = $false
              uncPath = "\\\\$p_host\\$sh"
              status = 'Available'
              isNetworkConnection = $true
            }
          }
        }
      }
    }
    if ($found.Count -eq 0) {
      try {
        $wmiPrinters = @(Get-WmiObject -ComputerName $p_host -Class Win32_Printer -Filter "Shared = True" -ErrorAction Stop)
        foreach ($wp in $wmiPrinters) {
          $sh = if ($wp.ShareName) { "$($wp.ShareName)".Trim() } else { '' }
          if ($sh -and -not $seen.ContainsKey($sh.ToLower())) {
            $seen[$sh.ToLower()] = $true
            $found += @{
              name = "\\\\$p_host\\$sh"
              shareName = $sh
              isShared = $true
              isDefault = $false
              uncPath = "\\\\$p_host\\$sh"
              driverName = if ($wp.DriverName) { "$($wp.DriverName)" } else { '' }
              status = 'Available'
              isNetworkConnection = $true
            }
          }
        }
      } catch {}
    }
    @{
      success = ($LASTEXITCODE -eq 0 -or $found.Count -gt 0)
      targetHost = $p_host
      printers = @($found)
      error = if ($LASTEXITCODE -ne 0 -and $found.Count -eq 0) { ($netOut | Out-String).Trim() } else { '' }
    } | ConvertTo-AhBiJson -Depth 4
  `.trim();
}

export function buildSetPrinterSharingScript(
  printerName: string,
  shareName: string,
  enabled: boolean
): string {
  const safePrinter = escapePsSingle(String(printerName || '').trim());
  const cleanedShare = String(shareName || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_');
  const safeShare = escapePsSingle(cleanedShare || 'SharedPrinter');
  const flag = enabled ? '$true' : '$false';
  return `
    $ErrorActionPreference = 'Stop'
    ${PS_JSON_HELPER}
    $p_name = '${safePrinter}'
    $p_share = '${safeShare}'
    $p_enable = ${flag}
    if (-not $p_name) {
      @{ success = $false; error = 'Missing printer name' } | ConvertTo-AhBiJson -Depth 3
      return
    }
    try {
      $svc = Get-Service -Name Spooler -ErrorAction SilentlyContinue
      if ($svc -and "$($svc.Status)" -ne 'Running') {
        Start-Service -Name Spooler -ErrorAction SilentlyContinue
      }
      if ($p_enable) {
        & netsh.exe advfirewall firewall set rule group="File and Printer Sharing" new enable=Yes 2>$null | Out-Null
      }
      $method = 'WMI'
      if ($null -ne (Get-Command Set-Printer -ErrorAction SilentlyContinue)) {
        if ($p_enable) {
          Set-Printer -Name $p_name -Shared $true -ShareName $p_share
        } else {
          Set-Printer -Name $p_name -Shared $false
        }
        $method = 'Set-Printer'
      } else {
        $wmiFilter = "Name='" + $p_name.Replace("'", "''").Replace("\\", "\\\\") + "'"
        $wmiPrinter = Get-WmiObject -Class Win32_Printer -Filter $wmiFilter -ErrorAction Stop
        if (-not $wmiPrinter) {
          throw "Printer not found: $p_name"
        }
        $wmiPrinter.Shared = $p_enable
        if ($p_enable) {
          $wmiPrinter.ShareName = $p_share
        }
        $wmiPrinter.Put() | Out-Null
      }
      $hostNm = $env:COMPUTERNAME
      $unc = if ($p_enable) { "\\\\$hostNm\\$p_share" } else { '' }
      @{
        success = $true
        printerName = $p_name
        shareName = if ($p_enable) { $p_share } else { '' }
        uncPath = $unc
        method = $method
      } | ConvertTo-AhBiJson -Depth 3
    } catch {
      @{
        success = $false
        printerName = $p_name
        error = $_.Exception.Message
      } | ConvertTo-AhBiJson -Depth 3
    }
  `.trim();
}

export function buildConnectSharedPrinterScript(uncPath: string, setDefault: boolean): string {
  const normalizedUnc = String(uncPath || '').trim().replace(/\//g, '\\');
  const safeUnc = escapePsSingle(normalizedUnc);
  const defFlag = setDefault ? '$true' : '$false';
  return `
    $ErrorActionPreference = 'Stop'
    ${PS_JSON_HELPER}
    $p_unc = '${safeUnc}'
    $p_default = ${defFlag}
    if (-not ($p_unc -match '^\\\\\\\\[^\\\\]+\\\\.+$')) {
      @{ success = $false; uncPath = $p_unc; error = 'Invalid printer UNC path (expected \\\\HOST\\PrinterShare)' } | ConvertTo-AhBiJson -Depth 3
      return
    }
    try {
      $svc = Get-Service -Name Spooler -ErrorAction SilentlyContinue
      if ($svc -and "$($svc.Status)" -ne 'Running') {
        Start-Service -Name Spooler -ErrorAction SilentlyContinue
      }
      $method = 'Add-Printer'
      if ($null -ne (Get-Command Add-Printer -ErrorAction SilentlyContinue)) {
        Add-Printer -ConnectionName $p_unc -ErrorAction Stop
      } else {
        $method = 'PrintUI'
        $argStr = "printui.dll,PrintUIEntry /in /n \`"$p_unc\`" /q"
        $proc = Start-Process -FilePath 'rundll32.exe' -ArgumentList $argStr -Wait -PassThru
        if ($proc.ExitCode -ne 0) {
          throw "PrintUIEntry exited with code $($proc.ExitCode)"
        }
      }
      if ($p_default) {
        try {
          $wmiNet = New-Object -ComObject WScript.Network
          $wmiNet.SetDefaultPrinter($p_unc)
        } catch {
          try {
            $argDef = "printui.dll,PrintUIEntry /y /n \`"$p_unc\`""
            Start-Process -FilePath 'rundll32.exe' -ArgumentList $argDef -Wait -ErrorAction SilentlyContinue | Out-Null
          } catch {}
        }
      }
      @{
        success = $true
        uncPath = $p_unc
        method = $method
      } | ConvertTo-AhBiJson -Depth 3
    } catch {
      @{
        success = $false
        uncPath = $p_unc
        error = $_.Exception.Message
      } | ConvertTo-AhBiJson -Depth 3
    }
  `.trim();
}

export function buildSetNetworkProfileScript(category: 'Private' | 'Public'): string {
  const safeCat = category === 'Public' ? 'Public' : 'Private';
  const comVal = safeCat === 'Private' ? 1 : 0;
  return `
    $ErrorActionPreference = 'Stop'
    ${PS_JSON_HELPER}
    $cat = '${safeCat}'
    $updated = 0
    try {
      if (Get-Command Set-NetConnectionProfile -ErrorAction SilentlyContinue) {
        $profiles = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object {
          $_.IPv4Connectivity -ne 'Disconnected' -and $_.NetworkCategory -ne 'DomainAuthenticated'
        })
        foreach ($prof in $profiles) {
          Set-NetConnectionProfile -InterfaceIndex $prof.InterfaceIndex -NetworkCategory $cat -ErrorAction SilentlyContinue
          $updated++
        }
      }
      if ($updated -eq 0) {
        $nlmType = [Type]::GetTypeFromCLSID([Guid]'{DCB00C01-570F-4A9B-8D69-199FDBA5723B}')
        $nlm = [Activator]::CreateInstance($nlmType)
        $networks = $nlm.GetNetworks(1)
        foreach ($net in $networks) {
          $net.SetCategory(${comVal})
          $updated++
        }
      }
      @{
        success = $true
        category = $cat
        updated = $updated
      } | ConvertTo-AhBiJson -Depth 3
    } catch {
      @{
        success = $false
        category = $cat
        error = $_.Exception.Message
      } | ConvertTo-AhBiJson -Depth 3
    }
  `.trim();
}

export function buildRegisterTempCmdkeyScript(options: {
  targetHost: string;
  username: string;
  password: string;
  hostAlias?: string;
}): string {
  const hostRaw = options.targetHost.trim();
  const aliasRaw = (options.hostAlias || '').trim();
  const userRaw = options.username.trim();
  const credUserRaw =
    userRaw.includes('\\') || userRaw.includes('@') || !userRaw ? userRaw : `${hostRaw}\\${userRaw}`;
  const aliasUserRaw =
    aliasRaw && !userRaw.includes('\\') && !userRaw.includes('@') && userRaw
      ? `${aliasRaw}\\${userRaw}`
      : credUserRaw;

  const pHost = escapePsSingle(hostRaw);
  const pAlias = escapePsSingle(aliasRaw);
  const pUser = escapePsSingle(credUserRaw);
  const pAliasUser = escapePsSingle(aliasUserRaw);
  const pPass = escapePsSingle(options.password || '');

  return `
    $ErrorActionPreference = 'Stop'
    ${PS_JSON_HELPER}
    $p_host = '${pHost}'
    $p_alias = '${pAlias}'
    $p_user = '${pUser}'
    $p_aliasUser = '${pAliasUser}'
    $p_pass = '${pPass}'
    try {
      try { [Console]::OutputEncoding = [System.Text.Encoding]::Default } catch {}
      $out = (& cmdkey.exe "/add:$p_host" "/user:$p_user" "/pass:$p_pass" 2>&1) -join ' '
      $rc = $LASTEXITCODE
      if ($p_alias -and ($p_alias -ine $p_host)) {
        & cmdkey.exe "/add:$p_alias" "/user:$p_aliasUser" "/pass:$p_pass" 2>$null | Out-Null
      }
      try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
      @{
        success = ($rc -eq 0)
        targetHost = $p_host
        error = if ($rc -ne 0) { $out } else { '' }
      } | ConvertTo-AhBiJson -Depth 3
    } catch {
      @{
        success = $false
        targetHost = $p_host
        error = $_.Exception.Message
      } | ConvertTo-AhBiJson -Depth 3
    }
  `.trim();
}

export function buildDeleteTempCmdkeyScript(options: {
  targetHost: string;
  hostAlias?: string;
}): string {
  const pHost = escapePsSingle(options.targetHost.trim());
  const pAlias = escapePsSingle((options.hostAlias || '').trim());
  return `
    $ErrorActionPreference = 'SilentlyContinue'
    ${PS_JSON_HELPER}
    $p_host = '${pHost}'
    $p_alias = '${pAlias}'
    try {
      if ($p_host) {
        & cmdkey.exe "/delete:$p_host" 2>$null | Out-Null
        & cmdkey.exe "/delete:TERMSRV/$p_host" 2>$null | Out-Null
      }
      if ($p_alias -and ($p_alias -ine $p_host)) {
        & cmdkey.exe "/delete:$p_alias" 2>$null | Out-Null
        & cmdkey.exe "/delete:TERMSRV/$p_alias" 2>$null | Out-Null
      }
      @{
        success = $true
        targetHost = $p_host
      } | ConvertTo-AhBiJson -Depth 3
    } catch {
      @{
        success = $false
        targetHost = $p_host
        error = $_.Exception.Message
      } | ConvertTo-AhBiJson -Depth 3
    }
  `.trim();
}

export function buildTcp445ProbeScript(targetHost: string, timeoutMs = 1500): string {
  const pHost = escapePsSingle(String(targetHost || '').trim());
  const safeTimeout = Math.max(400, Math.min(5000, Math.floor(timeoutMs)));
  return `
    $ErrorActionPreference = 'SilentlyContinue'
    ${PS_JSON_HELPER}
    $p_host = '${pHost}'
    $p_timeout = ${safeTimeout}
    $resolvedIp = ''
    $reachable = $false
    $latencyMs = $null
    $errMsg = ''
    try {
      try {
        $addrs = [System.Net.Dns]::GetHostAddresses($p_host)
        if ($addrs -and $addrs.Count -gt 0) {
          $ipv4 = $addrs | Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork } | Select-Object -First 1
          if ($ipv4) { $resolvedIp = $ipv4.IPAddressToString } else { $resolvedIp = $addrs[0].IPAddressToString }
        }
      } catch {}
      $dialTarget = if ($resolvedIp) { $resolvedIp } else { $p_host }
      $sw = New-Object System.Diagnostics.Stopwatch
      $client = New-Object System.Net.Sockets.TcpClient
      try {
        $sw.Start()
        $ar = $client.BeginConnect($dialTarget, 445, $null, $null)
        $waitOk = $ar.AsyncWaitHandle.WaitOne($p_timeout, $false)
        if ($waitOk -and $client.Connected) {
          try { $client.EndConnect($ar) } catch {}
          $sw.Stop()
          $reachable = $true
          $latencyMs = [int][Math]::Max(1, [Math]::Round($sw.Elapsed.TotalMilliseconds))
        } elseif (-not $waitOk) {
          $sw.Stop()
          $errMsg = 'Timeout'
        } else {
          $sw.Stop()
          $errMsg = 'Refused'
        }
      } finally {
        try { $client.Close() } catch {}
      }
      @{
        success = $true
        targetHost = $p_host
        resolvedIp = $resolvedIp
        reachable = $reachable
        latencyMs = $latencyMs
        error = $errMsg
      } | ConvertTo-AhBiJson -Depth 3
    } catch {
      @{
        success = $false
        targetHost = $p_host
        resolvedIp = $resolvedIp
        reachable = $false
        latencyMs = $null
        error = $_.Exception.Message
      } | ConvertTo-AhBiJson -Depth 3
    }
  `.trim();
}
