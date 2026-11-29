# 自架適用 elinkBook 的純資料夾 OPDS 1.2 服務（OPDShelf）

本指南說明如何透過 Docker 部署輕量、免資料庫的開源 OPDS 1.2 伺服器 **[OPDShelf](https://github.com/DanielPereod/opdshelf)**（`koalilla/opds-server`），將現有資料夾中的 **PDF**（及選配 EPUB 等電子書）原地提供給 elinkBook 的「遠端書庫」功能瀏覽與下載。

> **適用情境**：個人／小家庭自架（NAS、Linux 伺服器、Raspberry Pi 或 Docker Desktop）；希望**不經過 Calibre 匯入複製**、保留原本的多層資料夾分類、記憶體佔用低（`< 50 MB`）、並可與既有的 Calibre（EPUB）遠端書庫站點並存。

---

## 1. 為什麼選擇 OPDShelf？

- **零資料庫、即時反映**：Rust 單一執行檔，資料夾結構即書庫；新增、搬移或刪除檔案立即反映在 OPDS 目錄中。
- **書庫可嚴格唯讀掛載（`:ro`）**：只要將 `DATA_DIR` 指向獨立的可寫目錄，所有封面快取與設定都落在 `DATA_DIR`，完全不會改動原始書庫資料夾。
- **內建 PDF 首頁封面**：官方 Docker 映像（`linux/amd64`、`linux/arm64`）已預裝 Poppler（`pdfinfo`、`pdftoppm`），自動為 PDF 產出封面並快取。
- **已驗證與 elinkBook OPDS 1.2 客戶端相容**：完整符合 elinkBook 的 UTF-8 `Content-Type` 宣告、無前綴 Atom XML、預先送出 HTTP Basic Auth、RFC 3986 中文／`#`／`%` 檔名編碼、穩定 `<id>` 與長期有效下載 URL 等要求（詳見 [契約調研](../research/elinkbook-opds-client-contract.md) 與 [方案比較](../research/open-source-folder-opds-survey.md)）。

---

## 2. Docker Compose 部署範本

在你的 NAS 或伺服器建立一個工作目錄（例如 `opdshelf/`），放入以下 `docker-compose.yml`：

```yaml
services:
  opdshelf:
    image: koalilla/opds-server:latest
    container_name: opdshelf-pdf
    ports:
      - "3000:3000"
    volumes:
      # 原始書庫以唯讀 (:ro) 掛載，確保原檔絕不被修改或誤刪
      - /path/to/your/pdf-library:/app/books:ro
      # 獨立的可寫目錄，存放 PDF 封面快取與設定（避免在書庫內建立 .opdshelf/）
      - ./data:/app/data
    environment:
      - PORT=3000
      - HOST=0.0.0.0
      - BOOKS_DIR=/app/books
      - DATA_DIR=/app/data
      # 專供 PDF 時設 pdf；若要同時提供 EPUB／CBZ／TXT 可改為 pdf,epub,cbz,txt
      - ALLOWED_EXTENSIONS=pdf,epub
      # 同時設定帳號與密碼才會啟用 HTTP Basic Auth
      - ADMIN_USERNAME=youruser
      - ADMIN_PASSWORD=change-me-strong-password
      - PAGE_SIZE=50
      - TZ=Asia/Taipei
      # 若透過反向代理對外提供 HTTPS，務必取消下行註解並填入最終對外網址（不含結尾斜線）：
      # - BASE_URL=https://opds.example.com
      # 若書庫位於 SMB / NFS 網路掛載磁碟，取消下行註解改用定期掃描：
      # - WATCH=false
      # - SCAN_INTERVAL=600
    restart: unless-stopped
```

啟動服務：

```bash
docker compose up -d
```

檢查啟動與健康狀態：

```bash
docker compose logs -f opdshelf
curl -s http://127.0.0.1:3000/healthz   # 應回傳 ok
```

> **系統夾自動略過**：OPDShelf 內建過濾常見 NAS／OS 系統資料夾（`@eaDir`、`#recycle`、`@Recycle`、`$RECYCLE.BIN`、`lost+found` 與 `.` 開頭隱藏檔），無須手動排除。

---

## 3. 網路存取與安全設定（三種情境）

OPDShelf 本體保持單純（HTTP ＋ HTTP Basic Auth），對外加密建議交由 VPN 或反向代理處理。

### 情境 A：區網直連（僅在家用 Wi-Fi 內使用）

- 直接連線 `http://<主機區網IP>:3000/`（例如 `http://192.168.1.50:3000/`）。
- elinkBook 允許 HTTP 明文連線；仍建議設定 `ADMIN_USERNAME` 與 `ADMIN_PASSWORD` 保護書庫。

### 情境 B：Tailscale 私網（個人跨網自架最推薦，免開埠）

1. 在運行 Docker 的 NAS／伺服器與閱讀裝置（手機／平板／E-Ink 閱讀器）各自安裝並登入同一個 Tailscale 帳號。
2. `docker-compose.yml` 無須設定 `BASE_URL`，也不必向公網開放任何 Port。
3. 在 elinkBook 中直接使用 Tailscale IP 或 MagicDNS 連線：
   - 例如 `http://100.x.y.z:3000/` 或 `http://nas-name.tailxxxx.ts.net:3000/`。
4. 流量全程走 WireGuard 點對點加密，外出也能像在家中區網一樣安全存取。

### 情境 C：反向代理對外 HTTPS（Caddy / Cloudflare Tunnel）

若需透過公開網域存取，**務必注意 elinkBook 的兩條 HTTP 邊界規則**：
1. **避免跨源 301/302 重導向**：elinkBook 使用 Dart `dart:io`，跨源重導向（包含 `http://` 被 301 轉成 `https://`、或跨不同 host／port）會自動剝除 `Authorization` 標頭導致 `401`。因此在 elinkBook 中**必須直接填寫最終的 `https://` 網址**。
2. **設定 `BASE_URL`**：在 `docker-compose.yml` 明確設定 `BASE_URL=https://opds.example.com`（不含結尾 `/`），確保 Feed 內所有分類、縮圖與下載連結都輸出正確的 `https://` 同源網址。
3. **勿在反向代理層重複開啟 Basic Auth**：把 `Authorization` 標頭原樣透傳給 OPDShelf，避免雙重驗證衝突。

**Caddy 最小範例（`Caddyfile`）**：

```caddyfile
opds.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

**Cloudflare Tunnel**：
- 於 Zero Trust 後台新增 Public Hostname（如 `opds.example.com`）指向 `http://opdshelf-pdf:3000`（或 `http://127.0.0.1:3000`）。
- 確認 **不要** 在該路徑上開啟會攔截成網頁登入畫面的 Cloudflare Access 驗證（elinkBook OPDS 僅支援 HTTP Basic Auth，不支援瀏覽器 Cookie 登入）。

---

## 4. 在 elinkBook 新增「遠端書庫站點」（與 Calibre 並存）

elinkBook 原生支援管理多個「遠端書庫站點」，你可以保留原有的 Calibre（EPUB）站點，再新增一個 OPDShelf 站點專讀純資料夾 PDF：

1. 開啟 elinkBook → 進入 **遠端書庫** → 點選 **新增站點**。
2. 填寫連線資訊：
   - **名稱**：例如 `自建 PDF 書庫`
   - **伺服器類型**：`標準 OPDS`
   - **伺服器網址**：
     - 根目錄（含 Recently added、Folders、All books）：`http://<IP>:3000/`（或 `https://opds.example.com/`）
     - 若想一進站點就直接看到實體資料夾樹，也可直接填：`http://<IP>:3000/opds/folders`
   - **帳號／密碼**：填入 `ADMIN_USERNAME` 與 `ADMIN_PASSWORD`（密碼會獨立加密儲存於裝置安全儲存區）。
3. 點選 **測試連線**，確認成功後儲存。
4. 進入站點後點選 **Folders**（或直接看到資料夾清單），即可逐層瀏覽多層繁體中文資料夾並點選 PDF 下載閱讀。

---

## 5. 已知相容性說明與維運提醒

- **封面圖片大小（非阻斷）**：OPDShelf 在 Atom `<entry>` 中將原圖連結（`/cover/`）排在縮圖連結（`/thumb/`）之前，而 elinkBook 目前取第一個命中的圖片連結，因此會載入 `/cover/`。PDF 封面由 `pdftoppm` 轉為 JPEG 並快取在 `DATA_DIR/cache/covers/`，顯示完全正常，僅首次載入大量高解析度封面時流量會略大於 320×480 縮圖。
- **大型 PDF 下載與逾時**：elinkBook 下載書籍時僅對回應標頭（TTFB）設 10 秒逾時，串流寫入磁碟階段沒有逾時限制；數百 MB 的 PDF 皆可穩定下載並顯示進度條。
- **雲端紀錄重新下載與搬移檔案**：OPDShelf 以檔案相對於 `BOOKS_DIR` 的路徑作為 `<id>` 與 `/download/` 網址。只要檔案不搬移／改名，移除本機檔後的「僅雲端紀錄」書籍日後重新下載都會穩定成功；若搬移或改名了伺服器上的 PDF，原雲端紀錄會失效，需重新從遠端書庫下載。
- **無搜尋功能**：elinkBook 目前尚未實作 OPDS `rel="search"`，因此建議在伺服器端透過有意義的多層資料夾分類來整理 PDF，搭配 OPDShelf 的 **Folders** 與 **Recently added** 視圖使用體驗最佳。
- **版本更新**：
  ```bash
  docker compose pull && docker compose up -d
  ```
