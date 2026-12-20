# `epic-70-epub-jump-back` 設計文件

> 2026-12-20 透過 `/grill-me` 對齊確認。
> 2026-12-20 依 `reviews/review-design-2026-12-20.md` 修訂（Q1～Q5 全數採推薦的 A，見下方「審查後修訂」）。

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
| 觸發範圍 | 書內所有 `jumpTo`（內部連結、目錄、搜尋、進度條、書籤、書首／書尾）。**例外**：開書還原類跳轉（偏好載入後位置還原、雲端同步位置確認後跳轉）不顯示膠囊，見「Q4」 |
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

## 技術架構

### 1. vendored `view.js` 最小 patch（`app/android/app/src/main/assets/foliate/view.js`）
- `History` 補 `get index() { return this.#index }`。
- `History` 三處 `dispatchEvent(new Event('index-change'))`（`pushState`／`back`／`forward`，約 `:176/:188/:196`）改為 `new CustomEvent('index-change', { detail: { index: this.#index } })`。
- 原因：`index-change` 現況沒有 detail，`main.js` 無法分辨 push／back／forward，也無法與 `pushState` 的 dedupe 提前 return（`view.js:173`，不派發事件）對齊，所以「在 `main.js` 自己數」不可行。
- 必須在 vendor 修補紀錄（`app/android/app/src/main/assets/foliate/` 內，規劃階段確認既有 PATCH 說明檔位置）登記此 patch，升級釘定版本時要重套。
- 修改後須在 `app/tool/foliate_legacy` 執行 `pnpm build`，把重建的 `foliate/legacy/` 一併 commit（ADR 0043）。

### 2. JS 層（`app/android/app/src/main/assets/foliate/main.js`）
- 監聽 `view.history` 的 `'index-change'`：
  - `backCount = view.history.index`（不為負）、`canGoBack = view.history.canGoBack`。
  - 呼叫 `window.flutter_inappwebview.callHandler('onHistoryChanged', { canGoBack, backCount })`。
- 暴露 `window.goBackHistory = function () { if (view.history.canGoBack) view.history.back() }`。
- 暴露 `window.resetHistory = function () {…}`（供 `×` 使用）：
  - 呼叫 `view.history.clear()`（只清堆疊，**不派發事件**，`view.js:204-207`）。
  - 再以目前位置呼叫 `view.history.pushState(目前位置)`，使它成為新的 index 0，並派發 `index-change`（`backCount = 0`、`canGoBack = false`）。
  - 目前位置的取值（`view.lastLocation` 的 cfi 或 fraction，FXL／CBZ 需涵蓋）由 `plan-issue-1.md` 確認。
- 既有行為（已對照 `view.js` 驗證，行號為 2026-12-20 工作樹）：
  - 開書帶 `initialCfi` 時 `main.js:916` 呼叫 `view.history.pushState(initialCfi)`，落在 index 0，`canGoBack` 為 `false`。
  - 一般翻頁／捲動只 `replaceState`（`view.js:352-353`），不派發 `index-change`。
  - `back()` 先減 index、派發 `popstate`（走 `renderer.goTo`，reason 為 `'navigation'`，不會再 `replaceState`），再派發 `index-change`。

### 3. 邊界條件（須在 plan 與測試涵蓋）
1. **dedupe**：`pushState` 遇到與頂端相同的目標會提前 return、不派發事件（`view.js:173`）。此時膠囊狀態不變，屬可接受行為。
2. **fraction 為 0**：`last?.fraction && …` 在 fraction 為 0 時為 falsy，跳到書首可能重複 push（vendored 行為，不改）。
3. **forward 截斷**：`back()` 後再新跳轉，`pushState` 會截斷 forward（`view.js:174-175`），index 仍 +1，會派發事件，膠囊正常重新出現。
4. **非使用者意圖的 `pushState`**：
   - `main.js:817` `applyPreferences` 在 `writingMode` 改變時呼叫 `view.goTo(cfi)`，可能多 push 一筆。**未實測**。
   - 切換橫直排、螢幕旋轉、改字級／邊距後，**不得**出現膠囊。若實測會誤觸，該處改用 `renderer.goTo` 或在呼叫前後以旗標抑制。
5. **Q4 開書還原類跳轉**：
   - `reader_screen.dart:594`（偏好載入後位置還原）與 `:1499`（雲端同步位置確認後跳轉）不得讓膠囊出現。
   - 做法（plan 擇一）：該跳轉完成後立即呼叫 `resetHistory()`；或讓 `jumpTo` 帶不記錄歷史的參數。
6. **書籍重建／重載**：`FoliateReaderView.close()` 走 `history.clear()`（`view.js:317`），不派發事件。Dart 端須在 view 重建或重新載入（例如錯誤重試）時主動重置歷史狀態。

### 4. Dart 橋接層
- `app/lib/reader/foliate_bridge_handlers.dart`：新增常數 `FoliateBridgeHandlers.onHistoryChanged`，**並加入 `all`**。`all` 漏登錄時，Windows 外掛在 JS 呼叫未登錄 handler 會直接結束 App 程序（見該檔 `:22-30` 註解），`foliate_bridge_handlers_test.dart` 也會失敗。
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
- 重置時機：Foliate view 重建、重新載入或 `onPageRendered` 的書籍切換時，把兩個狀態歸零。
- **顯示條件**：`format.usesFoliate && _canGoBack`（不含 PDF）。**不再**受 `_chromeVisible` 抑制。
  - `_ttsPanelVisible`、`_foliateKey` 兩個名稱在程式碼中不存在。TTS 面板在 `_buildBottomChrome` 內，受 `_chromeVisible` 管（`reader_screen.dart:2580-2587`）；返回動作走 `_surface.foliate!`。
- **位置**：
  - `bottom = SafeArea.bottom ＋ 基準高度 ＋ 間距`。
  - HUD 關閉時，基準高度為頁尾高度（橫排頁尾 `bottom: 0`，直排頁尾在 `left: 0, bottom: 16` 並旋轉，見 `reader_screen.dart:2647-2664`）。
  - HUD 開啟時，基準高度為 HUD 底列高度（含 TTS 面板展開時的高度），膠囊位於其上方。
  - 直排下須驗證不與旋轉的頁尾字重疊。
- **互動**：
  - 左側「`← 返回`」，`_historyBackCount > 1` 時顯示 `← 返回 (N)`；點擊呼叫 `_surface.foliate!.goBackHistory()`。
  - 右側 `×`，點擊呼叫 `_surface.foliate!.resetHistory()`；觸控熱區至少 48dp。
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
    - HUD 開啟時膠囊仍顯示且位置高於 HUD 關閉時；TTS 面板展開時不重疊。
    - 開書還原類跳轉（`:594`、`:1499`）後不顯示膠囊。
    - view 重建後狀態歸零。
- **JS 場景**（Puppeteer 測試台，現況於規劃階段確認）：跳轉 → `onHistoryChanged(true, 1)` → `goBackHistory` → `(false, 0)`；`resetHistory` 後 `(false, 0)`；切換橫直排／旋轉／改字級後無 `onHistoryChanged(true, …)`。
- **靜態檢查**：
  - `node app/tool/check_foliate_es_compat.js`
  - `node app/tool/check_l10n_hardcoded_strings.js`
  - `flutter analyze`
  - 在 `app/tool/foliate_legacy` 執行 `pnpm build`，確認 `foliate/legacy/` 已重建並提交。
- **真機驗證**：
  - 開啟含註腳／內部連結的 EPUB（直排與橫排各一）：點註腳 → 出現膠囊 → 返回精準回到原頁。
  - 連續兩個註腳 → 層數 2 → 逐層退回至 0 自動隱藏。
  - 目錄跳章、搜尋跳轉、進度條拖曳（HUD 開著）皆看得到膠囊並可返回。
  - 按 `×` 後再跳轉，層數從 1 重新計算，不含舊紀錄。
  - 切換橫直排、旋轉、改字級後不出現膠囊。
  - 在 Chrome 83 以下裝置（iReader Ocean 4 Plus）確認功能可用（legacy 已重建）。
