# Epic 69 Issue 2：E-Ink 往回換頁後「下一頁」失效 實作計畫

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** E-Ink 模式往回換頁後，「下一頁」仍可使用。

**Architecture:** 分頁循環防護從 `OpdsHttpClient` 移到 `RemoteCatalogScreen`，只在 `_loadMore()` 套用。`fetchFeed()` 只負責抓取一頁。E-Ink 的 `_goToPage()` 不套用防護。

**Tech Stack:** Flutter 3.47.9、`package:http`（`MockClient`）、`flutter_test`。

**Spec:** `docs/epics/epic-69-opds-search/design.md`「分頁循環防護的位置」、`docs/epics/epic-69-opds-search/issues.md`「Issue 2」

## Global Constraints

- 所有指令在 `app/` 下執行。
- `flutter analyze` 回傳 `No issues found!`。
- Task 1、2 只執行觸及的測試檔。完整 `flutter test` 在 Task 3 執行一次。
- 註解與文件使用繁體中文。
- 不改 `OpdsClient` 介面與 `OpdsFeed` 型別。
- 提交訊息不加 `Co-Authored-By`。

## Review Focus

1. 「載入更多」失敗後再按一次：必須重新請求同一頁。失敗的網址不可記為已造訪（Task 1 測試）。
2. 子分類畫面（`feedUrl` 非 `null`）的 `next` 指回該畫面首頁：視為分頁結束（Task 1 測試）。
3. 首頁的 `next` 指向自己：按下後按鈕消失，不發請求，書目不重複（Task 1 測試）。
4. 兩頁互相指向（2 → 3 → 2）：第 3 頁載入後按鈕消失（Task 1 測試）。
5. E-Ink 往回換頁後再前進：`nextUrl` 保留，「下一頁」可按（Task 1 的 client 測試與畫面測試）。

## 與現行行為的差異

首頁 `next` 指向自己時，現行程式不顯示「載入更多」。改完後會顯示，按下後消失。原因是 `design.md` 規定防護只在 `_loadMore()` 套用。

---

### Task 1：移動分頁循環防護

**Files:**
- Modify: `app/lib/remote/opds_http_client.dart`（類別文件、`_visitedFeedUrls`、`fetchFeed()`）
- Modify: `app/lib/screens/remote_catalog_screen.dart`（類別文件、`_loadMore()`）
- Modify: `app/lib/main.dart:394-397`（註解）
- Modify: `app/test/support/fake_opds_client.dart`
- Test: `app/test/remote/opds_http_client_test.dart`
- Test: `app/test/screens/remote_catalog_screen_test.dart`

**Interfaces:**
- Produces: `FakeOpdsClient.fetchFeedError`（`Object?`，非 `null` 時 `fetchFeed()` 記錄呼叫後丟出此物件）。
- Produces: `_RemoteCatalogScreenState` 的 `late final Set<String> _loadedFeedUrls`，初始內容為 `widget.feedUrl ?? widget.server.baseUrl`。

- [x] **Step 1：寫重現測試**

加在 `opds_http_client_test.dart` 的 `main()` 內：

```dart
  test('同一實例抓第 1 → 2 → 1 頁後 nextUrl 仍保留', () async {
    const page1 = 'http://nas/opds';
    const page2 = 'http://nas/opds?page=2';
    String page(String rel, String href) =>
        '<feed xmlns="http://www.w3.org/2005/Atom"><title>t</title>'
        '<link rel="$rel" href="$href"/></feed>';

    await withServer(() async {
      final client = OpdsHttpClient();
      Future<OpdsFeed> fetch(String url) =>
          client.fetchFeed(server, feedUrl: url, fallbackTitles: fallback);
      expect((await fetch(page1)).nextUrl, page2);
      expect((await fetch(page2)).prevUrl, page1);
      expect((await fetch(page1)).nextUrl, page2);
    }, (request) async => xml(
          request.url.toString() == page1
              ? page('next', page2)
              : page('previous', page1),
        ));
  });
```

- [x] **Step 2：寫畫面測試**

`FakeOpdsClient` 先加上 `fetchFeedError` 欄位，丟出時機在 `fetchFeedCalls.add()` 與 completer 等待之後。

加在 `remote_catalog_screen_test.dart` 的 `main()` 內：

```dart
  group('載入更多的分頁循環防護', () {
    const page2 = 'http://192.168.1.100:8080/opds/page2';
    const page3 = 'http://192.168.1.100:8080/opds/page3';
    const sub = 'http://192.168.1.100:8080/opds/sub';
    final loadMore = find.byKey(const Key('remote_catalog_load_more_button'));
    OpdsFeed feed(String? next) => OpdsFeed(title: 't', nextUrl: next);

    Future<void> tapLoadMore(WidgetTester tester) async {
      await tester.tap(loadMore);
      await tester.pumpAndSettle();
    }

    testWidgets('next 指回首頁：視為分頁結束', (tester) async {
      final opds = FakeOpdsClient(
        feeds: {server.baseUrl: feed(page2), page2: feed(server.baseUrl)},
      );
      await pumpScreen(tester, opdsClient: opds);
      await tapLoadMore(tester);
      expect(loadMore, findsNothing);
      expect(opds.fetchFeedCalls, [null, page2]);
    });

    testWidgets('子分類畫面的 next 指回自己的首頁：視為分頁結束', (tester) async {
      final opds = FakeOpdsClient(
        feeds: {sub: feed(page2), page2: feed(sub)},
      );
      await pumpScreen(tester, opdsClient: opds, feedUrl: sub);
      await tapLoadMore(tester);
      expect(loadMore, findsNothing);
    });

    testWidgets('next 指回已載入頁：視為分頁結束', (tester) async {
      final opds = FakeOpdsClient(
        feeds: {
          server.baseUrl: feed(page2),
          page2: feed(page3),
          page3: feed(page2),
        },
      );
      await pumpScreen(tester, opdsClient: opds);
      await tapLoadMore(tester);
      await tapLoadMore(tester);
      expect(loadMore, findsNothing);
      expect(opds.fetchFeedCalls, [null, page2, page3]);
    });

    testWidgets('首頁 next 指向自己：按下後按鈕消失，不發請求', (tester) async {
      final opds = FakeOpdsClient(
        feeds: {server.baseUrl: feed(server.baseUrl)},
      );
      await pumpScreen(tester, opdsClient: opds);
      await tapLoadMore(tester);
      expect(loadMore, findsNothing);
      expect(opds.fetchFeedCalls, [null]);
    });

    testWidgets('第 2 頁 next 指向自己：載入後按鈕立即消失', (tester) async {
      final opds = FakeOpdsClient(
        feeds: {server.baseUrl: feed(page2), page2: feed(page2)},
      );
      await pumpScreen(tester, opdsClient: opds);
      await tapLoadMore(tester);
      expect(loadMore, findsNothing);
      expect(opds.fetchFeedCalls, [null, page2]);
    });

    testWidgets('E-Ink 第 1 → 2 → 1 頁後「下一頁」仍可用', (tester) async {
      final prev = find.byKey(
        const Key('remote_catalog_eink_prev_page_button'),
      );
      final next = find.byKey(
        const Key('remote_catalog_eink_next_page_button'),
      );
      final opds = FakeOpdsClient(
        feeds: {
          server.baseUrl: feed(page2),
          page2: OpdsFeed(title: 't', prevUrl: server.baseUrl),
        },
      );
      await pumpScreen(tester, opdsClient: opds, isEinkMode: true);
      await tester.tap(next);
      await tester.pumpAndSettle();
      await tester.tap(prev);
      await tester.pumpAndSettle();
      expect(tester.widget<OutlinedButton>(next).onPressed, isNotNull);
      await tester.tap(next);
      await tester.pumpAndSettle();
      expect(opds.fetchFeedCalls, [null, page2, server.baseUrl, page2]);
    });

    testWidgets('載入失敗後再按會重新請求同一頁', (tester) async {
      final opds = FakeOpdsClient(
        feeds: {server.baseUrl: feed(page2), page2: feed(null)},
      );
      await pumpScreen(tester, opdsClient: opds);
      opds.fetchFeedError = StateError('斷線');
      await tapLoadMore(tester);
      expect(loadMore, findsOneWidget);
      opds.fetchFeedError = null;
      await tapLoadMore(tester);
      expect(opds.fetchFeedCalls, [null, page2, page2]);
      expect(loadMore, findsNothing);
    });
  });
```

- [x] **Step 3：執行測試，確認失敗**

Run: `flutter test test/remote/opds_http_client_test.dart test/screens/remote_catalog_screen_test.dart`

Expected: 6 個測試失敗。包含重現測試，以及畫面測試前 5 個。

下列 2 個在改動前就通過。它們用來擋住日後改壞：

- 「E-Ink 第 1 → 2 → 1 頁後『下一頁』仍可用」：防護誤放進 `_goToPage()` 時會失敗。`FakeOpdsClient` 沒有防護，無法重現缺陷；重現由 client 測試負責。
- 「載入失敗後再按會重新請求同一頁」：失敗網址誤記為已造訪時會失敗。

- [x] **Step 4：改 `OpdsHttpClient`**

- 刪除 `_visitedFeedUrls`、`nextUrl` 過濾與 `OpdsFeed` 逐欄重建。
- `fetchFeed()` 直接回傳 `_parser.parse(...)` 的結果。
- 類別文件刪除「生命週期警告」整段。

- [x] **Step 5：改 `RemoteCatalogScreen`**

`_loadMore()` 依這個順序處理：

```text
if nextUrl 在 _loadedFeedUrls
  setState(_nextUrl = null)，return（不發請求）
抓取 nextUrl
成功：先把 nextUrl 加入 _loadedFeedUrls
      _nextUrl = feed.nextUrl 在集合內 ? null : feed.nextUrl
失敗：集合不變，_nextUrl 不變
```

`_load()` 與 `_goToPage()` 不改。

- [x] **Step 6：更新註解**

- `remote_catalog_screen.dart` 類別文件：刪除 `_visitedFeedUrls` 與生命週期警告的敘述。寫明防護位置是 `_loadMore()`，集合屬於單一畫面實例。
- `main.dart`：改為「皆無內部可變的 session 狀態，單一共用實例即可。」

- [x] **Step 7：執行測試與分析**

Run: `flutter test test/remote/opds_http_client_test.dart test/screens/remote_catalog_screen_test.dart`
Expected: `All tests passed!`

Run: `flutter analyze`
Expected: `No issues found!`

Run: `git grep -n "_visitedFeedUrls" -- lib test`
Expected: 沒有輸出。

- [x] **Step 8：提交**

```bash
git add lib test
git commit -m "fix(remote): 分頁循環防護移到載入更多，修正 E-Ink 往回換頁後下一頁失效"
```

---

### Task 2：更新客戶端契約文件

**Files:**
- Modify: `docs/research/elinkbook-opds-client-contract.md`

**Interfaces:**
- Consumes: Task 1 完成後的程式行號。

- [x] **Step 1：改第 1.3 節 `rel="next"` 列（第 29 行）**

容錯行為改為「經 `Uri.resolve()` 轉為絕對 URL」。刪除已造訪集合的敘述與 `opds_http_client.dart` 佐證。

- [x] **Step 2：改寫第 1.5 節**

寫入 3 點：

- 防護位於 `RemoteCatalogScreen._loadMore()`，集合含本畫面首頁網址。
- 「載入更多」模式下，`next` 指回首頁或已載入頁時視為分頁結束。
- E-Ink 換頁不套用防護。服務端提供 `rel="next"` 與 `rel="previous"`（或 `rel="prev"`）。

刪除「已知客戶端邊界」整點。

- [x] **Step 3：校正行號**

Run（在 repo 根目錄）: `git grep -nE "(opds_http_client|remote_catalog_screen)\.dart:[0-9]" -- docs/research/elinkbook-opds-client-contract.md`

逐筆對照目前程式，改掉位移的行號。

- [x] **Step 4：確認並提交**

Run（在 repo 根目錄）: `git grep -n "_visitedFeedUrls" -- docs/research/elinkbook-opds-client-contract.md`
Expected: 沒有輸出。

在 repo 根目錄提交：

```bash
git add docs/research/elinkbook-opds-client-contract.md
git commit -m "docs(epic-69): 契約文件更新分頁循環防護位置"
```

---

### Task 3：完整確認與進度紀錄

**Files:**
- Modify: `docs/epics/epic-69-opds-search/issues.md`
- Modify: `docs/epics/epic-69-opds-search/epic.md`
- Modify: `docs/epics.md`
- Modify: `docs/epics/epic-69-opds-search/plans/plan-issue-2.md`（勾選框；本次一併提交）

- [x] **Step 1：執行完整確認**

先關閉佔用記憶體的程式。

```bash
flutter analyze
node tool/check_l10n_hardcoded_strings.js
node tool/check_integration_keys.js
flutter test
```

Expected: `No issues found!`、腳本 `PASS`、`All tests passed!`。這次結果同時涵蓋 Issue 1 缺少的完整套件紀錄。

- [x] **Step 2：寫進度紀錄**

- `issues.md`：Issue 2 狀態改為「完成（待 PR）」。
- `epic.md`：加一筆歷程，寫明測試數字。寫明 E-Ink 換頁未在實機測試（目前的 OPDShelf 沒有換頁鈕）。更新「下一步」。
- `docs/epics.md`：更新 epic-69 該列。

- [x] **Step 3：提交**

在 repo 根目錄提交：

```bash
git add docs/epics.md docs/epics/epic-69-opds-search/issues.md docs/epics/epic-69-opds-search/epic.md docs/epics/epic-69-opds-search/plans/plan-issue-2.md
git commit -m "docs(epic-69): 記錄 Issue 2 完成與驗證結果"
```
