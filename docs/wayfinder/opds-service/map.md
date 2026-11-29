---
title: 建置適用 elinkBook 的純資料夾 OPDS 1.2 服務
labels:
  - wayfinder:map
status: closed
---

# 建置適用 elinkBook 的純資料夾 OPDS 1.2 服務

## Destination

拍板最適合 elinkBook（個人／小家庭自架、Docker 優先、純資料夾直讀為主力 PDF 並可兼容 EPUB、與既有 Calibre EPUB 站點並存或整併、不改 App 端）的 OPDS 1.2 服務建置路線（現成開源選型 vs. 自寫輕量服務），確認無相容性地雷後交棒給部署指南或實作。

## Notes

- **領域**：elinkBook 遠端書庫（`Remote Library` / `Remote Library Site`，見 [CONTEXT.md](../../../CONTEXT.md)）。
- **已確認前提與偏好**：
  - 運行環境：Docker 優先（NAS / Linux 伺服器 / Docker Desktop）。
  - 網路與安全：服務本體保持單純（HTTP ＋ 可選 HTTP Basic Auth），對外 TLS 交由反向代理或 VPN（Tailscale / WireGuard / Caddy / Cloudflare Tunnel）處理。
  - 瀏覽體驗：因 elinkBook 目前未實作 OPDS 搜尋，**實體資料夾階層直讀**為必備底線，額外提供「最近新增」或 metadata 分類為加分項。
  - 格式與現況：現有已用 Calibre 主要提供 EPUB；自建服務希望主打**純資料夾 PDF**，若同時適用 EPUB（能並存或整併）更佳。
  - 資源門檻：偏好輕量（< 256MB 記憶體佳）。
  - 結束條件：純決策收斂（必要時針對關鍵候選方案加開實測驗證票）。
- **每次工作須載入的技能**：
  - `wayfinder:grilling` 票：`grilling` ＋ `domain-modeling`
  - `wayfinder:research` 票：`research`
- **子工單位置**：`docs/wayfinder/opds-service/tickets/`（依各票的 `status`、`assignee`、`blocked_by` 判斷 frontier）。

## Decisions so far

<!-- 一條對應一張已關閉工單：標題連結＋一句結論摘要，細節留在該工單 -->

- [釐清 elinkBook OPDS 1.2 客戶端完整相容性契約與邊界](./tickets/01-elinkbook-opds-client-contract.md)：服務端須輸出無前綴 Atom XML 且 `Content-Type` 明示 `charset=utf-8`（否則中文會退回 latin1 亂碼）、採預先送出的 HTTP Basic Auth 並避免跨源重導向、下載僅 TTFB 受 10 秒逾時限制（大 PDF 串流無逾時）、格式為副檔名優先／嚴格小寫無參數 MIME 為輔，且 `<id>` 須穩定唯一、下載 URL 須長期有效。
- [調研支援純資料夾 PDF 與 EPUB 的輕量開源 OPDS 1.2 伺服器](./tickets/02-open-source-folder-opds-survey.md)：主流書庫伺服器（Komga／Kavita／Stump／Ubooquity／Calibre-Web）無一同時滿足「開源＋原地多層資料夾瀏覽＋HTTP Basic Auth＋<256 MB RAM」；輕量純資料夾 OPDS 1.2 工具則以 Rust 生態的 `dshein-alt/ropds`（唯讀掛載＋SQLite 背景掃描）與 `DanielPereod/opdshelf`（零 DB 即時反映但寫入 `.opdshelf/`）最貼合，皆具官方 Docker、<50 MB 記憶體、OPDS 1.2 + Basic Auth 與 `pdftoppm` PDF 首頁縮圖。
- [拍板 OPDS 服務路線：現成開源選型 vs. 自寫輕量服務](./tickets/03-choose-self-host-vs-custom-build.md)：優先選用 `DanielPereod/opdshelf`（零 DB 即時反映、`< 50 MB` RAM、內建 Poppler PDF 縮圖），與既有 Calibre EPUB 採雙站點並存；暫不自寫，先實測驗證 elinkBook 15 項契約相容性（備案 `ropds`）。
- [以 Docker 實測 opdshelf 與 elinkBook OPDS 1.2 契約相容性](./tickets/04-verify-opdshelf-compatibility.md)：`opdshelf v2.0.0` 原始碼 15 項契約核驗與實跑對接 elinkBook `OpdsHttpClient` 端對端測試全數通過（含 `charset=utf-8`、無前綴 XML、Basic Auth、繁中／`#`／`%` 檔名編碼與下載、`DATA_DIR` 外移支援 `:ro` 唯讀）；僅 `/cover` 排在 `/thumb` 前屬非阻斷小差異，正式鎖定 `opdshelf`。
- [拍板 opdshelf 部署範本與自架指南範圍](./tickets/05-decide-deployment-guide-scope.md)：定案產出常駐指南 [docs/guides/opds-self-hosting.md](../../guides/opds-self-hosting.md)（涵蓋區網 HTTP、Tailscale、Caddy／Cloudflare Tunnel HTTPS 與雙站點並存設定），`/cover` 順序差異僅記於相容性說明；地圖目標全數完成並結案。

## Not yet specified

（無——所有決策皆已收斂並交棒至 [docs/guides/opds-self-hosting.md](../../guides/opds-self-hosting.md)。）

## Out of scope

- **修改 elinkBook App 端程式碼**：包含新增 OPDS `rel="search"` 搜尋、支援 OPDS 2.0 JSON、或修改遠端書庫 UI——本次嚴格以現有 OPDS 1.2 client 實作為契約；若調研發現 App 端缺漏，僅記錄供日後另開 Epic。
- **公開／多人共享書庫營運**：多使用者權限控管、公開註冊、流量限速或 DRM。
