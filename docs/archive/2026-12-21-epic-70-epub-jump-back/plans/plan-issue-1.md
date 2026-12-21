# Foliate 書內跳轉歷史橋接（Epic 70 Issue 1）實作計畫

> **給執行計畫的 agent：** 必須使用 superpowers:subagent-driven-development（建議）或 superpowers:executing-plans 逐 Task 執行。步驟用核取方塊（`- [ ]`）追蹤。

## 目標

在 JS 層與 Dart 橋接層打通 `foliate-js` 內建 `view.history` 的狀態回報（`onHistoryChanged`）、退回（`goBackHistory`）、重設（`resetHistory`）與「不留歷史的跳轉」（`silent`），供 Issue 2 的 `ReaderScreen` 浮動「返回」膠囊使用。

## 架構

- `view.js`（vendored，最小 patch）：`History` 補唯讀 `get index()`；三處 `index-change` 改為 `CustomEvent`，帶 `detail: { index }`。
- `main.js`：
  - 監聽 `view.history` 的 `'index-change'`，回報 `{ canGoBack, backCount }`。
  - 暴露 `window.goBackHistory()`、`window.resetHistory()`。
  - `window.jumpToLocator`、`window.jumpToFraction` 新增 `silent` 選用參數。silent 流程以**靜音旗標**抑制中途的 `index-change` 回報，所有分支結束時（`finally`）才「清空歷史 → 解除靜音 → `pushState(cfi)`」，對外只會看到 `(false, 0)`，不會先送出 `(true, 1)`。
  - `window.jumpToFraction`（`main.js:857`）現況是同步、不 await 的一行函式，需改為 `async`。
  - `applyPreferences` 的 `view.goTo(cfi)`（`main.js:817`）改為不寫歷史的導覽。
- Dart 橋接：
  - `FoliateBridgeHandlers` 登錄 `onHistoryChanged`（並加入 `all`）。
  - `foliate_bridge_codec.dart` 提供 `parseHistoryChanged`、`handleHistoryChangedBridgeCall`；`buildJumpToLocatorScript`（`:72`）加 `silent`；**新增** `buildJumpToFractionScript`（現況 `foliate_reader_view.dart:519` 是行內字串 `'window.jumpToFraction($progression)'`，沒有函式可改）。
  - `FoliateReaderView` 暴露 `onHistoryChanged` callback，靜態方法 `goBackHistory(key)`、`resetHistory(key)`，`jumpToLocator`（`:523`）／`jumpToProgression`（`:513`）加 `silent`。
- seam：`FoliateFacet`、`FoliateReaderSurface`、`FakeFoliateFacet` 新增 `goBackHistory()`、`resetHistory()`；`ReaderJumpTarget` 新增 `silent` 欄位（`ReaderSurface.jumpTo` 簽名不動）。`FoliateReaderSurface.jumpTo` 的分派判斷抽成純函式 `planFoliateJump`，讓 `silent` 轉發可單元測試。
- 雲端位置保留後的跳轉：`ReaderJumpTarget` 只在 `reader_screen.dart:588-592`（`_handleCloudPositionAccepted`，函式起點 `:575`）建構一次；`:597` 直接跳、`:599` 暫存同一物件、`_handlePageRendered`（`:1496-1499`）只是重播該物件。**只改 `:588` 一處**，兩條路徑都涵蓋。
- 登記 vendor patch：ADR 0046、`docs/research/foliate_js_sync_update_strategy.md` §2.2／§2.3。重建 `foliate/legacy/`。

## 技術

JavaScript（ES module，`readest/foliate-js`）、Dart／Flutter（`flutter_inappwebview`）、`flutter_test`、Node.js（`check_foliate_es_compat.js`）、Puppeteer 測試台（`app/tool/foliate_touch_harness/`，沿用既有 npm lockfile，不新增依賴）。

## 依據

- 規格：[design.md](../design.md)、[issues.md](../issues.md)（Issue 1）。
- 審查：`reviews/review-design-2026-12-20.md`、`reviews/review-design-2026-12-20-round2.md`、`reviews/review-plan-issue-1-2026-12-20.md`。
- 已決策：design 審查 Q1～Q5、Q-A、Q-B；計畫審查 Q-1（`silent` 放 `ReaderJumpTarget`）、Q-2（`jumpToFraction` 也支援 `silent`）、Q-3（legacy 檢查寫成 `foliate_legacy_assets_test.dart` 案例）。

## 全域限制

- 分支：`feat/epic-70-epub-jump-back`。計畫與實作同分支同 PR，不另開文件 PR。不自行 push、不自行開 PR。commit 訊息不加 `Co-Authored-By`。
- 僅限 Foliate 格式；不修改 `PdfReaderView`、`PdfReaderSurface`、`NoopReaderSurface`；不修改 `ReaderScreen` 的 UI（本 Issue 只動 `:588` 雲端位置 `ReaderJumpTarget` 建構一處）；不攔截 Android 系統返回鍵。
- `main.js` 新增任何 `callHandler('<name>', ...)`，必須同步加入 `FoliateBridgeHandlers` 與 `FoliateBridgeHandlers.all`。Windows WebView2 呼叫未登錄的 handler 會直接結束整個 App 程序（見 epic-66 Issue 8）。
- JS→Dart handler 回呼恆回傳 `null`（比照 `handleLocatorChangedBridgeCall`）。
- 修改 `foliate/*.js` 後必須通過 `node app/tool/check_foliate_es_compat.js`，並在 `app/tool/foliate_legacy` 執行 `pnpm build` 重建 `foliate/legacy/`，一併 commit（ADR 0043）。
- 程式碼註解與文件使用正體中文。
- 測試範圍：每個 Task 只跑異動檔案的測試。完整 `flutter test` 只在 Task 7 與 PR 前跑一次。
- 提交前 `flutter analyze` 必須乾淨。

## Review Focus

1. **`backCount` 取自 `History.index`**，不另設計數器。`pushState` 對重複值提早 return（`view.js:173`）時不派發事件，狀態不變，屬可接受。
2. **開書與一般翻頁不誤觸發 `(true, …)`**：
   - 一般翻頁只 `replaceState`，不派發 `index-change`（`view.js:352-353`）。
   - 開書時 `view.init({})` 的 `pushState(0)`（`view.js:333-335`）或 `pushState(initialCfi)`（`main.js:916`）會派發一次 `(false, 0)`。斷言不能假設「沒有任何事件」，只能斷言「沒有 `canGoBack: true`」。
   - `main.js:809-818` 的 `view.goTo(lastLocation.cfi)` 會讓無閱讀記錄的直排書開書即 `(true, 1)`，必須修正（Task 3），且由 Puppeteer 案例 F 先紅後綠證明。
3. **`silent` 不搶時序，也不送中間態**：
   - `view.goTo`／`view.goToFraction` 內部的 `pushState` 會先派發 `index-change`（`view.js:535-550`）。若只在跳轉後 rebase，對外會先收到 `(true, 1)` 再收到 `(false, 0)`（審查者已實測）。
   - 做法：模組層級靜音旗標。silent 流程進入時設 true，`reportHistoryChanged` 在旗標為 true 時直接 return；`finally` 內順序為「`history.clear()` → 旗標設 false → `pushState(cfi)`」。旗標還原一律寫在 `finally`，含 `lastLocation?.cfi` 為空的 guard 分支。
   - Dart 端不事後呼叫 `resetHistory()`。時序假設（`lastLocation` 在 `await view.goTo` 回傳時已更新，審查者已實測成立）由案例 E 驗證。
4. **`silent` 涵蓋所有分支**：`jumpToLocator` 成功早退、CFI 失效降級、只有 `progression` 的 `jumpToFraction`。
5. **Dart 解析對畸形參數安全降級**：`args` 為空、`null`、非 `Map`、缺欄位、`canGoBack` 非 `bool`、`backCount` 非有限正整數，一律降級，不拋例外。
6. **handler 登錄與 JS 互鎖**：`all.toSet() == main.js 的 callHandler 集合`，JS 與 Dart 必須同一個 commit（Task 3）。
7. **legacy 不可漏重建**：以 `foliate_legacy_assets_test.dart` 長期擋住。

## 檔案配置

| 檔案 | 責任 |
|---|---|
| `app/lib/reader/foliate_bridge_codec.dart` | 新增 `parseHistoryChanged`、`handleHistoryChangedBridgeCall`、`buildJumpToFractionScript`；`buildJumpToLocatorScript` 加 `silent` |
| `app/test/reader/foliate_bridge_codec_test.dart` | 解析函式與兩個腳本字串函式的測試 |
| `app/tool/foliate_touch_harness/scenario-jump-back-history.mjs` | 新增 Puppeteer 場景 A～G |
| `app/android/app/src/main/assets/foliate/view.js` | `get index()`、`CustomEvent('index-change', { detail: { index } })` 三處 |
| `app/android/app/src/main/assets/foliate/main.js` | `reportHistoryChanged`、`goBackHistory`、`resetHistory`、`silent`、`:817` 修正 |
| `app/lib/reader/foliate_bridge_handlers.dart` | 新增 `onHistoryChanged` 並加入 `all` |
| `app/test/reader/foliate_bridge_handlers_test.dart` | `expected`、`actual`、`values` 三張表與標題、`hasLength` 13 → 14 |
| `app/lib/reader/foliate_reader_view.dart` | `onHistoryChanged`、handler 註冊、`goBackHistory`、`resetHistory`、`silent`；`jumpToProgression` 改用 `buildJumpToFractionScript` |
| `app/android/app/src/main/assets/foliate/legacy/` | 以 `pnpm build` 重建 |
| `app/test/reader/foliate_legacy_assets_test.dart` | 新增 legacy 含新 API 的案例 |
| `app/lib/reader/reader_jump_target.dart` | `ReaderJumpTarget` 新增 `silent` |
| `app/lib/reader/reader_surface.dart` | `FoliateFacet` 新增 `goBackHistory()`、`resetHistory()` |
| `app/lib/reader/foliate_reader_surface.dart` | 轉呼叫；新增純函式 `planFoliateJump`；`jumpTo` 依它的結果呼叫 |
| `app/test/support/fake_reader_surface.dart` | `FakeFoliateFacet` 補方法並記錄呼叫 |
| `app/test/reader/foliate_reader_surface_test.dart`、`reader_surface_test.dart`、`reader_jump_target_test.dart` | seam 與 `silent` 測試 |
| `app/lib/screens/reader_screen.dart` | `:588` 的雲端位置 `ReaderJumpTarget` 帶 `silent: true` |
| `app/test/screens/reader_screen_open_check_test.dart` | 在既有雲端位置案例（EPUB 群組 `:270`、`:282`）補 `silent` 斷言 |
| `app/test/screens/reader_screen_test.dart` | 一般目錄／書籤跳轉 `silent == false` 的對照斷言 |
| `docs/epics/epic-70-epub-jump-back/issues.md` | Task 7 更新 Issue 1 狀態 |
| `docs/adr/0046-…md` | vendor patch ADR |
| `docs/research/foliate_js_sync_update_strategy.md` | §2.2 表格與 §2.3 新增 Patch 3 |

---

### Task 0：建立分支

目前在 `main`，epic-70 的 `design.md`、`issues.md`、`epic.md` 為未提交修改，`plans/`、`reviews/` 為未追蹤。

- [ ] **步驟 1：建立分支，未提交變更會跟著過去**

```bash
git switch -c feat/epic-70-epub-jump-back
git status
```
預期：分支建立成功，文件變更仍在工作樹。

- [ ] **步驟 2：先提交文件**

```bash
git add docs/epics/epic-70-epub-jump-back docs/epics.md .gitignore
git commit -m "docs(epic-70): 建立 EPUB 書內跳轉返回 Epic 設計、Issue、計畫與審查報告"
```
注意：`reviews/` 若被 `.gitignore` 排除（`.gitignore:87`），不會進版控，屬預期。

---

### Task 1：Dart 解析函式與 `silent` 腳本字串

**檔案：**
- 修改：`app/lib/reader/foliate_bridge_codec.dart`
- 測試：`app/test/reader/foliate_bridge_codec_test.dart`

**介面（產出）：**
- `typedef FoliateHistoryState = ({bool canGoBack, int backCount});`
- `FoliateHistoryState parseHistoryChanged(List<dynamic> args)`
- `Object? handleHistoryChangedBridgeCall(List<dynamic> args, void Function(bool canGoBack, int backCount)? onHistoryChanged)`（恆回傳 `null`）
- `String buildJumpToLocatorScript(String cfi, {double? fallbackProgression, bool silent = false})`（現況簽名見 `foliate_bridge_codec.dart:72`）。
- `String buildJumpToFractionScript(double progression, {bool silent = false})`（新增；現況是 `foliate_reader_view.dart:519` 的行內字串）。

腳本字串格式（固定，測試與實作共用）：
- `buildJumpToLocatorScript`：`silent` 為 false 時與現況**逐字相同**；為 true 時尾端多一個參數，例如 `window.jumpToLocator("cfi", 0.5, { silent: true })`。沒有 `fallbackProgression` 時，現況第二參數的寫法沿用，`silent` 接在其後。
- `buildJumpToFractionScript`：`silent` 為 false 時為 `window.jumpToFraction(0.5)`（與現況行內字串逐字相同）；為 true 時為 `window.jumpToFraction(0.5, { silent: true })`。

解析規則（先寫進測試，再實作）：
- `args.isEmpty` 或 `args[0] is! Map` → `(false, 0)`。
- `canGoBack` 不是 `true` → `(false, 0)`。這也涵蓋「`canGoBack` 為 false 但 `backCount` > 0」的矛盾輸入（以 `canGoBack` 為準，屬本計畫補充，規格未要求）。
- `backCount` 僅在 `num`、有限、大於 0、且為整數值（`== truncate()`）時取 `toInt()`；否則為 0。`2.0` 視為 2（Windows 可能回傳 double），`2.7` 視為 0（非整數）。
- `(true, 0)` 是合法組合（例如 `backCount: '2'`），Issue 2 的顯示條件只看 `canGoBack`。

- [ ] **步驟 1：在 `foliate_bridge_codec_test.dart` 新增失敗測試**

```dart
  group('parseHistoryChanged', () {
    test('正常回報可退回與層數', () {
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': 2},
        ]),
        (canGoBack: true, backCount: 2),
      );
    });

    test('正常回報不可退回且層數為 0', () {
      expect(
        parseHistoryChanged([
          {'canGoBack': false, 'backCount': 0},
        ]),
        (canGoBack: false, backCount: 0),
      );
    });

    test('canGoBack 為 false 時，即使 backCount 為正數也歸零', () {
      expect(
        parseHistoryChanged([
          {'canGoBack': false, 'backCount': 3},
        ]),
        (canGoBack: false, backCount: 0),
      );
    });

    test('args 為空、null 或非 Map 時 fallback 為 (false, 0)', () {
      expect(parseHistoryChanged(const []), (canGoBack: false, backCount: 0));
      expect(parseHistoryChanged([null]), (canGoBack: false, backCount: 0));
      expect(parseHistoryChanged(['bad']), (canGoBack: false, backCount: 0));
    });

    test('缺欄位時 fallback', () {
      expect(parseHistoryChanged([{}]), (canGoBack: false, backCount: 0));
      expect(
        parseHistoryChanged([
          {'canGoBack': true},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'backCount': 2},
        ]),
        (canGoBack: false, backCount: 0),
      );
    });

    test('欄位型別錯誤、負數、非整數、非有限數字時安全 fallback', () {
      expect(
        parseHistoryChanged([
          {'canGoBack': 'yes', 'backCount': 2},
        ]),
        (canGoBack: false, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': '2'},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': -1},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': 2.7},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': 2.0},
        ]),
        (canGoBack: true, backCount: 2),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': double.nan},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': double.infinity},
        ]),
        (canGoBack: true, backCount: 0),
      );
    });

    test('handleHistoryChangedBridgeCall 呼叫 callback 並恆回傳 null', () {
      bool? gotCanGoBack;
      int? gotBackCount;
      final ret = handleHistoryChangedBridgeCall(
        [
          {'canGoBack': true, 'backCount': 2},
        ],
        (canGoBack, backCount) {
          gotCanGoBack = canGoBack;
          gotBackCount = backCount;
        },
      );
      expect(ret, isNull);
      expect(gotCanGoBack, isTrue);
      expect(gotBackCount, 2);
    });

    test('handleHistoryChangedBridgeCall 在 callback 為 null 時不拋例外', () {
      expect(
        handleHistoryChangedBridgeCall([
          {'canGoBack': true, 'backCount': 1},
        ], null),
        isNull,
      );
    });
  });
```

另新增腳本字串測試（既有 `buildJumpToLocatorScript` 測試在 `foliate_bridge_codec_test.dart:631-662`，四個案例逐字比對，不得改動）：
- `buildJumpToLocatorScript`：`silent: true` 時含 `{ silent: true }`，有無 `fallbackProgression` 各一案。
- `buildJumpToFractionScript`：預設輸出與現況行內字串逐字相同（現況沒有測試保護，這裡補上）；`silent: true` 時含 `{ silent: true }`。

- [ ] **步驟 2：確認紅燈**

執行：`cd app && flutter test test/reader/foliate_bridge_codec_test.dart`
預期：失敗（函式尚未定義、`silent` 參數不存在）。

- [ ] **步驟 3：在 `foliate_bridge_codec.dart` 實作**

依上方解析規則實作 `parseHistoryChanged` 與 `handleHistoryChangedBridgeCall`（比照 `handleLocatorChangedBridgeCall` 的風格，`:156-162`）。`buildJumpToLocatorScript`（`:72-77`）加 `silent` 具名參數，預設 false；新增 `buildJumpToFractionScript`。為 false 時產出與現況逐字相同。`foliate_reader_view.dart:519` 的行內字串在 Task 3 才改用新函式（本 Task 不動 `foliate_reader_view.dart`，避免中間 commit 行為不一致）。

- [ ] **步驟 4：確認綠燈**

執行：`cd app && flutter test test/reader/foliate_bridge_codec_test.dart`
預期：全部通過。

- [ ] **步驟 5：Commit**

```bash
git add app/lib/reader/foliate_bridge_codec.dart app/test/reader/foliate_bridge_codec_test.dart
git commit -m "feat(reader): 新增 Foliate 跳轉歷史橋接解析與 silent 腳本函式"
```

---

### Task 2：先寫 Puppeteer 場景（紅燈）

**檔案：**
- 新增：`app/tool/foliate_touch_harness/scenario-jump-back-history.mjs`

先讀 `lib/harness.mjs`、`scenario-epic67-jump-degrade.mjs`、`lib/multi-chapter-epub.mjs`、`run-all.mjs`、`README.md`。此 Task 不提交（與 Task 3 同一個 commit）。

測試台事實：
- 載入的是真實 `foliate/` 目錄的現代版（`harness.mjs:17`），不載 `legacy/`。
- `callHandler` 被換成寫入 `window.__harnessEvents`（`harness.mjs:86` 附近）。`onHistoryChanged` 的 `args[0]` 就是 `{ canGoBack, backCount }` 物件，不需要 `JSON.parse`。
- fixture 用 `buildMultiChapterEpub()`，**只有 3 個 spine**。以 index 表述：
  - index 0 = `epubcfi(/6/2…)`，開書起點。
  - index 1 = `epubcfi(/6/4!/4/2)`。
  - index 2 = `epubcfi(/6/6!/4/4)`。
  - **不要使用 `/6/8`**（index 3 超界，`resolveValidatedCfi` 回傳 `null`，會走降級分支並回報 `onNavigationDegraded`）。降級案例沿用範本的超界 CFI `epubcfi(/6/40!/4/2)`。
  - 不需要含註腳的 fixture。
- `run-all.mjs` 依檔名 `scenario-*.mjs` 自動收錄。
- 沿用 npm 與既有 lockfile，不新增依賴。
- 每個案例重新開書（比照範本 `runCase`）。
- 輔助函式：`harness.mjs` 只匯出 `launchHarnessPage`（`:38`）、`harnessEvents`（`:266`）、`resetHarnessEvents`（`:270`）、`report`（`:280`）。**`historyEvents`、`lastHistory`、`settle` 不存在，要在新場景檔內自行定義**（比照範本 `scenario-epic67-jump-degrade.mjs:7-17`）：`historyEvents(events)` 過濾 `name === 'onHistoryChanged'` 取 `args[0]`、`lastHistory`、`settle()`（700ms）。
- 取歷史索引：`document.getElementById('view').history.index`（`main.js:17`，`get index()` 補上後可用）。
- `onHistoryChanged` 的 `args[0]` 是物件，不需 `JSON.parse`。`onLocatorChanged` 才是 JSON 字串，需 `JSON.parse`，取章節用 `.index`。
- `window.applyPreferences`（`main.js:587`）要傳**完整偏好物件**（與 harness `initialPrefs` 同形，只改 `writingMode`／`fontSize`），否則字級等欄位可能變 `NaN`。
- 不要斷言「完全沒有 `onHistoryChanged` 事件」，只斷言沒有 `canGoBack: true`。

- [ ] **步驟 1：撰寫案例 A～G**

- **A**：從 index 0 跳到 index 1 → `(true, 1)` → `window.goBackHistory()` → `(false, 0)`，且 `onLocatorChanged`（`JSON.parse` 後）的 `.index` 回到 0。
- **B**：依序跳到 index 1、index 2 → `(true, 2)` → back → `(true, 1)` → back → `(false, 0)`。另測 back 一次後再新跳轉（forward 截斷）仍為 `(true, 2)`。
- **C**：跳轉後 `resetHistory()` → 最新事件 `(false, 0)`、`history.index === 0`；再跳轉 → `(true, 1)`（不是 2）。
- **D**：跳轉後在頁內設 `view.lastLocation = null`，呼叫 `resetHistory()` → 沒有新事件、`history.index` 仍為 1（guard 不清堆疊）。
- **E**：
  - `jumpToLocator(cfi, null, { silent: true })`，settle 後沒有任何 `canGoBack: true`、`history.index === 0`；再做一次**非** silent 跳轉 → `(true, 1)`，back 後落在 silent 跳轉的目的地（驗證 `lastLocation` 時序假設）。
  - silent ＋無效 CFI（降級分支，沿用範本的 `epubcfi(/6/40!/4/2)` ＋ 0.8）→ 不出現 `(true, …)`。
  - `jumpToFraction(0.5, { silent: true })` → 不出現 `(true, …)`，且 `history.index === 0`。
  - 對照：**非** silent 的 `jumpToFraction(0.5)` → `(true, 1)`；`jumpToLocator(cfi, null)`（省略第三參數）→ `(true, 1)`。保護「`silent` 省略時行為不變」。
  - 以上 silent 案例都用嚴格斷言：整段 `__harnessEvents` **沒有任何** `canGoBack: true`（靜音旗標不得漏出中間態 `(true, 1)`）。
- **F**：`launchHarnessPage({ fixtureBuffer: buildMultiChapterEpub(), writingMode: 'vertical' })`（`initialCfi` 為空，會走到 `main.js:809-818`），等待後整段 `__harnessEvents` 沒有 `canGoBack: true`、`history.index === 0`。**修正前應為紅燈**，這個案例就是對讀碼判斷的實測。
- **G**：同一頁內以 `window.applyPreferences(完整偏好物件)` 切換 `writingMode`、改 `fontSize`、`page.setViewport` 改尺寸（`ResizeObserver` 200ms debounce，settle 後才斷言），整段不得出現 `canGoBack: true`。另做「先跳轉一次 `(true, 1)`，再切換橫直排，`backCount` 仍為 1，不變成 2」。

- [ ] **步驟 2：確認紅燈且原因正確**

執行：`cd app/tool/foliate_touch_harness && node scenario-jump-back-history.mjs`
預期：A～E、G 因 `goBackHistory`／`resetHistory`／`silent`／事件缺少而失敗；F 若失敗，原因必須是出現 `canGoBack: true`（證明 `:817` 問題真實存在）。若 F 沒有紅燈，記錄為「讀碼判斷未成立」，仍保留案例，並在 Task 3 回報。

---

### Task 3：JS 實作與 Dart handler 登錄（同一個 commit）

**檔案：**
- 修改：`app/android/app/src/main/assets/foliate/view.js`
- 修改：`app/android/app/src/main/assets/foliate/main.js`
- 修改：`app/lib/reader/foliate_bridge_handlers.dart`
- 修改：`app/test/reader/foliate_bridge_handlers_test.dart`
- 修改：`app/lib/reader/foliate_reader_view.dart`

JS 的 `callHandler('onHistoryChanged', …)` 與 `FoliateBridgeHandlers.all` 互鎖（`foliate_bridge_handlers_test.dart` 第三案例比對 `main.js` 的 `callHandler` 集合），只改一邊測試必紅，所以同一個 commit。

**介面（產出）：**
- `History.prototype.index`（getter）；`index-change` 事件帶 `detail: { index }`。
- `callHandler('onHistoryChanged', { canGoBack: boolean, backCount: number })`
- `window.goBackHistory()`、`window.resetHistory()`
- `window.jumpToLocator(cfi, fallback, { silent })`、`window.jumpToFraction(fraction, { silent })`
- `FoliateBridgeHandlers.onHistoryChanged`（含於 `all`）
- `FoliateReaderView.onHistoryChanged`、`goBackHistory(GlobalKey)`、`resetHistory(GlobalKey)`、`jumpToLocator(…, {silent})`、`jumpToProgression(…, {silent})`

- [ ] **步驟 1：`view.js` patch**

於 `get canGoForward()` 之後新增 `get index() { return this.#index }`，並把 `pushState`／`back`／`forward` 三處（約 `:176/:188/:196`）改為 `new CustomEvent('index-change', { detail: { index: this.#index } })`。附正體中文註解，說明供 `epic-70-epub-jump-back` 取得單一事實來源，升級 `foliate-js` 時須保留（ADR 0046）。

- [ ] **步驟 2：`main.js` 回報與退回**

```js
/** silent 流程中為 true，期間不回報歷史狀態，避免漏出中間態 (true, 1)。 */
let historyReportMuted = false

/** 回報書內跳轉歷史狀態給 Dart 端（epic-70-epub-jump-back）。 */
function reportHistoryChanged() {
  if (historyReportMuted) return
  const { canGoBack, index } = view.history
  window.flutter_inappwebview.callHandler('onHistoryChanged', {
    canGoBack,
    backCount: canGoBack ? index : 0,
  })
}

/** 退回上一個書內跳轉歷史位置。 */
window.goBackHistory = function () {
  if (view.history.canGoBack) view.history.back()
}
```

在 `view.addEventListener('relocate', …)` 區塊附近（`main.js:1567`，位於 `openBook` 的 try 內，早於 `await openAtInitialLocation()`）註冊 `view.history.addEventListener('index-change', reportHistoryChanged)`。`view.history` 是 `View` 的欄位初值（`view.js:235`），不會被替換，無時序問題。

- [ ] **步驟 3：`main.js` 的 `resetHistory` 與 `silent`**

```js
/** 以目前位置清空歷史並重設為新的 index 0（`×` 與 silent 跳轉共用）。 */
function rebaseHistory() {
  const cfi = view.lastLocation?.cfi   // 實際是範圍 CFI 字串，resolveNavigation 可接受
  if (!cfi) return          // 沒有位置就不清堆疊，避免堆疊變空
  view.history.clear()      // clear() 不派發事件（view.js:204-207）
  view.history.pushState(cfi) // 成為新的 index 0，並派發 index-change
}
window.resetHistory = rebaseHistory

/** 包住一段跳轉：silent 時全程靜音，結束後重設歷史，對外只看到 (false, 0)。 */
async function runJump(silent, jump) {
  if (!silent) return jump()
  historyReportMuted = true
  try {
    return await jump()
  } finally {
    // 順序固定：先清空 → 解除靜音 → 再 pushState，讓重設事件成為唯一對外事件。
    // lastLocation 為空時 rebaseHistory 會直接 return，旗標仍由此處還原。
    if (view.lastLocation?.cfi) view.history.clear()
    historyReportMuted = false
    if (view.lastLocation?.cfi) view.history.pushState(view.lastLocation.cfi)
  }
}
```

注意：`runJump` 內的「清空 → 解除靜音 → pushState」是 `rebaseHistory` 的內聯版，因為中間必須插入解除靜音。實作時可讓 `rebaseHistory` 接受一個「在 clear 與 pushState 之間執行」的 callback，避免兩份邏輯。

- `window.jumpToLocator`（`main.js:937`，現況 `async function (cfi, fallbackProgression)`，`.length === 2`）新增第三個選用參數 `{ silent } = {}`，把整個函式本體包進 `runJump(silent, …)`，涵蓋三個結束點：成功 `return`、`goToFractionSafely(fallback)` 之後、`reportNavigationDegraded` 之後。
- `window.jumpToFraction`（`main.js:857`，現況同步、不 await、不回傳：`pendingInitialCfi = ''; view.goToFraction(fraction)`）改為 `async`，新增第二個選用參數 `{ silent } = {}`：`await runJump(silent, () => view.goToFraction(fraction))`。**不要**改用 `goToFractionSafely`（它會夾限 0～1 並吞例外，會改變既有行為）。
- `silent` 省略時行為必須與現況相同（案例 E 的對照保護）。
- Dart 端絕不在 `jumpTo` 之後另外呼叫 `resetHistory()`。

- [ ] **步驟 4：修正 `main.js:817`**

把 `applyPreferences` 的 `view.goTo(cfi)`（`main.js:817`）改為 `view.renderer.goTo(view.resolveNavigation(cfi)).catch(console.error)`，不寫歷史。`view.goTo` 本身就是「`renderer.goTo(resolveNavigation(target))` ＋ `pushState`」（`view.js:535-544`），拿掉的只有 `pushState`，導覽行為與 relocate reason 相同。`.catch` 是因為 `view.goTo` 原本會吞例外，而 `resolveNavigation` 失敗時回傳 `undefined`，`renderer.goTo(undefined)` 會拋 TypeError（`paginator.js:4181`）。加註解說明原因：沒有 `initialCfi` 時 `view.init({})` 先 `pushState(0)`，`goTo` 會多 push 一筆，直排書一開就出現「返回」膠囊。

- [ ] **步驟 5：Dart handler 登錄與 `FoliateReaderView`**

1. `foliate_bridge_handlers.dart` 新增 `static const onHistoryChanged = 'onHistoryChanged';` 並加入 `all`。
2. `foliate_bridge_handlers_test.dart` 的 `expected`、`actual`、`values` 三張表加入 `onHistoryChanged`，測試標題與 `hasLength(13)` 改為 14。
3. `foliate_reader_view.dart`：
   - 欄位（緊鄰 `onNavigationDegraded`，約 `:421`）：`final void Function(bool canGoBack, int backCount)? onHistoryChanged;`，並加入建構子（約 `:496`）。
   - handler 註冊（緊鄰 `:873`）：`controller.addJavaScriptHandler(handlerName: FoliateBridgeHandlers.onHistoryChanged, callback: (args) => handleHistoryChangedBridgeCall(args, widget.onHistoryChanged));`。
   - 靜態方法（緊鄰 `jumpToLocator`，`:523`）：`goBackHistory(GlobalKey<State<FoliateReaderView>> key)`、`resetHistory(GlobalKey<State<FoliateReaderView>> key)`，內部 `state._evaluate('window.goBackHistory?.()')`、`state._evaluate('window.resetHistory?.()')`。
   - `jumpToLocator`（`:523`，簽名 `(key, String locatorJson, {double? fallbackProgression})`）、`jumpToProgression`（`:513`）新增 `{bool silent = false}`，傳給 Task 1 的腳本字串函式；`jumpToProgression` 的行內字串（`:519`）改用 `buildJumpToFractionScript`。

- [ ] **步驟 6：驗證**

執行：
```bash
cd app/tool/foliate_touch_harness
node scenario-jump-back-history.mjs
node scenario-epic67-jump-degrade.mjs
node scenario-epic67-open-position-degrade.mjs
node scenario-writing-mode-autodetect.mjs
node scenario-resume-mid-chapter.mjs
cd ../../.. && node app/tool/check_foliate_es_compat.js
cd app && flutter test test/reader/foliate_bridge_codec_test.dart test/reader/foliate_bridge_handlers_test.dart test/reader/foliate_reader_view_test.dart
flutter analyze
```
預期：新場景 A～G 全綠（含 F 由紅轉綠）；四個既有場景維持通過（`jumpToLocator`、`jumpToFraction`、`applyPreferences` 三個既有入口都被改動，必須回歸）；es-compat 乾淨；三個測試檔通過；`flutter analyze` 無問題。完整 `node run-all.mjs` 留到 Task 7。Node 不在預設 PATH，先把 `C:\Users\huthief\AppData\Local\pnpm\nodejs\24.15.0` 前置到 PATH。`check_foliate_es_compat.js` 從 repo 根目錄執行（已實測乾淨）；若改在 `app/` 內執行，用 `node tool/check_foliate_es_compat.js`。

- [ ] **步驟 7：Commit**

```bash
git add app/android/app/src/main/assets/foliate/view.js app/android/app/src/main/assets/foliate/main.js app/lib/reader/foliate_bridge_handlers.dart app/test/reader/foliate_bridge_handlers_test.dart app/lib/reader/foliate_reader_view.dart app/tool/foliate_touch_harness/scenario-jump-back-history.mjs
git commit -m "feat(reader): 串接 Foliate 書內跳轉歷史事件、重設與 silent 跳轉"
```

---

### Task 4：重建 legacy 並加守衛測試

**檔案：**
- 重建：`app/android/app/src/main/assets/foliate/legacy/`
- 修改：`app/test/reader/foliate_legacy_assets_test.dart`

- [ ] **步驟 1：新增失敗測試**

在 `foliate_legacy_assets_test.dart` 新增案例（同檔既有「標題字型規則」案例是先例）：`foliate/legacy/main.js` 含 `goBackHistory`、`resetHistory`；`foliate/legacy/view.js` 含 `get index`。

執行：`cd app && flutter test test/reader/foliate_legacy_assets_test.dart`
預期：失敗（legacy 尚未重建）。

- [ ] **步驟 2：重建 legacy**

```bash
cd app/tool/foliate_legacy
pnpm install
pnpm build
```

- [ ] **步驟 3：確認綠燈**

執行：`cd app && flutter test test/reader/foliate_legacy_assets_test.dart`
預期：通過。

- [ ] **步驟 4：Commit**

```bash
git add app/android/app/src/main/assets/foliate/legacy app/test/reader/foliate_legacy_assets_test.dart
git commit -m "build(reader): 重建 foliate legacy 並加入跳轉歷史守衛測試"
```

---

### Task 5：seam 與 `ReaderJumpTarget.silent`

**檔案：**
- 修改：`app/lib/reader/reader_jump_target.dart`、`reader_surface.dart`、`foliate_reader_surface.dart`
- 修改：`app/test/support/fake_reader_surface.dart`
- 測試：`app/test/reader/foliate_reader_surface_test.dart`、`reader_surface_test.dart`、`reader_jump_target_test.dart`

- [ ] **步驟 1：先寫失敗測試**

- `reader_jump_target_test.dart`：`silent` 預設 false；建構時可設 true。`ReaderJumpTarget` 沒有 `==`／`hashCode`／`copyWith`／`toString`，不需要相等性測試。
- `foliate_reader_surface_test.dart`：
  - 「View 尚未掛載」案例（`:56-72` 起）逐一呼叫 `goBackHistory`、`resetHistory`，不拋例外。
  - `planFoliateJump`（純函式）的單元測試。**`silent` 轉發無法用 surface 層觀察**：surface 是真的 `FoliateReaderSurface()`，`viewKey.currentState` 為 `null`，靜態方法靜默 no-op；`fake_inappwebview_platform.dart` 也不記錄 `evaluateJavascript`。所以把分派判斷抽成純函式再測：
    - `cfi != null` → 走 locator，帶 `fallbackProgression: progression` 與 `silent`。
    - `cfi == null` 且 `progression != null` → 走 fraction，帶 `silent`。
    - 兩者皆 null → 不跳轉。
    - `silent` 預設 false，`silent: true` 時各分支都帶 true。
- `reader_surface_test.dart`：`FakeFoliateFacet` 記錄 `goBackHistory`、`resetHistory` 呼叫次數。

執行：`cd app && flutter test test/reader/reader_jump_target_test.dart test/reader/foliate_reader_surface_test.dart test/reader/reader_surface_test.dart`
預期：失敗或編譯錯誤。

- [ ] **步驟 2：實作**

1. `ReaderJumpTarget` 新增選用欄位 `final bool silent;`（預設 false，const 建構子維持可用）。
2. `FoliateFacet`（`reader_surface.dart:62-79`）新增 `void goBackHistory();`、`void resetHistory();`。
3. `FoliateReaderSurface` 實作，轉呼叫 `FoliateReaderView.goBackHistory(viewKey)`、`resetHistory(viewKey)`。`jumpTo`（`foliate_reader_surface.dart:64-75`，現況：`cfi != null` → `jumpToLocator(viewKey, cfi, fallbackProgression: progression)`；否則 `progression != null` → `jumpToProgression(viewKey, progression)`）的分派判斷抽成頂層純函式 `planFoliateJump(ReaderJumpTarget)`（回傳 record，欄位為種類、`cfi`、`progression`、`silent`），`jumpTo` 只依其結果呼叫靜態方法並帶 `silent`。
4. `FakeFoliateFacet`（`fake_reader_surface.dart:94`）補上兩個方法並記錄呼叫次數。`ReaderSurface.jumpTo` 簽名、`PdfReaderSurface`、`NoopReaderSurface` 不動。

- [ ] **步驟 3：確認綠燈**

執行：`cd app && flutter test test/reader/reader_jump_target_test.dart test/reader/foliate_reader_surface_test.dart test/reader/reader_surface_test.dart`
`cd app && flutter analyze`
預期：全部通過、analyze 乾淨。

- [ ] **步驟 4：Commit**

```bash
git add app/lib/reader/reader_jump_target.dart app/lib/reader/reader_surface.dart app/lib/reader/foliate_reader_surface.dart app/test/support/fake_reader_surface.dart app/test/reader/reader_jump_target_test.dart app/test/reader/foliate_reader_surface_test.dart app/test/reader/reader_surface_test.dart
git commit -m "feat(reader): 新增書內跳轉歷史 seam 與 ReaderJumpTarget.silent"
```

---

### Task 6：雲端位置跳轉帶 `silent: true`

**檔案：**
- 修改：`app/lib/screens/reader_screen.dart`（只改 `:588-592` 的 `ReaderJumpTarget` 建構）
- 測試：`app/test/screens/reader_screen_open_check_test.dart`（既有雲端位置案例）、`app/test/screens/reader_screen_test.dart`（只補對照斷言）

既有雲端位置測試在 `reader_screen_open_check_test.dart`，**不在** `reader_screen_test.dart`（該檔沒有任何 `cloud`／`CloudJump`／`pendingCloud`，且逾 9,000 行，不整檔執行）：PDF 案例 `:143-216`；EPUB（Foliate）群組 `:219-294`，案例 `:270`（已渲染後保留雲端）、`:282`（未渲染補跳）。該群組已用 `FakeReaderSurface.foliate()` ＋ `readerSurfaceFactory` 注入，並斷言 `surface.jumpTargets.single.cfi`／`.progression`，輔助函式（`openEpub`、`renderEpub`、`answer(…, cloudPosition:)`）可直接沿用。

- [ ] **步驟 1：先寫失敗的斷言**

- 在 `reader_screen_open_check_test.dart` 的 `:270`（已渲染直接跳）與 `:282`（未渲染補跳）兩個既有案例，各加 `expect(surface.jumpTargets.single.silent, isTrue)`。
- 在 `reader_screen_test.dart` 既有的目錄／書籤跳轉案例（目錄跳轉建構點約 `:1240`，`ReaderJumpTarget(cfi: locatorJson, progression: progression)`）補對照斷言 `silent == false`。實作前先讀該檔找出對應案例；找不到合適案例時，此對照斷言可省略並在 commit 訊息註明。
- 走預設真的 `FoliateReaderSurface` 時 `_evaluate` 在 controller 為 null 會 no-op，觀察不到，所以一律用 fake surface。

執行：`cd app && flutter test test/screens/reader_screen_open_check_test.dart`
預期：失敗（`silent` 尚未設為 true）。

- [ ] **步驟 2：實作**

只在 `reader_screen.dart:588-592`（`_handleCloudPositionAccepted`，函式起點 `:575`）建構 `ReaderJumpTarget` 時加 `silent: true`。這是雲端位置唯一的建構點：`:597` 直接跳、`:599` 暫存同一個物件、`_handlePageRendered`（`:1496-1499`）只是重播 `_pendingCloudJumpTarget`（型別 `ReaderJumpTarget?`，`:438`），不建構新 target。所以改一處，兩條路徑都涵蓋。不改其他跳轉路徑。

- [ ] **步驟 3：確認綠燈**

執行：
```bash
cd app && flutter test test/screens/reader_screen_open_check_test.dart
cd app && flutter test test/screens/reader_screen_test.dart --plain-name "目錄"
cd app && flutter analyze
```
（第二條只在步驟 1 補了對照斷言時執行，`--plain-name` 的子字串改成該案例實際名稱。）
預期：通過、analyze 乾淨。

- [ ] **步驟 4：Commit**

```bash
git add app/lib/screens/reader_screen.dart app/test/screens/reader_screen_open_check_test.dart app/test/screens/reader_screen_test.dart
git commit -m "feat(reader): 雲端位置保留後的跳轉不留書內跳轉歷史"
```

---

### Task 7：ADR、同步手冊與最終驗證

**檔案：**
- 新增：`docs/adr/0046-…md`（檔名依既有 ADR 命名慣例，主題為 `view.js` History 增 `index` getter 與 `index-change` detail，reopen ADR 0011）
- 修改：`docs/research/foliate_js_sync_update_strategy.md`
- 修改：`docs/epics/epic-70-epub-jump-back/issues.md`（Issue 1 狀態）

- [ ] **步驟 1：撰寫 ADR 0046**

檔名：`docs/adr/0046-foliate-view-history-index-and-event-detail-reopen-adr-0011.md`（0045 為最後一號；0043 有重複編號，屬既有狀況，不在本 Epic 範圍）。比照 ADR 0024 的段落：`# ADR 0046：…` → `## 狀態`（已採納）→ `## 背景` → `## 決策` → `## 後果` → `## 曾考慮的替代方案`。內容：背景（`index-change` 沒有 detail、`#index` 私有）、決定（兩處 patch）、後果（升級釘定版本時須重套）、與 ADR 0011／0013／0024／0025 的關係。

- [ ] **步驟 2：更新同步手冊**

`docs/research/foliate_js_sync_update_strategy.md` §2.2 表格 `view.js` 的「本專案手動 Patch」欄補註；§2.3 新增 Patch 3（對應 ADR 0046），並附同步前檢查指令：
```bash
grep -n "get index()" app/android/app/src/main/assets/foliate/view.js
grep -n "CustomEvent('index-change'" app/android/app/src/main/assets/foliate/view.js
```
依該手冊第 304 行規定，新增手動 patch 必須寫新 ADR 並回頭更新 §2.2／§2.3。

- [ ] **步驟 3：最終驗證**

執行：
```bash
cd app && flutter test
cd app && flutter analyze
node app/tool/check_foliate_es_compat.js
cd app/tool/foliate_touch_harness && node run-all.mjs
```
預期：全套 `flutter test` 通過（只在此 Task 跑一次）；analyze 乾淨；es-compat 乾淨；Puppeteer 全部場景通過。本 Issue 未改畫面字串與 `lib/` Key，不需要跑 `check_l10n_hardcoded_strings.js`、`check_integration_keys.js`；若中途改到字串或 Key，補跑。

- [ ] **步驟 4：Commit**

```bash
git add docs/adr docs/research/foliate_js_sync_update_strategy.md docs/epics/epic-70-epub-jump-back
git commit -m "docs(adr-0046): 記錄 foliate view.js 跳轉歷史 patch 並更新同步手冊"
```

---

## 備註（Issue 2 銜接）

- 開書時 `onHistoryChanged` 會先收到一次 `(false, 0)`，Issue 2 的狀態機不可假設「開書後沒有任何事件」。
- `FoliateReaderView` 的 handler 沿用 `onLocatorChanged` 風格，沒有 `mounted` 防護；Issue 2 在 `onHistoryChanged` 回呼內呼叫 `setState` 前要檢查 `mounted`。
- `(true, 0)` 是合法組合；Issue 2 的顯示條件只看 `_canGoBack`。
