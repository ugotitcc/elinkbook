# Epic 69 — 遠端書庫搜尋：Discovery

本 Epic 不另寫 `spec.md`，本檔的「樣板規則」與「介面約定」即為實作依據。

## 現況（2026-11-30 核實）

- `app/lib/remote/opds_feed_parser.dart` 只讀 feed 層的 `next`／`previous`／`subsection`；`rel="search"` 僅出現在導覽連結黑名單。
- `OpdsFeed` 沒有搜尋欄位，`RemoteCatalogScreen` 沒有搜尋入口。

## 各伺服器的搜尋宣告方式

查閱各專案原始碼與 OPDS 1.2 規格：

| 來源 | 直接樣板連結（Atom `rel="search"`） | OpenSearch 描述文件 | 查詢參數 |
|---|---|---|---|
| [OPDShelf](https://github.com/DanielPereod/opdshelf/blob/main/src/opds.rs) | `/opds/search?q={searchTerms}` | `/opds/opensearch.xml` | `q` |
| [Calibre 內建](https://github.com/kovidgoyal/calibre/blob/master/src/calibre/srv/opds.py) | `/opds/search?query={searchTerms}`（`type="application/atom+xml"`） | 讀到的範圍內沒有（檔尾未讀） | `query` |
| [Calibre-Web](https://github.com/janeczku/calibre-web/blob/master/cps/templates/feed.xml) | `/opds/search/{searchTerms}` | `/opds/osd` | 路徑段或 `query` |
| [OPDS 1.2 規格](https://specs.opds.io/opds-1.2) | 未定義 | 唯一規定的做法 | 由樣板決定 |

差異只在樣板長相，客戶端照樣板代入即可，不需認識各家參數名。以上尚未對真實伺服器實測。

## 流程

```
目錄頁（有可用直接樣板，或有描述文件連結，才顯示搜尋鈕）
   │ 按下
   ▼
有可用直接樣板？──是──► 輸入框 ──送出──► 代入關鍵字 ──► 新目錄畫面
   │否                     ▲                              ├ 標題顯示關鍵字
   ▼                       │                              ├ 分頁／多選／重複偵測沿用
抓描述文件（鈕停用）──成功─┘                              └ 無結果：顯示提示
   └──失敗──► SnackBar（目前目錄畫面保留）
```

## 決策紀錄

| 項目 | 決定 |
|---|---|
| 範圍 | 只做伺服器端單一關鍵字搜尋，搜整個站點；不做本頁過濾、不併入本機全文檢索、不做作者／書名分欄進階搜尋 |
| 協定 | 直接樣板優先，沒有可用的直接樣板時退回 OpenSearch 描述文件。只做直接樣板會讓只照規格實作的伺服器默默缺功能 |
| 描述文件抓取時機 | 按下搜尋時才抓，不拖慢目錄載入；不快取 |
| 入口 | 目前 feed 有宣告搜尋才顯示（未宣告則不顯示，不置灰），任何層級皆可；App 無法限定在目前資料夾 |
| 互動 | 按搜尋鈕跳出輸入框，送出才查詢；結果開新的目錄畫面，沿用分頁、多選下載、重複偵測 |
| 關鍵字 | 送出前 `trim()`；trim 後為空不送出。查詢、標題、預填都用 trim 後的值 |
| 結果頁標題 | 只顯示關鍵字本身，不加前綴 |
| 再次搜尋 | 結果頁若仍宣告搜尋可再搜，輸入框預填目前關鍵字 |
| 搜尋紀錄 | 不儲存、無建議清單 |
| 空結果 | 只在搜尋結果頁，且**書目與導覽連結都為空**時，提示「找不到符合「{關鍵字}」的書籍」。從結果頁下鑽進分類後視為一般目錄 |

## 樣板規則

### 可用樣板

樣板同時符合以下條件才算可用：

1. 含 `{searchTerms}` 或 `{searchTerms?}`（兩者都代入關鍵字，帶 `?` 的版本不可清成空字串）。
2. 除此之外沒有必填參數。其他帶 `?` 的參數（含 `{atom:author?}` 這類帶前綴者）代空字串；任何其他必填參數使樣板不可用。

有多個候選時取**第一個可用的**，不是第一個候選。

### Feed 層 `rel="search"` 的分類

`type` 比對不分大小寫：

| `type` | 視為 |
|---|---|
| 含 `application/opensearchdescription+xml` | 描述文件連結（取第一個） |
| 含 `application/atom+xml` | 直接樣板候選 |
| 省略，且 `href` 含 `{searchTerms}` 或 `{searchTerms?}` | 直接樣板候選 |
| 其他（如 `text/html`） | 略過 |

直接樣板候選全部不可用時，仍退回描述文件連結。

### 描述文件解析

- 元素以 `namespace: '*'` 比對（可能帶 `os:` 之類前綴）。
- `<Url>` 只認 `type` 含 `application/atom+xml`、且 `method` 省略或為 `GET` 者，套用上述可用樣板規則。
- 內容以 `utf8.decode(response.bodyBytes, allowMalformed: true)` 解碼：回應標頭沒帶 `charset` 時，`response.body` 會退回 Latin-1。
- 沒有任何可用 `<Url>` 視為失敗。

### 代入與解析

- 關鍵字用 `Uri.encodeComponent`（空白為 `%20`）。**不可**用 `Uri.encodeQueryComponent`：它把空白轉成 `+`，在路徑段樣板（Calibre-Web）裡是字面加號。
- **先代入關鍵字，再做 `Uri.resolve()`**，否則大括號會被編碼成 `%7B%7D`。
- 解析基準：直接樣板用**宣告它的那一頁 feed 網址**（下鑽或換頁後不等於 `server.baseUrl`）；描述文件內的樣板用**描述文件網址**。
- 描述文件網址與組好的搜尋網址只放行 `http`／`https`；`resolve()` 丟例外或 scheme 不符時顯示錯誤，不發請求。

## 介面約定

- 新值物件 `OpdsSearchTemplate(String template, Uri baseUri)`：`template` 保留原樣（含大括號）；負責代入關鍵字並回傳絕對網址。
- `OpdsFeed` 新增 `OpdsSearchTemplate? searchTemplate`（只放可用的直接樣板）與 `String? searchDescriptionUrl`（絕對網址）。兩者納入 `==`／`hashCode`。類別註解「所有 URL 皆為絕對路徑」需註明 `searchTemplate` 例外。
- `OpdsHttpClient.fetchFeed()` 目前逐欄重建 `OpdsFeed` 回傳（`opds_http_client.dart:71-77`），漏傳欄位會讓搜尋在實機靜默消失，而用假 client 的畫面測試仍會通過。
- `OpdsClient` 新增 `Future<OpdsSearchTemplate> fetchSearchTemplate(RemoteServerProfile server, {String? password, required String descriptionUrl})`，失敗或無可用樣板時丟例外。`OpdsHttpClient` 沿用 `createOpdsHttpClient`、`buildOpdsAuthHeaders` 與 10 秒逾時；`FakeOpdsClient` 提供假資料與錯誤注入。畫面層不直接發 HTTP。

## 畫面狀態

- 抓描述文件期間停用搜尋鈕，防止重複請求與重複彈窗。一般模式可顯示小型載入指示；E-Ink 模式只停用、不顯示轉圈動畫。
- E-Ink 整頁換頁進行中同樣停用搜尋鈕，避免用舊頁的搜尋宣告發出請求。
- 失敗用 `SnackBar` 提示，不動 `_loadError`，目前目錄內容保留。
- 回應到達時若畫面已卸載、已不是最上層路由（使用者下鑽到別頁），或 E-Ink 已換頁，丟棄結果、不彈輸入框。
- 「載入更多」累加分頁時保留既有搜尋宣告，不因後續頁沒重複宣告而清掉；E-Ink 整頁換頁則以新頁的宣告為準。

## 分頁循環防護的位置（Issue 2）

防護目的是避免「載入更多」重複累加同一頁。E-Ink 換頁是整頁替換、每次由使用者按鍵觸發，不需要防護。因此把已造訪集合從 `OpdsHttpClient` 移到 `RemoteCatalogScreen`，只在 `_loadMore()` 套用（集合含本畫面首頁網址）；`fetchFeed()` 回歸單純抓取一頁。

## 分頁可見性（Issue 3）

**事實**：OPDShelf（每頁 50 本，`next`／`previous`／`first`／`last` 與 `opensearch:totalResults`／`itemsPerPage`／`startIndex` 俱全）與 Calibre（每頁 30 本，用 `offset`，有 `next`／`previous`／`first`／`last`，沒有 `opensearch:*`）的分頁都正常，解析器也解對。問題只在畫面可見性。

**決策**：
- 底端區釘在畫面底部（兩種模式）；頭部跟著清單捲動。不採「頭尾都釘在畫面」，因為 E-Ink 螢幕不高，兩條常駐區太吃空間。
- 一般模式頭部只放計數，不放按鈕（只往後累加，沒有上一頁）。
- 「載入更多」後位置不動，只更新計數。不自動捲動，避免 E-Ink 整頁重繪與殘影。
- 沒有 `totalResults` 時只顯示「已載入 N 本」，不用 `rel="last"` 推估總數（Calibre 的 `offset` 不等於總數）。
- 欄數：目標格寬 180 dp、至少 3 欄（沿用書架橫放常數 `kLibraryLandscapeTargetCellWidth`）。書架直放固定 3 欄是刻意設計，不動；本次只改遠端書庫目錄與雲端瀏覽。

## 已知事項（不在本 Epic 範圍）

現行程式對 feed 內任何網址都帶 Basic Auth 標頭，包括指向其他主機的連結。搜尋樣板與描述文件沿用此行為，要處理須另行追蹤。
