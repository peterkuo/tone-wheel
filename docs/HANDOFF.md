# tone-wheel 專案交接

## 目標與使用情境
- 產品名稱：飛輪掃頻調諧器（`Tone Wheel` / `tone-wheel`），純靜態零外部 CDN Web App。
- 核心情境（80/20）：
  1. **自由掃頻（Sweep）**：找房間駐波、變壓器／冷氣低頻嗡嗡聲（含快跳頻段與自動慢掃）。
  2. **耳機偏音（L / R）**：檢查耳機左右聲道平衡與反相（含自動左右輪播）。
  3. **喇叭排水（Drain）**：165 Hz 低頻脈衝波，30 秒倒數進度環自動淡出停音。
  4. **標準音叉（Fork）**：A4=440/432、C4、E4、C5、1 kHz，支援敲擊餘韻與持續發聲。
- 目標裝置：全裝置通用（行動裝置單手直握拇指優先，桌面 1280×800 左右並排精密面板）。

## 使用者已確認的偏好、專案例外及原因
- 使用者一次性完整授權：規格拍板、實作、驗收、單檔離線版、`git` 獨立建倉提交、`gh` 建公開倉 `peterkuo/tone-wheel` 並推 Pages（`v001 · Beta`）、公開目錄同步一律走投遞箱、建倉前必過 `gh-throttle.mjs`。
- 署名與版標：`v001 · Beta by TaiOne`（`RELEASE = 'v001'`），純文字不可點擊，`?` 底部含 R042 另開分頁連結（`https://peterkuo.github.io/webApps/`），於 `offline.html` 同步保留。
- R053 分享動機歸類：純個人即時／帶參數頻率設定工具 → 分享按鈕置於「？」彈窗頂端，守住主頁極簡。
- 無聲音訊防休眠：嚴格禁用。播放停止後 65ms 淡出並 `suspend()`；離頁 `close()`。

## 檔案分工、資料保存、版本與快取機制
- `index.html` / `style.css`：工業車削拉絲鋁合金美學、CSS Design Tokens、等寬數字、零 `url()` / `@import`。
- `audio.js`：純 Web Audio 合成、對數音量曲線上限 `0.38` + `DynamicsCompressorNode` 軟限幅、35–45ms 淡入淡出、脈衝排水、`StereoPannerNode`、機械刻度脈衝音、`AnalyserNode` 波形／頻譜。
- `app.js`：飛輪指標拖曳慣性阻尼、滾輪與鍵盤快捷鍵、遊標刻度尺 Canvas、波形／頻譜 Canvas、4 場景、URL Hash 解析與分享、全域錯誤逃生列、`localStorage` 安全包裝（`tone-wheel.state`，`schemaVersion: 1`）。
- `locales.js`：完整 18 語系（含 `ar` RTL、`de` 長字）。
- `sw.js`：`browser` 與 `manual` 雙快取隔離，含 `./audio.js` 等全部 14 項本機資源。
- `site.js`：`canApplyUpdate()` 判斷 `!window.__toneWheelBusy`，避免播放或排水中強制重載；正式站 GoatCounter 固定路徑 `/tone-wheel/`。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/offline.mjs` 產生 `offline.html`（內嵌 `style.css` 與全部核心 JS，保留完整 MIT `LICENSE` 與 R042 公開清單外部連結，無 `site.js`/`sw.js`/`download.js`/`versions.js`）。
- `tools/icons.mjs` 原創程式繪製拉絲鋁金屬飛輪 PNG 圖示（180 / 192 / 512），零外部圖檔。
- 詳見 `docs/RIGHTS.md`。

## 施工前查核與驗收狀態
- 已讀取 `webapp-kit/AGENTS.md`、`START.md`、`TASTE.md`、`design.md`、`languages.md`、`legal.md`、`publishing.md`、`LOCKING.md`。
- 自動化測試（2026-12-25）：
  - `node --test tools/verify.mjs`：19/19 PASS（18 語系完整、R042 連結保留於 `offline.html`、`sw.js` 14 項本機資產一致、GoatCounter 隱私隔離、`history.mjs` 儲存隔離、安全護欄與生命週期）。
  - `node tools/stability-lint.mjs tone-wheel --strict`：PASS（0 error, 0 warn）。
  - `node tools/stability-smoke.mjs tone-wheel`：PASS（5/5 gates：clean-load、corrupt-storage、3 viewports overflow、offline-mode、rapid-clicks）。
  - 深度無頭瀏覽器互動驗證（Edge CDP）：0 console.error、0 pageerror、0 失敗資源；440→40→8000 Hz 讀數零位移；飛輪指標拖曳角度與頻率連動正常；4 大場景切換（Drain 自動切 `165.0 Hz` 與顯示 30s 進度環）、音量 ≥ 70% 朱紅警示、R053 分享預覽與 R042 連結正確；`zh-TW`/`en`/`de`/`ar`（`dir="rtl"`）手機 390×844 零水平溢位、手機首屏可直接看到播放大鍵；`#mode=balance&freq=880&pan=-1` 深連結與 `hashchange` 即時生效；`file://` 實開 `offline.html` 通過。
  - 視覺審視（桌機 1280×800、手機 390×844、`icons/app-192.png`）：左右分區底緣齊平、3×2 音叉矩陣、拉絲鋁合金金屬光影自然克制。
- 待實機驗證：iPhone Safari / 主畫面版頂端安全留白、實體耳機左右聲道分離度、實體喇叭排水震動效果、iOS 靜音鍵行為。

## 本機預覽、測試、建置及發布指令
```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 儲存庫：`https://github.com/peterkuo/tone-wheel`（`gh-throttle` `createRepository` 目前因全工作區 secondary rate limit 冷卻至 `2026-12-25T07:52:24.046Z` / 台灣時間 `15:52:24+08:00`，已排定冷卻解除後自動取得閘道並建倉推送）
- 正式網址：`https://peterkuo.github.io/tone-wheel/`
- 本機狀態：`main` 分支已完成 `v001 · Beta` 全數測試、視覺驗收與本機 Git 提交，已登記 `catalog.local`；待冷卻解除後執行 `gh repo create peterkuo/tone-wheel --public --source . --remote origin --push`、啟用 Pages、線上驗收與 `publish-app.mjs tone-wheel --sync --queue`（或 `directory-queue.mjs enqueue`）。
