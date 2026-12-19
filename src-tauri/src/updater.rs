use crate::locale::pick_locale_text;
use crate::ps::{get_powershell_exe, CREATE_NO_WINDOW};
use crate::store::{is_installed_setup_mode, probe_directory_write_safety};
use futures_util::StreamExt;
use regex::Regex;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use url::Url;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x00000200;

pub const ALLOWED_GITHUB_REPO: &str = "ahbiyout-all/AhBiShare-OneClick";
const GITHUB_API_LATEST: &str =
    "https://api.github.com/repos/ahbiyout-all/AhBiShare-OneClick/releases/latest";
const GITHUB_ATOM_URL: &str = "https://github.com/ahbiyout-all/AhBiShare-OneClick/releases.atom";

#[derive(Default)]
pub struct UpdaterState {
    pub active_cancel: Mutex<Option<Arc<AtomicBool>>>,
    pub replacement_queued: AtomicBool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressPayload {
    pub phase: String,
    pub percent: u32,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub message: String,
}

fn emit_update_progress(app: &AppHandle, payload: UpdateProgressPayload) {
    let _ = app.emit("github-update-progress", payload);
}

fn build_https_client(timeout_secs: u64, app_version: &str) -> Result<reqwest::Client, String> {
    let policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 6 {
            return attempt.error("Too many redirects during update operation");
        }
        if attempt.url().scheme() != "https" {
            return attempt.error("Redirected to non-HTTPS URL during update operation");
        }
        attempt.follow()
    });

    reqwest::Client::builder()
        .user_agent(format!("AhBiShare-OneClick/{}", app_version))
        .timeout(Duration::from_secs(timeout_secs))
        .redirect(policy)
        .build()
        .map_err(|e| e.to_string())
}

pub fn is_allowed_github_download_url(url_str: &str) -> bool {
    let Ok(parsed) = Url::parse(url_str.trim()) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let path = parsed.path().to_ascii_lowercase();
    let repo_lower = ALLOWED_GITHUB_REPO.to_ascii_lowercase();
    if host == "github.com" {
        return path.starts_with(&format!("/{}/releases/download/", repo_lower));
    }
    if host == "api.github.com" {
        return path.starts_with(&format!("/repos/{}/releases/assets/", repo_lower));
    }
    matches!(
        host.as_str(),
        "objects.githubusercontent.com"
            | "release-assets.githubusercontent.com"
            | "github-releases.githubusercontent.com"
    )
}

fn sanitize_asset_exe_name(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let base = Path::new(trimmed)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let cleaned: String = base
        .chars()
        .map(|c| {
            if (c as u32) < 0x20 || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    if cleaned.is_empty() || !cleaned.to_ascii_lowercase().ends_with(".exe") {
        String::new()
    } else {
        cleaned
    }
}

fn decode_xml_entities(text: &str) -> String {
    text.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
}

fn parse_expanded_assets_html(html: &str) -> Vec<Value> {
    let pattern = format!(
        r#"(?i)href=["'](/{}/releases/download/[^"'\s]+)["']"#,
        regex::escape(ALLOWED_GITHUB_REPO)
    );
    let Ok(re) = Regex::new(&pattern) else {
        return Vec::new();
    };
    let mut seen = HashSet::new();
    let mut assets = Vec::new();
    for cap in re.captures_iter(html) {
        let rel_path = &cap[1];
        let last_seg = rel_path.rsplit('/').next().unwrap_or("");
        let lower = last_seg.to_ascii_lowercase();
        if !lower.ends_with(".exe") || !seen.insert(lower) {
            continue;
        }
        assets.push(json!({
            "name": last_seg,
            "browserDownloadUrl": format!("https://github.com{}", rel_path),
            "size": 0,
        }));
    }
    assets
}

pub async fn check_github_updates(app_version: &str, locale: &str) -> Value {
    let Ok(client) = build_https_client(10, app_version) else {
        return json!({
            "ok": false,
            "error": pick_locale_text(locale, "HTTP 클라이언트를 초기화하지 못했습니다.", "Failed to initialize HTTP client.")
        });
    };

    if let Ok(resp) = client
        .get(GITHUB_API_LATEST)
        .header("Accept", "application/vnd.github.v3+json")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(data) = resp.json::<Value>().await {
                let tag_name = data
                    .get("tag_name")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim())
                    .unwrap_or("");
                if !tag_name.is_empty() {
                    let assets: Vec<Value> = data
                        .get("assets")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|a| {
                                    let name = a.get("name")?.as_str()?;
                                    let dl = a.get("browser_download_url")?.as_str()?;
                                    let sz = a.get("size").and_then(|s| s.as_u64()).unwrap_or(0);
                                    Some(json!({
                                        "name": name,
                                        "browserDownloadUrl": dl,
                                        "size": sz,
                                    }))
                                })
                                .collect()
                        })
                        .unwrap_or_default();

                    return json!({
                        "ok": true,
                        "release": {
                            "tagName": tag_name,
                            "name": data.get("name").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or(tag_name),
                            "body": data.get("body").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or_else(|| {
                                pick_locale_text(locale, "새로운 업데이트가 출시되었습니다.", "A new update is available.")
                            }),
                            "htmlUrl": data.get("html_url").and_then(|v| v.as_str()).unwrap_or("https://github.com/ahbiyout-all/AhBiShare-OneClick/releases"),
                            "publishedAt": data.get("published_at").and_then(|v| v.as_str()).unwrap_or(""),
                            "assets": assets,
                        }
                    });
                }
            }
        }
    }

    // Atom feed fallback (rate-limit resilient)
    match client
        .get(GITHUB_ATOM_URL)
        .header("Accept", "application/atom+xml,application/xml,text/xml")
        .send()
        .await
    {
        Ok(atom_resp) if atom_resp.status().is_success() => {
            if let Ok(atom_body) = atom_resp.text().await {
                let re_entry = Regex::new(r"(?is)<entry>([\s\S]*?)</entry>").unwrap();
                if let Some(ecap) = re_entry.captures(&atom_body) {
                    let entry = &ecap[1];
                    let re_link = Regex::new(r#"(?is)<link[^>]+href=["']([^"']+)["']"#).unwrap();
                    let re_title = Regex::new(r"(?is)<title[^>]*>([\s\S]*?)</title>").unwrap();
                    let re_upd = Regex::new(r"(?is)<updated[^>]*>([\s\S]*?)</updated>").unwrap();
                    let re_content = Regex::new(r"(?is)<content[^>]*>([\s\S]*?)</content>").unwrap();

                    let html_url = re_link
                        .captures(entry)
                        .map(|c| decode_xml_entities(&c[1]))
                        .unwrap_or_else(|| {
                            "https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/latest"
                                .to_string()
                        });
                    let raw_title = re_title
                        .captures(entry)
                        .map(|c| decode_xml_entities(c[1].trim()))
                        .unwrap_or_default();
                    let re_tag = Regex::new(r"(?i)/releases/tag/([^/?#\s]+)").unwrap();
                    let tag_name = re_tag
                        .captures(&html_url)
                        .map(|c| c[1].to_string())
                        .unwrap_or_else(|| raw_title.clone());

                    let re_tags = Regex::new(r"<[^>]+>").unwrap();
                    let body_text = re_content
                        .captures(entry)
                        .map(|c| {
                            let step1 = decode_xml_entities(&c[1]);
                            let step2 = step1
                                .replace("<br>", "\n")
                                .replace("<br/>", "\n")
                                .replace("<br />", "\n")
                                .replace("</p>", "\n")
                                .replace("</li>", "\n");
                            decode_xml_entities(&re_tags.replace_all(&step2, " "))
                                .trim()
                                .to_string()
                        })
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| {
                            pick_locale_text(
                                locale,
                                "GitHub Releases 페이지에서 최신 릴리즈 상세 내역 및 설치 파일을 확인할 수 있습니다.",
                                "You can view the latest release details and installers on the GitHub Releases page.",
                            )
                            .to_string()
                        });

                    if !tag_name.is_empty() {
                        let expanded_url = format!(
                            "https://github.com/{}/releases/expanded_assets/{}",
                            ALLOWED_GITHUB_REPO, tag_name
                        );
                        let mut fallback_assets = Vec::new();
                        if let Ok(exp_resp) = client
                            .get(&expanded_url)
                            .header("Accept", "text/html")
                            .send()
                            .await
                        {
                            if exp_resp.status().is_success() {
                                if let Ok(html) = exp_resp.text().await {
                                    fallback_assets = parse_expanded_assets_html(&html);
                                }
                            }
                        }

                        return json!({
                            "ok": true,
                            "release": {
                                "tagName": tag_name,
                                "name": if raw_title.is_empty() { tag_name } else { raw_title },
                                "body": body_text,
                                "htmlUrl": html_url,
                                "publishedAt": re_upd.captures(entry).map(|c| c[1].trim().to_string()).unwrap_or_default(),
                                "assets": fallback_assets,
                            }
                        });
                    }
                } else if atom_body.to_ascii_lowercase().contains("<feed") {
                    return json!({ "ok": true, "release": Value::Null });
                }
            }
        }
        Ok(_) => {}
        Err(err) => {
            return json!({
                "ok": false,
                "error": err.to_string(),
            });
        }
    }

    json!({
        "ok": false,
        "error": pick_locale_text(
            locale,
            "GitHub 최신 릴리즈 정보를 불러오지 못했습니다.",
            "Could not load the latest GitHub release info."
        )
    })
}

pub fn open_external_url(url: &str, locale: &str) -> Value {
    let safe = url.trim();
    let lower = safe.to_ascii_lowercase();
    if (!lower.starts_with("https://") && !lower.starts_with("http://"))
        || safe.chars().any(|c| c.is_control())
    {
        return json!({
            "success": false,
            "error": pick_locale_text(locale, "허용되지 않은 외부 URL 형식입니다.", "Disallowed external URL format.")
        });
    }
    match open::that_detached(safe) {
        Ok(()) => json!({ "success": true }),
        Err(err) => json!({ "success": false, "error": err.to_string() }),
    }
}

pub fn get_update_runtime_info(app_version: &str, locale: &str) -> Value {
    let is_packaged = !cfg!(debug_assertions);
    let exe_path = std::env::current_exe().ok();
    let current_exe_name = exe_path
        .as_ref()
        .and_then(|p| p.file_name())
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "AhBi_Share_OneClick_Lite.exe".to_string());

    if !cfg!(windows) {
        return json!({
            "isPackaged": is_packaged,
            "isPortable": false,
            "canSelfReplace": false,
            "writeProtected": false,
            "edition": "lite",
            "currentVersion": app_version,
            "portableExePath": "",
            "portableDir": "",
            "currentExeName": current_exe_name,
            "reason": pick_locale_text(
                locale,
                "Windows 환경에서만 포터블 자동 교체를 지원합니다.",
                "Portable self-replacement is supported on Windows only."
            ),
        });
    }

    if !is_packaged {
        return json!({
            "isPackaged": false,
            "isPortable": false,
            "canSelfReplace": false,
            "writeProtected": false,
            "edition": "lite",
            "currentVersion": app_version,
            "portableExePath": "",
            "portableDir": "",
            "currentExeName": current_exe_name,
            "reason": pick_locale_text(
                locale,
                "개발/미리보기 모드에서는 포터블 자동 교체가 비활성화됩니다.",
                "Portable self-replacement is disabled in development/preview mode."
            ),
        });
    }

    let Some(resolved_exe) = exe_path else {
        return json!({
            "isPackaged": true,
            "isPortable": false,
            "canSelfReplace": false,
            "writeProtected": false,
            "edition": "lite",
            "currentVersion": app_version,
            "portableExePath": "",
            "portableDir": "",
            "currentExeName": current_exe_name,
            "reason": pick_locale_text(
                locale,
                "현재 실행 중인 포터블 EXE 원본 경로를 찾을 수 없습니다.",
                "Unable to locate the currently running portable EXE source path."
            ),
        });
    };

    let resolved_dir = resolved_exe
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    let resolved_dir_str = resolved_dir.to_string_lossy().to_string();
    let resolved_exe_str = resolved_exe.to_string_lossy().to_string();

    if is_installed_setup_mode() {
        return json!({
            "isPackaged": true,
            "isPortable": false,
            "canSelfReplace": false,
            "writeProtected": false,
            "edition": "lite",
            "currentVersion": app_version,
            "portableExePath": "",
            "portableDir": resolved_dir_str,
            "currentExeName": current_exe_name,
            "reason": pick_locale_text(
                locale,
                "설치형(Setup) 또는 비압축 폴더 실행 중이므로 포터블 자동 교체 대신 일반 다운로드를 사용하세요.",
                "Running as an installed (Setup) or unpacked build; please use the standard installer download instead of portable auto-replace."
            ),
        });
    }

    let write_probe = probe_directory_write_safety(&resolved_dir, locale);
    if write_probe.writable {
        return json!({
            "isPackaged": true,
            "isPortable": true,
            "canSelfReplace": true,
            "writeProtected": false,
            "edition": "lite",
            "currentVersion": app_version,
            "portableExePath": resolved_exe_str,
            "portableDir": resolved_dir_str,
            "currentExeName": current_exe_name,
            "reason": "",
        });
    }

    json!({
        "isPackaged": true,
        "isPortable": true,
        "canSelfReplace": false,
        "writeProtected": write_probe.write_protected,
        "edition": "lite",
        "currentVersion": app_version,
        "portableExePath": resolved_exe_str,
        "portableDir": resolved_dir_str,
        "currentExeName": current_exe_name,
        "reason": write_probe.write_error.unwrap_or_else(|| {
            pick_locale_text(
                locale,
                "실행 중인 포터블 USB/폴더에 쓰기 권한이 없거나 쓰기 금지 상태여서 자동 교체를 실행할 수 없습니다.",
                "The portable USB drive/folder lacks write permission or is write-protected, so auto-replacement cannot run.",
            ).to_string()
        }),
    })
}

fn validate_downloaded_executable(file_path: &Path, expected_size: u64, locale: &str) -> Result<u64, String> {
    let meta = fs::metadata(file_path).map_err(|_| {
        pick_locale_text(locale, "다운로드된 파일을 찾을 수 없습니다.", "Downloaded file not found.")
            .to_string()
    })?;
    if !meta.is_file() || meta.len() < 1024 {
        return Err(pick_locale_text(
            locale,
            "다운로드된 실행 파일 크기가 비정상적으로 작습니다.",
            "Downloaded executable file size is unexpectedly small.",
        )
        .to_string());
    }
    if expected_size > 0 && meta.len() != expected_size {
        return Err(if pick_locale_text(locale, "ko", "en") == "en" {
            format!("File size mismatch ({} / {} bytes)", meta.len(), expected_size)
        } else {
            format!("파일 크기 불일치 ({} / {} bytes)", meta.len(), expected_size)
        });
    }
    let mut f = File::open(file_path).map_err(|e| e.to_string())?;
    let mut hdr = [0u8; 2];
    let n = f.read(&mut hdr).map_err(|e| e.to_string())?;
    if n < 2 || hdr[0] != 0x4D || hdr[1] != 0x5A {
        return Err(pick_locale_text(
            locale,
            "유효한 Windows 실행 파일(PE/MZ) 형식이 아닙니다.",
            "Not a valid Windows executable (PE/MZ) binary.",
        )
        .to_string());
    }
    Ok(meta.len())
}

fn escape_ps_single(value: &str) -> String {
    value.replace('\'', "''")
}

fn build_portable_self_update_ps_script(
    app_pid: u32,
    old_exe_path: &Path,
    staged_exe_path: &Path,
    target_exe_path: &Path,
    staging_dir: &Path,
) -> String {
    let target_dir = target_exe_path
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    [
        "$ErrorActionPreference = 'Continue'".to_string(),
        format!("$appPid = {}", app_pid),
        format!("$oldExe = '{}'", escape_ps_single(&old_exe_path.to_string_lossy())),
        format!("$stagedExe = '{}'", escape_ps_single(&staged_exe_path.to_string_lossy())),
        format!("$targetExe = '{}'", escape_ps_single(&target_exe_path.to_string_lossy())),
        format!("$targetDir = '{}'", escape_ps_single(&target_dir)),
        format!("$stagingDir = '{}'", escape_ps_single(&staging_dir.to_string_lossy())),
        "".to_string(),
        "if ($appPid -gt 4) {".to_string(),
        "  for ($i = 0; $i -lt 15; $i++) {".to_string(),
        "    $proc = Get-Process -Id $appPid -ErrorAction SilentlyContinue".to_string(),
        "    if (-not $proc) { break }".to_string(),
        "    Start-Sleep -Milliseconds 400".to_string(),
        "  }".to_string(),
        "  $stillApp = Get-Process -Id $appPid -ErrorAction SilentlyContinue".to_string(),
        "  if ($stillApp) {".to_string(),
        "    try { Stop-Process -Id $appPid -Force -ErrorAction SilentlyContinue } catch {}".to_string(),
        "    Start-Sleep -Milliseconds 500".to_string(),
        "  }".to_string(),
        "}".to_string(),
        "".to_string(),
        "function Stop-ProcessesMatchingExePath($exePath) {".to_string(),
        "  if (-not $exePath) { return }".to_string(),
        "  $allProcs = Get-Process -ErrorAction SilentlyContinue".to_string(),
        "  if ($allProcs) {".to_string(),
        "    foreach ($p in $allProcs) {".to_string(),
        "      if ($p.Id -le 4 -or $p.Id -eq $PID) { continue }".to_string(),
        "      $modPath = ''".to_string(),
        "      try { $modPath = [string]$p.MainModule.FileName } catch {}".to_string(),
        "      if ($modPath -and ([string]::Compare($modPath, $exePath, $true) -eq 0)) {".to_string(),
        "        try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {}".to_string(),
        "      }".to_string(),
        "    }".to_string(),
        "  }".to_string(),
        "}".to_string(),
        "".to_string(),
        "$probeName = '.ahbishare_update_probe_' + $PID + '.tmp'".to_string(),
        "$probePath = Join-Path $targetDir $probeName".to_string(),
        "$targetDirWritable = $false".to_string(),
        "try {".to_string(),
        "  $pfs = [System.IO.File]::Open($probePath, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)".to_string(),
        "  $pfs.Close()".to_string(),
        "  if (Test-Path -LiteralPath $probePath) { Remove-Item -LiteralPath $probePath -Force -ErrorAction SilentlyContinue }".to_string(),
        "  $targetDirWritable = $true".to_string(),
        "} catch {".to_string(),
        "  try { if (Test-Path -LiteralPath $probePath) { Remove-Item -LiteralPath $probePath -Force -ErrorAction SilentlyContinue } } catch {}".to_string(),
        "  $targetDirWritable = $false".to_string(),
        "}".to_string(),
        "if (-not $targetDirWritable) {".to_string(),
        "  try { Set-Content -LiteralPath (Join-Path $stagingDir 'update_error.log') -Value 'Target portable directory is write-protected or unwritable; aborted safely before modifying existing EXE.' -Encoding UTF8 } catch {}".to_string(),
        "  exit 4".to_string(),
        "}".to_string(),
        "".to_string(),
        "$backupOldExe = Join-Path $stagingDir 'old_portable_backup.exe'".to_string(),
        "$hasBackup = $false".to_string(),
        "if ($oldExe -and (Test-Path -LiteralPath $oldExe)) {".to_string(),
        "  try {".to_string(),
        "    Copy-Item -LiteralPath $oldExe -Destination $backupOldExe -Force -ErrorAction Stop".to_string(),
        "    if ((Test-Path -LiteralPath $backupOldExe) -and ((Get-Item -LiteralPath $backupOldExe).Length -gt 1024)) {".to_string(),
        "      $hasBackup = $true".to_string(),
        "    }".to_string(),
        "  } catch {}".to_string(),
        "}".to_string(),
        "".to_string(),
        "$oldRemoved = $false".to_string(),
        "for ($attempt = 0; $attempt -lt 25; $attempt++) {".to_string(),
        "  if (-not (Test-Path -LiteralPath $oldExe)) {".to_string(),
        "    $oldRemoved = $true".to_string(),
        "    break".to_string(),
        "  }".to_string(),
        "  try {".to_string(),
        "    $item = Get-Item -LiteralPath $oldExe -Force -ErrorAction SilentlyContinue".to_string(),
        "    if ($item -and $item.IsReadOnly) { $item.IsReadOnly = $false }".to_string(),
        "    Remove-Item -LiteralPath $oldExe -Force -ErrorAction Stop".to_string(),
        "    if (-not (Test-Path -LiteralPath $oldExe)) {".to_string(),
        "      $oldRemoved = $true".to_string(),
        "      break".to_string(),
        "    }".to_string(),
        "  } catch {}".to_string(),
        "  if ($attempt -eq 3 -or $attempt -eq 10) {".to_string(),
        "    Stop-ProcessesMatchingExePath $oldExe".to_string(),
        "  }".to_string(),
        "  Start-Sleep -Milliseconds 400".to_string(),
        "}".to_string(),
        "".to_string(),
        "if (-not $oldRemoved) {".to_string(),
        "  try { Set-Content -LiteralPath (Join-Path $stagingDir 'update_error.log') -Value 'Failed to remove existing portable EXE.' -Encoding UTF8 } catch {}".to_string(),
        "  exit 2".to_string(),
        "}".to_string(),
        "".to_string(),
        "if (([string]::Compare($oldExe, $targetExe, $true) -ne 0) -and (Test-Path -LiteralPath $targetExe)) {".to_string(),
        "  for ($k = 0; $k -lt 10; $k++) {".to_string(),
        "    try {".to_string(),
        "      Remove-Item -LiteralPath $targetExe -Force -ErrorAction Stop".to_string(),
        "      if (-not (Test-Path -LiteralPath $targetExe)) { break }".to_string(),
        "    } catch {}".to_string(),
        "    if ($k -eq 2) { Stop-ProcessesMatchingExePath $targetExe }".to_string(),
        "    Start-Sleep -Milliseconds 400".to_string(),
        "  }".to_string(),
        "}".to_string(),
        "".to_string(),
        "function Test-ValidPeExe($filePath) {".to_string(),
        "  if (-not $filePath -or -not (Test-Path -LiteralPath $filePath)) { return $false }".to_string(),
        "  try {".to_string(),
        "    $fi = Get-Item -LiteralPath $filePath -ErrorAction Stop".to_string(),
        "    if ($fi.Length -le 1024) { return $false }".to_string(),
        "    $fs = [System.IO.File]::OpenRead($filePath)".to_string(),
        "    try {".to_string(),
        "      $b1 = $fs.ReadByte()".to_string(),
        "      $b2 = $fs.ReadByte()".to_string(),
        "      return ($b1 -eq 0x4D -and $b2 -eq 0x5A)".to_string(),
        "    } finally {".to_string(),
        "      $fs.Close()".to_string(),
        "    }".to_string(),
        "  } catch {".to_string(),
        "    return $false".to_string(),
        "  }".to_string(),
        "}".to_string(),
        "".to_string(),
        "$copied = $false".to_string(),
        "for ($c = 0; $c -lt 10; $c++) {".to_string(),
        "  try {".to_string(),
        "    Copy-Item -LiteralPath $stagedExe -Destination $targetExe -Force -ErrorAction Stop".to_string(),
        "    if (Test-ValidPeExe $targetExe) {".to_string(),
        "      $copied = $true".to_string(),
        "      break".to_string(),
        "    }".to_string(),
        "  } catch {}".to_string(),
        "  Start-Sleep -Milliseconds 400".to_string(),
        "}".to_string(),
        "".to_string(),
        "if (-not $copied) {".to_string(),
        "  if ($hasBackup -and (Test-Path -LiteralPath $backupOldExe)) {".to_string(),
        "    try {".to_string(),
        "      if (([string]::Compare($oldExe, $targetExe, $true) -eq 0) -and (Test-Path -LiteralPath $targetExe)) {".to_string(),
        "        Remove-Item -LiteralPath $targetExe -Force -ErrorAction SilentlyContinue".to_string(),
        "      }".to_string(),
        "      Copy-Item -LiteralPath $backupOldExe -Destination $oldExe -Force -ErrorAction SilentlyContinue".to_string(),
        "    } catch {}".to_string(),
        "  }".to_string(),
        "  try { Set-Content -LiteralPath (Join-Path $stagingDir 'update_error.log') -Value 'Failed to copy new portable EXE; restored backup if available.' -Encoding UTF8 } catch {}".to_string(),
        "  exit 3".to_string(),
        "}".to_string(),
        "".to_string(),
        "try {".to_string(),
        "  Start-Process -FilePath $targetExe -WorkingDirectory $targetDir -ErrorAction Stop".to_string(),
        "} catch {".to_string(),
        "  try {".to_string(),
        "    $psi = New-Object System.Diagnostics.ProcessStartInfo".to_string(),
        "    $psi.FileName = $targetExe".to_string(),
        "    $psi.WorkingDirectory = $targetDir".to_string(),
        "    $psi.UseShellExecute = $true".to_string(),
        "    [System.Diagnostics.Process]::Start($psi) | Out-Null".to_string(),
        "  } catch {}".to_string(),
        "}".to_string(),
        "".to_string(),
        "Start-Sleep -Milliseconds 500".to_string(),
        "try {".to_string(),
        "  if ($stagingDir -and (Test-Path -LiteralPath $stagingDir)) {".to_string(),
        "    Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction SilentlyContinue".to_string(),
        "  }".to_string(),
        "} catch {}".to_string(),
    ]
    .join("\r\n")
}

pub fn cancel_portable_update(app: &AppHandle, state: &UpdaterState, locale: &str) -> Value {
    let mut guard = state.active_cancel.lock().unwrap();
    let Some(ref flag) = *guard else {
        return json!({ "success": true, "cancelled": false });
    };
    flag.store(true, Ordering::SeqCst);
    *guard = None;
    drop(guard);

    emit_update_progress(
        app,
        UpdateProgressPayload {
            phase: "cancelled".to_string(),
            percent: 0,
            downloaded_bytes: 0,
            total_bytes: 0,
            message: pick_locale_text(
                locale,
                "업데이트 다운로드가 취소되었습니다.",
                "Update download was cancelled.",
            )
            .to_string(),
        },
    );
    json!({ "success": true, "cancelled": true })
}

pub async fn install_portable_update(
    app: &AppHandle,
    state: &UpdaterState,
    app_version: &str,
    download_url: &str,
    asset_name: &str,
    expected_size: u64,
    locale: &str,
) -> Value {
    if state.replacement_queued.load(Ordering::SeqCst) {
        return json!({
            "success": false,
            "error": pick_locale_text(
                locale,
                "이미 업데이트 다운로드 또는 교체가 진행 중입니다.",
                "An update download or replacement is already in progress."
            ),
        });
    }

    let cancel_flag = {
        let mut guard = state.active_cancel.lock().unwrap();
        if guard.is_some() {
            return json!({
                "success": false,
                "error": pick_locale_text(
                    locale,
                    "이미 업데이트 다운로드 또는 교체가 진행 중입니다.",
                    "An update download or replacement is already in progress."
                ),
            });
        }
        let flag = Arc::new(AtomicBool::new(false));
        *guard = Some(flag.clone());
        flag
    };

    let cleanup_active = || {
        let mut guard = state.active_cancel.lock().unwrap();
        if guard
            .as_ref()
            .map(|f| Arc::ptr_eq(f, &cancel_flag))
            .unwrap_or(false)
        {
            *guard = None;
        }
    };

    let runtime = get_update_runtime_info(app_version, locale);
    let can_self = runtime
        .get("canSelfReplace")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let old_exe_str = runtime
        .get("portableExePath")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let portable_dir_str = runtime
        .get("portableDir")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let current_exe_name = runtime
        .get("currentExeName")
        .and_then(|v| v.as_str())
        .unwrap_or("");

    if !can_self || old_exe_str.is_empty() {
        cleanup_active();
        let reason = runtime
            .get("reason")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                pick_locale_text(
                    locale,
                    "포터블 EXE 실행 환경이 아니므로 자동 교체를 실행할 수 없습니다.",
                    "Auto-replacement is unavailable outside a portable EXE environment.",
                )
            });
        return json!({ "success": false, "error": reason });
    }

    let trimmed_url = download_url.trim();
    if !is_allowed_github_download_url(trimmed_url) {
        cleanup_active();
        return json!({
            "success": false,
            "error": pick_locale_text(
                locale,
                "신뢰할 수 있는 GitHub 공식 릴리즈 다운로드 주소가 아닙니다.",
                "Not a trusted official GitHub Release download URL."
            ),
        });
    }

    let safe_asset_name = sanitize_asset_exe_name(asset_name);
    if safe_asset_name.is_empty() || safe_asset_name.to_ascii_lowercase().contains("setup") {
        cleanup_active();
        return json!({
            "success": false,
            "error": pick_locale_text(
                locale,
                "포터블 교체용 실행 파일(.exe)만 자동 교체를 지원합니다.",
                "Auto-replacement only supports portable executable (.exe) files."
            ),
        });
    }

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let staging_dir = std::env::temp_dir().join(format!(
        "ahbishare-portable-update-{}-{}",
        std::process::id(),
        ts
    ));
    if let Err(err) = fs::create_dir_all(&staging_dir) {
        cleanup_active();
        return json!({ "success": false, "error": err.to_string() });
    }

    let cleanup_staging = || {
        let _ = fs::remove_dir_all(&staging_dir);
    };

    let part_file_path = staging_dir.join(format!("{}.part", safe_asset_name));
    let staged_exe_path = staging_dir.join(&safe_asset_name);
    let ps_script_path = staging_dir.join("apply_portable_update.ps1");
    let portable_dir_path = PathBuf::from(portable_dir_str);
    let target_exe_path = portable_dir_path.join(&safe_asset_name);
    let old_exe_path = PathBuf::from(old_exe_str);

    emit_update_progress(
        app,
        UpdateProgressPayload {
            phase: "downloading".to_string(),
            percent: 0,
            downloaded_bytes: 0,
            total_bytes: expected_size,
            message: if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Downloading {}...", safe_asset_name)
            } else {
                format!("{} 내려받는 중...", safe_asset_name)
            },
        },
    );

    let client = match build_https_client(120, app_version) {
        Ok(c) => c,
        Err(err) => {
            cleanup_active();
            cleanup_staging();
            return json!({ "success": false, "error": err });
        }
    };

    let resp = match client
        .get(trimmed_url)
        .header("Accept", "application/octet-stream,*/*")
        .send()
        .await
    {
        Ok(r) => r,
        Err(err) => {
            cleanup_active();
            cleanup_staging();
            return json!({ "success": false, "error": err.to_string() });
        }
    };

    if !resp.status().is_success() {
        let status_code = resp.status().as_u16();
        cleanup_active();
        cleanup_staging();
        let msg = if pick_locale_text(locale, "ko", "en") == "en" {
            format!("Download HTTP error ({})", status_code)
        } else {
            format!("다운로드 HTTP 오류 ({})", status_code)
        };
        return json!({ "success": false, "error": msg });
    }

    let total_bytes = resp.content_length().unwrap_or(expected_size);
    let mut downloaded_bytes: u64 = 0;
    let mut last_emit = Instant::now();

    let mut out_file = match File::create(&part_file_path) {
        Ok(f) => f,
        Err(err) => {
            cleanup_active();
            cleanup_staging();
            return json!({ "success": false, "error": err.to_string() });
        }
    };

    let mut stream = resp.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::SeqCst) {
            drop(out_file);
            cleanup_active();
            cleanup_staging();
            return json!({
                "success": false,
                "cancelled": true,
                "error": pick_locale_text(locale, "사용자에 의해 다운로드가 취소되었습니다.", "Download was cancelled by the user."),
            });
        }
        let chunk = match chunk_res {
            Ok(c) => c,
            Err(err) => {
                drop(out_file);
                cleanup_active();
                cleanup_staging();
                return json!({ "success": false, "error": err.to_string() });
            }
        };
        if let Err(err) = out_file.write_all(&chunk) {
            drop(out_file);
            cleanup_active();
            cleanup_staging();
            return json!({ "success": false, "error": err.to_string() });
        }
        downloaded_bytes += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(120)
            || (total_bytes > 0 && downloaded_bytes >= total_bytes)
        {
            last_emit = Instant::now();
            let percent = if total_bytes > 0 {
                std::cmp::min(99, ((downloaded_bytes * 100) / total_bytes) as u32)
            } else {
                0
            };
            let msg = if total_bytes > 0 {
                if pick_locale_text(locale, "ko", "en") == "en" {
                    format!("Downloading {}... ({}%)", safe_asset_name, percent)
                } else {
                    format!("{} 내려받는 중... ({}%)", safe_asset_name, percent)
                }
            } else if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Downloading {}...", safe_asset_name)
            } else {
                format!("{} 내려받는 중...", safe_asset_name)
            };
            emit_update_progress(
                app,
                UpdateProgressPayload {
                    phase: "downloading".to_string(),
                    percent,
                    downloaded_bytes,
                    total_bytes,
                    message: msg,
                },
            );
        }
    }
    let _ = out_file.flush();
    drop(out_file);

    if cancel_flag.load(Ordering::SeqCst) {
        cleanup_active();
        cleanup_staging();
        return json!({
            "success": false,
            "cancelled": true,
            "error": pick_locale_text(locale, "사용자에 의해 다운로드가 취소되었습니다.", "Download was cancelled by the user."),
        });
    }

    emit_update_progress(
        app,
        UpdateProgressPayload {
            phase: "verifying".to_string(),
            percent: 100,
            downloaded_bytes,
            total_bytes: if total_bytes > 0 { total_bytes } else { downloaded_bytes },
            message: pick_locale_text(
                locale,
                "다운로드 파일 무결성(PE 실행 헤더) 검증 중...",
                "Verifying downloaded file integrity (PE executable header)...",
            )
            .to_string(),
        },
    );

    let verify_expected = if total_bytes > 0 { total_bytes } else { expected_size };
    if let Err(err) = validate_downloaded_executable(&part_file_path, verify_expected, locale) {
        cleanup_active();
        cleanup_staging();
        emit_update_progress(
            app,
            UpdateProgressPayload {
                phase: "error".to_string(),
                percent: 0,
                downloaded_bytes,
                total_bytes,
                message: err.clone(),
            },
        );
        return json!({ "success": false, "error": err });
    }

    if let Err(err) = fs::rename(&part_file_path, &staged_exe_path) {
        cleanup_active();
        cleanup_staging();
        return json!({ "success": false, "error": err.to_string() });
    }

    let ps_script = build_portable_self_update_ps_script(
        std::process::id(),
        &old_exe_path,
        &staged_exe_path,
        &target_exe_path,
        &staging_dir,
    );
    let mut ps_payload = Vec::with_capacity(ps_script.len() + 3);
    ps_payload.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    ps_payload.extend_from_slice(ps_script.as_bytes());
    if let Err(err) = fs::write(&ps_script_path, ps_payload) {
        cleanup_active();
        cleanup_staging();
        return json!({ "success": false, "error": err.to_string() });
    }

    let pre_spawn_probe = probe_directory_write_safety(&portable_dir_path, locale);
    if !pre_spawn_probe.writable {
        cleanup_active();
        cleanup_staging();
        let pre_err = pre_spawn_probe.write_error.unwrap_or_else(|| {
            pick_locale_text(
                locale,
                "포터블 USB 폴더가 쓰기 금지(읽기 전용) 상태로 변경되어 기존 실행 파일을 보호하기 위해 교체를 중단했습니다.",
                "Portable USB folder became write-protected (read-only); replacement aborted to protect existing executable.",
            )
            .to_string()
        });
        emit_update_progress(
            app,
            UpdateProgressPayload {
                phase: "error".to_string(),
                percent: 0,
                downloaded_bytes,
                total_bytes: downloaded_bytes,
                message: pre_err.clone(),
            },
        );
        return json!({
            "success": false,
            "writeProtected": pre_spawn_probe.write_protected,
            "error": pre_err,
        });
    }

    emit_update_progress(
        app,
        UpdateProgressPayload {
            phase: "replacing".to_string(),
            percent: 100,
            downloaded_bytes,
            total_bytes: downloaded_bytes,
            message: if pick_locale_text(locale, "ko", "en") == "en" {
                format!(
                    "Closing {}, replacing with {}, and relaunching...",
                    current_exe_name, safe_asset_name
                )
            } else {
                format!(
                    "기존 포터블({}) 종료·제거 후 {} 교체·재실행 중...",
                    current_exe_name, safe_asset_name
                )
            },
        },
    );

    let mut cmd = std::process::Command::new(get_powershell_exe());
    cmd.args([
        "-NoProfile",
        "-NoLogo",
        "-ExecutionPolicy",
        "Bypass",
        "-WindowStyle",
        "Hidden",
        "-File",
    ])
    .arg(&ps_script_path)
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP);

    match cmd.spawn() {
        Ok(_) => {
            state.replacement_queued.store(true, Ordering::SeqCst);
            cleanup_active();
            let app_exit = app.clone();
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(350)).await;
                app_exit.exit(0);
            });
            json!({
                "success": true,
                "oldExePath": old_exe_str,
                "targetExePath": target_exe_path.to_string_lossy().to_string(),
            })
        }
        Err(err) => {
            cleanup_active();
            cleanup_staging();
            let msg = if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Failed to start the PowerShell portable update process: {}", err)
            } else {
                format!("포터블 교체 PowerShell 업데이터 프로세스를 시작하지 못했습니다: {}", err)
            };
            emit_update_progress(
                app,
                UpdateProgressPayload {
                    phase: "error".to_string(),
                    percent: 0,
                    downloaded_bytes,
                    total_bytes: downloaded_bytes,
                    message: msg.clone(),
                },
            );
            json!({ "success": false, "error": msg })
        }
    }
}
