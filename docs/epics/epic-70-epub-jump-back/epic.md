# `epic-70-epub-jump-back`：EPUB／Foliate 書內跳轉返回浮動膠囊

- **狀態**：🟡 開發中 (Active)
- **建立日期**：2026-12-20
- **範圍**：所有 Foliate 格式（EPUB 流式與 FXL、AZW3、CBZ、TXT、MD）；不含 PDF。

## 背景

在 EPUB 閱讀時，點擊備註／註腳／交叉參照等內部連結跳轉到備註所在頁次後，目前介面沒有「返回原閱讀位置」的按鈕，使用者必須自行翻回或依賴目錄／進度條尋找原本段落，嚴重影響閱讀體驗。

經查 `app/android/app/src/main/assets/foliate/view.js`，`foliate-js` 內建 `History` 類別（`pushState`、`replaceState`、`back()`、`forward()`、`canGoBack`、`canGoForward`、`popstate`、`index-change`），且：
- `#onRelocate` 在一般翻頁／捲動（`reason === 'snap' || 'page' || 'scroll'`）時已會呼叫 `this.history.replaceState(cfi)`，讓目前閱讀位置保持在歷史堆疊頂端。
- `goTo(target)` 與 `goToFraction(frac)` 都會呼叫 `this.history.pushState(...)`。
- `main.js` 的 `openAtInitialLocation()` 在有 `initialCfi` 時已呼叫 `view.history.pushState(initialCfi)`。

因此最小改動方案是直接複用 `view.history`，補上 JS ↔ Dart 橋接與底部居中浮動「返回」膠囊 UI。

## 歷程

- **2026-12-20**：透過 `/grill-me` 完成需求對齊，建立本 Epic 的 `epic.md`、`design.md`、`issues.md`，並登錄至 `docs/epics.md` 與 `.gitignore`。
- **2026-12-20**：依 `reviews/review-design-2026-12-20.md` 修訂 `design.md` 與 `issues.md`。`×` 改為清空歷史、HUD 開啟時膠囊上移、`backCount` 改由 patch `view.js` 提供、補列 handler 登錄、seam 與 legacy 重建。
- **2026-12-20**：依第二輪審查 `reviews/review-design-2026-12-20-round2.md` 再修訂。雲端位置跳轉改由 JS `jumpToLocator` 的 `silent` 參數處理、`main.js:817` 改為不寫歷史的導覽、膠囊與 HUD 同放一個 `Column`（不量測高度）、`resetHistory` 加 `lastLocation` 檢查、補列 ADR 0046 與同步手冊更新。
- **2026-12-20**：依計畫審查 `reviews/review-plan-issue-1-2026-12-20.md` 修正 `silent` 載體（`ReaderJumpTarget.silent`）、涵蓋 `jumpToFraction`、legacy 守衛寫成測試案例，並重寫 `plans/plan-issue-1.md`（7 個 Task，正體中文）。
- **2026-12-20**：依第二輪計畫審查 `reviews/review-plan-issue-1-2026-12-20-round2.md` 修訂。`silent` 加靜音旗標避免中間態 `(true, 1)`、`jumpTo` 分派抽成純函式 `planFoliateJump`、雲端位置測試改放 `reader_screen_open_check_test.dart`、更正 fixture CFI／`jumpToFraction`／建構點行號，計畫加 Task 0 建立分支。
- **2026-12-21**：Issue 1 實作完成並通過程式碼審查（`reviews/review-code-issue-1-2026-12-20.md`，Critical 0／Important 0／Minor 3）。新增 `plans/plan-issue-2.md`，依 `reviews/review-plan-issue-2-2026-12-21.md` 修訂：固定版面＋E-Ink 背景強制不透明、E-Ink 邊框改用前景色、`isEinkMode` 以呼叫端傳入為單一來源。
- **2026-12-21**：完成 Issue 2 實作（`ReaderJumpBackPill`、`app_*.arb` 四語系文案、`ReaderScreen` 接線與底部 `Column` 版面、widget tests、`CONTEXT.md` 詞條），待真機驗證與 PR。
- **2026-12-21**：Issue 2 在 WAVE 真機驗證通過（舊 WebView 裝置未測）。
- **2026-12-21**：依 `reviews/review-code-issue-2-2026-12-21.md` 修訂。E-Ink 配色定案為黑底白字（背景 `onSurface`、前景 `surface`，與計畫及其他 E-Ink 浮動元件一致），實作與 `CONTEXT.md` 詞條改回此配色；補流式 EPUB＋E-Ink 與固定版面＋E-Ink 測試（斷言等於主題色）、空白區不攔截命中測試、pill 邊框色斷言。
