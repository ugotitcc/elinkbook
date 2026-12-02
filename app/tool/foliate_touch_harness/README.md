# foliate_touch_harness

`app/android/app/src/main/assets/foliate/main.js` 觸控/選取行為的
Puppeteer 回歸測試（epic-31 Issue 1）。走 CDP
`Input.dispatchTouchEvent` 送真正的觸控 input pipeline，載入本 repo
真實的 `main.js`/`paginator.js`/`view.js`/`epub.js` 與
`app/test/fixtures/` 下既有的 fixture EPUB。

## 已知範圍限制

只涵蓋 `touchStart`/`touchEnd`（不含中途 `touchmove`）的場景。目前
環境 Chromium 版本下，CDP `touchmove` 事件送達 iframe 不可靠，依賴
`touchmove` 的場景（長按候選攔截、長按候選期間選取確立）不在這裡，
改由對應 Issue 的真機重測把關，細節見
`docs/epics/epic-31-touch-intent-unification/design.md`「已知風險」。

## 執行方式

```bash
cd app/tool/foliate_touch_harness
npm install   # 第一次執行需要，會自動下載 Chromium
node run-all.mjs
```

單獨執行某一個場景：`node scenario-<name>.mjs`。

`smoke-test.mjs` 是 `lib/harness.mjs` 函式庫本身的健檢，不算正式回歸
場景，`run-all.mjs` 不會執行它。

## 場景清單

- `scenario-epic25-issue4-fast-tap.mjs`：快速點擊 vs. 刻意點擊畫線。
- `scenario-issue10-selection-release-guard.mjs`：選取收尾保護。
- `scenario-issue11-hittest-existing-highlight.mjs`：`hitTest` 命中判斷。
- `scenario-cross-mechanism-tap-boundary.mjs`：選取保護與快速點擊分類
  的跨機制邊界情境。把 iframe 的 `performance.now` 換成「原值 ± 10 秒」，決定性地驗證保護期內選取維持、
  保護期已過選取折疊（不驗證 150 ms 門檻在實際時間上是否夠用，見 [issue-26-report.md](../../../docs/epics/epic-66-windows-port/issue-26-report.md)）。
- `scenario-disable-publisher-styles.mjs`：「停用書本 CSS」開關對書本自帶版面 CSS 的清除；另斷言 Paginator 寫在 `<html>` 的邊界 padding 不被全域重置清掉。
- `scenario-horizontal-side-margin.mjs`：橫排單欄下，左右邊界滑桿值等於文字距視窗左/右緣的實際像素。涵蓋 376／800 寬、0／40／100／120、左右不對稱，以及翻頁後邊距不漂移；另有單欄→雙欄→單欄的切換序列（欄數改變後不殘留設定）。雙欄維持原行為（不在斷言範圍，另以修前/修後數值比對確認零回歸）。
- `scenario-preload-stale-layout.mjs`：預讀章節套用過時排版（時序競爭）。直排單欄下，翻到下一章偶爾變成
  上下兩半的雙欄（真機 AiPaper Reader C 回報）的回歸場景：以記憶體組出的 5 章 EPUB，精準延遲「下一個建立的
  iframe」的 load，並在延遲期間改變欄數，斷言所有章節文件的 `column-width` 一致。移除 `main.js` 的
  「章節載入後比對 column-width、不一致就 `renderer.render()`」防護時本場景會 FAIL（已驗證 6/6）。
  這個場景涵蓋的是「時序競爭」本身；真機上的實際觸發來源是開書時 `applyPreferences()` 於首章尚未載完就執行。
- `scenario-writing-mode-autodetect.mjs`：排版方向自動偵測全書預掃（epic-46）。「採用書籍排版」模式下開書前預掃全書（OPF `primary-writing-mode`、外部 CSS、XHTML 內嵌樣式）判定直橫排，10 案例涵蓋 `-webkit-` 前綴、`tb-rl` 舊式別名、內嵌 `style` 屬性（含單引號）、manifest 缺檔 CSS，以及註解／正文文字／非法值 `tb-lr` 反例；全書任一處宣告直排即為直排。
- `scenario-resize-observer-false-error.mjs`：全域 JS 錯誤捕捉不得把 Chromium 良性的「ResizeObserver loop」警告誤報為 `onError`（epic-47）。直接從 `foliate_native_bridge.dart` 抽出 `globalErrorCaptureJs` 注入頁面，於開書流程早期（DOMContentLoaded，尚未收到 `onPageRendered`）與開書後各觸發一次真實的 ResizeObserver loop，斷言沒有 `onError`；另以頁面內真正的未捕捉例外、未處理的 Promise rejection，以及訊息以「ResizeObserver loop」開頭的真正例外作為正向對照，確認仍會回報。移除過濾時 A、B 會 FAIL；過濾條件放寬為任意位置比對時 E 會 FAIL。
- `scenario-vertical-paragraph-spacing.mjs`：直排下「段落間距」不得縮短行長。`buildOverrideCss()` 原輸出物理屬性 `p { margin-bottom }`，直排（vertical-rl）下 bottom 是行的結尾端，段距調大會讓每行少幾個字、內文下方出現大片留白（蘇東坡新傳，真機 AiPaper Reader C）。以記憶體 EPUB、段距 2.9em 斷言最長一行用滿頁高、且 `margin-bottom` 為 0；改回 `margin-bottom` 時兩項皆 FAIL。
- `scenario-first-line-indent-exclusions.mjs`：首行縮排的排除規則（epic-65 Issue 3）。以記憶體 EPUB（書本自帶 `p { text-indent: 2em }`，含三種置中、靠右、三種無文字段落、兩個章節）依序用 `applyPreferences()` 切換偏好：縮排 2 字時置中與無文字段落為 0 並被標記；選了「文字對齊」時置中段落改為縮排、無文字段落仍排除；取消後再次排除；縮排 0 時全部為 0；縮排關閉時不留標記並退回書本的 2em；再開啟重新標記。移除 `p[data-elink-no-indent] { text-indent: 0 }` 規則時 1b、1c、2b、3、4、6 會 FAIL。
- `scenario-heading-font.mjs`：標題字型（epic-68 Issue 2）。以記憶體 EPUB（書本自帶 `h1 span`／`h2 a` 字型）斷言 `h1`–`h6` 含後代（`h1>span`、`h1>a`、`h2>a>span`）套用標題字型、非標題維持主字型、停用書本 CSS 時仍勝出、取消標題字型後規則消失、無主字型時僅標題生效；標題規則排在主字型規則之前或拿掉後代 selector 時 A2 會 FAIL。
