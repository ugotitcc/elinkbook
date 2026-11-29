# 支援純資料夾 PDF 與 EPUB 的開源 OPDS 1.2 伺服器調研

> 調研日期：2026-11-28  
> 對應工單：[02-open-source-folder-opds-survey.md](../wayfinder/opds-service/tickets/02-open-source-folder-opds-survey.md)  
> 目標情境：個人自架、Docker 部署、記憶體佔用偏好 `< 256 MB`、原地直讀實體資料夾階層（不複製／改寫原檔）、主力 PDF（含自動產出首頁封面縮圖）並兼容 EPUB、輸出標準 **OPDS 1.2 Atom XML** 並支援 **HTTP Basic Auth**。

---

## 總覽比較表

| 專案 | 授權與技術棧 | OPDS 1.2 + Basic Auth | 原地直讀資料夾階層（OPDS 按資料夾瀏覽） | PDF 支援與首頁縮圖 / EPUB | Docker 映像與實務記憶體佔用 | 維護活躍度 | 整體適配度（針對本需求） |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Komga** | MIT / Kotlin (JVM) | ✅ OPDS 1.2 + PSE；原生 HTTP Basic Auth | ⚠️ 原地掃描，但**不保留多層巢狀資料夾**（每層含檔子目錄攤平為獨立 Series） | ✅ PDF（自動產出縮圖）+ EPUB | 官方 `gotson/komga`；JVM 實務約 **512 MB～2 GB+**（不符 <256 MB） | 🟢 高度活躍 | ⭐⭐⭐ 成熟穩定，但吃記憶體且不支援多層資料夾樹 |
| **Kavita** | GPL-3.0 / C# (.NET) | ⚠️ OPDS 1.2 + PSE，但**非 Basic Auth**（採 URL 內嵌 API Key `/api/opds/{apiKey}`） | ❌ **明確不支援**資料夾階層（官方列為 out-of-scope，強制依檔名與 Metadata 歸類） | ✅ PDF + EPUB 完整支援 | 官方 `jvmilazz0/kavita`；最低可跑 ~256 MB，一般實務 **256～512 MB** | 🟢 高度活躍 | ⭐ 不符資料夾直讀與 Basic Auth 條件 |
| **Stump** | MIT / Rust (Axum + React) | ✅ OPDS 1.2 (+PSE) & 2.0；OPDS 採 HTTP Basic Auth | ⚠️ 原地掃描，支援 Series/Collection 模式，但多層自訂目錄樹仍在社群議題演進中 | ✅ PDF（內建 **PDFium** 產縮圖）+ EPUB | 官方 `aaronleopold/stump`（含 PDFium）；Rust 實務約 **50～150 MB** | 🟢 活躍開發中（仍處 `v0.x` 演進期） | ⭐⭐⭐⭐ 輕量且 PDFium 強，但未達 1.0 且資料夾樹偏 Series 模型 |
| **Ubooquity** | ❌ **閉源免費軟體** / Java | ✅ OPDS 1.2；支援帳號密碼認證 | ✅ 原地直讀實體資料夾並直接按資料夾階層瀏覽 | ✅ PDF（PDFBox 產縮圖）+ EPUB | 社群 `lscr.io/linuxserver/ubooquity`；Java 預設 `MAXMEM=512MB`（實務 **300 MB～1 GB**） | 🟡 低活躍（v2 停更久，v3 beta 更新緩慢） | ⭐⭐ 閉源＋Java 吃記憶體，不建議作為開源基礎 |
| **Calibre-Web** | GPL-3.0 / Python (Flask) | ✅ OPDS 1.2；原生 HTTP Basic Auth | ❌ **硬性依賴 Calibre `metadata.db`**，無法直讀純資料夾 | ✅ PDF + EPUB（縮圖仰賴 Calibre 匯入產生） | 社群 `lscr.io/linuxserver/calibre-web`；約 **100～250 MB** | 🟢 穩定維護 | ⭐ 無法滿足「無 Calibre、純資料夾直讀」 |
| **opdshelf** (`DanielPereod/opdshelf`) | 開源 / Rust 單一執行檔 | ✅ OPDS 1.2；支援可選 HTTP Basic Auth | ✅ **純資料夾即書庫**（無資料庫，檔案異動即時反映） | ✅ PDF（透過 Poppler `pdfinfo`/`pdftoppm` 產縮圖）+ EPUB | 官方 Docker（內建 Poppler）；Rust 無 DB 實務 **< 50 MB** | 🟡 新興活躍（100+ stars，版本演進快） | ⭐⭐⭐⭐⭐ **最貼近純資料夾零 DB 需求**（需留意 `.opdshelf` 寫入權限） |
| **ropds** (`dshein-alt/ropds`) | 開源 / Rust 單一執行檔 | ✅ OPDS 1.2 & 2.0；原生 HTTP Basic Auth | ✅ 支援 OPDS 按目錄／資料夾、作者、系列瀏覽（搭配背景掃描與 SQLite 索引） | ✅ PDF（選配 `pdftoppm` 產封面）+ EPUB/FB2/MOBI/DjVu | 官方多架構 `ghcr.io/dshein-alt/ropds`；Rust 實務 **< 50 MB** | 🟢 活躍維護 | ⭐⭐⭐⭐⭐ **輕量且功能完整**，支援唯讀掛載書庫目錄 |
| **dir2opds** (`dubyte/dir2opds`) | MIT / Go 單一執行檔 | ⚠️ OPDS 1.2，但**無內建 Basic Auth**（需外掛 Nginx/Caddy 反向代理） | ✅ 純資料夾即書庫（無資料庫，直接對應目錄樹） | ⚠️ 支援 PDF + EPUB，但 PDF 縮圖能力有限（偏重資料夾 `cover.jpg` 與 EPUB 內嵌封面） | 僅社群映像（如 `rockavoldy/dir2opds`）與原始 Containerfile；Go 實務 **< 30 MB** | 🟡 維護較慢 | ⭐⭐⭐ 極簡但缺內建 Basic Auth 與完整 PDF 縮圖 |

> **附註 — BookLore**：社群近期熱門的開源書庫 [BookLore](https://github.com/booklore-app/booklore) 雖支援 OPDS、PDF/EPUB 與監控資料夾匯入（BookDrop），但採 **Java (Spring Boot) + MariaDB** 架構、記憶體需求遠超 256 MB，且其官方 README 已宣告進入維護模式（轉向後繼專案 BookOrbit），故不列入輕量首選。

---

## 各候選方案詳細查核

### 一、主流自架書庫／漫畫伺服器

#### 1. Komga
- **官方來源**：
  - 官方文件（OPDS）：<https://komga.org/docs/guides/opds/>
  - 官方文件（Libraries 與資料夾掃描）：<https://komga.org/docs/guides/libraries/>
  - 官方文件（Docker 安裝與記憶體）：<https://komga.org/docs/installation/docker/>
  - GitHub Repository：<https://github.com/gotson/komga>
- **OPDS 1.2 與認證**：
  - 完整支援 **OPDS 1.2 Atom XML**（端點為 `/opds/v1.2/catalog`），並支援 OpenSearch 與 OPDS PSE 1.2（分頁串流），亦支援 OPDS 2.0。
  - OPDS 端點嚴格使用 **HTTP Basic Auth**（帳號／Email + 密碼）。
- **資料夾階層與原地直讀**：
  - 原地掃描實體資料夾，不改寫原檔。
  - **關鍵限制**：Komga 不會把多層巢狀資料夾映射為巢狀 OPDS 導覽樹。依官方文件，掃描器會把**每個包含檔案的子資料夾都視為獨立的 Series**（例如 `Books/Tech/Rust/` 與 `Books/Tech/Go/` 會被攤平為兩個平行的 Series），無法在 OPDS 中逐層鑽取原始資料夾樹；若需分組必須手動在 Web UI 建立 Collection。
- **PDF 與 EPUB 支援**：
  - 原生支援 PDF、EPUB、CBZ/CBR，會自動擷取 PDF 首頁作為封面縮圖並透過 OPDS `image/thumbnail` 連結提供。
- **Docker 與記憶體佔用**：
  - 官方映像 `gotson/komga:latest`。
  - 基於 JVM（Kotlin + Spring Boot），官方 Docker 範例與除錯指南常將 `-Xmx` 設為 `1g`～`2g`，實務常駐記憶體（RSS）普遍在 **512 MB 以上**，遠超 `< 256 MB` 偏好；大量 PDF/EPUB 掃描與雜湊計算時峰值更高。
- **已知限制與相容性地雷**：
  - 反向代理（如 Nginx）若同時開啟 `auth_basic` 會與 Komga 自身的 HTTP Basic Auth 衝突，必須確保 `Authorization` 標頭透傳給 Komga。
  - 下載連結與縮圖路徑透過內部 Book ID 路由（非原始檔名路徑），OPDS 客戶端需依 `Content-Disposition` 或 Atom `<link type="...">` 判斷副檔名與 MIME 類型。

---

#### 2. Kavita
- **官方來源**：
  - 官方 Wiki（OPDS 設定）：<https://wiki.kavitareader.com/guides/misc/opds/>
  - 官方 Wiki（FAQ — 資料夾結構與認證）：<https://wiki.kavitareader.com/faq/>
  - 官方 Wiki（硬體與效能）：<https://wiki.kavitareader.com/installation/docker/>
  - GitHub Repository：<https://github.com/Kareadita/Kavita>
- **OPDS 1.2 與認證**：
  - 預設啟用 OPDS 1.2 與 OPDS-PS。
  - **關鍵地雷**：認證機制**不是標準 HTTP Basic Auth**，而是將使用者的 **Auth Key（API Key）直接嵌入 OPDS URL 路徑**（於 `User Settings > 3rd Party Clients` 取得專屬 URL），且不支援無認證模式。若客戶端預期以標準 Basic Auth 輸入帳密，整合體驗會與標準 OPDS 伺服器不同；且 URL 外洩等同帳密外洩。
- **資料夾階層與原地直讀**：
  - **明確不支援**。官方 FAQ 明確指出 Kavita 不映射實體資料夾結構，而是靠內建正則解析檔名與檔案內嵌 Metadata（`ComicInfo.xml`、EPUB metadata）歸類，且開發團隊已聲明「資料夾瀏覽」不在開發範圍內（out of scope）。
- **PDF 與 EPUB 支援**：
  - 對 PDF 與 EPUB 提供一等公民支援（含自動封面擷取與雙向進度同步）。
- **Docker 與記憶體佔用**：
  - 官方映像 `jvmilazz0/kavita:latest`（C# / .NET）。
  - 效能優於 JVM 系，社群回報最低可在 256 MB RAM 運作，但一般含快取（預設 API Cache Size 75 MB）與掃描任務下約佔 **256～512 MB**。
- **已知限制與相容性地雷**：
  - 檔名若不符合漫畫／書籍命名慣例，掃描器容易把零散 PDF 錯誤合併成同一個 Series 或漏掃，對「隨意歸檔的技術／論文 PDF 資料夾」非常不友善。

---

#### 3. Stump
- **官方來源**：
  - 官方文件（總覽與安裝／PDFium）：<https://www.stumpapp.dev/>
  - GitHub Repository：<https://github.com/stumpapp/stump>
  - Docker Hub：<https://hub.docker.com/r/aaronleopold/stump>
- **OPDS 1.2 與認證**：
  - 原生支援 **OPDS 1.2（含 OPDS PSE）與 OPDS 2.0**。
  - Web UI 採 session 認證，**OPDS 端點明確採用 HTTP Basic Auth**。
- **資料夾階層與原地直讀**：
  - 原地掃描本地掛載目錄，不移動原檔。
  - 支援 `SeriesBased` 與 `CollectionBased` 等 Library Pattern 來對應資料夾與 Series；但對於深層任意巢狀資料夾（如 Author/Subcategory/Subfolder）的完整映射，在 GitHub Issues（如 `#254`、`#288`）仍持續討論與演進中，OPDS 導覽核心仍是 Libraries → Series → Media。
- **PDF 與 EPUB 支援**：
  - 支援 PDF、EPUB、CBZ/CBR。
  - PDF 渲染與封面縮圖採用 **PDFium**（官方 Docker 映像已預載 PDFium 函式庫；若從原始碼自編則需自行設定 `PDFIUM_PATH`），縮圖品質與相容性佳。
- **Docker 與記憶體佔用**：
  - 官方映像 `aaronleopold/stump:latest`（Rust `Axum` + `SeaORM` + SQLite + React 前端）。
  - 記憶體佔用極低，實務常駐約 **50～150 MB**，完全符合 `< 256 MB` 要求。
- **維護活躍度與已知限制**：
  - 開發活躍，但目前版本仍處於 **`v0.x`（未達 1.0 穩定版）**，資料庫遷移、掃描器行為與 API/OPDS 細節仍可能隨版本變動。

---

#### 4. Ubooquity
- **官方來源**：
  - 官方網站：<https://vaemendis.net/ubooquity/>
  - LinuxServer.io Docker 文件：<https://docs.linuxserver.io/images/docker-ubooquity/>
- **授權與維護狀態（關鍵風險）**：
  - **非開源（Closed-Source / Proprietary Freeware）**，原始碼未公開。
  - 維護極度緩慢（v2.1.2 停留在 2018 年，v3.0.x 雖有 beta 更新但社群生態已大幅流失至 Komga/Kavita/Stump）。
- **OPDS 1.2 與認證**：
  - 支援 OPDS 1.2（需於管理後台手動開啟），端點分為 `/opds-books` 與 `/opds-comics` 兩個獨立 Feed；支援帳號密碼認證。
- **資料夾階層與原地直讀**：
  - Ubooquity 最大的歷史強項就是**完整保留並直接瀏覽實體資料夾階層**，不改動原檔。
- **PDF 與 EPUB 支援**：
  - 原生支援 PDF（透過 Apache PDFBox 擷取封面與文字）與 EPUB。
- **Docker 與記憶體佔用**：
  - 無官方 Docker，社群普遍使用 `lscr.io/linuxserver/ubooquity`。
  - 基於 Java，容器預設 `MAXMEM=512`（MB），掃描大型 PDF 時常見 `java.lang.OutOfMemoryError`，實務需分配 **512 MB～1 GB**，不符合 `< 256 MB` 偏好。

---

#### 5. Calibre-Web
- **官方來源**：
  - GitHub Repository：<https://github.com/janeczku/calibre-web>
  - LinuxServer.io Docker 文件：<https://docs.linuxserver.io/images/docker-calibre-web/>
- **OPDS 1.2 與認證**：
  - 完整支援 **OPDS 1.2**（端點 `/opds`）與 **HTTP Basic Auth**。
- **資料夾階層與原地直讀**：
  - **無法原地直讀純資料夾**。Calibre-Web **硬性依賴 Calibre 的 `metadata.db`** 與 Calibre 固定的 `Author/Title (id)/` 目錄結構；若書庫沒有透過 Calibre 建立資料庫，Calibre-Web 無法運作。
- **PDF 與 EPUB 支援**：
  - 支援透過 OPDS 下載 PDF 與 EPUB，但檔案匯入、封面擷取與轉檔依賴 Calibre（或容器內掛載 `universal-calibre` mod）。
- **Docker 與記憶體佔用**：
  - 社群主流映像 `lscr.io/linuxserver/calibre-web`（Python Flask），基礎常駐約 **100～250 MB**（不含轉檔峰值）。
- **已知限制與相容性地雷**：
  - 不可與桌面版 Calibre 同時寫入同一個 `metadata.db`，否則易造成 SQLite 鎖死或損壞。
  - 反向代理若未正確轉發 `Authorization` 標頭，OPDS 會靜默降級為 `Guest` 並回傳 `403 Forbidden`。

---

### 二、輕量純資料夾 OPDS 1.2 開源工具

針對「不想養重型書庫資料庫、只想把既有資料夾直接轉成 OPDS 1.2 Feed、且記憶體遠低於 256 MB」的場景，以下 3 個開源專案最值得關注：

#### 6. opdshelf（`DanielPereod/opdshelf`）
- **官方來源**：<https://github.com/DanielPereod/opdshelf>
- **語言與架構**：Rust 單一執行檔、**零外部資料庫**（直接以檔案系統作為唯一真實來源）。
- **OPDS 1.2 與認證**：
  - 原生輸出標準 **OPDS 1.2 Atom XML**，已與 KOReader、Moon+ Reader、Readest 等主流閱讀器驗證相容。
  - 支援可選的 **HTTP Basic Auth**（給 OPDS 閱讀器使用），以及 Web 管理面板的表單登入。
- **資料夾階層與原地直讀**：
  - **核心賣點就是「你的資料夾結構即書庫」**，新增／移動／刪除檔案即時反映於 OPDS 目錄，不需手動觸發重掃或維護 SQLite DB。
- **PDF 與 EPUB 支援**：
  - 支援 PDF、EPUB、CBZ、CBR、DJVU 等格式。
  - 官方 Docker 映像內建 Poppler 工具組（`pdfinfo`、`pdftoppm`），可自動擷取 PDF 元資料並產出封面縮圖。
- **Docker 與記憶體佔用**：
  - 提供官方 Docker 映像；因採 Rust 編譯且無資料庫常駐，閒置與一般服務記憶體佔用極低（遠低於 256 MB，僅在即時產出大型 PDF 縮圖時短暫呼叫 `pdftoppm`）。
- **維護活躍度與已知限制**：
  - 較新興的專案（GitHub 100+ stars，版本演進快速），長期穩定性與邊界案例覆蓋度不如 Komga/Calibre-Web 久經考驗。
  - **重要地雷**：快取縮圖與編輯後的元資料會寫入書籍目錄下的隱藏資料夾 `.opdshelf/`，因此掛載書籍目錄時若設為完全唯讀（`:ro`）將無法寫入快取（需確認是否支援將快取路徑導向外部 volume）。

---

#### 7. ropds（`dshein-alt/ropds`）
- **官方來源**：<https://github.com/dshein-alt/ropds>
- **語言與架構**：Rust 單一執行檔（靈感來自 SimpleOPDS），內建 SQLite（亦支援 PostgreSQL/MySQL）作為索引快取與 Web UI。
- **OPDS 1.2 與認證**：
  - 完整支援 **OPDS 1.2 與 OPDS 2.0**（含分頁、OpenSearch 與封面縮圖）。
  - 支援 **HTTP Basic Auth**（可透過設定檔開關）。
- **資料夾階層與原地直讀**：
  - 透過 `config.toml` 指定 `root_path` 原地掃描本地資料夾（含可排程背景掃描與 ZIP 壓縮檔索引），**不會修改或複製原始書籍目錄**，且 OPDS 導覽支援按目錄／資料夾（catalog/folder）、作者、系列、書名首字瀏覽。
- **PDF 與 EPUB 支援**：
  - 支援 EPUB、PDF、FB2、MOBI、DjVu。
  - 支援透過外部工具 **`pdftoppm`**（Poppler）與 `ddjvu` 自動產出 PDF／DjVu 封面縮圖。
- **Docker 與記憶體佔用**：
  - 提供官方多架構 Docker 映像（`linux/amd64`、`linux/arm64`），發布於 `ghcr.io/dshein-alt/ropds` 與 `docker.io/dsheinalt/ropds`。
  - Rust 原生執行檔搭配 SQLite，記憶體佔用極低（遠低於 256 MB），適合 NAS、Raspberry Pi 與低配 VPS。
- **維護活躍度與已知限制**：
  - 持續活躍維護，Release 流程自動化。
  - 書籍索引與設定存在獨立的資料庫／設定目錄，**允許書籍目錄以唯讀（`:ro`）掛載**，安全性與資料保護優於直接寫入原書庫目錄的方案；但檔案新增後需等排程掃描或手動觸發掃描才會出現在 OPDS Feed。

---

#### 8. dir2opds（`dubyte/dir2opds`）
- **官方來源**：<https://github.com/dubyte/dir2opds>
- **語言與架構**：Go 單一執行檔，無資料庫，極簡設計。
- **OPDS 1.2 與認證**：
  - 支援標準 **OPDS 1.2**。
  - **關鍵限制**：**無內建 HTTP Basic Auth**，若要保護書庫必須前置 Nginx／Caddy 等反向代理補上 Basic Auth。
- **資料夾階層與原地直讀**：
  - 直接讀取本地資料夾樹並轉成 OPDS 目錄；但官方建議同一層資料夾內**避免混放子資料夾與書籍檔案**（最好純分類目錄與純書籍目錄分開），否則導覽體驗不佳。
- **PDF 與 EPUB 支援**：
  - 支援 EPUB、PDF、MOBI；封面主要讀取 EPUB 內嵌封面或資料夾內的 `cover.jpg`／`folder.jpg`，對純 PDF 自動產出首頁縮圖的能力較弱。
- **Docker 與記憶體佔用**：
  - 上游提供 Containerfile，Docker Hub 需仰賴社群映像（如 `rockavoldy/dir2opds`）；Go 執行檔常駐記憶體極低（`< 30 MB`）。
- **維護活躍度與已知限制**：
  - 維護頻率較低，且缺少內建認證與完整 PDF 首頁縮圖產出，較適合已搭配反向代理且以 EPUB 為主的極簡部署。

---

## 綜合結論與選型建議

1. **主流伺服器無一同時滿足「純資料夾階層＋<256 MB＋Basic Auth＋開源」**：
   - **Calibre-Web** 硬綁 `metadata.db`、**Kavita** 明確拒絕資料夾瀏覽且改用 URL API Key 而非 Basic Auth、**Ubooquity** 閉源且為 Java 重型架構、**Komga** 雖穩定支援 OPDS 1.2 + Basic Auth + PDF 縮圖，但 JVM 記憶體超過 512 MB 且會將多層子資料夾攤平為單層 Series。
   - 主流方案中唯一接近需求的是 **Stump**（Rust、低記憶體、內建 PDFium、OPDS 1.2 + Basic Auth），但仍處 `v0.x` 演進期且目錄模型偏向 Series/Collection。
2. **輕量純資料夾 OPDS 1.2 工具（Rust 生態）最貼合需求，但各有取捨**：
   - **`dshein-alt/ropds`**：最均衡的現成開源方案——Rust 低記憶體、官方多架構 Docker、OPDS 1.2 + Basic Auth、支援按資料夾瀏覽、支援 `pdftoppm` 產 PDF 縮圖，且索引獨立可唯讀掛載書庫；缺點是新檔需經背景掃描。
   - **`DanielPereod/opdshelf`**：最純粹的「零資料庫、資料夾即書庫」方案——即時反映檔案異動、OPDS 1.2 + Basic Auth、官方 Docker 內建 Poppler 產 PDF 縮圖；缺點是專案較新，且預設在書庫內建立 `.opdshelf/` 快取目錄（對唯讀掛載不友善）。
   - **`dubyte/dir2opds`**：極簡 Go 工具，但缺內建 Basic Auth 與完整 PDF 縮圖，僅建議作為參考基線。
3. **對 elinkBook 決策的意義（自建 vs. 推薦現成方案）**：
   - 若目標是「推薦現成 Docker 映像給用戶快速自架」，可優先實測驗證 **`ropds`** 與 **`opdshelf`**（或若用戶已有漫畫／大型書庫需求則選 **Komga** / **Stump**）對 elinkBook OPDS 1.2 客戶端的實際相容性（特別是 URL 路徑、中文檔名編碼、`Content-Disposition` 與 PDF 縮圖載入）。
   - 若希望完全掌控「零資料庫、嚴格唯讀掛載、精準多層資料夾樹、穩定 PDF 首頁縮圖與 elinkBook 客戶端零地雷相容」，現有開源生態在「成熟度 × 純資料夾 × 低記憶體 × 唯讀安全」四者交集上仍有明顯缺口，具備自建輕量單一服務的合理性。
