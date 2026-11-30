# 遠端書庫搜尋（Issue 1）實作計畫

> **給執行代理人：** 必用子技能 `superpowers:subagent-driven-development`（建議）或 `superpowers:executing-plans`，逐 Task 實作。步驟用 `- [ ]` 勾選追蹤，完成即改 `- [x]`。

**目標：** 讓遠端書庫支援伺服器端關鍵字搜尋（OPDS 直接樣板與 OpenSearch 描述文件）。

**架構：** 解析器把 feed 的搜尋宣告帶進 `OpdsFeed`；`OpdsSearchTemplate` 負責把關鍵字變成一般 feed 網址；沒有直接樣板時由 `OpdsClient.fetchSearchTemplate()` 抓描述文件。結果頁就是帶 `searchQuery` 的 `RemoteCatalogScreen`，分頁、下載、重複偵測全部沿用。

**技術：** Flutter 3.47.9、`xml` 6.6.1、`http` 1.6.0（測試用 `http.runWithClient` ＋ `MockClient`）。不新增依賴。

**依據：** `docs/epics/epic-69-opds-search/design.md`（規則以它為準）、同目錄 `issues.md` Issue 1。

## 全域限制

- 指令除 git 外皆在 `app/` 執行；`flutter analyze` 必須 `No issues found!`。
- 每個 Task 只跑本 Task 觸及的測試檔；完整 `flutter test` 只在 Task 6 跑一次。
- 註解用正體中文。畫面字串一律走 `AppLocalizations`，引號用「」，樣板檔是 `app_zh_TW.arb`。
- 畫面層不直接發 HTTP，只經 `OpdsClient`。
- 不做搜尋紀錄、建議清單、描述文件快取、進階搜尋。
- 不處理 Issue 2：`_visitedFeedUrls` 循環防護維持原樣。
- 分支 `feat/epic-69-opds-search`，文件與實作同分支同 PR；commit 訊息不加 `Co-Authored-By`；不自行 push 或開 PR。

## Review Focus

規格沒逐一列出、但使用者容易踩到的情況（各自的測試已寫進對應 Task）：

1. 關鍵字本身含 `{searchTerms}` 或 `{x}`：原樣當文字搜尋，不被再次代換（Task 1）。
2. 路徑段樣板搜 `.` 或 `..`：不丟例外，網址仍在同一主機（Task 1）。
3. 用軟鍵盤的「搜尋」鍵送出：效果與按鈕相同（Task 4）。
4. 搜尋結果頁載入失敗（伺服器回 404 等）：顯示既有載入失敗文字，返回後原目錄完好（Task 4）。
5. 抓完描述文件跳出輸入框後按取消：不發搜尋請求，搜尋鈕可再按（Task 5）。

## 檔案配置

| 檔案（相對 `app/`） | 動作 | 職責 |
|---|---|---|
| `lib/remote/opds_types.dart` | 改 | `OpdsSearchTemplate`、`OpdsFeed` 兩欄位 |
| `lib/remote/opds_feed_parser.dart` | 改 | feed 層 `rel="search"` 分類 |
| `lib/remote/opensearch_description_parser.dart` | 新 | 描述文件 → 樣板 |
| `lib/remote/opds_client.dart`、`opds_http_client.dart` | 改 | `fetchSearchTemplate()`、欄位轉傳 |
| `lib/screens/remote_search_dialog.dart` | 新 | 關鍵字輸入框 |
| `lib/screens/remote_catalog_screen.dart` | 改 | 搜尋鈕、流程、結果頁 |
| `lib/l10n/app_{zh_TW,zh,zh_CN,en}.arb` 與產生檔 | 改 | 字串 |

---

### Task 1：`OpdsSearchTemplate` 與 `OpdsFeed` 欄位

**檔案：**
- 修改：`app/lib/remote/opds_types.dart`
- 新增：`app/test/remote/opds_search_template_test.dart`

**介面（產出）：**
```dart
class OpdsSearchTemplate {
  const OpdsSearchTemplate(this.template, this.baseUri);
  final String template;   // 保留原樣（含大括號）
  final Uri baseUri;       // 宣告它的 feed 或描述文件網址
  static bool isUsable(String template);
  Uri expand(String keyword);  // 呼叫端保證樣板可用；結果非 http/https 或無法解析時丟 FormatException
  // == / hashCode 比較兩個欄位
}
// OpdsFeed 新增：final OpdsSearchTemplate? searchTemplate; final String? searchDescriptionUrl;
// 皆為選填，納入 == / hashCode
```

- [ ] **Step 1：建分支並提交 Discovery 文件**

```bash
git checkout -b feat/epic-69-opds-search
git add .gitignore CONTEXT.md docs/epics.md docs/epics/epic-69-opds-search
git status --short   # 確認 reviews/ 沒有被加入
git commit -m "docs(epic-69): 遠端書庫搜尋的 Discovery 與 Issue 1 計畫"
```

- [ ] **Step 2：寫失敗測試**

```dart
import 'package:elinkbook/remote/opds_types.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final base = Uri.parse('http://nas:8080/calibre/opds');
  String run(String template, String keyword) =>
      OpdsSearchTemplate(template, base).expand(keyword).toString();

  group('isUsable', () {
    for (final t in [
      '/s?q={searchTerms}',
      '/s/{searchTerms?}',
      '/s?q={searchTerms}&p={startPage?}&a={atom:author?}',
    ]) {
      test('可用：$t', () => expect(OpdsSearchTemplate.isUsable(t), isTrue));
    }
    for (final t in ['/s', '/s?p={startPage?}', '/s?q={searchTerms}&k={apiKey}']) {
      test('不可用：$t', () => expect(OpdsSearchTemplate.isUsable(t), isFalse));
    }
  });

  group('expand', () {
    test('三種實際樣板', () {
      expect(run('/opds/search?q={searchTerms}', 'abc'), 'http://nas:8080/opds/search?q=abc');
      expect(run('/opds/search?query={searchTerms}', 'abc'), 'http://nas:8080/opds/search?query=abc');
      expect(run('/opds/search/{searchTerms}', 'abc'), 'http://nas:8080/opds/search/abc');
    });

    test('空白為 %20，保留字元與中文皆編碼', () {
      expect(run('/s/{searchTerms}', 'a b+c?d&e#f%g/h'),
          'http://nas:8080/s/a%20b%2Bc%3Fd%26e%23f%25g%2Fh');
      expect(run('/s?q={searchTerms}', '紅樓'), 'http://nas:8080/s?q=%E7%B4%85%E6%A8%93');
    });

    test('{searchTerms?} 代入關鍵字，其他選填參數代空值', () {
      expect(run('/s?q={searchTerms?}&p={startPage?}', 'x'), 'http://nas:8080/s?q=x&p=');
    });

    test('相對樣板以 baseUri 解析（子路徑、無前導斜線）', () {
      expect(run('search?q={searchTerms}', 'x'), 'http://nas:8080/calibre/search?q=x');
    });

    test('絕對樣板不受 baseUri 影響', () {
      expect(run('https://other/s?q={searchTerms}', 'x'), 'https://other/s?q=x');
    });

    test('非 http/https 丟 FormatException', () {
      expect(() => run('ftp://nas/s?q={searchTerms}', 'x'), throwsFormatException);
    });

    test('關鍵字含大括號時不再次代換', () {
      expect(run('/s?q={searchTerms}', '{searchTerms}{x}'),
          'http://nas:8080/s?q=%7BsearchTerms%7D%7Bx%7D');
    });

    for (final keyword in ['.', '..']) {
      test('路徑段樣板搜「$keyword」仍在同一主機', () {
        final url = OpdsSearchTemplate('/opds/search/{searchTerms}', base).expand(keyword);
        expect(url.authority, 'nas:8080');
      });
    }
  });

  test('OpdsFeed 的相等性納入搜尋欄位', () {
    final a = OpdsFeed(title: 't', searchTemplate: OpdsSearchTemplate('/s?q={searchTerms}', base));
    final same = OpdsFeed(title: 't', searchTemplate: OpdsSearchTemplate('/s?q={searchTerms}', base));
    expect(a, same);
    expect(a.hashCode, same.hashCode);
    expect(a, isNot(const OpdsFeed(title: 't')));
    expect(const OpdsFeed(title: 't', searchDescriptionUrl: 'http://nas/osd'),
        isNot(const OpdsFeed(title: 't')));
  });
}
```

- [ ] **Step 3：跑測試確認失敗**　`flutter test test/remote/opds_search_template_test.dart`，預期編譯失敗（型別不存在）。

- [ ] **Step 4：實作**

佔位符用 `RegExp(r'\{([^{}]*)\}')`。去掉結尾 `?` 後名稱為 `searchTerms` 者代入 `Uri.encodeComponent(keyword)`，其餘代空字串；必須用 `replaceAllMapped` 一次掃完（關鍵字不會被二次代換）。**代入後**才 `baseUri.resolve()`。`opds_types.dart` 的 `OpdsFeed` 類別註解（第 3-5 行）補一句：`searchTemplate` 保留原始樣板（可能是相對路徑、含大括號），由 `OpdsSearchTemplate.expand()` 展開時才解析（另兩處相關註解在 Task 2、3 更新）。

- [ ] **Step 5：跑測試確認通過**（指令同 Step 3），再跑 `flutter analyze`。
- [ ] **Step 6：提交**　`git add app/lib/remote/opds_types.dart app/test/remote/opds_search_template_test.dart && git commit -m "feat(remote): OpdsSearchTemplate 與 OpdsFeed 搜尋欄位"`

---

### Task 2：解析搜尋宣告與描述文件

**檔案：**
- 修改：`app/lib/remote/opds_feed_parser.dart`
- 新增：`app/lib/remote/opensearch_description_parser.dart`、`app/test/remote/opensearch_description_parser_test.dart`
- 修改：`app/test/remote/opds_feed_parser_test.dart`

**介面：**
- 取用：Task 1 的 `OpdsSearchTemplate`。
- 產出：`OpdsFeed parse(...)` 填入兩個新欄位；頂層函式 `OpdsSearchTemplate parseOpenSearchDescription(String xmlString, Uri descriptionUri)`，非良構或無可用 `Url` 時丟例外。

- [ ] **Step 1：寫解析器失敗測試**（加進 `opds_feed_parser_test.dart` 的 `main()`）

```dart
group('rel="search"', () {
  OpdsFeed parseLinks(String links) => parser.parse(
        '<feed xmlns="http://www.w3.org/2005/Atom"><title>t</title>$links</feed>',
        feedUri,
        fallbackTitles: _zhFallback,
      );
  const osd = '<link rel="search" type="application/opensearchdescription+xml" href="/opds/osd"/>';
  String direct(String href, [String? type = 'application/atom+xml']) =>
      '<link rel="search" ${type == null ? '' : 'type="$type"'} href="$href"/>';

  test('直接樣板保留原樣，基準為本頁 feed 網址', () {
    final feed = parseLinks(direct('search?q={searchTerms}'));
    expect(feed.searchTemplate, OpdsSearchTemplate('search?q={searchTerms}', feedUri));
    expect(feed.searchDescriptionUrl, isNull);
  });

  test('描述文件連結轉絕對網址', () {
    final feed = parseLinks(osd);
    expect(feed.searchDescriptionUrl, 'http://192.168.1.100:8080/opds/osd');
    expect(feed.searchTemplate, isNull);
  });

  test('兩者並存時都保留（畫面層優先用直接樣板）', () {
    final feed = parseLinks(osd + direct('/s?q={searchTerms}'));
    expect(feed.searchTemplate?.template, '/s?q={searchTerms}');
    expect(feed.searchDescriptionUrl, isNotNull);
  });

  test('沒有宣告時兩欄皆 null', () {
    final feed = parseLinks('');
    expect(feed.searchTemplate, isNull);
    expect(feed.searchDescriptionUrl, isNull);
  });

  test('text/html 略過', () {
    expect(parseLinks(direct('/s?q={searchTerms}', 'text/html')).searchTemplate, isNull);
  });

  test('省略 type 但含佔位符者接受', () {
    expect(parseLinks(direct('/opds/search/{searchTerms}?library_id=Lib', null)).searchTemplate,
        isNotNull);
  });

  test('type 大小寫不拘', () {
    expect(parseLinks(direct('/s?q={searchTerms}', 'Application/Atom+XML')).searchTemplate,
        isNotNull);
  });

  test('取第一個可用的樣板，而非第一個候選', () {
    final feed = parseLinks(direct('/no-placeholder') +
        direct('/a?q={searchTerms}') +
        direct('/b?q={searchTerms}'));
    expect(feed.searchTemplate?.template, '/a?q={searchTerms}');
  });

  test('直接樣板全部不可用時仍保留描述文件連結', () {
    final feed = parseLinks(direct('/s') + osd);
    expect(feed.searchTemplate, isNull);
    expect(feed.searchDescriptionUrl, isNotNull);
  });

  test('描述文件 href 無法解析時略過，整頁 feed 不失敗', () {
    final feed = parseLinks(
        '<link rel="search" type="application/opensearchdescription+xml" href="/a/100%.xml"/>');
    expect(feed.title, 't');
    expect(feed.searchDescriptionUrl, isNull);
  });

  for (final href in ['', '   ']) {
    test('空白 href「$href」略過，不誤解析成 feed 自身網址', () {
      final feed = parseLinks(
          '<link rel="search" type="application/opensearchdescription+xml" href="$href"/>'
          '${direct(href)}');
      expect(feed.searchDescriptionUrl, isNull);
      expect(feed.searchTemplate, isNull);
    });
  }

  test('描述文件連結的 type 大小寫不拘', () {
    final feed = parseLinks(
        '<link rel="search" type="Application/OpenSearchDescription+XML" href="/osd"/>');
    expect(feed.searchDescriptionUrl, isNotNull);
  });

  test('rel="search" 不被當成導覽連結', () {
    final feed = parseLinks(
        '<entry><title>e</title>${direct('/s?q={searchTerms}')}</entry>');
    expect(feed.navigationLinks, isEmpty);
  });
});
```

若「無法解析」那筆在實作前 `Uri.resolve` 其實不丟例外，改用能讓它丟 `FormatException` 的 href（例如 `http://[bad`）。

- [ ] **Step 2：寫描述文件失敗測試**（`opensearch_description_parser_test.dart`）

```dart
import 'package:elinkbook/remote/opds_types.dart';
import 'package:elinkbook/remote/opensearch_description_parser.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final osdUri = Uri.parse('http://nas:8080/lib/osd');
  String doc(String urls) =>
      '<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">$urls</OpenSearchDescription>';
  const atom = 'application/atom+xml;profile=opds-catalog;kind=acquisition';

  test('樣板基準為描述文件網址', () {
    final t = parseOpenSearchDescription(
        doc('<Url type="$atom" template="search?q={searchTerms}"/>'), osdUri);
    expect(t, OpdsSearchTemplate('search?q={searchTerms}', osdUri));
  });

  test('接受帶命名空間前綴的元素', () {
    const xml = '<os:OpenSearchDescription xmlns:os="http://a9.com/-/spec/opensearch/1.1/">'
        '<os:Url type="application/atom+xml" template="/s?q={searchTerms}"/>'
        '</os:OpenSearchDescription>';
    expect(parseOpenSearchDescription(xml, osdUri).template, '/s?q={searchTerms}');
  });

  test('略過 text/html、POST、不可用樣板，取第一個可用的', () {
    final t = parseOpenSearchDescription(
        doc('<Url type="text/html" template="/html?q={searchTerms}"/>'
            '<Url type="$atom" method="POST" template="/post?q={searchTerms}"/>'
            '<Url type="$atom" template="/key?q={searchTerms}&amp;k={apiKey}"/>'
            '<Url type="$atom" method="get" template="/ok?q={searchTerms}"/>'),
        osdUri);
    expect(t.template, '/ok?q={searchTerms}');
  });

  test('type 大小寫不拘，method 空白視為 GET，template 去前後空白', () {
    final t = parseOpenSearchDescription(
        doc('<Url type="Application/Atom+XML" method=" " template="  /s?q={searchTerms}  "/>'),
        osdUri);
    expect(t.template, '/s?q={searchTerms}');
  });

  test('沒有可用 Url 丟例外', () {
    expect(() => parseOpenSearchDescription(doc(''), osdUri), throwsException);
  });

  test('非良構 XML 丟例外', () {
    expect(() => parseOpenSearchDescription('<OpenSearchDescription>', osdUri), throwsException);
  });
}
```

- [ ] **Step 3：跑測試確認失敗**　`flutter test test/remote/opds_feed_parser_test.dart test/remote/opensearch_description_parser_test.dart`

- [ ] **Step 4：實作**

解析器：在既有 feed 層 `<link>` 迴圈處理 `rel == 'search'`；`href.trim()` 為空直接略過（`Uri.resolve('')` 不丟例外，會回傳 feed 自身）。`type` 轉小寫後：含 `application/opensearchdescription+xml` → 第一個可解析者寫入 `searchDescriptionUrl`（`_resolve` 的 `FormatException` 就地接住並略過）；含 `application/atom+xml` 或為空 → `href.trim()` 通過 `isUsable` 才寫入第一個 `searchTemplate`（基準 `feedUri`，不呼叫 `_resolve`）。同步改寫類別註解第 8-12 行：`searchTemplate` 是「`OpdsFeed` 不含相對路徑」的例外。

描述文件：`findElements('Url', namespace: '*')`；條件為 `type` 轉小寫後含 `application/atom+xml`、`method?.trim()` 為 `null`／空字串／不分大小寫等於 `get`、`template.trim()` 可用（回傳的樣板存 trim 後的值）。找不到丟 `const FormatException(...)`。

- [ ] **Step 5：跑測試確認通過**，再跑 `flutter analyze`。
- [ ] **Step 6：提交**　`git add app/lib/remote app/test/remote && git commit -m "feat(remote): 解析 OPDS 搜尋宣告與 OpenSearch 描述文件"`

---

### Task 3：`OpdsClient.fetchSearchTemplate()`

**檔案：**
- 修改：`app/lib/remote/opds_client.dart`、`app/lib/remote/opds_http_client.dart`、`app/test/support/fake_opds_client.dart`
- 新增：`app/test/remote/opds_http_client_test.dart`

**介面：**
- 取用：`parseOpenSearchDescription()`。
- 產出：
```dart
Future<OpdsSearchTemplate> fetchSearchTemplate(
  RemoteServerProfile server, {String? password, required String descriptionUrl});
```
`FakeOpdsClient` 新增：建構參數 `Map<String, OpdsSearchTemplate> searchTemplates = const {}`（key 為描述文件網址）；欄位 `Object? searchTemplateError`、`Completer<void>? searchTemplatePendingCompleter`、`final List<String> fetchSearchTemplateCalls`。順序：記錄呼叫 → 把 completer 取到區域變數後等待（比照 `downloadBook`，測試中途換掉欄位不影響進行中的呼叫）→ 丟 error → 回傳對應值，沒有則丟 `StateError`。

- [ ] **Step 1：寫失敗測試**

```dart
import 'dart:convert';
import 'dart:io';

import 'package:elinkbook/remote/opds_http_client.dart';
import 'package:elinkbook/remote/opds_types.dart';
import 'package:elinkbook/remote/remote_server_profile.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  final server = RemoteServerProfile(
    id: 's1',
    name: 'NAS',
    baseUrl: 'http://nas/opds',
    type: RemoteServerType.opds,
    username: 'admin',
    allowInsecure: false,
    createdAt: DateTime.fromMillisecondsSinceEpoch(1000),
  );
  const fallback = OpdsFallbackTitles(unknownBook: '', unnamedCategory: '');

  Future<T> withServer<T>(
    Future<T> Function() body,
    Future<http.Response> Function(http.Request) handler,
  ) => http.runWithClient(body, () => MockClient(handler));

  // 刻意不帶 charset，驗證解碼不退回 Latin-1
  http.Response xml(String body) => http.Response.bytes(utf8.encode(body), 200,
      headers: {'content-type': 'application/atom+xml'});

  test('fetchFeed 保留兩個搜尋欄位', () async {
    final feed = await withServer(
      () => OpdsHttpClient().fetchFeed(server, fallbackTitles: fallback),
      (_) async => xml('<feed xmlns="http://www.w3.org/2005/Atom"><title>t</title>'
          '<link rel="search" type="application/atom+xml" href="/s?q={searchTerms}"/>'
          '<link rel="search" type="application/opensearchdescription+xml" href="/osd"/>'
          '</feed>'),
    );
    expect(feed.searchTemplate?.template, '/s?q={searchTerms}');
    expect(feed.searchDescriptionUrl, 'http://nas/osd');
  });

  group('fetchSearchTemplate', () {
    Future<OpdsSearchTemplate> call(
      Future<http.Response> Function(http.Request) handler, {
      String url = 'http://nas/osd',
    }) => withServer(
        () => OpdsHttpClient()
            .fetchSearchTemplate(server, password: 'pw', descriptionUrl: url),
        handler);

    test('成功並帶 Basic Auth；無 charset 的中文內容正確解碼', () async {
      late http.Request sent;
      final t = await call((request) async {
        sent = request;
        return xml('<OpenSearchDescription><Url type="application/atom+xml" '
            'template="/搜尋?q={searchTerms}"/></OpenSearchDescription>');
      });
      expect(t.template, '/搜尋?q={searchTerms}');
      expect(t.baseUri, Uri.parse('http://nas/osd'));
      expect(sent.headers['Authorization'], 'Basic ${base64Encode(utf8.encode('admin:pw'))}');
    });

    test('HTTP 錯誤丟 HttpException', () async {
      await expectLater(
          call((_) async => http.Response('', 404)), throwsA(isA<HttpException>()));
    });

    test('非 http/https 網址不發請求', () async {
      var requests = 0;
      await expectLater(
        call((_) async {
          requests++;
          return http.Response('', 200);
        }, url: 'file:///etc/osd'),
        throwsFormatException,
      );
      expect(requests, 0);
    });
  });
}
```

- [ ] **Step 2：跑測試確認失敗**　`flutter test test/remote/opds_http_client_test.dart`
- [ ] **Step 3：實作**

抽象介面加方法與中文文件註解（失敗或無可用樣板時丟例外）；同時改寫 `opds_client.dart` 第 60-61 行 `fetchFeed` 註解「所有 URL 皆保證為絕對路徑」，註明 `searchTemplate` 例外。`OpdsHttpClient`：先檢查 scheme；比照 `fetchFeed` 用 `createOpdsHttpClient`＋`buildOpdsAuthHeaders`＋`_timeout`，用畢 `close()`；以 `utf8.decode(response.bodyBytes, allowMalformed: true)` 交給解析函式。`fetchFeed()` 重建 `OpdsFeed` 處（約 71-77 行）補兩個欄位。同時更新 `FakeOpdsClient`。

- [ ] **Step 4：跑測試確認通過**　`flutter test test/remote/opds_http_client_test.dart test/screens/remote_catalog_screen_test.dart`，再跑 `flutter analyze`。
- [ ] **Step 5：提交**　`git add app/lib/remote app/test && git commit -m "feat(remote): OpdsClient 支援抓取 OpenSearch 描述文件"`

---

### Task 4：搜尋鈕、輸入框與結果頁（直接樣板路徑）

**檔案：**
- 新增：`app/lib/screens/remote_search_dialog.dart`
- 修改：`app/lib/screens/remote_catalog_screen.dart`、四份 arb、`app/test/screens/remote_catalog_screen_test.dart`

**介面：**
- 取用：`OpdsFeed.searchTemplate`、`OpdsSearchTemplate.expand()`。
- 產出：`RemoteCatalogScreen` 新增 `final String? searchQuery;`（非 `null` 代表搜尋結果頁）；`RemoteSearchDialog.show(BuildContext context, {String initialQuery = ''}) → Future<String?>`，回傳 trim 後非空字串，取消回傳 `null`。
- Key：`remote_catalog_search_button`、`remote_search_field`、`remote_search_cancel`、`remote_search_submit`、`remote_catalog_search_empty_text`。

**字串**（zh_TW 為樣板，附 `@` description；`app_zh.arb` 同 zh_TW）：

| key | zh_TW | zh_CN | en |
|---|---|---|---|
| `remoteCatalogSearchAction` | 搜尋 | 搜索 | Search |
| `remoteCatalogSearchDialogTitle` | 搜尋遠端書庫 | 搜索远端书库 | Search Remote Library |
| `remoteCatalogSearchFieldHint` | 輸入關鍵字 | 输入关键字 | Enter keywords |
| `remoteCatalogSearchFailedMessage` | 無法使用搜尋，請檢查網路連線或站點設定 | 无法使用搜索，请检查网络连接或站点设置 | Search is unavailable. Check your network connection or site settings. |
| `remoteCatalogSearchEmptyMessage`（`{query}`: String） | 找不到符合「{query}」的書籍 | 找不到符合「{query}」的书籍 | No books match \"{query}\" |

- [ ] **Step 1：寫失敗測試**

`pumpScreen` 增加參數 `bool isEinkMode = false`、`String? searchQuery` 並傳給畫面。新增：

```dart
group('搜尋', () {
  final template = OpdsSearchTemplate('/opds/search?q={searchTerms}', Uri.parse(server.baseUrl));
  const resultUrl = 'http://192.168.1.100:8080/opds/search?q=%E7%B4%85%E6%A8%93';
  final searchButton = find.byKey(const Key('remote_catalog_search_button'));
  final field = find.byKey(const Key('remote_search_field'));
  final submit = find.byKey(const Key('remote_search_submit'));
  final emptyText = find.byKey(const Key('remote_catalog_search_empty_text'));

  FakeOpdsClient client([OpdsFeed? result]) => FakeOpdsClient(feeds: {
        server.baseUrl: OpdsFeed(title: '根', searchTemplate: template),
        if (result != null) resultUrl: result,
      });

  Future<void> search(WidgetTester tester, String text) async {
    await tester.tap(searchButton);
    await tester.pumpAndSettle();
    await tester.enterText(field, text);
    await tester.tap(submit);
    await tester.pumpAndSettle();
  }

  testWidgets('feed 未宣告搜尋時沒有搜尋鈕', (tester) async {
    await pumpScreen(tester,
        opdsClient: FakeOpdsClient(feeds: {server.baseUrl: const OpdsFeed(title: '根')}));
    expect(searchButton, findsNothing);
  });

  testWidgets('送出前不發請求；送出後以 trim 過的關鍵字開結果頁', (tester) async {
    final opds = client(const OpdsFeed(title: 'r', entries: [entry1]));
    await pumpScreen(tester, opdsClient: opds);
    await tester.tap(searchButton);
    await tester.pumpAndSettle();
    await tester.enterText(field, '  紅樓  ');
    expect(opds.fetchFeedCalls, [null]);
    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(opds.fetchFeedCalls, [null, resultUrl]);
    expect(find.widgetWithText(AppBar, '紅樓'), findsOneWidget);
    expect(find.text('紅樓夢'), findsOneWidget);
    expect(emptyText, findsNothing);
  });

  testWidgets('軟鍵盤搜尋鍵送出效果相同', (tester) async {
    final opds = client(const OpdsFeed(title: 'r'));
    await pumpScreen(tester, opdsClient: opds);
    await tester.tap(searchButton);
    await tester.pumpAndSettle();
    await tester.enterText(field, '紅樓');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(opds.fetchFeedCalls, [null, resultUrl]);
  });

  testWidgets('只有空白時不送出，輸入框保留', (tester) async {
    final opds = client();
    await pumpScreen(tester, opdsClient: opds);
    await search(tester, '   ');
    expect(field, findsOneWidget);
    expect(opds.fetchFeedCalls, [null]);
  });

  testWidgets('結果頁仍宣告搜尋時，輸入框預填目前關鍵字', (tester) async {
    await pumpScreen(tester,
        opdsClient: client(OpdsFeed(title: 'r', searchTemplate: template)));
    await search(tester, '紅樓');
    await tester.tap(searchButton);
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(field).controller!.text, '紅樓');
  });

  testWidgets('結果為空時顯示提示', (tester) async {
    await pumpScreen(tester, opdsClient: client(const OpdsFeed(title: 'r')));
    await search(tester, '紅樓');
    expect(find.text('找不到符合「紅樓」的書籍'), findsOneWidget);
  });

  testWidgets('結果只有導覽連結時不提示；下鑽後視為一般目錄', (tester) async {
    const navUrl = 'http://192.168.1.100:8080/opds/by-author';
    final opds = FakeOpdsClient(feeds: {
      server.baseUrl: OpdsFeed(title: '根', searchTemplate: template),
      resultUrl: const OpdsFeed(title: 'r', navigationLinks: [
        OpdsNavigationLink(title: '作者', href: navUrl),
      ]),
      navUrl: const OpdsFeed(title: '作者'),
    });
    await pumpScreen(tester, opdsClient: opds);
    await search(tester, '紅樓');
    expect(emptyText, findsNothing);
    await tester.tap(find.text('作者'));
    await tester.pumpAndSettle();
    expect(emptyText, findsNothing);
  });

  testWidgets('一般目錄為空時不顯示搜尋提示', (tester) async {
    await pumpScreen(tester, opdsClient: client());
    expect(emptyText, findsNothing);
  });

  testWidgets('結果頁載入失敗顯示錯誤文字，返回後原目錄完好', (tester) async {
    await pumpScreen(tester, opdsClient: client());  // 未設定 resultUrl → 丟例外
    await search(tester, '紅樓');
    expect(find.byKey(const Key('remote_catalog_error_text')), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(searchButton, findsOneWidget);
  });

  testWidgets('樣板展開後不是 http/https 時顯示 SnackBar 且不開新頁', (tester) async {
    final opds = FakeOpdsClient(feeds: {
      server.baseUrl: OpdsFeed(
        title: '根',
        searchTemplate: OpdsSearchTemplate('ftp://x/s?q={searchTerms}', Uri.parse(server.baseUrl)),
      ),
    });
    await pumpScreen(tester, opdsClient: opds);
    await search(tester, '紅樓');
    expect(find.text('無法使用搜尋，請檢查網路連線或站點設定'), findsOneWidget);
    expect(opds.fetchFeedCalls, [null]);
  });
});
```

- [ ] **Step 2：跑測試確認失敗**　`flutter test test/screens/remote_catalog_screen_test.dart`
- [ ] **Step 3：加字串並產生**　改四份 arb 後 `flutter gen-l10n`。
- [ ] **Step 4：實作 `RemoteSearchDialog`**

必須是 `StatefulWidget` 自己持有並 `dispose` 輸入控制器（在外部 dispose 會在對話框退場動畫中用到已釋放的控制器）。`TextField` 設 `autofocus`、`textInputAction: TextInputAction.search`、`onSubmitted`；送出時 `trim()`，空字串什麼都不做。取消鈕文字用既有 `l10n.cancel`，送出鈕用 `l10n.remoteCatalogSearchAction`。

- [ ] **Step 5：接畫面**

`_load()` 把 `searchTemplate` 存進 state。AppBar 在下載鈕之前加搜尋鈕（`Icons.search`、tooltip 用 `remoteCatalogSearchAction`），僅在有樣板時顯示。按下（`_onSearchPressed()`）：開對話框（預填 `widget.searchQuery ?? ''`）→ 交給 `_openSearchResults(template, keyword)`：`expand()`（接住 `FormatException` → `SnackBar` 顯示 `remoteCatalogSearchFailedMessage`）→ push 新畫面，`feedUrl` 為展開網址、`searchQuery` 為關鍵字、不傳 `title`，其餘參數比照 `_openSubsection`（下鑽**不**帶 `searchQuery`）。AppBar 標題改為 `widget.title ?? widget.searchQuery ?? widget.server.name`。空結果：`searchQuery != null` 且 `_entries`、`_navigationLinks` 皆空時，在 `_buildContent()` 的清單內顯示提示，分頁控制保留。

- [ ] **Step 6：驗證**　測試通過；`flutter analyze`；`node tool/check_l10n_hardcoded_strings.js`；`flutter test test/l10n/arb_consistency_test.dart`。
- [ ] **Step 7：提交**　`git add app/lib app/test && git commit -m "feat(remote): 遠端書庫搜尋鈕、輸入框與結果頁"`

---

### Task 5：描述文件路徑、過期回應與分頁

**檔案：**
- 修改：`app/lib/screens/remote_catalog_screen.dart`、`app/test/screens/remote_catalog_screen_test.dart`

**介面：**
- 取用：`OpdsFeed.searchDescriptionUrl`、`OpdsClient.fetchSearchTemplate()`、Task 3 的 fake 欄位、Task 4 的對話框流程。
- 產出：Key `remote_catalog_search_progress`。

- [ ] **Step 1：寫失敗測試**（放進 Task 4 的 `group('搜尋')`）

```dart
const osdUrl = 'http://192.168.1.100:8080/opds/osd';
const osdFeed = OpdsFeed(title: '根', searchDescriptionUrl: osdUrl, entries: [entry1]);
final progress = find.byKey(const Key('remote_catalog_search_progress'));

FakeOpdsClient osdClient([OpdsFeed root = osdFeed]) => FakeOpdsClient(
      feeds: {server.baseUrl: root, resultUrl: const OpdsFeed(title: 'r')},
      searchTemplates: {osdUrl: template},
    );

testWidgets('按下才抓描述文件，之後走相同流程', (tester) async {
  final opds = osdClient();
  await pumpScreen(tester, opdsClient: opds);
  expect(opds.fetchSearchTemplateCalls, isEmpty);
  await search(tester, '紅樓');
  expect(opds.fetchSearchTemplateCalls, [osdUrl]);
  expect(opds.fetchFeedCalls, [null, resultUrl]);
});

testWidgets('直接樣板優先，不抓描述文件', (tester) async {
  final opds = osdClient(
      OpdsFeed(title: '根', searchTemplate: template, searchDescriptionUrl: osdUrl));
  await pumpScreen(tester, opdsClient: opds);
  await search(tester, '紅樓');
  expect(opds.fetchSearchTemplateCalls, isEmpty);
});

testWidgets('抓取失敗顯示 SnackBar，目錄內容保留且可再按', (tester) async {
  final opds = osdClient()..searchTemplateError = Exception('boom');
  await pumpScreen(tester, opdsClient: opds);
  await tester.tap(searchButton);
  await tester.pumpAndSettle();
  expect(find.text('無法使用搜尋，請檢查網路連線或站點設定'), findsOneWidget);
  expect(find.text('紅樓夢'), findsOneWidget);
  expect(field, findsNothing);
  expect(tester.widget<IconButton>(searchButton).onPressed, isNotNull);
});

testWidgets('抓取中停用按鈕、顯示指示，重複點擊只發一次', (tester) async {
  final completer = Completer<void>();
  final opds = osdClient()..searchTemplatePendingCompleter = completer;
  await pumpScreen(tester, opdsClient: opds);
  await tester.tap(searchButton);
  await tester.pump();
  expect(progress, findsOneWidget);
  await tester.tap(searchButton, warnIfMissed: false);
  await tester.pump();
  expect(opds.fetchSearchTemplateCalls, [osdUrl]);
  completer.complete();
  await tester.pumpAndSettle();
  expect(field, findsOneWidget);
});

testWidgets('E-Ink 抓取中只停用按鈕，不顯示轉圈', (tester) async {
  final completer = Completer<void>();
  final opds = osdClient()..searchTemplatePendingCompleter = completer;
  await pumpScreen(tester, opdsClient: opds, isEinkMode: true);
  await tester.tap(searchButton);
  await tester.pump();
  expect(progress, findsNothing);
  expect(tester.widget<IconButton>(searchButton).onPressed, isNull);
  completer.complete();
  await tester.pumpAndSettle();
});

testWidgets('取消輸入框後不發搜尋請求，按鈕可再按', (tester) async {
  final opds = osdClient();
  await pumpScreen(tester, opdsClient: opds);
  await tester.tap(searchButton);
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(const Key('remote_search_cancel')));
  await tester.pumpAndSettle();
  expect(opds.fetchFeedCalls, [null]);
  expect(tester.widget<IconButton>(searchButton).onPressed, isNotNull);
});

for (final fails in [false, true]) {
  testWidgets('抓取中下鑽到別頁後回應到達（失敗=$fails）：不彈框也不提示', (tester) async {
    const navUrl = 'http://192.168.1.100:8080/opds/by-author';
    final completer = Completer<void>();
    final opds = FakeOpdsClient(
      feeds: {
        server.baseUrl: const OpdsFeed(
          title: '根',
          searchDescriptionUrl: osdUrl,
          navigationLinks: [OpdsNavigationLink(title: '作者', href: navUrl)],
        ),
        navUrl: const OpdsFeed(title: '作者'),
      },
      searchTemplates: {osdUrl: template},
    )..searchTemplatePendingCompleter = completer;
    if (fails) opds.searchTemplateError = Exception('boom');
    await pumpScreen(tester, opdsClient: opds);
    await tester.tap(searchButton);
    await tester.pump();
    await tester.tap(find.text('作者'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    completer.complete();
    await tester.pumpAndSettle();
    expect(field, findsNothing);
    expect(find.byType(SnackBar), findsNothing);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(tester.widget<IconButton>(searchButton).onPressed, isNotNull);
  });
}

testWidgets('E-Ink 抓取中換頁：新頁立即可搜尋，舊回應不彈框也不干擾新請求', (tester) async {
  const page2 = 'http://192.168.1.100:8080/opds/p2';
  final oldRequest = Completer<void>();
  final newRequest = Completer<void>();
  final opds = FakeOpdsClient(
    feeds: {
      server.baseUrl: const OpdsFeed(title: '根', searchDescriptionUrl: osdUrl, nextUrl: page2),
      page2: const OpdsFeed(title: 'p2', searchDescriptionUrl: osdUrl),
    },
    searchTemplates: {osdUrl: template},
  )..searchTemplatePendingCompleter = oldRequest;
  VoidCallback? onPressed() => tester.widget<IconButton>(searchButton).onPressed;
  await pumpScreen(tester, opdsClient: opds, isEinkMode: true);
  await tester.tap(searchButton);
  await tester.pump();
  await tester.tap(find.byKey(const Key('remote_catalog_eink_next_page_button')));
  await tester.pumpAndSettle();
  expect(onPressed(), isNotNull); // 換頁後立即可按

  opds.searchTemplatePendingCompleter = newRequest;
  await tester.tap(searchButton);
  await tester.pump();
  oldRequest.complete();
  await tester.pumpAndSettle();
  expect(field, findsNothing);
  expect(onPressed(), isNull); // 舊回應不可解除新請求的停用狀態

  newRequest.complete();
  await tester.pumpAndSettle();
  expect(field, findsOneWidget);
  expect(opds.fetchSearchTemplateCalls, [osdUrl, osdUrl]);
});

for (final eink in [false, true]) {
  testWidgets('換頁後的搜尋宣告（E-Ink=$eink）', (tester) async {
    const page2 = 'http://192.168.1.100:8080/opds/p2';
    final opds = FakeOpdsClient(feeds: {
      server.baseUrl: OpdsFeed(title: '根', searchTemplate: template, nextUrl: page2),
      page2: const OpdsFeed(title: 'p2'),
    });
    await pumpScreen(tester, opdsClient: opds, isEinkMode: eink);
    await tester.tap(find.byKey(Key(eink
        ? 'remote_catalog_eink_next_page_button'
        : 'remote_catalog_load_more_button')));
    await tester.pumpAndSettle();
    // 累加分頁保留宣告；整頁替換以新頁為準
    expect(searchButton, eink ? findsNothing : findsOneWidget);
  });
}
```

檔案頂端已 `import 'dart:async';`，不必新增。

- [ ] **Step 2：跑測試確認失敗**　`flutter test test/screens/remote_catalog_screen_test.dart`
- [ ] **Step 3：實作**

- 新 state：`String? _searchDescriptionUrl`、`bool _fetchingSearch`、`int _pageGeneration`。
- 搜尋鈕顯示條件加上描述文件網址；抓取中 `onPressed: null`，非 E-Ink 時圖示換成 16×16 `CircularProgressIndicator`（帶上述 Key）。
- 按下流程：沒有直接樣板才 `fetchSearchTemplate()`。回應（成功或失敗）到達時，只有「`mounted`、`ModalRoute.of(context)?.isCurrent` 不為 `false`、`_pageGeneration` 未變」三者成立才繼續（開對話框或顯示 `SnackBar`），否則丟棄。`_fetchingSearch` 只在 `mounted && generation == _pageGeneration` 時復位（下鑽離頁仍要復位，返回後按鈕可用；舊頁遲到的回應不得復位新頁的狀態）。
- `_goToPage()`：**開始時** `_pageGeneration++` 並把 `_fetchingSearch` 設為 `false`（與 `_loadingMore = true` 同一個 `setState`）；成功後直接以新頁覆寫兩個搜尋欄位。
- `_loadMore()`：用 `??=` 只補原本沒有的宣告。
- `_load()`：兩欄一起指定。

- [ ] **Step 4：驗證**　測試通過；`flutter analyze`。
- [ ] **Step 5：提交**　`git add app/lib app/test && git commit -m "feat(remote): 搜尋支援 OpenSearch 描述文件並處理過期回應"`

---

### Task 6：文件、實機驗證與收尾

**檔案：**
- 修改：`docs/guides/opds-self-hosting.md`（第 131 行）、`docs/guides/opds-self-hosting.html`（約 935-936 行）、`docs/research/elinkbook-opds-client-contract.md`
- 新增：`docs/epics/epic-69-opds-search/issue-1-report.md`
- 修改：同目錄 `issues.md`、`epic.md`，以及 `docs/epics.md`

- [ ] **Step 1：更新指南**

md 該項改為：`- **搜尋**：較新版本的 elinkBook 支援向伺服器搜尋；進入站點後按右上角搜尋鈕輸入關鍵字，比對欄位由 OPDShelf 決定。資料夾分類仍適合用瀏覽方式找書。`
html 該 FAQ 的問題改為「4. 怎麼在 elinkBook 搜尋遠端書庫？」，答案同上意思，沿用既有標籤結構。兩處都不寫版本號。

- [ ] **Step 2：更新契約文件**

- 第 1.3 節欄位表加一列 `<feed>` 的 `<link rel="search">`（選用，詳見 1.6）。
- 第 1.4 節第 4 點「不解析」清單移除 OpenSearch。
- 新增第 1.6 節「搜尋宣告」，內容取自 `design.md`「樣板規則」（服務端視角：`type`、佔位符、必填參數、`GET`、解析基準、`%20` 編碼）。
- 第 3.1 節「三處請求行為完全一致」改為四處，加上描述文件請求（`fetchSearchTemplate`，帶 `buildOpdsAuthHeaders()`）；第 3.4 節「Feed、下載與縮圖三處皆共用此設定」同樣改為四處。
- 第 3.3 節逾時表加一列「抓取搜尋描述文件」：10 秒，涵蓋完整主體下載。
- 第 5 節檢查清單 B 加一項「搜尋（選用）」。
- 第 1.5 節留給 Issue 2，不動。

- [ ] **Step 3：全套驗證**

```bash
flutter analyze                              # No issues found!
flutter test                                 # 全數通過
node tool/check_l10n_hardcoded_strings.js
node tool/check_integration_keys.js
```
Windows 上若 `node` 指向沒有版本的 nvm，用 PowerShell 執行 `$env:PATH = "$env:PNPM_HOME;$env:PATH"` 改用 pnpm 內附的 Node。本機 `127.0.0.1` 連線偶爾會被重設，開本機伺服器的既有測試可能因此失敗；全套若有失敗，單獨重跑該檔確認，並如實記入報告。

- [ ] **Step 4：對真實 OPDShelf 實測**

依自架指南起一個 OPDShelf（需 Docker；放繁體中文檔名測試書）。
1. `flutter run -d windows`，新增站點，搜尋繁體中文關鍵字、含空白關鍵字、查無結果關鍵字各一次，並下載一本搜尋到的書。
2. `curl -i -u <帳號>:<密碼> http://<主機>:3000/opds/opensearch.xml`，記下 `Content-Type` 是否帶 `charset`（寫入報告），把回應內容原樣加成 `opensearch_description_parser_test.dart` 的一個案例（帳密與內網主機名換成假值），跑該測試。
環境沒有 Docker 或起不來時，**停下來告訴使用者**，不可標成通過。

- [ ] **Step 5：寫報告並更新狀態**

`issue-1-report.md` 記：各驗證指令結果、實測環境與步驟結果、未實測項目（Calibre、Calibre-Web、`allowInsecure` 分支、Android 實機等）。`issues.md` Issue 1 狀態改「完成（待 PR）」，`epic.md` 歷程補一條，`docs/epics.md` 備註改「Issue 1 已完成」。

- [ ] **Step 6：提交**　`git add docs app/test && git status --short`（確認無 `reviews/`）`&& git commit -m "docs(epic-69): 更新搜尋說明與契約並記錄 Issue 1 驗證"`
