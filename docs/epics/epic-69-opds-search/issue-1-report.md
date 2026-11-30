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

### 發 PR 前的再次確認（2026-11-30，`db445221`）

上表的完整套件結果早於 `db445221`。該 commit 改過畫面程式與測試。

| 指令 | 結果 |
|---|---|
| `flutter analyze` | `No issues found!` |
| 3 支確認腳本（l10n 字串、測試 locale、integration Key） | PASS |
| `flutter test`（完整套件） | **未跑完**：電腦記憶體不足，系統中止執行。中止時約 4657 通過、7 失敗 |
| `flutter test --concurrency=1`（6 個含失敗的檔案、`test/remote`、`remote_catalog_screen_test.dart`） | **633 passed, 0 failed** |

- 7 個失敗位於 `pdf_reader_view_{filters,selection,paginated}_test.dart`、`pdf_reader_view_test.dart`、`reader_screen_surface_test.dart`（各 1 個）與 `reader_screen_test.dart`（2 個）。
- 上述 7 個失敗在單獨執行時沒有重現。本分支未改這些測試檔與閱讀器程式。失敗原因未查明。
- 合併前仍需一次跑完的完整套件結果。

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
- **Windows 桌面 GUI（`flutter run -d windows`）互動點擊**：已由 Widget 測試覆蓋互動，尚未在桌面手動點按。
- **WAVE 實機上的分頁情境**：見第 4 節。

---

## 4. WAVE 實機測試（2026-11-30）

- **裝置**：WAVE（Android E-Ink 閱讀器）。
- **版本**：`feat/epic-69-opds-search`（`db445221`），1.2.0 (4) debug 版，以 `adb install -r` 覆蓋安裝。
- **書庫**：使用者的 OPDShelf 實例。
- **執行方式**：第 1～7 項由使用者手動操作並回報。第 8 項以裝置截圖確認。

| # | 項目 | 結果 |
|---|---|---|
| 1 | 遠端書庫顯示搜尋鈕 | 通過 |
| 2 | 只輸入空白後送出，不查詢 | 通過 |
| 3 | 搜尋「濟公」，標題顯示關鍵字 | 通過 |
| 4 | 搜尋含空白的「19 87」 | 通過 |
| 5 | 結果頁再次搜尋，輸入框預填關鍵字 | 通過 |
| 6 | 搜尋「XYZ999」，顯示查無結果提示 | 通過 |
| 7 | 下載搜尋到的書並開啟 | 通過 |
| 8 | 子分類顯示搜尋鈕 | 通過 |
| 8 | 換下一頁後搜尋鈕仍可用 | 未測：沒有換頁鈕 |
| 9 | E-Ink 換頁中停用搜尋鈕 | 未測：沒有換頁鈕 |

- 測試的子分類捲到最底沒有換頁鈕。App 只在 feed 回傳上一頁或下一頁網址時顯示換頁鈕。
- Issue 2（E-Ink 往回換頁後「下一頁」失效）因同一原因未能在實機重現。
