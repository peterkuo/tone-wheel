# tone-wheel 專案規則

此為獨立的 GitHub Pages Web App（飛輪掃頻調諧器 / Tone Wheel）。先讀全域指示指定的共用庫，或相鄰的 `../webapp-kit/AGENTS.md` 及其共用章節。無法存取時，讀 [完整規則快照](docs/WEBAPP-RULES.md)。本專案的具體例外優先。用繁體中文溝通。

- 每次施工先依共用開工流程檢查規範更新，再按順序查 `README.md`、`docs/HANDOFF.md`、`docs/KNOWLEDGE.md`（必先讀完第一、二層，絕不擅改真人原話與憲法）、`docs/RIGHTS.md` 與 Git 工作區。
- 本產品是純靜態、零外部 CDN、100% 離線可用的老派金屬飛輪聲學調諧器。嚴守 `webapp-kit/docs/TASTE.md`：等寬數字絕不抖動、拒絕廉價 emoji 與卡通感、80/20 主頁克制、手機單手人體工學。
- 版號採 `v001` 三位數格式（目前為 `v001 · Beta` 試作標記）；頁首顯示 `v001 · Beta by TaiOne` 純文字不可點擊，R042 公開目錄連結保留在「？」底部（含離線單檔）。
- R053 分享按鈕歸類為純個人即時／帶參數工具，置於「？」說明頁頂端，組裝 `#mode=...&freq=...` 網址片段，失敗降級為可選取文字欄。
- 音訊安全底線：內建軟限幅 `DynamicsCompressorNode`、線性衰減安全上限、35–45ms 啟停淡入淡出防爆音；禁止任何無聲音訊防休眠；停止後 `suspend()`、離頁 `close()` 並取消 `rAF`。
- 歷史版本隔離規定：`app.js` / `audio.js` 僅允許呼叫 `localStorage.getItem` / `setItem` / `removeItem`，不可單獨引用其他儲存 API 名稱，確保 `tools/history.mjs` 封存檢驗通過。
- 公開同步走 `webapp-kit` 投遞箱（`publish-app.mjs tone-wheel --publish --queue` 或 `directory-queue.mjs enqueue`）。
