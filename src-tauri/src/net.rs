use crate::locale::{format_locale_time, pick_locale_text};
use crate::ps::{decode_windows_buffer, execute_powershell_script, CREATE_NO_WINDOW};
use crate::store::{
    atomic_write_buffer, classify_usb_write_error, probe_directory_write_safety,
    resolve_portable_location,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::net::IpAddr;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tokio::net::TcpStream;
use tokio::process::Command;
use tokio::sync::Semaphore;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

static CACHED_OS_INFO: OnceLock<WindowsOsDetails> = OnceLock::new();

#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WindowsOsDetails {
    pub os_product_name: String,
    pub os_display_version: String,
    pub os_build: i64,
    pub os_era: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LocalNetworkInfo {
    pub hostname: String,
    pub primary_ip: String,
    pub adapter_name: String,
    pub subnet_prefix: String,
    pub is_admin: bool,
    pub os_product_name: String,
    pub os_display_version: String,
    pub os_build: i64,
    pub os_era: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyScriptFileInput {
    pub name: Option<String>,
    pub content: Option<String>,
}

fn score_adapter(name: &str, address: &str) -> i32 {
    static RE_VIRTUAL: OnceLock<Regex> = OnceLock::new();
    static RE_172: OnceLock<Regex> = OnceLock::new();
    static RE_PHYS: OnceLock<Regex> = OnceLock::new();

    if address.starts_with("169.254.") {
        return -1000;
    }
    let re_virt = RE_VIRTUAL.get_or_init(|| {
        Regex::new(
            r"(?i)(vethernet|wsl|vmware|virtualbox|vbox|docker|hyper-v|loopback|tailscale|zerotier|tap-|tunnel|hamachi|bluetooth)",
        )
        .unwrap()
    });
    let re_172 = RE_172.get_or_init(|| Regex::new(r"^172\.(1[6-9]|2\d|3[01])\.").unwrap());
    let re_phys = RE_PHYS
        .get_or_init(|| Regex::new(r"(?i)^(wi-?fi|wlan|ethernet|이더넷|로컬 영역)").unwrap());

    let mut score = 0;
    if re_virt.is_match(name) {
        score -= 500;
    }
    if address.starts_with("192.168.") {
        score += 100;
    } else if address.starts_with("10.") {
        score += 80;
    } else if re_172.is_match(address) {
        score += 60;
    }
    if re_phys.is_match(name) {
        score += 50;
    }
    score
}

fn classify_os_era(build: i64, display_version: &str) -> String {
    let disp = display_version.trim().to_ascii_uppercase();
    if build >= 26200 || disp.contains("25H2") || disp.contains("26H1") || disp.contains("26H2") {
        return "win11_25_26h2".to_string();
    }
    if build >= 26100 || disp.contains("24H2") {
        return "win11_24h2".to_string();
    }
    if build >= 22000 || disp.contains("21H2") || disp.contains("22H2") || disp.contains("23H2") {
        return "win11_21_23".to_string();
    }
    "win10".to_string()
}

pub fn get_windows_os_details() -> WindowsOsDetails {
    CACHED_OS_INFO
        .get_or_init(|| {
            if !cfg!(windows) {
                return WindowsOsDetails {
                    os_product_name: "Windows 11 Pro".to_string(),
                    os_display_version: "24H2".to_string(),
                    os_build: 26100,
                    os_era: "win11_24h2".to_string(),
                };
            }

            let mut build: i64 = 0;
            let mut disp_ver = String::new();
            let mut prod_name = "Windows".to_string();

            let mut cmd = std::process::Command::new("reg.exe");
            cmd.args([
                "query",
                r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            if let Ok(output) = cmd.output() {
                let reg_out = decode_windows_buffer(&output.stdout);
                if let Ok(re_b) = Regex::new(r"(?i)CurrentBuildNumber\s+REG_SZ\s+(\d+)") {
                    if let Some(c) = re_b.captures(&reg_out) {
                        build = c[1].parse::<i64>().unwrap_or(build);
                    }
                }
                if let Ok(re_d) = Regex::new(r"(?i)DisplayVersion\s+REG_SZ\s+([^\r\n]+)") {
                    if let Some(c) = re_d.captures(&reg_out) {
                        disp_ver = c[1].trim().to_string();
                    }
                }
                if disp_ver.is_empty() {
                    if let Ok(re_r) = Regex::new(r"(?i)ReleaseId\s+REG_SZ\s+([^\r\n]+)") {
                        if let Some(c) = re_r.captures(&reg_out) {
                            disp_ver = c[1].trim().to_string();
                        }
                    }
                }
                if let Ok(re_p) = Regex::new(r"(?i)ProductName\s+REG_SZ\s+([^\r\n]+)") {
                    if let Some(c) = re_p.captures(&reg_out) {
                        prod_name = c[1].trim().to_string();
                        if build >= 22000 {
                            if let Ok(re_w10) = Regex::new(r"(?i)Windows 10") {
                                prod_name = re_w10.replace(&prod_name, "Windows 11").to_string();
                            }
                        }
                    }
                }
            }

            let effective_build = if build > 0 { build } else { 19045 };
            let fallback_disp_ver = if effective_build >= 26200 {
                "25H2/26H2"
            } else if effective_build >= 26100 {
                "24H2"
            } else if effective_build >= 22000 {
                "23H2"
            } else if effective_build >= 10240 {
                "22H2"
            } else if effective_build >= 9600 {
                "8.1"
            } else if effective_build >= 9000 {
                "8.0"
            } else {
                "SP1"
            };

            let final_disp = if disp_ver.is_empty() {
                fallback_disp_ver.to_string()
            } else {
                disp_ver
            };
            let era = classify_os_era(effective_build, &final_disp);
            WindowsOsDetails {
                os_product_name: prod_name,
                os_display_version: final_disp,
                os_build: effective_build,
                os_era: era,
            }
        })
        .clone()
}

pub fn check_windows_admin() -> bool {
    if !cfg!(windows) {
        return false;
    }
    let mut cmd = std::process::Command::new("net.exe");
    cmd.arg("session")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    cmd.status().map(|s| s.success()).unwrap_or(false)
}

pub fn get_local_hostname() -> String {
    hostname::get()
        .ok()
        .and_then(|s| s.into_string().ok())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "LOCAL-PC".to_string())
}

pub fn get_local_network_details() -> LocalNetworkInfo {
    let host_name = get_local_hostname();
    let mut candidates: Vec<(String, String, i32)> = Vec::new();

    for iface in default_net::get_interfaces() {
        let iface_name = iface
            .friendly_name
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| iface.name.clone());
        for ip_net in &iface.ipv4 {
            let ip = ip_net.addr;
            if ip.is_loopback() || ip.is_unspecified() {
                continue;
            }
            let addr_str = ip.to_string();
            let score = score_adapter(&iface_name, &addr_str);
            candidates.push((iface_name.clone(), addr_str, score));
        }
    }

    candidates.sort_by(|a, b| b.2.cmp(&a.2));
    let (adapter_name, primary_ip) = candidates
        .into_iter()
        .next()
        .map(|(n, ip, _)| (n, ip))
        .unwrap_or_else(|| ("Ethernet".to_string(), "127.0.0.1".to_string()));

    let octets: Vec<&str> = primary_ip.split('.').collect();
    let subnet_prefix = if octets.len() == 4 {
        format!("{}.{}.{}", octets[0], octets[1], octets[2])
    } else {
        "192.168.0".to_string()
    };

    let os_info = get_windows_os_details();
    LocalNetworkInfo {
        hostname: host_name,
        primary_ip,
        adapter_name,
        subnet_prefix,
        is_admin: check_windows_admin(),
        os_product_name: os_info.os_product_name,
        os_display_version: os_info.os_display_version,
        os_build: os_info.os_build,
        os_era: os_info.os_era,
    }
}

async fn probe_port_445(ip: &str, timeout_ms: u64) -> (String, bool, u64) {
    let start = Instant::now();
    let addr = format!("{}:445", ip);
    let open = matches!(
        tokio::time::timeout(Duration::from_millis(timeout_ms), TcpStream::connect(&addr)).await,
        Ok(Ok(_))
    );
    let latency = std::cmp::max(1, start.elapsed().as_millis() as u64);
    (ip.to_string(), open, latency)
}

fn is_valid_subnet_prefix(prefix: &str) -> bool {
    let parts: Vec<&str> = prefix.trim().split('.').collect();
    if parts.len() != 3 {
        return false;
    }
    parts
        .iter()
        .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()) && p.parse::<u8>().is_ok())
}

fn parse_last_json_object(raw: &str) -> Option<Value> {
    let trimmed = raw.trim().trim_start_matches('\u{FEFF}');
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
        return Some(v);
    }
    for line in trimmed.lines().rev() {
        let lt = line.trim();
        if lt.starts_with('{') && lt.ends_with('}') {
            if let Ok(v) = serde_json::from_str::<Value>(lt) {
                return Some(v);
            }
        }
    }
    if let Some(last_end) = trimmed.rfind('}') {
        let mut search_from = 0;
        while let Some(rel_pos) = trimmed[search_from..last_end].find('{') {
            let pos = search_from + rel_pos;
            if let Ok(v) = serde_json::from_str::<Value>(&trimmed[pos..=last_end]) {
                return Some(v);
            }
            search_from = pos + 1;
        }
    }
    None
}

pub async fn scan_lan_peers(subnet_prefix: Option<String>, locale: &str) -> Value {
    let info = get_local_network_details();
    let prefix = match subnet_prefix {
        Some(ref s) if is_valid_subnet_prefix(s) => s.trim().to_string(),
        _ => info.subnet_prefix.clone(),
    };
    if !is_valid_subnet_prefix(&prefix) || prefix.starts_with("127.") {
        return json!({ "success": true, "peers": [], "subnetPrefix": prefix });
    }

    let mut targets = Vec::with_capacity(254);
    for i in 1..=254u8 {
        let cand = format!("{}.{}", prefix, i);
        if cand != info.primary_ip {
            targets.push(cand);
        }
    }

    let mut open_peers: Vec<(String, u64)> = Vec::new();
    for chunk in targets.chunks(48) {
        let mut handles = Vec::with_capacity(chunk.len());
        for ip in chunk {
            let ip_c = ip.clone();
            handles.push(tokio::spawn(async move { probe_port_445(&ip_c, 260).await }));
        }
        for h in handles {
            if let Ok((ip, open, lat)) = h.await {
                if open {
                    open_peers.push((ip, lat));
                }
            }
        }
    }

    let sem = Arc::new(Semaphore::new(4));
    let mut inspect_handles = Vec::with_capacity(open_peers.len());
    for (peer_ip, latency_ms) in open_peers {
        let sem_c = sem.clone();
        let locale_c = locale.to_string();
        inspect_handles.push(tokio::spawn(async move {
            let _permit = sem_c.acquire_owned().await.ok();
            let mut host_name = peer_ip.clone();
            let mut shares: Vec<String> = Vec::new();
            let mut auth_mode_hint = "unknown".to_string();

            if cfg!(windows) {
                let script = format!(
                    r#"
          $p_ip = '{ip}'
          $h = try {{ ([System.Net.Dns]::GetHostEntry($p_ip)).HostName.Split('.')[0] }} catch {{ $p_ip }}
          $nvCode = -1
          $nvText = ''
          $raw = @()
          try {{
            $psiNv = New-Object System.Diagnostics.ProcessStartInfo
            $psiNv.FileName = 'net.exe'
            $psiNv.Arguments = ('view ' + [char]34 + '\\' + $p_ip + [char]34)
            $psiNv.UseShellExecute = $false
            $psiNv.RedirectStandardInput = $true
            $psiNv.RedirectStandardOutput = $true
            $psiNv.RedirectStandardError = $true
            $psiNv.CreateNoWindow = $true
            if ($script:__AhBiOemEnc) {{
              try {{ $psiNv.StandardOutputEncoding = $script:__AhBiOemEnc }} catch {{}}
              try {{ $psiNv.StandardErrorEncoding = $script:__AhBiOemEnc }} catch {{}}
            }}
            $procNv = [System.Diagnostics.Process]::Start($psiNv)
            if ($procNv) {{
              try {{ $procNv.StandardInput.Close() }} catch {{}}
              if (-not $procNv.WaitForExit(4000)) {{
                try {{ $procNv.Kill() }} catch {{}}
              }} else {{
                $nvCode = [int]$procNv.ExitCode
              }}
              $nvOutStr = try {{ $procNv.StandardOutput.ReadToEnd() }} catch {{ '' }}
              $nvErrStr = try {{ $procNv.StandardError.ReadToEnd() }} catch {{ '' }}
              $combinedNv = ($nvOutStr + [char]10 + $nvErrStr)
              $raw = $combinedNv -split '\r?\n'
              $nvText = ($combinedNv -replace '\s+', ' ').Trim()
            }}
          }} catch {{}}
          $s = @()
          foreach ($line in $raw) {{
            $lineStr = "$line"
            if ($lineStr -match '^(.+?)\s{{2,}}(Disk|디스크)\b') {{
              $name = $matches[1].Trim()
              if ($name -and $name -notmatch '\$$') {{ $s += $name }}
            }}
          }}
          $hint = 'unknown'
          if ($s.Count -gt 0 -and $nvCode -eq 0) {{
            $hint = 'guest'
          }} elseif ($nvCode -ne 0 -and ($nvText -match '(?<![.\d])(?:5|86|1223|1326)(?![.\d])|액세스|거부|로그온|암호|Access is denied|Logon failure|password is not correct')) {{
            $hint = 'account'
          }}
          $resHash = @{{ hostName = $h; shares = $s; authModeHint = $hint }}
          if (Get-Command ConvertTo-Json -ErrorAction SilentlyContinue) {{
            $resObj = New-Object PSObject -Property $resHash
            $resObj | ConvertTo-Json -Compress
          }} else {{
            try {{
              Add-Type -AssemblyName System.Web.Extensions -ErrorAction Stop
              $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
              $ser.Serialize($resHash)
            }} catch {{
              $escHost = "$h".Replace('\', '\\').Replace('"', '\"')
              $escHint = "$hint".Replace('\', '\\').Replace('"', '\"')
              $escShares = ($s | ForEach-Object {{ '"' + ("$_".Replace('\', '\\').Replace('"', '\"')) + '"' }}) -join ','
              '{{"hostName":"' + $escHost + '","shares":[' + $escShares + '],"authModeHint":"' + $escHint + '"}}'
            }}
          }}
                    "#,
                    ip = peer_ip
                );

                let ps_res = execute_powershell_script(&script, 12000, &locale_c).await;
                if ps_res.success && !ps_res.output.is_empty() {
                    if let Some(parsed) = parse_last_json_object(&ps_res.output) {
                        if let Some(hn) = parsed
                            .get("hostName")
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.is_empty())
                        {
                            host_name = hn.to_string();
                        }
                        if let Some(arr) = parsed.get("shares").and_then(|v| v.as_array()) {
                            for item in arr {
                                if let Some(s) = item.as_str().filter(|s| !s.is_empty()) {
                                    shares.push(s.to_string());
                                }
                            }
                        } else if let Some(s) = parsed
                            .get("shares")
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.is_empty())
                        {
                            shares.push(s.to_string());
                        }
                        if let Some(hint) = parsed.get("authModeHint").and_then(|v| v.as_str()) {
                            if hint == "guest" || hint == "account" {
                                auth_mode_hint = hint.to_string();
                            }
                        }
                    }
                }
            }

            json!({
                "hostName": host_name,
                "ipAddress": peer_ip,
                "latencyMs": latency_ms,
                "smbPortOpen": true,
                "availableShares": shares,
                "authModeHint": auth_mode_hint,
                "lastSeen": format_locale_time(),
            })
        }));
    }

    let mut peers = Vec::with_capacity(inspect_handles.len());
    for h in inspect_handles {
        if let Ok(peer_val) = h.await {
            peers.push(peer_val);
        }
    }

    json!({
        "success": true,
        "peers": peers,
        "subnetPrefix": prefix,
    })
}

fn is_valid_host_token(clean_target: &str) -> bool {
    if clean_target.is_empty() || clean_target.starts_with('-') {
        return false;
    }
    !clean_target.chars().any(|c| {
        (c as u32) < 0x20
            || matches!(
                c,
                '\\' | '/'
                    | ':'
                    | '*'
                    | '?'
                    | '"'
                    | '<'
                    | '>'
                    | '|'
                    | ';'
                    | '&'
                    | '$'
                    | '`'
                    | '\''
                    | '('
                    | ')'
                    | '{'
                    | '}'
                    | '['
                    | ']'
                    | '!'
            )
            || c.is_whitespace()
    })
}

fn parse_ping_output(stdout: &str) -> (bool, Option<i64>, Option<i64>, Option<i64>, i64) {
    static RE_TIME: OnceLock<Regex> = OnceLock::new();
    static RE_LOSS: OnceLock<Regex> = OnceLock::new();
    let re_time = RE_TIME
        .get_or_init(|| Regex::new(r"(?i)(?:time|시간)\s*([<=])\s*(\d+(?:\.\d+)?)\s*ms").unwrap());
    let re_loss =
        RE_LOSS.get_or_init(|| Regex::new(r"(?i)(\d+(?:\.\d+)?)\s*%\s*(?:loss|packet loss|손실)").unwrap());

    let mut times: Vec<i64> = Vec::new();
    for cap in re_time.captures_iter(stdout) {
        if let Ok(val) = cap[2].parse::<f64>() {
            let rounded = if &cap[1] == "<" {
                1.0_f64.max(val).round() as i64
            } else {
                1.0_f64.max(val.round()) as i64
            };
            times.push(rounded);
        }
    }

    let packet_loss = re_loss
        .captures(stdout)
        .and_then(|c| c[1].parse::<f64>().ok())
        .map(|v| v.round() as i64)
        .unwrap_or(if times.is_empty() { 100 } else { 0 });

    if times.is_empty() {
        return (false, None, None, None, packet_loss);
    }
    let sum: i64 = times.iter().sum();
    let avg = (sum as f64 / times.len() as f64).round() as i64;
    let min = *times.iter().min().unwrap();
    let max = *times.iter().max().unwrap();
    (true, Some(avg), Some(min), Some(max), packet_loss)
}

async fn run_system_ping(target: &str) -> (bool, Option<i64>, Option<i64>, Option<i64>, i64) {
    let args: Vec<&str> = if cfg!(windows) {
        vec!["-n", "3", "-w", "1000", target]
    } else {
        vec!["-c", "3", "-W", "1", target]
    };

    let mut cmd = Command::new("ping");
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = match tokio::time::timeout(Duration::from_millis(6000), cmd.output()).await {
        Ok(Ok(o)) => o,
        _ => return (false, None, None, None, 100),
    };

    let combined = format!(
        "{}\n{}",
        decode_windows_buffer(&out.stdout),
        decode_windows_buffer(&out.stderr)
    );
    let (has_lat, avg, min, max, loss) = parse_ping_output(&combined);
    let reachable = has_lat || (out.status.success() && loss < 100);
    (reachable, avg, min, max, loss)
}

pub async fn ping_host(target: &str, locale: &str) -> Value {
    let clean_target = target.trim();
    if !is_valid_host_token(clean_target) {
        return json!({
            "target": clean_target,
            "reachable": false,
            "avgLatencyMs": Value::Null,
            "minLatencyMs": Value::Null,
            "maxLatencyMs": Value::Null,
            "packetLossPct": 100,
            "smbPortOpen": false,
            "detail": pick_locale_text(
                locale,
                "유효하지 않은 IP 주소 또는 호스트 이름입니다.",
                "Invalid IP address or host name."
            ),
            "checkedAt": format_locale_time(),
        });
    }

    let mut resolved_ip: Option<String> = if clean_target.parse::<IpAddr>().is_ok() {
        Some(clean_target.to_string())
    } else {
        None
    };

    if resolved_ip.is_none() {
        if let Ok(Ok(addrs)) = tokio::time::timeout(
            Duration::from_millis(2500),
            tokio::net::lookup_host((clean_target, 0u16)),
        )
        .await
        {
            for addr in addrs {
                if let IpAddr::V4(v4) = addr.ip() {
                    resolved_ip = Some(v4.to_string());
                    break;
                }
            }
        }
    }

    let probe_addr = resolved_ip.as_deref().unwrap_or(clean_target).to_string();
    let (ping_stats, smb_probe) = tokio::join!(
        run_system_ping(&probe_addr),
        probe_port_445(&probe_addr, 1500)
    );
    let (ping_reachable, p_avg, p_min, p_max, packet_loss) = ping_stats;
    let smb_open = smb_probe.1;
    let smb_lat = smb_probe.2 as i64;

    let reachable = ping_reachable || smb_open;
    let avg = p_avg.or(if smb_open { Some(smb_lat) } else { None });
    let min = p_min.or(if smb_open { Some(smb_lat) } else { None });
    let max = p_max.or(if smb_open { Some(smb_lat) } else { None });
    let shown_avg = avg.unwrap_or(smb_lat);

    let is_en = pick_locale_text(locale, "ko", "en") == "en";
    let detail = if ping_reachable && smb_open {
        if is_en {
            format!("Host responded ({}ms) and SMB port 445 is open — ready to connect.", shown_avg)
        } else {
            format!("호스트 응답({}ms) 및 SMB 포트 445 개방 확인 — 즉시 연결 가능합니다.", shown_avg)
        }
    } else if ping_reachable && !smb_open {
        if is_en {
            format!("Host ping ({}ms) succeeded, but TCP 445 is closed. Run [One-Click Share Setup] on the host PC.", shown_avg)
        } else {
            format!("호스트 Ping({}ms)은 정상이나 TCP 445가 닫혀 있습니다. 메인 PC에서 [원클릭 공유폴더 개설]을 실행하세요.", shown_avg)
        }
    } else if !ping_reachable && smb_open {
        if is_en {
            format!("ICMP ping is blocked by firewall, but SMB port 445 ({}ms) is open and reachable.", smb_lat)
        } else {
            format!("ICMP Ping은 방화벽에서 차단되었으나 SMB 포트 445({}ms)가 응답하여 연결 가능합니다.", smb_lat)
        }
    } else if is_en {
        format!("Cannot reach target PC ({}). Check power, same LAN/Wi-Fi subnet, and IP address.", clean_target)
    } else {
        format!("대상 PC({})에 연결할 수 없습니다. 전원, 동일 LAN/Wi-Fi 대역 및 IP를 확인하세요.", clean_target)
    };

    let mut out = Map::new();
    out.insert("target".into(), json!(clean_target));
    if let Some(rip) = resolved_ip {
        out.insert("resolvedIp".into(), json!(rip));
    }
    out.insert("reachable".into(), json!(reachable));
    out.insert("avgLatencyMs".into(), json!(avg));
    out.insert("minLatencyMs".into(), json!(min));
    out.insert("maxLatencyMs".into(), json!(max));
    out.insert("packetLossPct".into(), json!(packet_loss));
    out.insert("smbPortOpen".into(), json!(smb_open));
    out.insert("detail".into(), json!(detail));
    out.insert("checkedAt".into(), json!(format_locale_time()));
    Value::Object(out)
}

pub async fn select_folder(app: &AppHandle, locale: &str) -> Value {
    let title = pick_locale_text(locale, "공유할 폴더 선택", "Select Folder to Share").to_string();
    let app_c = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        app_c.dialog().file().set_title(&title).blocking_pick_folder()
    })
    .await
    .ok()
    .flatten();

    match picked.and_then(|fp| fp.into_path().ok()) {
        Some(path) => json!({
            "canceled": false,
            "path": path.to_string_lossy().to_string(),
        }),
        None => json!({
            "canceled": true,
            "path": "",
        }),
    }
}

pub fn open_path(target_path: &str) -> Value {
    let raw = target_path.trim();
    if raw.is_empty() || raw.contains(['\0', '\r', '\n']) {
        return json!({
            "success": false,
            "error": if raw.is_empty() { "Missing path" } else { "Invalid path" },
        });
    }

    if raw.eq_ignore_ascii_case("ms-settings:windowsupdate") {
        return match open::that("ms-settings:windowsupdate") {
            Ok(()) => json!({ "success": true, "error": "" }),
            Err(err) => json!({ "success": false, "error": err.to_string() }),
        };
    }

    let normalized_raw = if cfg!(windows) {
        raw.replace('/', "\\")
    } else {
        raw.to_string()
    };

    static RE_UNC_TRAIL: OnceLock<Regex> = OnceLock::new();
    static RE_UNC: OnceLock<Regex> = OnceLock::new();
    let re_trail = RE_UNC_TRAIL
        .get_or_init(|| Regex::new(r#"^(\\\\[^\\/:*?"<>|\s]+(?:\\[^\\/:*?"<>|]+)?)\\+$"#).unwrap());
    let re_unc = RE_UNC
        .get_or_init(|| Regex::new(r#"^\\\\[^\\/:*?"<>|\s]+(?:\\[^\\/:*?"<>|]+(?:\\.*)?)?$"#).unwrap());

    let normalized = re_trail.replace(&normalized_raw, "$1").to_string();
    if cfg!(windows) && re_unc.is_match(&normalized) {
        let win_root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
        let cand_exe = PathBuf::from(&win_root).join("explorer.exe");
        let explorer_exe = if cand_exe.exists() {
            cand_exe.to_string_lossy().to_string()
        } else {
            "explorer.exe".to_string()
        };
        if std::process::Command::new(&explorer_exe)
            .arg(&normalized)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .is_ok()
        {
            return json!({ "success": true, "error": "" });
        }
    }

    match open::that(&normalized) {
        Ok(()) => json!({ "success": true, "error": "" }),
        Err(err) => json!({ "success": false, "error": err.to_string() }),
    }
}

fn escape_ps_single(s: &str) -> String {
    s.replace('\'', "''")
}

pub async fn create_network_shortcut(
    target_host: &str,
    share_name: Option<String>,
    host_name: Option<String>,
    locale: &str,
) -> Value {
    let raw_host = target_host.trim().trim_start_matches('\\').to_string();
    let raw_share = share_name
        .unwrap_or_default()
        .trim()
        .trim_matches('\\')
        .to_string();
    let raw_host_label = host_name.unwrap_or_default().trim().to_string();

    if !is_valid_host_token(&raw_host) {
        return json!({
            "success": false,
            "uncTarget": "",
            "message": pick_locale_text(
                locale,
                "올바른 IP 주소 또는 호스트 이름이 아닙니다.",
                "Invalid IP address or host name."
            ),
        });
    }

    if !raw_share.is_empty()
        && (raw_share == "."
            || raw_share == ".."
            || raw_share.chars().any(|c| {
                (c as u32) < 0x20 || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
            }))
    {
        return json!({
            "success": false,
            "uncTarget": "",
            "message": pick_locale_text(
                locale,
                "올바른 공유 폴더 이름이 아닙니다.",
                "Invalid shared folder name."
            ),
        });
    }

    let unc_target = if raw_share.is_empty() {
        format!("\\\\{}", raw_host)
    } else {
        format!("\\\\{}\\{}", raw_host, raw_share)
    };

    if !cfg!(windows) {
        let msg = if pick_locale_text(locale, "ko", "en") == "en" {
            format!("Desktop shortcuts ({}) can only be created on Windows.", unc_target)
        } else {
            format!("Windows 환경에서만 바탕화면 바로가기({})를 생성할 수 있습니다.", unc_target)
        };
        return json!({
            "success": false,
            "unsupported": true,
            "uncTarget": unc_target,
            "message": msg,
        });
    }

    let clean_label: String = raw_host_label
        .chars()
        .map(|c| {
            if (c as u32) < 0x20 || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                ' '
            } else {
                c
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    let host_title = if !clean_label.is_empty() && !clean_label.eq_ignore_ascii_case(&raw_host) {
        format!("{} ({})", clean_label, raw_host)
    } else {
        raw_host.clone()
    };

    let raw_base = if raw_share.is_empty() {
        host_title
    } else {
        format!("{} - {}", host_title, raw_share)
    };
    let clean_base: String = raw_base
        .chars()
        .map(|c| {
            if (c as u32) < 0x20 || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .collect::<String>()
        .trim()
        .chars()
        .take(120)
        .collect();
    let final_base = if clean_base.is_empty() { raw_host } else { clean_base };
    let file_name = format!("{}.lnk", final_base);

    let win_root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
    let cand_explorer = PathBuf::from(&win_root).join("explorer.exe");
    let explorer_exe = if cand_explorer.exists() {
        cand_explorer.to_string_lossy().to_string()
    } else {
        "explorer.exe".to_string()
    };
    let shell32_icon = PathBuf::from(&win_root)
        .join("System32")
        .join("shell32.dll")
        .to_string_lossy()
        .to_string();
    let icon_idx = if raw_share.is_empty() { 18 } else { 9 };
    let description = if pick_locale_text(locale, "ko", "en") == "en" {
        format!("AhBiShare Network Shortcut ({})", unc_target)
    } else {
        format!("AhBiShare 네트워크 바로가기 ({})", unc_target)
    };

    let ps_script = format!(
        r#"
$desktop = [Environment]::GetFolderPath('Desktop')
if (-not $desktop) {{ $desktop = Join-Path $env:USERPROFILE 'Desktop' }}
if (-not (Test-Path -LiteralPath $desktop)) {{ New-Item -ItemType Directory -Path $desktop -Force | Out-Null }}
$shortcutPath = Join-Path $desktop '{fn_esc}'
$wsh = New-Object -ComObject WScript.Shell
$lnk = $wsh.CreateShortcut($shortcutPath)
$lnk.TargetPath = '{exp_esc}'
$lnk.Arguments = '{args_esc}'
$lnk.Description = '{desc_esc}'
$lnk.IconLocation = '{icon_esc},{icon_idx}'
$lnk.Save()
@{{ desktopDir = $desktop; shortcutPath = $shortcutPath; exists = (Test-Path -LiteralPath $shortcutPath) }} | ForEach-Object {{
  if (Get-Command ConvertTo-Json -ErrorAction SilentlyContinue) {{
    (New-Object PSObject -Property $_) | ConvertTo-Json -Compress
  }} else {{
    $d = "$desktop".Replace('\', '\\').Replace('"', '\"')
    $s = "$shortcutPath".Replace('\', '\\').Replace('"', '\"')
    '{{"desktopDir":"' + $d + '","shortcutPath":"' + $s + '","exists":' + ($(if (Test-Path -LiteralPath $shortcutPath) {{'true'}} else {{'false'}})) + '}}'
  }}
}}
"#,
        fn_esc = escape_ps_single(&file_name),
        exp_esc = escape_ps_single(&explorer_exe),
        args_esc = escape_ps_single(&format!("\"{}\"", unc_target)),
        desc_esc = escape_ps_single(&description),
        icon_esc = escape_ps_single(&shell32_icon),
        icon_idx = icon_idx
    );

    let ps_res = execute_powershell_script(&ps_script, 15000, locale).await;
    let parsed = parse_last_json_object(&ps_res.output);
    let desktop_dir = parsed
        .as_ref()
        .and_then(|v| v.get("desktopDir"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let shortcut_path = parsed
        .as_ref()
        .and_then(|v| v.get("shortcutPath"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let created = parsed
        .as_ref()
        .and_then(|v| v.get("exists"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
        && !shortcut_path.is_empty();

    if !created {
        let err_detail = if !ps_res.error.is_empty() {
            ps_res.error
        } else if !ps_res.output.is_empty() {
            ps_res.output
        } else {
            unc_target.clone()
        };
        let msg = if pick_locale_text(locale, "ko", "en") == "en" {
            format!("Failed to create Desktop shortcut: {}", err_detail)
        } else {
            format!("바탕화면 바로가기 생성에 실패했습니다: {}", err_detail)
        };
        return json!({
            "success": false,
            "shortcutPath": shortcut_path,
            "fileName": file_name,
            "uncTarget": unc_target,
            "desktopDir": desktop_dir,
            "message": msg,
        });
    }

    let msg = if pick_locale_text(locale, "ko", "en") == "en" {
        format!("Created Desktop IP shortcut ({} -> {}).", file_name, unc_target)
    } else {
        format!("바탕화면에 IP 바로가기({} → {})를 생성했습니다.", file_name, unc_target)
    };
    json!({
        "success": true,
        "shortcutPath": shortcut_path,
        "fileName": file_name,
        "uncTarget": unc_target,
        "desktopDir": desktop_dir,
        "message": msg,
    })
}

pub async fn trigger_system_reboot(locale: &str) -> Value {
    if !cfg!(windows) {
        return json!({
            "success": false,
            "message": pick_locale_text(
                locale,
                "Windows 환경에서만 시스템 재부팅을 실행할 수 있습니다.",
                "System reboot is only supported on Windows."
            ),
        });
    }

    let msg_arg = pick_locale_text(
        locale,
        "AhBi_Share_OneClick 네트워크 정책 변경 적용을 위해 5초 후 재부팅합니다.",
        "AhBi_Share_OneClick will reboot in 5 seconds to apply network policy changes.",
    );

    let mut cmd = Command::new("shutdown.exe");
    cmd.args(["/r", "/t", "5", "/c", msg_arg])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    match cmd.output().await {
        Ok(out) if out.status.success() => json!({
            "success": true,
            "message": pick_locale_text(
                locale,
                "5초 후 Windows가 재부팅됩니다.",
                "Windows will reboot in 5 seconds."
            ),
        }),
        Ok(out) => {
            let err_str = decode_windows_buffer(&out.stderr);
            json!({
                "success": false,
                "message": if pick_locale_text(locale, "ko", "en") == "en" {
                    format!("Failed to schedule reboot: {}", err_str)
                } else {
                    format!("재부팅 예약 실패: {}", err_str)
                },
            })
        }
        Err(err) => json!({
            "success": false,
            "message": if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Failed to schedule reboot: {}", err)
            } else {
                format!("재부팅 예약 실패: {}", err)
            },
        }),
    }
}

fn encode_utf16le_with_bom(text: &str) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(2 + text.len() * 2);
    bytes.push(0xFF);
    bytes.push(0xFE);
    for u in text.encode_utf16() {
        bytes.extend_from_slice(&u.to_le_bytes());
    }
    bytes
}

pub async fn save_legacy_scripts(
    app: &AppHandle,
    folder_name_opt: Option<String>,
    files: Vec<LegacyScriptFileInput>,
    locale: &str,
) -> Value {
    let raw_folder = folder_name_opt.unwrap_or_else(|| "AhBiShare_Legacy_Win7_Win8_Kit".to_string());
    let clean_folder: String = raw_folder
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
        .collect();
    let folder_name = if clean_folder.is_empty() || clean_folder.contains("..") {
        "AhBiShare_Legacy_Win7_Win8_Kit".to_string()
    } else {
        clean_folder
    };

    if files.is_empty() {
        return json!({
            "success": false,
            "directory": "",
            "savedFiles": [],
            "message": pick_locale_text(
                locale,
                "저장할 스크립트 파일 목록이 비어 있습니다.",
                "The script file list to save is empty."
            ),
        });
    }

    let loc = resolve_portable_location(locale);
    let base_dir: PathBuf = if loc.writable {
        loc.directory
    } else {
        let title = pick_locale_text(
            locale,
            "Win 7·8·8.1 스크립트 패키지를 저장할 쓰기 가능한 USB/폴더 선택",
            "Select a writable USB/folder to save the Win 7/8/8.1 script package",
        )
        .to_string();
        let app_c = app.clone();
        let picked = tokio::task::spawn_blocking(move || {
            app_c.dialog().file().set_title(&title).blocking_pick_folder()
        })
        .await
        .ok()
        .flatten();
        match picked.and_then(|fp| fp.into_path().ok()) {
            Some(p) => p,
            None => {
                return json!({
                    "success": false,
                    "directory": "",
                    "savedFiles": [],
                    "message": pick_locale_text(
                        locale,
                        "저장할 폴더 선택이 취소되었습니다.",
                        "Folder selection was cancelled."
                    ),
                });
            }
        }
    };

    let target_dir = base_dir.join(&folder_name);
    let target_dir_str = target_dir.to_string_lossy().to_string();
    if let Err(err) = std::fs::create_dir_all(&target_dir) {
        let classified = classify_usb_write_error(
            &err,
            pick_locale_text(locale, "스크립트 파일 저장", "Save script files"),
            locale,
        );
        return json!({
            "success": false,
            "directory": target_dir_str,
            "savedFiles": [],
            "writeProtected": classified.write_protected,
            "message": classified.message,
        });
    }

    let target_probe = probe_directory_write_safety(&target_dir, locale);
    if !target_probe.writable {
        return json!({
            "success": false,
            "directory": target_dir_str,
            "savedFiles": [],
            "writeProtected": target_probe.write_protected,
            "message": target_probe.write_error.unwrap_or_else(|| {
                pick_locale_text(
                    locale,
                    "선택한 USB/폴더가 쓰기 금지(읽기 전용) 상태이므로 스크립트 파일을 저장할 수 없습니다.",
                    "Selected USB/folder is write-protected (read-only), so script files cannot be saved.",
                ).to_string()
            }),
        });
    }

    let mut saved_files: Vec<String> = Vec::new();
    for item in files {
        let raw_name = item.name.unwrap_or_default();
        let safe_name = std::path::Path::new(&raw_name)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        if safe_name.is_empty()
            || !safe_name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
        {
            continue;
        }
        let out_path = target_dir.join(&safe_name);
        let raw_content = item.content.unwrap_or_default();
        let file_buf = if safe_name.to_ascii_lowercase().ends_with(".reg") {
            encode_utf16le_with_bom(&raw_content)
        } else {
            raw_content.into_bytes()
        };
        let wres = atomic_write_buffer(&out_path, &file_buf, locale);
        if !wres.success {
            return json!({
                "success": false,
                "directory": target_dir_str,
                "savedFiles": saved_files,
                "writeProtected": wres.write_protected,
                "message": wres.error.unwrap_or_else(|| {
                    pick_locale_text(locale, "스크립트 파일 저장에 실패했습니다.", "Failed to save script file.").to_string()
                }),
            });
        }
        saved_files.push(out_path.to_string_lossy().to_string());
    }

    if saved_files.is_empty() {
        return json!({
            "success": false,
            "directory": target_dir_str,
            "savedFiles": [],
            "message": pick_locale_text(
                locale,
                "저장 가능한 유효한 스크립트 파일이 없습니다.",
                "No valid script files to save."
            ),
        });
    }

    let count = saved_files.len();
    let msg = if pick_locale_text(locale, "ko", "en") == "en" {
        format!("Safely saved {} apply/rollback scripts to USB folder ({}).", count, target_dir_str)
    } else {
        format!("USB 폴더({})에 적용·원복 스크립트 {}개를 안전하게 저장했습니다.", target_dir_str, count)
    };
    json!({
        "success": true,
        "directory": target_dir_str,
        "savedFiles": saved_files,
        "message": msg,
    })
}
