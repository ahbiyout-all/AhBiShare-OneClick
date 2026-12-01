use crate::locale::pick_locale_text;
use encoding_rs::{EUC_KR, UTF_16LE};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::AsyncReadExt;
use tokio::process::Command;

#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x08000000;

const EMBEDDED_UNBLOCK_BAT: &str = include_str!("../../scripts/upgradedHostGuestUnblock.bat");

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PowerShellResult {
    pub success: bool,
    pub output: String,
    pub error: String,
}

pub fn get_powershell_exe() -> String {
    for candidate in [
        r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe",
        r"X:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe",
    ] {
        if Path::new(candidate).exists() {
            return candidate.to_string();
        }
    }
    "powershell.exe".to_string()
}

pub fn resolve_scripts_dir() -> String {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let scripts_dir = dir.join("scripts");
            if scripts_dir.join("upgradedHostGuestUnblock.bat").exists() {
                return scripts_dir.to_string_lossy().to_string();
            }
            let res_scripts = dir.join("resources").join("scripts");
            if res_scripts.join("upgradedHostGuestUnblock.bat").exists() {
                return res_scripts.to_string_lossy().to_string();
            }
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        let scripts_dir = cwd.join("scripts");
        if scripts_dir.join("upgradedHostGuestUnblock.bat").exists() {
            return scripts_dir.to_string_lossy().to_string();
        }
    }

    let fallback_dir: PathBuf = std::env::temp_dir()
        .join("AhBiShare_Lite_Runtime")
        .join("scripts");
    let _ = std::fs::create_dir_all(&fallback_dir);
    let bat_path = fallback_dir.join("upgradedHostGuestUnblock.bat");
    let expected_bytes = EMBEDDED_UNBLOCK_BAT.as_bytes();
    let needs_write = match std::fs::metadata(&bat_path) {
        Ok(meta) => meta.len() != expected_bytes.len() as u64,
        Err(_) => true,
    };
    if needs_write {
        let _ = std::fs::write(&bat_path, expected_bytes);
    }
    fallback_dir.to_string_lossy().to_string()
}

pub fn decode_windows_buffer(buf: &[u8]) -> String {
    if buf.is_empty() {
        return String::new();
    }

    if buf.len() >= 2 && buf[0] == 0xFF && buf[1] == 0xFE {
        let (decoded, _, _) = UTF_16LE.decode(&buf[2..]);
        return decoded
            .trim_start_matches('\u{FEFF}')
            .replace('\0', "");
    }

    let mut odd_zeros: usize = 0;
    let mut even_zeros: usize = 0;
    for (idx, &b) in buf.iter().enumerate() {
        if b == 0x00 {
            if idx % 2 == 1 {
                odd_zeros += 1;
            } else {
                even_zeros += 1;
            }
        }
    }

    let strict_utf8 = std::str::from_utf8(buf)
        .ok()
        .map(|s| s.trim_start_matches('\u{FEFF}').to_string());

    let min_odd = std::cmp::max(4, buf.len() / 5);
    let threshold_35 = (buf.len() * 35) / 100;
    let has_real_utf16_interleaving = odd_zeros >= min_odd
        && odd_zeros >= even_zeros * 2
        && (odd_zeros >= threshold_35 || strict_utf8.is_none());

    if has_real_utf16_interleaving {
        let (decoded, _, _) = UTF_16LE.decode(buf);
        return decoded
            .trim_start_matches('\u{FEFF}')
            .replace('\0', "");
    }

    if let Some(ref utf8_str) = strict_utf8 {
        if !utf8_str.contains('\u{FFFD}') {
            return utf8_str.clone();
        }
    }

    let (decoded_euc, _, had_errors) = EUC_KR.decode(buf);
    if !had_errors && !decoded_euc.is_empty() {
        return decoded_euc.trim_start_matches('\u{FEFF}').to_string();
    }

    if let Some(utf8_str) = strict_utf8 {
        return utf8_str;
    }

    if !decoded_euc.is_empty() {
        return decoded_euc.trim_start_matches('\u{FEFF}').to_string();
    }

    String::from_utf8_lossy(buf)
        .trim_start_matches('\u{FEFF}')
        .to_string()
}

pub async fn execute_powershell_script(
    script: &str,
    timeout_ms: u64,
    locale: &str,
) -> PowerShellResult {
    if !cfg!(windows) {
        return PowerShellResult {
            success: false,
            output: String::new(),
            error: "Windows PowerShell is only available on Windows hosts.".to_string(),
        };
    }

    let wrapped = [
        "try { $script:__AhBiOemEnc = [Console]::OutputEncoding } catch { $script:__AhBiOemEnc = [System.Text.Encoding]::Default }",
        "$script:__AhBiUtf8NoBom = New-Object System.Text.UTF8Encoding($false)",
        "try {",
        "  [Console]::InputEncoding = $script:__AhBiUtf8NoBom",
        "  [Console]::OutputEncoding = $script:__AhBiUtf8NoBom",
        "} catch {}",
        "try { if ($Host -and $Host.UI -and $Host.UI.RawUI) { $bs = $Host.UI.RawUI.BufferSize; if ($bs -and $bs.Width -lt 512) { $bs.Width = 512; $Host.UI.RawUI.BufferSize = $bs } } } catch {}",
        "$OutputEncoding = $script:__AhBiUtf8NoBom",
        "if (Get-Variable -Name PSDefaultParameterValues -ErrorAction SilentlyContinue) { $PSDefaultParameterValues['*:Encoding'] = 'utf8' }",
        script,
    ]
    .join("\n");

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let pid = std::process::id();
    let tmp_file = std::env::temp_dir().join(format!("ahbishare_{}_{}.ps1", pid, stamp));

    let mut payload = Vec::with_capacity(wrapped.len() + 3);
    payload.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    payload.extend_from_slice(wrapped.as_bytes());

    if let Err(err) = std::fs::write(&tmp_file, payload) {
        return PowerShellResult {
            success: false,
            output: String::new(),
            error: format!("Temp script write failed: {}", err),
        };
    }

    let scripts_dir = resolve_scripts_dir();
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_string_lossy().to_string()))
        .unwrap_or_default();

    let mut cmd = Command::new(get_powershell_exe());
    cmd.args([
        "-NoProfile",
        "-NoLogo",
        "-ExecutionPolicy",
        "Bypass",
        "-NonInteractive",
        "-File",
    ])
    .arg(&tmp_file)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .env("AHBI_APP_SCRIPTS_DIR", &scripts_dir)
    .env("AHBI_RESOURCES_DIR", &exe_dir);

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            let _ = std::fs::remove_file(&tmp_file);
            return PowerShellResult {
                success: false,
                output: String::new(),
                error: err.to_string(),
            };
        }
    };

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let out_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut reader) = stdout_pipe {
            let _ = reader.read_to_end(&mut buf).await;
        }
        buf
    });
    let err_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut reader) = stderr_pipe {
            let _ = reader.read_to_end(&mut buf).await;
        }
        buf
    });

    let wait_res = tokio::time::timeout(Duration::from_millis(timeout_ms), child.wait()).await;

    match wait_res {
        Ok(Ok(status)) => {
            let out_buf = out_task.await.unwrap_or_default();
            let err_buf = err_task.await.unwrap_or_default();
            let _ = std::fs::remove_file(&tmp_file);
            let output = decode_windows_buffer(&out_buf).trim().to_string();
            let error = decode_windows_buffer(&err_buf).trim().to_string();
            PowerShellResult {
                success: status.success(),
                output,
                error,
            }
        }
        Ok(Err(err)) => {
            let _ = child.kill().await;
            let _ = std::fs::remove_file(&tmp_file);
            PowerShellResult {
                success: false,
                output: String::new(),
                error: err.to_string(),
            }
        }
        Err(_) => {
            let _ = child.kill().await;
            let out_buf = tokio::time::timeout(Duration::from_millis(500), out_task)
                .await
                .ok()
                .and_then(|r| r.ok())
                .unwrap_or_default();
            let err_buf = tokio::time::timeout(Duration::from_millis(500), err_task)
                .await
                .ok()
                .and_then(|r| r.ok())
                .unwrap_or_default();
            let _ = std::fs::remove_file(&tmp_file);

            let partial_out = decode_windows_buffer(&out_buf).trim().to_string();
            let partial_err = decode_windows_buffer(&err_buf).trim().to_string();
            let secs = (timeout_ms as f64 / 1000.0).round() as u64;
            let timeout_msg = if pick_locale_text(locale, "ko", "en") == "en" {
                format!("PowerShell execution timed out after {}s", secs)
            } else {
                format!("PowerShell 실행 제한 시간({}초) 초과", secs)
            };
            let final_err = if partial_err.is_empty() {
                timeout_msg
            } else {
                let snippet: String = partial_err.chars().take(220).collect();
                format!("{} ({})", timeout_msg, snippet)
            };
            PowerShellResult {
                success: false,
                output: partial_out,
                error: final_err,
            }
        }
    }
}
