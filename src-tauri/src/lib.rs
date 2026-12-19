mod locale;
mod net;
mod ps;
mod store;
mod updater;

use locale::{
    detect_system_os_locale, normalize_app_locale, pick_locale_text, AppLocaleInfo, LocaleState,
    SetAppLocaleResult,
};
use net::LegacyScriptFileInput;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{webview::NewWindowResponse, AppHandle, Manager, State, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::Mutex as AsyncMutex;
use updater::UpdaterState;

pub struct AppState {
    pub locale: Mutex<LocaleState>,
    pub store_lock: AsyncMutex<()>,
    pub updater: UpdaterState,
}

impl AppState {
    fn current_locale(&self) -> String {
        self.locale.lock().unwrap().current_locale.clone()
    }
}

#[tauri::command]
fn get_app_locale_info(state: State<'_, AppState>) -> AppLocaleInfo {
    let (os_locale, detected) = detect_system_os_locale();
    let mut guard = state.locale.lock().unwrap();
    if !guard.has_renderer_synced {
        guard.current_locale = normalize_app_locale(&detected);
    }
    AppLocaleInfo {
        os_locale,
        detected_locale: detected,
        current_locale: guard.current_locale.clone(),
    }
}

#[tauri::command]
fn set_app_locale(state: State<'_, AppState>, locale: String) -> SetAppLocaleResult {
    let next = normalize_app_locale(&locale);
    let mut guard = state.locale.lock().unwrap();
    guard.current_locale = next.clone();
    guard.has_renderer_synced = true;
    SetAppLocaleResult {
        success: true,
        current_locale: next,
    }
}

#[tauri::command]
async fn run_powershell(state: State<'_, AppState>, script: String) -> Result<ps::PowerShellResult, String> {
    let locale = state.current_locale();
    let res = ps::execute_powershell_script(&script, 45000, &locale).await;
    if !res.success {
        let host_name = net::get_local_hostname();
        let detail = if !res.error.is_empty() {
            &res.error
        } else if !res.output.is_empty() {
            &res.output
        } else {
            pick_locale_text(&locale, "오류 세부 내용 없음", "No error details")
        };
        let summary_prefix = pick_locale_text(&locale, "PowerShell 실행 오류:", "PowerShell error:");
        let summary = format!(
            "{} {}",
            summary_prefix,
            detail.chars().take(320).collect::<String>()
        );
        let _guard = state.store_lock.lock().await;
        let _ = store::append_app_log(
            &json!({
                "role": "PowerShell",
                "hostName": host_name,
                "status": "error",
                "summary": summary,
            }),
            &locale,
        );
    }
    Ok(res)
}

#[tauri::command]
async fn select_folder(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let locale = state.current_locale();
    Ok(net::select_folder(&app, &locale).await)
}

#[tauri::command]
fn open_path(target_path: String) -> Value {
    net::open_path(&target_path)
}

#[tauri::command]
async fn create_network_shortcut(
    state: State<'_, AppState>,
    target_host: String,
    share_name: Option<String>,
    host_name: Option<String>,
) -> Result<Value, String> {
    let locale = state.current_locale();
    Ok(net::create_network_shortcut(&target_host, share_name, host_name, &locale).await)
}

#[tauri::command]
fn get_local_network_info() -> net::LocalNetworkInfo {
    net::get_local_network_details()
}

#[tauri::command]
async fn scan_lan_peers(
    state: State<'_, AppState>,
    subnet_prefix: Option<String>,
) -> Result<Value, String> {
    let locale = state.current_locale();
    Ok(net::scan_lan_peers(subnet_prefix, &locale).await)
}

#[tauri::command]
async fn ping_host(state: State<'_, AppState>, target: String) -> Result<Value, String> {
    let locale = state.current_locale();
    Ok(net::ping_host(&target, &locale).await)
}

#[tauri::command]
async fn get_portable_status(state: State<'_, AppState>) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::get_portable_status(&locale))
}

#[tauri::command]
async fn load_portable_data(state: State<'_, AppState>) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::load_portable_data(&locale))
}

#[tauri::command]
async fn save_portable_data(state: State<'_, AppState>, document: Value) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::save_portable_data(&document, &locale))
}

#[tauri::command]
async fn append_app_log(state: State<'_, AppState>, entry: Value) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::append_app_log(&entry, &locale))
}

#[tauri::command]
async fn get_app_log_info(state: State<'_, AppState>, limit: Option<usize>) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::get_app_log_info(limit, &locale))
}

#[tauri::command]
async fn list_data_backups(state: State<'_, AppState>) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::list_data_backups(&locale))
}

#[tauri::command]
async fn create_data_backup(state: State<'_, AppState>, options: Option<Value>) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::create_data_backup(&options.unwrap_or_else(|| json!({})), &locale))
}

#[tauri::command]
async fn restore_data_backup(state: State<'_, AppState>, payload: Value) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::restore_data_backup(&payload, &locale))
}

#[tauri::command]
async fn delete_data_backup(state: State<'_, AppState>, payload: Value) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::delete_data_backup(&payload, &locale))
}

#[tauri::command]
async fn open_backup_folder(state: State<'_, AppState>) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::open_backup_folder(&locale))
}

#[tauri::command]
fn open_license_folder(state: State<'_, AppState>) -> Value {
    let locale = state.current_locale();
    store::open_license_folder(&locale)
}

#[tauri::command]
async fn trigger_system_reboot(state: State<'_, AppState>) -> Result<Value, String> {
    let locale = state.current_locale();
    Ok(net::trigger_system_reboot(&locale).await)
}

#[tauri::command]
async fn save_legacy_scripts(
    app: AppHandle,
    state: State<'_, AppState>,
    folder_name: Option<String>,
    files: Vec<LegacyScriptFileInput>,
) -> Result<Value, String> {
    let locale = state.current_locale();
    Ok(net::save_legacy_scripts(&app, folder_name, files, &locale).await)
}

#[tauri::command]
async fn list_location_profiles(state: State<'_, AppState>) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::list_location_profiles(&locale))
}

#[tauri::command]
async fn save_location_profile(state: State<'_, AppState>, profile: Value) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::save_location_profile(&profile, &locale))
}

#[tauri::command]
async fn load_location_profile(
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::load_location_profile(&profile_id, &locale))
}

#[tauri::command]
async fn delete_location_profile(
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<Value, String> {
    let locale = state.current_locale();
    let _guard = state.store_lock.lock().await;
    Ok(store::delete_location_profile(&profile_id, &locale))
}

#[tauri::command]
async fn export_location_profile_file(
    app: AppHandle,
    state: State<'_, AppState>,
    profile: Value,
) -> Result<Value, String> {
    let locale = state.current_locale();
    let disk_profile = store::prepare_location_profile_for_disk(&profile, &locale);
    let loc = store::resolve_portable_location(&locale);
    let default_dir = if loc.writable {
        loc.directory.join(store::LOCATIONS_DIR_NAME)
    } else {
        app.path()
            .document_dir()
            .unwrap_or_else(|_| loc.directory.clone())
    };
    let _ = std::fs::create_dir_all(&default_dir);

    let pid = disk_profile
        .get("profileId")
        .and_then(|v| v.as_str())
        .unwrap_or("location");
    let lname = disk_profile
        .get("locationName")
        .and_then(|v| v.as_str())
        .unwrap_or("Location");
    let default_name = format!("{}.location.json", pid);

    let title = pick_locale_text(&locale, "사용장소 프로필(.json) 내보내기", "Export Location Profile (.json)")
        .to_string();
    let filter_label = pick_locale_text(
        &locale,
        "AhBiShare 사용장소 프로필 (*.json)",
        "AhBiShare Location Profile (*.json)",
    )
    .to_string();

    let app_c = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        app_c
            .dialog()
            .file()
            .set_title(&title)
            .set_directory(&default_dir)
            .set_file_name(&default_name)
            .add_filter(&filter_label, &["json"])
            .blocking_save_file()
    })
    .await
    .ok()
    .flatten();

    let Some(target_path): Option<PathBuf> = picked.and_then(|fp| fp.into_path().ok()) else {
        return Ok(json!({
            "success": false,
            "canceled": true,
            "message": pick_locale_text(&locale, "프로필 파일 내보내기가 취소되었습니다.", "Profile file export was cancelled."),
        }));
    };

    let write_res = store::atomic_write_json(&target_path, &disk_profile, &locale);
    if !write_res.success {
        let err_msg = write_res.error.unwrap_or_default();
        return Ok(json!({
            "success": false,
            "writeProtected": write_res.write_protected,
            "error": err_msg,
            "message": if pick_locale_text(&locale, "ko", "en") == "en" {
                format!("File save failed: {}", err_msg)
            } else {
                format!("파일 저장 실패: {}", err_msg)
            },
        }));
    }

    Ok(json!({
        "success": true,
        "filePath": target_path.to_string_lossy().to_string(),
        "message": if pick_locale_text(&locale, "ko", "en") == "en" {
            format!("Exported location profile '{}' to file.", lname)
        } else {
            format!("사용장소 '{}' 프로필을 파일로 내보냈습니다.", lname)
        },
    }))
}

#[tauri::command]
async fn import_location_profile_file(
    app: AppHandle,
    state: State<'_, AppState>,
    save_to_catalog: Option<bool>,
) -> Result<Value, String> {
    let locale = state.current_locale();
    let should_save = save_to_catalog.unwrap_or(true);
    let loc = store::resolve_portable_location(&locale);
    let default_dir = loc.directory.join(store::LOCATIONS_DIR_NAME);

    let title = pick_locale_text(&locale, "사용장소 프로필(.json) 불러오기", "Import Location Profile (.json)")
        .to_string();
    let filter_label = pick_locale_text(
        &locale,
        "AhBiShare 사용장소 프로필 (*.json)",
        "AhBiShare Location Profile (*.json)",
    )
    .to_string();

    let app_c = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        let mut builder = app_c
            .dialog()
            .file()
            .set_title(&title)
            .add_filter(&filter_label, &["json"]);
        if default_dir.exists() {
            builder = builder.set_directory(&default_dir);
        }
        builder.blocking_pick_file()
    })
    .await
    .ok()
    .flatten();

    let Some(selected_path): Option<PathBuf> = picked.and_then(|fp| fp.into_path().ok()) else {
        return Ok(json!({
            "success": false,
            "canceled": true,
            "message": pick_locale_text(&locale, "프로필 파일 선택이 취소되었습니다.", "Profile file selection was cancelled."),
        }));
    };

    let parsed = match std::fs::read_to_string(&selected_path)
        .map_err(|e| e.to_string())
        .and_then(|raw| {
            serde_json::from_str::<Value>(raw.trim_start_matches('\u{FEFF}')).map_err(|e| e.to_string())
        })
        .and_then(|v| store::hydrate_location_profile(&v, &locale))
    {
        Ok(h) => h,
        Err(err) => {
            return Ok(json!({
                "success": false,
                "message": if pick_locale_text(&locale, "ko", "en") == "en" {
                    format!("Location file import failed: {}", err)
                } else {
                    format!("사용장소 파일 불러오기 실패: {}", err)
                },
            }));
        }
    };

    let mut result_profile = parsed;
    let mut saved_to_catalog = false;
    let mut save_error: Option<String> = None;

    if should_save {
        let _guard = state.store_lock.lock().await;
        let save_res = store::save_location_profile(&result_profile, &locale);
        if save_res.get("success").and_then(|v| v.as_bool()) == Some(true) {
            saved_to_catalog = true;
            if let Some(p) = save_res.get("profile") {
                result_profile = p.clone();
            }
        } else if let Some(err) = save_res.get("error").and_then(|v| v.as_str()) {
            save_error = Some(err.to_string());
        }
    }

    let lname = result_profile
        .get("locationName")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let mut out = json!({
        "success": true,
        "profile": result_profile,
        "filePath": selected_path.to_string_lossy().to_string(),
        "savedToCatalog": saved_to_catalog,
        "message": if pick_locale_text(&locale, "ko", "en") == "en" {
            format!("Imported location profile '{}'.", lname)
        } else {
            format!("사용장소 '{}' 프로필을 가져왔습니다.", lname)
        },
    });
    if let Some(se) = save_error {
        if let Some(obj) = out.as_object_mut() {
            obj.insert("saveError".into(), json!(se));
        }
    }
    Ok(out)
}

#[tauri::command]
async fn check_github_updates(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let locale = state.current_locale();
    let ver = app.package_info().version.to_string();
    Ok(updater::check_github_updates(&ver, &locale).await)
}

#[tauri::command]
fn open_external_url(state: State<'_, AppState>, url: String) -> Value {
    let locale = state.current_locale();
    updater::open_external_url(&url, &locale)
}

#[tauri::command]
fn get_update_runtime_info(app: AppHandle, state: State<'_, AppState>) -> Value {
    let locale = state.current_locale();
    let ver = app.package_info().version.to_string();
    updater::get_update_runtime_info(&ver, &locale)
}

#[tauri::command]
async fn install_portable_update(
    app: AppHandle,
    state: State<'_, AppState>,
    download_url: String,
    asset_name: String,
    expected_size: Option<u64>,
) -> Result<Value, String> {
    let locale = state.current_locale();
    let ver = app.package_info().version.to_string();
    Ok(updater::install_portable_update(
        &app,
        &state.updater,
        &ver,
        &download_url,
        &asset_name,
        expected_size.unwrap_or(0),
        &locale,
    )
    .await)
}

#[tauri::command]
fn cancel_portable_update(app: AppHandle, state: State<'_, AppState>) -> Value {
    let locale = state.current_locale();
    updater::cancel_portable_update(&app, &state.updater, &locale)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let (_os_loc, detected) = detect_system_os_locale();
    let init_locale = normalize_app_locale(&detected);

    let app_state = AppState {
        locale: Mutex::new(LocaleState {
            current_locale: init_locale.clone(),
            has_renderer_synced: false,
        }),
        store_lock: AsyncMutex::new(()),
        updater: UpdaterState::default(),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(app_state)
        .setup(move |app| {
            let ver = app.package_info().version.to_string();
            let loc = store::resolve_portable_location(&init_locale);
            let host_name = net::get_local_hostname();
            let summary = if init_locale == "en" {
                format!(
                    "AhBi_Share_OneClick Lite v{} started (mode: {}, path: {})",
                    ver,
                    loc.mode,
                    loc.directory.display()
                )
            } else {
                format!(
                    "AhBi_Share_OneClick Lite v{} 시작 (모드: {}, 경로: {})",
                    ver,
                    loc.mode,
                    loc.directory.display()
                )
            };
            let _ = store::append_app_log(
                &json!({
                    "role": pick_locale_text(&init_locale, "시스템", "System"),
                    "hostName": host_name,
                    "status": "info",
                    "summary": summary,
                }),
                &init_locale,
            );

            if let Some(win_cfg) = app.config().app.windows.first().cloned() {
                WebviewWindowBuilder::from_config(app.handle(), &win_cfg)?
                    .on_navigation(|url| {
                        let scheme = url.scheme();
                        let host = url.host_str().unwrap_or("");
                        if scheme == "tauri" || scheme == "about" {
                            return true;
                        }
                        if (scheme == "http" || scheme == "https")
                            && (host == "tauri.localhost"
                                || host == "127.0.0.1"
                                || host == "localhost")
                        {
                            return true;
                        }
                        if scheme == "http" || scheme == "https" {
                            let _ = updater::open_external_url(url.as_str(), "ko");
                        }
                        false
                    })
                    .on_new_window(|url, _features| {
                        let scheme = url.scheme();
                        if scheme == "http" || scheme == "https" {
                            let _ = updater::open_external_url(url.as_str(), "ko");
                        }
                        NewWindowResponse::Deny
                    })
                    .build()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            run_powershell,
            select_folder,
            open_path,
            create_network_shortcut,
            get_local_network_info,
            scan_lan_peers,
            ping_host,
            get_portable_status,
            load_portable_data,
            save_portable_data,
            append_app_log,
            get_app_log_info,
            list_data_backups,
            create_data_backup,
            restore_data_backup,
            delete_data_backup,
            open_backup_folder,
            open_license_folder,
            trigger_system_reboot,
            save_legacy_scripts,
            list_location_profiles,
            save_location_profile,
            load_location_profile,
            delete_location_profile,
            export_location_profile_file,
            import_location_profile_file,
            check_github_updates,
            open_external_url,
            get_update_runtime_info,
            install_portable_update,
            cancel_portable_update,
            get_app_locale_info,
            set_app_locale,
        ])
        .run(tauri::generate_context!())
        .expect("error while running AhBi_Share_OneClick Lite");
}
