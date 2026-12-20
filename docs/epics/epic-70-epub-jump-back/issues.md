# `epic-70-epub-jump-back` Issues

> 2026-12-20 依 `reviews/review-design-2026-12-20.md` 修訂範圍與驗收。

| Issue | 內容 | 依賴 | 狀態 | PR |
|---|---|---|---|---|
| 1 | Foliate 書內跳轉歷史橋接（`view.js` patch、`onHistoryChanged`／`goBackHistory`／`resetHistory`、seam、legacy 重建） | — | ready-for-agent | — |
| 2 | ReaderScreen 浮動「返回」膠囊 UI、l10n 與測試 | Issue 1 | ready-for-agent | — |

## Issue 1：Foliate 書內跳轉歷史橋接

Status: ready-for-agent

**目標**：在 JS 層與 Dart 橋接層打通 `foliate-js` 內建 `view.history` 的狀態回報、退回與重設指令，讓所有 Foliate 格式的書內跳轉都能被 Dart 端感知並退回。

**範圍**：
- `app/android/app/src/main/assets/foliate/view.js`（vendored 最小 patch）：
  - `History` 補 `get index()`。
  - `index-change` 事件改為帶 `detail: { index }`（`pushState`／`back`／`forward` 三處）。
  - 在 vendor 修補紀錄登記此 patch。
- `app/android/app/src/main/assets/foliate/main.js`：
  - 監聽 `view.history` 的 `'index-change'`，呼叫 `callHandler('onHistoryChanged', { canGoBack, backCount })`。
  - 新增 `window.goBackHistory()`：`canGoBack` 為 true 時呼叫 `view.history.back()`。
  - 新增 `window.resetHistory()`：`history.clear()` 後以目前位置 `pushState`，成為新的 index 0。
  - 處理非使用者意圖的 push：確認 `main.js:817`（`applyPreferences` 的 `view.goTo(cfi)`）切換橫直排時不會讓 `canGoBack` 變 true；必要時改用 `renderer.goTo` 或旗標抑制。
- `app/android/app/src/main/assets/foliate/legacy/`：在 `app/tool/foliate_legacy` 執行 `pnpm build` 重建，並一併 commit（ADR 0043）。
- `app/lib/reader/foliate_bridge_handlers.dart`：新增 `onHistoryChanged` 常數，**並加入 `all`**。
- `app/lib/reader/foliate_bridge_codec.dart`：新增歷史狀態解析 helper，`null`／缺欄位／異常型別 fallback 為 `(false, 0)`，負數夾為 0。
- `app/lib/reader/foliate_reader_view.dart`：
  - 新增 `onHistoryChanged` 選填 callback，以常數註冊 handler。
  - 新增靜態方法 `goBackHistory(GlobalKey)`、`resetHistory(GlobalKey)`。
- seam：
  - `app/lib/reader/reader_surface.dart` 的 `FoliateFacet` 新增 `goBackHistory()`、`resetHistory()`。
  - `foliate_reader_surface.dart` 的 `FoliateReaderSurface` 轉呼叫上述靜態方法。
  - `test/support/fake_reader_surface.dart` 的 `FakeFoliateFacet` 同步補上並記錄呼叫。
- 開書還原類跳轉（`reader_screen.dart:594`、`:1499`）不得讓 `canGoBack` 變 true：以還原後呼叫 `resetHistory()` 或不記錄歷史的參數處理（二擇一，於 `plan-issue-1.md` 決定）。此 Dart 呼叫點的改動屬本 Issue。

**不做**：不修改 `ReaderScreen` 畫面 UI，不處理 Android 系統返回鍵，不修改 `PdfReaderView`。

**驗收與單元測試要求**：
- `foliate_bridge_codec_test.dart`：正常 `{ canGoBack: true, backCount: 2 }`、`{ canGoBack: false, backCount: 0 }`、`null`、缺欄位、非布林／非整數、負數 `backCount`。
- `foliate_bridge_handlers_test.dart` 通過（新常數在 `all`，且與 `main.js` 呼叫一致）。
- JS 場景（Puppeteer 測試台，現況於 `plan-issue-1.md` 確認）：跳轉 → `(true, 1)` → `goBackHistory` → `(false, 0)`；`resetHistory` 後 `(false, 0)`。
- 切換橫直排、旋轉、改字級／邊距後，不出現 `onHistoryChanged(true, …)`。
- 開書還原類跳轉後，不出現 `onHistoryChanged(true, …)`。
- `foliate/legacy/` 已重建並提交。
- `node app/tool/check_foliate_es_compat.js` 通過。
- `flutter analyze` 乾淨。

## Issue 2：ReaderScreen 浮動「返回」膠囊 UI、l10n 與測試

Status: ready-for-agent

**目標**：在 `ReaderScreen` 底部居中顯示浮動「返回」膠囊，讓使用者在任何 Foliate 格式跳轉後都能一鍵（或逐層）返回原閱讀位置。

**範圍**：
- `app/lib/screens/reader_screen.dart`：
  - 接收 `FoliateReaderView.onHistoryChanged`，維護 `_canGoBack`、`_historyBackCount`（**不需要 `_jumpBackDismissed`**）。
  - 顯示條件：`format.usesFoliate && _canGoBack`，**不受 `_chromeVisible` 抑制**。
  - 位置：HUD 關閉時在頁尾上方；HUD 開啟時上移到 HUD 底列（含 TTS 面板）之上；避開 `SafeArea` 底部；直排不與旋轉的頁尾字重疊。
  - `← 返回`（`_historyBackCount > 1` 時為 `← 返回 (N)`）：點擊呼叫 `_surface.foliate!.goBackHistory()`。
  - `×`：點擊呼叫 `_surface.foliate!.resetHistory()`，清空歷史並以目前位置為新起點；觸控熱區至少 48dp。
  - view 重建或重新載入時，歸零 `_canGoBack`、`_historyBackCount`。
  - 樣式沿用 `ElinkTokens`；`tokens.isEink` 為 true 時純色背景＋高對比邊框、無半透明陰影、零動畫。
- `app/lib/l10n/*.arb`（`app_en`／`app_zh`／`app_zh_CN`／`app_zh_TW`）：
  - 新鍵用前綴 `readerJumpBack*`，層數文案用 ICU placeholder `{count}`。
  - 涵蓋返回按鈕、層數、`×` 無障礙標籤。
  - 重新產生 `app_localizations*.dart`。

**不做**：不攔截系統返回鍵（`PopScope` 行為不變），不支援 PDF，不做自動消失計時。

**驗收與單元測試要求**：
- Widget tests（觸發方式：以 `tester.widget<FoliateReaderView>(...)` 取得 widget，直接呼叫其 `onHistoryChanged`；不新增 `ReaderScreen` 公開 callback）：
  - 初始狀態不顯示膠囊。
  - `(true, 1)` 顯示「返回」（無層數）；`(true, 2)` 顯示含 `(2)`。
  - 點「返回」：`FakeFoliateFacet` 記錄到 `goBackHistory`。
  - 點 `×`：`FakeFoliateFacet` 記錄到 `resetHistory`，膠囊隱藏；再收到 `(true, 1)` 重新顯示。
  - `(false, 0)` 自動隱藏。
  - HUD 開啟時膠囊仍顯示，位置高於 HUD 關閉時；TTS 面板展開時不重疊。
  - view 重建後狀態歸零。
- `node app/tool/check_l10n_hardcoded_strings.js` 通過。
- `flutter analyze` 乾淨。
- 真機實測（直排與橫排各一次）：
  - EPUB 註腳跳轉與返回、連續多層返回。
  - 目錄跳章、搜尋跳轉、進度條拖曳（HUD 開著）都看得到膠囊並可返回。
  - 按 `×` 後再跳轉，層數從 1 重新計算。
  - 切換橫直排、旋轉後不出現膠囊。
  - Chrome 83 以下裝置（iReader Ocean 4 Plus）功能可用。
