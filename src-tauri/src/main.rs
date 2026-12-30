// Windows 正式發行版隱藏黑色命令列視窗
// Hide console window on Windows release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use encoding_rs::{BIG5, UTF_16BE, UTF_16LE};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::menu::{CheckMenuItemBuilder, Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, State};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

static IMAGE_SEQ: AtomicU64 = AtomicU64::new(1);

const MAX_TEXT_FILE_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
struct SaveResult {
    name: String,
    lossy: bool,
    mtime_ms: u64,
}

/// 傳遞至前端的 Markdown 檔案資料模型（含真實換行格式、字元編碼與磁碟修改時間）
/// File payload serialized to the frontend, including detected EOL, encoding, and disk mtime.
#[derive(Debug, Clone, Serialize)]
struct FilePayload {
    path: String,
    name: String,
    content: String,
    eol: String,
    encoding: String,
    mtime_ms: u64,
}

/// 真可攜設定檔模型（存放於 NanoMD.exe 同目錄 NanoMD.json，唯讀時退回 %APPDATA%\NanoMD\NanoMD.json）
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
struct PortableConfig {
    lang: String,
    theme: String,
    mode: String,
    show_toolbar: bool,
    show_line_numbers: bool,
    auto_pair: bool,
    auto_reload: bool,
    font_scale: f64,
    outline_width: u32,
    split_ratio: f64,
}

impl Default for PortableConfig {
    fn default() -> Self {
        Self {
            lang: "zh-TW".to_string(),
            theme: "auto".to_string(),
            mode: "read".to_string(),
            show_toolbar: false,
            show_line_numbers: false,
            auto_pair: true,
            auto_reload: true,
            font_scale: 1.0,
            outline_width: 230,
            split_ratio: 50.0,
        }
    }
}

fn file_mtime_millis(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn is_dir_writable(dir: &Path) -> bool {
    let probe = dir.join(".nanomd_write_probe.tmp");
    if fs::write(&probe, b"1").is_ok() {
        let _ = fs::remove_file(&probe);
        true
    } else {
        false
    }
}

fn resolve_portable_config_path() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidate = dir.join("NanoMD.json");
            if candidate.is_file() || is_dir_writable(dir) {
                return candidate;
            }
        }
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("NanoMD").join("NanoMD.json");
    }
    PathBuf::from("NanoMD.json")
}

fn load_config_from_path(path: &Path) -> PortableConfig {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<PortableConfig>(&raw).ok())
        .unwrap_or_default()
}

fn save_config_to_path(path: &Path, cfg: &PortableConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent).map_err(|err| format!("建立設定目錄失敗：{}", err))?;
        }
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|err| format!("序列化設定失敗：{}", err))?;
    fs::write(path, json.as_bytes()).map_err(|err| format!("寫入設定檔失敗：{}", err))
}

#[tauri::command]
fn load_portable_config() -> PortableConfig {
    let path = resolve_portable_config_path();
    if path.is_file() {
        return load_config_from_path(&path);
    }
    let default_cfg = PortableConfig::default();
    let _ = save_config_to_path(&path, &default_cfg);
    default_cfg
}

#[tauri::command]
fn save_portable_config(config: PortableConfig) -> Result<(), String> {
    let path = resolve_portable_config_path();
    save_config_to_path(&path, &config)
}

#[tauri::command]
fn get_file_mtime_ms(path: String) -> Result<u64, String> {
    let trimmed = path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err("路徑不可為空".to_string());
    }
    let p = Path::new(trimmed);
    if !p.is_file() {
        return Err("檔案不存在".to_string());
    }
    Ok(file_mtime_millis(p))
}

/// 應用程式啟動時捕獲的命令列目標檔案路徑
/// Initial file path captured from CLI arguments (e.g., double-clicking a .md file).
struct StartupFileState(Mutex<Option<String>>);

/// 從路徑中萃取檔名，若無法解析則回傳預設名稱
/// Extract display filename from a filesystem path.
fn extract_file_name(path: &Path) -> String {
    path.file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("未命名.md")
        .to_string()
}

/// 偵測位元組編碼並解碼為 Rust UTF-8 字串
/// Detect byte encoding (UTF-8 BOM / UTF-16 LE / UTF-16 BE / UTF-8 / Big5) and decode.
fn detect_encoding_and_decode(bytes: &[u8]) -> (String, String) {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        let text = String::from_utf8_lossy(&bytes[3..]).into_owned();
        return ("UTF-8 BOM".to_string(), text);
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let (decoded, _, _) = UTF_16LE.decode(&bytes[2..]);
        return ("UTF-16 LE".to_string(), decoded.into_owned());
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let (decoded, _, _) = UTF_16BE.decode(&bytes[2..]);
        return ("UTF-16 BE".to_string(), decoded.into_owned());
    }
    if let Ok(utf8_str) = std::str::from_utf8(bytes) {
        return ("UTF-8".to_string(), utf8_str.to_string());
    }

    // 非合法 UTF-8 時以繁體中文常見 Big5 (CP950) 解碼
    let (decoded, _, _) = BIG5.decode(bytes);
    ("Big5".to_string(), decoded.into_owned())
}

/// 偵測文字中的主要換行格式（CRLF / LF / CR）
/// Detect dominant line ending style (CRLF, LF, or CR) from decoded text.
fn detect_eol(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut crlf_count: usize = 0;
    let mut lf_count: usize = 0;
    let mut cr_count: usize = 0;
    let mut i: usize = 0;

    while i < bytes.len() {
        match bytes[i] {
            b'\r' => {
                if i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
                    crlf_count += 1;
                    i += 2;
                    continue;
                }
                cr_count += 1;
            }
            b'\n' => {
                lf_count += 1;
            }
            _ => {}
        }
        i += 1;
    }

    if crlf_count == 0 && lf_count == 0 && cr_count == 0 {
        return "CRLF".to_string();
    }
    if crlf_count >= lf_count && crlf_count >= cr_count {
        "CRLF".to_string()
    } else if lf_count >= cr_count {
        "LF".to_string()
    } else {
        "CR".to_string()
    }
}

/// 將文字換行統一轉換為指定格式（CRLF / LF / CR）
/// Normalize line endings and apply target EOL format.
fn apply_eol(text: &str, eol: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    match eol.to_uppercase().as_str() {
        "CRLF" => normalized.replace('\n', "\r\n"),
        "CR" => normalized.replace('\n', "\r"),
        _ => normalized,
    }
}

/// 依指定字元編碼將文字編碼為位元組序列，並回傳是否發生不可編碼降級（例如 Big5 遇 Emoji）
/// Encode text into raw bytes and report whether any unmappable characters were replaced.
fn encode_text(text: &str, encoding: &str) -> Result<(Vec<u8>, bool), String> {
    match encoding.to_uppercase().as_str() {
        "UTF-8" | "UTF8" => Ok((text.as_bytes().to_vec(), false)),
        "UTF-8 BOM" | "UTF8 BOM" => {
            let mut out = Vec::with_capacity(3 + text.len());
            out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            out.extend_from_slice(text.as_bytes());
            Ok((out, false))
        }
        "BIG5" | "CP950" => {
            let (cow, _, had_errors) = BIG5.encode(text);
            Ok((cow.into_owned(), had_errors))
        }
        "UTF-16 LE" | "UTF16LE" => {
            let mut out = Vec::with_capacity(2 + text.len() * 2);
            out.extend_from_slice(&[0xFF, 0xFE]);
            for unit in text.encode_utf16() {
                out.extend_from_slice(&unit.to_le_bytes());
            }
            Ok((out, false))
        }
        "UTF-16 BE" | "UTF16BE" => {
            let mut out = Vec::with_capacity(2 + text.len() * 2);
            out.extend_from_slice(&[0xFE, 0xFF]);
            for unit in text.encode_utf16() {
                out.extend_from_slice(&unit.to_be_bytes());
            }
            Ok((out, false))
        }
        other => Err(format!("不支援的存檔編碼：{}", other)),
    }
}

/// 檢查位元組是否為二進位檔（排除合法 UTF-16 BOM）
fn looks_like_binary(bytes: &[u8]) -> bool {
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return false;
    }
    let sample_len = bytes.len().min(8192);
    bytes[..sample_len].contains(&0x00)
}

/// 安全讀取本機文字／Markdown 檔案，防護超大檔與二進位檔，自動偵測編碼與換行格式
/// Safely read a local text/Markdown file with size & binary guards.
fn load_file_payload(raw_path: &str) -> Result<FilePayload, String> {
    let trimmed = raw_path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err("檔案路徑不可為空".to_string());
    }

    let path = PathBuf::from(trimmed);
    if !path.is_file() {
        return Err(format!("找不到目標檔案：{}", trimmed));
    }

    let meta = fs::metadata(&path).map_err(|err| format!("無法讀取檔案屬性：{}", err))?;
    if meta.len() > MAX_TEXT_FILE_BYTES {
        return Err("檔案超過 20 MB 上限，為避免卡頓已拒絕開啟".to_string());
    }

    let raw_bytes = fs::read(&path).map_err(|err| format!("讀取檔案失敗：{}", err))?;
    if looks_like_binary(&raw_bytes) {
        return Err("偵測為二進位檔案（非純文字或 Markdown），已拒絕開啟以防止亂碼毀檔".to_string());
    }
    let (encoding, decoded) = detect_encoding_and_decode(&raw_bytes);
    let eol = detect_eol(&decoded);

    let mtime_ms = file_mtime_millis(&path);
    let canonical = fs::canonicalize(&path).unwrap_or(path);
    let clean_path = canonical
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_string();

    Ok(FilePayload {
        name: extract_file_name(&canonical),
        path: clean_path,
        content: decoded,
        eol,
        encoding,
        mtime_ms,
    })
}

/// 安全寫入本機文字／Markdown 檔案（依指定換行與編碼轉換後寫出）
/// Safely write text to a file using the requested EOL style and character encoding.
fn save_file_content(
    raw_path: &str,
    content: &str,
    eol: &str,
    encoding: &str,
) -> Result<SaveResult, String> {
    let trimmed = raw_path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err("儲存路徑不可為空".to_string());
    }

    let path = PathBuf::from(trimmed);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent).map_err(|err| format!("建立目錄失敗：{}", err))?;
        }
    }

    let formatted = apply_eol(content, eol);
    let (encoded_bytes, lossy) = encode_text(&formatted, encoding)?;

    // 以完整檔名附加唯一後綴建立暫存檔，避免無副檔名或同名碰撞
    let mut tmp_os = path.as_os_str().to_os_string();
    tmp_os.push(".nanomd.tmp");
    let tmp_path = PathBuf::from(tmp_os);
    fs::write(&tmp_path, &encoded_bytes)
        .map_err(|err| format!("寫入暫存檔失敗：{}", err))?;

    if let Err(_rename_err) = fs::rename(&tmp_path, &path) {
        let write_res = fs::write(&path, &encoded_bytes);
        let _ = fs::remove_file(&tmp_path);
        write_res.map_err(|err| format!("儲存檔案失敗：{}", err))?;
    }

    Ok(SaveResult {
        name: extract_file_name(&path),
        lossy,
        mtime_ms: file_mtime_millis(&path),
    })
}

/// 取得透過雙擊 .md 或命令列啟動時傳入的初始檔案
/// Retrieve initial file passed via CLI args on application launch.
#[tauri::command]
fn get_initial_file(state: State<'_, StartupFileState>) -> Result<Option<FilePayload>, String> {
    let maybe_path = {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "啟動狀態鎖定失敗".to_string())?;
        guard.take()
    };

    match maybe_path {
        Some(path_str) => load_file_payload(&path_str).map(Some),
        None => Ok(None),
    }
}

/// 讀取指定路徑的 Markdown 檔案
/// Read a Markdown file at the specified path.
#[tauri::command]
fn read_markdown_file(path: String) -> Result<FilePayload, String> {
    load_file_payload(&path)
}

/// 儲存 Markdown 內容至指定路徑（支援自訂換行符號與字元編碼）
/// Save Markdown content to the specified path with target EOL and encoding.
#[tauri::command]
fn write_markdown_file(
    path: String,
    content: String,
    eol: Option<String>,
    encoding: Option<String>,
) -> Result<SaveResult, String> {
    let target_eol = eol.unwrap_or_else(|| "CRLF".to_string());
    let target_encoding = encoding.unwrap_or_else(|| "UTF-8".to_string());
    save_file_content(&path, &content, &target_eol, &target_encoding)
}

/// 零外部依賴之 RFC 4648 Base64 編碼器（供本地圖片安全預覽使用）
fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

/// 零外部依賴之 UTF-8 Percent-Decode（還原 %20 與中文圖片路徑）
fn percent_decode_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let h1 = (bytes[i + 1] as char).to_digit(16);
            let h2 = (bytes[i + 2] as char).to_digit(16);
            if let (Some(a), Some(b)) = (h1, h2) {
                out.push(((a << 4) | b) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// 將剪貼簿圖片安全寫入文件同目錄下之 `assets/` 資料夾，回傳相對路徑 `./assets/...`
fn save_image_to_assets(doc_path: &str, bytes: &[u8], ext: &str) -> Result<String, String> {
    if bytes.is_empty() {
        return Err("剪貼簿圖片資料為空".to_string());
    }
    if bytes.len() > 15 * 1024 * 1024 {
        return Err("圖片大小超過 15 MB 上限".to_string());
    }
    let trimmed = doc_path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err("請先按 Ctrl+S 儲存此 Markdown 檔案，系統才能將截圖存入同目錄的 assets 資料夾".to_string());
    }
    let doc = PathBuf::from(trimmed);
    let parent = doc
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| "無法解析文件所在目錄".to_string())?;

    let safe_ext = match ext.to_lowercase().as_str() {
        "jpg" | "jpeg" => "jpg",
        "webp" => "webp",
        "gif" => "gif",
        _ => "png",
    };

    let assets_dir = parent.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|err| format!("建立 assets 目錄失敗：{}", err))?;

    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = IMAGE_SEQ.fetch_add(1, Ordering::Relaxed);
    let file_name = format!("img_{}_{}.{}", millis, seq, safe_ext);
    let target = assets_dir.join(&file_name);
    fs::write(&target, bytes).map_err(|err| format!("寫入截圖失敗：{}", err))?;

    Ok(format!("./assets/{}", file_name))
}

/// 讀取相對於 Markdown 文件目錄內之本地圖片（嚴格封鎖絕對路徑與 `..` 路徑遍歷）
fn load_local_image_data_url(doc_path: &str, rel_path: &str) -> Result<String, String> {
    let trimmed_doc = doc_path.trim().trim_matches('"');
    let decoded_rel = percent_decode_utf8(rel_path.trim());
    if trimmed_doc.is_empty() || decoded_rel.is_empty() {
        return Err("圖片路徑無效".to_string());
    }
    let lower_rel = decoded_rel.to_lowercase();
    if lower_rel.starts_with("http://")
        || lower_rel.starts_with("https://")
        || lower_rel.starts_with("data:")
    {
        return Err("非本地相對路徑".to_string());
    }

    // 去除查詢參數或錨點並只剝除單一前導 ./ 或 .\
    let no_query = decoded_rel.split(['?', '#']).next().unwrap_or("");
    let clean_rel = no_query
        .strip_prefix("./")
        .or_else(|| no_query.strip_prefix(".\\"))
        .unwrap_or(no_query);

    let rel_p = Path::new(clean_rel);
    if rel_p.is_absolute()
        || rel_p
            .components()
            .any(|c| matches!(c, Component::ParentDir | Component::RootDir | Component::Prefix(_)))
    {
        return Err("基於資安防護，僅允許讀取目前文件目錄內的相對圖片路徑".to_string());
    }

    let doc_dir = PathBuf::from(trimmed_doc)
        .parent()
        .map(|p| p.to_path_buf())
        .ok_or_else(|| "無法解析文件目錄".to_string())?;

    let canon_doc_dir = fs::canonicalize(&doc_dir).map_err(|_| "無法解析文件目錄".to_string())?;
    let candidate = canon_doc_dir.join(rel_p);
    let canon_candidate = fs::canonicalize(&candidate).map_err(|_| "找不到本地圖片".to_string())?;

    if !canon_candidate.starts_with(&canon_doc_dir) || !canon_candidate.is_file() {
        return Err("圖片超出文件目錄安全邊界".to_string());
    }

    let mime = match canon_candidate
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => return Err("不支援的圖片格式".to_string()),
    };

    let raw = fs::read(&canon_candidate).map_err(|err| format!("讀取圖片失敗：{}", err))?;
    if raw.len() > 15 * 1024 * 1024 {
        return Err("圖片過大無法預覽".to_string());
    }
    Ok(format!("data:{};base64,{}", mime, encode_base64(&raw)))
}

/// 僅允許以作業系統預設瀏覽器安全開啟 http/https 外部連結（拒絕 file:/javascript: 等協定）
#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("僅允許開啟 http 或 https 外部連結".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("連結格式無效".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(trimmed)
            .spawn()
            .map_err(|err| format!("開啟瀏覽器失敗：{}", err))?;
    }
    Ok(())
}

#[tauri::command]
fn save_clipboard_image(doc_path: String, bytes: Vec<u8>, ext: String) -> Result<String, String> {
    save_image_to_assets(&doc_path, &bytes, &ext)
}

#[tauri::command]
fn read_local_image_data_url(doc_path: String, rel_path: String) -> Result<String, String> {
    load_local_image_data_url(&doc_path, &rel_path)
}

/// 尋找 Windows 本機內建 Microsoft Edge 執行檔（供無印表機直接匯出 PDF 使用）
fn find_edge_executable() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = vec![
        PathBuf::from(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
        PathBuf::from(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
    ];
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(local).join(r"Microsoft\Edge\Application\msedge.exe"));
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// 將 Windows/POSIX 檔案路徑安全轉為 RFC 8089 file:/// URL（編碼空白、#、% 與中文）
fn encode_file_url(path: &Path) -> String {
    let slash_path = path.to_string_lossy().replace('\\', "/");
    let mut out = String::from("file:///");
    for (idx, b) in slash_path.as_bytes().iter().enumerate() {
        let keep = b.is_ascii_alphanumeric()
            || matches!(b, b'/' | b'-' | b'_' | b'.' | b'~')
            || (*b == b':' && idx == 1);
        if keep {
            out.push(*b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

/// 將已淨化之 HTML 透過本機 Edge 無頭引擎直接匯出為真實 PDF 檔案（不依賴 PDF 印表機）
fn export_html_to_pdf(target_pdf_path: &str, html_doc: &str) -> Result<String, String> {
    let trimmed = target_pdf_path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err("PDF 輸出路徑不可為空".to_string());
    }
    let target = PathBuf::from(trimmed);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent).map_err(|err| format!("建立輸出目錄失敗：{}", err))?;
        }
    }

    let edge = find_edge_executable()
        .ok_or_else(|| "找不到系統內建 Microsoft Edge，請改用 Ctrl+P 透過系統列印另存 PDF".to_string())?;

    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = IMAGE_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_html = std::env::temp_dir().join(format!("nanomd_export_{}_{}.html", millis, seq));
    fs::write(&tmp_html, html_doc.as_bytes()).map_err(|err| format!("建立暫存 HTML 失敗：{}", err))?;

    let tmp_url = encode_file_url(&tmp_html);
    let pdf_arg = format!("--print-to-pdf={}", target.to_string_lossy());

    let mut cmd = Command::new(&edge);
    cmd.args([
        "--headless",
        "--disable-gpu",
        "--no-pdf-header-footer",
        &pdf_arg,
        &tmp_url,
    ]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output();
    let _ = fs::remove_file(&tmp_html);

    match output {
        Ok(out) if out.status.success() && target.is_file() => Ok(extract_file_name(&target)),
        Ok(out) => {
            let stderr = String::from_utf8_lossy(&out.stderr);
            Err(format!("PDF 轉換未完成：{}", stderr.trim()))
        }
        Err(err) => Err(format!("啟動 PDF 轉換引擎失敗：{}", err)),
    }
}

#[tauri::command]
fn export_pdf_file(path: String, html: String) -> Result<String, String> {
    export_html_to_pdf(&path, &html)
}

/// 5 語系頂部原生選單文字表（檔案 / 編輯 / 檢視 / 設定）
struct MenuLabels {
    file: &'static str,
    new_doc: &'static str,
    open: &'static str,
    save: &'static str,
    save_as: &'static str,
    export_pdf: &'static str,
    print: &'static str,
    quit: &'static str,
    edit: &'static str,
    undo: &'static str,
    redo: &'static str,
    find: &'static str,
    replace: &'static str,
    view: &'static str,
    mode_read: &'static str,
    mode_split: &'static str,
    mode_source: &'static str,
    cycle_mode: &'static str,
    toggle_toolbar: &'static str,
    toggle_outline: &'static str,
    toggle_line_numbers: &'static str,
    zoom_in: &'static str,
    zoom_out: &'static str,
    zoom_reset: &'static str,
    settings: &'static str,
    theme_menu: &'static str,
    theme_auto: &'static str,
    theme_light: &'static str,
    theme_dark: &'static str,
    lang_menu: &'static str,
    eol_menu: &'static str,
    enc_menu: &'static str,
    toggle_autopair: &'static str,
    toggle_auto_reload: &'static str,
}

fn get_menu_labels(lang: &str) -> MenuLabels {
    match lang {
        "en" => MenuLabels {
            file: "&File",
            new_doc: "&New",
            open: "&Open...",
            save: "&Save",
            save_as: "Save &As...",
            export_pdf: "&Export as PDF...",
            print: "&Print...",
            quit: "E&xit",
            edit: "&Edit",
            undo: "&Undo",
            redo: "&Redo",
            find: "&Find...",
            replace: "&Replace...",
            view: "&View",
            mode_read: "Reading Preview",
            mode_split: "Split View",
            mode_source: "Plain Source",
            cycle_mode: "Cycle View &Mode",
            toggle_toolbar: "Toggle Format &Toolbar",
            toggle_outline: "Toggle &Outline",
            toggle_line_numbers: "Show &Line Numbers",
            zoom_in: "Zoom In",
            zoom_out: "Zoom Out",
            zoom_reset: "Reset Zoom (100%)",
            settings: "&Settings",
            theme_menu: "Theme",
            theme_auto: "Follow System (Auto)",
            theme_light: "Light",
            theme_dark: "Dark",
            lang_menu: "Language",
            eol_menu: "Line Endings",
            enc_menu: "Encoding",
            toggle_autopair: "Toggle Auto-Pairing",
            toggle_auto_reload: "Auto-Reload on External Change",
        },
        "zh-CN" => MenuLabels {
            file: "文件(&F)",
            new_doc: "新建(&N)",
            open: "打开(&O)...",
            save: "保存(&S)",
            save_as: "另存为(&A)...",
            export_pdf: "导出为 PDF(&E)...",
            print: "打印(&P)...",
            quit: "退出(&X)",
            edit: "编辑(&E)",
            undo: "撤销(&U)",
            redo: "重做(&R)",
            find: "查找(&F)...",
            replace: "替换(&H)...",
            view: "视图(&V)",
            mode_read: "阅读预览",
            mode_split: "左右分屏",
            mode_source: "纯文本编辑",
            cycle_mode: "循环切换模式(&M)",
            toggle_toolbar: "显示 / 隐藏格式工具栏(&T)",
            toggle_outline: "显示 / 隐藏大纲目录(&O)",
            toggle_line_numbers: "显示行号(&L)",
            zoom_in: "放大字体",
            zoom_out: "缩小字体",
            zoom_reset: "重置缩放 (100%)",
            settings: "设置(&S)",
            theme_menu: "主题外观",
            theme_auto: "跟随系统（自动）",
            theme_light: "浅色模式",
            theme_dark: "深色模式",
            lang_menu: "界面语言",
            eol_menu: "换行格式",
            enc_menu: "保存编码",
            toggle_autopair: "开关符号自动配对",
            toggle_auto_reload: "外部修改时自动重新加载",
        },
        "ja" => MenuLabels {
            file: "ファイル(&F)",
            new_doc: "新規作成(&N)",
            open: "開く(&O)...",
            save: "保存(&S)",
            save_as: "名前を付けて保存(&A)...",
            export_pdf: "PDF としてエクスポート(&E)...",
            print: "印刷(&P)...",
            quit: "終了(&X)",
            edit: "編集(&E)",
            undo: "元に戻す(&U)",
            redo: "やり直し(&R)",
            find: "検索(&F)...",
            replace: "置換(&H)...",
            view: "表示(&V)",
            mode_read: "プレビュー",
            mode_split: "分割表示",
            mode_source: "ソース編集",
            cycle_mode: "表示モード切替(&M)",
            toggle_toolbar: "書式ツールバー切替(&T)",
            toggle_outline: "アウトライン切替(&O)",
            toggle_line_numbers: "行番号を表示(&L)",
            zoom_in: "拡大",
            zoom_out: "縮小",
            zoom_reset: "倍率リセット (100%)",
            settings: "設定(&S)",
            theme_menu: "テーマ",
            theme_auto: "システム設定に従う（自動）",
            theme_light: "ライト",
            theme_dark: "ダーク",
            lang_menu: "言語 (Language)",
            eol_menu: "改行コード",
            enc_menu: "文字コード",
            toggle_autopair: "自動ペア切替",
            toggle_auto_reload: "外部変更時に自動再読み込み",
        },
        "ko" => MenuLabels {
            file: "파일(&F)",
            new_doc: "새 문서(&N)",
            open: "열기(&O)...",
            save: "저장(&S)",
            save_as: "다른 이름으로 저장(&A)...",
            export_pdf: "PDF로 내보내기(&E)...",
            print: "인쇄(&P)...",
            quit: "종료(&X)",
            edit: "편집(&E)",
            undo: "실행 취소(&U)",
            redo: "다시 실행(&R)",
            find: "찾기(&F)...",
            replace: "바꾸기(&H)...",
            view: "보기(&V)",
            mode_read: "미리보기",
            mode_split: "분할 편집",
            mode_source: "원본 편집",
            cycle_mode: "보기 모드 전환(&M)",
            toggle_toolbar: "서식 도구 모음 전환(&T)",
            toggle_outline: "개요 전환(&O)",
            toggle_line_numbers: "줄 번호 표시(&L)",
            zoom_in: "확대",
            zoom_out: "축소",
            zoom_reset: "기본 크기 (100%)",
            settings: "설정(&S)",
            theme_menu: "테마",
            theme_auto: "시스템 설정 따름 (자동)",
            theme_light: "라이트 모드",
            theme_dark: "다크 모드",
            lang_menu: "언어 (Language)",
            eol_menu: "줄 바꿈 형식",
            enc_menu: "저장 인코딩",
            toggle_autopair: "기호 자동 쌍 전환",
            toggle_auto_reload: "외부 변경 시 자동 새로고침",
        },
        _ => MenuLabels {
            file: "檔案(&F)",
            new_doc: "新建(&N)",
            open: "開啟(&O)...",
            save: "儲存(&S)",
            save_as: "另存新檔(&A)...",
            export_pdf: "匯出為 PDF(&E)...",
            print: "列印(&P)...",
            quit: "結束(&X)",
            edit: "編輯(&E)",
            undo: "復原(&U)",
            redo: "重做(&R)",
            find: "尋找(&F)...",
            replace: "取代(&H)...",
            view: "檢視(&V)",
            mode_read: "閱讀預覽",
            mode_split: "左右分割",
            mode_source: "純文字編輯",
            cycle_mode: "循環切換模式(&M)",
            toggle_toolbar: "顯示 / 隱藏格式工具列(&T)",
            toggle_outline: "顯示 / 隱藏大綱目錄(&O)",
            toggle_line_numbers: "顯示行號(&L)",
            zoom_in: "放大字體",
            zoom_out: "縮小字體",
            zoom_reset: "重設縮放 (100%)",
            settings: "設定(&S)",
            theme_menu: "主題外觀",
            theme_auto: "跟隨系統（自動）",
            theme_light: "淺色模式",
            theme_dark: "深色模式",
            lang_menu: "介面語言",
            eol_menu: "換行格式",
            enc_menu: "存檔編碼",
            toggle_autopair: "開關符號自動配對",
            toggle_auto_reload: "外部變更時自動重新載入",
        },
    }
}

#[derive(Debug, Clone, Deserialize)]
struct MenuState {
    lang: String,
    mode: String,
    theme: String,
    eol: String,
    encoding: String,
    show_toolbar: bool,
    show_outline: bool,
    show_line_numbers: bool,
    auto_pair: bool,
    auto_reload: bool,
}

impl Default for MenuState {
    fn default() -> Self {
        Self {
            lang: "zh-TW".to_string(),
            mode: "read".to_string(),
            theme: "auto".to_string(),
            eol: "CRLF".to_string(),
            encoding: "UTF-8".to_string(),
            show_toolbar: false,
            show_outline: false,
            show_line_numbers: false,
            auto_pair: true,
            auto_reload: true,
        }
    }
}

fn build_app_menu<R: tauri::Runtime>(app: &AppHandle<R>, ms: &MenuState) -> tauri::Result<Menu<R>> {
    let l = get_menu_labels(&ms.lang);

    let item_new = MenuItemBuilder::with_id("menu_new", l.new_doc)
        .accelerator("CmdOrCtrl+N")
        .build(app)?;
    let item_open = MenuItemBuilder::with_id("menu_open", l.open)
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let item_save = MenuItemBuilder::with_id("menu_save", l.save)
        .accelerator("CmdOrCtrl+S")
        .build(app)?;
    let item_save_as = MenuItemBuilder::with_id("menu_save_as", l.save_as)
        .accelerator("CmdOrCtrl+Shift+S")
        .build(app)?;
    let item_export_pdf = MenuItemBuilder::with_id("menu_export_pdf", l.export_pdf)
        .accelerator("CmdOrCtrl+Shift+E")
        .build(app)?;
    let item_print = MenuItemBuilder::with_id("menu_print", l.print)
        .accelerator("CmdOrCtrl+P")
        .build(app)?;
    let item_quit = MenuItemBuilder::with_id("menu_quit", l.quit)
        .accelerator("Alt+F4")
        .build(app)?;

    let file_menu = SubmenuBuilder::new(app, l.file)
        .item(&item_new)
        .item(&item_open)
        .separator()
        .item(&item_save)
        .item(&item_save_as)
        .separator()
        .item(&item_export_pdf)
        .item(&item_print)
        .separator()
        .item(&item_quit)
        .build()?;

    let item_undo = MenuItemBuilder::with_id("menu_undo", l.undo)
        .accelerator("CmdOrCtrl+Z")
        .build(app)?;
    let item_redo = MenuItemBuilder::with_id("menu_redo", l.redo)
        .accelerator("CmdOrCtrl+Y")
        .build(app)?;
    let item_find = MenuItemBuilder::with_id("menu_find", l.find)
        .accelerator("CmdOrCtrl+F")
        .build(app)?;
    let item_replace = MenuItemBuilder::with_id("menu_replace", l.replace)
        .accelerator("CmdOrCtrl+H")
        .build(app)?;

    let edit_menu = SubmenuBuilder::new(app, l.edit)
        .item(&item_undo)
        .item(&item_redo)
        .separator()
        .item(&item_find)
        .item(&item_replace)
        .build()?;

    let item_mode_read = CheckMenuItemBuilder::with_id("menu_mode_read", l.mode_read)
        .checked(ms.mode == "read")
        .build(app)?;
    let item_mode_split = CheckMenuItemBuilder::with_id("menu_mode_split", l.mode_split)
        .checked(ms.mode == "split")
        .build(app)?;
    let item_mode_source = CheckMenuItemBuilder::with_id("menu_mode_source", l.mode_source)
        .checked(ms.mode == "source")
        .build(app)?;
    let item_mode = MenuItemBuilder::with_id("menu_cycle_mode", l.cycle_mode)
        .accelerator("CmdOrCtrl+Shift+M")
        .build(app)?;
    let item_toolbar = CheckMenuItemBuilder::with_id("menu_toggle_toolbar", l.toggle_toolbar)
        .checked(ms.show_toolbar && ms.mode != "read")
        .accelerator("CmdOrCtrl+Shift+T")
        .build(app)?;
    let item_outline = CheckMenuItemBuilder::with_id("menu_toggle_outline", l.toggle_outline)
        .checked(ms.show_outline)
        .accelerator("CmdOrCtrl+Shift+O")
        .build(app)?;
    let item_line_nums = CheckMenuItemBuilder::with_id("menu_toggle_line_numbers", l.toggle_line_numbers)
        .checked(ms.show_line_numbers)
        .build(app)?;
    let item_zoom_in = MenuItemBuilder::with_id("menu_zoom_in", l.zoom_in).build(app)?;
    let item_zoom_out = MenuItemBuilder::with_id("menu_zoom_out", l.zoom_out).build(app)?;
    let item_zoom_reset = MenuItemBuilder::with_id("menu_zoom_reset", l.zoom_reset).build(app)?;

    let view_menu = SubmenuBuilder::new(app, l.view)
        .item(&item_mode_read)
        .item(&item_mode_split)
        .item(&item_mode_source)
        .item(&item_mode)
        .separator()
        .item(&item_toolbar)
        .item(&item_outline)
        .item(&item_line_nums)
        .separator()
        .item(&item_zoom_in)
        .item(&item_zoom_out)
        .item(&item_zoom_reset)
        .build()?;

    // 設定(&S) 主選單：全部使用原生打勾項目，一眼看清目前設定
    let theme_submenu = SubmenuBuilder::new(app, l.theme_menu)
        .item(&CheckMenuItemBuilder::with_id("menu_theme_auto", l.theme_auto).checked(ms.theme == "auto").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_theme_light", l.theme_light).checked(ms.theme == "light").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_theme_dark", l.theme_dark).checked(ms.theme == "dark").build(app)?)
        .build()?;

    let lang_submenu = SubmenuBuilder::new(app, l.lang_menu)
        .item(&CheckMenuItemBuilder::with_id("menu_lang_zh-TW", "繁體中文").checked(ms.lang == "zh-TW").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_lang_en", "English").checked(ms.lang == "en").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_lang_zh-CN", "简体中文").checked(ms.lang == "zh-CN").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_lang_ja", "日本語").checked(ms.lang == "ja").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_lang_ko", "한국어").checked(ms.lang == "ko").build(app)?)
        .build()?;

    let eol_submenu = SubmenuBuilder::new(app, l.eol_menu)
        .item(&CheckMenuItemBuilder::with_id("menu_eol_CRLF", "Windows (CRLF)").checked(ms.eol == "CRLF").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_eol_LF", "Unix / macOS (LF)").checked(ms.eol == "LF").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_eol_CR", "Classic Mac (CR)").checked(ms.eol == "CR").build(app)?)
        .build()?;

    let enc_submenu = SubmenuBuilder::new(app, l.enc_menu)
        .item(&CheckMenuItemBuilder::with_id("menu_enc_UTF-8", "UTF-8").checked(ms.encoding == "UTF-8").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_enc_UTF-8 BOM", "UTF-8 BOM").checked(ms.encoding == "UTF-8 BOM").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_enc_Big5", "Big5 (CP950)").checked(ms.encoding == "Big5").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_enc_UTF-16 LE", "UTF-16 LE").checked(ms.encoding == "UTF-16 LE").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("menu_enc_UTF-16 BE", "UTF-16 BE").checked(ms.encoding == "UTF-16 BE").build(app)?)
        .build()?;

    let item_autopair = CheckMenuItemBuilder::with_id("menu_toggle_autopair", l.toggle_autopair)
        .checked(ms.auto_pair)
        .build(app)?;
    let item_auto_reload = CheckMenuItemBuilder::with_id("menu_toggle_auto_reload", l.toggle_auto_reload)
        .checked(ms.auto_reload)
        .build(app)?;

    let settings_menu = SubmenuBuilder::new(app, l.settings)
        .item(&theme_submenu)
        .item(&lang_submenu)
        .separator()
        .item(&eol_submenu)
        .item(&enc_submenu)
        .separator()
        .item(&item_autopair)
        .item(&item_auto_reload)
        .build()?;

    MenuBuilder::new(app)
        .item(&file_menu)
        .item(&edit_menu)
        .item(&view_menu)
        .item(&settings_menu)
        .build()
}

#[tauri::command]
fn sync_menu_state(app: AppHandle, menu_state: MenuState) -> Result<(), String> {
    let menu = build_app_menu(&app, &menu_state).map_err(|err| format!("重建選單失敗：{}", err))?;
    app.set_menu(menu)
        .map(|_| ())
        .map_err(|err| format!("套用選單失敗：{}", err))
}

/// 經前端確認無未存檔變更後，由 Rust 端安全結束應用程式（作為 destroy 保底通道）
#[tauri::command]
fn force_exit_app(app: AppHandle) {
    app.exit(0);
}

/// 解析命令列中第一個指向有效檔案的參數
/// Extract the first CLI argument pointing to an existing file.
fn pick_startup_arg<I>(args: I) -> Option<String>
where
    I: IntoIterator<Item = String>,
{
    args.into_iter()
        .skip(1)
        .find(|arg| !arg.starts_with('-') && Path::new(arg.trim_matches('"')).is_file())
}

fn main() {
    let startup_file = pick_startup_arg(std::env::args());

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(StartupFileState(Mutex::new(startup_file)))
        .setup(|app| {
            let menu = build_app_menu(app.handle(), &MenuState::default())?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            // 包含 menu_quit 一律交由前端檢查未存檔變更後再安全關閉，杜絕資料蒸發
            let id = event.id().as_ref();
            let _ = app.emit("menu-action", id);
        })
        .invoke_handler(tauri::generate_handler![
            get_initial_file,
            read_markdown_file,
            write_markdown_file,
            save_clipboard_image,
            read_local_image_data_url,
            open_external_url,
            export_pdf_file,
            sync_menu_state,
            load_portable_config,
            save_portable_config,
            get_file_mtime_ms,
            force_exit_app
        ])
        .run(tauri::generate_context!())
        .expect("啟動 NanoMD 視窗時發生錯誤");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_path(file_name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("系統時間異常")
            .as_nanos();
        std::env::temp_dir().join(format!("nanomd_test_{}_{}", nanos, file_name))
    }

    #[test]
    fn test_save_and_load_utf8_markdown() {
        let target = unique_temp_path("繁體筆記.md");
        let sample = "# 測試標題\n\n- 支援繁體中文與 **粗體**\n";

        let saved_name =
            save_file_content(target.to_str().unwrap(), sample, "LF", "UTF-8").expect("寫入應成功");
        assert!(saved_name.name.ends_with("繁體筆記.md"));
        assert!(!saved_name.lossy);

        let loaded = load_file_payload(target.to_str().unwrap()).expect("讀取應成功");
        assert_eq!(loaded.content, sample);
        assert_eq!(loaded.eol, "LF");
        assert_eq!(loaded.encoding, "UTF-8");

        let _ = fs::remove_file(&target);
    }

    #[test]
    fn test_eol_conversion_crlf_lf_cr() {
        let target = unique_temp_path("eol_test.md");
        let input = "第一行\n第二行\n第三行";

        save_file_content(target.to_str().unwrap(), input, "CRLF", "UTF-8").unwrap();
        let raw_crlf = fs::read(&target).unwrap();
        assert!(raw_crlf.windows(2).any(|w| w == b"\r\n"));
        assert_eq!(load_file_payload(target.to_str().unwrap()).unwrap().eol, "CRLF");

        save_file_content(target.to_str().unwrap(), input, "LF", "UTF-8").unwrap();
        let raw_lf = fs::read(&target).unwrap();
        assert!(!raw_lf.contains(&b'\r'));
        assert_eq!(load_file_payload(target.to_str().unwrap()).unwrap().eol, "LF");

        save_file_content(target.to_str().unwrap(), input, "CR", "UTF-8").unwrap();
        assert_eq!(load_file_payload(target.to_str().unwrap()).unwrap().eol, "CR");

        let _ = fs::remove_file(&target);
    }

    #[test]
    fn test_encoding_roundtrip_big5_utf8bom_utf16le() {
        let target = unique_temp_path("encoding_test.md");
        let sample = "# 繁體中文測試\r\n第二行內容";

        // Big5 + CRLF
        save_file_content(target.to_str().unwrap(), sample, "CRLF", "Big5").unwrap();
        let loaded_big5 = load_file_payload(target.to_str().unwrap()).unwrap();
        assert_eq!(loaded_big5.encoding, "Big5");
        assert_eq!(loaded_big5.eol, "CRLF");
        assert_eq!(loaded_big5.content, sample);

        // 切換為 UTF-8 BOM + LF
        save_file_content(target.to_str().unwrap(), &loaded_big5.content, "LF", "UTF-8 BOM").unwrap();
        let loaded_bom = load_file_payload(target.to_str().unwrap()).unwrap();
        assert_eq!(loaded_bom.encoding, "UTF-8 BOM");
        assert_eq!(loaded_bom.eol, "LF");
        assert_eq!(loaded_bom.content, "# 繁體中文測試\n第二行內容");

        // 切換為 UTF-16 LE + CRLF
        save_file_content(target.to_str().unwrap(), &loaded_bom.content, "CRLF", "UTF-16 LE").unwrap();
        let loaded_u16 = load_file_payload(target.to_str().unwrap()).unwrap();
        assert_eq!(loaded_u16.encoding, "UTF-16 LE");
        assert_eq!(loaded_u16.eol, "CRLF");
        assert_eq!(loaded_u16.content, sample);

        let _ = fs::remove_file(&target);
    }

    #[test]
    fn test_reject_empty_and_missing_paths() {
        assert!(load_file_payload("   ").is_err());
        assert!(save_file_content("", "abc", "LF", "UTF-8").is_err());
        assert!(load_file_payload(r"Z:\non_existent_nanomd_file_9999.md").is_err());
    }

    #[test]
    fn test_pick_startup_arg_ignores_flags() {
        let target = unique_temp_path("cli_arg.md");
        fs::write(&target, "hello").expect("建立測試檔應成功");

        let args = vec![
            "nanomd.exe".to_string(),
            "--devtools".to_string(),
            target.to_string_lossy().to_string(),
        ];
        let picked = pick_startup_arg(args);
        assert_eq!(picked, Some(target.to_string_lossy().to_string()));

        let _ = fs::remove_file(&target);
    }

    #[test]
    fn test_encode_base64_rfc4648() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"NanoMD"), "TmFub01E");
    }

    #[test]
    fn test_save_clipboard_image_and_data_url() {
        let dir = unique_temp_path("img_dir");
        fs::create_dir_all(&dir).expect("建立臨時目錄應成功");
        let doc = dir.join("note.md");
        fs::write(&doc, "# img").expect("建立測試文件應成功");

        let fake_png = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A];
        let rel = save_image_to_assets(doc.to_str().unwrap(), &fake_png, "png")
            .expect("儲存剪貼簿圖片應成功");
        assert!(rel.starts_with("./assets/img_") && rel.ends_with(".png"));

        let data_url = load_local_image_data_url(doc.to_str().unwrap(), &rel)
            .expect("讀取本地圖片 Data URL 應成功");
        assert!(data_url.starts_with("data:image/png;base64,"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_percent_decode_utf8() {
        assert_eq!(percent_decode_utf8("./assets/%E4%B8%AD%E6%96%87%2001.png"), "./assets/中文 01.png");
    }

    #[test]
    fn test_local_image_blocks_traversal_and_absolute() {
        let dir = unique_temp_path("sec_img_dir");
        fs::create_dir_all(&dir).unwrap();
        let doc = dir.join("note.md");
        fs::write(&doc, "ok").unwrap();

        assert!(load_local_image_data_url(doc.to_str().unwrap(), "../secret.png").is_err());
        assert!(load_local_image_data_url(doc.to_str().unwrap(), r"C:\Windows\win.ini").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_reject_binary_file_and_big5_lossy_flag() {
        let bin_file = unique_temp_path("sample.bin");
        fs::write(&bin_file, &[0x89, 0x50, 0x4E, 0x47, 0x00, 0x00, 0x01]).unwrap();
        assert!(load_file_payload(bin_file.to_str().unwrap()).is_err());
        let _ = fs::remove_file(&bin_file);

        let (_bytes, lossy) = encode_text("Hello 🚀", "Big5").unwrap();
        assert!(lossy);
    }

    #[test]
    fn test_menu_labels_all_5_locales() {
        for lang in ["zh-TW", "en", "zh-CN", "ja", "ko"] {
            let l = get_menu_labels(lang);
            assert!(!l.file.is_empty() && !l.export_pdf.is_empty() && !l.edit.is_empty());
        }
    }

    #[test]
    fn test_export_pdf_rejects_empty_path() {
        assert!(export_html_to_pdf("   ", "<html></html>").is_err());
    }

    #[test]
    fn test_portable_config_roundtrip_and_defaults() {
        let cfg_path = unique_temp_path("NanoMD.json");
        let mut cfg = PortableConfig::default();
        cfg.lang = "ja".to_string();
        cfg.theme = "dark".to_string();
        cfg.auto_reload = false;
        cfg.font_scale = 1.3;
        save_config_to_path(&cfg_path, &cfg).expect("寫入可攜設定應成功");

        let loaded = load_config_from_path(&cfg_path);
        assert_eq!(loaded, cfg);
        let _ = fs::remove_file(&cfg_path);
    }

    #[test]
    fn test_file_mtime_millis_nonzero() {
        let f = unique_temp_path("mtime_test.md");
        fs::write(&f, "hello").unwrap();
        assert!(file_mtime_millis(&f) > 0);
        let _ = fs::remove_file(&f);
    }
}
