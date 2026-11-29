---
title: 拍板 opdshelf 部署範本與自架指南範圍
labels:
  - wayfinder:grilling
status: closed
assignee: huthief
parent: ../map.md
blocked_by:
  - ./04-verify-opdshelf-compatibility.md
---

# 拍板 opdshelf 部署範本與自架指南範圍

## Question

根據 [以 Docker 實測 opdshelf 與 elinkBook OPDS 1.2 契約相容性](./04-verify-opdshelf-compatibility.md) 的實測結果：

1. **若驗證通過**：拍板 `opdshelf` 正式自架指南（放置於 `docs/`）的內容邊界——包含 Docker Compose 範本（含 `.opdshelf/` 快取與權限處理）、區網 vs. 反向代理／VPN（Tailscale / Caddy / Cloudflare Tunnel）連線範例、與既有 Calibre EPUB 站點並存的 elinkBook 設定步驟，完成後即交棒撰寫文件並結束本 Wayfinder 地圖。
2. **若發現阻斷性相容地雷**：決定是透過反向代理補救（例如補 `charset=utf-8` 標頭）、還是切換至備案 `dshein-alt/ropds` 重跑驗證。

## Resolution

2026-11-29 與使用者拍板完成，整張地圖已抵達目的地並正式交棒產出文件：

1. **指南位置**：常駐自架指南寫入 [docs/guides/opds-self-hosting.md](../../../guides/opds-self-hosting.md)。
2. **涵蓋連線情境**：區網直連（HTTP）、Tailscale 零開埠私網（個人自架推薦）、反向代理 HTTPS（Caddy / Cloudflare Tunnel，明註 `BASE_URL` 與避免跨源 301 重導向剝除 Basic Auth 的防雷要點）。
3. **已知小差異處理**：`/cover/` 排在 `/thumb/` 前的非阻斷差異記錄於指南「已知相容性說明」，不另開 App 端工單。
4. **交付狀態**：已同步關閉整張 Wayfinder 地圖並完成自架指南撰寫。
