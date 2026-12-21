# `epic-70-epub-jump-back` Issues

> 2026-12-20 依 `reviews/review-design-2026-12-20.md` 修訂範圍與驗收。
> 2026-12-20 依 `reviews/review-design-2026-12-20-round2.md` 再修訂（Q-A、Q-B 全數採 A）。

| Issue | 內容 | 依賴 | 狀態 | PR |
|---|---|---|---|---|
| 1 | Foliate 書內跳轉歷史橋接（`view.js` patch、`onHistoryChanged`／`goBackHistory`／`resetHistory`、seam、legacy 重建） | — | 完成（待 PR） | — |
| 2 | ReaderScreen 浮動「返回」膠囊 UI、l10n 與測試 | Issue 1 | 已實作，WAVE 真機驗證通過（待全套測試與 PR） | — |

## Issue 1：Foliate 書內跳轉歷史橋接

Status: 完成（待 PR）

**目標**：在 JS 層與 Dart 橋接層打通 `foliate-js` 內建 `view.history` 的狀態回報、退回與重設指令，讓所有 Foliate 格式的書內跳轉都能被 Dart 端感知並退回。

**範圍**：
- `app/android/app/src/main/assets/foliate/view.js`（vendored 最小 patch）：
  - `History` 補 `get index()`。
  - `index-change` 事件改為帶 `detail: { index }`（`pushState`／`back`／`forward` 三處）。
- vendor patch 登記（`foliate/` 內沒有 PATCH 說明檔，不要找）：
  - 新增 ADR `docs/adr/0046-…`（`view.js` History 增 `index` getter 與 `index-change` detail，reopen ADR 0011）。
  - 更新 `docs/research/foliate_js_sync_update_strategy.md` §2.2 表格與 §2.3，新增 Patch 3，附同步前檢查指令（`grep -n "get index()"`、`grep -n "CustomEvent('index-change'"`）。
- `app/android/app/src/main/assets/foliate/main.js`：
  - 監聽 `view.history` 的 `'index-change'`，呼叫 `callHandler('onHistoryChanged', { canGoBack, backCount })`。
  - 新增 `window.goBackHistory()`：`canGoBack` 為 true 時呼叫 `view.history.back()`。
  - 新增 `window.resetHistory()`：先 `const cfi = view.lastLocation?.cfi; if (!cfi) return`；再 `history.clear()`，然後 `pushState(cfi)`，成為新的 index 0。所有格式一律用 `lastLocation.cfi`，不用 `{ fraction }`。
  - `window.jumpToLocator(cfi, fallback, { silent })` 與 `window.jumpToFraction(fraction, { silent })` 新增選用參數 `silent`：為 true 時，在跳轉完成後於同一個 async 流程內做同 `resetHistory` 的重設。**所有分支都要重設**（成功早退、CFI 失效降級的 fraction 分支、只有 `progression` 的 `jumpToFraction`）。
  - silent 流程以模組層級**靜音旗標**抑制中途的 `index-change` 回報；`finally` 內「清空歷史 → 解除靜音 → `pushState(cfi)`」，對外只送 `(false, 0)`，不得先送 `(true, 1)`。
  - `window.jumpToFraction`（`main.js:857`）現況為同步一行函式，需改為 `async`；`silent` 省略時行為與現況相同。
  - `main.js:817` 改為 `view.renderer.goTo(view.resolveNavigation(cfi)).catch(console.error)`。
  - `main.js:817`（`applyPreferences` 的 `view.goTo(cfi)`）**必做**改為 `view.renderer.goTo(view.resolveNavigation(cfi))`，不寫歷史。
- `app/android/app/src/main/assets/foliate/legacy/`：在 `app/tool/foliate_legacy` 執行 `pnpm build` 重建，並一併 commit（ADR 0043）。
- `app/lib/reader/foliate_bridge_handlers.dart`：新增 `onHistoryChanged` 常數，**並加入 `all`**；`foliate_bridge_handlers_test.dart` 開頭的 `expected`、`actual` 兩張 map 同步加入。
- `app/lib/reader/foliate_bridge_codec.dart`：新增歷史狀態解析 helper，`null`／缺欄位／異常型別 fallback 為 `(false, 0)`，負數夾為 0。
- `app/lib/reader/foliate_reader_view.dart`：
  - 新增 `onHistoryChanged` 選填 callback，以常數註冊 handler。
  - 新增靜態方法 `goBackHistory(GlobalKey)`、`resetHistory(GlobalKey)`。
  - `jumpToLocator`（`:523-539`）與 `jumpToProgression` 新增選用參數 `silent`（預設 false），傳給 JS；`buildJumpToLocatorScript`（`foliate_bridge_codec.dart:72`）加 `silent`；新增 `buildJumpToFractionScript`（現況是 `foliate_reader_view.dart:519` 的行內字串）；兩者都有單元測試，`silent` 為 false 時輸出與現況逐字相同。
- `app/lib/reader/reader_jump_target.dart`：`ReaderJumpTarget` 新增選用欄位 `silent`（預設 false）。
- seam：
  - `app/lib/reader/reader_surface.dart` 的 `FoliateFacet` 新增 `goBackHistory()`、`resetHistory()`。`ReaderSurface.jumpTo` 簽名**不動**，`silent` 走 `ReaderJumpTarget`。
  - `foliate_reader_surface.dart` 的 `FoliateReaderSurface` 轉呼叫上述靜態方法；`jumpTo` 的分派判斷抽成純函式 `planFoliateJump(ReaderJumpTarget)`（單元測試涵蓋 `silent` 轉發），再依結果呼叫 `jumpToLocator`／`jumpToProgression`。
  - `test/support/fake_reader_surface.dart` 的 `FakeFoliateFacet` 同步補上並記錄呼叫；漏補會編譯失敗。`FakeReaderSurface.jumpTargets` 本來就記錄整個 target。
  - `test/reader/foliate_reader_surface_test.dart` 的「View 尚未掛載」案例補上 `goBackHistory`／`resetHistory`。
- 雲端位置保留後的跳轉：`ReaderJumpTarget` 只在 `reader_screen.dart:588-592`（`_handleCloudPositionAccepted`）建構一次，帶 `silent: true`；`:599` 暫存同一物件，`_handlePageRendered`（`:1496-1499`）只是重播，所以只改 `:588` 一處。**不要**用「跳轉後再呼叫 `resetHistory()`」，會與 JS 的 `pushState` 搶時序。此 Dart 呼叫點的改動屬本 Issue。

**不做**：不修改 `ReaderScreen` 畫面 UI，不處理 Android 系統返回鍵，不修改 `PdfReaderView`。

**驗收與單元測試要求**：
- `foliate_bridge_codec_test.dart`：正常 `{ canGoBack: true, backCount: 2 }`、`{ canGoBack: false, backCount: 0 }`、`null`、缺欄位、非布林／非整數、負數 `backCount`。
- `foliate_bridge_handlers_test.dart` 通過（新常數在 `all`，且與 `main.js` 呼叫一致）。
- JS 場景（Puppeteer 測試台 `app/tool/foliate_touch_harness/`，新增 `scenario-jump-back-history.mjs`，範本 `scenario-epic67-jump-degrade.mjs`，用法見其 `README.md`）：
  - 跳轉 → `(true, 1)` → `goBackHistory` → `(false, 0)`。
  - `resetHistory` 後 `(false, 0)`；`lastLocation` 為空時 `resetHistory` 不清堆疊。
  - `jumpToLocator(…, { silent: true })` 完成後不出現 `(true, …)`。
  - 無閱讀記錄的直排書首次開啟，不出現 `(true, …)`。
  - 切換橫直排、旋轉、改字級／邊距後，不出現 `(true, …)`。
- Widget test（放在既有的 `reader_screen_open_check_test.dart` EPUB 群組 `:270`、`:282`，不放 `reader_screen_test.dart`）：雲端位置保留後的兩條路徑（已渲染直接跳、`_pendingCloudJumpTarget` 補跳），`FakeReaderSurface.jumpTargets.last.silent == true`（用 `fakeReaderFeatureDependencies(…, readerSurfaceFactory: (_) => FakeReaderSurface.foliate())` 注入）。
- `foliate/legacy/` 已重建並提交；`test/reader/foliate_legacy_assets_test.dart` 新增案例：`legacy/main.js` 含 `goBackHistory`、`resetHistory`，`legacy/view.js` 含 `get index`。
- ADR 0046 與 `foliate_js_sync_update_strategy.md` 已更新。
- `node app/tool/check_foliate_es_compat.js` 通過。
- `flutter analyze` 乾淨。

## Issue 2：ReaderScreen 浮動「返回」膠囊 UI、l10n 與測試

Status: 已實作，WAVE 真機驗證通過（待全套測試與 PR）

真機驗證結果（2026-12-21，WAVE，debug APK 以 `adb install -r` 安裝）：計畫 Task 3 步驟 3 的 1～10 項全部通過（橫直排返回與層數、HUD 開合不重疊、`×` 重算、開書／旋轉／改字級不出現、雲端位置保留不出現、E-Ink 黑底白字、系統返回鍵）。第 11 項（Chrome 83 以下舊 WebView）未測：WAVE 為新版 WebView，iReader Ocean 4 Plus 未在本輪測試。

**目標**：在 `ReaderScreen` 底部居中顯示浮動「返回」膠囊，讓使用者在任何 Foliate 格式跳轉後都能一鍵（或逐層）返回原閱讀位置。

**範圍**：
- `app/lib/screens/reader_screen.dart`：
  - 接收 `FoliateReaderView.onHistoryChanged`，維護 `_canGoBack`、`_historyBackCount`（**不需要 `_jumpBackDismissed`**）。
  - 顯示條件：`format.usesFoliate && _canGoBack`，**不受 `_chromeVisible` 抑制**。
  - 位置：膠囊與 HUD 放進同一個 `Positioned(bottom: 0)` 的 `Column(mainAxisSize: min)`，膠囊在上、HUD（`_buildBottomChrome`）在下；HUD 隱藏時只剩膠囊並以頁尾高度墊底。**不量測 HUD 高度，不另加 `SafeArea.bottom`**（body 已在 `SafeArea` 內）。直排不與旋轉的頁尾字重疊。
  - `← 返回`（`_historyBackCount > 1` 時為 `← 返回 (N)`）：點擊呼叫 `_surface.foliate?.goBackHistory()`。
  - `×`：點擊呼叫 `_surface.foliate?.resetHistory()`，清空歷史並以目前位置為新起點；觸控熱區至少 48dp。
  - 在 `_handlePageRendered` 歸零 `_canGoBack`、`_historyBackCount`（Foliate view 每次載入完成的單一訊號）。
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
  - HUD 開啟時膠囊仍顯示：`tester.getRect` 斷言 `膠囊.bottom <= ReaderChromeBottomBar.top`；HUD 隱藏時 `膠囊.bottom` 大於 HUD 開啟時。TTS 展開只測 CBZ 的 `_cbzTtsPanelVisible` 路徑，其餘由真機補。
  - `_handlePageRendered` 後狀態歸零。
  - 必須以 `fakeReaderFeatureDependencies(…, readerSurfaceFactory: (_) => FakeReaderSurface.foliate())` 注入 fake surface，否則觀察不到呼叫。
  - 「雲端位置跳轉不顯示膠囊」的驗收歸 Issue 1（JS `silent` 場景＋呼叫點 widget test），這裡不重複。
- `node app/tool/check_l10n_hardcoded_strings.js` 通過。
- `flutter analyze` 乾淨。
- 真機實測（直排與橫排各一次）：
  - EPUB 註腳跳轉與返回、連續多層返回。
  - 目錄跳章、搜尋跳轉、進度條拖曳（HUD 開著）都看得到膠囊並可返回。
  - 按 `×` 後再跳轉，層數從 1 重新計算。
  - 切換橫直排、旋轉後不出現膠囊。
  - Chrome 83 以下裝置（iReader Ocean 4 Plus）功能可用。
