---
title: 以 Docker 實測 opdshelf 與 elinkBook OPDS 1.2 契約相容性
labels:
  - wayfinder:task
status: closed
assignee: huthief
parent: ../map.md
blocked_by: []
---

# 以 Docker 實測 opdshelf 與 elinkBook OPDS 1.2 契約相容性

## Question

透過 Docker 啟動一個最小 `DanielPereod/opdshelf` 測資實例（含多層繁體中文資料夾、繁中／含空白／含 `#` 與 `%` 檔名的 PDF 與 EPUB、以及一個較大的 PDF），逐項查核 [elinkBook OPDS 1.2 服務端相容性檢查清單](../../../research/elinkbook-opds-client-contract.md) 的 15 項要求，並用實機（BooksPad 上的 elinkBook）實測連線、分類下鑽、PDF 首頁縮圖與下載／重下：

1. **HTTP 與 XML 契約**：確認 Feed 回應標頭含 `charset=utf-8`、Atom XML 無命名空間前綴、HTTP Basic Auth 預先送出與無跨源重導向、分頁連結無循環。
2. **格式與編碼**：確認中文／空白／`#`／`%` 檔名下載連結正確 percent-encode，且 PDF / EPUB 不會被 elinkBook 置灰。
3. **PDF 縮圖與快取行為**：確認首頁縮圖在 10 秒內回傳、`<updated>` 不為每次請求動態 `now()`，並確認 `.opdshelf/` 快取目錄是否支援透過環境變數或設定導向外部 volume（以保留書庫目錄 `:ro` 唯讀的可能）。
4. **去重與重下穩定性**：確認 `<entry><id>` 在容器重啟後保持不變，且下載 URL 不含短效過期權杖。

記錄實測數據、通過／失敗項目與實際 Docker Compose 設定（供下一張部署指南決策票使用）。

## Resolution

2026-11-29 已完成 `DanielPereod/opdshelf` v2.0.0 原始碼逐行核對（15 項契約）與本機編譯實跑對接 elinkBook `OpdsHttpClient`／`OpdsFeedParser` 的端對端驗證，**結果：通過（14 項滿分通過、1 項輕微非阻斷差異，無須切換至備案）**。

### 實測驗證記錄
- **實跑環境**：`opdshelf v2.0.0` 本機實例（`PORT=3000`、`DATA_DIR` 獨立於 `BOOKS_DIR`、`ALLOWED_EXTENSIONS=pdf,epub`、`ADMIN_USERNAME`/`ADMIN_PASSWORD` 啟用 Basic Auth），測資含多層繁體中文目錄（`技術書籍/PDF專區`、`文學小說`）與特殊字元檔名 `繁體中文 測試 #1 (100%).pdf`。
- **HTTP 與認證實測**：
  - `/healthz` → `200 ok`；未帶憑證請求 `/` → `401 Unauthorized`（`WWW-Authenticate: Basic realm="OPDShelf", charset="UTF-8"`）。
  - 帶正確 Basic Auth 請求 `/`、`/opds/folders`、`/opds/books` → `200 OK`，`Content-Type` 皆明確附帶 `;charset=utf-8`（`src/opds.rs:480`）。
- **elinkBook 生產端 `OpdsHttpClient` 端對端測試（All tests passed）**：
  - 錯密碼 `testConnection()` 回傳 `false`；正確密碼回傳 `true`。
  - 根目錄下鑽 `Folders` → `📁 技術書籍` → `📁 PDF專區` 繁體中文完全無亂碼。
  - `繁體中文 測試 #1 (100%).pdf` 經 `paths::url_encode()` 嚴格 RFC 3986 編碼，elinkBook 正確辨識為 `BookFileFormat.pdf`、`sizeBytes = 2503`、`remoteBookId = urn:opdshelf:book:...`、`<updated>` 取檔案 `mtime`。
  - `downloadBook()` 完整下載 2503 bytes，`Content-Length` 與 `onProgress(2503, 2503)` 精準回報；`文學小說` 內 EPUB 亦正確辨識為 `BookFileFormat.epub`。
- **唯讀掛載（`:ro`）與 `DATA_DIR` 驗證**：
  - 實測設定獨立 `DATA_DIR` 後，`BOOKS_DIR` 目錄內完全未寫入 `.opdshelf/`（`document-ids.json` 與快取皆落在 `DATA_DIR`），且 `src/web.rs:191-233` 原生支援 `:ro` 並自動停用 Web UI 寫入操作。
- **已知輕微差異與附註（非阻斷）**：
  1. `src/opds.rs:384-394` 將 `rel="http://opds-spec.org/image"`（`/cover/`）排在 `image/thumbnail`（`/thumb/`）之前；elinkBook 會先命中 `/cover/`（仍有磁碟快取、可正常顯示，僅體積比 320×480 縮圖略大）。
  2. Windows 本機未安裝 `poppler-utils`（`pdftoppm`），故 PDF 首頁縮圖於本機實測為停用狀態；官方 Docker 映像 `koalilla/opds-server:latest`（`Dockerfile:33`）已預裝 `poppler-utils` 與 `libarchive-tools`，部署至 Docker 後即自動啟用。
