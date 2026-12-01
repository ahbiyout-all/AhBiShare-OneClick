use serde::Serialize;

pub struct LocaleState {
    pub current_locale: String,
    pub has_renderer_synced: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppLocaleInfo {
    pub os_locale: String,
    pub detected_locale: String,
    pub current_locale: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetAppLocaleResult {
    pub success: bool,
    pub current_locale: String,
}

pub fn normalize_app_locale(raw: &str) -> String {
    let val = raw.trim().to_ascii_lowercase();
    if val.is_empty() {
        return "en".to_string();
    }
    if val == "ko" || val.starts_with("ko-") || val.starts_with("ko_") {
        return "ko".to_string();
    }
    "en".to_string()
}

pub fn detect_system_os_locale() -> (String, String) {
    let mut candidates: Vec<String> = Vec::new();
    if let Some(sys) = sys_locale::get_locale() {
        let trimmed = sys.trim().to_string();
        if !trimmed.is_empty() {
            candidates.push(trimmed);
        }
    }
    for env_key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(val) = std::env::var(env_key) {
            let trimmed = val.trim().to_string();
            if !trimmed.is_empty() {
                candidates.push(trimmed);
            }
        }
    }
    let raw_locale = candidates
        .into_iter()
        .find(|s| !s.is_empty())
        .unwrap_or_else(|| "en-US".to_string());
    let detected = normalize_app_locale(&raw_locale);
    (raw_locale, detected)
}

pub fn pick_locale_text<'a>(locale: &str, ko_text: &'a str, en_text: &'a str) -> &'a str {
    if normalize_app_locale(locale) == "en" {
        en_text
    } else {
        ko_text
    }
}

pub fn format_locale_time() -> String {
    chrono::Local::now().format("%H:%M:%S").to_string()
}
