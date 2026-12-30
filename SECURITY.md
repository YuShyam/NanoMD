# Security Policy / 資安政策

## Supported Versions / 支援版本

| Version | Supported |
| :--- | :---: |
| `1.x` | Yes |

## Reporting a Vulnerability / 漏洞通報

Please **do not** open a public GitHub Issue for security vulnerabilities.

Instead, submit a private report through GitHub **Private vulnerability reporting**:
https://github.com/YuShyam/NanoMD/security/advisories/new

若發現任何資安漏洞，請**不要**直接在公開 Issues 張貼，請改用 GitHub 的**私密漏洞通報（Private vulnerability reporting）**：
https://github.com/YuShyam/NanoMD/security/advisories/new

We will review and respond as soon as possible.

## Privacy & Offline Policy / 隱私與離線政策

- NanoMD collects **zero telemetry, analytics, or personal data**.
- All Markdown parsing, sanitization (`DOMPurify`), and syntax highlighting run 100% locally inside the executable.
- NanoMD makes no outbound network requests on its own; remote images are only fetched by WebView when explicitly referenced inside an opened Markdown document.
- Local image reads are restricted to the current document's directory and reject non-image or oversized files.

- NanoMD **不收集任何遙測、分析或個人資料**。
- 所有 Markdown 解析、XSS 淨化（`DOMPurify`）與語法高亮皆於本機離線完成。
- 軟體本體不發起任何外部網路請求；僅在使用者開啟的文件內明確包含遠端圖片網址時，由 WebView 載入圖片。
- 本地圖片讀取僅限於目前文件所在目錄，並拒絕非圖片或過大檔案。
