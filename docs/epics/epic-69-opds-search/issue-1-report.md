# Epic 69 — Issue 1（遠端書庫搜尋）實作與驗證報告

- **日期**：2026-11-30
- **分支**：`feat/epic-69-opds-search`
- **依據**：`design.md`、`issues.md`（Issue 1）、`plans/plan-issue-1.md`

---

## 1. 自動化驗證結果

| 指令 | 結果 |
|---|---|
| `flutter analyze` | `No issues found!` |
| `node tool/check_l10n_hardcoded_strings.js` | PASS（掃描 345 檔、416 測試檔、58 integration 測試檔） |
| `node tool/check_integration_keys.js` | PASS（58 integration 測試檔所有 Key 皆有對應） |
| `flutter test`（完整套件） | **5464 passed, 2 skipped, 0 failed**（未出現 loopback reset 不穩定） |
| `flutter test test/remote/opensearch_description_parser_test.dart`（補入真實 OPDShelf 樣本後） | **7 passed, 0 failed** |

---

## 2. 真實 OPDShelf 站點實測結果

- **實測環境**：使用者提供之真實 HTTPS OPDShelf 實例（Basic Auth 保護；網址與帳密已匿名化，不記入版控）。
- **實測方式**：
  1. `curl -i` 直接查詢 `/opds/opensearch.xml` 與根目錄 `/`。
  2. 以真實 `OpdsHttpClient` 執行端對端測試（涵蓋根目錄解析、描述文件抓取、三種關鍵字搜尋與實際下載）。

### 實測項目與結果

1. **`/opds/opensearch.xml` 標頭與內容**：
   - 回應 `HTTP/1.1 200 OK`。
   - `Content-Type: application/opensearchdescription+xml;charset=utf-8`（**有帶 `charset=utf-8`**）。
   - 已將回應內容（主機名匿名化為 `https://opds.example.com`）納入 `app/test/remote/opensearch_description_parser_test.dart` 並通過驗證。
2. **根目錄 `fetchFeed`**：同時解析出直接樣板（`.../opds/search?q={searchTerms}`）與 OpenSearch 描述文件連結（`.../opds/opensearch.xml`）。
3. **`fetchSearchTemplate`**：向 `/opds/opensearch.xml` 請求並解析成功，結果與直接樣板一致。
4. **繁體中文關鍵字搜尋**（`"濟公"`）：成功回傳 5 筆書目。
5. **含空白關鍵字搜尋**（`"19 87"`，展開為 `%20`）：成功回傳 16 筆書目。
6. **查無結果關鍵字搜尋**（`"完全不存在的測試關鍵字XYZ999"`）：回傳 0 筆書目、0 筆導覽連結。
7. **搜尋結果下載**：以 `OpdsHttpClient.downloadBook()` 下載首筆搜尋結果（PDF），成功下載 2,501,222 bytes，驗證後已刪除暫存檔。

---

## 3. 未實測項目（誠實揭露）

- **Calibre 內建伺服器**（`?query={searchTerms}`／省略 `type` 樣板）：僅以單元測試驗證，尚未對真實實例實測。
- **Calibre-Web**（路徑段樣板 `/opds/search/{searchTerms}`／`/opds/osd`）：僅以單元測試驗證，尚未對真實實例實測。
- **`allowInsecure: true` 自簽憑證分支**：`http.runWithClient` 注入 `MockClient` 無法覆蓋此分支；本次 OPDShelf 實測站點為有效 HTTPS 憑證，未測自簽憑證。
- **Windows 桌面 GUI（`flutter run -d windows`）互動點擊與 Android／E-Ink 實機**：已由 Widget 測試覆蓋完整互動與 E-Ink 狀態，尚未在桌面／真機手動點按。
