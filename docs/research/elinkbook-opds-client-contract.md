# elinkBook OPDS 1.2 客戶端相容性契約與邊界調研

> **調研日期**：2026-11-28  
> **來源依據**：本專案 `app/lib/remote/`、`app/lib/library/`、`app/lib/screens/`、`app/lib/downloads/` 原始碼，以及實際鎖定依賴 `http 1.6.0`、`xml 6.6.1` 與 Dart SDK `dart:io`（`http_impl.dart`）。  
> **目標讀者**：實作或維運與 elinkBook 對接的 OPDS 1.2 服務端開發者。

---

## 1. XML、HTTP 編碼與 Feed 結構契約

### 1.1 命名空間與 XML 標籤（高風險地雷）

- **Atom 元素禁止使用 XML 命名空間前綴**：`OpdsFeedParser` 讀取 Atom 元素使用 `xml 6.6.1` 的 `findElements('link')`、`findElements('entry')`、`findElements('title')`、`findElements('author')`、`findElements('name')`、`findElements('id')`、`findElements('updated')`，**全部未傳入 `namespace` 參數**（`app/lib/remote/opds_feed_parser.dart:36, 43, 80-81, 157-163, 191, 197`）。
- 依 `xml 6.6.1`（`xml-6.6.1/lib/src/xml/extensions/find.dart:11-12`），不帶 `namespace` 時採**完全限定名稱（fully qualified name）**比對。服務端對 Atom 元素**必須**使用預設命名空間（`xmlns="http://www.w3.org/2005/Atom"`）搭配無前綴標籤（`<feed>`、`<entry>`、`<link>` 等）；若使用 `<atom:feed>` / `<atom:entry>`，解析結果將為空。
- **例外（OpenSearch 分頁中繼資料）**：`opensearch:totalResults` 與 `opensearch:startIndex` 改以命名空間網址 `http://a9.com/-/spec/opensearch/1.1/` 比對（`findElements(name, namespace: _openSearchNamespace)`，`opds_feed_parser.dart:24, 125-126, 142-148`），前綴不限（`opensearch:`、`os:` 等皆可）；Atom 元素維持上述無前綴規則。
- **XML 必須為良構（well-formed）**：任何語法錯誤（例如 URL 查詢參數中的 `&` 未跳脫為 `&amp;`）都會讓 `XmlDocument.parse()` 拋出例外，導致整頁顯示載入失敗（`app/lib/remote/opds_feed_parser.dart:33`、`app/lib/screens/remote_catalog_screen.dart:169-175`）。

### 1.2 HTTP `Content-Type` 與字元編碼（高風險地雷）

- `OpdsHttpClient.fetchFeed()` 直接將 `response.body` 傳給解析器（`app/lib/remote/opds_http_client.dart:52-56`）。
- 依 `http 1.6.0` 原始碼（`http-1.6.0/lib/src/response.dart:30, 76-85`、`utils.dart:31-44`），`response.body` 僅對 `application/json` 預設 UTF-8；**其餘所有 MIME（包含 `application/atom+xml`）若 `Content-Type` 未明確宣告 `charset=utf-8`，一律退回 `latin1` 解碼**，不會讀取 XML 宣告中的 `<?xml version="1.0" encoding="UTF-8"?>`。
- **服務端強制要求**：所有 OPDS Feed 回應標頭**必須**包含 `charset=utf-8`（例如 `Content-Type: application/atom+xml;profile=opds-catalog;kind=acquisition; charset=utf-8`），否則繁體中文書名、作者、分類名稱將全數變成 Latin-1 亂碼。

### 1.3 `<feed>` 與 `<entry>` 欄位解析規則

| 層級 | 元素／屬性 | 必要程度 | 實際解析與容錯行為 | 原始碼佐證 |
|---|---|---|---|---|
| `<feed>` | 根元素 | 必要 | 直接取 `document.rootElement`，不驗證元素名稱是否為 `feed` | `opds_feed_parser.dart:34` |
| `<feed>` | `<title>` | 建議 | 缺失或空白時退回 `feedUri.toString()` | `opds_feed_parser.dart:36, 196-201` |
| `<feed>` | `<link rel="next">` | 分頁選用 | 經 `Uri.resolve()` 轉為絕對 URL | `opds_feed_parser.dart:47` |
| `<feed>` | `<link rel="previous">` 或 `rel="prev"` | 分頁選用 | 兩者皆支援；供 E-Ink 模式「上一頁」使用 | `opds_feed_parser.dart:48`、`remote_catalog_screen.dart:540-631` |
| `<feed>` | `<link rel="subsection">` | 導覽選用 | 支援 Calibre 根目錄模式；標題取 `title` 屬性，缺則用本地化後備文字 | `opds_feed_parser.dart:51-57` |
| `<feed>` | `<link rel="search">` | 搜尋選用 | 支援直接樣板與 OpenSearch 描述文件（詳見第 1.6 節） | `opds_feed_parser.dart:58-75` |
| `<feed>` | `opensearch:totalResults`／`opensearch:startIndex` | 分頁選用 | 以命名空間網址 `http://a9.com/-/spec/opensearch/1.1/` 比對，不依賴前綴；`totalResults >= 0`、`startIndex >= 1`，其餘為 `null`；缺少時畫面只顯示「已載入 N 本」 | `opds_feed_parser.dart:24, 125-126, 142-148` |
| `<entry>` | `<id>` | **強烈必要** | 去重鍵 `remoteBookId` 第一來源（見第 4 節）；缺則退回 `<title>`，再缺則固定字串 `'未知書名'` | `opds_feed_parser.dart:21, 163` |
| `<entry>` | `<title>` | 強烈建議 | 缺或空白時退回本地化「未知書名」／「未命名分類」 | `opds_feed_parser.dart:119, 157-158` |
| `<entry>` | `<author><name>` | 選用 | 僅取**第一個** `<author>` 的第一個 `<name>`；其餘作者忽略，缺為 `null` | `opds_feed_parser.dart:159-160` |
| `<entry>` | `<updated>` | 建議（縮圖快取用） | 取原始字串（`.trim()`）作為縮圖快取版本鍵（見第 4.2 節） | `opds_feed_parser.dart:191`、`opds_types.dart:147-149` |
| `<entry>` | `<link rel="http://opds-spec.org/acquisition*">` | 書目必要 | 只要存在至少一個即視為**書目條目**；`length` 屬性以 `int.tryParse` 轉為 `sizeBytes` | `opds_feed_parser.dart:82-90, 172-184` |
| `<entry>` | `<link rel="http://opds-spec.org/image*">` | 選用 | 精確比對 `http://opds-spec.org/image` 或 `http://opds-spec.org/image/thumbnail`，取**第一個**命中者 | `opds_feed_parser.dart:165-170` |

> **縮圖順序細節**：因 `_firstWhereOrNull` 取文件中第一個符合的圖片連結（`opds_feed_parser.dart:165-169`），若服務端把原圖 `http://opds-spec.org/image` 排在縮圖 `http://opds-spec.org/image/thumbnail` 之前，elinkBook 在書目網格會下載原圖。建議把 `image/thumbnail` 排在前面。

### 1.4 導覽連結與書目分類規則

1. **同一 Feed 可混排導覽與書目**：`RemoteCatalogScreen` 上方顯示 `navigationLinks`（資料夾列），若有書目則加分隔線並以依可用寬度決定欄數（目標格寬 180 dp、至少 3 欄）的 `GridView` 顯示 `entries`（`app/lib/screens/remote_catalog_screen.dart:509-528`）。
2. **書目優先於導覽**：若單一 `<entry>` 同時含 acquisition link 與 subsection link，解析器會直接走 `_parseBookEntry()` 並 `continue`，忽略該 `<entry>` 內的導覽連結（`app/lib/remote/opds_feed_parser.dart:87-90`）。
3. **`<entry>` 層級導覽連結三階段判定**（無 acquisition link 時，見 `opds_feed_parser.dart:92-123`）：
   - 第一優先：`rel="subsection"`
   - 第二優先：`type` 屬性包含子字串 `kind=navigation`（相容 Calibre 無 `rel` 的分類條目）
   - 第三優先：第一個有 `href` 且 `rel`（缺省視為 `''`）不在黑名單 `{'self', 'alternate', 'search', 'http://opds-spec.org/image', 'http://opds-spec.org/image/thumbnail'}` 的 `<link>`。
   - **地雷**：若無 acquisition 的 `<entry>` 含有 `rel="start"`、`rel="up"`、`rel="http://opds-spec.org/crawlable"` 等其他 `rel` 且排在前面，沒有明確標記 `rel="subsection"` 或 `kind=navigation` 時會被第三階段誤選。
4. **未實作的 OPDS 1.2 功能**：客戶端**不解析** Facets（`rel="http://opds-spec.org/facet"`）、`<summary>`/`<content>`、`<category>`、`<dc:language>`。

### 1.5 分頁與循環防護

- 防護位於 `RemoteCatalogScreen._loadMore()`（`app/lib/screens/remote_catalog_screen.dart:81-83, 178-215`），已載入網址集合 `_loadedFeedUrls` 屬於單一畫面實例，初始含本畫面首頁網址。
- 「載入更多」模式下，若 `next` 指回首頁或已載入頁，視為分頁結束並隱藏按鈕（服務端最後一頁不應發出指回第一頁或本頁的 `rel="next"`）。
  - 例外：首頁的 `next` 指向自己時，按鈕仍會先顯示。使用者按下後，畫面不發請求，按鈕直接消失，書目不重複。
- E-Ink 離散換頁（`remote_catalog_screen.dart:224-265, 540-631`）為整頁替換，不套用防護；服務端提供標準 `rel="next"` 與 `rel="previous"`（或 `rel="prev"`）。
- **分頁區版面**：一般模式的底端區固定在畫面底部（不隨清單捲動），頭部已載入計數跟著清單捲動；E-Ink 模式在清單頭部（含可選的本頁範圍文字）與畫面底端各有一組上一頁／下一頁按鈕（`remote_catalog_screen.dart:540-655`）。

### 1.6 搜尋宣告（`rel="search"` 與 OpenSearch 1.1）

- **Feed 層 `<link rel="search">` 分類**（`type` 比對不分大小寫，`opds_feed_parser.dart:58-75`）：
  - `type` 含 `application/opensearchdescription+xml`：視為 OpenSearch 描述文件連結（取第一個可解析者，相對本頁 `feedUri` 轉絕對 URL）。
  - `type` 含 `application/atom+xml`，或省略 `type` 且 `href` 含 `{searchTerms}`／`{searchTerms?}`：視為直接樣板候選（取第一個可用樣板）。
  - 其他明確型別（如 `text/html`）或空白 `href` 一律略過。
  - 兩者並存時**直接樣板優先**；若直接樣板候選全部不可用，退回使用描述文件連結。
- **OpenSearch 描述文件解析**（`opensearch_description_parser.dart`）：
  - 按下搜尋時才發起請求（`OpdsHttpClient.fetchSearchTemplate`），不快取；回應以 `utf8.decode(response.bodyBytes, allowMalformed: true)` 解碼，避免未帶 `charset` 時退回 Latin-1。
  - 元素比對使用 `namespace: '*'`（支援無前綴 `<Url>` 與帶前綴 `<os:Url>`）。
  - 僅認 `type` 含 `application/atom+xml` 且 `method` 省略、空白或為 `GET`（不分大小寫）的 `<Url>`，取第一個可用樣板。
- **可用樣板與展開規則**（`OpdsSearchTemplate`，`opds_types.dart`）：
  - 樣板必須包含 `{searchTerms}` 或 `{searchTerms?}`（兩者皆代入關鍵字），且不可包含其他不帶 `?` 結尾的必填參數；其他帶 `?` 的選填參數（含命名空間前綴如 `{atom:author?}`）一律代入空字串。
  - 關鍵字一律以 RFC 3986 percent-encoding 編碼（`Uri.encodeComponent`，**空白編碼為 `%20`** 而非 `+`，相容路徑段樣板如 `/opds/search/{searchTerms}`）。
  - **先代入關鍵字，再以解析基準呼叫 `Uri.resolve()`**：直接樣板相對宣告它的 `feedUri`，描述文件內樣板相對描述文件 `descriptionUrl`。
  - 描述文件網址與展開後的搜尋網址僅放行 `http`／`https`。

---

## 2. URL、編碼與格式判定契約

### 2.1 相對路徑解析與 URL 字元編碼

- 所有 `href`（分頁、導覽、縮圖、下載）皆執行 `feedUri.resolve(href.trim()).toString()`（`app/lib/remote/opds_feed_parser.dart:216`）。
- **重導向基準陷阱**：傳入解析器的 `feedUri` 是**原始請求的 `url`**（`opds_http_client.dart:43, 52-56`），而非 HTTP 301/302 重導向後的最終 URL。若 `/opds` 重導向到 `/opds/v1/root`，相對路徑 `download/1.epub` 會被錯解為 `/download/1.epub`。**建議服務端一律輸出以 `/` 開頭的站點絕對路徑（如 `/opds/download/...`）或完整絕對 URL**。
- **中文、空白與特殊字元**：
  - Dart `Uri.resolve()` 會自動對 UTF-8 中文與空白進行 percent-encoding（例如空白→`%20`），但**不會**修補非法的裸 `%` 字元（例如檔名含 `100%.pdf` 未編碼為 `100%25.pdf`），直接呼叫 `base.resolve()` 會拋出 `FormatException` 且**未被 catch**，導致整個 Feed 解析失敗。
  - 未編碼的 `#` 會被當成 URL fragment，截斷 `#` 之後的所有路徑與副檔名（例如 `C#教學.pdf` 未編碼為 `C%23%E6%95%99%E5%AD%B8.pdf` 時，`Uri.path` 會變成 `C` 而無法辨識 `.pdf`）。
  - 服務端應對所有 `href` 的路徑段先行正確 percent-encode（RFC 3986），並對 XML 屬性值做跳脫（`&amp;`）。

### 2.2 Acquisition `rel` 與格式判定規則（副檔名優先、MIME 為輔）

1. **Acquisition `rel` 前綴**：必須以 **`http://opds-spec.org/acquisition`** 開頭（`opds_feed_parser.dart:84`），例如 `http://opds-spec.org/acquisition` 或 `http://opds-spec.org/acquisition/open-access`。**不可寫成 `https://opds-spec.org/acquisition`**。
2. **判定順序**：`OpdsFeedParser._detectFormat()` 先以 `Uri.tryParse(href)?.path ?? href` **剝除查詢字串與 fragment**，再交由 `detectBookFileFormatByNameAndMime(path, mimeType)`（`opds_feed_parser.dart:225-228`、`app/lib/library/book_file_format.dart:167-178`）：
   - **步驟一（副檔名優先）**：`lastPathComponentOfUri(path)` 先嘗試 `Uri.decodeFull`（失敗則用原字串），取最後一段 `/` 之後的字串轉小寫，比對 `.epub`、`.pdf`、`.txt`、`.azw3`、`.cbz`、`.md`（`book_file_format.dart:80-95, 146-152, 181-194`）。
     - 帶查詢字串的 URL（如 `/download/1.pdf?token=abc`）**可**正確判定為 PDF。
     - 副檔名只藏在查詢參數裡（如 `/download?file=1.pdf`）**不會**被步驟一辨識，會落入步驟二 MIME 判定。
   - **步驟二（MIME 退回——嚴格精確比對）**：僅在步驟一為 `null` 時執行 `format._mimeTypes.contains(mimeType)`（`book_file_format.dart:98-116, 173-177`）。此比對**區分大小寫、不去除 `;` 參數**：

| elinkBook 格式 | 副檔名（不分大小寫） | 接受的 MIME type（**須完全相符、全小寫、不可帶參數**） |
|---|---|---|
| EPUB | `.epub` | `application/epub+zip` |
| PDF | `.pdf` | `application/pdf` |
| TXT | `.txt` | `text/plain` |
| AZW3 | `.azw3` | `application/x-mobipocket-ebook`、`application/vnd.amazon.ebook` |
| CBZ | `.cbz` | `application/vnd.comicbook+zip`、`application/x-cbz` |
| MD | `.md` | `text/markdown` |

3. **無法判定的後果**：若兩步皆失敗，`OpdsAcquisition.format` 為 `null`；當一本書所有 acquisition 的 `format` 皆為 `null` 時，該書在目錄網格中**半透明置灰且無法點擊**（`remote_catalog_screen.dart:134, 657-664`）；多格式彈窗中 `format == null` 的項目亦置灰不可選（`app/lib/screens/format_selection_dialog.dart:34-44`）。
   - **PDF / EPUB 地雷**：若下載路徑無副檔名（如 `/books/42/download`），`<link>` 的 `type` 必須精確為 `application/pdf` 或 `application/epub+zip`；若寫成 `application/pdf; charset=binary` 或 `APPLICATION/PDF`，將判定失敗！

---

## 3. 認證、重導向、TLS 與逾時邊界

### 3.1 HTTP Basic Auth 行為

- **唯一支援的認證方式**：HTTP Basic Auth（預先送出 / preemptive），`buildOpdsAuthHeaders()` 只要 `server.username?.trim()` 非空，就會計算 `Authorization: Basic ${base64Encode(utf8.encode('$username:${password ?? ''}'))}`（`app/lib/remote/opds_client.dart:21-26`）。
- **四處請求行為完全一致**：
  1. **Feed 請求**（`OpdsHttpClient.fetchFeed`）：帶 `buildOpdsAuthHeaders()`（`opds_http_client.dart:47`）。
  2. **搜尋描述文件請求**（`OpdsHttpClient.fetchSearchTemplate`）：帶 `buildOpdsAuthHeaders()`（`opds_http_client.dart:75`）。
  3. **書籍下載**（`OpdsHttpClient.downloadBook`）：帶 `buildOpdsAuthHeaders()`（`opds_http_client.dart:102`）。
  4. **封面縮圖抓取**（`RemoteThumbnailCacheImpl` → `fetchThumbnailBytesOverHttp`）：由 `RemoteCatalogScreen._buildThumbnail()` 傳入 `buildOpdsAuthHeaders(widget.server, _password)`（`remote_catalog_screen.dart:705-711`、`app/lib/remote/remote_thumbnail_cache.dart:40-56`）。
- **不支援的認證機制**：不支援 Digest Auth、Bearer/OAuth、Cookie Session 登入，也不處理 `401 WWW-Authenticate` 挑戰重試（`RemoteDownloadJob.isAuthFailure` 恆為 `false`，`app/lib/remote/remote_download_job.dart:134`）。
- **匿名模式**：使用者未填帳號時**完全不送** `Authorization` header；若服務端允許匿名瀏覽但要求下載認證，客戶端無法在下載時另外提示登入。
- **站點類型無差異**：`RemoteServerType`（`opds` / `calibreServer` / `calibreWeb`）在 v1 無任何協定行為差異（`app/lib/remote/remote_server_profile.dart:2-6`）。

### 3.2 HTTP 301 / 302 重導向行為（含 Basic Auth 剝除規則）

- `http.Client`（底層 `IOClient` → `dart:io` `HttpClient`）預設 `followRedirects = true`、`maxRedirects = 5`（`http-1.6.0/lib/src/io_client.dart:109-111`）。
- 依 Dart SDK `dart:io` 原始碼（`dart-sdk/lib/_http/http_impl.dart:3067-3117`），重導向時會呼叫 `shouldCopyHeaderOnRedirect()`：
  - **同源重導向**（`scheme`、`host`、`port` 三者完全相同）：**保留** `Authorization` header。
  - **跨源重導向**（包含 `http://` → `https://`、不同子網域／主機、或不同 port）：**自動剝除** `Authorization`、`Cookie` 等敏感標頭！
- **實務影響**：
  - ✅ 若下載連結經 302 重導向至外部物件儲存（如 S3／R2／CDN 預簽章網址），`Authorization` 被自動剝除反而是安全且正確的（避免雲端儲存因同時收到 `Authorization` 與簽章參數而回 400）。
  - ❌ 若服務端將 `http://nas:8080/opds` 301/302 重導向至 `https://nas:8443/opds`（或另一台同樣需要 Basic Auth 的主機），重導向後的請求會因缺少 `Authorization` 而得到 `401 Unauthorized` 並失敗。
  - ❌ 僅接受 HTTP `200..299`（跟隨重導向後的最終狀態碼），其他狀態碼一律拋出 `HttpException`（`opds_http_client.dart:49-51, 77-82, 104-109`、`remote_thumbnail_cache.dart:49-51`）。

### 3.3 10 秒逾時套用範圍（大檔 PDF 下載關鍵）

| 操作 | 呼叫方式 | 10 秒逾時實際涵蓋範圍 | 原始碼佐證 |
|---|---|---|---|
| **抓取 Feed** (`fetchFeed`) | `client.get(...).timeout(10s)` | 連線 + 重導向 + 回應標頭 + **完整 XML 主體下載** | `opds_http_client.dart:19, 46-48` |
| **抓取搜尋描述文件** (`fetchSearchTemplate`) | `client.get(...).timeout(10s)` | 連線 + 重導向 + 回應標頭 + **完整描述文件主體下載** | `opds_http_client.dart:19, 74-76` |
| **抓取縮圖** (`fetchThumbnailBytesOverHttp`) | `client.get(...).timeout(10s)` | 連線 + 重導向 + 回應標頭 + **完整縮圖位元組下載** | `remote_thumbnail_cache.dart:48` |
| **下載書籍** (`downloadBook`) | `client.send(request).timeout(10s)`，隨後 `await for (chunk in streamedResponse.stream)` **無 `.timeout()`** | **僅涵蓋連線、重導向與收到回應標頭（TTFB）**；串流寫入磁碟階段**無逾時限制** | `opds_http_client.dart:19, 103, 126-134` |

- **服務端契約意義**：
  - 下載數百 MB 的大 PDF 檔**不會**在串流途中被 10 秒逾時切斷。
  - 但服務端**必須在 10 秒內送出 HTTP 回應標頭（TTFB < 10s）**——不可在送出標頭前同步執行耗時的轉檔、即時打包或冷啟動掃描。
  - 單頁 Feed 的筆數與 XML 體積須控制在 10 秒內能完整傳輸（建議每頁 20–50 筆）。
  - 進度條計算採 `streamedResponse.contentLength ?? acquisition.sizeBytes ?? 0`（`opds_http_client.dart:110`），且僅在 `total > 0` 時更新百分比（`app/lib/downloads/download_queue_controller.dart:192`）；建議服務端於下載回應提供 `Content-Length`，並在 `<link>` 附上 `length`。

### 3.4 TLS 憑證與連線測試

- `baseUrl` 表單僅檢查 scheme 為 `http` 或 `https`（`app/lib/screens/remote_server_form_screen.dart:119-122`）。
- 預設 `allowInsecure = false`（走系統 CA 憑證驗證）；使用者於站點設定開啟「允許不安全憑證」時，`createOpdsHttpClient()` 會在該單次 `HttpClient` 設定 `badCertificateCallback = (_, __, ___) => true`（`opds_client.dart:34-38`），Feed、搜尋描述文件、下載與縮圖四處皆共用此設定。
- `testConnection()` 直接對 `server.baseUrl` 呼叫 `fetchFeed()`，僅在 HTTP 2xx 且 XML 解析無例外時回傳 `true`（`opds_http_client.dart:21-34`）。

---

## 4. 去重鍵、縮圖快取鍵與重新下載契約

### 4.1 `remoteBookId` 產生與多層去重規則

- **產生規則**（`app/lib/remote/opds_feed_parser.dart:21, 161-163`）：
  ```dart
  final remoteBookId = _firstText(entry, 'id') ?? rawTitle ?? '未知書名';
  ```
- **`remoteBookId` 在系統中的四個關鍵用途**：
  1. **UI 多選與 Widget Key**：`_selectedRemoteBookIds` 與 tile key 皆以 `entry.remoteBookId` 為鍵（`remote_catalog_screen.dart:104, 358, 388, 657-681`）。
  2. **Layer 1 選檔前置持久去重**：點擊書目時，查詢 SQLite `books` 表 `WHERE remote_server_id = ? AND remote_book_id = ?`（複合索引 `idx_books_remote_lookup`，`remote_catalog_screen.dart:370-372`、`app/lib/library/sqlite_library_repository.dart:119-127, 1227-1236`）。命中則跳出重複確認對話框（使用者仍可選擇建立新副本）。
  3. **下載佇列去重**：`RemoteDownloadJob.id` 回傳 `entry.remoteBookId`（`app/lib/remote/remote_download_job.dart:48`），`DownloadQueueController.enqueueJobs()` 會直接略過 `_jobsById` 中已存在的相同 `id`（`download_queue_controller.dart:161`）。
  4. **入庫持久化**：下載並匯入時，`remote_server_id`、`remote_book_id`、`remote_download_url` 寫入 `books` 表（`remote_download_job.dart:93-99`、`app/lib/library/book_import_service_impl.dart:133-135, 989-991`）。
- **Layer 2 下載後去重與更新偵測**：檔案下載至暫存檔後，佇列會依序執行 `detectUpdate()`（更新版偵測）與 `computeFingerprint()` + `findByContentFingerprint()`（內容指紋精確比對，跨來源通用）（`download_queue_controller.dart:204-227`、`remote_download_job.dart:78-86, 137-152`）。

**服務端 `<id>` 不穩定或重複的具體後果**：

| 異常情境 | 實際後果 |
|---|---|
| `<id>` 每次請求或重建索引後改變（如隨機 UUID 或易變 rowid） | Layer 1 前置去重**靜默失效**：使用者在目錄勾選已下載過的書不會收到提示，浪費頻寬完整下載後才在 Layer 2 指紋比對被攔下。 |
| 同一頁 Feed 中兩筆 `<entry>` 有相同 `<id>`（或皆缺 `<id>` 且同名） | 點選一本會同時勾選兩本；按下下載後，`DownloadQueueController.enqueueJobs()` 會因 `job.id` 重複而**靜默略過第二本**，第二本永遠無法加入佇列。 |
| 同一本書有多格式（EPUB + PDF） | 應放在**同一個 `<entry>`** 的多個 acquisition `<link>`（觸發 `FormatSelectionDialog`）；若拆成兩個 `<entry>` 卻共用同一 `<id>`，將觸發上述同頁重複 `<id>` bug。 |

### 4.2 封面縮圖快取鍵與 `<updated>` 穩定性

- `RemoteThumbnailCacheImpl.fetch()` 的快取鍵為：`version == null ? url : '$url\n$version'`，其中 `version` 直接傳入 `entry.updated`（`app/lib/remote/remote_thumbnail_cache.dart:104, 114`、`remote_catalog_screen.dart:710`）；磁碟層以 `sha256(key)` 作為檔名存於 `getApplicationCacheDirectory()/remote_thumbnails/`（`app/lib/main.dart:382-385`）。
- **服務端契約**：
  - ❌ **不可**在每次請求時將 `<updated>` 設為當前時間（`now()`），否則縮圖快取命中率為 0%，每次滑動／重建都會重抓圖片並導致磁碟快取檔無限增生。
  - ✅ `<updated>` 應為該書目實際的最後修改時間（如檔案 mtime 或資料庫 `updated_at`）；當封面或書目更新時同步更新 `<updated>`，客戶端即會自動失效舊縮圖。

### 4.3 雲端紀錄重新下載（`remoteDownloadUrl` 長期有效性）

- 書本匯入時，`acquisition.href`（已轉為絕對 URL）會原封不動寫入 `books.remote_download_url`（`remote_download_job.dart:98`）。
- 當本機檔案被移除成為「僅雲端紀錄」（`isDownloaded == false`），使用者觸發「重新下載」時，`redownloadBook()` 會**直接對 `book.remoteDownloadUrl` 發起下載，不會重新抓取 OPDS Feed**（`app/lib/remote/remote_book_redownload.dart:34-35, 52, 67-73`）。
- **服務端契約**：下載連結 `href` **必須長期穩定有效**；不可內嵌短效過期權杖（如 10 分鐘失效的 `?token=...`），否則日後重新下載雲端紀錄書籍時將因權杖過期而失敗（建議以固定資源路徑搭配 HTTP Basic Auth 保護）。

---

## 5. elinkBook OPDS 1.2 服務端相容性檢查清單

服務端上線或撰寫整合測試時，可逐項核對以下必備條件：

### A. HTTP 標頭與傳輸
- [ ] **UTF-8 宣告**：所有 Feed 回應的 `Content-Type` 標頭皆明確包含 `charset=utf-8`（如 `application/atom+xml;profile=opds-catalog; charset=utf-8`）。
- [ ] **狀態碼**：成功回應皆為 `200..299`；`baseUrl` 根目錄可直接回傳 2xx 合法 Atom XML 以通過「測試連線」。
- [ ] **TTFB 與回應時間**：Feed 完整回應 < 10s、單張縮圖完整回應 < 10s、書籍下載**回應標頭（TTFB）** < 10s（大檔串流本身不受 10s 限制）。
- [ ] **檔案大小標頭**：下載回應提供 `Content-Length` 標頭，且 `<link>` 盡量提供整數 `length` 屬性以顯示下載進度條。
- [ ] **Basic Auth 與重導向**：認證採用 HTTP Basic Auth（接受預先送出的 `Authorization` header），且 Feed、搜尋描述文件、下載、縮圖四者認證策略一致；**避免**將需 Basic Auth 的請求跨源重導向（含 `http`→`https`、跨 host／port），以免 `Authorization` 被 `dart:io` 剝除。

### B. XML 與 Atom 結構
- [ ] **無前綴預設命名空間**：使用 `xmlns="http://www.w3.org/2005/Atom"` 與無前綴標籤（`<feed>`、`<entry>`、`<link>`、`<title>`、`<id>`、`<author><name>`、`<updated>`），不使用 `<atom:...>` 前綴。
- [ ] **良構 XML**：所有屬性值（特別是 URL 中的 `&`）皆正確跳脫為 `&amp;`。
- [ ] **導覽連結**：根層級分類用 `<link rel="subsection" href="..." title="..."/>`；條目層級分類的 `<entry>` 不含 acquisition link，且導覽 `<link>` 明確標記 `rel="subsection"` 或 `type="...;kind=navigation"`。
- [ ] **分頁連結**：提供 `rel="next"` 與 `rel="previous"`（或 `rel="prev"`）；最後一頁不輸出 `rel="next"`，且不指回已造訪頁。
- [ ] **搜尋（選用）**：於 `<feed>` 層提供 `<link rel="search">`（直接 Atom 樣板或 OpenSearch 描述文件）；樣板須含 `{searchTerms}`（或 `{searchTerms?}`）、無未定義必填參數、採 `GET`，且接受 `%20` 編碼的 UTF-8 關鍵字。

### C. URL、格式與縮圖
- [ ] **絕對／站點根路徑**：所有 `href` 使用以 `/` 開頭的站點絕對路徑或完整絕對 URL，且路徑段已完成 RFC 3986 percent-encoding（特別是 `%`、`#`、空白與中文）。
- [ ] **Acquisition `rel`**：嚴格以 `http://opds-spec.org/acquisition` 開頭（不可用 `https://`）。
- [ ] **格式可辨識**：下載連結 URL 路徑段結尾盡量帶標準副檔名（`.epub`/`.pdf`/`.txt`/`.azw3`/`.cbz`/`.md`）；若無副檔名，`<link type="...">` **必須**為全小寫、無參數的精確 MIME（PDF 為 `application/pdf`、EPUB 為 `application/epub+zip`）。
- [ ] **縮圖順序**：`rel="http://opds-spec.org/image/thumbnail"` 排在 `rel="http://opds-spec.org/image"` 之前。

### D. 識別碼與持久化穩定性
- [ ] **穩定且唯一的 `<id>`**：每本書的 `<entry><id>` 在該站點內唯一且跨請求／跨重啟永久穩定；同頁 Feed 不可有兩筆相同 `<id>`；同一本書的多格式收斂於同一個 `<entry>` 內的多個 acquisition `<link>`。
- [ ] **穩定的 `<updated>`**：反映書目／封面實際修改時間，不可於每次請求動態產生 `now()`。
- [ ] **長期有效的下載 URL**：acquisition `href` 不依賴短效過期查詢權杖，以確保 elinkBook「僅雲端紀錄」書籍日後重新下載（`redownloadBook`）可成功。
