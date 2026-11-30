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

## 下一步

認領 Issue 2，撰寫 `plans/plan-issue-2.md`。
