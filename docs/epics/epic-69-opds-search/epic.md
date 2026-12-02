# `epic-69-opds-search` 遠端書庫搜尋

## 背景

`docs/guides/opds-self-hosting.md` 記載「elinkBook 目前尚未實作 OPDS `rel="search"`」，使用者只能靠資料夾分類找書。這是 `epic-30-calibre-remote-library` 刻意延後的項目（其 `design.md`：「各 OPDS 伺服器搜尋語意不一致，風險較高，不擋 v1」）。

## 目標

- 遠端書庫支援向伺服器搜尋（詞條見 `CONTEXT.md`「遠端書庫搜尋」）。
- 順手修正 E-Ink 模式往回換頁後「下一頁」失效的既有缺陷（搜尋結果多頁時一樣會遇到）。

## 歷程

- **2026-11-30 Discovery**：`/grill-with-docs` 兩輪問答完成，決策見 `design.md`，工單見 `issues.md`。不立 ADR（決定日後容易改）。
- **2026-11-30 文件審查修訂**：依審查報告（`reviews/review-epic-design-issues.md`）補齊樣板可用條件與編碼規則、解析基準與介面約定、描述文件抓取期間的畫面狀態、分頁循環防護的位置與對應測試層。本 Epic 不另寫 `spec.md`。
- **2026-11-30 Issue 1 完成**：完成 OPDS 直接樣板與 OpenSearch 描述文件搜尋、輸入對話框與結果頁、四語系 l10n、指南與契約更新，並以真實 OPDShelf 站點驗證搜尋與下載（見 `issue-1-report.md`）。
- **2026-11-30 Issue 1 合併**：PR #453 合併進 `main`（`374053f8`）。合併前沒有取得目前版本一次跑完的完整 `flutter test` 紀錄。分頁情境未在實機測試（見 `issue-1-report.md`）。
- **2026-12-01 Issue 2 完成（待 PR）**：將分頁循環防護從 `OpdsHttpClient._visitedFeedUrls` 移至 `RemoteCatalogScreen._loadMore()` 的 `_loadedFeedUrls`，同步更新註解與 `docs/research/elinkbook-opds-client-contract.md`。驗證：`flutter analyze` 通過（`No issues found!`）、`check_l10n_hardcoded_strings.js` 與 `check_integration_keys.js` 皆 PASS、完整測試套件分批互不重疊涵蓋全部 `test/` 目錄以 `--concurrency=4` 執行（`test/screens`＋根目錄 `1889 passed`、其餘 17 子目錄 `3524 passed, 1 skipped`、`test/support` `64 passed`，合計 **5477 passed, 1 skipped, 0 failed**；單次不拆批執行在本機受限於 16 分鐘／記憶體上限中止）。E-Ink 換頁未在實機測試（目前的 OPDShelf 測試站點沒有換頁鈕）。
- **2026-12-02 Issue 2 合併**：PR #454 合併進 `main`（`494241a4`）。審查報告 Critical 0、Important 0、Minor 4，無需修正；另依審查補了契約文件「首頁 `next` 指向自己」的精確描述。
- **2026-12-02 Issue 3 立項（分頁可見性）**：在 WAVE 實機重現使用者回報的「沒有分頁」。伺服器與解析都正常，原因是換頁鈕在 50 本封面之後、需捲約 13,000 px，且「載入更多」後沒有任何提示。決策見 `design.md`「分頁可見性」，工單見 `issues.md`。因此延後歸檔。
- **2026-12-02 Issue 3 完成（待 PR）**：解析 `opensearch:totalResults`／`startIndex`（命名空間 URI 比對、前綴不限）、抽出 `adaptiveGridColumns()` 讓遠端書庫目錄與雲端瀏覽依可用寬度決定欄數（目標格寬 180 dp、至少 3 欄）、`RemoteCatalogScreen` 換頁區拆為釘底固定區與隨清單捲動的頭部（一般模式計數、E-Ink 頭尾各一組上一頁／下一頁加範圍文字，皆採 `Wrap` 防止 360 dp 英文溢位）、補齊四語系 l10n 與 `arb_consistency_test` 白名單，並同步更新 `docs/research/elinkbook-opds-client-contract.md`。驗證：`flutter analyze` 通過（`No issues found!`）、`check_l10n_hardcoded_strings.js` 與 `check_integration_keys.js` 皆 PASS、完整測試套件分批互不重疊涵蓋全部 `test/` 目錄以 `--concurrency=4` 執行（`test/screens`＋根目錄 `1911 passed`、其餘 17 子目錄 `3530 passed, 1 skipped`、`test/support` `64 passed`，合計 **5505 passed, 1 skipped, 0 failed**）。實機確認：已建置 debug APK 並透過 `adb` 安裝至 WAVE（`TCE70P24B2202374`），7 項互動與伺服器情境（OPDShelf／Calibre 帳密與畫面目視確認）待使用者實機確認。

## 下一步

使用者完成 WAVE 實機 7 項確認後發 PR 合併 Issue 3；合併後歸檔 `epic-69-opds-search`。
