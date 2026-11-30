# `epic-69-opds-search` 遠端書庫搜尋

## 背景

`docs/guides/opds-self-hosting.md` 記載「elinkBook 目前尚未實作 OPDS `rel="search"`」，使用者只能靠資料夾分類找書。這是 `epic-30-calibre-remote-library` 刻意延後的項目（其 `design.md`：「各 OPDS 伺服器搜尋語意不一致，風險較高，不擋 v1」）。

## 目標

- 遠端書庫支援向伺服器搜尋（詞條見 `CONTEXT.md`「遠端書庫搜尋」）。
- 順手修正 E-Ink 模式往回換頁後「下一頁」失效的既有缺陷（搜尋結果多頁時一樣會遇到）。

## 歷程

- **2026-11-30 Discovery**：`/grill-with-docs` 兩輪問答完成，決策見 `design.md`，工單見 `issues.md`。不立 ADR（決定日後容易改）。
- **2026-11-30 文件審查修訂**：依審查報告（`reviews/review-epic-design-issues.md`）補齊樣板可用條件與編碼規則、解析基準與介面約定、描述文件抓取期間的畫面狀態、分頁循環防護的位置與對應測試層。本 Epic 不另寫 `spec.md`。

## 下一步

認領 Issue，撰寫 `plans/plan-issue-N.md`。
