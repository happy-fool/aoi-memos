use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, LOCATION};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::error::Error as StdError;
use std::fs;
use std::io::{Cursor, Write};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

struct AppRuntimeState {
    close_to_tray: AtomicBool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeModeInfo {
    is_portable: bool,
    data_dir: String,
    exe_dir: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PortableUpdateProgress {
    progress: u8,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpResponsePayload {
    status: u16,
    ok: bool,
    body: String,
    content_type: String,
    final_url: String,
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

/// Detect whether the app is running in Portable mode.
/// Triggered when `portable.flag` / `portable.txt` or a `data` directory exists beside the executable,
/// or when the executable name contains "portable".
fn detect_portable_data_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let exe_dir = exe.parent()?;
    let stem_has_portable = exe
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase().contains("portable"))
        .unwrap_or(false);

    if exe_dir.join("portable.flag").exists()
        || exe_dir.join("portable.txt").exists()
        || exe_dir.join("data").is_dir()
        || stem_has_portable
    {
        Some(exe_dir.join("data"))
    } else {
        None
    }
}

fn resolve_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = if let Some(portable_dir) = detect_portable_data_dir() {
        portable_dir
    } else {
        app.path()
            .app_data_dir()
            .map_err(|e| format!("Cannot resolve app data dir: {e}"))?
    };

    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Cannot create data dir: {e}"))?;
    }
    Ok(dir)
}

static CLIENT_STRICT: OnceLock<reqwest::Client> = OnceLock::new();
static CLIENT_INSECURE: OnceLock<reqwest::Client> = OnceLock::new();

fn format_error_chain(err: &dyn StdError) -> String {
    let mut parts = vec![err.to_string()];
    let mut current = err.source();
    while let Some(src) = current {
        parts.push(src.to_string());
        current = src.source();
    }
    parts.join(" -> ")
}

fn get_shared_client(allow_insecure_tls: bool) -> Result<&'static reqwest::Client, String> {
    let cell = if allow_insecure_tls {
        &CLIENT_INSECURE
    } else {
        &CLIENT_STRICT
    };
    if let Some(c) = cell.get() {
        return Ok(c);
    }
    let built = reqwest::Client::builder()
        .danger_accept_invalid_certs(allow_insecure_tls)
        // Handle redirects manually so PATCH/DELETE preserve method, body, and Authorization on same-host redirects (e.g., http -> https)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(12))
        .user_agent(format!("AoiMemos/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {}", format_error_chain(&e)))?;
    let _ = cell.set(built);
    cell.get().ok_or_else(|| "HTTP 客户端初始化失败".to_string())
}

fn build_client(allow_insecure_tls: bool, timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .danger_accept_invalid_certs(allow_insecure_tls)
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(format!("AoiMemos/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {}", format_error_chain(&e)))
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
fn get_runtime_mode(app: AppHandle) -> Result<RuntimeModeInfo, String> {
    let is_portable = detect_portable_data_dir().is_some();
    let data_dir = resolve_data_dir(&app)?;
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_default();

    Ok(RuntimeModeInfo {
        is_portable,
        data_dir: data_dir.to_string_lossy().to_string(),
        exe_dir: exe_dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
fn open_data_dir(app: AppHandle) -> Result<(), String> {
    let dir = resolve_data_dir(&app)?;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn memos_http_request(payload: HttpRequestPayload) -> Result<HttpResponsePayload, String> {
    let client = get_shared_client(payload.allow_insecure_tls.unwrap_or(false))?;
    let method = reqwest::Method::from_bytes(payload.method.to_uppercase().as_bytes())
        .map_err(|e| format!("无效的 HTTP 方法: {e}"))?;
    let base_headers = parse_headers(payload.headers)?;
    let timeout = Duration::from_secs(payload.timeout_secs.unwrap_or(20));
    let body_opt = payload.body;

    let mut current_url = reqwest::Url::parse(&payload.url)
        .map_err(|e| format!("无效的请求地址 '{}': {e}", payload.url))?;

    for hop in 0..=5 {
        let mut req = client
            .request(method.clone(), current_url.clone())
            .headers(base_headers.clone())
            .timeout(timeout);
        if let Some(ref b) = body_opt {
            req = req.body(b.clone());
        }

        let resp = req.send().await.map_err(|e| {
            format!(
                "网络请求失败 ({} {}): {}",
                method,
                current_url,
                format_error_chain(&e)
            )
        })?;

        let status = resp.status();
        // Follow 301/302/303/307/308 redirects while preserving method, body, and Authorization for same-host redirects
        if matches!(status.as_u16(), 301 | 302 | 303 | 307 | 308) && hop < 5 {
            if let Some(loc_val) = resp.headers().get(LOCATION).and_then(|v| v.to_str().ok()) {
                if let Ok(next_url) = current_url.join(loc_val) {
                    let same_host = current_url.host_str() == next_url.host_str();
                    if same_host {
                        current_url = next_url;
                        continue;
                    }
                }
            }
        }

        let status_code = status.as_u16();
        let ok = status.is_success();
        let final_url = resp.url().to_string();
        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let body = resp
            .text()
            .await
            .map_err(|e| format!("读取响应体失败: {}", format_error_chain(&e)))?;

        return Ok(HttpResponsePayload {
            status: status_code,
            ok,
            body,
            content_type,
            final_url,
        });
    }

    Err(format!("重定向次数过多 ({} {})", method, current_url))
}

#[tauri::command]
async fn memos_http_upload(payload: HttpUploadPayload) -> Result<HttpResponsePayload, String> {
    let client = build_client(payload.allow_insecure_tls.unwrap_or(false), 60)?;
    let mut header_map = parse_headers(payload.headers)?;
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
    let final_url = resp.url().to_string();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read upload response: {e}"))?;

    Ok(HttpResponsePayload {
        status,
        ok,
        body,
        content_type,
        final_url,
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
        return Err(format!(
            "Asset request returned HTTP {}",
            resp.status().as_u16()
        ));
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

#[tauri::command]
async fn install_portable_update(app: AppHandle, download_url: String) -> Result<(), String> {
    if detect_portable_data_dir().is_none() {
        return Err("当前不是便携版运行模式".to_string());
    }
    if !download_url.starts_with("https://github.com/happy-fool/aoi-memos/releases/") {
        return Err("更新包地址不受信任，仅允许来自官方 GitHub Releases 的更新".to_string());
    }

    let cur_exe = std::env::current_exe().map_err(|e| format!("无法获取当前程序路径: {e}"))?;
    let exe_dir = cur_exe
        .parent()
        .ok_or_else(|| "无法获取当前程序目录".to_string())?;
    let staged_exe = exe_dir.join("aoi-memos.exe.new");

    let client = build_client(false, 180)?;
    let mut resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| format!("下载便携版更新包失败: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "下载便携版更新包返回错误 HTTP {}",
            resp.status().as_u16()
        ));
    }

    let total_bytes = resp.content_length();
    let mut zip_bytes: Vec<u8> = match total_bytes {
        Some(len) if len < 100 * 1024 * 1024 => Vec::with_capacity(len as usize),
        _ => Vec::new(),
    };
    let mut downloaded: u64 = 0;

    let _ = app.emit(
        "aoi:portable-update-progress",
        PortableUpdateProgress {
            progress: 0,
            downloaded_bytes: 0,
            total_bytes,
        },
    );

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("读取更新包数据失败: {e}"))?
    {
        zip_bytes.extend_from_slice(&chunk);
        downloaded += chunk.len() as u64;
        let pct = match total_bytes {
            Some(total) if total > 0 => ((downloaded.saturating_mul(95)) / total).min(95) as u8,
            _ => 50,
        };
        let _ = app.emit(
            "aoi:portable-update-progress",
            PortableUpdateProgress {
                progress: pct,
                downloaded_bytes: downloaded,
                total_bytes,
            },
        );
    }

    // Extract the updated executable from the portable zip archive
    let reader = Cursor::new(zip_bytes);
    let mut archive =
        zip::ZipArchive::new(reader).map_err(|e| format!("解压更新包失败: {e}"))?;

    let mut extracted = false;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("读取压缩包条目失败: {e}"))?;
        let name = entry
            .name()
            .map_err(|e| format!("读取压缩包条目名失败: {e}"))?
            .to_ascii_lowercase();
        if !entry.is_dir() && name.ends_with(".exe") {
            let mut out = fs::File::create(&staged_exe)
                .map_err(|e| format!("写入新版本程序失败: {e}"))?;
            std::io::copy(&mut entry, &mut out)
                .map_err(|e| format!("提取新版本程序失败: {e}"))?;
            out.flush().map_err(|e| format!("刷新文件失败: {e}"))?;
            extracted = true;
            break;
        }
    }

    if !extracted {
        return Err("更新压缩包中未找到可执行文件 (.exe)".to_string());
    }

    let _ = app.emit(
        "aoi:portable-update-progress",
        PortableUpdateProgress {
            progress: 100,
            downloaded_bytes: downloaded,
            total_bytes,
        },
    );

    // Launch detached PowerShell helper (UTF-16LE EncodedCommand handles all Unicode/Chinese paths safely)
    #[cfg(target_os = "windows")]
    {
        let pid = std::process::id();
        let escape_ps = |p: &PathBuf| p.to_string_lossy().replace('\'', "''");
        let ps_script = format!(
            "try {{ Wait-Process -Id {pid} -ErrorAction SilentlyContinue }} catch {{}}; \
             Start-Sleep -Milliseconds 400; \
             Move-Item -LiteralPath '{}' -Destination '{}' -Force; \
             Start-Process -FilePath '{}'",
            escape_ps(&staged_exe),
            escape_ps(&cur_exe),
            escape_ps(&cur_exe),
        );
        let utf16: Vec<u8> = ps_script
            .encode_utf16()
            .flat_map(|c| c.to_le_bytes())
            .collect();
        let encoded = BASE64.encode(utf16);

        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-ExecutionPolicy",
                "Bypass",
                "-EncodedCommand",
                &encoded,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("启动更新替换程序失败: {e}"))?;

        app.exit(0);
    }

    Ok(())
}

fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = resolve_data_dir(app)?;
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
    // In Portable mode, keep WebView2 profile & cache inside <exe_dir>\data\webview2
    if let Some(portable_data_dir) = detect_portable_data_dir() {
        let webview_dir = portable_data_dir.join("webview2");
        let _ = fs::create_dir_all(&webview_dir);
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &webview_dir);
    }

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
            let update_item =
                MenuItem::with_id(app, "check_update", "检查更新", true, None::<&str>)?;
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

            // Load persisted closeToTray preference immediately on startup so closing right after launch behaves accurately
            if let Ok(path) = store_path(app.handle()) {
                if let Ok(raw) = fs::read_to_string(path) {
                    if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                        if let Some(close_to_tray) = val
                            .get("settings")
                            .and_then(|s| s.get("closeToTray"))
                            .and_then(|v| v.as_bool())
                        {
                            app.state::<AppRuntimeState>()
                                .close_to_tray
                                .store(close_to_tray, Ordering::Relaxed);
                        }
                    }
                }
            }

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
                } else {
                    // Explicitly exit app so tray icon & background process terminate cleanly
                    api.prevent_close();
                    window.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_runtime_mode,
            open_data_dir,
            memos_http_request,
            memos_http_upload,
            memos_fetch_asset,
            install_portable_update,
            load_local_store,
            save_local_store,
            set_close_to_tray,
            show_main_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Aoi Memos");
}
