---
title: 釐清 elinkBook OPDS 1.2 客戶端完整相容性契約與邊界
labels:
  - wayfinder:research
status: closed
assignee: research-agent-01
parent: ../map.md
blocked_by: []
---

# 釐清 elinkBook OPDS 1.2 客戶端完整相容性契約與邊界

## Question

盤點 elinkBook 現有遠端書庫與 OPDS 實作（`app/lib/remote/` 及相關畫面與下載呼叫端），整理出服務端必須遵守的 OPDS 1.2 相容性契約與潛在地雷清單：

1. **XML 與 Feed 結構**：必要與選用欄位（`<feed>`、`<entry>`、`<id>`、`<title>`、`<author>`、`<updated>`）、導覽連結（根層級 vs. entry 層級 `rel="subsection"` / `kind=navigation`）與分頁連結（`next` / `prev` / `previous`）的實際解析規則。
2. **URL、編碼與格式判定**：相對路徑解析、含中文／空白／查詢參數的下載連結、副檔名優先／MIME 為輔對 PDF 與 EPUB 的判定條件。
3. **認證與傳輸邊界**：HTTP Basic Auth 在 feed 請求、書籍下載、封面縮圖抓取（`RemoteThumbnailCacheImpl`）以及 HTTP 301/302 重導向時的實際行為；10 秒逾時在大 PDF 檔下載時套用在連線階段還是整個串流。
4. **去重與快取鍵**：`remoteBookId` 的產生與持久去重規則，服務端 `<id>` 若不穩定會造成什麼後果。

產出一份精簡可查核的「elinkBook OPDS 1.2 服務端相容性檢查清單」。

## Resolution

已完成 elinkBook 現有 OPDS 1.2 客戶端（`app/lib/remote/`、`book_file_format.dart`、`RemoteCatalogScreen`、`DownloadQueueController`、`SqliteLibraryRepository` 與底層 `http 1.6.0`／`xml 6.6.1`／`dart:io` `HttpClient`）的原始碼盤點，完整契約與可查核清單已寫入 [elinkbook-opds-client-contract.md](../../../research/elinkbook-opds-client-contract.md)。

**核心發現摘要**：
1. **XML 與編碼**：`xml 6.6.1` `findElements()` 採無命名空間完全限定名比對，服務端必須用無前綴預設 Atom 命名空間；`http 1.6.0` `response.body` 在 `Content-Type` 缺 `charset` 時預設 `latin1`，**所有 Feed 回應標頭必須明示 `charset=utf-8`** 否則中文亂碼。
2. **格式與 URL**：`OpdsFeedParser` 以 `http://opds-spec.org/acquisition` 前綴（不可 `https://`）辨識下載連結，並對 `Uri.path`（去 query）採「副檔名優先、MIME 為輔」判定；MIME 退回採**區分大小寫且不剝除參數的精確比對**（PDF 須為 `application/pdf`、EPUB 須為 `application/epub+zip`）。`href` 未編碼的 `%` 會拋例外致整頁失敗、`#` 會截斷路徑。
3. **認證、重導向與逾時**：僅支援預先送出的 HTTP Basic Auth（Feed、下載、縮圖三處共用）；`dart:io` `HttpClient` 在**跨源重導向（含 `http`→`https`）會自動剝除 `Authorization`**。10 秒逾時在 Feed／縮圖涵蓋完整回應主體，但在 `downloadBook()` 僅涵蓋連線與回應標頭（TTFB），大 PDF 串流本身不受 10 秒限制。
4. **去重、縮圖快取與重新下載**：`remoteBookId`（`<id>` 優先）同時用於 UI 勾選、SQLite Layer 1 去重與下載佇列去重，不穩定會使前置去重失效、同頁重複會導致佇列靜默略過；縮圖快取鍵含 `<updated>`，不可每次動態給 `now()`；雲端紀錄 `redownloadBook()` 直接重打儲存的 `remoteDownloadUrl`，下載連結不可依賴短效過期權杖。
