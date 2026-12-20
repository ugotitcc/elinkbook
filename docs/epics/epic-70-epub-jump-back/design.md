# `epic-70-epub-jump-back` 設計文件

> 2026-12-20 透過 `/grill-me` 對齊確認。
> 2026-12-20 依 `reviews/review-design-2026-12-20.md` 修訂（Q1～Q5 全數採推薦的 A，見下方「審查後修訂」）。
> 2026-12-20 依 `reviews/review-design-2026-12-20-round2.md` 再修訂（Q-A、Q-B 全數採推薦的 A）。
> 2026-12-20 依 `reviews/review-plan-issue-1-2026-12-20.md` 修正 `silent` 載體與涵蓋範圍（plan 審查 Q-1～Q-3 全數採推薦的 A）。
> 2026-12-20 依 `reviews/review-plan-issue-1-2026-12-20-round2.md` 補靜音旗標、`planFoliateJump`、測試位置（第二輪 Q-1～Q-3 全數採推薦的 A）。

## 問題陳述

在 EPUB（及其他 Foliate 格式）閱讀過程中，點擊備註／註腳／內部交叉參照連結跳轉到目標頁次後，缺乏「返回原閱讀位置」的操作入口，造成閱讀體驗中斷。

## 目標與非目標

### 目標
- 支援書內所有跳轉後返回原位置：內部連結（備註／註腳／交叉參照）、目錄跳章、搜尋結果跳轉、進度條拖曳、書籤／劃線清單跳轉、跳到書首／書尾。
- 複用 `foliate-js` 既有的 `view.history` 堆疊，支援連續跳轉的多層退回。
- 提供底部居中（頁尾上方）的浮動「返回」膠囊，簡潔明確、適配既有閱讀主題與 E-Ink 模式。
- 所有 Foliate 格式（EPUB 流式與 FXL、AZW3、CBZ、TXT、MD）自動受惠。

### 非目標
- 不實作註腳彈出視窗／底部抽屜預覽。
- 不支援 PDF（`PdfReaderView` 不在本 Epic 範圍）。
- 不攔截 Android 系統返回鍵／側滑返回手勢（維持直接離開閱讀器回書架的既有行為）。
- 不顯示「前進（forward）」按鈕。
- 不做膠囊自動消失計時（常駐到按返回或 `×`）。

## 已確認的設計決策

| 決策項 | 結論 |
|---|---|
| 主要互動方式 | 跳轉後顯示浮動「返回」膠囊按鈕（複用 `foliate-js` 內建 `view.history`） |
| 觸發範圍 | 書內所有 `jumpTo`（內部連結、目錄、搜尋、進度條、書籤、書首／書尾）。**例外**：雲端位置保留後的跳轉不顯示膠囊（`reader_screen.dart:594`、`:1499` 是同一條流程：`_handleCloudPositionAccepted`，未渲染就緒時暫存 `_pendingCloudJumpTarget`，在 `_handlePageRendered` 補跳）。偏好載入（`:555-566`）只設 `_initialPosition`，不呼叫 `jumpTo`，不在此列。取捨：使用者無法用膠囊返回本機位置 |
| 支援格式 | 僅限 Foliate 格式（EPUB 流式與 FXL、AZW3、CBZ、TXT、MD），不含 PDF |
| 系統返回鍵 | 維持原行為（直接離開閱讀器回書架）；僅點擊浮動「返回」膠囊才退回 |
| UI 位置與生命週期 | 底部居中，常駐顯示直到返回或點 `×`；支援多層退回；不自動消失（Q5） |
| HUD／TTS 並存 | HUD 開啟時膠囊**仍顯示**，位置上移到 HUD 底列之上（Q2）。TTS 面板包在 HUD 底列內，不需另外判斷 |
| 按鈕內容 | 「`← 返回`」（`backCount > 1` 時顯示 `← 返回 (N)`）＋右側 `×` 關閉按鈕 |
| 點擊 `×` 行為 | **清空歷史並以目前位置為新的起點（index 0）**（Q1）。膠囊隨之隱藏；下次新跳轉才重新出現 |
| `backCount` 來源 | `view.js` 補 `get index()`，並讓 `index-change` 事件帶 `detail: { index }`（Q3） |

## 審查後修訂（對應 `reviews/review-design-2026-12-20.md`）

| 審查問題 | 結論 |
|---|---|
| Q1 `×` 語意 | A：清空歷史、以目前位置重設為 index 0 |
| Q2 HUD 開啟時 | A：膠囊仍顯示，上移到 HUD 之上 |
| Q3 `backCount` 來源 | A：patch vendored `view.js`（`get index()`＋事件 detail） |
| Q4 哪些跳轉算 | A：所有 `jumpTo` 都算，排除開書還原類 |
| Q5 自動消失 | A：不自動消失，搭配 Q1 的 `×` 清空 |
| Q-A 雲端位置跳轉 | A：維持排除，改由 JS `jumpToLocator` 的 `silent` 參數處理，不在 Dart 端事後 reset（避免競態） |
| Q-B `main.js:817` | A：改為不寫歷史的導覽 `view.renderer.goTo(view.resolveNavigation(cfi))`，列為必做 |
| plan Q-1 `silent` 載體 | A：`ReaderJumpTarget` 新增選用欄位 `silent`（預設 false），介面簽名不動 |
| plan Q-2 `progression` 路徑 | A：涵蓋，`window.jumpToFraction(fraction, { silent })` 同樣重設 |
| plan Q-3 legacy 檢查 | A：寫進 `foliate_legacy_assets_test.dart` 新案例 |
| plan 第二輪 Q-1 silent 中間態 | A：`main.js` 靜音旗標，對外只送 `(false, 0)` |
| plan 第二輪 Q-2 轉發測試 | A：`jumpTo` 分派抽成純函式 `planFoliateJump` 並單元測試 |
| plan 第二輪 Q-3 Widget test 位置 | A：放 `reader_screen_open_check_test.dart` 既有雲端位置案例 |

## 技術架構

### 1. vendored `view.js` 最小 patch（`app/android/app/src/main/assets/foliate/view.js`）
- `History` 補 `get index() { return this.#index }`。
- `History` 三處 `dispatchEvent(new Event('index-change'))`（`pushState`／`back`／`forward`，約 `:176/:188/:196`）改為 `new CustomEvent('index-change', { detail: { index: this.#index } })`。
- 原因：`index-change` 現況沒有 detail，`main.js` 無法分辨 push／back／forward，也無法與 `pushState` 的 dedupe 提前 return（`view.js:173`，不派發事件）對齊，所以「在 `main.js` 自己數」不可行。
- 登記 patch（`app/android/app/src/main/assets/foliate/` 內沒有 PATCH 說明檔，實際規範在同步手冊）：
  - 新增 ADR `docs/adr/0046-…`（`view.js` History 增 `index` getter 與 `index-change` detail，reopen ADR 0011）。
  - 更新 `docs/research/foliate_js_sync_update_strategy.md` §2.2 表格與 §2.3，新增 Patch 3，附同步前檢查指令：`grep -n "get index()" …/view.js`、`grep -n "CustomEvent('index-change'" …/view.js`。
  - 依該手冊第 304 行規定，新增手動 patch 必須寫新 ADR 並回頭更新 §2.2／§2.3。
- 備註：`get index()` 與 `detail.index` 功能重疊，`main.js` 在事件回呼內直接讀 `view.history.index` 即可。仍依 Q3 決定兩者都做，不更動。
- 修改後須在 `app/tool/foliate_legacy` 執行 `pnpm build`，把重建的 `foliate/legacy/` 一併 commit（ADR 0043）。

### 2. JS 層（`app/android/app/src/main/assets/foliate/main.js`）
- 監聽 `view.history` 的 `'index-change'`：
  - `backCount = view.history.index`（不為負）、`canGoBack = view.history.canGoBack`。
  - 呼叫 `window.flutter_inappwebview.callHandler('onHistoryChanged', { canGoBack, backCount })`。
- 暴露 `window.goBackHistory = function () { if (view.history.canGoBack) view.history.back() }`。
- 暴露 `window.resetHistory = function () {…}`（供 `×` 使用）：
  - 先取 `const cfi = view.lastLocation?.cfi; if (!cfi) return`。沒有位置就**不要** `clear()`（第一次 relocate 前 `lastLocation` 為 `undefined`，`close()` 後為 `null`，`pushState(undefined)` 在空堆疊會被 dedupe，造成堆疊空掉、之後第一次跳轉不出現膠囊）。
  - 呼叫 `view.history.clear()`（只清堆疊，**不派發事件**，`view.js:204-207`）。
  - 再呼叫 `view.history.pushState(cfi)`，使它成為新的 index 0，並派發 `index-change`（`backCount = 0`、`canGoBack = false`）。
  - 所有格式（含 FXL、CBZ）一律使用 `lastLocation.cfi`（`getCFI` 恆回傳字串），不用 `{ fraction }`。
- `window.jumpToLocator(cfi, fallback, { silent })` 與 `window.jumpToFraction(fraction, { silent })` 新增選用參數 `silent`（Q-A、plan 審查 Q-2）：
  - `silent` 為 true 時，在跳轉完成**之後**，於同一個 async 流程內呼叫內部的 reset（同 `resetHistory` 邏輯），使跳轉完成時歷史仍為 index 0、不顯示膠囊。
  - **靜音旗標（plan 第二輪 Q-1）**：`view.goTo`／`view.goToFraction` 內部的 `pushState` 會先派發 `index-change`，若只在跳轉後 rebase，Dart 會先收到 `(true, 1)` 再收到 `(false, 0)`（已實測），膠囊可能閃現。因此 `main.js` 加模組層級旗標：silent 流程進入時靜音，`reportHistoryChanged` 不送事件；`finally` 內順序為「清空歷史 → 解除靜音 → `pushState(cfi)`」，對外只會看到 `(false, 0)`。旗標還原寫在 `finally`，含 `lastLocation?.cfi` 為空的分支。
  - `window.jumpToFraction`（`main.js:857`）現況是同步、不 await 的一行函式，要支援 `silent` 須改為 `async`；不要改用 `goToFractionSafely`（會夾限 0～1 並吞例外，改變既有行為）。`silent` 省略時行為必須與現況相同。
  - **所有分支都要重設**：`jumpToLocator` 的成功早退（`if (result) return`）、CFI 失效後降級的 `goToFractionSafely(fallback)`（`view.goToFraction` 也會 `pushState({fraction})`）、以及只有 `progression` 的 `jumpToFraction`（舊資料 `epubLocatorJson` 為 null 時雲端位置走這條）。實作上抽成共用的內部函式，以 `finally` 或各分支結尾呼叫。
  - 時序假設：重設依賴 `view.lastLocation` 在 `await view.goTo` 回傳時已更新為目標位置（`#onRelocate`，`view.js:341-355`），須由 Puppeteer 場景驗證。
  - 這樣與 `pushState` 的順序確定。Dart 端不事後呼叫 `resetHistory()`（`_surface.jumpTo` 為 `void`、`_evaluate` 不 await，Dart 的 reset 會先於 JS 的 `pushState`，且可能清掉使用者已累積的真實歷史）。
- 既有行為（已對照 `view.js` 驗證，行號為 2026-12-20 工作樹）：
  - 開書帶 `initialCfi` 時 `main.js:916` 呼叫 `view.history.pushState(initialCfi)`，落在 index 0，`canGoBack` 為 `false`。
  - 一般翻頁／捲動只 `replaceState`（`view.js:352-353`），不派發 `index-change`。
  - `back()` 先減 index、派發 `popstate`（走 `renderer.goTo`，reason 為 `'navigation'`，不會再 `replaceState`），再派發 `index-change`。

### 3. 邊界條件（須在 plan 與測試涵蓋）
1. **dedupe**：`pushState` 遇到與頂端相同的目標會提前 return、不派發事件（`view.js:173`）。此時膠囊狀態不變，屬可接受行為。
2. **fraction 為 0**：`last?.fraction && …` 在 fraction 為 0 時為 falsy，跳到書首可能重複 push（vendored 行為，不改）。
3. **forward 截斷**：`back()` 後再新跳轉，`pushState` 會截斷 forward（`view.js:174-175`），index 仍 +1，會派發事件，膠囊正常重新出現。
4. **非使用者意圖的 `pushState`（必做修正）**：
   - 成因（讀碼判斷，未實測）：沒有 `initialCfi` 時 `view.init({})` 先 `pushState(0)`（`view.js:333-335`），頂端為數字 `0`。直排書首次 relocate 觸發 `applyPreferences`（`main.js:1567-1581`），進入 `main.js:809-818` 分支，`view.goTo(lastLocation.cfi)` 推入字串，與 `0` 不相等，index 變 1，一開書就出現膠囊。已有跳轉後切換橫直排也會多 push 一筆。
   - 修正（Q-B）：`main.js:817` 改為 `view.renderer.goTo(view.resolveNavigation(cfi))`，不寫歷史。
   - 驗收：無閱讀記錄的直排書首次開啟、切換橫直排、螢幕旋轉、改字級／邊距後，都**不得**出現 `onHistoryChanged(true, …)`。
5. **雲端位置保留後的跳轉（Q4、Q-A）**：
   - `reader_screen.dart:594`（`_handleCloudPositionAccepted`）與 `:1499`（`_handlePageRendered` 補跳 `_pendingCloudJumpTarget`）這兩個呼叫點，改為在 `ReaderJumpTarget` 帶 `silent: true`（載體決定見 §4）。
   - 不使用「跳轉後再呼叫 `resetHistory()`」：`_surface.jumpTo` 為 `void` 且 `_evaluate` 不 await，Dart 的 reset 會先於 JS 的 `pushState`，結果膠囊反而出現；且 `_handleCloudPositionAccepted` 可能在開書後數秒才觸發，reset 會清掉使用者已累積的真實歷史。
   - **載體決定（plan 審查 Q-1）**：兩個呼叫點呼叫的是 `ReaderSurface.jumpTo(ReaderJumpTarget)`（`reader_surface.dart:33`），不是 `FoliateFacet`。在 `ReaderJumpTarget`（`reader_jump_target.dart`，const 值物件）新增選用欄位 `silent`（預設 false）。`ReaderSurface`／`PdfReaderSurface`／`NoopReaderSurface` 簽名不動，`FakeReaderSurface.jumpTargets` 本來就記錄整個 target，可直接斷言 `jumpTargets.last.silent`。
   - `FoliateReaderSurface.jumpTo` 的分派判斷抽成頂層純函式 `planFoliateJump(ReaderJumpTarget)`（plan 第二輪 Q-2），讓 `silent` 轉發可單元測試；`jumpTo` 依其結果呼叫 `FoliateReaderView.jumpToLocator(…, silent:)` 或 `jumpToProgression(…, silent:)`。
   - `buildJumpToLocatorScript`（`foliate_bridge_codec.dart:72`）加 `silent`；Dart 端**沒有** fraction 腳本函式（現況是 `foliate_reader_view.dart:519` 的行內字串），要新增 `buildJumpToFractionScript`。兩者都有單元測試，`silent` 為 false 時輸出與現況逐字相同。
   - 雲端位置的 `ReaderJumpTarget` 只在 `reader_screen.dart:588-592`（`_handleCloudPositionAccepted`）建構一次，`:599` 暫存同一物件，`_handlePageRendered` 只是重播，所以只改 `:588` 一處。
6. **書籍重建／重載**：`FoliateReaderView.close()` 走 `history.clear()`（`view.js:316-317`），不派發事件。Dart 端統一在 `_handlePageRendered`（`reader_screen.dart` 約 `:1470-1500`）把 `_canGoBack = false`、`_historyBackCount = 0`，因為 `onPageRendered` 是每次 Foliate view 載入完成的單一訊號。不使用 `didUpdateWidget`（`:604`，只處理主題）。
7. **legacy 沒重建**：`window.resetHistory?.()` 靜默無作用，Dart 已隱藏膠囊但堆疊未清，下一次跳轉的 `backCount` 含舊紀錄。以靜態檢查擋下（見驗證策略）。
8. **事件晚到**：點 `×` 後，若有一個早先送出的 `(true, N)` 事件晚到，膠囊會短暫重現再被 `(false, 0)` 隱藏。機率低、影響小，接受。

### 4. Dart 橋接層
- `app/lib/reader/foliate_bridge_handlers.dart`：新增常數 `FoliateBridgeHandlers.onHistoryChanged`，**並加入 `all`**。`foliate_bridge_handlers_test.dart` 開頭寫死的 `expected`、`actual` 兩張 map 也要同步加入，否則測試仍會過但失去字串比對保護。`all` 漏登錄時，Windows 外掛在 JS 呼叫未登錄 handler 會直接結束 App 程序（見該檔 `:22-30` 註解），`foliate_bridge_handlers_test.dart` 也會失敗。
- `app/lib/reader/foliate_bridge_codec.dart`：新增 `FoliateHistoryState`（或 `parseHistoryState(dynamic raw)`）解析 `{ canGoBack, backCount }`。`null`／缺欄位／型別錯誤一律 fallback 為 `canGoBack: false, backCount: 0`；負數 `backCount` 夾為 0。
- `app/lib/reader/foliate_reader_view.dart`：
  - 新增選填回呼 `final void Function(bool canGoBack, int backCount)? onHistoryChanged;`。
  - 以 `FoliateBridgeHandlers.onHistoryChanged` 註冊 handler，轉呼叫 `widget.onHistoryChanged`。
  - 新增靜態方法 `goBackHistory(GlobalKey key)`、`resetHistory(GlobalKey key)`，內部呼叫 `_evaluate('window.goBackHistory?.()')`、`_evaluate('window.resetHistory?.()')`。
- **走既有 seam，不直接呼叫 `FoliateReaderView` 靜態方法**：
  - `app/lib/reader/reader_surface.dart` 的 `FoliateFacet` 新增 `goBackHistory()`、`resetHistory()`。
  - `FoliateReaderSurface`（`foliate_reader_surface.dart`）轉呼叫上述靜態方法。
  - 測試替身 `FakeFoliateFacet`（`test/support/fake_reader_surface.dart`）同步補上並記錄呼叫。
- 舊版 WebView（`foliate/legacy/`）若沒有重建，`window.goBackHistory?.()` 會靜默無作用；因此重建 legacy 是必做項。

### 5. Reader UI 層（`app/lib/screens/reader_screen.dart`）
- 新增狀態：`bool _canGoBack = false;`、`int _historyBackCount = 0;`。
  - 因 `×` 改為「清空歷史」，**不再需要 `_jumpBackDismissed`**：`×` 呼叫 `resetHistory()` 後，JS 派發 `backCount = 0`，Dart 自然重置狀態。為避免等待事件的空窗，點擊時可同步先把 `_canGoBack` 設為 `false`。
- `onHistoryChanged(canGoBack, backCount)`：直接更新 `_canGoBack`、`_historyBackCount`。
- 重置時機：集中在 `_handlePageRendered` 歸零兩個狀態（見「邊界條件」第 6 點）。
- **顯示條件**：`format.usesFoliate && _canGoBack`（不含 PDF）。**不再**受 `_chromeVisible` 抑制。
  - `_ttsPanelVisible`、`_foliateKey` 兩個名稱在程式碼中不存在。TTS 面板在 `_buildBottomChrome` 內，受 `_chromeVisible` 管（`reader_screen.dart:2580-2587`）；返回動作走 `_surface.foliate!`。
- **位置（不量測 HUD 高度）**：
  - 現況：HUD 為 `Positioned(left: 0, right: 0, bottom: 0, child: _buildBottomChrome(format))`（`reader_screen.dart:2580-2587`），高度是動態值（`ReaderChromeBottomBar`、CBZ 的 `TtsPanel`、朗讀中的 `TtsPanel`，且 `isCollapsed` 會改變高度，見 `:2224-2308`）。
  - 整個 `body` 已包在 `SafeArea(top: false)` 內（`:2744-2751`），所以**不再另加** `SafeArea.bottom`，避免重複計算。
  - 做法：膠囊與 HUD 放進同一個 `Positioned(bottom: 0)` 的 `Column(mainAxisSize: MainAxisSize.min)`，膠囊在上、HUD 在下。HUD 隱藏時只剩膠囊，以頁尾高度墊底（頁尾字約 20dp，`fontSize: 12`，`:2801`）。
  - 好處：不需要 `GlobalKey`／`LayoutBuilder`，沒有量測前一幀的跳動，膠囊與 HUD 不重疊，無觸控命中順序問題。
  - 直排頁尾在 `left: 0, bottom: 16` 並旋轉；膠囊置中，除非很寬否則不重疊，須實測。
- **互動**：
  - 左側「`← 返回`」，`_historyBackCount > 1` 時顯示 `← 返回 (N)`；點擊呼叫 `_surface.foliate?.goBackHistory()`。
  - 右側 `×`，點擊呼叫 `_surface.foliate?.resetHistory()`；觸控熱區至少 48dp。
  - 膠囊自身區域會攔截觸控，區域外不影響 `TapZoneDetector`（在 `FoliateReaderView` 內）。膠囊保持小巧，以減少遮蔽底部居中熱區。
- **樣式**：
  - 沿用 `ElinkTokens`（`DESIGN.md:12`、`:412`）。取 tokens 的寫法參考 `reader_screen.dart:1933`。
  - `tokens.isEink` 為 true 時：純色背景＋高對比邊框、無半透明陰影、入場／退場零動畫。
- **l10n**：
  - 新鍵用獨立前綴 `readerJumpBack*`，避免與既有 `readerBackTooltip`（離開閱讀器）混淆。
  - 層數文案用 ICU placeholder `{count}`。
  - 四份 `app/lib/l10n/*.arb`（`app_en`／`app_zh`／`app_zh_CN`／`app_zh_TW`）都要加，並重新產生 `app_localizations*.dart`。
  - 無障礙：返回鈕與 `×` 各自加 `Semantics`／`tooltip`。

## 驗證策略
- **單元測試**：
  - `foliate_bridge_codec_test.dart`：正常、`{false, 0}`、`null`、缺欄位、非布林／非整數、負數 `backCount`。
  - `foliate_bridge_handlers_test.dart`：新常數已列入 `all`，且與 `main.js` 實際呼叫一致。
  - `reader_screen_test.dart`（Widget test）。觸發方式：用既有的 `tester.widget<FoliateReaderView>(...)`（約 `reader_screen_test.dart:419`）取得 widget 後，直接呼叫其 `onHistoryChanged`，不新增 `ReaderScreen` 公開 callback：
    - 初始狀態不顯示膠囊。
    - `onHistoryChanged(true, 1)` 顯示「返回」（無層數）；`(true, 2)` 顯示含 `(2)`。
    - 點「返回」→ `FakeFoliateFacet` 記錄到 `goBackHistory`。
    - 點 `×` → `FakeFoliateFacet` 記錄到 `resetHistory`，膠囊隱藏；再收到 `(true, 1)` 重新顯示。
    - 收到 `(false, 0)` 自動隱藏。
    - HUD 開啟時膠囊仍顯示且位置高於 HUD 關閉時：用 `tester.getRect(find.byKey(膠囊 key))` 與 `tester.getRect(find.byType(ReaderChromeBottomBar))`，斷言 `膠囊.bottom <= HUD.top`；HUD 隱藏時 `膠囊.bottom` 大於 HUD 開啟時。TTS 展開版本成本高，只測 CBZ 的 `_cbzTtsPanelVisible` 路徑，其餘由真機補。
    - 雲端位置保留後的跳轉：用 fake surface 斷言 `jumpTargets.single.silent == true`；須涵蓋「已渲染直接跳」與「`_pendingCloudJumpTarget` 補跳」兩條。測試放在既有的 `reader_screen_open_check_test.dart`（EPUB 群組 `:270`、`:282`），不放 `reader_screen_test.dart`。
    - `_handlePageRendered` 後狀態歸零。
    - 必須以 `fakeReaderFeatureDependencies(prefsManager: …, readerSurfaceFactory: (_) => FakeReaderSurface.foliate())` 注入 fake surface（先例 `foliate_reader_view_keyboard_test.dart:126`）。走預設真的 `FoliateReaderSurface` 時，`_evaluate` 在 controller 為 null 會 no-op，觀察不到呼叫。
- **JS 場景**（Puppeteer 測試台 `app/tool/foliate_touch_harness/`，說明見其 `README.md`；範本 `scenario-epic67-jump-degrade.mjs`；新場景命名 `scenario-jump-back-history.mjs`，`run-all.mjs` 依檔名 `scenario-*.mjs` 自動收錄；`lib/harness.mjs:86` 把 `callHandler` 換成寫入 `window.__harnessEvents`，可斷言 `onHistoryChanged` 參數；沒有含註腳的 fixture 時，可用 `jumpToLocator`／`jumpToFraction` 製造 push）：
  - 跳轉 → `onHistoryChanged(true, 1)` → `goBackHistory` → `(false, 0)`。
  - `resetHistory` 後 `(false, 0)`；`lastLocation` 為空時 `resetHistory` 不清堆疊。
  - `jumpToLocator(…, { silent: true })` 完成後無 `onHistoryChanged(true, …)`，且歷史仍為 index 0。
  - 無閱讀記錄的直排書首次開啟、切換橫直排／旋轉／改字級後，無 `onHistoryChanged(true, …)`。
- **靜態檢查**：
  - `node app/tool/check_foliate_es_compat.js`
  - `node app/tool/check_l10n_hardcoded_strings.js`
  - `flutter analyze`
  - 在 `app/tool/foliate_legacy` 執行 `pnpm build`，確認 `foliate/legacy/` 已重建並提交。
  - 靜態檢查寫成 `test/reader/foliate_legacy_assets_test.dart` 的新測試案例（plan 審查 Q-3），長期擋「忘了 `pnpm build`」：`foliate/legacy/main.js` 含 `goBackHistory`、`resetHistory`；`foliate/legacy/view.js` 含 `get index`。
  - ADR 0046 已新增，`docs/research/foliate_js_sync_update_strategy.md` §2.2／§2.3 已更新。
- **真機驗證**：
  - 開啟含註腳／內部連結的 EPUB（直排與橫排各一）：點註腳 → 出現膠囊 → 返回精準回到原頁。
  - 連續兩個註腳 → 層數 2 → 逐層退回至 0 自動隱藏。
  - 目錄跳章、搜尋跳轉、進度條拖曳（HUD 開著）皆看得到膠囊並可返回。
  - 按 `×` 後再跳轉，層數從 1 重新計算，不含舊紀錄。
  - 切換橫直排、旋轉、改字級後不出現膠囊。
  - 在 Chrome 83 以下裝置（iReader Ocean 4 Plus）確認功能可用（legacy 已重建）。
