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
