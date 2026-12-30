<div align="center">

# NanoMD

Windows 本機離線 Markdown 閱讀與編輯器，單一執行檔約 3.5 MB，點開即讀。

Portable, offline Markdown reader and editor for Windows. Single ~3.5 MB executable, built with Rust and Tauri 2.

[繁體中文](./README.md) · [English](./README_en.md)

![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-18181b?style=flat-square)
![Size](https://img.shields.io/badge/binary-~3.5%20MB-18181b?style=flat-square)
![Stack](https://img.shields.io/badge/core-Tauri%202%20%2B%20Rust-18181b?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-18181b?style=flat-square)

</div>

<div align="center">
  <img src="./docs/preview-light.png" alt="NanoMD 淺色閱讀模式" width="840" />
  <br />
  <sub>淺色閱讀模式（760px 置中紙張排版）</sub>
  <br /><br />
  <img src="./docs/preview-dark.jpg" alt="NanoMD 深色分割編輯模式" width="840" />
  <br />
  <sub>深色左右分割編輯模式（左側大綱、行號、懸浮格式工具列）</sub>
</div>

---

在 Windows 上點開 `.md` 檔案，通常不是得等整個 IDE 啟動，就是得裝一套上百 MB 的工具。NanoMD 只解決一件事：讓開 `.md` 像開記事本一樣快，同時保有舒服的閱讀排版與夠用的編輯功能。

所有解析與渲染引擎都直接包在單一 `.exe` 裡，軟體本體零遙測、不連網（僅在文件內含遠端圖片連結時，由 WebView 載入圖片）。

## 功能一覽

| 面向 | 說明 |
| :--- | :--- |
| **三種視圖模式** | 預設為 760px 置中閱讀模式，雙擊內文即可切進左右分割編輯，也能切純文字編輯。 |
| **自由版面配置** | 左側大綱與左右分割窗格皆可拖拉調整寬度並記憶；編輯區可開啟等寬行號欄。 |
| **編輯輔助** | 懸浮格式化工具列、行首 `/` 指令選單、`#` 標題提示、符號成對配對（`Tab` 跳出）、清單 `Enter` 自動續行，以及跨操作不斷鏈的 `Ctrl+Z` / `Ctrl+Y`。 |
| **搜尋與縮放** | 視窗正上方置中搜尋／取代列（`Ctrl+F` / `Ctrl+H`），支援 `Ctrl+滾輪` 在 50% 至 300% 間縮放字體。 |
| **編碼與換行** | 支援 UTF-8、UTF-8 BOM、Big5 (CP950)、UTF-16 LE/BE，以及 CRLF / LF / CR 轉換存檔。 |
| **大檔極速模式** | 開啟超過 300 KB 的純文字或 Log 檔時，自動切入純文字極速模式並跳過全檔 DOM 渲染，避免開數 MB 檔案卡頓。 |
| **匯出與貼圖** | `Ctrl+Shift+E` 直接呼叫本機 Edge 無頭引擎匯出 `.pdf`（不依賴 PDF 印表機）；`Ctrl+V` 貼上截圖自動存進同目錄 `./assets/`。 |
| **多語系與主題** | 內建繁體中文、English、简体中文、日本語、한국어，頂部原生選單同步切換並帶打勾狀態；主題支援跟隨系統、淺色、深色；所有設定存於同目錄 `NanoMD.json` 真正可攜。 |
| **外部變更偵測** | 支援於 `設定` 選單開關「外部變更時自動重新載入」；關閉或尚有未存檔編輯時，改以毛玻璃橫幅詢問，方便雙視窗對照舊版內容。 |
| **資安防護** | 關閉 HTML 直出並經 Cure53 `DOMPurify` 淨化防 XSS；外部連結改由系統瀏覽器開啟；本地圖片讀取鎖定在目前文件目錄內，拒絕二進位檔與超過 20 MB 的檔案。 |

## 下載與使用

1. 到 [GitHub Releases](https://github.com/YuShyam/NanoMD/releases) 下載最新版的 `NanoMD.exe` 與對應的 `NanoMD.exe.sha256`（免安裝，放任意資料夾即可執行）。
2. 將 Windows 的 `.md` 預設開啟程式設為 `NanoMD.exe`，或直接把檔案拖進視窗。
3. 需要另存其他格式時，支援 `.md`、`.txt` 與 `*.*`。

**檔案校驗（SHA-256）**

每個版本的 `NanoMD.exe` 與 `NanoMD.exe.sha256` 皆由 GitHub Actions 公開編譯並自動產出，可在 PowerShell 執行以下指令與 Release 附加的 `.sha256` 檔核對：

```powershell
Get-FileHash .\NanoMD.exe -Algorithm SHA256
```

> 由於個人開源專案尚未購買商業程式碼簽章憑證，首次執行時 Windows SmartScreen 可能會顯示提醒。核對 SHA-256 無誤後點選「其他資訊 ➔ 仍要執行」即可，或直接依照下方步驟自行編譯。

若使用上遇到問題或有功能建議，歡迎前往 [GitHub Issues](https://github.com/YuShyam/NanoMD/issues) 回報討論。

---

<details>
<summary><strong>常用快捷鍵</strong></summary>

| 快捷鍵 | 功能 |
| :--- | :--- |
| `Ctrl + N` / `Ctrl + O` / `Ctrl + S` | 新建 / 開啟 / 儲存 |
| `Ctrl + Shift + S` | 另存新檔（`.md` / `.txt` / `*.*`） |
| `Ctrl + Shift + E` / `Ctrl + P` | 直接匯出 PDF / 列印 |
| `Ctrl + Z` / `Ctrl + Y` | 復原 / 重做 |
| `Ctrl + F` / `Ctrl + H` | 搜尋 / 取代 |
| `Ctrl + Shift + M` / `T` / `O` | 切換視圖模式 / 格式工具列 / 大綱目錄 |
| `Ctrl + 滾輪` / `Ctrl + (+ / - / 0)` | 50%–300% 字體縮放與重設 |
| `/`（行首）/ `#`（行首）/ `Tab` | 指令選單 / 標題提示 / 跳出配對符號 |

</details>

<details>
<summary><strong>從原始碼自行編譯（Windows）</strong></summary>

需要 Windows 10 / 11（內建 WebView2）、[Rust 工具鏈](https://rustup.rs/) 與 Visual Studio C++ Build Tools。

```bat
build_release.bat
```

腳本會先執行 Rust 單元測試，再編譯出單一執行檔至 `release\NanoMD.exe`（中繼編譯檔放在 `%LOCALAPPDATA%\NanoMD_BuildTarget`，不會弄髒專案目錄）。前端沒有打包器，修改 `dist/main.js`、`dist/styles.css` 或 `dist/i18n.js` 後直接重編即可。

</details>

---

**技術棧**：Rust (Tauri 2) · markdown-it · DOMPurify · highlight.js · encoding_rs  
**授權條款**：[MIT License](./LICENSE)（第三方套件授權詳見 [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md)）
