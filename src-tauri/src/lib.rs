use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

struct AppRuntimeState {
    close_to_tray: AtomicBool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpResponsePayload {
    status: u16,
    ok: bool,
    body: String,
    content_type: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HttpRequestPayload {
    url: String,
    method: String,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
    allow_insecure_tls: Option<bool>,
    timeout_secs: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HttpUploadPayload {
    url: String,
    headers: Option<HashMap<String, String>>,
    field_name: String,
    file_name: String,
    mime_type: String,
    bytes_base64: String,
    allow_insecure_tls: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FetchAssetPayload {
    url: String,
    headers: Option<HashMap<String, String>>,
    allow_insecure_tls: Option<bool>,
}

fn build_client(allow_insecure_tls: bool, timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .danger_accept_invalid_certs(allow_insecure_tls)
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(format!("AoiMemos/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))
}

fn parse_headers(headers: Option<HashMap<String, String>>) -> Result<HeaderMap, String> {
    let mut map = HeaderMap::new();
    if let Some(hdrs) = headers {
        for (k, v) in hdrs {
            let name = HeaderName::from_bytes(k.as_bytes())
                .map_err(|e| format!("Invalid header name '{k}': {e}"))?;
            let value = HeaderValue::from_str(&v)
                .map_err(|e| format!("Invalid header value for '{k}': {e}"))?;
            map.insert(name, value);
        }
    }
    Ok(map)
}

#[tauri::command]
async fn memos_http_request(payload: HttpRequestPayload) -> Result<HttpResponsePayload, String> {
    let client = build_client(
        payload.allow_insecure_tls.unwrap_or(false),
        payload.timeout_secs.unwrap_or(20),
    )?;
    let method = reqwest::Method::from_bytes(payload.method.to_uppercase().as_bytes())
        .map_err(|e| format!("Invalid HTTP method: {e}"))?;
    let header_map = parse_headers(payload.headers)?;

    let mut req = client.request(method, &payload.url).headers(header_map);
    if let Some(body) = payload.body {
        req = req.body(body);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network request failed: {e}"))?;

    let status = resp.status().as_u16();
    let ok = resp.status().is_success();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read response body: {e}"))?;

    Ok(HttpResponsePayload {
        status,
        ok,
        body,
        content_type,
    })
}

#[tauri::command]
async fn memos_http_upload(payload: HttpUploadPayload) -> Result<HttpResponsePayload, String> {
    let client = build_client(payload.allow_insecure_tls.unwrap_or(false), 60)?;
    let mut header_map = parse_headers(payload.headers)?;
    // Multipart sets its own Content-Type with boundary
    header_map.remove(reqwest::header::CONTENT_TYPE);

    let bytes = BASE64
        .decode(payload.bytes_base64.trim())
        .map_err(|e| format!("Failed to decode file data: {e}"))?;

    let part = reqwest::multipart::Part::bytes(bytes)
        .file_name(payload.file_name)
        .mime_str(&payload.mime_type)
        .map_err(|e| format!("Invalid mime type: {e}"))?;

    let form = reqwest::multipart::Form::new().part(payload.field_name, part);

    let resp = client
        .post(&payload.url)
        .headers(header_map)
        .multipart(form)
        .send()
        .await
        .map_err(|e| format!("Upload request failed: {e}"))?;

    let status = resp.status().as_u16();
    let ok = resp.status().is_success();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read upload response: {e}"))?;

    Ok(HttpResponsePayload {
        status,
        ok,
        body,
        content_type,
    })
}

#[tauri::command]
async fn memos_fetch_asset(payload: FetchAssetPayload) -> Result<String, String> {
    let client = build_client(payload.allow_insecure_tls.unwrap_or(false), 30)?;
    let header_map = parse_headers(payload.headers)?;

    let resp = client
        .get(&payload.url)
        .headers(header_map)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch asset: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Asset request returned HTTP {}", resp.status().as_u16()));
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .split(';')
        .next()
        .unwrap_or("application/octet-stream")
        .trim()
        .to_string();

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read asset bytes: {e}"))?;

    Ok(format!("data:{content_type};base64,{}", BASE64.encode(bytes)))
}

fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app data dir: {e}"))?;
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Cannot create app data dir: {e}"))?;
    }
    Ok(dir.join("aoi-memos-store.json"))
}

#[tauri::command]
fn load_local_store(app: AppHandle) -> Result<Option<String>, String> {
    let path = store_path(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    let content =
        fs::read_to_string(&path).map_err(|e| format!("Failed to read local store: {e}"))?;
    Ok(Some(content))
}

#[tauri::command]
fn save_local_store(app: AppHandle, data: String) -> Result<(), String> {
    let path = store_path(&app)?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, data).map_err(|e| format!("Failed to write temp store: {e}"))?;
    fs::rename(&tmp_path, &path).map_err(|e| format!("Failed to commit local store: {e}"))?;
    Ok(())
}

#[tauri::command]
fn set_close_to_tray(state: State<AppRuntimeState>, enabled: bool) {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    reveal_window(&app, false);
}

fn reveal_window(app: &AppHandle, emit_quick_capture: bool) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        if emit_quick_capture {
            let _ = window.emit("aoi:quick-capture", ());
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppRuntimeState {
            close_to_tray: AtomicBool::new(true),
        })
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            reveal_window(app, false);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .setup(|app| {
            let open_item = MenuItem::with_id(app, "open", "打开 Aoi Memos", true, None::<&str>)?;
            let quick_item = MenuItem::with_id(
                app,
                "quick_capture",
                "快速记录灵感",
                true,
                None::<&str>,
            )?;
            let update_item = MenuItem::with_id(app, "check_update", "检查更新", true, None::<&str>)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出程序", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[&open_item, &quick_item, &update_item, &separator, &quit_item],
            )?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .tooltip("Aoi Memos - 随手记录灵感")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => reveal_window(app, false),
                    "quick_capture" => reveal_window(app, true),
                    "check_update" => {
                        reveal_window(app, false);
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.emit("aoi:check-update", ());
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        reveal_window(tray.app_handle(), false);
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _tray = tray_builder.build(app)?;

            // Start minimized if launched via autostart with --minimized
            let start_minimized = std::env::args().any(|arg| arg == "--minimized");
            if start_minimized {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppRuntimeState>();
                if state.close_to_tray.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            memos_http_request,
            memos_http_upload,
            memos_fetch_asset,
            load_local_store,
            save_local_store,
            set_close_to_tray,
            show_main_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Aoi Memos");
}
