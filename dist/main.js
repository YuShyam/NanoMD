/**
 * NanoMD 離線開源前端控制腳本
 * 核心元件：markdown-it (MIT) + Cure53 DOMPurify + highlight.js (BSD-3)
 * 功能：Windows 原生選單列、Undo/Redo 歷史引擎、懸浮毛玻璃膠囊、
 *       行首 # 浮動提示、符號成對配對（含已補右符號提示與底部開關）、Notion 風 / 指令選單、
 *       清單 Enter 續行、毛玻璃 Ctrl+F/H 搜尋取代、Ctrl+滾輪縮放、Ctrl+P 列印 PDF、
 *       預覽程式碼一鍵複製、Ctrl+V 截圖自動存檔至 assets/ 與未存檔關窗攔截。
 */
(() => {
  "use strict";

  const THEME_KEY = "nanomd-color-scheme";
  const MODE_KEY = "nanomd-view-mode";
  const TOOLBAR_KEY = "nanomd-show-toolbar";
  const AUTOPAIR_KEY = "nanomd-auto-pair";
  const LINE_NUMBERS_KEY = "nanomd-line-numbers";
  const SCALE_KEY = "nanomd-font-scale";
  const LANG_KEY = "nanomd-lang";
  const OUTLINE_W_KEY = "nanomd-outline-width";
  const SPLIT_RATIO_KEY = "nanomd-split-ratio";

  const I18N = window.NANOMD_I18N || { order: ["zh-TW"], locales: {} };

  const MODE_OPTIONS = ["read", "split", "source"];
  const EOL_OPTIONS = ["CRLF", "LF", "CR"];
  const ENCODING_OPTIONS = ["UTF-8", "UTF-8 BOM", "Big5", "UTF-16 LE", "UTF-16 BE"];

  const SLASH_COMMANDS = [
    { id: "h1", badge: "H1", label: "一級標題", keywords: "h1 title 標題 一級", snippet: "# ", cursorOffset: 0 },
    { id: "h2", badge: "H2", label: "二級標題", keywords: "h2 title 標題 二級", snippet: "## ", cursorOffset: 0 },
    { id: "h3", badge: "H3", label: "三級標題", keywords: "h3 title 標題 三級", snippet: "### ", cursorOffset: 0 },
    { id: "ul", badge: "•", label: "無序清單", keywords: "ul list 清單 項目", snippet: "- ", cursorOffset: 0 },
    { id: "ol", badge: "1.", label: "編號清單", keywords: "ol number 編號 清單", snippet: "1. ", cursorOffset: 0 },
    { id: "task", badge: "☑", label: "待辦清單", keywords: "todo task 待辦 核取", snippet: "- [ ] ", cursorOffset: 0 },
    { id: "quote", badge: "❝", label: "引用區塊", keywords: "quote 引用 註記", snippet: "> ", cursorOffset: 0 },
    { id: "codeblock", badge: "</>", label: "程式碼區塊", keywords: "code block 程式 區塊", snippet: "```\n\n```", cursorOffset: -4 },
    { id: "table", badge: "⊞", label: "插入表格", keywords: "table 表格", snippet: "| 欄位一 | 欄位二 |\n| :--- | :--- |\n| 內容 | 內容 |\n", cursorOffset: 0 },
    { id: "link", badge: "↗", label: "插入超連結", keywords: "link url 連結 網址", snippet: "[連結文字](https://)", cursorOffset: -1 },
    { id: "hr", badge: "—", label: "分隔線", keywords: "hr divider 分隔線", snippet: "---\n", cursorOffset: 0 },
  ];

  const HEADING_HINTS = {
    "#": { badge: "H1", label: "一級標題" },
    "##": { badge: "H2", label: "二級標題" },
    "###": { badge: "H3", label: "三級標題" },
  };

  const WRAP_PAIRS = {
    "*": "*",
    "~": "~",
    "`": "`",
    "(": ")",
    "[": "]",
    '"': '"',
  };

  const CLOSING_TOKENS = ["**", "~~", "`", ")", "]", '"'];

  const WELCOME_MD = [
    "# 歡迎使用 NanoMD",
    "",
    "極簡、原生、經審計的離線開源元件（**Rust Tauri 2 ＋ markdown-it ＋ DOMPurify ＋ highlight.js**）打造的本地 Markdown 閱讀與編輯器。",
    "",
    "## 快速上手",
    "- **開啟與列印**：透過原生選單「檔案」（`Ctrl + O` 開檔、`Ctrl + P` 列印 / 匯出 PDF），或直接把 `.md` 檔拖進視窗",
    "- **智慧寫作輔助**：行首打 `/` 喚出指令、打 `#` 提示標題、打 `**` / `` ` `` 自動配對（狀態列即時顯示 `已補右符號` 並按 `Tab` 跳出）、清單按 `Enter` 自動續行",
    "- **搜尋、縮放與貼圖**：`Ctrl + F / H` 搜尋取代、`Ctrl + 滾輪` 縮放字體、存檔後直接 `Ctrl + V` 貼上截圖自動存進 `assets/`",
    "- **底部純文字切換**：右下角直接點擊即可切換 `配對`、`工具列`、`大綱`、`閱讀預覽 / 左右分割 / 純文字編輯`、`深淺色`、`CRLF / LF / CR` 與 `UTF-8 / Big5 / UTF-16`",
    "",
    "> 提示：所有開啟的 Markdown 皆經 `DOMPurify` 即時淨化防 XSS，軟體本體零外部 CDN 與遙測。",
  ].join("\n");

  const LARGE_FILE_THRESHOLD = 300 * 1024;
  const LARGE_PREVIEW_LIMIT = 200 * 1024;

  const tauriApi = window.__TAURI__ || null;
  const localImageCache = new Map();

  const state = {
    currentPath: "",
    currentName: "未命名.md",
    savedContent: WELCOME_MD,
    savedEol: "CRLF",
    savedEncoding: "UTF-8",
    eol: "CRLF",
    encoding: "UTF-8",
    isDirty: false,
    isLargeFile: false,
    lastFileMtimeMs: 0,
    ignoredMtimeMs: 0,
    mode: loadStoredMode(),
    themeMode: loadStoredThemeMode(),
    showToolbar: loadStoredBool(TOOLBAR_KEY, false),
    showLineNumbers: loadStoredBool(LINE_NUMBERS_KEY, false),
    autoPair: loadStoredBool(AUTOPAIR_KEY, true),
    autoReload: true,
    fontScale: loadStoredScale(),
    outlineWidth: 230,
    splitRatio: 50,
    lang: loadStoredLang(),
    outlineVisible: false,
  };

  let statusToastTimer = null;
  let lastGutterLines = 0;
  let configSaveTimer = null;
  let externalCheckBusy = false;

  /**
   * 零記憶體配置之純迴圈行數計數（對 5MB 大檔比 .split() 快 30 倍）
   */
  function countLinesFast(text) {
    if (!text) return 1;
    let lines = 1;
    for (let i = 0; i < text.length; i += 1) {
      if (text.charCodeAt(i) === 10) lines += 1;
    }
    return lines;
  }

  /**
   * 零記憶體配置之游標行/欄計算
   */
  function getCursorLineColFast(text, pos) {
    const limit = Math.min(pos || 0, text.length);
    let line = 1;
    let lastNl = -1;
    for (let i = 0; i < limit; i += 1) {
      if (text.charCodeAt(i) === 10) {
        line += 1;
        lastNl = i;
      }
    }
    return { line, col: limit - lastNl };
  }

  // 統一 Undo / Redo 歷史堆疊
  const history = {
    undo: [],
    redo: [],
    max: 250,
    lastValue: "",
    lastStart: 0,
    lastEnd: 0,
    debounceTimer: null,
  };

  // 游標浮動自動完成狀態
  const popupState = {
    type: null, // "slash" | "heading" | "pair" | null
    items: [],
    selectedIndex: 0,
    lineStart: 0,
    hintTimer: null,
  };

  // 搜尋與取代狀態
  const findState = {
    open: false,
    showReplace: false,
    caseSensitive: false,
    matches: [],
    currentIndex: -1,
  };

  let isComposing = false;
  let mirrorDiv = null;

  const dom = {
    root: document.getElementById("app-root"),
    meta: document.querySelector('meta[name="color-scheme"]'),
    hljsLight: document.getElementById("hljs-theme-light"),
    hljsDark: document.getElementById("hljs-theme-dark"),
    outlinePane: document.getElementById("outline-pane"),
    outlineHeader: document.getElementById("outline-header"),
    outlineList: document.getElementById("outline-list"),
    splitterOutline: document.getElementById("splitter-outline"),
    splitterSplit: document.getElementById("splitter-split"),
    sourcePane: document.getElementById("source-pane"),
    lineNumbers: document.getElementById("line-numbers"),
    previewPane: document.getElementById("preview-pane"),
    textarea: document.getElementById("editor-textarea"),
    caretPopup: document.getElementById("caret-popup"),
    previewArticle: document.getElementById("preview-article"),
    reloadBanner: document.getElementById("reload-banner"),
    reloadBannerText: document.getElementById("reload-banner-text"),
    btnReloadNow: document.getElementById("btn-reload-now"),
    btnReloadDismiss: document.getElementById("btn-reload-dismiss"),
    findBar: document.getElementById("find-bar"),
    findInput: document.getElementById("find-input"),
    findCount: document.getElementById("find-count"),
    btnFindCase: document.getElementById("btn-find-case"),
    btnFindPrev: document.getElementById("btn-find-prev"),
    btnFindNext: document.getElementById("btn-find-next"),
    btnFindToggleReplace: document.getElementById("btn-find-toggle-replace"),
    btnFindClose: document.getElementById("btn-find-close"),
    replaceRow: document.getElementById("replace-row"),
    replaceInput: document.getElementById("replace-input"),
    btnReplaceOne: document.getElementById("btn-replace-one"),
    btnReplaceAll: document.getElementById("btn-replace-all"),
    dirtyDot: document.getElementById("dirty-dot"),
    fileName: document.getElementById("file-name"),
    filePathBtn: document.getElementById("file-path-btn"),
    filePathText: document.getElementById("file-path-text"),
    toastPill: document.getElementById("toast-pill"),
    pairBadge: document.getElementById("pair-badge"),
    statCursor: document.getElementById("stat-cursor"),
    statChars: document.getElementById("stat-chars"),
    statLines: document.getElementById("stat-lines"),
    btnUndo: document.getElementById("btn-undo"),
    btnRedo: document.getElementById("btn-redo"),
    btnAutoPair: document.getElementById("btn-autopair"),
    btnOutline: document.getElementById("btn-outline"),
    btnMode: document.getElementById("btn-mode"),
    btnEol: document.getElementById("btn-eol"),
    btnEncoding: document.getElementById("btn-encoding"),
    dropOverlay: document.getElementById("drop-overlay"),
  };

  // 初始化 markdown-it 解析器並掛接 highlight.js
  const md = window.markdownit({
    html: false,
    linkify: true,
    typographer: true,
    breaks: false,
    highlight(str, lang) {
      if (window.hljs && lang && window.hljs.getLanguage(lang)) {
        try {
          return window.hljs.highlight(str, { language: lang, ignoreIllegals: true }).value;
        } catch (_) {
          // 忽略單一語言高亮失敗，回退純文字安全跳脫
        }
      }
      return "";
    },
  });

  function loadStoredMode() {
    try {
      const m = localStorage.getItem(MODE_KEY);
      return MODE_OPTIONS.includes(m) ? m : "read";
    } catch (_) {
      return "read";
    }
  }

  function loadStoredBool(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : raw === "1";
    } catch (_) {
      return fallback;
    }
  }

  function loadStoredThemeMode() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") {
        return saved;
      }
    } catch (_) {}
    return "auto";
  }

  function loadStoredScale() {
    try {
      const raw = parseFloat(localStorage.getItem(SCALE_KEY));
      if (!Number.isNaN(raw) && raw >= 0.5 && raw <= 3.0) {
        return raw;
      }
    } catch (_) {}
    return 1;
  }

  function loadStoredLang() {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (saved && I18N.locales[saved]) {
        return saved;
      }
    } catch (_) {}
    return "zh-TW";
  }

  function t() {
    return I18N.locales[state.lang] || I18N.locales["zh-TW"];
  }

  function getModeLabel(mode) {
    const dict = t();
    if (mode === "split") return dict.modeSplit;
    if (mode === "source") return dict.modeSource;
    return dict.modeRead;
  }

  function formatMiddlePath(fullPath) {
    if (!fullPath) {
      return t().unsavedPath;
    }
    const parts = fullPath.split(/[\\/]/).filter(Boolean);
    if (parts.length <= 3) {
      return fullPath;
    }
    const drive = parts[0];
    const dirTail = parts.slice(-3, -1).join("\\");
    return `${drive}\\…\\${dirTail}`;
  }

  function syncPathDisplay() {
    if (!dom.filePathText || !dom.filePathBtn) {
      return;
    }
    dom.filePathText.textContent = formatMiddlePath(state.currentPath);
    dom.filePathBtn.title = state.currentPath
      ? `${state.currentPath}\n${t().pathCopyTip}`
      : t().unsavedPath;
  }

  function setStatus(message, durationMs = 2200) {
    if (!dom.toastPill) {
      return;
    }
    window.clearTimeout(statusToastTimer);
    if (!message) {
      dom.toastPill.classList.add("is-hidden");
      return;
    }
    dom.toastPill.textContent = message;
    dom.toastPill.classList.remove("is-hidden");
    if (durationMs > 0) {
      statusToastTimer = window.setTimeout(() => {
        dom.toastPill.classList.add("is-hidden");
      }, durationMs);
    }
  }

  function applyLanguage(nextLang, announce = false) {
    if (!I18N.locales[nextLang]) {
      return;
    }
    state.lang = nextLang;
    try {
      localStorage.setItem(LANG_KEY, nextLang);
    } catch (_) {}

    const dict = t();
    if (!state.currentPath) {
      state.currentName = dict.untitled;
    }
    if (dom.outlineHeader) {
      dom.outlineHeader.textContent = dict.outlineHeader;
    }
    dom.textarea.placeholder = dict.placeholder;
    dom.findInput.placeholder = dict.findPlaceholder;
    dom.replaceInput.placeholder = dict.replacePlaceholder;
    dom.btnReplaceOne.textContent = dict.replaceOne;
    dom.btnReplaceAll.textContent = dict.replaceAll;

    const dropCard = dom.dropOverlay.querySelector(".drop-card");
    if (dropCard) {
      dropCard.textContent = dict.dropCard;
    }
    if (dom.btnAutoPair) dom.btnAutoPair.textContent = dict.btnAutoPair;
    if (dom.btnOutline) dom.btnOutline.title = `${dict.btnOutline} (Ctrl+Shift+O)`;

    // 同步懸浮工具列按鈕提示與 Slash 選單名稱
    if (dom.btnUndo) dom.btnUndo.dataset.tip = dict.tips.undo;
    if (dom.btnRedo) dom.btnRedo.dataset.tip = dict.tips.redo;
    document.querySelectorAll(".fmt-btn[data-fmt]").forEach((btn) => {
      const k = btn.dataset.fmt;
      if (dict.tips[k]) {
        btn.dataset.tip = dict.tips[k];
      }
    });
    SLASH_COMMANDS.forEach((cmd) => {
      if (dict.tips[cmd.id]) {
        cmd.label = dict.tips[cmd.id];
      }
    });

    syncNativeMenuState();
    renderPreviewAndOutline(dom.textarea.value);
    updateHeaderAndStats();
    updateCursorStats();
    syncPathDisplay();
    if (announce) {
      persistPortableConfig();
      setStatus(dict.langSwitched(dict.langName));
    }
  }

  function cycleLanguage() {
    const idx = I18N.order.indexOf(state.lang);
    const next = I18N.order[(idx + 1) % I18N.order.length];
    applyLanguage(next, true);
  }

  function persistPortableConfig() {
    if (!tauriApi || !tauriApi.core) {
      return;
    }
    window.clearTimeout(configSaveTimer);
    configSaveTimer = window.setTimeout(() => {
      tauriApi.core
        .invoke("save_portable_config", {
          config: {
            lang: state.lang,
            theme: state.themeMode,
            mode: state.mode,
            show_toolbar: state.showToolbar,
            show_line_numbers: state.showLineNumbers,
            auto_pair: state.autoPair,
            auto_reload: state.autoReload,
            font_scale: state.fontScale,
            outline_width: Math.round(state.outlineWidth),
            split_ratio: Math.round(state.splitRatio * 10) / 10,
          },
        })
        .catch(() => {});
    }, 180);
  }

  async function loadPortableConfigFromBackend() {
    if (!tauriApi || !tauriApi.core) {
      return;
    }
    try {
      const cfg = await tauriApi.core.invoke("load_portable_config");
      if (!cfg) return;
      if (cfg.lang && I18N.locales[cfg.lang]) state.lang = cfg.lang;
      if (cfg.theme === "auto" || cfg.theme === "light" || cfg.theme === "dark") state.themeMode = cfg.theme;
      if (MODE_OPTIONS.includes(cfg.mode)) state.mode = cfg.mode;
      if (typeof cfg.show_toolbar === "boolean") state.showToolbar = cfg.show_toolbar;
      if (typeof cfg.show_line_numbers === "boolean") state.showLineNumbers = cfg.show_line_numbers;
      if (typeof cfg.auto_pair === "boolean") state.autoPair = cfg.auto_pair;
      if (typeof cfg.auto_reload === "boolean") state.autoReload = cfg.auto_reload;
      if (typeof cfg.font_scale === "number" && cfg.font_scale >= 0.5 && cfg.font_scale <= 3.0) {
        state.fontScale = cfg.font_scale;
      }
      if (typeof cfg.outline_width === "number" && cfg.outline_width >= 150 && cfg.outline_width <= 440) {
        state.outlineWidth = cfg.outline_width;
      }
      if (typeof cfg.split_ratio === "number" && cfg.split_ratio >= 25 && cfg.split_ratio <= 75) {
        state.splitRatio = cfg.split_ratio;
      }
    } catch (_) {}
  }

  function syncNativeMenuState() {
    if (!tauriApi || !tauriApi.core) {
      return;
    }
    tauriApi.core
      .invoke("sync_menu_state", {
        menuState: {
          lang: state.lang,
          mode: state.mode,
          theme: state.themeMode,
          eol: state.eol,
          encoding: state.encoding,
          show_toolbar: state.showToolbar,
          show_outline: state.outlineVisible,
          show_line_numbers: state.showLineNumbers,
          auto_pair: state.autoPair,
          auto_reload: state.autoReload,
        },
      })
      .catch(() => {});
  }

  function updateLineNumbers(force = false) {
    if (!dom.lineNumbers) {
      return;
    }
    if (!state.showLineNumbers) {
      dom.lineNumbers.classList.add("is-hidden");
      return;
    }
    const lines = countLinesFast(dom.textarea.value);
    if (lines > 50000) {
      state.showLineNumbers = false;
      dom.root.classList.remove("show-line-numbers");
      dom.lineNumbers.classList.add("is-hidden");
      syncNativeMenuState();
      setStatus("檔案超過 5 萬行，已自動停用行號欄以維持流暢");
      return;
    }
    dom.lineNumbers.classList.remove("is-hidden");
    if (!force && lines === lastGutterLines) {
      return;
    }
    lastGutterLines = lines;
    const nums = new Array(lines);
    for (let i = 0; i < lines; i += 1) {
      nums[i] = String(i + 1);
    }
    dom.lineNumbers.textContent = nums.join("\n");
    dom.lineNumbers.scrollTop = dom.textarea.scrollTop;
  }

  function applyFontScale(nextScale, announce = false) {
    const clamped = Math.min(3.0, Math.max(0.5, Math.round(nextScale * 100) / 100));
    state.fontScale = clamped;
    document.documentElement.style.setProperty("--editor-scale", String(clamped));
    try {
      localStorage.setItem(SCALE_KEY, String(clamped));
    } catch (_) {}
    if (announce) {
      persistPortableConfig();
      setStatus(t().zoomMsg(Math.round(clamped * 100)));
    }
  }

  function getSystemScheme() {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function getRenderedScheme() {
    const content = dom.meta ? dom.meta.content : "light dark";
    return content === "dark" || content === "light" ? content : getSystemScheme();
  }

  function syncCodeHighlightTheme() {
    const isDark = getRenderedScheme() === "dark";
    if (dom.hljsLight) {
      dom.hljsLight.disabled = isDark;
    }
    if (dom.hljsDark) {
      dom.hljsDark.disabled = !isDark;
    }
  }

  /* ========================================================================
     統一 Undo / Redo 歷史引擎
     ======================================================================== */

  function syncHistoryButtons() {
    if (dom.btnUndo) {
      dom.btnUndo.disabled = history.undo.length === 0;
    }
    if (dom.btnRedo) {
      dom.btnRedo.disabled = history.redo.length === 0;
    }
  }

  function resetHistory(initialValue) {
    window.clearTimeout(history.debounceTimer);
    history.undo = [];
    history.redo = [];
    history.lastValue = initialValue || "";
    history.lastStart = 0;
    history.lastEnd = 0;
    syncHistoryButtons();
  }

  function commitHistorySnapshot() {
    window.clearTimeout(history.debounceTimer);
    const ta = dom.textarea;
    if (ta.value === history.lastValue) {
      history.lastStart = ta.selectionStart;
      history.lastEnd = ta.selectionEnd;
      return;
    }
    history.undo.push({
      value: history.lastValue,
      start: history.lastStart,
      end: history.lastEnd,
    });
    if (history.undo.length > history.max) {
      history.undo.shift();
    }
    history.redo = [];
    history.lastValue = ta.value;
    history.lastStart = ta.selectionStart;
    history.lastEnd = ta.selectionEnd;
    syncHistoryButtons();
  }

  function scheduleHistoryCommit() {
    window.clearTimeout(history.debounceTimer);
    history.debounceTimer = window.setTimeout(commitHistorySnapshot, 320);
  }

  function mutateText(mutator) {
    commitHistorySnapshot();
    mutator(dom.textarea);
    commitHistorySnapshot();
    onEditorInput(true);
  }

  function isAuxiliaryInputFocused() {
    const active = document.activeElement;
    return active === dom.findInput || active === dom.replaceInput;
  }

  function performUndo() {
    if (isAuxiliaryInputFocused()) {
      document.execCommand("undo");
      return;
    }
    if (isComposing || state.mode === "read") {
      return;
    }
    commitHistorySnapshot();
    if (history.undo.length === 0) {
      setStatus("已是最早的編輯狀態");
      return;
    }
    const ta = dom.textarea;
    history.redo.push({
      value: ta.value,
      start: ta.selectionStart,
      end: ta.selectionEnd,
    });
    const prev = history.undo.pop();
    ta.value = prev.value;
    ta.focus();
    ta.setSelectionRange(prev.start, prev.end);
    history.lastValue = prev.value;
    history.lastStart = prev.start;
    history.lastEnd = prev.end;
    hideCaretPopup();
    syncHistoryButtons();
    onEditorInput(true);
    setStatus("已復原上一步");
  }

  function performRedo() {
    if (isAuxiliaryInputFocused()) {
      document.execCommand("redo");
      return;
    }
    if (isComposing || state.mode === "read") {
      return;
    }
    if (history.redo.length === 0) {
      setStatus("沒有可重做的步驟");
      return;
    }
    const ta = dom.textarea;
    history.undo.push({
      value: ta.value,
      start: ta.selectionStart,
      end: ta.selectionEnd,
    });
    const next = history.redo.pop();
    ta.value = next.value;
    ta.focus();
    ta.setSelectionRange(next.start, next.end);
    history.lastValue = next.value;
    history.lastStart = next.start;
    history.lastEnd = next.end;
    hideCaretPopup();
    syncHistoryButtons();
    onEditorInput(true);
    setStatus("已重做下一步");
  }

  /* ========================================================================
     游標像素座標量測（Mirror Div）與毛玻璃浮動提示
     ======================================================================== */

  function ensureMirrorDiv() {
    if (mirrorDiv) {
      return mirrorDiv;
    }
    mirrorDiv = document.createElement("div");
    mirrorDiv.setAttribute("aria-hidden", "true");
    mirrorDiv.style.position = "fixed";
    mirrorDiv.style.top = "-9999px";
    mirrorDiv.style.left = "-9999px";
    mirrorDiv.style.visibility = "hidden";
    mirrorDiv.style.pointerEvents = "none";
    mirrorDiv.style.whiteSpace = "pre-wrap";
    mirrorDiv.style.wordWrap = "break-word";
    mirrorDiv.style.overflowWrap = "break-word";
    document.body.appendChild(mirrorDiv);
    return mirrorDiv;
  }

  function getCaretCoordinates(ta, position) {
    const mirror = ensureMirrorDiv();
    const cs = window.getComputedStyle(ta);
    const props = [
      "boxSizing",
      "width",
      "fontFamily",
      "fontSize",
      "fontWeight",
      "fontStyle",
      "letterSpacing",
      "lineHeight",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "borderTopWidth",
      "borderRightWidth",
      "borderBottomWidth",
      "borderLeftWidth",
      "tabSize",
    ];
    props.forEach((p) => {
      mirror.style[p] = cs[p];
    });

    mirror.textContent = ta.value.slice(0, position);
    const marker = document.createElement("span");
    marker.textContent = "\u200b";
    mirror.appendChild(marker);

    const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.75 || 24;
    return {
      left: ta.offsetLeft + marker.offsetLeft - ta.scrollLeft,
      top: ta.offsetTop + marker.offsetTop - ta.scrollTop,
      lineHeight,
    };
  }

  function positionCaretPopup(caretPos) {
    const popup = dom.caretPopup;
    const pane = dom.sourcePane;
    const coords = getCaretCoordinates(dom.textarea, caretPos);

    popup.classList.remove("is-hidden");
    const popW = popup.offsetWidth || 220;
    const popH = popup.offsetHeight || 36;
    const paneW = pane.clientWidth;
    const paneH = pane.clientHeight;

    let left = coords.left;
    if (left + popW > paneW - 12) {
      left = Math.max(12, paneW - popW - 12);
    }
    if (left < 12) {
      left = 12;
    }

    let top = coords.top + coords.lineHeight + 6;
    if (top + popH > paneH - 12) {
      top = Math.max(12, coords.top - popH - 6);
    }

    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
  }

  function hideCaretPopup() {
    window.clearTimeout(popupState.hintTimer);
    popupState.type = null;
    popupState.items = [];
    popupState.selectedIndex = 0;
    dom.caretPopup.classList.add("is-hidden");
    dom.caretPopup.classList.remove("is-compact");
    dom.caretPopup.replaceChildren();
  }

  function showCompactHint(badgeText, labelText, kbdText, caretPos, type) {
    window.clearTimeout(popupState.hintTimer);
    popupState.type = type;
    popupState.items = [];
    popupState.selectedIndex = 0;

    const popup = dom.caretPopup;
    popup.classList.add("is-compact");
    popup.replaceChildren();

    const row = document.createElement("div");
    row.className = "caret-hint-row";

    const badge = document.createElement("span");
    badge.className = "caret-badge";
    badge.textContent = badgeText;

    const label = document.createElement("span");
    label.className = "caret-label";
    label.textContent = labelText;

    const kbd = document.createElement("span");
    kbd.className = "caret-kbd";
    kbd.textContent = kbdText;

    row.appendChild(badge);
    row.appendChild(label);
    row.appendChild(kbd);
    popup.appendChild(row);

    positionCaretPopup(caretPos);
  }

  function renderSlashMenu(items, lineStart, caretPos) {
    if (items.length === 0) {
      hideCaretPopup();
      return;
    }
    popupState.type = "slash";
    popupState.items = items;
    popupState.lineStart = lineStart;
    if (popupState.selectedIndex >= items.length) {
      popupState.selectedIndex = 0;
    }

    const popup = dom.caretPopup;
    popup.classList.remove("is-compact");
    popup.replaceChildren();

    const frag = document.createDocumentFragment();
    items.forEach((cmd, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = idx === popupState.selectedIndex ? "caret-item is-selected" : "caret-item";
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", idx === popupState.selectedIndex ? "true" : "false");

      const left = document.createElement("span");
      left.className = "caret-item-left";

      const badge = document.createElement("span");
      badge.className = "caret-badge";
      badge.textContent = cmd.badge;

      const label = document.createElement("span");
      label.className = "caret-label";
      label.textContent = cmd.label;

      left.appendChild(badge);
      left.appendChild(label);
      btn.appendChild(left);

      if (idx === popupState.selectedIndex) {
        const kbd = document.createElement("span");
        kbd.className = "caret-kbd";
        kbd.textContent = "Enter";
        btn.appendChild(kbd);
      }

      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        applySlashCommand(cmd);
      });
      frag.appendChild(btn);
    });

    popup.appendChild(frag);
    positionCaretPopup(caretPos);
    const activeItem = popup.querySelector(".caret-item.is-selected");
    if (activeItem) {
      activeItem.scrollIntoView({ block: "nearest" });
    }
  }

  function applySlashCommand(cmd) {
    const ta = dom.textarea;
    const caret = ta.selectionStart;
    const lineStart = popupState.lineStart;
    hideCaretPopup();

    mutateText((el) => {
      el.focus();
      el.setRangeText(cmd.snippet, lineStart, caret, "end");
      if (cmd.cursorOffset !== 0) {
        const nextPos = lineStart + cmd.snippet.length + cmd.cursorOffset;
        el.setSelectionRange(nextPos, nextPos);
      }
    });
  }

  function findClosingTokenAtCursor(ta) {
    const pos = ta.selectionStart;
    if (pos !== ta.selectionEnd) {
      return null;
    }
    const rest = ta.value.slice(pos, pos + 2);
    for (const token of CLOSING_TOKENS) {
      if (rest.startsWith(token)) {
        return token;
      }
    }
    return null;
  }

  function syncPairStatusBadge() {
    if (!dom.pairBadge) {
      return;
    }
    if (!state.autoPair || state.mode === "read") {
      dom.pairBadge.classList.add("is-hidden");
      return;
    }
    const token = findClosingTokenAtCursor(dom.textarea);
    if (token) {
      dom.pairBadge.textContent = t().pairBadge(token);
      dom.pairBadge.classList.remove("is-hidden");
    } else {
      dom.pairBadge.classList.add("is-hidden");
    }
  }

  function updateCursorStats() {
    const ta = dom.textarea;
    const { line, col } = getCursorLineColFast(ta.value, ta.selectionStart || 0);
    if (dom.statCursor) {
      dom.statCursor.textContent = t().statCursor(line, col);
    }
    syncPairStatusBadge();
  }

  /**
   * 同步右側預覽區捲動位置：支援編輯區捲動比例與游標輸入即時追隨
   */
  function syncPreviewToEditor(fromCaret = false) {
    if (state.mode !== "split" || state.isLargeFile) {
      return;
    }
    const ta = dom.textarea;
    const maxPrev = dom.previewPane.scrollHeight - dom.previewPane.clientHeight;
    if (maxPrev <= 0) {
      return;
    }
    if (fromCaret) {
      const totalLines = countLinesFast(ta.value);
      const { line: curLine } = getCursorLineColFast(ta.value, ta.selectionStart || 0);
      if (totalLines - curLine <= 2) {
        dom.previewPane.scrollTop = maxPrev;
        return;
      }
      const lineRatio = Math.max(0, Math.min(1, (curLine - 1) / Math.max(1, totalLines - 1)));
      dom.previewPane.scrollTop = lineRatio * maxPrev;
      return;
    }
    const maxSrc = ta.scrollHeight - ta.clientHeight;
    if (maxSrc <= 0) {
      return;
    }
    const ratio = ta.scrollTop / maxSrc;
    dom.previewPane.scrollTop = ratio * maxPrev;
  }

  function updateCaretSuggestions() {
    window.clearTimeout(popupState.hintTimer);
    updateCursorStats();
    if (isComposing || state.mode === "read" || state.isLargeFile) {
      hideCaretPopup();
      return;
    }
    const ta = dom.textarea;
    if (ta.selectionStart !== ta.selectionEnd) {
      hideCaretPopup();
      return;
    }

    const pos = ta.selectionStart;
    const val = ta.value;
    const lineStart = val.lastIndexOf("\n", pos - 1) + 1;
    const beforeCursor = val.slice(lineStart, pos);

    // 1. Notion 風格行首 `/` 指令選單（僅在有匹配指令時展開，避免干擾 /usr/bin 路徑）
    if (beforeCursor.startsWith("/") && !beforeCursor.includes(" ")) {
      const query = beforeCursor.slice(1).toLowerCase();
      const matched = SLASH_COMMANDS.filter(
        (c) => !query || c.label.toLowerCase().includes(query) || c.keywords.toLowerCase().includes(query)
      );
      if (matched.length > 0) {
        renderSlashMenu(matched, lineStart, pos);
      } else {
        hideCaretPopup();
      }
      return;
    }

    // 2. 行首 `#` / `##` / `###` 標題微提示（不搶 Enter，按 Tab 補空白）
    if (HEADING_HINTS[beforeCursor]) {
      const info = HEADING_HINTS[beforeCursor];
      popupState.lineStart = lineStart;
      popupState.hintTimer = window.setTimeout(() => {
        if (dom.textarea.selectionStart !== pos) {
          return;
        }
        showCompactHint(info.badge, `${info.label} · 按 Tab 補空白`, "Tab", pos, "heading");
      }, 60);
      return;
    }

    if (popupState.type === "slash" || popupState.type === "heading") {
      hideCaretPopup();
    }
  }

  /* ========================================================================
     浮動毛玻璃搜尋 / 取代列 (Ctrl+F / Ctrl+H)
     ======================================================================== */

  function computeFindMatches() {
    const query = dom.findInput.value;
    findState.matches = [];
    findState.currentIndex = -1;
    if (!query) {
      dom.findCount.textContent = "0/0";
      return;
    }
    const hay = findState.caseSensitive ? dom.textarea.value : dom.textarea.value.toLowerCase();
    const needle = findState.caseSensitive ? query : query.toLowerCase();
    let idx = 0;
    while (idx <= hay.length) {
      const found = hay.indexOf(needle, idx);
      if (found === -1) {
        break;
      }
      findState.matches.push({ start: found, end: found + query.length });
      idx = found + Math.max(1, query.length);
    }
    if (findState.matches.length === 0) {
      dom.findCount.textContent = "0/0";
      return;
    }
    const curPos = dom.textarea.selectionStart;
    const nextIdx = findState.matches.findIndex((m) => m.start >= curPos);
    findState.currentIndex = nextIdx >= 0 ? nextIdx : 0;
    dom.findCount.textContent = `${findState.currentIndex + 1}/${findState.matches.length}`;
  }

  function highlightCurrentMatch(focusEditor = false) {
    if (findState.matches.length === 0 || findState.currentIndex < 0) {
      dom.findCount.textContent = "0/0";
      return;
    }
    const m = findState.matches[findState.currentIndex];
    dom.findCount.textContent = `${findState.currentIndex + 1}/${findState.matches.length}`;
    const ta = dom.textarea;
    if (focusEditor) {
      ta.focus();
    }
    ta.setSelectionRange(m.start, m.end);
    const coords = getCaretCoordinates(ta, m.start);
    const targetScroll = Math.max(0, ta.scrollTop + coords.top - ta.clientHeight * 0.35);
    ta.scrollTop = targetScroll;
    updateCursorStats();
  }

  function jumpToFindMatch(step) {
    if (!dom.findInput.value) {
      return;
    }
    if (findState.matches.length === 0) {
      computeFindMatches();
    }
    if (findState.matches.length === 0) {
      setStatus("找不到相符的文字");
      return;
    }
    const total = findState.matches.length;
    findState.currentIndex = (findState.currentIndex + step + total) % total;
    highlightCurrentMatch(false);
  }

  function openFindBar(withReplace = false) {
    if (state.mode === "read") {
      setMode("split");
    }
    findState.open = true;
    findState.showReplace = withReplace || findState.showReplace;
    dom.findBar.classList.remove("is-hidden");
    dom.replaceRow.classList.toggle("is-hidden", !findState.showReplace);
    dom.btnFindToggleReplace.classList.toggle("is-active", findState.showReplace);

    const ta = dom.textarea;
    if (ta.selectionStart !== ta.selectionEnd) {
      const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (sel && !sel.includes("\n") && sel.length <= 80) {
        dom.findInput.value = sel;
      }
    }
    dom.findInput.focus();
    dom.findInput.select();
    computeFindMatches();
    if (findState.matches.length > 0) {
      highlightCurrentMatch(false);
    }
  }

  function closeFindBar() {
    findState.open = false;
    findState.showReplace = false;
    dom.findBar.classList.add("is-hidden");
    dom.replaceRow.classList.add("is-hidden");
    if (state.mode !== "read") {
      dom.textarea.focus();
    }
  }

  function replaceCurrentMatch() {
    if (findState.matches.length === 0 || findState.currentIndex < 0) {
      computeFindMatches();
    }
    if (findState.matches.length === 0) {
      return;
    }
    const m = findState.matches[findState.currentIndex];
    const rep = dom.replaceInput.value;
    mutateText((ta) => {
      ta.setRangeText(rep, m.start, m.end, "end");
    });
    computeFindMatches();
    if (findState.matches.length > 0) {
      highlightCurrentMatch(false);
    }
    setStatus("已取代 1 處項目");
  }

  function replaceAllMatches() {
    const query = dom.findInput.value;
    if (!query) {
      return;
    }
    computeFindMatches();
    const count = findState.matches.length;
    if (count === 0) {
      setStatus("找不到可取代的項目");
      return;
    }
    const rep = dom.replaceInput.value;
    mutateText((ta) => {
      let out = "";
      let last = 0;
      for (const m of findState.matches) {
        out += ta.value.slice(last, m.start) + rep;
        last = m.end;
      }
      out += ta.value.slice(last);
      ta.value = out;
      ta.setSelectionRange(0, 0);
    });
    computeFindMatches();
    setStatus(`已全部取代 ${count} 處項目（可按 Ctrl+Z 復原）`);
  }

  /* ========================================================================
     介面排版、預覽（含程式碼一鍵複製與本地圖片離線解析）與大綱
     ======================================================================== */

  function applyLayoutClasses() {
    dom.root.classList.toggle("hide-toolbar", !state.showToolbar);
    dom.root.classList.toggle("show-line-numbers", state.showLineNumbers);
    dom.root.classList.toggle("mode-read", state.mode === "read");
    dom.root.classList.toggle("mode-split", state.mode === "split");
    dom.root.classList.toggle("mode-source", state.mode === "source");
    dom.outlinePane.classList.toggle("is-hidden", !state.outlineVisible);
    if (dom.splitterOutline) {
      dom.splitterOutline.classList.toggle("is-hidden", !state.outlineVisible);
    }
  }

  function syncStatusControls() {
    if (dom.btnAutoPair) {
      dom.btnAutoPair.classList.toggle("is-active", state.autoPair);
    }
    if (dom.btnOutline) {
      dom.btnOutline.classList.toggle("is-active", state.outlineVisible);
    }
    dom.btnMode.textContent = getModeLabel(state.mode);

    dom.btnEol.textContent = state.eol;
    dom.btnEol.classList.toggle("is-changed", state.eol !== state.savedEol);

    dom.btnEncoding.textContent = state.encoding;
    dom.btnEncoding.classList.toggle("is-changed", state.encoding !== state.savedEncoding);
    syncPairStatusBadge();
    syncPathDisplay();
  }

  function recomputeDirty(currentValue) {
    const normalizedCurrent = (currentValue || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const normalizedSaved = (state.savedContent || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    state.isDirty =
      normalizedCurrent !== normalizedSaved ||
      state.eol !== state.savedEol ||
      state.encoding !== state.savedEncoding;
  }

  function attachCodeCopyButtons() {
    const blocks = dom.previewArticle.querySelectorAll("pre");
    blocks.forEach((pre) => {
      const code = pre.querySelector("code");
      if (!code || !pre.parentNode) {
        return;
      }
      const wrap = document.createElement("div");
      wrap.className = "code-block-wrap";
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(pre);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "code-copy-btn";
      btn.textContent = t().copyCode;
      btn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(code.textContent || "");
          btn.textContent = t().copiedCode;
          btn.classList.add("is-copied");
          window.setTimeout(() => {
            btn.textContent = t().copyCode;
            btn.classList.remove("is-copied");
          }, 1400);
        } catch (_) {
          setStatus("複製程式碼失敗，請手動選取複製");
        }
      });
      wrap.appendChild(btn);
    });
  }

  function resolveLocalPreviewImages() {
    if (!state.currentPath || !tauriApi || !tauriApi.core) {
      return Promise.resolve();
    }
    const imgs = Array.from(dom.previewArticle.querySelectorAll("img"));
    const tasks = imgs.map((img) => {
      const rawSrc = img.getAttribute("src") || "";
      if (!rawSrc || /^(https?:|data:|blob:|asset:)/i.test(rawSrc)) {
        return Promise.resolve();
      }
      const cacheKey = `${state.currentPath}|${rawSrc}`;
      if (localImageCache.has(cacheKey)) {
        img.src = localImageCache.get(cacheKey);
        return Promise.resolve();
      }
      return tauriApi.core
        .invoke("read_local_image_data_url", { docPath: state.currentPath, relPath: rawSrc })
        .then((dataUrl) => {
          localImageCache.set(cacheKey, dataUrl);
          img.src = dataUrl;
        })
        .catch(() => {});
    });
    return Promise.all(tasks);
  }

  function renderPreviewAndOutline(markdownText) {
    // 大檔純文字極速模式下跳過沉重全檔 DOM 解析
    if (state.isLargeFile && state.mode === "source") {
      return;
    }
    const text = markdownText || "";
    const truncated = state.isLargeFile && text.length > LARGE_PREVIEW_LIMIT;
    const renderInput = truncated ? text.slice(0, LARGE_PREVIEW_LIMIT) : text;

    const rawHtml = md.render(renderInput);
    const safeFragment = window.DOMPurify.sanitize(rawHtml, { RETURN_DOM_FRAGMENT: true });
    dom.previewArticle.replaceChildren(safeFragment);
    if (truncated) {
      const banner = document.createElement("div");
      banner.className = "large-preview-banner";
      banner.textContent = "大型檔案極速保護：預覽僅顯示前 200 KB，原始碼編輯與存檔仍保留 100% 完整內容。";
      dom.previewArticle.appendChild(banner);
    }
    attachCodeCopyButtons();
    resolveLocalPreviewImages();

    const headings = Array.from(dom.previewArticle.querySelectorAll("h1, h2, h3, h4"));
    dom.outlineList.replaceChildren();

    if (headings.length === 0) {
      const empty = document.createElement("div");
      empty.className = "outline-empty";
      empty.textContent = t().outlineEmpty;
      dom.outlineList.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    headings.forEach((heading, idx) => {
      const hid = `nanomd-h-${idx}`;
      heading.id = hid;
      const level = Number(heading.tagName.slice(1));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `outline-item outline-lvl-${level}`;
      btn.textContent = heading.textContent.trim();
      btn.title = btn.textContent;
      btn.addEventListener("click", () => {
        if (state.mode === "source") {
          setMode("split");
        }
        const target = document.getElementById(hid);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
      frag.appendChild(btn);
    });
    dom.outlineList.appendChild(frag);
  }

  function updateHeaderAndStats() {
    applyLayoutClasses();
    syncStatusControls();
    syncCodeHighlightTheme();

    const content = dom.textarea.value;
    const lines = countLinesFast(content);
    dom.fileName.textContent = state.currentName;
    dom.fileName.title = state.currentPath || state.currentName;
    dom.dirtyDot.classList.toggle("is-hidden", !state.isDirty);
    dom.statChars.textContent = t().statChars(content.length);
    dom.statLines.textContent = t().statLines(lines);

    const winTitle = `${state.isDirty ? "● " : ""}${state.currentName} — NanoMD`;
    document.title = winTitle;
    if (tauriApi && tauriApi.window && tauriApi.window.getCurrentWindow) {
      tauriApi.window.getCurrentWindow().setTitle(winTitle).catch(() => {});
    }
  }

  function setMode(nextMode) {
    state.mode = MODE_OPTIONS.includes(nextMode) ? nextMode : "read";
    try {
      localStorage.setItem(MODE_KEY, state.mode);
    } catch (_) {}
    if (state.mode === "read") {
      hideCaretPopup();
    }
    if (state.mode !== "source") {
      renderPreviewAndOutline(dom.textarea.value);
    }
    updateHeaderAndStats();
    updateLineNumbers(false);
    syncNativeMenuState();
    persistPortableConfig();
    if (state.mode !== "read") {
      dom.textarea.focus();
    }
    setStatus(t().modeSwitched(getModeLabel(state.mode)));
  }

  function cycleEditorMode() {
    const idx = MODE_OPTIONS.indexOf(state.mode);
    setMode(MODE_OPTIONS[(idx + 1) % MODE_OPTIONS.length]);
  }

  function setThemeMode(themeMode) {
    state.themeMode = themeMode === "light" || themeMode === "dark" ? themeMode : "auto";
    try {
      if (state.themeMode === "auto") {
        localStorage.removeItem(THEME_KEY);
        dom.meta.content = "light dark";
      } else {
        localStorage.setItem(THEME_KEY, state.themeMode);
        dom.meta.content = state.themeMode;
      }
    } catch (_) {
      dom.meta.content = state.themeMode === "auto" ? "light dark" : state.themeMode;
    }
    syncCodeHighlightTheme();
    syncNativeMenuState();
    persistPortableConfig();
    const label = state.themeMode === "auto" ? "跟隨系統（自動）" : state.themeMode === "dark" ? t().themeDark : t().themeLight;
    setStatus(`主題：${label}`);
  }

  function setEolValue(nextEol) {
    if (!EOL_OPTIONS.includes(nextEol)) return;
    state.eol = nextEol;
    recomputeDirty(dom.textarea.value);
    updateHeaderAndStats();
    syncNativeMenuState();
    setStatus(`換行格式：${state.eol}（按 Ctrl+S 儲存生效）`);
  }

  function setEncodingValue(nextEnc) {
    if (!ENCODING_OPTIONS.includes(nextEnc)) return;
    state.encoding = nextEnc;
    recomputeDirty(dom.textarea.value);
    updateHeaderAndStats();
    syncNativeMenuState();
    setStatus(`存檔編碼：${state.encoding}（按 Ctrl+S 轉換儲存）`);
  }

  function toggleAutoPair() {
    state.autoPair = !state.autoPair;
    try {
      localStorage.setItem(AUTOPAIR_KEY, state.autoPair ? "1" : "0");
    } catch (_) {}
    if (!state.autoPair && popupState.type === "pair") {
      hideCaretPopup();
    }
    syncStatusControls();
    syncNativeMenuState();
    persistPortableConfig();
    setStatus(state.autoPair ? t().autoPairOn : t().autoPairOff);
  }

  function toggleAutoReload() {
    state.autoReload = !state.autoReload;
    syncNativeMenuState();
    persistPortableConfig();
    setStatus(state.autoReload ? "已開啟外部變更自動重新載入" : "已關閉自動重載（外部更新時將改為橫幅詢問）");
  }

  function toggleLineNumbers() {
    state.showLineNumbers = !state.showLineNumbers;
    try {
      localStorage.setItem(LINE_NUMBERS_KEY, state.showLineNumbers ? "1" : "0");
    } catch (_) {}
    if (state.showLineNumbers && state.mode === "read") {
      state.mode = "split";
      try {
        localStorage.setItem(MODE_KEY, "split");
      } catch (_) {}
    }
    updateHeaderAndStats();
    updateLineNumbers(true);
    syncNativeMenuState();
    persistPortableConfig();
    setStatus(state.showLineNumbers ? "已顯示行號" : "已隱藏行號");
  }

  function toggleToolbar() {
    if (state.mode === "read") {
      state.showToolbar = true;
      state.mode = "split";
      try {
        localStorage.setItem(TOOLBAR_KEY, "1");
        localStorage.setItem(MODE_KEY, "split");
      } catch (_) {}
      updateHeaderAndStats();
      syncNativeMenuState();
      persistPortableConfig();
      dom.textarea.focus();
      setStatus(t().toolbarOn);
      return;
    }
    state.showToolbar = !state.showToolbar;
    try {
      localStorage.setItem(TOOLBAR_KEY, state.showToolbar ? "1" : "0");
    } catch (_) {}
    updateHeaderAndStats();
    syncNativeMenuState();
    persistPortableConfig();
    setStatus(state.showToolbar ? t().toolbarOn : t().toolbarOff);
  }

  function toggleOutline() {
    state.outlineVisible = !state.outlineVisible;
    updateHeaderAndStats();
    syncNativeMenuState();
    setStatus(state.outlineVisible ? t().outlineOn : t().outlineOff);
  }

  function applyFormat(fmt) {
    if (state.mode === "read") {
      setMode("split");
    }
    hideCaretPopup();
    mutateText((ta) => {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const selected = ta.value.slice(start, end);

      let replacement = selected;
      let cursorOffset = 0;

      switch (fmt) {
        case "h1":
          replacement = `# ${selected || "一級標題"}`;
          break;
        case "h2":
          replacement = `## ${selected || "二級標題"}`;
          break;
        case "h3":
          replacement = `### ${selected || "三級標題"}`;
          break;
        case "bold":
          replacement = `**${selected || "粗體文字"}**`;
          break;
        case "italic":
          replacement = `*${selected || "斜體文字"}*`;
          break;
        case "strike":
          replacement = `~~${selected || "刪除線文字"}~~`;
          break;
        case "ul":
          replacement = `- ${selected || "項目內容"}`;
          break;
        case "ol":
          replacement = `1. ${selected || "編號項目"}`;
          break;
        case "task":
          replacement = `- [ ] ${selected || "待辦事項"}`;
          break;
        case "quote":
          replacement = `> ${selected || "引用內容"}`;
          break;
        case "code":
          replacement = `\`${selected || "code"}\``;
          break;
        case "codeblock":
          replacement = `\n\`\`\`\n${selected || "程式碼"}\n\`\`\`\n`;
          break;
        case "table":
          replacement = "\n| 欄位一 | 欄位二 |\n| :--- | :--- |\n| 內容 | 內容 |\n";
          break;
        case "link":
          replacement = `[${selected || "連結文字"}](https://)`;
          cursorOffset = -1;
          break;
        case "hr":
          replacement = "\n---\n";
          break;
        default:
          return;
      }

      ta.focus();
      ta.setRangeText(replacement, start, end, "end");
      if (cursorOffset !== 0) {
        const pos = start + replacement.length + cursorOffset;
        ta.setSelectionRange(pos, pos);
      }
    });
  }

  let renderTimer = null;
  function onEditorInput(skipHistorySchedule = false) {
    const val = dom.textarea.value;
    if (!skipHistorySchedule) {
      scheduleHistoryCommit();
    }
    recomputeDirty(val);
    updateHeaderAndStats();
    updateCursorStats();
    updateLineNumbers(false);
    if (findState.open) {
      computeFindMatches();
    }
    window.clearTimeout(renderTimer);
    const delay = state.isLargeFile ? 500 : 60;
    renderTimer = window.setTimeout(() => {
      renderPreviewAndOutline(val);
      syncPreviewToEditor(true);
    }, delay);
  }

  /* ========================================================================
     本機檔案讀寫、剪貼簿截圖貼上、列印與關窗攔截
     ======================================================================== */

  async function handlePasteImage(event) {
    const items = event.clipboardData && event.clipboardData.items ? Array.from(event.clipboardData.items) : [];
    const imgItem = items.find((item) => item.type && item.type.startsWith("image/"));
    if (!imgItem) {
      return;
    }
    event.preventDefault();
    if (!tauriApi || !tauriApi.core) {
      setStatus("請使用 NanoMD.exe 以支援剪貼簿截圖自動存檔");
      return;
    }
    const file = imgItem.getAsFile();
    if (!file) {
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const ext = (imgItem.type.split("/")[1] || "png").replace("jpeg", "jpg");
      const relPath = await tauriApi.core.invoke("save_clipboard_image", {
        docPath: state.currentPath,
        bytes: Array.from(new Uint8Array(buf)),
        ext,
      });
      mutateText((ta) => {
        const s = ta.selectionStart;
        ta.setRangeText(`![截圖](${relPath})`, s, ta.selectionEnd, "end");
      });
      setStatus(`已存入截圖：${relPath}`);
    } catch (err) {
      setStatus(`貼上截圖失敗：${String(err)}`);
    }
  }

  async function confirmDiscardIfDirty() {
    if (!state.isDirty) {
      return true;
    }
    const dict = t();
    const promptText = dict.dirtyPrompt(state.currentName);
    if (tauriApi && tauriApi.dialog && tauriApi.dialog.ask) {
      return Boolean(await tauriApi.dialog.ask(promptText, { title: dict.dirtyTitle, kind: "warning" }));
    }
    return window.confirm(promptText);
  }

  function hideReloadBanner() {
    if (dom.reloadBanner) {
      dom.reloadBanner.classList.add("is-hidden");
    }
  }

  function showReloadBanner() {
    if (!dom.reloadBanner) {
      return;
    }
    if (dom.reloadBannerText) {
      dom.reloadBannerText.textContent = state.isDirty
        ? "此檔案已於外部被修改（重新載入將捨棄目前未儲存變更）"
        : "此檔案已於外部被修改";
    }
    dom.reloadBanner.classList.remove("is-hidden");
  }

  async function reloadCurrentFilePreservingScroll(isAuto = false) {
    if (!state.currentPath || !tauriApi || !tauriApi.core) {
      return;
    }
    const prevSrcScroll = dom.textarea.scrollTop;
    const prevPreviewScroll = dom.previewPane.scrollTop;
    try {
      const payload = await tauriApi.core.invoke("read_markdown_file", { path: state.currentPath });
      hideReloadBanner();
      applyLoadedPayload(payload, true);
      dom.textarea.scrollTop = prevSrcScroll;
      dom.previewPane.scrollTop = prevPreviewScroll;
      if (dom.lineNumbers && state.showLineNumbers) {
        dom.lineNumbers.scrollTop = prevSrcScroll;
      }
      setStatus(isAuto ? "檔案已於外部更新，已自動重新載入" : "已重新載入最新檔案內容");
    } catch (err) {
      setStatus(`重新載入失敗：${String(err)}`);
    }
  }

  async function checkExternalFileChange() {
    if (externalCheckBusy || !state.currentPath || !tauriApi || !tauriApi.core || document.hidden) {
      return;
    }
    externalCheckBusy = true;
    try {
      const diskMtime = await tauriApi.core.invoke("get_file_mtime_ms", { path: state.currentPath });
      if (diskMtime && diskMtime !== state.lastFileMtimeMs && diskMtime !== state.ignoredMtimeMs) {
        if (state.autoReload && !state.isDirty) {
          await reloadCurrentFilePreservingScroll(true);
        } else {
          showReloadBanner();
        }
      }
    } catch (_) {
      // 忽略檔案短暫鎖定或外部移動
    } finally {
      externalCheckBusy = false;
    }
  }

  function applyLoadedPayload(payload, silentStatus = false) {
    localImageCache.clear();
    hideReloadBanner();
    state.currentPath = payload.path;
    state.currentName = payload.name;
    state.savedContent = payload.content;
    state.savedEol = payload.eol || "CRLF";
    state.savedEncoding = payload.encoding || "UTF-8";
    state.eol = state.savedEol;
    state.encoding = state.savedEncoding;
    state.lastFileMtimeMs = payload.mtime_ms || 0;
    state.ignoredMtimeMs = 0;
    state.isDirty = false;
    state.isLargeFile = payload.content.length > LARGE_FILE_THRESHOLD;
    history.max = state.isLargeFile ? 25 : 250;

    dom.textarea.value = payload.content;
    resetHistory(payload.content);
    hideCaretPopup();

    if (state.isLargeFile) {
      state.mode = "source";
      state.outlineVisible = false;
    } else {
      renderPreviewAndOutline(payload.content);
    }

    if (!silentStatus) {
      dom.previewPane.scrollTop = 0;
      dom.sourcePane.scrollTop = 0;
    }
    updateHeaderAndStats();
    updateCursorStats();
    updateLineNumbers(true);
    syncNativeMenuState();

    if (!silentStatus) {
      if (state.isLargeFile) {
        const mb = (payload.content.length / (1024 * 1024)).toFixed(2);
        setStatus(`大型檔案（約 ${mb} MB），已自動啟用純文字極速模式`, 4000);
      } else {
        setStatus(t().openedMsg(payload.name, state.encoding, state.eol));
      }
    }
  }

  async function openPathViaBackend(filePath) {
    if (!tauriApi || !tauriApi.core) {
      setStatus("目前為瀏覽器預覽模式，請啟動 NanoMD.exe 以讀寫本機檔案");
      return;
    }
    try {
      const payload = await tauriApi.core.invoke("read_markdown_file", { path: filePath });
      applyLoadedPayload(payload);
    } catch (err) {
      setStatus(`開啟失敗：${String(err)}`);
    }
  }

  async function handleOpenFile() {
    if (!(await confirmDiscardIfDirty())) {
      return;
    }
    if (!tauriApi || !tauriApi.dialog) {
      setStatus("請使用編譯後的 NanoMD.exe 開啟本機檔案");
      return;
    }
    const selected = await tauriApi.dialog.open({
      multiple: false,
      title: "選擇 Markdown 檔案",
      filters: [
        { name: "Markdown 文件", extensions: ["md", "markdown", "mdown", "txt"] },
        { name: "所有檔案", extensions: ["*"] },
      ],
    });
    if (typeof selected === "string" && selected) {
      await openPathViaBackend(selected);
    }
  }

  async function handleSaveFile(forceSaveAs = false) {
    if (!tauriApi || !tauriApi.core) {
      setStatus("目前為瀏覽器預覽模式，請使用 NanoMD.exe 儲存");
      return;
    }
    const content = dom.textarea.value;
    let targetPath = forceSaveAs ? "" : state.currentPath;

    if (!targetPath) {
      const picked = await tauriApi.dialog.save({
        title: "儲存檔案",
        defaultPath: state.currentName || t().untitled,
        filters: [
          { name: "Markdown 文件 (*.md)", extensions: ["md", "markdown"] },
          { name: "純文字檔 (*.txt)", extensions: ["txt"] },
          { name: "所有檔案 (*.*)", extensions: ["*"] },
        ],
      });
      if (!picked) {
        return;
      }
      targetPath = picked;
    }

    try {
      const saveRes = await tauriApi.core.invoke("write_markdown_file", {
        path: targetPath,
        content,
        eol: state.eol,
        encoding: state.encoding,
      });
      const savedName = typeof saveRes === "string" ? saveRes : saveRes.name;
      const lossy = Boolean(saveRes && saveRes.lossy);
      if (saveRes && saveRes.mtime_ms) {
        state.lastFileMtimeMs = saveRes.mtime_ms;
        state.ignoredMtimeMs = 0;
      }
      hideReloadBanner();
      state.currentPath = targetPath;
      state.currentName = savedName;
      state.savedContent = content;
      state.savedEol = state.eol;
      state.savedEncoding = state.encoding;
      state.isDirty = false;
      updateHeaderAndStats();
      const now = new Date();
      const stamp = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
      setStatus(t().savedMsg(savedName, state.encoding, state.eol, stamp, lossy));
    } catch (err) {
      setStatus(`儲存失敗：${String(err)}`);
    }
  }

  async function handleNewFile() {
    if (!(await confirmDiscardIfDirty())) {
      return;
    }
    localImageCache.clear();
    hideReloadBanner();
    state.currentPath = "";
    state.currentName = t().untitled;
    state.savedContent = "";
    state.savedEol = "CRLF";
    state.savedEncoding = "UTF-8";
    state.eol = "CRLF";
    state.encoding = "UTF-8";
    state.lastFileMtimeMs = 0;
    state.ignoredMtimeMs = 0;
    state.isDirty = false;
    state.isLargeFile = false;
    history.max = 250;
    dom.textarea.value = "";
    resetHistory("");
    hideCaretPopup();
    renderPreviewAndOutline("");
    setMode("split");
    updateCursorStats();
    syncPathDisplay();
    setStatus(t().newDocMsg);
  }

  async function handleExportPdf() {
    if (!tauriApi || !tauriApi.dialog || !tauriApi.core) {
      handlePrintDocument();
      return;
    }
    const baseName = (state.currentName || t().untitled).replace(/\.[^.]+$/, "");
    const picked = await tauriApi.dialog.save({
      title: "匯出為 PDF",
      defaultPath: `${baseName}.pdf`,
      filters: [{ name: "PDF 文件 (*.pdf)", extensions: ["pdf"] }],
    });
    if (!picked) {
      return;
    }

    renderPreviewAndOutline(dom.textarea.value);
    setStatus(t().exportingPdf, 0);
    await resolveLocalPreviewImages();

    // 序列化已由 DOMPurify 淨化之預覽節點（零 innerHTML，並移除複製按鈕）
    const clone = dom.previewArticle.cloneNode(true);
    clone.querySelectorAll(".code-copy-btn").forEach((b) => b.remove());
    const articleHtml = new XMLSerializer().serializeToString(clone);
    const fullHtml = [
      "<!DOCTYPE html><html lang='zh-Hant-TW'><head><meta charset='UTF-8'>",
      "<style>",
      "@page{margin:16mm 14mm;}",
      "body{margin:0;font-family:'Noto Sans TC','Microsoft JhengHei','PingFang TC','Segoe UI',sans-serif;color:#111827;background:#fff;font-size:11.5pt;line-height:1.7;}",
      "h1,h2,h3,h4{font-weight:800;line-height:1.35;margin:1.3em 0 .5em;}",
      "h1{font-size:1.75em;border-bottom:1px solid #d4d4d8;padding-bottom:.3em;}",
      "h2{font-size:1.35em;border-bottom:1px solid #d4d4d8;padding-bottom:.25em;}",
      "p,li{color:#1f2937;} a{color:#1d4ed8;}",
      "code{font-family:'JetBrains Mono','Cascadia Code','Consolas',monospace;font-size:.88em;background:#f4f4f5;border:1px solid #e4e4e7;padding:1px 4px;border-radius:4px;}",
      "pre{background:#f4f4f5;border:1px solid #e4e4e7;border-radius:6px;padding:10px 12px;overflow-x:auto;break-inside:avoid;}",
      "pre code{border:none;background:transparent;padding:0;}",
      "blockquote{margin:1em 0;padding:6px 12px;border-left:3px solid #18181b;background:#f4f4f5;color:#4b5563;break-inside:avoid;}",
      "table{width:100%;border-collapse:collapse;margin:1em 0;font-size:10.5pt;break-inside:avoid;}",
      "th,td{border:1px solid #d4d4d8;padding:6px 8px;text-align:left;} th{background:#f4f4f5;}",
      "img{max-width:100%;border-radius:6px;}",
      "</style></head><body>",
      articleHtml,
      "</body></html>",
    ].join("");

    try {
      const pdfName = await tauriApi.core.invoke("export_pdf_file", {
        path: picked,
        html: fullHtml,
      });
      setStatus(t().exportedPdf(pdfName), 3500);
    } catch (err) {
      setStatus(t().exportPdfFail(String(err)), 5000);
    }
  }

  function handlePrintDocument() {
    renderPreviewAndOutline(dom.textarea.value);
    window.print();
  }

  async function handleQuitApp() {
    if (!(await confirmDiscardIfDirty())) {
      return;
    }
    state.isDirty = false;
    if (tauriApi && tauriApi.core) {
      try {
        await tauriApi.core.invoke("force_exit_app");
        return;
      } catch (_) {}
    }
    if (tauriApi && tauriApi.window && tauriApi.window.getCurrentWindow) {
      await tauriApi.window.getCurrentWindow().destroy();
    } else {
      window.close();
    }
  }

  function setupNativeEvents() {
    if (!tauriApi) {
      return;
    }

    // 未存檔關閉視窗攔截保護（已開通 core:window:allow-destroy + force_exit_app 雙保險）
    if (tauriApi.window && tauriApi.window.getCurrentWindow) {
      const currentWin = tauriApi.window.getCurrentWindow();
      if (currentWin && currentWin.onCloseRequested) {
        currentWin.onCloseRequested(async (event) => {
          if (!state.isDirty) {
            return;
          }
          event.preventDefault();
          const confirmed = await confirmDiscardIfDirty();
          if (confirmed) {
            state.isDirty = false;
            try {
              await currentWin.destroy();
            } catch (_) {
              if (tauriApi.core) {
                await tauriApi.core.invoke("force_exit_app");
              }
            }
          }
        });
      }
    }

    if (!tauriApi.event || !tauriApi.event.listen) {
      return;
    }

    tauriApi.event.listen("menu-action", (event) => {
      const action = event && event.payload ? String(event.payload) : "";
      switch (action) {
        case "menu_new":
          handleNewFile();
          break;
        case "menu_open":
          handleOpenFile();
          break;
        case "menu_save":
          handleSaveFile(false);
          break;
        case "menu_save_as":
          handleSaveFile(true);
          break;
        case "menu_export_pdf":
          handleExportPdf();
          break;
        case "menu_print":
          handlePrintDocument();
          break;
        case "menu_quit":
          handleQuitApp();
          break;
        case "menu_undo":
          performUndo();
          break;
        case "menu_redo":
          performRedo();
          break;
        case "menu_find":
          openFindBar(false);
          break;
        case "menu_replace":
          openFindBar(true);
          break;
        case "menu_mode_read":
          setMode("read");
          break;
        case "menu_mode_split":
          setMode("split");
          break;
        case "menu_mode_source":
          setMode("source");
          break;
        case "menu_cycle_mode":
          cycleEditorMode();
          break;
        case "menu_toggle_toolbar":
          toggleToolbar();
          break;
        case "menu_toggle_outline":
          toggleOutline();
          break;
        case "menu_toggle_line_numbers":
          toggleLineNumbers();
          break;
        case "menu_zoom_in":
          applyFontScale(state.fontScale + 0.1, true);
          break;
        case "menu_zoom_out":
          applyFontScale(state.fontScale - 0.1, true);
          break;
        case "menu_zoom_reset":
          applyFontScale(1, true);
          break;
        case "menu_theme_auto":
          setThemeMode("auto");
          break;
        case "menu_theme_light":
          setThemeMode("light");
          break;
        case "menu_theme_dark":
          setThemeMode("dark");
          break;
        case "menu_toggle_autopair":
          toggleAutoPair();
          break;
        case "menu_toggle_auto_reload":
          toggleAutoReload();
          break;
        default:
          if (action.startsWith("menu_lang_")) {
            applyLanguage(action.slice("menu_lang_".length), true);
          } else if (action.startsWith("menu_eol_")) {
            setEolValue(action.slice("menu_eol_".length));
          } else if (action.startsWith("menu_enc_")) {
            setEncodingValue(action.slice("menu_enc_".length));
          }
          break;
      }
    });

    tauriApi.event.listen("tauri://drag-enter", () => {
      dom.dropOverlay.classList.remove("is-hidden");
    });
    tauriApi.event.listen("tauri://drag-leave", () => {
      dom.dropOverlay.classList.add("is-hidden");
    });
    tauriApi.event.listen("tauri://drag-drop", async (event) => {
      dom.dropOverlay.classList.add("is-hidden");
      const paths = event && event.payload && event.payload.paths ? event.payload.paths : [];
      if (paths.length > 0 && (await confirmDiscardIfDirty())) {
        await openPathViaBackend(paths[0]);
      }
    });
  }

  /* ========================================================================
     鍵盤互動：IME 防護、清單 Enter 續行、自動配對、Tab 跳出、Slash 與快捷鍵
     ======================================================================== */

  function tryListContinuation(ta) {
    if (ta.selectionStart !== ta.selectionEnd) {
      return false;
    }
    const pos = ta.selectionStart;
    const val = ta.value;
    const lineStart = val.lastIndexOf("\n", pos - 1) + 1;
    const nextNl = val.indexOf("\n", pos);
    const lineEnd = nextNl === -1 ? val.length : nextNl;
    const lineText = val.slice(lineStart, pos);
    const afterCursor = val.slice(pos, lineEnd);

    // 1. 待辦清單：- [ ] / - [x]（僅在整行皆無內容時退出，游標在行中照常換行續接）
    const taskMatch = lineText.match(/^(\s*)([-*+])\s+\[([ xX])\]\s(.*)$/);
    if (taskMatch) {
      const [, indent, bullet, , body] = taskMatch;
      mutateText((el) => {
        if (!body.trim() && !afterCursor.trim()) {
          el.setRangeText("", lineStart, pos, "start");
        } else {
          el.setRangeText(`\n${indent}${bullet} [ ] `, pos, pos, "end");
        }
      });
      return true;
    }

    // 2. 無序清單：- / * / +
    const ulMatch = lineText.match(/^(\s*)([-*+])\s(.*)$/);
    if (ulMatch) {
      const [, indent, bullet, body] = ulMatch;
      mutateText((el) => {
        if (!body.trim() && !afterCursor.trim()) {
          el.setRangeText("", lineStart, pos, "start");
        } else {
          el.setRangeText(`\n${indent}${bullet} `, pos, pos, "end");
        }
      });
      return true;
    }

    // 3. 編號清單：1. / 2.
    const olMatch = lineText.match(/^(\s*)(\d+)\.\s(.*)$/);
    if (olMatch) {
      const [, indent, numStr, body] = olMatch;
      const nextNum = Number(numStr) + 1;
      mutateText((el) => {
        if (!body.trim() && !afterCursor.trim()) {
          el.setRangeText("", lineStart, pos, "start");
        } else {
          el.setRangeText(`\n${indent}${nextNum}. `, pos, pos, "end");
        }
      });
      return true;
    }

    return false;
  }

  function handleEditorKeydown(event) {
    if (isComposing || event.isComposing || event.keyCode === 229) {
      return;
    }

    const ta = dom.textarea;

    // 1. Slash 選單鍵盤導航
    if (popupState.type === "slash" && popupState.items.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        popupState.selectedIndex = (popupState.selectedIndex + 1) % popupState.items.length;
        renderSlashMenu(popupState.items, popupState.lineStart, ta.selectionStart);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        popupState.selectedIndex = (popupState.selectedIndex - 1 + popupState.items.length) % popupState.items.length;
        renderSlashMenu(popupState.items, popupState.lineStart, ta.selectionStart);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        applySlashCommand(popupState.items[popupState.selectedIndex]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        hideCaretPopup();
        return;
      }
    }

    // 2. Escape 關閉微提示或搜尋列
    if (event.key === "Escape") {
      if (popupState.type) {
        event.preventDefault();
        hideCaretPopup();
        return;
      }
      if (findState.open) {
        event.preventDefault();
        closeFindBar();
        return;
      }
    }

    // 3. Ctrl / Cmd 快捷鍵
    if (event.ctrlKey || event.metaKey) {
      const k = event.key.toLowerCase();
      if (!event.shiftKey && k === "z") {
        event.preventDefault();
        performUndo();
        return;
      }
      if ((event.shiftKey && k === "z") || (!event.shiftKey && k === "y")) {
        event.preventDefault();
        performRedo();
        return;
      }
      if (!event.shiftKey && k === "f") {
        event.preventDefault();
        openFindBar(false);
        return;
      }
      if (!event.shiftKey && k === "h") {
        event.preventDefault();
        openFindBar(true);
        return;
      }
      if (!event.shiftKey && k === "p") {
        event.preventDefault();
        handlePrintDocument();
        return;
      }
      if (k === "=" || k === "+") {
        event.preventDefault();
        applyFontScale(state.fontScale + 0.1, true);
        return;
      }
      if (k === "-") {
        event.preventDefault();
        applyFontScale(state.fontScale - 0.1, true);
        return;
      }
      if (k === "0") {
        event.preventDefault();
        applyFontScale(1, true);
        return;
      }
      if (event.shiftKey && k === "x") {
        event.preventDefault();
        applyFormat("strike");
        return;
      }
      if (event.shiftKey && k === "k") {
        event.preventDefault();
        applyFormat("codeblock");
        return;
      }
      if (!event.shiftKey && k === "1") {
        event.preventDefault();
        applyFormat("h1");
        return;
      }
      if (!event.shiftKey && k === "2") {
        event.preventDefault();
        applyFormat("h2");
        return;
      }
      if (!event.shiftKey && k === "3") {
        event.preventDefault();
        applyFormat("h3");
        return;
      }
      if (!event.shiftKey && k === "b") {
        event.preventDefault();
        applyFormat("bold");
        return;
      }
      if (!event.shiftKey && k === "i") {
        event.preventDefault();
        applyFormat("italic");
        return;
      }
      if (!event.shiftKey && k === "e") {
        event.preventDefault();
        applyFormat("code");
        return;
      }
      if (!event.shiftKey && k === "k") {
        event.preventDefault();
        applyFormat("link");
        return;
      }
      return;
    }

    // 4. Tab：# 標題補空白 -> 跳出成對閉合符號 -> 一般縮排
    if (event.key === "Tab") {
      event.preventDefault();
      if (popupState.type === "heading") {
        hideCaretPopup();
        mutateText((el) => {
          const pos = el.selectionStart;
          el.setRangeText(" ", pos, pos, "end");
        });
        return;
      }
      if (state.autoPair) {
        const closingToken = findClosingTokenAtCursor(ta);
        if (closingToken) {
          const nextPos = ta.selectionStart + closingToken.length;
          ta.setSelectionRange(nextPos, nextPos);
          hideCaretPopup();
          updateCursorStats();
          return;
        }
      }
      mutateText((el) => {
        const s = el.selectionStart;
        el.setRangeText("  ", s, el.selectionEnd, "end");
      });
      return;
    }

    // 5. Enter：清單 / 編號 / 待辦自動續行（空項再按自動退出）
    if (event.key === "Enter" && !event.shiftKey && !event.altKey) {
      commitHistorySnapshot();
      hideCaretPopup();
      if (tryListContinuation(ta)) {
        event.preventDefault();
      }
      return;
    }

    // 若使用者在底部狀態列關閉了「配對」，以下成對規則全部跳過
    if (!state.autoPair) {
      return;
    }

    // 6. 智慧 Backspace：刪除空的成對符號
    if (event.key === "Backspace" && ta.selectionStart === ta.selectionEnd) {
      const pos = ta.selectionStart;
      const val = ta.value;
      const pair2Left = val.slice(pos - 2, pos);
      const pair2Right = val.slice(pos, pos + 2);
      if ((pair2Left === "**" && pair2Right === "**") || (pair2Left === "~~" && pair2Right === "~~")) {
        event.preventDefault();
        hideCaretPopup();
        mutateText((el) => {
          el.setRangeText("", pos - 2, pos + 2, "start");
        });
        return;
      }
      const cLeft = val.slice(pos - 1, pos);
      const cRight = val.slice(pos, pos + 1);
      if (cLeft && WRAP_PAIRS[cLeft] === cRight) {
        event.preventDefault();
        hideCaretPopup();
        mutateText((el) => {
          el.setRangeText("", pos - 1, pos + 1, "start");
        });
        return;
      }
    }

    // 7. 反白選字自動包夾
    if (!event.altKey && ta.selectionStart !== ta.selectionEnd && WRAP_PAIRS[event.key]) {
      event.preventDefault();
      const openCh = event.key;
      const closeCh = WRAP_PAIRS[openCh];
      mutateText((el) => {
        const s = el.selectionStart;
        const e = el.selectionEnd;
        const selected = el.value.slice(s, e);
        el.setRangeText(`${openCh}${selected}${closeCh}`, s, e, "select");
        el.setSelectionRange(s + 1, e + 1);
      });
      return;
    }

    // 8. 無選取時：智慧成對配對 + 三連反引號順暢展開 + Overtype 跳過
    if (!event.altKey && ta.selectionStart === ta.selectionEnd) {
      const pos = ta.selectionStart;
      const val = ta.value;
      const prev1 = val.slice(pos - 1, pos);
      const prev2 = val.slice(pos - 2, pos);
      const next1 = val.slice(pos, pos + 1);

      // 打第二個 * 變成 **|**
      if (event.key === "*" && prev1 === "*" && next1 !== "*") {
        event.preventDefault();
        mutateText((el) => {
          el.setRangeText("***", pos, pos, "start");
          el.setSelectionRange(pos + 1, pos + 1);
        });
        showCompactHint("**", "已寫入右 ** · 打完按 Tab 跳出", "Tab", pos + 1, "pair");
        return;
      }

      // 打第二個 ~ 變成 ~~|~~
      if (event.key === "~" && prev1 === "~" && next1 !== "~") {
        event.preventDefault();
        mutateText((el) => {
          el.setRangeText("~~~", pos, pos, "start");
          el.setSelectionRange(pos + 1, pos + 1);
        });
        showCompactHint("~~", "已寫入右 ~~ · 打完按 Tab 跳出", "Tab", pos + 1, "pair");
        return;
      }

      // 反引號：第 1 顆成對 `|`，連打第 2 顆預備 ``|`，第 3 顆直接展開 ```| \n\n ```
      if (event.key === "`") {
        if (prev2 === "``" && next1 === "`") {
          event.preventDefault();
          mutateText((el) => {
            el.setRangeText("`\n\n```", pos, pos + 1, "start");
            el.setSelectionRange(pos + 1, pos + 1);
          });
          hideCaretPopup();
          setStatus("已展開程式碼區塊（可直接輸入語言如 bash 再按 Enter）");
          return;
        }
        if (prev1 === "`" && next1 === "`") {
          event.preventDefault();
          mutateText((el) => {
            el.setRangeText("`", pos, pos, "end");
          });
          hideCaretPopup();
          return;
        }
        if (next1 === "`") {
          event.preventDefault();
          ta.setSelectionRange(pos + 1, pos + 1);
          hideCaretPopup();
          updateCursorStats();
          return;
        }
        if (prev1 !== "`") {
          event.preventDefault();
          mutateText((el) => {
            el.setRangeText("``", pos, pos, "start");
            el.setSelectionRange(pos + 1, pos + 1);
          });
          showCompactHint("`", "已寫入右 ` · 打完按 Tab 跳出", "Tab", pos + 1, "pair");
          return;
        }
      }

      // 括號自動成對 ( ) 與 [ ]
      if ((event.key === "(" || event.key === "[") && (!next1 || /\s|[)\]}.,，。]/.test(next1))) {
        event.preventDefault();
        const closeCh = WRAP_PAIRS[event.key];
        mutateText((el) => {
          el.setRangeText(`${event.key}${closeCh}`, pos, pos, "start");
          el.setSelectionRange(pos + 1, pos + 1);
        });
        return;
      }

      // 右括號 / 引號 Overtype 直接跳過
      if ((event.key === ")" || event.key === "]" || event.key === '"') && next1 === event.key) {
        event.preventDefault();
        ta.setSelectionRange(pos + 1, pos + 1);
        hideCaretPopup();
        updateCursorStats();
      }
    }
  }

  async function bootstrap() {
    applyFontScale(state.fontScale, false);

    dom.textarea.addEventListener("compositionstart", () => {
      isComposing = true;
      hideCaretPopup();
    });

    dom.textarea.addEventListener("compositionend", () => {
      isComposing = false;
      onEditorInput(false);
      updateCaretSuggestions();
    });

    dom.textarea.addEventListener("input", () => {
      if (isComposing) {
        return;
      }
      onEditorInput(false);
      updateCaretSuggestions();
    });

    dom.textarea.addEventListener("keydown", handleEditorKeydown);
    dom.textarea.addEventListener("paste", handlePasteImage);

    dom.textarea.addEventListener("blur", () => {
      isComposing = false;
      commitHistorySnapshot();
      hideCaretPopup();
    });

    dom.textarea.addEventListener("click", () => {
      updateCursorStats();
      if (popupState.type === "pair" || popupState.type === "heading") {
        hideCaretPopup();
      } else {
        updateCaretSuggestions();
      }
    });

    // 全域 Ctrl+滾輪縮放字體 & 閱讀模式快捷鍵（Ctrl+F / Ctrl+P / Ctrl+=/-/0）
    window.addEventListener(
      "wheel",
      (event) => {
        if (!event.ctrlKey) {
          return;
        }
        event.preventDefault();
        const delta = event.deltaY < 0 ? 0.1 : -0.1;
        applyFontScale(state.fontScale + delta, true);
      },
      { passive: false }
    );

    window.addEventListener("keydown", (event) => {
      if (event.target === dom.textarea) {
        return;
      }
      if (event.key === "Escape" && findState.open) {
        event.preventDefault();
        closeFindBar();
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        const k = event.key.toLowerCase();
        if (k === "f") {
          event.preventDefault();
          openFindBar(false);
        } else if (k === "h") {
          event.preventDefault();
          openFindBar(true);
        } else if (k === "p") {
          event.preventDefault();
          handlePrintDocument();
        } else if (k === "=" || k === "+") {
          event.preventDefault();
          applyFontScale(state.fontScale + 0.1, true);
        } else if (k === "-") {
          event.preventDefault();
          applyFontScale(state.fontScale - 0.1, true);
        } else if (k === "0") {
          event.preventDefault();
          applyFontScale(1, true);
        }
      }
    });

    window.addEventListener("beforeunload", (event) => {
      if (state.isDirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    });

    // 搜尋 / 取代列互動
    dom.findInput.addEventListener("input", () => {
      computeFindMatches();
      if (findState.matches.length > 0) {
        highlightCurrentMatch(false);
      }
    });
    dom.findInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        jumpToFindMatch(event.shiftKey ? -1 : 1);
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeFindBar();
      }
    });
    dom.replaceInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        replaceCurrentMatch();
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeFindBar();
      }
    });
    dom.btnFindCase.addEventListener("click", () => {
      findState.caseSensitive = !findState.caseSensitive;
      dom.btnFindCase.classList.toggle("is-active", findState.caseSensitive);
      computeFindMatches();
      if (findState.matches.length > 0) {
        highlightCurrentMatch(false);
      }
    });
    dom.btnFindPrev.addEventListener("click", () => jumpToFindMatch(-1));
    dom.btnFindNext.addEventListener("click", () => jumpToFindMatch(1));
    dom.btnFindToggleReplace.addEventListener("click", () => {
      findState.showReplace = !findState.showReplace;
      dom.replaceRow.classList.toggle("is-hidden", !findState.showReplace);
      dom.btnFindToggleReplace.classList.toggle("is-active", findState.showReplace);
      if (findState.showReplace) {
        dom.replaceInput.focus();
      }
    });
    dom.btnFindClose.addEventListener("click", closeFindBar);
    dom.btnReplaceOne.addEventListener("click", replaceCurrentMatch);
    dom.btnReplaceAll.addEventListener("click", replaceAllMatches);

    // 大綱與左右分割雙拖拉調整寬度（自動記憶）
    function initResizers() {
      try {
        const savedOutline = parseInt(localStorage.getItem(OUTLINE_W_KEY), 10);
        if (!Number.isNaN(savedOutline) && savedOutline >= 150 && savedOutline <= 440) {
          dom.outlinePane.style.width = `${savedOutline}px`;
        }
        const savedRatio = parseFloat(localStorage.getItem(SPLIT_RATIO_KEY));
        if (!Number.isNaN(savedRatio) && savedRatio >= 25 && savedRatio <= 75) {
          dom.sourcePane.style.flex = `0 0 ${savedRatio}%`;
          dom.previewPane.style.flex = "1 1 auto";
        }
      } catch (_) {}

      if (dom.splitterOutline) {
        dom.splitterOutline.addEventListener("mousedown", (e) => {
          e.preventDefault();
          document.body.classList.add("is-resizing");
          dom.splitterOutline.classList.add("is-dragging");
          const startX = e.clientX;
          const startW = dom.outlinePane.getBoundingClientRect().width;
          const onMove = (ev) => {
            const maxW = Math.min(440, Math.max(150, Math.floor(window.innerWidth * 0.32)));
            const nextW = Math.min(maxW, Math.max(150, Math.round(startW + (ev.clientX - startX))));
            dom.outlinePane.style.width = `${nextW}px`;
          };
          const onUp = () => {
            document.body.classList.remove("is-resizing");
            dom.splitterOutline.classList.remove("is-dragging");
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            state.outlineWidth = Math.round(dom.outlinePane.getBoundingClientRect().width);
            try {
              localStorage.setItem(OUTLINE_W_KEY, String(state.outlineWidth));
            } catch (_) {}
            persistPortableConfig();
          };
          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
        });
      }

      if (dom.splitterSplit) {
        dom.splitterSplit.addEventListener("mousedown", (e) => {
          e.preventDefault();
          document.body.classList.add("is-resizing");
          dom.splitterSplit.classList.add("is-dragging");
          const wrapRect = dom.sourcePane.parentElement.getBoundingClientRect();
          const onMove = (ev) => {
            const pct = ((ev.clientX - wrapRect.left) / Math.max(1, wrapRect.width)) * 100;
            const clamped = Math.min(75, Math.max(25, Math.round(pct * 10) / 10));
            dom.sourcePane.style.flex = `0 0 ${clamped}%`;
            dom.previewPane.style.flex = "1 1 auto";
          };
          const onUp = () => {
            document.body.classList.remove("is-resizing");
            dom.splitterSplit.classList.remove("is-dragging");
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            const curPct = (dom.sourcePane.getBoundingClientRect().width / Math.max(1, wrapRect.width)) * 100;
            state.splitRatio = Math.round(curPct * 10) / 10;
            try {
              localStorage.setItem(SPLIT_RATIO_KEY, String(state.splitRatio));
            } catch (_) {}
            persistPortableConfig();
          };
          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
        });
      }
    }

    initResizers();

    // 封鎖非輸入區的 Edge WebView2 預設網頁右鍵選單（消除分享 QR 碼／上一頁／重新整理）
    document.addEventListener("contextmenu", (event) => {
      const target = event.target;
      if (target === dom.textarea || target === dom.findInput || target === dom.replaceInput) {
        return;
      }
      event.preventDefault();
    });

    // 全域封鎖 F5 / Ctrl+R 誤觸瀏覽器重整，避免未存檔資料蒸發
    window.addEventListener("keydown", (event) => {
      if (event.key === "F5" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "r")) {
        event.preventDefault();
      }
    });

    // 左下角路徑按鈕：單擊複製完整路徑，Shift+單擊複製所在資料夾
    if (dom.filePathBtn) {
      dom.filePathBtn.addEventListener("click", async (event) => {
        if (!state.currentPath) {
          setStatus(t().unsavedNoPath);
          return;
        }
        const dirPath = state.currentPath.replace(/[\\/][^\\/]+$/, "");
        const textToCopy = event.shiftKey ? dirPath : state.currentPath;
        try {
          await navigator.clipboard.writeText(textToCopy);
          setStatus(event.shiftKey ? t().copiedDirPath : t().copiedFullPath);
        } catch (_) {
          setStatus("複製路徑失敗");
        }
      });
    }

    // 左右分割模式同步捲動與行號欄垂直同步
    dom.textarea.addEventListener("scroll", () => {
      if (popupState.type) {
        hideCaretPopup();
      }
      if (dom.lineNumbers && state.showLineNumbers) {
        dom.lineNumbers.scrollTop = dom.textarea.scrollTop;
      }
      syncPreviewToEditor(false);
    });

    dom.textarea.addEventListener("keyup", () => {
      updateCursorStats();
      syncPreviewToEditor(true);
    });

    // 閱讀預覽攔截外部連結：改由作業系統預設瀏覽器開啟，防止 WebView 跳離編輯器
    dom.previewArticle.addEventListener("click", (event) => {
      const anchor = event.target && event.target.closest ? event.target.closest("a[href]") : null;
      if (!anchor) {
        return;
      }
      event.preventDefault();
      const href = (anchor.getAttribute("href") || "").trim();
      if (!href) {
        return;
      }
      if (href.startsWith("#")) {
        const target = document.getElementById(href.slice(1));
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }
      if (/^https?:\/\//i.test(href)) {
        if (tauriApi && tauriApi.core) {
          tauriApi.core
            .invoke("open_external_url", { url: href })
            .then(() => setStatus(`已於預設瀏覽器開啟：${href}`))
            .catch((err) => setStatus(`開啟連結失敗：${String(err)}`));
        } else {
          window.open(href, "_blank", "noopener,noreferrer");
        }
      }
    });

    // 閱讀預覽模式雙擊內文快速進入左右分割編輯（點在程式碼、連結或按鈕上時保留選字複製）
    dom.previewArticle.addEventListener("dblclick", (event) => {
      if (state.mode !== "read") {
        return;
      }
      if (event.target && event.target.closest && event.target.closest("a, button, pre, code")) {
        return;
      }
      setMode("split");
    });

    if (dom.btnUndo) {
      dom.btnUndo.addEventListener("click", performUndo);
    }
    if (dom.btnRedo) {
      dom.btnRedo.addEventListener("click", performRedo);
    }

    document.querySelectorAll(".fmt-btn[data-fmt]").forEach((btn) => {
      btn.addEventListener("click", () => applyFormat(btn.dataset.fmt));
    });

    if (dom.btnAutoPair) {
      dom.btnAutoPair.addEventListener("click", toggleAutoPair);
    }
    if (dom.btnOutline) {
      dom.btnOutline.addEventListener("click", toggleOutline);
    }
    dom.btnMode.addEventListener("click", cycleEditorMode);

    dom.btnEol.addEventListener("click", () => {
      const idx = EOL_OPTIONS.indexOf(state.eol);
      setEolValue(EOL_OPTIONS[(idx + 1) % EOL_OPTIONS.length]);
    });

    dom.btnEncoding.addEventListener("click", () => {
      const idx = ENCODING_OPTIONS.indexOf(state.encoding);
      setEncodingValue(ENCODING_OPTIONS[(idx + 1) % ENCODING_OPTIONS.length]);
    });

    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", syncCodeHighlightTheme);

    if (dom.btnReloadNow) {
      dom.btnReloadNow.addEventListener("click", () => reloadCurrentFilePreservingScroll(false));
    }
    if (dom.btnReloadDismiss) {
      dom.btnReloadDismiss.addEventListener("click", async () => {
        hideReloadBanner();
        if (state.currentPath && tauriApi && tauriApi.core) {
          try {
            state.ignoredMtimeMs = await tauriApi.core.invoke("get_file_mtime_ms", { path: state.currentPath });
          } catch (_) {}
        }
      });
    }

    window.addEventListener("focus", () => {
      checkExternalFileChange();
    });
    window.setInterval(() => {
      checkExternalFileChange();
    }, 3000);

    await loadPortableConfigFromBackend();
    applyFontScale(state.fontScale, false);
    if (state.themeMode === "auto") {
      dom.meta.content = "light dark";
    } else {
      dom.meta.content = state.themeMode;
    }
    syncCodeHighlightTheme();
    dom.outlinePane.style.width = `${state.outlineWidth}px`;
    if (state.splitRatio !== 50) {
      dom.sourcePane.style.flex = `0 0 ${state.splitRatio}%`;
      dom.previewPane.style.flex = "1 1 auto";
    }

    setupNativeEvents();
    applyLanguage(state.lang, false);

    // 透過雙擊 .md 檔案啟動時直接載入
    if (tauriApi && tauriApi.core) {
      try {
        const initial = await tauriApi.core.invoke("get_initial_file");
        if (initial) {
          applyLoadedPayload(initial);
          return;
        }
      } catch (err) {
        setStatus(`讀取啟動檔案失敗：${String(err)}`);
      }
    }

    dom.textarea.value = WELCOME_MD;
    resetHistory(WELCOME_MD);
    renderPreviewAndOutline(WELCOME_MD);
    updateHeaderAndStats();
    updateCursorStats();
    updateLineNumbers(true);
    syncPathDisplay();
    syncNativeMenuState();
  }

  window.addEventListener("DOMContentLoaded", bootstrap);
})();
