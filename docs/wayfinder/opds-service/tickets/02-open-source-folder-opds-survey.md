---
title: 調研支援純資料夾 PDF 與 EPUB 的輕量開源 OPDS 1.2 伺服器
labels:
  - wayfinder:research
status: closed
assignee: research-agent-02
parent: ../map.md
blocked_by: []
---

# 調研支援純資料夾 PDF 與 EPUB 的輕量開源 OPDS 1.2 伺服器

## Question

從官方文件與專案原始碼調研可透過 Docker 部署、適合個人自架、主打「純資料夾直讀 PDF（同時能兼容 EPUB 更佳）」的現成開源 OPDS 1.2 伺服器，評估並比較：

- **主流自架書庫／漫畫伺服器**：Komga、Kavita、Stump、Ubooquity、Calibre-Web（確認是否仍硬性依賴 Calibre `metadata.db`）
- **輕量純資料夾 OPDS 1.2 工具**：例如 Go / Rust / Python / Node 生態中專門把目錄轉為 OPDS 1.2 Feed 的活躍開源專案

每個候選方案需查明以下事實：
1. 是否支援 **OPDS 1.2 Atom XML**（而非僅 OPDS 2.0）與 **HTTP Basic Auth**？
2. 是否能**原地直讀實體資料夾階層**（不複製／改寫原檔結構），並在 OPDS 導覽中直接按資料夾瀏覽？
3. 對 **PDF**（含自動產出 PDF 第一頁封面縮圖）與 **EPUB** 的支援度？
4. 官方 Docker 映像與**實際記憶體佔用**（是否滿足 < 256MB 偏好）？
5. 維護活躍度與已知限制／相容性地雷（例如下載 URL 無副檔名、重導向、認證機制特殊等）。


## Resolution

已完成 5 個主流書庫伺服器（Komga、Kavita、Stump、Ubooquity、Calibre-Web）與 3 個輕量純資料夾 OPDS 1.2 開源工具（`DanielPereod/opdshelf`、`dshein-alt/ropds`、`dubyte/dir2opds`）的官方來源調研與橫向比較：

- **主流伺服器無一同時滿足「開源＋純多層資料夾瀏覽＋Basic Auth＋<256 MB」**：Calibre-Web 硬綁 `metadata.db`、Kavita 明確不支援資料夾且改用 URL API Key、Ubooquity 為閉源 Java 重型方案、Komga 雖穩但 JVM 記憶體 >512 MB 且會將巢狀資料夾攤平為單層 Series；僅 **Stump**（Rust + PDFium）最接近，但仍處 `v0.x` 演進期且偏 Series 模型。
- **輕量純資料夾工具以 Rust 生態的 `ropds` 與 `opdshelf` 最貼合需求**：兩者皆具官方 Docker、記憶體遠低於 256 MB、支援 OPDS 1.2 + HTTP Basic Auth 與 Poppler (`pdftoppm`) PDF 縮圖；`ropds` 支援唯讀掛載書庫（需排程掃描），`opdshelf` 零資料庫即時反映但預設寫入 `.opdshelf/` 快取目錄。`dir2opds` 則缺內建 Basic Auth 與完整 PDF 縮圖。

完整比較表、各方案細節與官方引用來源見：[open-source-folder-opds-survey.md](../../../research/open-source-folder-opds-survey.md)。
