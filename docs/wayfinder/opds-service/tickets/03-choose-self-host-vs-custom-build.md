---
title: 拍板 OPDS 服務路線：現成開源選型 vs. 自寫輕量服務
labels:
  - wayfinder:grilling
status: closed
assignee: huthief
parent: ../map.md
blocked_by:
  - ./01-elinkbook-opds-client-contract.md
  - ./02-open-source-folder-opds-survey.md
---

# 拍板 OPDS 服務路線：現成開源選型 vs. 自寫輕量服務

## Question

綜合「[釐清 elinkBook OPDS 1.2 客戶端完整相容性契約與邊界](./01-elinkbook-opds-client-contract.md)」與「[調研支援純資料夾 PDF 與 EPUB 的輕量開源 OPDS 1.2 伺服器](./02-open-source-folder-opds-survey.md)」的調查結果，與使用者共同拍板：

1. **路線選擇**：採用哪一個現成開源 Docker 方案，或因現有方案在「純資料夾階層＋PDF 封面＋輕量 < 256MB＋OPDS 1.2 相容性」上有不可接受的取捨而改採自寫極簡服務？
2. **與既有 Calibre EPUB 站點的關係**：新 OPDS 服務專供純資料夾 PDF（與既有 Calibre 並存兩個遠端書庫站點），還是統一收斂 PDF + EPUB？
3. **後續交棒形態**：這張地圖的霧氣消散後，下一階段要產出什麼（官方自架部署指南文件、實機驗證票、或進入 SDD Epic 開發自寫服務）？

## Resolution

2026-11-29 與使用者完成拍板，決議如下：

1. **優先選用方案**：採用 **`DanielPereod/opdshelf`**（Rust 單一執行檔、零資料庫、檔案異動即時反映、官方 Docker 內建 Poppler 產出 PDF 首頁縮圖、`< 50 MB` RAM），暫不自寫 OPDS 服務；若實測發現無法繞過的 elinkBook 相容性地雷，再回退評估備案 **`dshein-alt/ropds`**。
2. **與既有 Calibre 站點的分工**：採**雙站點並存**——既有 Calibre 繼續專責 EPUB，`opdshelf` 專責純資料夾 PDF（善用 elinkBook 原生多「遠端書庫站點」能力，零遷移風險；且 `opdshelf` 本身亦相容 EPUB，日後可彈性擴充）。
3. **下一步**：加開實機相容性驗證工單 [以 Docker 實測 opdshelf 與 elinkBook OPDS 1.2 契約相容性](./04-verify-opdshelf-compatibility.md)，驗證通過後再推進 [拍板 opdshelf 部署範本與自架指南範圍](./05-decide-deployment-guide-scope.md)。
