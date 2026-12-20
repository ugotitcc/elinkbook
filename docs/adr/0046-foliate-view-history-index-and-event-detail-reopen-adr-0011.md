# ADR 0046：在 `view.js` 的 `History` 補上 `index` getter 與 `index-change` detail（重開 ADR 0011）

## 狀態

已採納（2026-12-20）

## 背景

`epic-70-epub-jump-back` 需要在使用者點擊書內備註／註腳／交叉參照、目錄跳章、搜尋結果或進度條跳轉後，於閱讀畫面底部顯示浮動「返回」膠囊（多層跳轉時顯示層數 `← 返回 (N)`）。

`readest/foliate-js` 的 `view.js` 內建 `History` 類別，已具備 `pushState`、`replaceState`、`back()`、`forward()`、`canGoBack`、`canGoForward`、`popstate` 與 `index-change`，但有兩個缺口：
1. `#index` 為私有欄位，外部只能讀取 `canGoBack`／`canGoForward` 布林值，無法取得精確的可退回層數。
2. `index-change` 使用無酬載的 `new Event('index-change')`，監聽端無法直接得知當下堆疊索引。

## 決策

在 vendored 的 `app/android/app/src/main/assets/foliate/view.js` 套用最小手動 patch（僅兩處）：
1. 在 `History` 類別新增唯讀 getter：
   ```js
   get index() {
       return this.#index
   }
   ```
2. 將 `pushState`、`back`、`forward` 三處的 `this.dispatchEvent(new Event('index-change'))` 改為：
   ```js
   this.dispatchEvent(new CustomEvent('index-change', { detail: { index: this.#index } }))
   ```

`main.js` 透過 `view.history.addEventListener('index-change', reportHistoryChanged)` 讀取 `{ canGoBack, index }` 回報 Dart 端，並以 `window.goBackHistory()`／`window.resetHistory()` 操作既有 `History`。

## 後果

- **正面**：`backCount` 以 `History.#index` 為單一事實來源，零狀態漂移風險（不受 `pushState` 去重提前 return 或內部 `goTo` 呼叫影響）。
- **代價**：與 [ADR 0024](0024-flowable-pagination-density-calibration-reopen-adr-0011.md)、[ADR 0025](0025-fixed-layout-relative-module-specifier-reopen-adr-0011.md) 相同，每次同步升級 `readest/foliate-js`（整份覆蓋 vendored 檔案，見 [ADR 0011](0011-foliate-js-single-engine-spike.md)）後必須手動補回本 patch，並於 `app/tool/foliate_legacy` 重建 `legacy/` 降級副本（ADR 0043）。
- **同步防護**：已登錄於 `docs/research/foliate_js_sync_update_strategy.md` §2.2 與 §2.3（Patch 3），並由 `app/test/reader/foliate_legacy_assets_test.dart` 與 `app/tool/foliate_touch_harness/scenario-jump-back-history.mjs` 防護回歸。

## 與既有 ADR 的關係

- **ADR 0011**：重開「不直接修改 vendored `foliate-js`」的預設原則（僅限最小必要 patch，須以 ADR 與同步手冊登記）。
- **ADR 0013**：維持 JS 回報事實、Dart 決定政策的橋接分工。
- **ADR 0024／0025**：沿用同一套 vendored patch 登記與同步檢查流程。
- **ADR 0043**：修改 `view.js`／`main.js` 後同步重建 `foliate/legacy/`。

## 曾考慮的替代方案

- **在 `main.js` 自行維護跳轉計數器**：可不改 `view.js`，但 `pushState` 對重複值提前 return（`view.js:173`）與內部 `goTo` 呼叫會造成計數與實際堆疊漂移，故不採用。
- **只回報 `canGoBack` 布林值、不顯示層數**：無法滿足 `← 返回 (N)` 的多層跳轉提示需求。
