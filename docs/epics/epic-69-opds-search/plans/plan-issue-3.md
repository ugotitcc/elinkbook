# Epic 69 Issue 3：分頁可見性 實作計畫

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 使用者在遠端書庫目錄不必捲到最底就能找到換頁鈕，按「載入更多」後看得到「已載入多少」，WAVE 這類寬螢幕不再一列只有 3 本大封面。

**Architecture:** 解析器多讀 `opensearch:totalResults`／`startIndex`。`RemoteCatalogScreen` 的換頁區拆成「釘在畫面底部的底端區」與「跟著清單捲動的頭部」。欄數由一個共用的純函式依可用寬度決定，遠端書庫目錄與雲端瀏覽共用。

**Tech Stack:** Flutter 3.47.9、`package:xml`（`findElements(name, namespace:)`）、`flutter_test`、`flutter gen-l10n`。

**Spec:** `docs/epics/epic-69-opds-search/design.md`「分頁可見性（Issue 3）」、`docs/epics/epic-69-opds-search/issues.md`「Issue 3」

## Global Constraints

- 所有指令在 `app/` 下執行。
- `flutter analyze` 回傳 `No issues found!`。
- 每個 Task 只執行觸及的測試檔。完整 `flutter test` 只在 Task 4 執行一次。
- 註解與文件使用繁體中文。
- 不改 `OpdsClient` 介面。不改分頁循環防護（`_loadedFeedUrls`、`_loadMore()` 的防護邏輯）。
- 目標格寬 180 dp，至少 3 欄，沿用 `kLibraryLandscapeTargetCellWidth`。書架（`libraryGridColumns`）直放固定 3 欄的規則不動。
- 新增字串寫進 4 個 arb（`app_zh_TW.arb` 為樣板，含 `@` 描述與占位符；`app_en.arb`、`app_zh.arb`、`app_zh_CN.arb` 只放字串），執行 `flutter gen-l10n`，把重新產生的 `lib/l10n/app_localizations*.dart` 一併提交（它們在版控內）。
- 現有 Key 不改名：`remote_catalog_load_more_button`、`remote_catalog_eink_prev_page_button`、`remote_catalog_eink_next_page_button` 留給「底端區」。
- 提交訊息不加 `Co-Authored-By`。

## Review Focus

1. Calibre 的 feed 沒有 `opensearch:*`：頭部顯示「已載入 N 本」，不顯示總數，也不報錯（Task 1、Task 3）。
2. `opensearch` 前綴不是 `opensearch:`（例如 `os:`）、數值不是整數或為負：視為沒有（Task 1）。
3. 只有一頁、沒有 `next`／`prev` 的目錄：不出現頭部計數與底端區，不多佔空間（Task 3）。
4. 伺服器的 `totalResults` 小於已載入本數（資料過期）：不顯示「60 / 50」，改顯示「已載入 60 本」（Task 3）。
5. E-Ink 換頁載入中：頭部與底端的上一頁、下一頁同時停用；換頁失敗後同時恢復可按（Task 3）。
6. 「載入更多」後捲動位置不變，底端區不隨清單捲動（Task 3）。
7. 360 dp 窄螢幕＋英文介面的 E-Ink 頭部：兩顆按鈕與範圍文字不溢位（Task 3）。
8. Android Edge-to-Edge／手勢導覽列：底端區不被系統列遮住，清單尾端不多一段空白（Task 3）。

---

### Task 1：解析 `opensearch:totalResults` 與 `startIndex`

**Files:**
- Modify: `app/lib/remote/opds_types.dart`（`OpdsFeed`）
- Modify: `app/lib/remote/opds_feed_parser.dart`（`parse()`）
- Test: `app/test/remote/opds_feed_parser_test.dart`

**Interfaces:**
- Produces: `OpdsFeed.totalResults`（`int?`）、`OpdsFeed.startIndex`（`int?`）。兩者預設 `null`，納入 `==` 與 `hashCode`。
- Produces: 值規則：`totalResults >= 0`、`startIndex >= 1`，其餘一律 `null`。

- [x] **Step 1：寫失敗測試**

加在 `opds_feed_parser_test.dart` 的 `main()` 內，測試名稱與斷言如下。XML 用 `xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/"`。

- `'讀取 opensearch:totalResults 與 startIndex'`：`totalResults=752`、`startIndex=51` → `feed.totalResults == 752`、`feed.startIndex == 51`。
- `'opensearch 前綴不同（os:）仍可解析'`：命名空間網址相同、前綴改 `os` → 同上。
- `'沒有 opensearch 欄位（Calibre）→ null'`：`totalResults`、`startIndex` 皆 `isNull`。
- `'非整數或不合法的值 → null'`：`totalResults=abc` → `null`；`totalResults=-1` → `null`；`startIndex=0` → `null`。
- `'命名空間網址不同的同名元素不採用'`：元素用別的命名空間 → `null`。
- `'OpdsFeed 的 == 與 hashCode 納入 totalResults、startIndex'`：其他欄位相同、`totalResults` 不同 → 不相等；`startIndex` 不同 → 不相等；兩欄都相同 → 相等且 `hashCode` 相同。

- [x] **Step 2：執行測試，確認失敗**

Run: `flutter test test/remote/opds_feed_parser_test.dart`
Expected: 新增的 6 個測試失敗（欄位不存在，編譯失敗亦可）。

- [x] **Step 3：實作**

- `OpdsFeed` 加兩個選用欄位，建構子預設 `null`，`==`／`hashCode` 納入。
- `OpdsFeedParser.parse()`：以命名空間網址 `http://a9.com/-/spec/opensearch/1.1/` 比對（`findElements('totalResults', namespace: ...)`），不依賴前綴。文字用 `int.tryParse(trim)`，不合規則回 `null`。把兩個值帶進回傳的 `OpdsFeed`。

- [x] **Step 4：執行測試與分析**

Run: `flutter test test/remote/opds_feed_parser_test.dart test/remote/opds_http_client_test.dart`
Expected: `All tests passed!`

Run: `flutter analyze`
Expected: `No issues found!`

- [x] **Step 5：提交**

```bash
git add lib/remote test/remote
git commit -m "feat(remote): 解析 opensearch:totalResults 與 startIndex"
```

---

### Task 2：依寬度決定欄數（遠端書庫目錄與雲端瀏覽共用）

**Files:**
- Create: `app/lib/screens/adaptive_grid_columns.dart`
- Modify: `app/lib/screens/remote_catalog_screen.dart`（`_buildContent()` 內的 `GridView.builder`）
- Modify: `app/lib/screens/cloud_browser_screen.dart`（約第 422 行的 `GridView.builder`）
- Test: `app/test/screens/adaptive_grid_columns_test.dart`（新增）
- Test: `app/test/screens/remote_catalog_screen_test.dart`
- Test: `app/test/screens/cloud_browser_screen_test.dart`

**Interfaces:**
- Produces: `int adaptiveGridColumns({required double width, double padding = 0, double spacing = 0})`。
  - 公式：`max(3, floor((width - 2*padding + spacing) / (kLibraryLandscapeTargetCellWidth + spacing)))`。
  - `width` 是 `LayoutBuilder` 的 `constraints.maxWidth`。

- [x] **Step 1：寫失敗測試**

`adaptive_grid_columns_test.dart`，斷言：

- 手機直放 `width: 360` → `3`。
- WAVE 直放 `width: 749` → `4`。
- `width: 1000` → `5`。
- `width: 100`（極窄）→ `3`。
- `width: 749, padding: 8` → `4`（扣掉左右邊距後仍是 4）。

畫面測試（兩個檔各加一個）：把 `tester.view.devicePixelRatio = 1.0`、`tester.view.physicalSize = const Size(749, 1200)`（`addTearDown(tester.view.reset)`），斷言畫面中 `GridView` 的 `gridDelegate`（轉成 `SliverGridDelegateWithFixedCrossAxisCount`）的 `crossAxisCount == 4`；再把寬度改 `360`，斷言 `== 3`。雲端瀏覽預設即為格狀檢視，直接驗證 `GridView` 欄數即可。

- [x] **Step 2：執行測試，確認失敗**

Run: `flutter test test/screens/adaptive_grid_columns_test.dart test/screens/remote_catalog_screen_test.dart test/screens/cloud_browser_screen_test.dart`
Expected: 函式測試編譯失敗；兩個畫面新測試失敗（欄數仍是 3）。

- [x] **Step 3：實作**

- 新檔案放函式，並引用 `library_paging.dart` 的 `kLibraryLandscapeTargetCellWidth`。檔案頂端寫繁體中文文件註解，說明為何至少 3 欄、為何不改書架直放規則。
- 兩個畫面把 `SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 3, ...)` 換成 `LayoutBuilder` 包住的版本，欄數呼叫 `adaptiveGridColumns`。`childAspectRatio: 0.6` 不動。雲端瀏覽傳 `padding: 8`。

- [x] **Step 4：執行測試與分析**

Run: `flutter test test/screens/adaptive_grid_columns_test.dart test/screens/remote_catalog_screen_test.dart test/screens/cloud_browser_screen_test.dart`
Expected: `All tests passed!`。測試預設畫面為 800 × 600 邏輯像素，現在會是 4 欄。若既有測試因欄數改變而失敗，只調整它的版面假設（捲動距離、座標），不改斷言的意圖。

Run: `flutter analyze`
Expected: `No issues found!`

- [x] **Step 5：提交**

```bash
git add lib/screens test/screens
git commit -m "feat(remote): 遠端書庫與雲端瀏覽依寬度決定格狀欄數"
```

---

### Task 3：換頁區拆成底端固定區與頭部，加入已載入計數

**Files:**
- Modify: `app/lib/screens/remote_catalog_screen.dart`（`_buildContent()`、`_buildPaginationControls()`、`_load()`、`_loadMore()`、`_goToPage()`、新增狀態 `_totalResults`、`_startIndex`）
- Modify: `app/lib/l10n/app_zh_TW.arb`、`app_en.arb`、`app_zh.arb`、`app_zh_CN.arb`
- Modify: `app/lib/l10n/app_localizations*.dart`（`flutter gen-l10n` 產生）
- Test: `app/test/screens/remote_catalog_screen_test.dart`

**Interfaces:**
- Consumes: Task 1 的 `OpdsFeed.totalResults`、`OpdsFeed.startIndex`。
- Produces（新字串，名稱在 4 個 arb 一致）：
  - `remoteCatalogLoadedCountWithTotal(int loaded, int total)`：zh_TW「已載入 {loaded} / {total}」、en「Loaded {loaded} / {total}」、zh_CN「已载入 {loaded} / {total}」。
  - `remoteCatalogLoadedCount(int loaded)`：zh_TW「已載入 {loaded} 本」、en「Loaded {loaded}」、zh_CN「已载入 {loaded} 本」。
  - `remoteCatalogEinkRange(int start, int end, int total)`：四語系皆「{start}–{end} / {total}」。
- Produces（新 Key）：`remote_catalog_loaded_count_text`（一般模式頭部）、`remote_catalog_eink_range_text`（E-Ink 頭部）、`remote_catalog_eink_prev_page_button_top`、`remote_catalog_eink_next_page_button_top`（E-Ink 頭部按鈕）。

**版面規則**（實作者據此決定結構，細節自行處理）：

- 畫面主體為 `Column`：`Expanded(ListView)` 加底端區，整個 `Column` 外層包 `SafeArea(top: false)`（底部系統列內縮只算一次，`ListView` 不會再自己加一段）。底端區不在 `ListView` 內，不隨捲動，上緣加 `Divider(height: 1)` 與清單區隔。
- 頭部是 `ListView` 的第一個子項，跟著捲動。
- 一般模式：
  - 底端區：`_nextUrl != null` 時顯示「載入更多」，沿用既有 Key 與行為。
  - 頭部：`_entries` 不為空，且（`_nextUrl != null` 或已載入過第 2 頁以上，即 `_loadedFeedUrls.length > 1`）時顯示計數。`_totalResults != null && _totalResults! >= _entries.length` 時用 `remoteCatalogLoadedCountWithTotal`，否則用 `remoteCatalogLoadedCount`。頭部沒有按鈕。
- E-Ink 模式：
  - 頭部與底端區都是上一頁／下一頁。條件沿用現行：`_prevUrl != null || _nextUrl != null`。頭部用 `Wrap`（置中、`spacing: 12`、`runSpacing: 8`）排兩顆按鈕與範圍文字，窄螢幕或英文介面（`Previous Page`／`Next Page`）會自動換行，不得用單一 `Row`。兩組按鈕的 `onPressed` 判斷相同：`_prevUrl == null || _loadingMore` 或 `_nextUrl == null || _loadingMore` 時為 `null`。
  - 頭部另顯示範圍文字，條件：`_startIndex != null`、`_totalResults != null`、`_entries` 不為空，且 `end = _startIndex! + _entries.length - 1` 不大於 `_totalResults!`。不符合就不顯示。
- `_totalResults`、`_startIndex`：`_load()`、`_goToPage()` 以該頁 feed 的值覆寫；`_loadMore()` 只更新 `_totalResults`（`feed.totalResults ?? _totalResults`），不動 `_startIndex`。
- 「載入更多」成功後不呼叫 `jumpTo`、不自動捲動。

- [x] **Step 1：寫失敗測試**

加在 `remote_catalog_screen_test.dart` 的 `main()` 內，新 `group('分頁可見性', ...)`。輔助：`List<OpdsEntry> books(int from, int count)` 產生有下載連結的書目；`feed(...)` 組 `OpdsFeed`。測試名稱與斷言：

一般模式：
- `'有總數：頭部顯示「已載入 12 / 40」，按載入更多後變「已載入 24 / 40」'`：第 1 頁 12 本、`nextUrl`、`totalResults: 40`。斷言 `remote_catalog_loaded_count_text` 文字，按底端 `remote_catalog_load_more_button` 後再斷言。
- `'沒有總數（Calibre）：顯示「已載入 12 本」'`：`totalResults` 為 `null`。
- `'totalResults 小於已載入本數：不顯示總數'`：載入 24 本、`totalResults: 20` → 文字為「已載入 24 本」。
- `'只有一頁：沒有計數也沒有底端區'`：無 `nextUrl`，`findsNothing` 計數與載入更多。
- `'載入更多最後一頁後頭部仍顯示，底端鈕消失'`：第 2 頁 `nextUrl` 為 `null` → 計數仍在、`remote_catalog_load_more_button` 為 `findsNothing`。
- `'載入更多後捲動位置不變'`：12 本，先 `tester.drag(find.byType(ListView), const Offset(0, -300))`，記下 `tester.state<ScrollableState>(find.byType(Scrollable).first).position.pixels`，先斷言 `greaterThan(0)`（確認真的捲動過），按載入更多後相同。
- `'底端區不隨清單捲動'`：記下 `tester.getTopLeft(find.byKey(loadMore))`，捲動（同樣先斷言捲動量 `greaterThan(0)`）後相同。
- `'載入更多失敗：計數不變，鈕可重按'`：`fetchFeedError` 設定後按，計數文字不變、鈕仍在。

E-Ink：
- `'頭部與底端都有上一頁／下一頁，範圍文字「51–100 / 752」'`：第 2 頁 `startIndex: 51`、50 本、`totalResults: 752`、有 `prevUrl`／`nextUrl`。斷言 4 顆按鈕（`..._top` 與底端各 2）、`remote_catalog_eink_range_text` 為「51–100 / 752」。
- `'沒有 startIndex（Calibre）：不顯示範圍文字，按鈕仍在'`。
- `'點頭部按鈕可換頁'`：從中間頁（同時有 `prevUrl`、`nextUrl`）起，點 `remote_catalog_eink_next_page_button_top` 後書目換成下一頁、`fetchFeedCalls` 多一筆 `nextUrl`；再點 `remote_catalog_eink_prev_page_button_top` 回上一頁。
- `'換頁載入中：頭尾 4 顆按鈕同時停用，完成後恢復'`：以 `feedUrl` 指定一個同時有 `prevUrl`、`nextUrl` 的中間頁啟動，目標頁也同時有兩者。先斷言 4 顆 `onPressed` 皆非 `null`；設 `fetchFeedPendingCompleter` 後點下一頁，4 顆皆為 `null`；完成後 4 顆皆非 `null`。
- `'換頁失敗後頭尾按鈕恢復可按'`：同樣從中間頁啟動，設 `fetchFeedError` 後點下一頁，失敗後 4 顆皆非 `null`。
- `'360 dp 寬＋英文介面：E-Ink 頭部不溢位'`：`tester.view.devicePixelRatio = 1.0`、`physicalSize = const Size(360, 800)`、`locale: const Locale('en')`、中間頁；`expect(tester.takeException(), isNull)`。

多語系：
- `'英文介面：Loaded 12 / 40'`：`locale: const Locale('en')`。

- [x] **Step 2：執行測試，確認失敗**

Run: `flutter test test/screens/remote_catalog_screen_test.dart`
Expected: 新 group 的測試大多失敗（Key、字串不存在）。既有 E-Ink 與載入更多測試仍應通過。

- [x] **Step 3：新增 4 個 arb 的字串並產生 l10n**

在 4 個 arb 的 `remoteCatalogLoadMoreButton` 之後加入 3 個新字串（內容見 Interfaces）。`app_zh_TW.arb` 為樣板：每個字串都要加 `@名稱`（`description`、`placeholders`，型別 `int`）。

Run: `flutter gen-l10n`
Expected: 無錯誤，`lib/l10n/app_localizations*.dart` 有變動。

- [x] **Step 4：實作畫面**

依「版面規則」改 `remote_catalog_screen.dart`。新增狀態與 4 個 Key（見 Interfaces）。移除 `_buildContent()` 結尾的舊 `_buildPaginationControls()` 呼叫，換成頭部與底端區兩個建構函式。

- [x] **Step 5：執行測試與分析**

Run: `flutter test test/screens/remote_catalog_screen_test.dart`
Expected: `All tests passed!`。既有 E-Ink 與「載入更多的分頁循環防護」測試必須維持通過。

Run: `flutter analyze`
Expected: `No issues found!`

Run: `node tool/check_l10n_hardcoded_strings.js`
Expected: `PASS`

Run: `node tool/check_integration_keys.js`
Expected: `PASS`

- [x] **Step 6：提交**

```bash
git add lib test
git commit -m "feat(remote): 換頁區釘在底部、頭部顯示已載入計數"
```

---

### Task 4：文件、完整確認、實機確認與進度紀錄

**Files:**
- Modify: `docs/research/elinkbook-opds-client-contract.md`
- Modify: `docs/epics/epic-69-opds-search/issues.md`（Issue 3 範圍的 `itemsPerPage` 改為不解析）
- Modify: `docs/epics/epic-69-opds-search/epic.md`
- Modify: `docs/epics.md`
- Modify: `docs/epics/epic-69-opds-search/plans/plan-issue-3.md`（勾選框；本次一併提交）

**Interfaces:**
- Consumes: Task 1～3 完成後的程式行號。

- [x] **Step 1：更新契約文件**

- 第 1.1 節（第 13～14 行）「禁止使用 XML 命名空間前綴」「全部未傳入 `namespace` 參數」的敘述：補上例外——`opensearch:*` 以命名空間網址 `http://a9.com/-/spec/opensearch/1.1/` 比對，前綴不限；Atom 元素維持原規則。
- 第 44 行「3 欄 `GridView`」改為「依可用寬度決定欄數（目標格寬 180 dp、至少 3 欄）」。
- 第 1.3 節 `<feed>` 表格加一列：`opensearch:totalResults`／`opensearch:startIndex`，選用；以命名空間網址比對，不依賴前綴；`totalResults >= 0`、`startIndex >= 1`，其餘為 `null`；缺少時畫面只顯示「已載入 N 本」。
- 第 1.5 節補一點：一般模式的底端區固定在畫面底部，頭部計數跟著清單；E-Ink 頭尾各一組上一頁／下一頁。
- 校正行號：在 repo 根目錄執行 `git grep -nE "(opds_feed_parser|opds_types|remote_catalog_screen)\.dart:[0-9]" -- docs/research/elinkbook-opds-client-contract.md`，逐筆對照程式修正位移的行號。

- [x] **Step 2：對齊 `itemsPerPage`**

本計畫只解析 `totalResults` 與 `startIndex`（畫面用不到 `itemsPerPage`）。把 `issues.md` Issue 3「範圍」（第 55 行）裡的 `itemsPerPage` 刪掉。`design.md`「事實」記錄的是伺服器實際回傳的欄位，不動。

- [x] **Step 3：完整確認**

先關閉佔用記憶體的程式。

```bash
flutter analyze
node tool/check_l10n_hardcoded_strings.js
node tool/check_integration_keys.js
flutter test
```

Expected: `No issues found!`、腳本 `PASS`、`All tests passed!`。完整 `flutter test` 若受本機記憶體限制，沿用 Issue 2 的做法分批互不重疊執行並記錄各批數字。

- [ ] **Step 4：WAVE 實機確認**

建置並安裝：`flutter build apk --debug`，再用 `adb -s <device-id> install -r build/app/outputs/flutter-apk/app-debug.apk`（不可用 `flutter install`）。逐項記錄通過或看到的現象：

1. OPDShelf「All books by title」：進入就看得到頭部「已載入 50 / 752」，畫面底端有固定的「載入更多」，不必捲動。
2. 按「載入更多」：頭部變「已載入 100 / 752」，捲動位置不變。
3. WAVE 直放為 4 欄。
4. OPDShelf 搜尋「佛」（134 本）：計數與載入更多正常，最後一頁底端鈕消失。
5. Calibre 搜尋「的」（每頁 30 本，無總數）：頭部顯示「已載入 30 本」。
6. 「菩薩」資料夾（少於 50 本）：沒有頭部計數也沒有底端區。
7. E-Ink 模式：頭尾各一組上一頁／下一頁，OPDShelf 有範圍文字，Calibre 沒有。

**注意：** 實機測試的帳密由使用者輸入，不寫進任何檔案、提交或文件。

- [x] **Step 5：寫進度紀錄**

- `issues.md`：Issue 3 狀態改為「完成（待 PR）」，表格 PR 欄維持 `—`。
- `epic.md`：加一筆歷程，寫明測試數字與實機確認的結果（未確認的項目要載明）。更新「下一步」。
- `docs/epics.md`：更新 epic-69 該列。

- [x] **Step 6：提交**

在 repo 根目錄提交：

```bash
git add docs
git commit -m "docs(epic-69): 記錄 Issue 3 完成與驗證結果"
```
