use crate::locale::pick_locale_text;
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::{STANDARD as B64_STD, URL_SAFE_NO_PAD as B64_URL};
use base64::Engine;
use chrono::{DateTime, Local, SecondsFormat, Utc};
use rand_core::{OsRng, RngCore};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha1::Sha1;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const PORTABLE_FILE_NAME: &str = "AhBiShare_OneClick.portable.json";
pub const TOKEN_PREFIX: &str = "ABSHARE://";
pub const AAD: &[u8] = b"AhBiShare-OneClick-Portable-v1";
pub const KEY_PASSPHRASE: &[u8] = b"AhBiYout-AhBiShare-USB-CrossPC-KeyMaterial-2026";
pub const KEY_SALT: &[u8] = b"ahbishare-portable-salt-v1";

pub const LOCATIONS_DIR_NAME: &str = "locations";
pub const LOCATION_FILE_EXT: &str = ".location.json";
pub const LOG_DIR_NAME: &str = "log";
pub const BACKUP_DIR_NAME: &str = "backup";
pub const BACKUP_FILE_EXT: &str = ".backup.json";
pub const BACKUP_MAX_SNAPSHOTS: usize = 20;

const EMBEDDED_LICENSE: &str = include_str!("../../LICENSE");
const EMBEDDED_NOTICE: &str = include_str!("../../NOTICE");
const EMBEDDED_THIRD_PARTY: &str = include_str!("../../THIRD-PARTY-NOTICES.md");

static CACHED_AES_KEY: OnceLock<[u8; 32]> = OnceLock::new();
static TMP_WRITE_SEQUENCE: AtomicU64 = AtomicU64::new(0);

pub fn is_installed_setup_mode() -> bool {
    if cfg!(debug_assertions) {
        return false;
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if dir.join("unins000.exe").exists() {
                return true;
            }
            let dir_lower = dir.to_string_lossy().to_ascii_lowercase();
            for env_key in ["ProgramFiles", "ProgramFiles(x86)"] {
                if let Ok(pf) = std::env::var(env_key) {
                    let pf_trimmed = pf.trim().trim_end_matches('\\').to_ascii_lowercase();
                    if !pf_trimmed.is_empty() && dir_lower.starts_with(&pf_trimmed) {
                        return true;
                    }
                }
            }
        }
    }
    false
}

fn get_portable_aes_key() -> [u8; 32] {
    *CACHED_AES_KEY.get_or_init(|| {
        let mut key = [0u8; 32];
        let params = scrypt::Params::new(14, 8, 1, 32).expect("valid scrypt params");
        scrypt::scrypt(KEY_PASSPHRASE, KEY_SALT, &params, &mut key)
            .expect("scrypt derivation succeeded");
        key
    })
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedCredentials {
    pub enc_version: u8,
    pub iv: String,
    pub tag: String,
    pub ciphertext: String,
}

pub fn encrypt_credentials(username: &str, password: &str) -> Option<EncryptedCredentials> {
    let key = get_portable_aes_key();
    let cipher = Aes256Gcm::new_from_slice(&key).ok()?;
    let mut iv_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut iv_bytes);
    let nonce = Nonce::from_slice(&iv_bytes);

    let plain = json!({
        "username": username,
        "password": password,
    })
    .to_string();

    let encrypted = cipher
        .encrypt(
            nonce,
            Payload {
                msg: plain.as_bytes(),
                aad: AAD,
            },
        )
        .ok()?;
    if encrypted.len() < 16 {
        return None;
    }
    let split = encrypted.len() - 16;
    let ciphertext = &encrypted[..split];
    let tag = &encrypted[split..];

    Some(EncryptedCredentials {
        enc_version: 1,
        iv: B64_STD.encode(iv_bytes),
        tag: B64_STD.encode(tag),
        ciphertext: B64_STD.encode(ciphertext),
    })
}

pub fn decrypt_credentials(enc_val: &Value) -> (bool, String, String) {
    let enc_ver = enc_val.get("encVersion").and_then(|v| v.as_u64()).unwrap_or(0);
    let iv_str = enc_val.get("iv").and_then(|v| v.as_str()).unwrap_or("");
    let tag_str = enc_val.get("tag").and_then(|v| v.as_str()).unwrap_or("");
    let ct_str = enc_val
        .get("ciphertext")
        .and_then(|v| v.as_str())
        .unwrap_or("");

    if enc_ver != 1 || iv_str.is_empty() || tag_str.is_empty() || ct_str.is_empty() {
        return (false, String::new(), String::new());
    }

    let iv = match B64_STD.decode(iv_str) {
        Ok(v) if v.len() == 12 => v,
        _ => return (false, String::new(), String::new()),
    };
    let tag = match B64_STD.decode(tag_str) {
        Ok(v) if v.len() == 16 => v,
        _ => return (false, String::new(), String::new()),
    };
    let ciphertext = match B64_STD.decode(ct_str) {
        Ok(v) => v,
        _ => return (false, String::new(), String::new()),
    };

    let mut combined = Vec::with_capacity(ciphertext.len() + tag.len());
    combined.extend_from_slice(&ciphertext);
    combined.extend_from_slice(&tag);

    let key = get_portable_aes_key();
    let cipher = match Aes256Gcm::new_from_slice(&key) {
        Ok(c) => c,
        Err(_) => return (false, String::new(), String::new()),
    };
    let nonce = Nonce::from_slice(&iv);
    let decrypted = match cipher.decrypt(
        nonce,
        Payload {
            msg: &combined,
            aad: AAD,
        },
    ) {
        Ok(pt) => pt,
        Err(_) => return (false, String::new(), String::new()),
    };
    let text = match String::from_utf8(decrypted) {
        Ok(s) => s,
        Err(_) => return (false, String::new(), String::new()),
    };
    let parsed: Value = match serde_json::from_str(&text) {
        Ok(v) => v,
        Err(_) => return (false, String::new(), String::new()),
    };
    let username = parsed
        .get("username")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let password = parsed
        .get("password")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    (true, username, password)
}

fn resolve_encrypted_credentials_for_disk(
    auth_mode: &str,
    plain_username: &str,
    plain_password: &str,
    existing_enc: Option<&Value>,
) -> Option<Value> {
    if auth_mode != "account" {
        return None;
    }
    if !plain_password.is_empty() {
        return encrypt_credentials(plain_username, plain_password)
            .and_then(|e| serde_json::to_value(e).ok());
    }
    if let Some(enc) = existing_enc {
        let (ok, dec_user, dec_pass) = decrypt_credentials(enc);
        if ok && !dec_pass.is_empty() && !plain_username.is_empty() && plain_username != dec_user {
            return encrypt_credentials(plain_username, &dec_pass)
                .and_then(|e| serde_json::to_value(e).ok());
        }
        if enc.is_object() {
            return Some(enc.clone());
        }
    }
    None
}

fn encode_token_payload(payload: &Value) -> String {
    let json_str = payload.to_string();
    let b64 = B64_URL.encode(json_str.as_bytes());
    format!("{}{}", TOKEN_PREFIX, b64)
}

fn decode_token_payload(raw_code: &str) -> Option<Value> {
    let raw = raw_code.trim();
    if !raw.starts_with(TOKEN_PREFIX) {
        return None;
    }
    let encoded = raw[TOKEN_PREFIX.len()..].trim();
    let decoded = B64_URL.decode(encoded).ok()?;
    let json_str = String::from_utf8(decoded).ok()?;
    serde_json::from_str(&json_str).ok()
}

fn now_iso_utc() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn val_str<'a>(obj: &'a Value, key: &str) -> &'a str {
    obj.get(key).and_then(|v| v.as_str()).unwrap_or("")
}

fn normalize_access_scope_opt(raw_scope: Option<&str>, strict_single: Option<bool>) -> Option<&'static str> {
    match raw_scope.unwrap_or("") {
        "single_peer" => Some("single_peer"),
        "multi_peer" => Some("multi_peer"),
        "standard" => Some("standard"),
        _ => {
            if strict_single == Some(true) {
                Some("single_peer")
            } else {
                None
            }
        }
    }
}

fn build_sanitized_connection_code(
    entry: &Value,
    plain_username: &str,
    auth_mode: &str,
) -> String {
    let decoded = decode_token_payload(val_str(entry, "connectionCode"));
    let v_num = decoded
        .as_ref()
        .and_then(|d| d.get("v"))
        .and_then(|v| v.as_i64())
        .unwrap_or(1);
    let host_name = decoded
        .as_ref()
        .and_then(|d| d.get("hostName"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| val_str(entry, "sourceHostName"));
    let ip = decoded
        .as_ref()
        .and_then(|d| d.get("ip"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| val_str(entry, "sourceIp"));
    let share_name = {
        let s = val_str(entry, "shareName");
        if !s.is_empty() {
            s
        } else {
            decoded
                .as_ref()
                .and_then(|d| d.get("shareName"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
        }
    };
    let created_at = decoded
        .as_ref()
        .and_then(|d| d.get("createdAt"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            let c = val_str(entry, "createdAt");
            if !c.is_empty() {
                c.to_string()
            } else {
                now_iso_utc()
            }
        });
    let raw_scope = entry
        .get("accessScope")
        .and_then(|v| v.as_str())
        .or_else(|| decoded.as_ref().and_then(|d| d.get("accessScope")).and_then(|v| v.as_str()));
    let strict_opt = entry
        .get("strictSingleUser")
        .and_then(|v| v.as_bool())
        .or_else(|| decoded.as_ref().and_then(|d| d.get("strictSingleUser")).and_then(|v| v.as_bool()));
    let access_scope = normalize_access_scope_opt(raw_scope, strict_opt);
    let strict_single = match access_scope {
        Some("single_peer") => Some(true),
        Some("multi_peer") | Some("standard") => Some(false),
        _ => strict_opt,
    };
    let intended_client_host = entry
        .get("intendedClientHost")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            decoded
                .as_ref()
                .and_then(|d| d.get("intendedClientHost"))
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
        });

    let mut map = Map::new();
    map.insert("v".into(), json!(v_num));
    map.insert("hostName".into(), json!(host_name));
    map.insert("ip".into(), json!(ip));
    map.insert("shareName".into(), json!(share_name));
    map.insert(
        "authMode".into(),
        json!(if auth_mode == "account" {
            "account"
        } else {
            "guest"
        }),
    );
    if auth_mode == "account" && !plain_username.is_empty() {
        map.insert("username".into(), json!(plain_username));
    }
    map.insert("createdAt".into(), json!(created_at));
    if let Some(sc) = access_scope {
        map.insert("accessScope".into(), json!(sc));
    }
    if let Some(st) = strict_single {
        map.insert("strictSingleUser".into(), json!(st));
    }
    if let Some(ich) = intended_client_host {
        map.insert("intendedClientHost".into(), json!(ich));
    }
    encode_token_payload(&Value::Object(map))
}

fn build_rehydrated_connection_code(entry: &Value, username: &str, password: &str) -> String {
    let decoded = decode_token_payload(val_str(entry, "connectionCode"));
    let auth_mode = if val_str(entry, "authMode") == "account" {
        "account"
    } else {
        "guest"
    };
    let v_num = decoded
        .as_ref()
        .and_then(|d| d.get("v"))
        .and_then(|v| v.as_i64())
        .unwrap_or(1);
    let host_name = decoded
        .as_ref()
        .and_then(|d| d.get("hostName"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| val_str(entry, "sourceHostName"));
    let ip = decoded
        .as_ref()
        .and_then(|d| d.get("ip"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| val_str(entry, "sourceIp"));
    let share_name = {
        let s = val_str(entry, "shareName");
        if !s.is_empty() {
            s
        } else {
            decoded
                .as_ref()
                .and_then(|d| d.get("shareName"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
        }
    };
    let created_at = decoded
        .as_ref()
        .and_then(|d| d.get("createdAt"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            let c = val_str(entry, "createdAt");
            if !c.is_empty() {
                c.to_string()
            } else {
                now_iso_utc()
            }
        });
    let raw_scope = entry
        .get("accessScope")
        .and_then(|v| v.as_str())
        .or_else(|| decoded.as_ref().and_then(|d| d.get("accessScope")).and_then(|v| v.as_str()));
    let strict_opt = entry
        .get("strictSingleUser")
        .and_then(|v| v.as_bool())
        .or_else(|| decoded.as_ref().and_then(|d| d.get("strictSingleUser")).and_then(|v| v.as_bool()));
    let access_scope = normalize_access_scope_opt(raw_scope, strict_opt);
    let strict_single = match access_scope {
        Some("single_peer") => Some(true),
        Some("multi_peer") | Some("standard") => Some(false),
        _ => strict_opt,
    };
    let intended_client_host = entry
        .get("intendedClientHost")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            decoded
                .as_ref()
                .and_then(|d| d.get("intendedClientHost"))
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
        });

    let mut map = Map::new();
    map.insert("v".into(), json!(v_num));
    map.insert("hostName".into(), json!(host_name));
    map.insert("ip".into(), json!(ip));
    map.insert("shareName".into(), json!(share_name));
    map.insert("authMode".into(), json!(auth_mode));
    if auth_mode == "account" && !username.is_empty() {
        map.insert("username".into(), json!(username));
    }
    if auth_mode == "account" && !password.is_empty() {
        map.insert("password".into(), json!(password));
    }
    map.insert("createdAt".into(), json!(created_at));
    if let Some(sc) = access_scope {
        map.insert("accessScope".into(), json!(sc));
    }
    if let Some(st) = strict_single {
        map.insert("strictSingleUser".into(), json!(st));
    }
    if let Some(ich) = intended_client_host {
        map.insert("intendedClientHost".into(), json!(ich));
    }
    encode_token_payload(&Value::Object(map))
}

#[allow(dead_code)]
#[derive(Clone, Debug)]
pub struct ClassifiedUsbError {
    pub code: String,
    pub write_protected: bool,
    pub message: String,
}

pub fn classify_usb_write_error(
    err: &std::io::Error,
    context_label: &str,
    locale: &str,
) -> ClassifiedUsbError {
    let effective_ctx = if context_label.is_empty() {
        pick_locale_text(locale, "USB 파일 쓰기", "USB file write")
    } else {
        context_label
    };
    let raw_os = err.raw_os_error();
    let kind = err.kind();
    let raw_msg = err.to_string();
    let lower_msg = raw_msg.to_ascii_lowercase();

    // Win32 19 = ERROR_WRITE_PROTECT, Unix EROFS = ReadOnlyFilesystem
    if raw_os == Some(19) || lower_msg.contains("read-only file system") || lower_msg.contains("write protect") {
        return ClassifiedUsbError {
            code: "EROFS".to_string(),
            write_protected: true,
            message: pick_locale_text(
                locale,
                "USB 또는 저장 장치가 쓰기 금지(읽기 전용) 상태입니다. USB 물리 쓰기 금지 스위치 또는 Windows 쓰기 금지(WriteProtect) 정책을 확인하세요.",
                "The USB drive or storage device is write-protected (read-only). Check the physical write-protect switch or Windows WriteProtect policy.",
            )
            .to_string(),
        };
    }

    if kind == std::io::ErrorKind::PermissionDenied || raw_os == Some(5) {
        return ClassifiedUsbError {
            code: "EACCES".to_string(),
            write_protected: true,
            message: pick_locale_text(
                locale,
                "USB 폴더 쓰기 권한이 차단되었거나 쓰기 금지(읽기 전용·보안 프로그램 차단) 상태입니다. 쓰기 금지 해제 또는 다른 폴더를 선택하세요.",
                "Write access to the USB folder is blocked or read-only (security software or policy). Remove write protection or choose another folder.",
            )
            .to_string(),
        };
    }

    if raw_os == Some(112) || raw_os == Some(28) || lower_msg.contains("no space left") {
        return ClassifiedUsbError {
            code: "ENOSPC".to_string(),
            write_protected: false,
            message: pick_locale_text(
                locale,
                "USB 저장 공간(디스크 용량)이 부족하여 안전하게 기록할 수 없습니다. 여유 공간을 확보한 뒤 다시 시도하세요.",
                "Insufficient disk space on the USB drive. Free up space and try again.",
            )
            .to_string(),
        };
    }

    if raw_os == Some(32) || raw_os == Some(33) {
        return ClassifiedUsbError {
            code: "EBUSY".to_string(),
            write_protected: false,
            message: pick_locale_text(
                locale,
                "USB 파일이 다른 프로그램이나 백신에 의해 사용 중(잠금)입니다. 잠시 후 다시 시도하세요.",
                "The USB file is locked or in use by another program or antivirus. Try again shortly.",
            )
            .to_string(),
        };
    }

    if kind == std::io::ErrorKind::NotFound || raw_os == Some(2) || raw_os == Some(3) {
        return ClassifiedUsbError {
            code: "ENOENT".to_string(),
            write_protected: false,
            message: pick_locale_text(
                locale,
                "대상 USB 폴더 경로를 찾을 수 없습니다. 장치 연결 상태를 확인하세요.",
                "Target USB folder path not found. Check the device connection.",
            )
            .to_string(),
        };
    }

    let message = if !raw_msg.is_empty() {
        if pick_locale_text(locale, "ko", "en") == "en" {
            format!("{} failed: {}", effective_ctx, raw_msg)
        } else {
            format!("{} 실패: {}", effective_ctx, raw_msg)
        }
    } else if pick_locale_text(locale, "ko", "en") == "en" {
        format!("{} failed.", effective_ctx)
    } else {
        format!("{}에 실패했습니다.", effective_ctx)
    };

    ClassifiedUsbError {
        code: "UNKNOWN".to_string(),
        write_protected: false,
        message,
    }
}

#[derive(Clone, Debug)]
pub struct WriteSafetyProbe {
    pub writable: bool,
    pub write_protected: bool,
    pub write_error: Option<String>,
}

pub fn probe_directory_write_safety(dir_path: &Path, locale: &str) -> WriteSafetyProbe {
    if dir_path.as_os_str().is_empty() {
        return WriteSafetyProbe {
            writable: false,
            write_protected: false,
            write_error: Some(
                pick_locale_text(locale, "대상 폴더 경로가 비어 있습니다.", "Target folder path is empty.")
                    .to_string(),
            ),
        };
    }

    match fs::metadata(dir_path) {
        Ok(meta) if !meta.is_dir() => {
            return WriteSafetyProbe {
                writable: false,
                write_protected: false,
                write_error: Some(
                    pick_locale_text(locale, "대상 경로가 유효한 폴더가 아닙니다.", "Target path is not a valid folder.")
                        .to_string(),
                ),
            };
        }
        Err(err) => {
            let classified = classify_usb_write_error(
                &err,
                pick_locale_text(locale, "USB 쓰기 안전 점검", "USB write safety probe"),
                locale,
            );
            return WriteSafetyProbe {
                writable: false,
                write_protected: classified.write_protected,
                write_error: Some(classified.message),
            };
        }
        Ok(_) => {}
    }

    let seq = TMP_WRITE_SEQUENCE.fetch_add(1, Ordering::Relaxed) % 1_000_000;
    let mut nonce = [0u8; 4];
    OsRng.fill_bytes(&mut nonce);
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let probe_path = dir_path.join(format!(
        ".ahbishare-write-probe-{}-{}-{}-{}.tmp",
        std::process::id(),
        ts,
        seq,
        hex::encode(nonce)
    ));

    match OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe_path)
    {
        Ok(f) => {
            drop(f);
            let _ = fs::remove_file(&probe_path);
            WriteSafetyProbe {
                writable: true,
                write_protected: false,
                write_error: None,
            }
        }
        Err(err) => {
            let _ = fs::remove_file(&probe_path);
            let classified = classify_usb_write_error(
                &err,
                pick_locale_text(locale, "USB 쓰기 안전 점검", "USB write safety probe"),
                locale,
            );
            WriteSafetyProbe {
                writable: false,
                write_protected: classified.write_protected,
                write_error: Some(classified.message),
            }
        }
    }
}

pub struct WriteResult {
    pub success: bool,
    pub write_protected: bool,
    pub error: Option<String>,
}

fn is_transient_win_lock_err(err: &std::io::Error) -> bool {
    if err.kind() == std::io::ErrorKind::PermissionDenied {
        return true;
    }
    matches!(err.raw_os_error(), Some(5) | Some(32) | Some(33))
}

fn write_buffer_fsync_new(path: &Path, buf: &[u8]) -> std::io::Result<()> {
    let mut f = OpenOptions::new().write(true).create_new(true).open(path)?;
    f.write_all(buf)?;
    f.sync_all()?;
    Ok(())
}

fn read_utf8_with_retry_sync(file_path: &Path) -> std::io::Result<String> {
    let delays = [0u64, 12, 28];
    let mut last_err = None;
    for delay in delays {
        if delay > 0 {
            std::thread::sleep(Duration::from_millis(delay));
        }
        match fs::read_to_string(file_path) {
            Ok(s) => return Ok(s.trim_start_matches('\u{FEFF}').to_string()),
            Err(err) => {
                let transient = is_transient_win_lock_err(&err);
                last_err = Some(err);
                if !transient {
                    break;
                }
            }
        }
    }
    Err(last_err.unwrap_or_else(|| std::io::Error::new(std::io::ErrorKind::Other, "read failed")))
}

pub fn atomic_write_buffer(file_path: &Path, buf: &[u8], locale: &str) -> WriteResult {
    let dir = match file_path.parent() {
        Some(p) => p,
        None => {
            return WriteResult {
                success: false,
                write_protected: false,
                error: Some("Missing parent directory".to_string()),
            }
        }
    };
    let base_name = file_path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let seq = TMP_WRITE_SEQUENCE.fetch_add(1, Ordering::Relaxed) % 1_000_000;
    let mut nonce = [0u8; 4];
    OsRng.fill_bytes(&mut nonce);
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let tmp_path = dir.join(format!(
        ".{}.{}.{}.{}.{}.tmp",
        base_name,
        std::process::id(),
        ts,
        seq,
        hex::encode(nonce)
    ));

    let write_outcome: std::io::Result<()> = (|| {
        write_buffer_fsync_new(&tmp_path, buf)?;
        let delays = [0u64, 8, 16, 28];
        let mut renamed = false;
        let mut last_err = None;
        for delay in delays {
            if delay > 0 {
                std::thread::sleep(Duration::from_millis(delay));
            }
            match fs::rename(&tmp_path, file_path) {
                Ok(()) => {
                    renamed = true;
                    break;
                }
                Err(err) => {
                    let transient = is_transient_win_lock_err(&err);
                    last_err = Some(err);
                    if !transient {
                        break;
                    }
                }
            }
        }
        if !renamed {
            return Err(last_err.unwrap_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::Other, "atomic rename failed")
            }));
        }
        let meta = fs::metadata(file_path)?;
        if meta.len() != buf.len() as u64 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!("File size verification mismatch ({} !== {})", meta.len(), buf.len()),
            ));
        }
        Ok(())
    })();

    let _ = fs::remove_file(&tmp_path);

    match write_outcome {
        Ok(()) => WriteResult {
            success: true,
            write_protected: false,
            error: None,
        },
        Err(err) => {
            let classified = classify_usb_write_error(
                &err,
                pick_locale_text(locale, "USB 파일 쓰기", "USB file write"),
                locale,
            );
            WriteResult {
                success: false,
                write_protected: classified.write_protected,
                error: Some(classified.message),
            }
        }
    }
}

pub fn atomic_write_json(file_path: &Path, payload: &Value, locale: &str) -> WriteResult {
    match serde_json::to_string_pretty(payload) {
        Ok(content) => atomic_write_buffer(file_path, content.as_bytes(), locale),
        Err(err) => WriteResult {
            success: false,
            write_protected: false,
            error: Some(err.to_string()),
        },
    }
}

fn with_file_lock_sync<F>(lock_path: &Path, locale: &str, f: F) -> Value
where
    F: FnOnce() -> Value,
{
    let max_wait = Duration::from_millis(400);
    let retry_delay = Duration::from_millis(10);
    let stale_threshold = Duration::from_secs(10);
    let start = std::time::Instant::now();
    let mut stale_cleared = false;
    let mut lock_held = false;

    loop {
        match OpenOptions::new().write(true).create_new(true).open(lock_path) {
            Ok(mut lf) => {
                let ts = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis();
                let _ = write!(lf, "{}:{}", std::process::id(), ts);
                lock_held = true;
                break;
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
                if !stale_cleared {
                    if let Ok(meta) = fs::metadata(lock_path) {
                        if let Ok(modified) = meta.modified() {
                            if SystemTime::now()
                                .duration_since(modified)
                                .unwrap_or_default()
                                > stale_threshold
                            {
                                let _ = fs::remove_file(lock_path);
                                stale_cleared = true;
                                continue;
                            }
                        }
                    }
                }
                if start.elapsed() >= max_wait {
                    return json!({
                        "success": false,
                        "error": pick_locale_text(
                            locale,
                            "다른 저장 작업이 진행 중입니다. 잠시 후 다시 시도하세요.",
                            "Another save operation is in progress. Please try again shortly."
                        )
                    });
                }
                std::thread::sleep(retry_delay);
            }
            Err(_) => {
                // Directory read-only / inaccessible: run closure without lock so error reporting runs
                break;
            }
        }
    }

    let result = f();
    if lock_held {
        let _ = fs::remove_file(lock_path);
    }
    result
}

#[derive(Clone, Debug)]
pub struct ResolvedPortableLocation {
    pub mode: String,
    pub directory: PathBuf,
    pub file_path: PathBuf,
    pub writable: bool,
    pub write_protected: bool,
    pub write_error: Option<String>,
}

impl ResolvedPortableLocation {
    pub fn to_status_json(&self, has_existing_file: bool, last_synced_at: Option<&str>) -> Value {
        let mut map = Map::new();
        map.insert("supported".into(), json!(true));
        map.insert("mode".into(), json!(self.mode));
        map.insert("directory".into(), json!(self.directory.to_string_lossy().to_string()));
        map.insert("fileName".into(), json!(PORTABLE_FILE_NAME));
        map.insert("filePath".into(), json!(self.file_path.to_string_lossy().to_string()));
        map.insert("writable".into(), json!(self.writable));
        map.insert("writeProtected".into(), json!(self.write_protected));
        map.insert("hasExistingFile".into(), json!(has_existing_file));
        if let Some(ref err) = self.write_error {
            map.insert("writeError".into(), json!(err));
        }
        if let Some(synced) = last_synced_at {
            if !synced.is_empty() {
                map.insert("lastSyncedAt".into(), json!(synced));
            }
        }
        Value::Object(map)
    }
}

pub fn resolve_portable_location(locale: &str) -> ResolvedPortableLocation {
    let (mode, directory) = if let Ok(env_dir) = std::env::var("PORTABLE_EXECUTABLE_DIR") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            ("portable-exe".to_string(), PathBuf::from(trimmed))
        } else {
            resolve_exe_or_dev_dir()
        }
    } else {
        resolve_exe_or_dev_dir()
    };

    let file_path = directory.join(PORTABLE_FILE_NAME);
    let probe = probe_directory_write_safety(&directory, locale);

    ResolvedPortableLocation {
        mode,
        directory,
        file_path,
        writable: probe.writable,
        write_protected: probe.write_protected,
        write_error: probe.write_error,
    }
}

fn resolve_exe_or_dev_dir() -> (String, PathBuf) {
    if !cfg!(debug_assertions) {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(parent) = exe.parent() {
                let mode = if is_installed_setup_mode() {
                    "packaged-exe"
                } else {
                    "portable-exe"
                };
                return (mode.to_string(), parent.to_path_buf());
            }
        }
    }
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    ("dev-fs".to_string(), cwd)
}

fn empty_document() -> Value {
    json!({
        "schemaVersion": 1,
        "updatedAt": "",
        "shares": []
    })
}

pub fn strip_sensitive_credential_text(raw_text: &str, max_length: usize) -> String {
    if raw_text.is_empty() {
        return String::new();
    }
    let cleaned_ctrl: String = raw_text
        .chars()
        .map(|c| {
            let code = c as u32;
            if (code <= 0x08) || code == 0x0B || code == 0x0C || (0x0E..=0x1F).contains(&code) || code == 0x7F {
                ' '
            } else {
                c
            }
        })
        .collect();

    static RE_ABSHARE: OnceLock<Regex> = OnceLock::new();
    static RE_CMDKEY: OnceLock<Regex> = OnceLock::new();
    static RE_PASS_ARG: OnceLock<Regex> = OnceLock::new();
    static RE_USER_ARG: OnceLock<Regex> = OnceLock::new();
    static RE_SECURE_STR: OnceLock<Regex> = OnceLock::new();
    static RE_KV_PASS: OnceLock<Regex> = OnceLock::new();
    static RE_WHITESPACE: OnceLock<Regex> = OnceLock::new();

    let re_abshare = RE_ABSHARE.get_or_init(|| Regex::new(r"(?i)ABSHARE://[A-Za-z0-9+/=_-]+").unwrap());
    let re_cmdkey = RE_CMDKEY.get_or_init(|| Regex::new(r"(?i)(cmdkey(?:\.exe)?\s+/add:\S+\s+/user:\S+\s+/pass:)\S+").unwrap());
    let re_pass_arg = RE_PASS_ARG.get_or_init(|| Regex::new(r"(?i)(/pass(?:word)?\s*:\s*)\S+").unwrap());
    let re_user_arg = RE_USER_ARG.get_or_init(|| Regex::new(r#"(?i)(/user(?:name)?\s*:\s*\S+\s+)([^\s/"']+|"[^"]*"|'[^']*')"#).unwrap());
    let re_secure_str = RE_SECURE_STR.get_or_init(|| Regex::new(r#"(?i)(ConvertTo-SecureString\s+(?:-String\s+)?)(?:'[^']*'|"[^"]*")"#.trim()).unwrap());
    let re_kv_pass = RE_KV_PASS.get_or_init(|| Regex::new(r#"(?i)\b(password|passwd|pwd|pw|암호|비밀번호)\s*([:=])\s*(?:'[^']*'|"[^"]*"|[^\s,;'"|\)]+)"#).unwrap());
    let re_ws = RE_WHITESPACE.get_or_init(|| Regex::new(r"\s+").unwrap());

    let s = re_abshare.replace_all(&cleaned_ctrl, "ABSHARE://[REDACTED]");
    let s = re_cmdkey.replace_all(&s, "${1}[REDACTED]");
    let s = re_pass_arg.replace_all(&s, "${1}[REDACTED]");
    let s = re_user_arg.replace_all(&s, "${1}[REDACTED]");
    let s = re_secure_str.replace_all(&s, "${1}'[REDACTED]'");
    let s = re_kv_pass.replace_all(&s, |caps: &regex::Captures| {
        let full = caps.get(0).map(|m| m.as_str()).unwrap_or("");
        if full.contains("[REDACTED]") {
            full.to_string()
        } else {
            format!("{}{}[REDACTED]", &caps[1], &caps[2])
        }
    });
    let s = re_ws.replace_all(&s, " ").trim().to_string();

    if max_length > 0 && s.chars().count() > max_length {
        let cut: String = s.chars().take(max_length.saturating_sub(3)).collect();
        format!("{}...", cut.trim_end())
    } else {
        s
    }
}

fn sanitize_host_policy_snapshot(snap: &Value, locale: &str) -> Option<Value> {
    let obj = snap.as_object()?;
    let host_name = obj.get("hostName").and_then(|v| v.as_str()).unwrap_or("");
    if host_name.is_empty() {
        return None;
    }

    let mut out = Map::new();
    out.insert("hostName".into(), json!(host_name));
    out.insert(
        "osProductName".into(),
        json!(obj
            .get("osProductName")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("Windows")),
    );
    out.insert(
        "osDisplayVersion".into(),
        json!(obj.get("osDisplayVersion").and_then(|v| v.as_str()).unwrap_or("")),
    );
    out.insert(
        "osBuild".into(),
        json!(obj.get("osBuild").and_then(|v| v.as_i64()).unwrap_or(26100)),
    );
    out.insert(
        "osEra".into(),
        json!(obj
            .get("osEra")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("win11_24h2")),
    );
    out.insert(
        "networkProfile".into(),
        json!(obj
            .get("networkProfile")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("Unknown")),
    );
    for bkey in [
        "smbServerSigningRequired",
        "allowInsecureGuestAuth",
        "rpcAuthnLevelPrivacyDisabled",
        "rpcUseNamedPipeProtocol",
        "pointAndPrintRelaxed",
    ] {
        out.insert(
            bkey.into(),
            json!(obj.get(bkey).and_then(|v| v.as_bool()).unwrap_or(false)),
        );
    }
    let captured_at = obj
        .get("capturedAt")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(now_iso_utc);
    out.insert("capturedAt".into(), json!(captured_at.clone()));

    if let Some(ip) = obj.get("sourceIp").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
        out.insert("sourceIp".into(), json!(ip));
    }
    if let Some(v) = obj.get("lmCompatibilityLevel") {
        if v.is_null() || v.is_number() {
            out.insert("lmCompatibilityLevel".into(), v.clone());
        }
    }
    for opt_bool in [
        "localAccountTokenFilterEnabled",
        "guestNetworkLogonDenied",
        "limitBlankPasswordUse",
        "restrictNullSessAccess",
        "restrictAnonymous",
        "guestAccountEnabled",
        "firewall445Allowed",
        "forceGuest",
    ] {
        if let Some(b) = obj.get(opt_bool).and_then(|v| v.as_bool()) {
            out.insert(opt_bool.into(), json!(b));
        }
    }
    if let Some(v) = obj.get("minimumPasswordLength") {
        if v.is_null() || v.is_number() {
            out.insert("minimumPasswordLength".into(), v.clone());
        }
    }
    if let Some(sid) = obj
        .get("machineSidPrefix")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
    {
        out.insert("machineSidPrefix".into(), json!(sid));
    }
    if let Some(v) = obj.get("kirOverride1517186191") {
        if v.is_null() || v.is_number() {
            out.insert("kirOverride1517186191".into(), v.clone());
        }
    }

    if let Some(raw_snap) = obj.get("rawRegistrySnapshot").and_then(|v| v.as_object()) {
        if let Some(entries_obj) = raw_snap.get("entries").and_then(|v| v.as_object()) {
            let mut clean_entries = Map::new();
            for (policy_id, arr_val) in entries_obj {
                let Some(arr) = arr_val.as_array() else {
                    continue;
                };
                let mut clean_items = Vec::new();
                for item in arr {
                    let Some(io) = item.as_object() else {
                        continue;
                    };
                    let reg_path = io.get("registryPath").and_then(|v| v.as_str()).unwrap_or("");
                    let val_name = io.get("valueName").and_then(|v| v.as_str()).unwrap_or("");
                    if reg_path.is_empty() || val_name.is_empty() {
                        continue;
                    }
                    let raw_v = match io.get("rawValue") {
                        Some(v) if v.is_null() || v.is_number() || v.is_boolean() || v.is_string() => {
                            v.clone()
                        }
                        _ => Value::Null,
                    };
                    clean_items.push(json!({
                        "policyId": io.get("policyId").and_then(|v| v.as_str()).unwrap_or(policy_id),
                        "registryPath": reg_path,
                        "valueName": val_name,
                        "valueType": io.get("valueType").and_then(|v| v.as_str()).unwrap_or("REG_DWORD"),
                        "rawValue": raw_v,
                        "displayValue": io.get("displayValue").and_then(|v| v.as_str()).unwrap_or(""),
                        "expectedDefaultDisplay": io.get("expectedDefaultDisplay").and_then(|v| v.as_str()).unwrap_or(""),
                    }));
                    if clean_items.len() >= 8 {
                        break;
                    }
                }
                clean_entries.insert(policy_id.clone(), Value::Array(clean_items));
            }
            let mut snap_out = Map::new();
            snap_out.insert(
                "hostName".into(),
                json!(raw_snap
                    .get("hostName")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(host_name)),
            );
            if let Some(tip) = raw_snap.get("targetIp").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                snap_out.insert("targetIp".into(), json!(tip));
            }
            snap_out.insert(
                "sourceType".into(),
                json!(raw_snap
                    .get("sourceType")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("usb_live_capture")),
            );
            snap_out.insert(
                "sourceLabel".into(),
                json!(raw_snap
                    .get("sourceLabel")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| pick_locale_text(
                        locale,
                        "USB 호스트 실측 레지스트리",
                        "USB Host Live Registry"
                    ))),
            );
            snap_out.insert(
                "fetchedAt".into(),
                json!(raw_snap
                    .get("fetchedAt")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&captured_at)),
            );
            if let Some(rn) = raw_snap
                .get("remoteRpcNote")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            {
                snap_out.insert("remoteRpcNote".into(), json!(rn));
            }
            snap_out.insert("entries".into(), Value::Object(clean_entries));
            out.insert("rawRegistrySnapshot".into(), Value::Object(snap_out));
        }
    }

    Some(Value::Object(out))
}

fn sanitize_host_policies_map(raw_map: Option<&Value>, locale: &str) -> Option<Value> {
    let obj = raw_map?.as_object()?;
    let mut out = Map::new();
    for (k, v) in obj {
        if let Some(clean) = sanitize_host_policy_snapshot(v, locale) {
            let key = if k.is_empty() {
                val_str(&clean, "hostName").to_string()
            } else {
                k.clone()
            };
            out.insert(key, clean);
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(Value::Object(out))
    }
}

fn sanitize_pending_host_actions_map(raw_map: Option<&Value>) -> Option<Value> {
    let obj = raw_map?.as_object()?;
    let mut out = Map::new();
    for (k, task) in obj {
        let Some(to) = task.as_object() else { continue };
        let target_host = to
            .get("targetHostName")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .unwrap_or("");
        if target_host.is_empty() {
            continue;
        }
        let modes: Vec<Value> = to
            .get("modes")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|m| m.as_str().map(|s| s.trim()).filter(|s| !s.is_empty()))
                    .map(|s| json!(s))
                    .collect()
            })
            .unwrap_or_default();
        let include_guest_unlock = to
            .get("includeGuestUnlock")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if modes.is_empty() && !include_guest_unlock {
            continue;
        }
        let mut clean = Map::new();
        clean.insert(
            "taskId".into(),
            json!(to
                .get("taskId")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("task-{}", Utc::now().timestamp_millis()))),
        );
        clean.insert("targetHostName".into(), json!(target_host));
        if let Some(tip) = to.get("targetIp").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()) {
            clean.insert("targetIp".into(), json!(tip));
        }
        clean.insert(
            "requestedByHostName".into(),
            json!(to
                .get("requestedByHostName")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("CLIENT-PC")),
        );
        if let Some(rip) = to
            .get("requestedByIp")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
        {
            clean.insert("requestedByIp".into(), json!(rip));
        }
        clean.insert("modes".into(), Value::Array(modes));
        clean.insert("includeGuestUnlock".into(), json!(include_guest_unlock));
        let conflict_labels: Vec<Value> = to
            .get("conflictLabels")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|l| l.as_str().map(|s| s.trim()).filter(|s| !s.is_empty()))
                    .map(|s| json!(s))
                    .collect()
            })
            .unwrap_or_default();
        clean.insert("conflictLabels".into(), Value::Array(conflict_labels));
        if let Some(note) = to.get("note").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()) {
            clean.insert("note".into(), json!(note));
        }
        clean.insert(
            "createdAt".into(),
            json!(to
                .get("createdAt")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(now_iso_utc)),
        );
        let key = if k.is_empty() {
            target_host.to_string()
        } else {
            k.clone()
        };
        out.insert(key, Value::Object(clean));
    }
    if out.is_empty() {
        None
    } else {
        Some(Value::Object(out))
    }
}

fn sanitize_troubleshoot_wizard_steps(raw_steps: Option<&Value>, default_side: &str) -> Vec<Value> {
    let Some(arr) = raw_steps.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut clean = Vec::new();
    for (idx, item) in arr.iter().enumerate() {
        if clean.len() >= 16 {
            break;
        }
        let Some(so) = item.as_object() else { continue };
        let title = so.get("title").and_then(|v| v.as_str()).unwrap_or("");
        if title.is_empty() {
            continue;
        }
        let side = match so.get("side").and_then(|v| v.as_str()) {
            Some("host") => "host",
            Some("client") => "client",
            _ => default_side,
        };
        let status = match so.get("status").and_then(|v| v.as_str()) {
            Some(s @ ("pending" | "completed" | "skipped" | "failed")) => s,
            _ => "pending",
        };
        let cmd_preview = so
            .get("commandPreview")
            .and_then(|v| v.as_str())
            .map(|s| strip_sensitive_credential_text(s, 600))
            .unwrap_or_default();
        let last_msg = so
            .get("lastMessage")
            .and_then(|v| v.as_str())
            .map(|s| strip_sensitive_credential_text(s, 320))
            .unwrap_or_default();

        let mut step = Map::new();
        step.insert(
            "stepId".into(),
            json!(so
                .get("stepId")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("{}-step-{}", side, idx + 1))),
        );
        step.insert("side".into(), json!(side));
        let order = so
            .get("order")
            .and_then(|v| v.as_i64())
            .filter(|&n| n > 0)
            .unwrap_or((clean.len() + 1) as i64);
        step.insert("order".into(), json!(order));
        step.insert(
            "title".into(),
            json!(title.chars().take(160).collect::<String>()),
        );
        step.insert(
            "description".into(),
            json!(strip_sensitive_credential_text(
                so.get("description").and_then(|v| v.as_str()).unwrap_or(""),
                420
            )),
        );
        if !cmd_preview.is_empty() {
            step.insert("commandPreview".into(), json!(cmd_preview));
        }
        step.insert(
            "executor".into(),
            json!(so
                .get("executor")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or("manual_check")),
        );
        if let Some(pm) = so.get("patchMode").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            step.insert("patchMode".into(), json!(pm));
        }
        step.insert("status".into(), json!(status));
        if let Some(la) = so
            .get("lastAttemptAt")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            step.insert("lastAttemptAt".into(), json!(la));
        }
        if !last_msg.is_empty() {
            step.insert("lastMessage".into(), json!(last_msg));
        }
        clean.push(Value::Object(step));
    }
    clean
}

fn sanitize_troubleshoot_tickets(raw_list: Option<&Value>, locale: &str) -> Option<Value> {
    let arr = raw_list?.as_array()?;
    let mut out = Vec::new();
    let mut seen_ids = HashSet::new();
    for item in arr {
        let Some(to) = item.as_object() else { continue };
        let ticket_id = to
            .get("ticketId")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .unwrap_or("");
        if ticket_id.is_empty() || !seen_ids.insert(ticket_id.to_string()) {
            continue;
        }
        let origin_role = if to.get("originRole").and_then(|v| v.as_str()) == Some("host") {
            "host"
        } else {
            "client"
        };
        let auth_mode = if to.get("authMode").and_then(|v| v.as_str()) == Some("account") {
            "account"
        } else {
            "guest"
        };
        let recommended_side = match to.get("recommendedSide").and_then(|v| v.as_str()) {
            Some(s @ ("host" | "client" | "both")) => s,
            _ => "both",
        };
        let status = match to.get("status").and_then(|v| v.as_str()) {
            Some(s @ ("open" | "host_fixed" | "client_fixed" | "resolved")) => s,
            _ => "open",
        };
        let now_iso = now_iso_utc();
        let mut ticket = Map::new();
        ticket.insert("ticketId".into(), json!(ticket_id));
        ticket.insert("schemaVersion".into(), json!(1));
        ticket.insert("originRole".into(), json!(origin_role));
        ticket.insert(
            "originHostName".into(),
            json!(to.get("originHostName").and_then(|v| v.as_str()).unwrap_or("").trim()),
        );
        ticket.insert(
            "originIp".into(),
            json!(to.get("originIp").and_then(|v| v.as_str()).unwrap_or("").trim()),
        );
        ticket.insert(
            "targetHostName".into(),
            json!(to.get("targetHostName").and_then(|v| v.as_str()).unwrap_or("").trim()),
        );
        ticket.insert(
            "targetIp".into(),
            json!(to.get("targetIp").and_then(|v| v.as_str()).unwrap_or("").trim()),
        );
        ticket.insert(
            "shareName".into(),
            json!(to
                .get("shareName")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("AhBiShared")),
        );
        if let Some(fp) = to.get("folderPath").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()) {
            ticket.insert("folderPath".into(), json!(fp));
        }
        if let Some(dl) = to.get("driveLetter").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()) {
            ticket.insert("driveLetter".into(), json!(dl));
        }
        ticket.insert("authMode".into(), json!(auth_mode));
        if let Some(il) = to.get("isLegacyOs").and_then(|v| v.as_bool()) {
            ticket.insert("isLegacyOs".into(), json!(il));
        }
        ticket.insert(
            "errorCode".into(),
            json!(to
                .get("errorCode")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("Mount Diagnostic")
                .chars()
                .take(64)
                .collect::<String>()),
        );
        ticket.insert(
            "errorTitle".into(),
            json!(strip_sensitive_credential_text(
                to.get("errorTitle")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| pick_locale_text(locale, "연결/공유 오류", "Connection/Share Error")),
                180
            )),
        );
        ticket.insert(
            "rawErrorSummary".into(),
            json!(strip_sensitive_credential_text(
                to.get("rawErrorSummary").and_then(|v| v.as_str()).unwrap_or(""),
                500
            )),
        );
        ticket.insert("recommendedSide".into(), json!(recommended_side));
        ticket.insert(
            "hostSteps".into(),
            Value::Array(sanitize_troubleshoot_wizard_steps(to.get("hostSteps"), "host")),
        );
        ticket.insert(
            "clientSteps".into(),
            Value::Array(sanitize_troubleshoot_wizard_steps(to.get("clientSteps"), "client")),
        );
        ticket.insert("status".into(), json!(status));
        let created_at = to
            .get("createdAt")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(&now_iso)
            .to_string();
        let updated_at = to
            .get("updatedAt")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(&created_at)
            .to_string();
        ticket.insert("createdAt".into(), json!(created_at));
        ticket.insert("updatedAt".into(), json!(updated_at));
        if let Some(ra) = to.get("resolvedAt").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            ticket.insert("resolvedAt".into(), json!(ra));
        }
        if let Some(rb) = to
            .get("resolvedByHostName")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
        {
            ticket.insert("resolvedByHostName".into(), json!(rb));
        }

        out.push(Value::Object(ticket));
        if out.len() >= 30 {
            break;
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(Value::Array(out))
    }
}

struct ShareIsolationContext<'a> {
    source_host: &'a str,
    source_ip: &'a str,
    share_name: &'a str,
    created_at: &'a str,
    auth_mode: &'a str,
    access_scope: Option<&'static str>,
    strict_single_user: Option<bool>,
    intended_client_host: &'a str,
}

fn prepare_allowed_peers_for_disk(
    raw_peers: Option<&Value>,
    ctx: &ShareIsolationContext<'_>,
) -> Option<Value> {
    if ctx.auth_mode != "account" {
        return None;
    }
    let arr = raw_peers?.as_array()?;
    if arr.is_empty() {
        return None;
    }
    let mut out = Vec::new();
    for (idx, p) in arr.iter().enumerate() {
        let Some(p_obj) = p.as_object() else { continue };
        let p_code_raw = p_obj.get("connectionCode").and_then(|v| v.as_str()).unwrap_or("");
        let p_decoded = decode_token_payload(p_code_raw);
        let p_user = p_obj
            .get("username")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                p_decoded
                    .as_ref()
                    .and_then(|d| d.get("username"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim())
            })
            .unwrap_or("");
        if p_user.is_empty() {
            continue;
        }
        let p_pass = p_obj
            .get("password")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                p_decoded
                    .as_ref()
                    .and_then(|d| d.get("password"))
                    .and_then(|v| v.as_str())
            })
            .unwrap_or("");
        let p_enc = resolve_encrypted_credentials_for_disk(
            ctx.auth_mode,
            p_user,
            p_pass,
            p_obj.get("encryptedCredentials"),
        );
        let p_intended = p_obj
            .get("intendedClientHost")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                p_decoded
                    .as_ref()
                    .and_then(|d| d.get("intendedClientHost"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim())
            })
            .unwrap_or("");
        let has_endpoint =
            !p_code_raw.is_empty() || !ctx.source_host.is_empty() || !ctx.source_ip.is_empty();
        let mut peer_map = Map::new();
        peer_map.insert(
            "id".into(),
            json!(p_obj
                .get("id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("peer-{}", idx + 1))),
        );
        peer_map.insert("username".into(), json!(p_user));
        peer_map.insert(
            "permission".into(),
            json!(if p_obj.get("permission").and_then(|v| v.as_str()) == Some("read") {
                "read"
            } else {
                "full"
            }),
        );
        if !p_intended.is_empty() {
            peer_map.insert("intendedClientHost".into(), json!(p_intended));
        }
        if let Some(ca) = p_obj.get("createdAt").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            peer_map.insert("createdAt".into(), json!(ca));
        }
        if let Some(enc) = p_enc {
            peer_map.insert("encryptedCredentials".into(), enc);
        }
        if has_endpoint {
            let mut code_ctx = Map::new();
            code_ctx.insert("sourceHostName".into(), json!(ctx.source_host));
            code_ctx.insert("sourceIp".into(), json!(ctx.source_ip));
            code_ctx.insert("shareName".into(), json!(ctx.share_name));
            code_ctx.insert("createdAt".into(), json!(ctx.created_at));
            code_ctx.insert("authMode".into(), json!(ctx.auth_mode));
            if let Some(sc) = ctx.access_scope {
                code_ctx.insert("accessScope".into(), json!(sc));
            }
            if let Some(st) = ctx.strict_single_user {
                code_ctx.insert("strictSingleUser".into(), json!(st));
            }
            let effective_intended = if !p_intended.is_empty() {
                p_intended
            } else {
                ctx.intended_client_host
            };
            if !effective_intended.is_empty() {
                code_ctx.insert("intendedClientHost".into(), json!(effective_intended));
            }
            if !p_code_raw.is_empty() {
                code_ctx.insert("connectionCode".into(), json!(p_code_raw));
            }
            peer_map.insert(
                "connectionCode".into(),
                json!(build_sanitized_connection_code(
                    &Value::Object(code_ctx),
                    p_user,
                    ctx.auth_mode
                )),
            );
        }
        out.push(Value::Object(peer_map));
    }
    if out.is_empty() {
        None
    } else {
        Some(Value::Array(out))
    }
}

fn hydrate_allowed_peers(
    raw_peers: Option<&Value>,
    ctx: &ShareIsolationContext<'_>,
) -> Option<Value> {
    if ctx.auth_mode != "account" {
        return None;
    }
    let arr = raw_peers?.as_array()?;
    if arr.is_empty() {
        return None;
    }
    let mut out = Vec::new();
    for (idx, raw) in arr.iter().enumerate() {
        let Some(p_obj) = raw.as_object() else { continue };
        let mut p_user = p_obj
            .get("username")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .unwrap_or("")
            .to_string();
        let mut p_pass = String::new();
        let mut p_dec_failed = false;

        if ctx.auth_mode == "account" {
            if let Some(enc) = p_obj.get("encryptedCredentials") {
                let (ok, dec_u, dec_p) = decrypt_credentials(enc);
                if ok {
                    if p_user.is_empty() {
                        p_user = dec_u;
                    }
                    p_pass = dec_p;
                } else {
                    p_dec_failed = true;
                }
            } else if let Some(raw_p) = p_obj.get("password").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                p_pass = raw_p.to_string();
            }
        }

        let p_intended = p_obj
            .get("intendedClientHost")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("");
        let p_code_raw = p_obj.get("connectionCode").and_then(|v| v.as_str()).unwrap_or("");
        let has_endpoint =
            !p_code_raw.is_empty() || !ctx.source_host.is_empty() || !ctx.source_ip.is_empty();

        let mut peer_map = Map::new();
        peer_map.insert(
            "id".into(),
            json!(p_obj
                .get("id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("peer-{}", idx + 1))),
        );
        peer_map.insert("username".into(), json!(p_user));
        if !p_pass.is_empty() {
            peer_map.insert("password".into(), json!(p_pass));
        }
        peer_map.insert(
            "permission".into(),
            json!(if p_obj.get("permission").and_then(|v| v.as_str()) == Some("read") {
                "read"
            } else {
                "full"
            }),
        );
        if !p_intended.is_empty() {
            peer_map.insert("intendedClientHost".into(), json!(p_intended));
        }
        if let Some(ca) = p_obj.get("createdAt").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            peer_map.insert("createdAt".into(), json!(ca));
        }
        if let Some(enc) = p_obj.get("encryptedCredentials").filter(|v| !v.is_null()) {
            peer_map.insert("encryptedCredentials".into(), enc.clone());
        }
        if has_endpoint {
            let mut code_ctx = Map::new();
            code_ctx.insert("sourceHostName".into(), json!(ctx.source_host));
            code_ctx.insert("sourceIp".into(), json!(ctx.source_ip));
            code_ctx.insert("shareName".into(), json!(ctx.share_name));
            code_ctx.insert("createdAt".into(), json!(ctx.created_at));
            code_ctx.insert("authMode".into(), json!(ctx.auth_mode));
            if let Some(sc) = ctx.access_scope {
                code_ctx.insert("accessScope".into(), json!(sc));
            }
            if let Some(st) = ctx.strict_single_user {
                code_ctx.insert("strictSingleUser".into(), json!(st));
            }
            let effective_intended = if !p_intended.is_empty() {
                p_intended
            } else {
                ctx.intended_client_host
            };
            if !effective_intended.is_empty() {
                code_ctx.insert("intendedClientHost".into(), json!(effective_intended));
            }
            if !p_code_raw.is_empty() {
                code_ctx.insert("connectionCode".into(), json!(p_code_raw));
            }
            peer_map.insert(
                "connectionCode".into(),
                json!(build_rehydrated_connection_code(
                    &Value::Object(code_ctx),
                    &p_user,
                    &p_pass
                )),
            );
        }
        if p_dec_failed {
            peer_map.insert("decryptionFailed".into(), json!(true));
        }
        out.push(Value::Object(peer_map));
    }
    if out.is_empty() {
        None
    } else {
        Some(Value::Array(out))
    }
}

pub fn prepare_disk_document(doc: &Value, locale: &str) -> Value {
    let now_iso = now_iso_utc();
    let mut serialized_shares = Vec::new();
    if let Some(input_shares) = doc.get("shares").and_then(|v| v.as_array()) {
        for item in input_shares {
            let share_name = val_str(item, "shareName");
            if share_name.is_empty() {
                continue;
            }
            let auth_mode = if val_str(item, "authMode") == "account" {
                "account"
            } else {
                "guest"
            };
            let decoded = decode_token_payload(val_str(item, "connectionCode"));
            let plain_username = {
                let u = val_str(item, "username");
                if !u.is_empty() {
                    u.to_string()
                } else {
                    decoded
                        .as_ref()
                        .and_then(|d| d.get("username"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string()
                }
            };
            let plain_password = {
                let p = val_str(item, "password");
                let rp = val_str(item, "restoredPassword");
                if !p.is_empty() {
                    p.to_string()
                } else if !rp.is_empty() {
                    rp.to_string()
                } else {
                    decoded
                        .as_ref()
                        .and_then(|d| d.get("password"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string()
                }
            };

            let enc_creds = resolve_encrypted_credentials_for_disk(
                auth_mode,
                &plain_username,
                &plain_password,
                item.get("encryptedCredentials"),
            );

            let source_host = {
                let s = val_str(item, "sourceHostName");
                if !s.is_empty() {
                    s.to_string()
                } else {
                    decoded
                        .as_ref()
                        .and_then(|d| d.get("hostName"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string()
                }
            };
            let source_ip = {
                let s = val_str(item, "sourceIp");
                if !s.is_empty() {
                    s.to_string()
                } else {
                    decoded
                        .as_ref()
                        .and_then(|d| d.get("ip"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string()
                }
            };

            let raw_scope = if auth_mode == "account" {
                item.get("accessScope")
                    .and_then(|v| v.as_str())
                    .or_else(|| decoded.as_ref().and_then(|d| d.get("accessScope")).and_then(|v| v.as_str()))
            } else {
                None
            };
            let strict_opt = if auth_mode == "account" {
                item.get("strictSingleUser")
                    .and_then(|v| v.as_bool())
                    .or_else(|| decoded.as_ref().and_then(|d| d.get("strictSingleUser")).and_then(|v| v.as_bool()))
            } else {
                None
            };
            let access_scope = if auth_mode == "account" {
                normalize_access_scope_opt(raw_scope, strict_opt)
            } else {
                None
            };
            let strict_single = if auth_mode == "account" {
                match access_scope {
                    Some("single_peer") => Some(true),
                    Some("multi_peer") | Some("standard") => Some(false),
                    _ => strict_opt,
                }
            } else {
                None
            };
            let intended_client_host = if auth_mode == "account" {
                item.get("intendedClientHost")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .or_else(|| {
                        decoded
                            .as_ref()
                            .and_then(|d| d.get("intendedClientHost"))
                            .and_then(|v| v.as_str())
                            .map(|s| s.trim())
                            .filter(|s| !s.is_empty())
                    })
                    .unwrap_or("")
            } else {
                ""
            };
            let created_at_str = val_str(item, "createdAt");
            let peer_ctx = ShareIsolationContext {
                source_host: &source_host,
                source_ip: &source_ip,
                share_name,
                created_at: created_at_str,
                auth_mode,
                access_scope,
                strict_single_user: strict_single,
                intended_client_host,
            };
            let allowed_peers = prepare_allowed_peers_for_disk(item.get("allowedPeers"), &peer_ctx);

            let mut entry = Map::new();
            entry.insert("sourceHostName".into(), json!(source_host));
            entry.insert("sourceIp".into(), json!(source_ip));
            entry.insert("shareName".into(), json!(share_name));
            entry.insert("folderPath".into(), json!(val_str(item, "folderPath")));
            entry.insert("uncPath".into(), json!(val_str(item, "uncPath")));
            entry.insert("authMode".into(), json!(auth_mode));
            entry.insert(
                "permission".into(),
                json!(if val_str(item, "permission") == "read" {
                    "read"
                } else {
                    "full"
                }),
            );
            if !plain_username.is_empty() {
                entry.insert("username".into(), json!(plain_username));
            }
            if let Some(enc) = enc_creds {
                entry.insert("encryptedCredentials".into(), enc);
            }
            entry.insert("createdAt".into(), json!(created_at_str));
            let updated_at = {
                let u = val_str(item, "updatedAt");
                if !u.is_empty() { u } else { &now_iso }
            };
            entry.insert("updatedAt".into(), json!(updated_at));
            if let Some(ttl) = item.get("ttlMinutes").and_then(|v| v.as_f64()).filter(|&n| n > 0.0) {
                entry.insert("ttlMinutes".into(), json!(ttl));
            }
            let exp = val_str(item, "expiresAt");
            if !exp.is_empty() {
                entry.insert("expiresAt".into(), json!(exp));
            }
            if let Some(ar) = item.get("autoRevokeOnExpiry").and_then(|v| v.as_bool()) {
                entry.insert("autoRevokeOnExpiry".into(), json!(ar));
            }
            if let Some(sc) = access_scope {
                entry.insert("accessScope".into(), json!(sc));
            }
            if let Some(st) = strict_single {
                entry.insert("strictSingleUser".into(), json!(st));
            }
            if !intended_client_host.is_empty() {
                entry.insert("intendedClientHost".into(), json!(intended_client_host));
            }
            if let Some(ap) = allowed_peers {
                entry.insert("allowedPeers".into(), ap);
            }
            entry.insert(
                "connectionCode".into(),
                json!(build_sanitized_connection_code(item, &plain_username, auth_mode)),
            );
            serialized_shares.push(Value::Object(entry));
        }
    }

    let mut out = Map::new();
    out.insert("schemaVersion".into(), json!(1));
    let doc_updated = val_str(doc, "updatedAt");
    out.insert(
        "updatedAt".into(),
        json!(if !doc_updated.is_empty() { doc_updated } else { &now_iso }),
    );
    out.insert("shares".into(), Value::Array(serialized_shares));
    if let Some(hp) = sanitize_host_policies_map(doc.get("hostPolicies"), locale) {
        out.insert("hostPolicies".into(), hp);
    }
    if let Some(pa) = sanitize_pending_host_actions_map(doc.get("pendingHostActions")) {
        out.insert("pendingHostActions".into(), pa);
    }
    if let Some(tt) = sanitize_troubleshoot_tickets(doc.get("troubleshootTickets"), locale) {
        out.insert("troubleshootTickets".into(), tt);
    }
    if let Some(lct) = doc.get("lastClientTarget").and_then(|v| v.as_object()) {
        let th = lct.get("targetHost").and_then(|v| v.as_str()).unwrap_or("");
        let sn = lct.get("shareName").and_then(|v| v.as_str()).unwrap_or("");
        if !th.is_empty() && !sn.is_empty() {
            out.insert(
                "lastClientTarget".into(),
                json!({
                    "targetHost": th,
                    "shareName": sn,
                    "driveLetter": lct.get("driveLetter").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or("Z:"),
                    "authMode": if lct.get("authMode").and_then(|v| v.as_str()) == Some("account") { "account" } else { "guest" },
                    "updatedAt": lct.get("updatedAt").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or(&now_iso),
                }),
            );
        }
    }
    Value::Object(out)
}

pub fn hydrate_runtime_document(disk_doc: &Value, locale: &str) -> Value {
    let mut shares = Vec::new();
    let doc_updated = val_str(disk_doc, "updatedAt");
    if let Some(input_shares) = disk_doc.get("shares").and_then(|v| v.as_array()) {
        for raw in input_shares {
            let share_name = val_str(raw, "shareName");
            if share_name.is_empty() {
                continue;
            }
            let auth_mode = if val_str(raw, "authMode") == "account" {
                "account"
            } else {
                "guest"
            };
            let mut username = val_str(raw, "username").to_string();
            let mut password = String::new();
            let mut decryption_failed = false;

            if auth_mode == "account" {
                if let Some(enc) = raw.get("encryptedCredentials") {
                    let (ok, dec_u, dec_p) = decrypt_credentials(enc);
                    if ok {
                        if username.is_empty() {
                            username = dec_u;
                        }
                        password = dec_p;
                    } else {
                        decryption_failed = true;
                    }
                } else {
                    let raw_p = val_str(raw, "password");
                    if !raw_p.is_empty() {
                        password = raw_p.to_string();
                    }
                }
            }

            let source_host = val_str(raw, "sourceHostName");
            let source_ip = val_str(raw, "sourceIp");
            let created_at_str = val_str(raw, "createdAt");
            let decoded = decode_token_payload(val_str(raw, "connectionCode"));
            let raw_scope = if auth_mode == "account" {
                raw.get("accessScope")
                    .and_then(|v| v.as_str())
                    .or_else(|| decoded.as_ref().and_then(|d| d.get("accessScope")).and_then(|v| v.as_str()))
            } else {
                None
            };
            let strict_opt = if auth_mode == "account" {
                raw.get("strictSingleUser")
                    .and_then(|v| v.as_bool())
                    .or_else(|| decoded.as_ref().and_then(|d| d.get("strictSingleUser")).and_then(|v| v.as_bool()))
            } else {
                None
            };
            let access_scope = if auth_mode == "account" {
                normalize_access_scope_opt(raw_scope, strict_opt)
            } else {
                None
            };
            let strict_single = if auth_mode == "account" {
                match access_scope {
                    Some("single_peer") => Some(true),
                    Some("multi_peer") | Some("standard") => Some(false),
                    _ => strict_opt,
                }
            } else {
                None
            };
            let intended_client_host = if auth_mode == "account" {
                raw.get("intendedClientHost")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .or_else(|| {
                        decoded
                            .as_ref()
                            .and_then(|d| d.get("intendedClientHost"))
                            .and_then(|v| v.as_str())
                            .map(|s| s.trim())
                            .filter(|s| !s.is_empty())
                    })
                    .unwrap_or("")
            } else {
                ""
            };
            let peer_ctx = ShareIsolationContext {
                source_host,
                source_ip,
                share_name,
                created_at: created_at_str,
                auth_mode,
                access_scope,
                strict_single_user: strict_single,
                intended_client_host,
            };
            let allowed_peers = hydrate_allowed_peers(raw.get("allowedPeers"), &peer_ctx);

            let mut entry = Map::new();
            entry.insert("sourceHostName".into(), json!(source_host));
            entry.insert("sourceIp".into(), json!(source_ip));
            entry.insert("shareName".into(), json!(share_name));
            entry.insert("folderPath".into(), json!(val_str(raw, "folderPath")));
            entry.insert("uncPath".into(), json!(val_str(raw, "uncPath")));
            entry.insert("authMode".into(), json!(auth_mode));
            entry.insert(
                "permission".into(),
                json!(if val_str(raw, "permission") == "read" {
                    "read"
                } else {
                    "full"
                }),
            );
            if !username.is_empty() {
                entry.insert("username".into(), json!(username));
            }
            if !password.is_empty() {
                entry.insert("password".into(), json!(password));
            }
            if auth_mode == "account" {
                if let Some(enc) = raw.get("encryptedCredentials").filter(|v| !v.is_null()) {
                    entry.insert("encryptedCredentials".into(), enc.clone());
                }
            }
            entry.insert("createdAt".into(), json!(created_at_str));
            let updated_at = {
                let u = val_str(raw, "updatedAt");
                if !u.is_empty() { u } else { doc_updated }
            };
            entry.insert("updatedAt".into(), json!(updated_at));
            if let Some(ttl) = raw.get("ttlMinutes").and_then(|v| v.as_f64()).filter(|&n| n > 0.0) {
                entry.insert("ttlMinutes".into(), json!(ttl));
            }
            let exp = val_str(raw, "expiresAt");
            if !exp.is_empty() {
                entry.insert("expiresAt".into(), json!(exp));
            }
            if let Some(ar) = raw.get("autoRevokeOnExpiry").and_then(|v| v.as_bool()) {
                entry.insert("autoRevokeOnExpiry".into(), json!(ar));
            }
            if let Some(sc) = access_scope {
                entry.insert("accessScope".into(), json!(sc));
            }
            if let Some(st) = strict_single {
                entry.insert("strictSingleUser".into(), json!(st));
            }
            if !intended_client_host.is_empty() {
                entry.insert("intendedClientHost".into(), json!(intended_client_host));
            }
            if let Some(ap) = allowed_peers {
                entry.insert("allowedPeers".into(), ap);
            }
            entry.insert(
                "connectionCode".into(),
                json!(build_rehydrated_connection_code(raw, &username, &password)),
            );
            if decryption_failed {
                entry.insert("decryptionFailed".into(), json!(true));
            }
            shares.push(Value::Object(entry));
        }
    }

    let mut runtime_doc = Map::new();
    runtime_doc.insert("schemaVersion".into(), json!(1));
    runtime_doc.insert("updatedAt".into(), json!(doc_updated));
    runtime_doc.insert("shares".into(), Value::Array(shares));
    if let Some(hp) = sanitize_host_policies_map(disk_doc.get("hostPolicies"), locale) {
        runtime_doc.insert("hostPolicies".into(), hp);
    }
    if let Some(pa) = sanitize_pending_host_actions_map(disk_doc.get("pendingHostActions")) {
        runtime_doc.insert("pendingHostActions".into(), pa);
    }
    if let Some(tt) = sanitize_troubleshoot_tickets(disk_doc.get("troubleshootTickets"), locale) {
        runtime_doc.insert("troubleshootTickets".into(), tt);
    }
    if let Some(lct) = disk_doc.get("lastClientTarget").filter(|v| v.is_object()) {
        runtime_doc.insert("lastClientTarget".into(), lct.clone());
    }
    Value::Object(runtime_doc)
}

pub fn sanitize_location_id(raw_id: &str, fallback_name: &str) -> String {
    let source = if !raw_id.trim().is_empty() {
        raw_id.trim()
    } else {
        fallback_name.trim()
    };
    let hash_seed = if !fallback_name.is_empty() {
        fallback_name.to_string()
    } else if !raw_id.is_empty() {
        raw_id.to_string()
    } else {
        Utc::now().timestamp_millis().to_string()
    };
    let mut hasher = Sha1::new();
    hasher.update(hash_seed.as_bytes());
    let hash_hex = hex::encode(hasher.finalize());
    let hash8 = &hash_hex[..8];

    let mut mapped = String::new();
    let mut prev_dash = false;
    for ch in source.to_ascii_lowercase().chars() {
        let valid = ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '_' || ch == '-';
        if valid {
            mapped.push(ch);
            prev_dash = false;
        } else if !prev_dash {
            mapped.push('-');
            prev_dash = true;
        }
    }
    let trimmed = mapped.trim_matches('-');
    let candidate: String = trimmed.chars().take(40).collect();
    let had_non_ascii = source.chars().any(|c| (c as u32) > 0x7F);
    let starts_alnum = candidate
        .chars()
        .next()
        .map(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        .unwrap_or(false);

    if !had_non_ascii && !candidate.is_empty() && starts_alnum {
        candidate
    } else if !candidate.is_empty() {
        format!("{}-{}", candidate, hash8)
    } else {
        format!("loc-{}", hash8)
    }
}

fn get_location_file_name(profile_id: &str, location_name: &str) -> String {
    format!("{}{}", sanitize_location_id(profile_id, location_name), LOCATION_FILE_EXT)
}

fn resolve_safe_location_file_path(
    base_dir: &Path,
    profile_id: &str,
    location_name: &str,
) -> (PathBuf, String, PathBuf) {
    let loc_dir = base_dir.join(LOCATIONS_DIR_NAME);
    let file_name = get_location_file_name(profile_id, location_name);
    let file_path = loc_dir.join(&file_name);
    (loc_dir, file_name, file_path)
}

fn normalize_drive_letter(raw: &str) -> String {
    let base = raw.trim();
    let base = if base.is_empty() { "Z:" } else { base };
    let without_colon = base.trim_end_matches(':');
    format!("{}:", without_colon.to_ascii_uppercase())
}

fn prepare_location_client_targets_for_disk(targets: Option<&Value>) -> Vec<Value> {
    let Some(arr) = targets.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in arr {
        let th = val_str(item, "targetHost").trim();
        let sn = val_str(item, "shareName").trim();
        if th.is_empty() || sn.is_empty() {
            continue;
        }
        let auth_mode = if val_str(item, "authMode") == "account" {
            "account"
        } else {
            "guest"
        };
        let plain_username = val_str(item, "username");
        let plain_password = val_str(item, "password");
        let enc = resolve_encrypted_credentials_for_disk(
            auth_mode,
            plain_username,
            plain_password,
            item.get("encryptedCredentials"),
        );
        let mut entry = Map::new();
        entry.insert("targetHost".into(), json!(th));
        entry.insert("shareName".into(), json!(sn));
        entry.insert("driveLetter".into(), json!(normalize_drive_letter(val_str(item, "driveLetter"))));
        entry.insert("authMode".into(), json!(auth_mode));
        if !plain_username.is_empty() {
            entry.insert("username".into(), json!(plain_username));
        }
        if let Some(e) = enc {
            entry.insert("encryptedCredentials".into(), e);
        }
        let persistent = item.get("persistent").and_then(|v| v.as_bool()) != Some(false);
        entry.insert("persistent".into(), json!(persistent));
        out.push(Value::Object(entry));
    }
    out
}

fn hydrate_location_client_targets(raw_targets: Option<&Value>) -> Vec<Value> {
    let Some(arr) = raw_targets.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in arr {
        let th = val_str(item, "targetHost");
        let sn = val_str(item, "shareName");
        if th.is_empty() || sn.is_empty() {
            continue;
        }
        let auth_mode = if val_str(item, "authMode") == "account" {
            "account"
        } else {
            "guest"
        };
        let mut username = val_str(item, "username").to_string();
        let mut password = String::new();
        let mut decryption_failed = false;

        if auth_mode == "account" {
            if let Some(enc) = item.get("encryptedCredentials") {
                let (ok, dec_u, dec_p) = decrypt_credentials(enc);
                if ok {
                    if username.is_empty() {
                        username = dec_u;
                    }
                    password = dec_p;
                } else {
                    decryption_failed = true;
                }
            } else {
                let raw_p = val_str(item, "password");
                if !raw_p.is_empty() {
                    password = raw_p.to_string();
                }
            }
        }

        let mut entry = Map::new();
        entry.insert("targetHost".into(), json!(th));
        entry.insert("shareName".into(), json!(sn));
        entry.insert("driveLetter".into(), json!(normalize_drive_letter(val_str(item, "driveLetter"))));
        entry.insert("authMode".into(), json!(auth_mode));
        if !username.is_empty() {
            entry.insert("username".into(), json!(username));
        }
        if !password.is_empty() {
            entry.insert("password".into(), json!(password));
        }
        if let Some(enc) = item.get("encryptedCredentials").filter(|v| !v.is_null()) {
            entry.insert("encryptedCredentials".into(), enc.clone());
        }
        let persistent = item.get("persistent").and_then(|v| v.as_bool()) != Some(false);
        entry.insert("persistent".into(), json!(persistent));
        if decryption_failed {
            entry.insert("decryptionFailed".into(), json!(true));
        }
        out.push(Value::Object(entry));
    }
    out
}

fn prepare_location_host_preset_for_disk(preset: Option<&Value>) -> Option<Value> {
    let obj = preset?.as_object()?;
    let auth_mode = if obj.get("authMode").and_then(|v| v.as_str()) == Some("account") {
        "account"
    } else {
        "guest"
    };
    let plain_username = obj.get("username").and_then(|v| v.as_str()).unwrap_or("");
    let plain_password = obj.get("password").and_then(|v| v.as_str()).unwrap_or("");
    let enc = resolve_encrypted_credentials_for_disk(
        auth_mode,
        plain_username,
        plain_password,
        obj.get("encryptedCredentials"),
    );

    let share_name = obj
        .get("shareName")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("AhBiShared");
    let raw_scope = if auth_mode == "account" {
        obj.get("accessScope").and_then(|v| v.as_str())
    } else {
        None
    };
    let strict_opt = if auth_mode == "account" {
        obj.get("strictSingleUser").and_then(|v| v.as_bool())
    } else {
        None
    };
    let access_scope = if auth_mode == "account" {
        normalize_access_scope_opt(raw_scope, strict_opt)
    } else {
        None
    };
    let strict_single = if auth_mode == "account" {
        match access_scope {
            Some("single_peer") => Some(true),
            Some("multi_peer") | Some("standard") => Some(false),
            _ => strict_opt,
        }
    } else {
        None
    };
    let intended_client_host = if auth_mode == "account" {
        obj.get("intendedClientHost")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("")
    } else {
        ""
    };
    let peer_ctx = ShareIsolationContext {
        source_host: "",
        source_ip: "",
        share_name,
        created_at: "",
        auth_mode,
        access_scope,
        strict_single_user: strict_single,
        intended_client_host,
    };
    let allowed_peers = prepare_allowed_peers_for_disk(obj.get("allowedPeers"), &peer_ctx);

    let mut out = Map::new();
    out.insert(
        "folderPath".into(),
        json!(obj
            .get("folderPath")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(r"C:\AhBiShared")),
    );
    out.insert("shareName".into(), json!(share_name));
    out.insert("authMode".into(), json!(auth_mode));
    out.insert(
        "permission".into(),
        json!(if obj.get("permission").and_then(|v| v.as_str()) == Some("read") {
            "read"
        } else {
            "full"
        }),
    );
    out.insert("username".into(), json!(plain_username));
    if let Some(e) = enc {
        out.insert("encryptedCredentials".into(), e);
    }
    if let Some(ttl) = obj.get("ttlMinutes").and_then(|v| v.as_f64()) {
        out.insert("ttlMinutes".into(), json!(ttl));
    }
    if let Some(ar) = obj.get("autoRevokeOnExpiry").and_then(|v| v.as_bool()) {
        out.insert("autoRevokeOnExpiry".into(), json!(ar));
    }
    if let Some(sc) = access_scope {
        out.insert("accessScope".into(), json!(sc));
    }
    if let Some(st) = strict_single {
        out.insert("strictSingleUser".into(), json!(st));
    }
    if !intended_client_host.is_empty() {
        out.insert("intendedClientHost".into(), json!(intended_client_host));
    }
    if let Some(ap) = allowed_peers {
        out.insert("allowedPeers".into(), ap);
    }
    Some(Value::Object(out))
}

fn hydrate_location_host_preset(raw_preset: Option<&Value>) -> Option<Value> {
    let obj = raw_preset?.as_object()?;
    let auth_mode = if obj.get("authMode").and_then(|v| v.as_str()) == Some("account") {
        "account"
    } else {
        "guest"
    };
    let mut username = obj
        .get("username")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let mut password = String::new();
    let mut decryption_failed = false;

    if auth_mode == "account" {
        if let Some(enc) = obj.get("encryptedCredentials") {
            let (ok, dec_u, dec_p) = decrypt_credentials(enc);
            if ok {
                if username.is_empty() {
                    username = dec_u;
                }
                password = dec_p;
            } else {
                decryption_failed = true;
            }
        } else if let Some(raw_p) = obj.get("password").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            password = raw_p.to_string();
        }
    }

    let share_name = obj
        .get("shareName")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("AhBiShared");
    let raw_scope = if auth_mode == "account" {
        obj.get("accessScope").and_then(|v| v.as_str())
    } else {
        None
    };
    let strict_opt = if auth_mode == "account" {
        obj.get("strictSingleUser").and_then(|v| v.as_bool())
    } else {
        None
    };
    let access_scope = if auth_mode == "account" {
        normalize_access_scope_opt(raw_scope, strict_opt)
    } else {
        None
    };
    let strict_single = if auth_mode == "account" {
        match access_scope {
            Some("single_peer") => Some(true),
            Some("multi_peer") | Some("standard") => Some(false),
            _ => strict_opt,
        }
    } else {
        None
    };
    let intended_client_host = if auth_mode == "account" {
        obj.get("intendedClientHost")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("")
    } else {
        ""
    };
    let peer_ctx = ShareIsolationContext {
        source_host: "",
        source_ip: "",
        share_name,
        created_at: "",
        auth_mode,
        access_scope,
        strict_single_user: strict_single,
        intended_client_host,
    };
    let allowed_peers = hydrate_allowed_peers(obj.get("allowedPeers"), &peer_ctx);

    let mut out = Map::new();
    out.insert(
        "folderPath".into(),
        json!(obj
            .get("folderPath")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(r"C:\AhBiShared")),
    );
    out.insert("shareName".into(), json!(share_name));
    out.insert("authMode".into(), json!(auth_mode));
    out.insert(
        "permission".into(),
        json!(if obj.get("permission").and_then(|v| v.as_str()) == Some("read") {
            "read"
        } else {
            "full"
        }),
    );
    out.insert("username".into(), json!(username));
    out.insert("password".into(), json!(password));
    if auth_mode == "account" {
        if let Some(enc) = obj.get("encryptedCredentials").filter(|v| !v.is_null()) {
            out.insert("encryptedCredentials".into(), enc.clone());
        }
    }
    if let Some(ttl) = obj.get("ttlMinutes").and_then(|v| v.as_f64()) {
        out.insert("ttlMinutes".into(), json!(ttl));
    }
    if let Some(ar) = obj.get("autoRevokeOnExpiry").and_then(|v| v.as_bool()) {
        out.insert("autoRevokeOnExpiry".into(), json!(ar));
    }
    if let Some(sc) = access_scope {
        out.insert("accessScope".into(), json!(sc));
    }
    if let Some(st) = strict_single {
        out.insert("strictSingleUser".into(), json!(st));
    }
    if !intended_client_host.is_empty() {
        out.insert("intendedClientHost".into(), json!(intended_client_host));
    }
    if let Some(ap) = allowed_peers {
        out.insert("allowedPeers".into(), ap);
    }
    if decryption_failed {
        out.insert("decryptionFailed".into(), json!(true));
    }
    Some(Value::Object(out))
}

fn sanitize_network_hint(raw_hint: Option<&Value>) -> Value {
    if let Some(nh) = raw_hint.and_then(|v| v.as_object()) {
        let mut map = Map::new();
        map.insert(
            "subnetPrefix".into(),
            json!(nh.get("subnetPrefix").and_then(|v| v.as_str()).unwrap_or("")),
        );
        map.insert(
            "primaryIp".into(),
            json!(nh.get("primaryIp").and_then(|v| v.as_str()).unwrap_or("")),
        );
        map.insert(
            "hostname".into(),
            json!(nh.get("hostname").and_then(|v| v.as_str()).unwrap_or("")),
        );
        if let Some(ad) = nh
            .get("adapterName")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            map.insert("adapterName".into(), json!(ad));
        }
        Value::Object(map)
    } else {
        json!({ "subnetPrefix": "", "primaryIp": "", "hostname": "" })
    }
}

pub fn prepare_location_profile_for_disk(raw_profile: &Value, locale: &str) -> Value {
    let now_iso = now_iso_utc();
    let default_name = pick_locale_text(locale, "이름 없는 장소", "Untitled Location");
    let loc_name_raw = val_str(raw_profile, "locationName").trim();
    let location_name = if loc_name_raw.is_empty() {
        default_name
    } else {
        loc_name_raw
    };
    let profile_id = sanitize_location_id(val_str(raw_profile, "profileId"), location_name);
    let shares_input = raw_profile
        .get("savedShares")
        .cloned()
        .unwrap_or_else(|| json!([]));
    let prepared_shares_doc = prepare_disk_document(
        &json!({
            "updatedAt": now_iso,
            "shares": shares_input,
        }),
        locale,
    );
    let host_preset = prepare_location_host_preset_for_disk(raw_profile.get("hostPreset"));
    let client_targets = prepare_location_client_targets_for_disk(raw_profile.get("clientTargets"));
    let net_hint = sanitize_network_hint(raw_profile.get("networkHint"));

    let mut out = Map::new();
    out.insert("schemaVersion".into(), json!(1));
    out.insert("kind".into(), json!("ahbishare-location-profile"));
    out.insert("profileId".into(), json!(profile_id));
    out.insert("locationName".into(), json!(location_name));
    out.insert(
        "description".into(),
        json!(val_str(raw_profile, "description").trim()),
    );
    out.insert("networkHint".into(), net_hint);
    let created_at = val_str(raw_profile, "createdAt");
    out.insert(
        "createdAt".into(),
        json!(if !created_at.is_empty() { created_at } else { &now_iso }),
    );
    out.insert("updatedAt".into(), json!(now_iso));
    if let Some(hp) = host_preset {
        out.insert("hostPreset".into(), hp);
    }
    out.insert(
        "savedShares".into(),
        prepared_shares_doc
            .get("shares")
            .cloned()
            .unwrap_or_else(|| json!([])),
    );
    out.insert("clientTargets".into(), Value::Array(client_targets));
    let ppm = val_str(raw_profile, "preferredPatchMode");
    if !ppm.is_empty() {
        out.insert("preferredPatchMode".into(), json!(ppm));
    }
    Value::Object(out)
}

pub fn hydrate_location_profile(disk_profile: &Value, locale: &str) -> Result<Value, String> {
    if !disk_profile.is_object() {
        return Err(pick_locale_text(
            locale,
            "올바르지 않은 사용장소 프로필 형식입니다.",
            "Invalid location profile format.",
        )
        .to_string());
    }
    let location_name = val_str(disk_profile, "locationName").trim();
    if location_name.is_empty() {
        return Err(pick_locale_text(
            locale,
            "사용장소 이름(locationName)이 누락된 파일입니다.",
            "Missing locationName in location profile file.",
        )
        .to_string());
    }
    let profile_id = sanitize_location_id(val_str(disk_profile, "profileId"), location_name);
    let hydrated_shares_doc = hydrate_runtime_document(
        &json!({
            "updatedAt": val_str(disk_profile, "updatedAt"),
            "shares": disk_profile.get("savedShares").cloned().unwrap_or_else(|| json!([])),
        }),
        locale,
    );
    let host_preset = hydrate_location_host_preset(disk_profile.get("hostPreset"));
    let client_targets = hydrate_location_client_targets(disk_profile.get("clientTargets"));
    let net_hint = sanitize_network_hint(disk_profile.get("networkHint"));

    let mut out = Map::new();
    out.insert("schemaVersion".into(), json!(1));
    out.insert("profileId".into(), json!(profile_id));
    out.insert("locationName".into(), json!(location_name));
    out.insert("description".into(), json!(val_str(disk_profile, "description")));
    out.insert("networkHint".into(), net_hint);
    out.insert("createdAt".into(), json!(val_str(disk_profile, "createdAt")));
    out.insert("updatedAt".into(), json!(val_str(disk_profile, "updatedAt")));
    if let Some(hp) = host_preset {
        out.insert("hostPreset".into(), hp);
    }
    out.insert(
        "savedShares".into(),
        hydrated_shares_doc
            .get("shares")
            .cloned()
            .unwrap_or_else(|| json!([])),
    );
    out.insert("clientTargets".into(), Value::Array(client_targets));
    let ppm = val_str(disk_profile, "preferredPatchMode");
    if !ppm.is_empty() {
        out.insert("preferredPatchMode".into(), json!(ppm));
    }
    Ok(Value::Object(out))
}

fn to_location_profile_summary(profile: &Value, file_name: &str) -> Value {
    let pid = val_str(profile, "profileId");
    let lname = val_str(profile, "locationName");
    let fname = if file_name.is_empty() {
        get_location_file_name(pid, lname)
    } else {
        file_name.to_string()
    };
    let mut map = Map::new();
    map.insert("profileId".into(), json!(pid));
    map.insert("locationName".into(), json!(lname));
    map.insert("description".into(), json!(val_str(profile, "description")));
    map.insert(
        "networkHint".into(),
        profile
            .get("networkHint")
            .cloned()
            .unwrap_or_else(|| json!({ "subnetPrefix": "", "primaryIp": "", "hostname": "" })),
    );
    map.insert(
        "shareCount".into(),
        json!(profile
            .get("savedShares")
            .and_then(|v| v.as_array())
            .map(|a| a.len())
            .unwrap_or(0)),
    );
    map.insert(
        "clientTargetCount".into(),
        json!(profile
            .get("clientTargets")
            .and_then(|v| v.as_array())
            .map(|a| a.len())
            .unwrap_or(0)),
    );
    let ppm = val_str(profile, "preferredPatchMode");
    if !ppm.is_empty() {
        map.insert("preferredPatchMode".into(), json!(ppm));
    }
    map.insert("createdAt".into(), json!(val_str(profile, "createdAt")));
    map.insert("updatedAt".into(), json!(val_str(profile, "updatedAt")));
    map.insert("fileName".into(), json!(fname));
    Value::Object(map)
}

fn find_all_location_files_by_profile_id(
    base_dir: &Path,
    profile_id: &str,
    locale: &str,
) -> Vec<PathBuf> {
    let (loc_dir, _fn, exact_path) = resolve_safe_location_file_path(base_dir, profile_id, profile_id);
    let mut matches = Vec::new();
    if exact_path.exists() {
        matches.push(exact_path.clone());
    }
    let target_raw = profile_id.trim();
    let target_sanitized = if target_raw.is_empty() {
        String::new()
    } else {
        sanitize_location_id(target_raw, "")
    };

    if loc_dir.exists() {
        if let Ok(entries) = fs::read_dir(&loc_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.to_ascii_lowercase().ends_with(LOCATION_FILE_EXT) {
                    continue;
                }
                let candidate = entry.path();
                if candidate == exact_path || !candidate.is_file() {
                    continue;
                }
                if let Ok(raw) = fs::read_to_string(&candidate) {
                    let clean = raw.trim_start_matches('\u{FEFF}');
                    if let Ok(parsed) = serde_json::from_str::<Value>(clean) {
                        if let Ok(hydrated) = hydrate_location_profile(&parsed, locale) {
                            let hpid = val_str(&hydrated, "profileId");
                            if hpid == target_raw
                                || (!target_sanitized.is_empty()
                                    && sanitize_location_id(hpid, "") == target_sanitized)
                            {
                                matches.push(candidate);
                            }
                        }
                    }
                }
            }
        }
    }
    matches
}

// ---------- Core Portable Store Operations ----------

pub fn get_portable_status(locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let exists = loc.file_path.exists();
    let mut last_synced_at = String::new();
    if exists {
        if let Ok(raw) = fs::read_to_string(&loc.file_path) {
            let clean = raw.trim_start_matches('\u{FEFF}');
            if let Ok(parsed) = serde_json::from_str::<Value>(clean) {
                last_synced_at = val_str(&parsed, "updatedAt").to_string();
            }
        }
    }
    loc.to_status_json(exists, Some(&last_synced_at))
}

pub fn load_portable_data(locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    if !loc.file_path.exists() {
        return json!({
            "success": true,
            "document": empty_document(),
            "status": loc.to_status_json(false, None),
        });
    }

    let raw = match read_utf8_with_retry_sync(&loc.file_path) {
        Ok(s) => s,
        Err(err) => {
            let classified = classify_usb_write_error(
                &err,
                pick_locale_text(locale, "USB 포터블 데이터 읽기", "USB portable data read"),
                locale,
            );
            let mut st = loc.to_status_json(loc.file_path.exists(), None);
            if let Some(obj) = st.as_object_mut() {
                obj.insert(
                    "writeProtected".into(),
                    json!(loc.write_protected || classified.write_protected),
                );
                obj.insert("writeError".into(), json!(classified.message));
            }
            return json!({
                "success": false,
                "document": empty_document(),
                "status": st,
            });
        }
    };

    match serde_json::from_str::<Value>(&raw) {
        Ok(parsed) => {
            let doc = hydrate_runtime_document(&parsed, locale);
            let synced = val_str(&doc, "updatedAt").to_string();
            json!({
                "success": true,
                "document": doc,
                "status": loc.to_status_json(true, Some(&synced)),
            })
        }
        Err(_) => {
            let mut backup_path: Option<String> = None;
            if !loc.write_protected {
                let ts = Utc::now().timestamp_millis();
                let bp = loc
                    .directory
                    .join(format!("AhBiShare_OneClick.portable.corrupt-{}.json", ts));
                if fs::rename(&loc.file_path, &bp).is_ok() {
                    backup_path = Some(bp.to_string_lossy().to_string());
                }
            }
            let mut st = loc.to_status_json(loc.file_path.exists(), None);
            if let Some(obj) = st.as_object_mut() {
                obj.insert("corruptedRecovered".into(), json!(true));
                if let Some(bp) = backup_path {
                    obj.insert("corruptedBackupPath".into(), json!(bp));
                }
            }
            json!({
                "success": false,
                "document": empty_document(),
                "status": st,
            })
        }
    }
}

pub fn save_portable_data(doc: &Value, locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let lock_path = loc.directory.join(format!(".{}.lock", PORTABLE_FILE_NAME));
    let disk_doc = prepare_disk_document(doc, locale);

    with_file_lock_sync(&lock_path, locale, || {
        let write_res = atomic_write_json(&loc.file_path, &disk_doc, locale);
        if !write_res.success {
            let hydrated_fb = hydrate_runtime_document(&disk_doc, locale);
            let mut st = loc.to_status_json(loc.file_path.exists(), None);
            if let Some(obj) = st.as_object_mut() {
                obj.insert("writable".into(), json!(false));
                obj.insert(
                    "writeProtected".into(),
                    json!(write_res.write_protected || loc.write_protected),
                );
                if let Some(err) = write_res.error {
                    obj.insert("writeError".into(), json!(err));
                }
            }
            return json!({
                "success": false,
                "document": hydrated_fb,
                "status": st,
            });
        }

        let verified_raw = match fs::read_to_string(&loc.file_path) {
            Ok(s) => s.trim_start_matches('\u{FEFF}').to_string(),
            Err(err) => {
                let hydrated_fb = hydrate_runtime_document(&disk_doc, locale);
                let mut st = loc.to_status_json(loc.file_path.exists(), None);
                if let Some(obj) = st.as_object_mut() {
                    obj.insert("writable".into(), json!(false));
                    obj.insert(
                        "writeError".into(),
                        json!(format!("Post-save integrity read failed: {}", err)),
                    );
                }
                return json!({
                    "success": false,
                    "document": hydrated_fb,
                    "status": st,
                });
            }
        };

        let committed_doc = match serde_json::from_str::<Value>(&verified_raw) {
            Ok(parsed) => hydrate_runtime_document(&parsed, locale),
            Err(err) => {
                let hydrated_fb = hydrate_runtime_document(&disk_doc, locale);
                let mut st = loc.to_status_json(loc.file_path.exists(), None);
                if let Some(obj) = st.as_object_mut() {
                    obj.insert("writable".into(), json!(false));
                    obj.insert(
                        "writeError".into(),
                        json!(if pick_locale_text(locale, "ko", "en") == "en" {
                            format!("Post-save integrity check failed: {}", err)
                        } else {
                            format!("저장 후 무결성 검증 실패: {}", err)
                        }),
                    );
                }
                return json!({
                    "success": false,
                    "document": hydrated_fb,
                    "status": st,
                });
            }
        };

        let mut st = loc.to_status_json(true, Some(val_str(&disk_doc, "updatedAt")));
        if let Some(obj) = st.as_object_mut() {
            obj.insert("writable".into(), json!(true));
        }
        json!({
            "success": true,
            "document": committed_doc,
            "status": st,
        })
    })
}

// ---------- App Logs ----------

fn resolve_safe_log_file_path(base_dir: &Path) -> (PathBuf, String, PathBuf) {
    let log_dir = base_dir.join(LOG_DIR_NAME);
    let now = Local::now();
    let file_name = format!("AhBiShare_{}.log", now.format("%Y-%m-%d"));
    let file_path = log_dir.join(&file_name);
    (log_dir, file_name, file_path)
}

fn sanitize_single_line_log_text(text: &str, max_len: usize) -> String {
    let scrubbed = strip_sensitive_credential_text(text, max_len);
    scrubbed
        .replace(['\r', '\n', '\t'], " ")
        .trim()
        .chars()
        .take(max_len)
        .collect()
}

pub fn append_app_log(entry: &Value, locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let (log_dir, file_name, file_path) = resolve_safe_log_file_path(&loc.directory);

    let raw_status = val_str(entry, "status").trim().to_ascii_lowercase();
    let level_tag = match raw_status.as_str() {
        "error" => "ERROR",
        "warn" | "warning" => "WARN",
        "success" => "SUCCESS",
        _ => "INFO",
    };
    let default_role = pick_locale_text(locale, "시스템", "System");
    let role_raw = sanitize_single_line_log_text(val_str(entry, "role"), 80);
    let role_text = if role_raw.is_empty() {
        default_role.to_string()
    } else {
        role_raw
    };
    let host_text = sanitize_single_line_log_text(val_str(entry, "hostName"), 64);
    let summary_text = sanitize_single_line_log_text(val_str(entry, "summary"), 600);
    let detail_raw = val_str(entry, "detail");
    let detail_text = if detail_raw.is_empty() {
        String::new()
    } else {
        sanitize_single_line_log_text(detail_raw, 700)
    };

    if summary_text.is_empty() && detail_text.is_empty() {
        return json!({
            "success": false,
            "directory": log_dir.to_string_lossy().to_string(),
            "filePath": file_path.to_string_lossy().to_string(),
            "error": pick_locale_text(locale, "기록할 로그 내용이 비어 있습니다.", "Log entry content is empty."),
        });
    }

    let stamp = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    let mut parts = vec![format!("[{}]", stamp)];
    if !host_text.is_empty() {
        parts.push(format!("[{}]", host_text));
    }
    parts.push(format!("[{}]", level_tag));
    parts.push(format!("[{}]", role_text));
    parts.push(if !summary_text.is_empty() {
        summary_text.clone()
    } else {
        detail_text.clone()
    });
    if !detail_text.is_empty() && detail_text != summary_text {
        parts.push(format!("| detail: {}", detail_text));
    }
    let line_content = format!("{}\r\n", parts.join(" "));

    if let Err(err) = fs::create_dir_all(&log_dir) {
        let classified = classify_usb_write_error(
            &err,
            pick_locale_text(locale, "로그 폴더 생성", "Create log folder"),
            locale,
        );
        return json!({
            "success": false,
            "directory": log_dir.to_string_lossy().to_string(),
            "filePath": file_path.to_string_lossy().to_string(),
            "writeProtected": classified.write_protected,
            "error": classified.message,
        });
    }

    let is_new = !file_path.exists();
    match OpenOptions::new().create(true).append(true).open(&file_path) {
        Ok(mut f) => {
            let res = if is_new {
                f.write_all(format!("\u{FEFF}{}", line_content).as_bytes())
            } else {
                f.write_all(line_content.as_bytes())
            };
            match res {
                Ok(()) => json!({
                    "success": true,
                    "directory": log_dir.to_string_lossy().to_string(),
                    "fileName": file_name,
                    "filePath": file_path.to_string_lossy().to_string(),
                }),
                Err(err) => {
                    let classified = classify_usb_write_error(
                        &err,
                        pick_locale_text(locale, "로그 파일 기록", "Write log file"),
                        locale,
                    );
                    json!({
                        "success": false,
                        "directory": log_dir.to_string_lossy().to_string(),
                        "fileName": file_name,
                        "filePath": file_path.to_string_lossy().to_string(),
                        "writeProtected": classified.write_protected,
                        "error": classified.message,
                    })
                }
            }
        }
        Err(err) => {
            let classified = classify_usb_write_error(
                &err,
                pick_locale_text(locale, "로그 파일 기록", "Write log file"),
                locale,
            );
            json!({
                "success": false,
                "directory": log_dir.to_string_lossy().to_string(),
                "fileName": file_name,
                "filePath": file_path.to_string_lossy().to_string(),
                "writeProtected": classified.write_protected,
                "error": classified.message,
            })
        }
    }
}

pub fn get_app_log_info(limit_opt: Option<usize>, locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let (log_dir, file_name, file_path) = resolve_safe_log_file_path(&loc.directory);
    if loc.writable && !log_dir.exists() {
        let _ = fs::create_dir_all(&log_dir);
    }
    let limit = limit_opt.unwrap_or(100).clamp(10, 300);

    let mut files_meta: Vec<(String, PathBuf, u64, String)> = Vec::new();
    if log_dir.exists() {
        if let Ok(entries) = fs::read_dir(&log_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.to_ascii_lowercase().ends_with(".log") {
                    continue;
                }
                let full = entry.path();
                if let Ok(st) = fs::metadata(&full) {
                    if st.is_file() {
                        let mtime = st
                            .modified()
                            .ok()
                            .map(|t| {
                                DateTime::<Utc>::from(t)
                                    .to_rfc3339_opts(SecondsFormat::Millis, true)
                            })
                            .unwrap_or_else(now_iso_utc);
                        files_meta.push((name, full, st.len(), mtime));
                    }
                }
            }
        }
    }
    files_meta.sort_by(|a, b| b.0.cmp(&a.0));

    let target_read_path = if file_path.exists() {
        Some(file_path.clone())
    } else {
        files_meta.first().map(|f| f.1.clone())
    };

    let mut recent_lines = Vec::new();
    if let Some(read_path) = target_read_path {
        if let Ok(raw) = fs::read_to_string(&read_path) {
            let clean = raw.trim_start_matches('\u{FEFF}');
            let mut non_empty: Vec<String> = clean
                .lines()
                .filter(|ln| !ln.trim().is_empty())
                .map(|ln| ln.trim_end_matches('\r').to_string())
                .collect();
            let start = non_empty.len().saturating_sub(limit);
            recent_lines = non_empty.drain(start..).collect();
            recent_lines.reverse();
        }
    }

    let files_json: Vec<Value> = files_meta
        .into_iter()
        .map(|(n, p, sz, upd)| {
            json!({
                "fileName": n,
                "filePath": p.to_string_lossy().to_string(),
                "sizeBytes": sz,
                "updatedAt": upd,
            })
        })
        .collect();

    json!({
        "success": true,
        "supported": true,
        "directory": log_dir.to_string_lossy().to_string(),
        "currentFileName": file_name,
        "currentFilePath": file_path.to_string_lossy().to_string(),
        "writable": loc.writable,
        "writeProtected": loc.write_protected,
        "files": files_json,
        "recentLines": recent_lines,
    })
}

// ---------- Data Backups ----------

fn resolve_safe_backup_dir(base_dir: &Path) -> PathBuf {
    base_dir.join(BACKUP_DIR_NAME)
}

fn resolve_safe_backup_file_path(
    base_dir: &Path,
    file_name: &str,
    locale: &str,
) -> Result<(PathBuf, String, PathBuf), String> {
    let backup_dir = resolve_safe_backup_dir(base_dir);
    let raw = file_name.trim();
    if raw.is_empty()
        || raw.contains("..")
        || raw.contains('/')
        || raw.contains('\\')
        || raw.contains('\0')
        || !raw.to_ascii_lowercase().ends_with(BACKUP_FILE_EXT)
    {
        return Err(
            pick_locale_text(locale, "허용되지 않은 백업 파일 이름입니다.", "Invalid backup file name.")
                .to_string(),
        );
    }
    let file_path = backup_dir.join(raw);
    Ok((backup_dir, raw.to_string(), file_path))
}

fn build_backup_counts(portable_doc: &Value, location_profiles: &[Value]) -> Value {
    let shares = portable_doc
        .get("shares")
        .and_then(|v| v.as_array())
        .map(|a| a.len())
        .unwrap_or(0);
    let host_policies = portable_doc
        .get("hostPolicies")
        .and_then(|v| v.as_object())
        .map(|m| m.len())
        .unwrap_or(0);
    let pending_tasks = portable_doc
        .get("pendingHostActions")
        .and_then(|v| v.as_object())
        .map(|m| m.len())
        .unwrap_or(0);
    let tickets = portable_doc
        .get("troubleshootTickets")
        .and_then(|v| v.as_array())
        .map(|a| a.len())
        .unwrap_or(0);
    json!({
        "shareCount": shares,
        "hostPolicyCount": host_policies,
        "pendingTaskCount": pending_tasks,
        "ticketCount": tickets,
        "locationCount": location_profiles.len(),
    })
}

fn compute_backup_content_hash(portable_doc: &Value, location_profiles: &[Value]) -> String {
    let canonical = json!({
        "shares": portable_doc.get("shares").cloned().unwrap_or_else(|| json!([])),
        "hostPolicies": portable_doc.get("hostPolicies").cloned().unwrap_or_else(|| json!({})),
        "pendingHostActions": portable_doc.get("pendingHostActions").cloned().unwrap_or_else(|| json!({})),
        "troubleshootTickets": portable_doc.get("troubleshootTickets").cloned().unwrap_or_else(|| json!([])),
        "lastClientTarget": portable_doc.get("lastClientTarget").cloned().unwrap_or(Value::Null),
        "locationProfiles": location_profiles,
    });
    let mut hasher = Sha256::new();
    hasher.update(canonical.to_string().as_bytes());
    let hex_str = hex::encode(hasher.finalize());
    hex_str[..16].to_string()
}

fn collect_encrypted_bundle_from_disk(
    loc: &ResolvedPortableLocation,
    locale: &str,
) -> (Value, Vec<Value>, Value, String) {
    let mut portable_doc = prepare_disk_document(&empty_document(), locale);
    if loc.file_path.exists() {
        if let Ok(raw) = read_utf8_with_retry_sync(&loc.file_path) {
            if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
                portable_doc = prepare_disk_document(&parsed, locale);
            }
        }
    }

    let loc_dir = loc.directory.join(LOCATIONS_DIR_NAME);
    let mut location_profiles = Vec::new();
    let mut seen_ids = HashSet::new();
    if loc_dir.exists() {
        if let Ok(entries) = fs::read_dir(&loc_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.to_ascii_lowercase().ends_with(LOCATION_FILE_EXT) {
                    continue;
                }
                let path = entry.path();
                if let Ok(raw) = fs::read_to_string(&path) {
                    let clean = raw.trim_start_matches('\u{FEFF}');
                    if let Ok(parsed) = serde_json::from_str::<Value>(clean) {
                        if val_str(&parsed, "locationName").is_empty() {
                            continue;
                        }
                        let mut disk_loc = prepare_location_profile_for_disk(&parsed, locale);
                        let orig_upd = val_str(&parsed, "updatedAt");
                        if !orig_upd.is_empty() {
                            if let Some(m) = disk_loc.as_object_mut() {
                                m.insert("updatedAt".into(), json!(orig_upd));
                            }
                        }
                        let pid = val_str(&disk_loc, "profileId").to_string();
                        if seen_ids.insert(pid) {
                            location_profiles.push(disk_loc);
                        }
                    }
                }
            }
        }
    }
    location_profiles.sort_by(|a, b| val_str(a, "profileId").cmp(val_str(b, "profileId")));

    let counts = build_backup_counts(&portable_doc, &location_profiles);
    let hash = compute_backup_content_hash(&portable_doc, &location_profiles);
    (portable_doc, location_profiles, counts, hash)
}

fn to_backup_summary(parsed: &Value, file_name: &str, file_path: &Path, size_bytes: u64, locale: &str) -> Value {
    let counts = parsed.get("counts").cloned().unwrap_or_else(|| {
        let empty_locs = Vec::new();
        build_backup_counts(
            parsed.get("portableDocument").unwrap_or(&Value::Null),
            parsed
                .get("locationProfiles")
                .and_then(|v| v.as_array())
                .unwrap_or(&empty_locs),
        )
    });
    let fallback_id = file_name.trim_end_matches(BACKUP_FILE_EXT);
    let backup_id = {
        let b = val_str(parsed, "backupId");
        if b.is_empty() { fallback_id } else { b }
    };
    let reason = {
        let r = val_str(parsed, "reason");
        if r.is_empty() {
            pick_locale_text(locale, "데이터 백업", "Data Backup")
        } else {
            r
        }
    };
    let created_at = {
        let ca = val_str(parsed, "createdAt");
        if ca.is_empty() { now_iso_utc() } else { ca.to_string() }
    };
    let trigger = {
        let t = val_str(parsed, "trigger");
        if t.is_empty() { "manual".to_string() } else { t.to_string() }
    };
    json!({
        "backupId": backup_id,
        "fileName": file_name,
        "filePath": file_path.to_string_lossy().to_string(),
        "createdAt": created_at,
        "trigger": trigger,
        "reason": reason,
        "createdByHostName": val_str(parsed, "createdByHostName"),
        "contentHash": val_str(parsed, "contentHash"),
        "sizeBytes": size_bytes,
        "counts": counts,
    })
}

fn read_backup_entries_sorted(backup_dir: &Path, base_dir: &Path, locale: &str) -> Vec<(Value, Value)> {
    let mut items = Vec::new();
    if !backup_dir.exists() {
        return items;
    }
    if let Ok(entries) = fs::read_dir(backup_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.to_ascii_lowercase().ends_with(BACKUP_FILE_EXT) {
                continue;
            }
            let Ok((_, _, full_path)) = resolve_safe_backup_file_path(base_dir, &name, locale) else {
                continue;
            };
            let Ok(st) = fs::metadata(&full_path) else {
                continue;
            };
            if !st.is_file() {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&full_path) else {
                continue;
            };
            let clean = raw.trim_start_matches('\u{FEFF}');
            let Ok(parsed) = serde_json::from_str::<Value>(clean) else {
                continue;
            };
            if val_str(&parsed, "kind") != "ahbishare-data-backup" {
                continue;
            }
            let summary = to_backup_summary(&parsed, &name, &full_path, st.len(), locale);
            items.push((summary, parsed));
        }
    }
    items.sort_by(|a, b| {
        let cmp = val_str(&b.0, "createdAt").cmp(val_str(&a.0, "createdAt"));
        if cmp != std::cmp::Ordering::Equal {
            cmp
        } else {
            val_str(&b.0, "fileName").cmp(val_str(&a.0, "fileName"))
        }
    });
    items
}

fn ensure_backup_directory(locale: &str) -> (bool, PathBuf, bool, Option<String>) {
    let loc = resolve_portable_location(locale);
    let backup_dir = resolve_safe_backup_dir(&loc.directory);
    if !loc.writable {
        return (
            false,
            backup_dir,
            loc.write_protected,
            Some(
                loc.write_error.unwrap_or_else(|| {
                    pick_locale_text(
                        locale,
                        "앱 실행 폴더가 쓰기 불가 상태입니다.",
                        "Application directory is not writable.",
                    )
                    .to_string()
                }),
            ),
        );
    }
    if let Err(err) = fs::create_dir_all(&backup_dir) {
        let classified = classify_usb_write_error(
            &err,
            pick_locale_text(locale, "백업 폴더 생성", "Create backup folder"),
            locale,
        );
        return (false, backup_dir, classified.write_protected, Some(classified.message));
    }
    let probe = probe_directory_write_safety(&backup_dir, locale);
    if !probe.writable {
        return (
            false,
            backup_dir,
            probe.write_protected,
            Some(
                probe.write_error.unwrap_or_else(|| {
                    pick_locale_text(
                        locale,
                        "백업 폴더 쓰기 안전 점검 실패",
                        "Backup folder write safety check failed",
                    )
                    .to_string()
                }),
            ),
        );
    }
    (true, backup_dir, false, None)
}

pub fn list_data_backups(locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let backup_dir = resolve_safe_backup_dir(&loc.directory);
    if loc.writable && !backup_dir.exists() {
        let _ = fs::create_dir_all(&backup_dir);
    }
    let entries = read_backup_entries_sorted(&backup_dir, &loc.directory, locale);
    let snapshots: Vec<Value> = entries.into_iter().map(|(s, _)| s).collect();
    let mut out = Map::new();
    out.insert("success".into(), json!(true));
    out.insert(
        "directory".into(),
        json!(backup_dir.to_string_lossy().to_string()),
    );
    out.insert("writable".into(), json!(loc.writable));
    out.insert("writeProtected".into(), json!(loc.write_protected));
    out.insert("maxSnapshots".into(), json!(BACKUP_MAX_SNAPSHOTS));
    out.insert("snapshots".into(), Value::Array(snapshots));
    if let Some(we) = loc.write_error {
        out.insert("writeError".into(), json!(we));
    }
    Value::Object(out)
}

pub fn create_data_backup(options: &Value, locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let (ok, backup_dir, write_prot, err_opt) = ensure_backup_directory(locale);
    if !ok {
        return json!({
            "success": false,
            "directory": backup_dir.to_string_lossy().to_string(),
            "writeProtected": write_prot,
            "error": err_opt.unwrap_or_default(),
        });
    }

    let trigger = {
        let t = val_str(options, "trigger");
        if t.is_empty() { "manual" } else { t }
    };
    let reason_raw = val_str(options, "reason").trim();
    let reason = if !reason_raw.is_empty() {
        reason_raw.to_string()
    } else {
        match trigger {
            "auto_before_delete" => pick_locale_text(
                locale,
                "삭제 직전 자동 보호 백업",
                "Auto protection backup before deletion",
            ),
            "auto_before_modify" => pick_locale_text(
                locale,
                "설정 변경 직전 자동 보호 백업",
                "Auto protection backup before configuration change",
            ),
            "auto_before_reset" => pick_locale_text(
                locale,
                "일괄 정리·초기화 직전 자동 보호 백업",
                "Auto protection backup before bulk reset",
            ),
            "auto_before_restore" => pick_locale_text(
                locale,
                "백업 복원 직전 자동 안전 백업",
                "Auto safety backup before restore",
            ),
            _ => pick_locale_text(locale, "사용자 수동 백업", "Manual user backup"),
        }
        .to_string()
    };
    let host_name = val_str(options, "hostName").trim().to_string();
    let allow_duplicate = options
        .get("allowDuplicate")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let lock_path = backup_dir.join(".backup.lock");
    with_file_lock_sync(&lock_path, locale, || {
        let (portable_doc, location_profiles, counts, content_hash) =
            collect_encrypted_bundle_from_disk(&loc, locale);
        let total_items = counts["shareCount"].as_u64().unwrap_or(0)
            + counts["hostPolicyCount"].as_u64().unwrap_or(0)
            + counts["pendingTaskCount"].as_u64().unwrap_or(0)
            + counts["ticketCount"].as_u64().unwrap_or(0)
            + counts["locationCount"].as_u64().unwrap_or(0);

        if trigger != "manual" && total_items == 0 && !loc.file_path.exists() {
            return json!({
                "success": true,
                "skippedEmpty": true,
                "directory": backup_dir.to_string_lossy().to_string(),
                "prunedCount": 0,
            });
        }

        let existing = read_backup_entries_sorted(&backup_dir, &loc.directory, locale);
        if trigger != "manual"
            && !allow_duplicate
            && existing
                .first()
                .map(|(s, _)| val_str(s, "contentHash") == content_hash)
                .unwrap_or(false)
        {
            return json!({
                "success": true,
                "skippedDuplicate": true,
                "directory": backup_dir.to_string_lossy().to_string(),
                "snapshot": existing[0].0.clone(),
                "prunedCount": 0,
            });
        }

        let mut rand_bytes = [0u8; 3];
        OsRng.fill_bytes(&mut rand_bytes);
        let suffix = hex::encode(rand_bytes);
        let stamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
        let backup_id = format!("bak-{}-{}", stamp, suffix);
        let file_name = format!("AhBiShare_Backup_{}_{}{}", stamp, suffix, BACKUP_FILE_EXT);
        let Ok((_, _, file_path)) = resolve_safe_backup_file_path(&loc.directory, &file_name, locale) else {
            return json!({
                "success": false,
                "directory": backup_dir.to_string_lossy().to_string(),
                "error": "Failed to resolve backup path",
            });
        };

        let snapshot_doc = json!({
            "schemaVersion": 1,
            "kind": "ahbishare-data-backup",
            "backupId": backup_id,
            "createdAt": now_iso_utc(),
            "trigger": trigger,
            "reason": reason,
            "createdByHostName": host_name,
            "contentHash": content_hash,
            "counts": counts,
            "portableDocument": portable_doc,
            "locationProfiles": location_profiles,
        });

        let write_res = atomic_write_json(&file_path, &snapshot_doc, locale);
        if !write_res.success {
            return json!({
                "success": false,
                "directory": backup_dir.to_string_lossy().to_string(),
                "writeProtected": write_res.write_protected,
                "error": write_res.error.unwrap_or_else(|| {
                    pick_locale_text(locale, "백업 스냅샷 저장에 실패했습니다.", "Failed to save backup snapshot.").to_string()
                }),
            });
        }

        let stat_size = fs::metadata(&file_path).map(|m| m.len()).unwrap_or(0);
        let after_entries = read_backup_entries_sorted(&backup_dir, &loc.directory, locale);
        let mut pruned_count = 0usize;
        for (summary, _) in after_entries.iter().skip(BACKUP_MAX_SNAPSHOTS) {
            let fp = val_str(summary, "filePath");
            if !fp.is_empty() && fs::remove_file(fp).is_ok() {
                pruned_count += 1;
            }
        }

        json!({
            "success": true,
            "skippedDuplicate": false,
            "directory": backup_dir.to_string_lossy().to_string(),
            "snapshot": to_backup_summary(&snapshot_doc, &file_name, &file_path, stat_size, locale),
            "prunedCount": pruned_count,
        })
    })
}

pub fn restore_data_backup(payload: &Value, locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let backup_dir = resolve_safe_backup_dir(&loc.directory);
    let probe = probe_directory_write_safety(&loc.directory, locale);
    if !probe.writable {
        return json!({
            "success": false,
            "writeProtected": probe.write_protected,
            "error": probe.write_error.unwrap_or_else(|| {
                pick_locale_text(
                    locale,
                    "대상 폴더가 쓰기 금지 상태이므로 백업을 복원할 수 없습니다.",
                    "Target folder is write-protected, so backup cannot be restored.",
                ).to_string()
            }),
        });
    }

    let entries = read_backup_entries_sorted(&backup_dir, &loc.directory, locale);
    let needle = val_str(payload, "backupId").trim();
    let Some((target_summary, matched_parsed)) = entries
        .into_iter()
        .find(|(s, _)| val_str(s, "backupId") == needle || val_str(s, "fileName") == needle)
    else {
        return json!({
            "success": false,
            "error": pick_locale_text(
                locale,
                "선택한 백업 스냅샷 파일을 찾을 수 없습니다.",
                "Selected backup snapshot file was not found.",
            ),
        });
    };

    let raw_portable = matched_parsed
        .get("portableDocument")
        .cloned()
        .unwrap_or_else(empty_document);
    let prepared_portable = prepare_disk_document(&hydrate_runtime_document(&raw_portable, locale), locale);

    let mut prepared_locations = Vec::new();
    if let Some(raw_locs) = matched_parsed.get("locationProfiles").and_then(|v| v.as_array()) {
        for lp in raw_locs {
            match hydrate_location_profile(lp, locale) {
                Ok(h) => prepared_locations.push(prepare_location_profile_for_disk(&h, locale)),
                Err(err) => {
                    return json!({
                        "success": false,
                        "error": if pick_locale_text(locale, "ko", "en") == "en" {
                            format!("Backup snapshot data validation failed: {}", err)
                        } else {
                            format!("백업 스냅샷 데이터 검증 실패: {}", err)
                        },
                    });
                }
            }
        }
    }

    let skip_safety = payload
        .get("skipSafetyBackup")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let mut safety_backup = Value::Null;
    if !skip_safety {
        let label = {
            let r = val_str(&target_summary, "reason");
            if r.is_empty() { val_str(&target_summary, "fileName") } else { r }
        };
        let pre_reason = if pick_locale_text(locale, "ko", "en") == "en" {
            format!("Auto safety backup before restoring '{}'", label)
        } else {
            format!("백업('{}') 복원 직전 자동 안전 백업", label)
        };
        let pre_res = create_data_backup(
            &json!({
                "trigger": "auto_before_restore",
                "reason": pre_reason,
                "hostName": val_str(payload, "hostName"),
            }),
            locale,
        );
        if pre_res.get("success").and_then(|v| v.as_bool()) == Some(true) {
            if let Some(snap) = pre_res.get("snapshot") {
                safety_backup = snap.clone();
            }
        }
    }

    let portable_lock = loc.directory.join(format!(".{}.lock", PORTABLE_FILE_NAME));
    let restore_portable = with_file_lock_sync(&portable_lock, locale, || {
        let wres = atomic_write_json(&loc.file_path, &prepared_portable, locale);
        if !wres.success {
            return json!({
                "success": false,
                "writeProtected": wres.write_protected,
                "error": wres.error.unwrap_or_else(|| {
                    pick_locale_text(locale, "포터블 설정 복원 쓰기에 실패했습니다.", "Failed to write restored portable configuration.").to_string()
                }),
            });
        }
        match fs::read_to_string(&loc.file_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Value>(raw.trim_start_matches('\u{FEFF}')).ok())
        {
            Some(parsed) => json!({
                "success": true,
                "document": hydrate_runtime_document(&parsed, locale),
            }),
            None => json!({
                "success": false,
                "error": pick_locale_text(locale, "복원 데이터 검증 실패", "Restored data verification failed"),
            }),
        }
    });

    if restore_portable.get("success").and_then(|v| v.as_bool()) != Some(true) {
        return restore_portable;
    }

    let loc_dir = loc.directory.join(LOCATIONS_DIR_NAME);
    if let Err(err) = fs::create_dir_all(&loc_dir) {
        let classified = classify_usb_write_error(
            &err,
            pick_locale_text(locale, "사용장소 폴더 생성", "Create location folder"),
            locale,
        );
        return json!({
            "success": false,
            "writeProtected": classified.write_protected,
            "error": classified.message,
        });
    }

    let loc_lock = loc_dir.join(".locations.lock");
    let restored_summaries = with_file_lock_sync(&loc_lock, locale, || {
        if let Ok(entries) = fs::read_dir(&loc_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.to_ascii_lowercase().ends_with(LOCATION_FILE_EXT) {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
        let mut summaries = Vec::new();
        for disk_loc in &prepared_locations {
            let pid = val_str(disk_loc, "profileId");
            let lname = val_str(disk_loc, "locationName");
            let (_ld, file_name, file_path) = resolve_safe_location_file_path(&loc.directory, pid, lname);
            let wres = atomic_write_json(&file_path, disk_loc, locale);
            if wres.success {
                if let Ok(h) = hydrate_location_profile(disk_loc, locale) {
                    summaries.push(to_location_profile_summary(&h, &file_name));
                }
            }
        }
        summaries.sort_by(|a, b| val_str(b, "updatedAt").cmp(val_str(a, "updatedAt")));
        Value::Array(summaries)
    });

    let mut st = loc.to_status_json(loc.file_path.exists(), Some(val_str(&prepared_portable, "updatedAt")));
    if let Some(obj) = st.as_object_mut() {
        obj.insert("writable".into(), json!(true));
    }

    json!({
        "success": true,
        "restoredSnapshot": target_summary,
        "safetyBackup": safety_backup,
        "portableDocument": restore_portable.get("document").cloned().unwrap_or_else(empty_document),
        "portableStatus": st,
        "locationProfiles": restored_summaries,
    })
}

pub fn delete_data_backup(payload: &Value, locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let backup_dir = resolve_safe_backup_dir(&loc.directory);
    if !backup_dir.exists() {
        return json!({
            "success": false,
            "error": pick_locale_text(locale, "백업 폴더가 존재하지 않습니다.", "Backup folder does not exist."),
        });
    }
    let lock_path = backup_dir.join(".backup.lock");
    with_file_lock_sync(&lock_path, locale, || {
        let entries = read_backup_entries_sorted(&backup_dir, &loc.directory, locale);
        let needle = val_str(payload, "backupId").trim();
        let Some((summary, _)) = entries
            .into_iter()
            .find(|(s, _)| val_str(s, "backupId") == needle || val_str(s, "fileName") == needle)
        else {
            return json!({
                "success": false,
                "error": pick_locale_text(locale, "삭제할 백업 스냅샷을 찾을 수 없습니다.", "Backup snapshot to delete was not found."),
            });
        };
        let fp = val_str(&summary, "filePath");
        if !fp.is_empty() && Path::new(fp).exists() {
            if let Err(err) = fs::remove_file(fp) {
                let classified = classify_usb_write_error(
                    &err,
                    pick_locale_text(locale, "백업 파일 삭제", "Delete backup file"),
                    locale,
                );
                return json!({
                    "success": false,
                    "writeProtected": classified.write_protected,
                    "error": classified.message,
                });
            }
        }
        json!({
            "success": true,
            "deletedBackupId": val_str(&summary, "backupId"),
        })
    })
}

pub fn open_backup_folder(locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let backup_dir = resolve_safe_backup_dir(&loc.directory);
    let dir_str = backup_dir.to_string_lossy().to_string();
    if !backup_dir.exists() {
        return json!({
            "success": false,
            "directory": dir_str,
            "message": if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Backup folder does not exist yet (write-protected USB or no backups created): {}", backup_dir.display())
            } else {
                format!("백업 폴더가 아직 생성되지 않았습니다(쓰기 금지 USB 또는 백업 없음): {}", backup_dir.display())
            },
        });
    }
    match open::that(&backup_dir) {
        Ok(()) => json!({
            "success": true,
            "directory": dir_str,
            "message": if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Opened backup folder in Windows Explorer: {}", backup_dir.display())
            } else {
                format!("Windows 탐색기에서 백업 폴더를 열었습니다: {}", backup_dir.display())
            },
        }),
        Err(err) => json!({
            "success": false,
            "directory": dir_str,
            "message": if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Failed to open backup folder: {}", err)
            } else {
                format!("백업 폴더를 열지 못했습니다: {}", err)
            },
        }),
    }
}

pub fn open_license_folder(locale: &str) -> Value {
    let doc_names = ["LICENSE", "NOTICE", "THIRD-PARTY-NOTICES.md"];
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.to_path_buf());
            candidates.push(dir.join("resources"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd);
    }

    let mut matched_dir: Option<PathBuf> = None;
    let mut files_found: Vec<String> = Vec::new();

    for dir in candidates {
        let found: Vec<String> = doc_names
            .iter()
            .filter(|name| dir.join(name).exists())
            .map(|s| s.to_string())
            .collect();
        if !found.is_empty() {
            matched_dir = Some(dir);
            files_found = found;
            break;
        }
    }

    // Portable single-file EXE fallback: materialize embedded LICENSE/NOTICE/THIRD-PARTY-NOTICES.md in %TEMP%
    let target_dir = match matched_dir {
        Some(d) => d,
        None => {
            let tmp_notices = std::env::temp_dir().join("AhBiShare_Lite_Notices");
            let _ = fs::create_dir_all(&tmp_notices);
            let _ = fs::write(tmp_notices.join("LICENSE"), EMBEDDED_LICENSE.as_bytes());
            let _ = fs::write(tmp_notices.join("NOTICE"), EMBEDDED_NOTICE.as_bytes());
            let _ = fs::write(
                tmp_notices.join("THIRD-PARTY-NOTICES.md"),
                EMBEDDED_THIRD_PARTY.as_bytes(),
            );
            files_found = doc_names.iter().map(|s| s.to_string()).collect();
            tmp_notices
        }
    };

    let dir_str = target_dir.to_string_lossy().to_string();
    let joined = files_found.join(", ");
    match open::that(&target_dir) {
        Ok(()) => json!({
            "success": true,
            "directory": dir_str,
            "filesFound": files_found,
            "message": if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Opened packaged license folder ({}): {}", joined, dir_str)
            } else {
                format!("라이선스 문서 폴더를 열었습니다 ({}): {}", joined, dir_str)
            },
        }),
        Err(err) => json!({
            "success": false,
            "directory": dir_str,
            "filesFound": files_found,
            "message": if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Failed to open license folder: {}", err)
            } else {
                format!("라이선스 폴더를 열지 못했습니다: {}", err)
            },
        }),
    }
}

// ---------- Location Profiles ----------

pub fn list_location_profiles(locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let loc_dir = loc.directory.join(LOCATIONS_DIR_NAME);
    let mut profiles = Vec::new();
    if loc_dir.exists() {
        if let Ok(entries) = fs::read_dir(&loc_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.to_ascii_lowercase().ends_with(LOCATION_FILE_EXT) {
                    continue;
                }
                let full = entry.path();
                if !full.is_file() {
                    continue;
                }
                if let Ok(raw) = fs::read_to_string(&full) {
                    let clean = raw.trim_start_matches('\u{FEFF}');
                    if let Ok(parsed) = serde_json::from_str::<Value>(clean) {
                        if let Ok(hydrated) = hydrate_location_profile(&parsed, locale) {
                            profiles.push(to_location_profile_summary(&hydrated, &name));
                        }
                    }
                }
            }
        }
    }
    profiles.sort_by(|a, b| val_str(b, "updatedAt").cmp(val_str(a, "updatedAt")));
    json!({
        "success": true,
        "directory": loc_dir.to_string_lossy().to_string(),
        "writable": loc.writable,
        "profiles": profiles,
    })
}

pub fn save_location_profile(raw_profile: &Value, locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let disk_profile = prepare_location_profile_for_disk(raw_profile, locale);
    let pid = val_str(&disk_profile, "profileId");
    let lname = val_str(&disk_profile, "locationName");
    let (loc_dir, file_name, file_path) = resolve_safe_location_file_path(&loc.directory, pid, lname);

    if let Err(err) = fs::create_dir_all(&loc_dir) {
        let classified = classify_usb_write_error(
            &err,
            pick_locale_text(locale, "사용장소 보관 폴더 생성", "Create location storage folder"),
            locale,
        );
        return json!({
            "success": false,
            "writeProtected": classified.write_protected,
            "error": classified.message,
        });
    }

    let existing_matches = find_all_location_files_by_profile_id(&loc.directory, pid, locale);
    if !existing_matches.is_empty() && loc.writable {
        let reason = if pick_locale_text(locale, "ko", "en") == "en" {
            format!("Auto backup before editing location '{}'", lname)
        } else {
            format!("사용장소 '{}' 수정 직전 자동 백업", lname)
        };
        let _ = create_data_backup(
            &json!({
                "trigger": "auto_before_modify",
                "reason": reason,
            }),
            locale,
        );
    }

    let lock_path = loc_dir.join(".locations.lock");
    with_file_lock_sync(&lock_path, locale, || {
        let stale_aliases: Vec<PathBuf> = find_all_location_files_by_profile_id(&loc.directory, pid, locale)
            .into_iter()
            .filter(|cand| cand != &file_path)
            .collect();

        let wres = atomic_write_json(&file_path, &disk_profile, locale);
        if !wres.success {
            return json!({
                "success": false,
                "error": wres.error.unwrap_or_else(|| {
                    pick_locale_text(locale, "사용장소 프로필 저장에 실패했습니다.", "Failed to save location profile.").to_string()
                }),
            });
        }

        let verified_profile = match fs::read_to_string(&file_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Value>(raw.trim_start_matches('\u{FEFF}')).ok())
            .and_then(|parsed| hydrate_location_profile(&parsed, locale).ok())
        {
            Some(v) => v,
            None => {
                return json!({
                    "success": false,
                    "error": pick_locale_text(
                        locale,
                        "사용장소 프로필 저장 후 무결성 검증 실패",
                        "Location profile post-save integrity verification failed"
                    ),
                });
            }
        };

        for alias in stale_aliases {
            if alias.exists() {
                let _ = fs::remove_file(alias);
            }
        }

        let summary = to_location_profile_summary(&verified_profile, &file_name);
        json!({
            "success": true,
            "profile": verified_profile,
            "summary": summary,
            "filePath": file_path.to_string_lossy().to_string(),
        })
    })
}

pub fn load_location_profile(profile_id: &str, locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let matches = find_all_location_files_by_profile_id(&loc.directory, profile_id, locale);
    let Some(file_path) = matches.into_iter().next() else {
        return json!({
            "success": false,
            "error": pick_locale_text(
                locale,
                "해당 사용장소 프로필 파일을 찾을 수 없습니다.",
                "Location profile file not found."
            ),
        });
    };

    match fs::read_to_string(&file_path)
        .map_err(|e| e.to_string())
        .and_then(|raw| serde_json::from_str::<Value>(raw.trim_start_matches('\u{FEFF}')).map_err(|e| e.to_string()))
        .and_then(|parsed| hydrate_location_profile(&parsed, locale))
    {
        Ok(hydrated) => json!({
            "success": true,
            "profile": hydrated,
            "filePath": file_path.to_string_lossy().to_string(),
        }),
        Err(err) => json!({
            "success": false,
            "error": if pick_locale_text(locale, "ko", "en") == "en" {
                format!("Failed to read location profile: {}", err)
            } else {
                format!("사용장소 프로필 읽기 실패: {}", err)
            },
        }),
    }
}

pub fn delete_location_profile(profile_id: &str, locale: &str) -> Value {
    let loc = resolve_portable_location(locale);
    let loc_dir = loc.directory.join(LOCATIONS_DIR_NAME);

    let pre_matches = find_all_location_files_by_profile_id(&loc.directory, profile_id, locale);
    if !pre_matches.is_empty() && loc.writable {
        let mut loc_label = profile_id.to_string();
        if let Ok(raw) = fs::read_to_string(&pre_matches[0]) {
            if let Ok(parsed) = serde_json::from_str::<Value>(raw.trim_start_matches('\u{FEFF}')) {
                let ln = val_str(&parsed, "locationName");
                if !ln.is_empty() {
                    loc_label = ln.to_string();
                }
            }
        }
        let reason = if pick_locale_text(locale, "ko", "en") == "en" {
            format!("Auto backup before deleting location '{}'", loc_label)
        } else {
            format!("사용장소 '{}' 삭제 직전 자동 백업", loc_label)
        };
        let _ = create_data_backup(
            &json!({
                "trigger": "auto_before_delete",
                "reason": reason,
            }),
            locale,
        );
    }

    let lock_path = loc_dir.join(".locations.lock");
    with_file_lock_sync(&lock_path, locale, || {
        let matches = find_all_location_files_by_profile_id(&loc.directory, profile_id, locale);
        if matches.is_empty() {
            return json!({
                "success": false,
                "error": pick_locale_text(
                    locale,
                    "삭제할 사용장소 파일이 존재하지 않습니다.",
                    "Location profile file to delete does not exist."
                ),
            });
        }
        for match_path in matches {
            if match_path.exists() {
                if let Err(err) = fs::remove_file(&match_path) {
                    let classified = classify_usb_write_error(
                        &err,
                        pick_locale_text(locale, "사용장소 파일 삭제", "Delete location profile file"),
                        locale,
                    );
                    return json!({
                        "success": false,
                        "writeProtected": classified.write_protected,
                        "error": classified.message,
                    });
                }
            }
        }
        json!({ "success": true })
    })
}
