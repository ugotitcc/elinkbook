# `epic-69-opds-search` Issues

| Issue | 內容 | 依賴 | 狀態 | PR |
|---|---|---|---|---|
| 1 | 遠端書庫搜尋（含文件更新） | — | 完成（已合併） | #453 |
| 2 | （缺陷）E-Ink 往回換頁後「下一頁」失效 | — | 完成（已合併） | #454 |
| 3 | 分頁可見性：固定換頁區、已載入計數、依寬度決定欄數 | Issue 2 | ready-for-agent | — |

兩張沒有功能依賴，但都會改到 `opds_http_client.dart` 的 `fetchFeed()` 與 `remote_catalog_screen.dart` 的換頁邏輯，後做的一張須先同步前一張的變更。

## Issue 1：遠端書庫搜尋

Status: ready-for-agent

**範圍**（規則以 `design.md` 為準）：解析 feed 層 `rel="search"` 並帶入 `OpdsFeed`；`OpdsSearchTemplate`；描述文件解析；`OpdsClient.fetchSearchTemplate()` 與 `FakeOpdsClient`；`RemoteCatalogScreen` 搜尋鈕、輸入框、結果畫面、空結果提示、錯誤提示；l10n 四份 arb（引號用「」）；更新 `docs/guides/opds-self-hosting.md`、`docs/guides/opds-self-hosting.html`（「無搜尋功能」段落改為「較新版本支援搜尋」，不寫版本號）與 `docs/research/elinkbook-opds-client-contract.md`（第 50 行未實作功能清單，並補上搜尋宣告的服務端契約）。

建議計畫分兩階段：先做純 Dart 層（型別、解析、樣板、HTTP client），再接畫面、l10n 與文件。

**驗收與單元測試要求**：
- 解析器（`opds_feed_parser_test.dart`）：直接樣板、描述文件連結、兩者並存時直接樣板優先；無搜尋宣告；`text/html` 略過；省略 `type` 但含佔位符者接受（含既有第 263 行樣本）；`type` 大小寫不拘；無佔位符者不可用；第一個候選不可用時取下一個可用的；全部不可用時保留描述文件連結；`rel="search"` 仍不被當成導覽連結。
- 樣板代入：三種實際樣板（`?q=`、`?query=`、路徑段）；中文、空白（斷言為 `%20`）、`+`、`?`、`&`、`#`、`%`、`/`；`{searchTerms?}` 代入關鍵字；其他選填參數代空值；不認得的必填參數不可用；相對樣板分別以 feed 網址（含子路徑、無前導 `/`）與描述文件網址解析；非 `http`／`https` 拒絕。
- 描述文件解析：帶命名空間前綴；多個 `<Url>` 取第一個可用；`method="POST"` 略過；回應無 `charset` 且含中文時解碼正確；非良構 XML、沒有可用 `Url` 丟例外。
- HTTP client（新增 `app/test/remote/opds_http_client_test.dart`，以 `http.runWithClient` 注入 `MockClient`，不開本機 socket）：`fetchFeed()` 回傳值完整保留兩個搜尋欄位；`fetchSearchTemplate()` 成功、HTTP 錯誤、帶 Basic Auth 標頭。不安全憑證設定沿用 `createOpdsHttpClient`，此注入方式測不到該分支。
- `OpdsFeed` 的 `==`／`hashCode` 納入搜尋欄位。
- 畫面（`remote_catalog_screen_test.dart`）：未宣告時無搜尋鈕；送出前不發搜尋請求；trim 後空白不送出；結果頁標題與預填；空結果提示只在搜尋結果頁，且只有導覽連結時不顯示；描述文件失敗時目錄內容保留並顯示 `SnackBar`；抓取中重複點擊只發一次請求；抓取中離頁或換頁不彈輸入框；「載入更多」後搜尋鈕仍在；E-Ink 換頁後以新頁宣告為準。
- `node tool/check_l10n_hardcoded_strings.js` 通過；`flutter analyze` 乾淨。
- 對 OPDShelf 實例實測搜尋（含繁體中文關鍵字）。OPDShelf 兩種宣告都有，依優先序只會走直接樣板，另取其 `/opds/opensearch.xml` 的實際回應確認解析器能解析。未實測的伺服器須在回報中載明。

## Issue 2：（缺陷）E-Ink 往回換頁後「下一頁」失效

Status: ready-for-agent

**現象**（由程式碼推得，尚未在裝置上重現）：E-Ink 模式由第 2 頁按「上一頁」回到第 1 頁後，「下一頁」不能按。`OpdsHttpClient.fetchFeed()` 的分頁循環防護把已造訪過的 `nextUrl` 清為 `null`（`app/lib/remote/opds_http_client.dart:68-70`），第 2 頁網址此時已在 `_visitedFeedUrls`。

**範圍**：先以失敗測試重現，再依 `design.md`「分頁循環防護的位置」把防護移到 `RemoteCatalogScreen._loadMore()`。同步更新提到舊位置的註解（`opds_http_client.dart` 類別文件、`remote_catalog_screen.dart` 類別文件、`main.dart` 相關註解）與 `docs/research/elinkbook-opds-client-contract.md` 第 1.5 節（含第 56 行的已知邊界）。

**驗收與單元測試要求**：
- 重現測試須打到真正持有防護邏輯的 `OpdsHttpClient`：只用 `FakeOpdsClient` 的畫面測試重現不了。做法是 E-Ink 畫面測試注入真實 `OpdsHttpClient`，以 `http.runWithClient` 提供 `MockClient`；或在 `opds_http_client_test.dart` 斷言抓第 1 → 2 → 1 頁後 `nextUrl` 仍在。
- E-Ink 第 1 → 2 → 1 頁後「下一頁」仍可用。
- 一般模式「載入更多」：伺服器 `next` 指回首頁或已載入頁時視為分頁結束（搬移後的畫面測試）。
- `flutter analyze` 乾淨；只跑觸及的測試檔。

## Issue 3：分頁可見性

Status: ready-for-agent

**現象**（2026-12-02 在 WAVE 實機重現）：OPDShelf「All books by title」每頁 50 本，伺服器與解析都正常，但使用者回報「沒有分頁」「按載入更多不會載入新書」。原因在畫面：
- 換頁鈕放在 `ListView` 最底，排在 50 本封面之後。WAVE（1404 px 寬、300 dpi）一列 3 本，每格約 780 px 高，約 13,000 px，要連捲約 25 次才看到。
- 「載入更多」後新書接在下面，畫面位置不動、沒有任何提示。唯一看得到的變化是最後一列空格被填滿。

**範圍**（決策見 `design.md`「分頁可見性」）：
- 底端區釘在畫面底部，兩種模式都有。
- 清單頭部（跟著捲動）：一般模式顯示計數；E-Ink 模式顯示上一頁／下一頁與範圍。
- 計數：有 `totalResults` 顯示「已載入 50 / 752」，沒有顯示「已載入 50 本」；E-Ink 有 `startIndex` 與 `totalResults` 時顯示「51–100 / 752」，沒有就不顯示。
- `OpdsFeed` 加讀 `opensearch:totalResults`、`startIndex`、`itemsPerPage`。
- 欄數：目標格寬 180 dp，至少 3 欄；遠端書庫目錄與雲端瀏覽畫面共用同一個計算函式。
- 四語系 l10n 字串。

**不做**：不改分頁循環防護、不改換頁模式、不處理封面載入中先顯示破圖圖示。

**驗收與單元測試要求**：
- 解析器：有／沒有 `opensearch:*` 兩種 feed，欄位正確或為 `null`。
- 畫面：計數文字（有總數、無總數）；「載入更多」後計數更新且捲動位置不變；E-Ink 頭部與底端都有上一頁／下一頁，且狀態一致（載入中同時停用）；底端區不隨清單捲動。
- 欄數函式：手機直放 3 欄、WAVE 直放 4 欄、寬螢幕依 180 dp。
- 以 WAVE 實機確認：OPDShelf 搜尋「佛」（134 本）換頁、Calibre 搜尋「的」（每頁 30 本，無總數）。
- `flutter analyze` 乾淨；只跑觸及的測試檔；跑 `check_l10n_hardcoded_strings.js` 與 `check_integration_keys.js`。
