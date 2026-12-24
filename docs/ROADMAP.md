# 路線圖與現狀

> 本文件只記當前架構與待辦方向；歷史重構記録見 Git 歷史。

## 當前架構

- **前端**：React 19 + TypeScript 6 + Jotai + Ant Design 6 + styled-components，Bun.build 打包（`scripts/build-bun.mjs`）。
- **開發/預覽**：`bun run dev`（`scripts/dev.mjs`，監控重建 + SSE 刷新）、`bun run preview`（`scripts/serve.mjs`）。
- **部署**：推送到 `main` 後由 GitHub Actions 構建（`BASE_PATH=/yuhao-assess/`）並發布 GitHub Pages；`dist/404.html` 做 SPA 回退。
- **數據**：`public/data/` 下字頻、字符集、整句模型、4-gram delta 與全息字根 TSV 隨倉庫提供，`bun run fetch` 可更新字頻/字符集與内置方案；方案索引 `public/settings/schemes-index.json` 由 `scripts/生成方案索引.mjs` 派生，構建時自動重生。
- **計算**：重碼/當量等指標經 `@forfudan/yuhao-metrics` WASM；整句測評在 `src/services/sentenceEngine/` 與 Worker 中完成；碼表解析在 `src/workers/analysis.worker.ts`。
- **持久化**：碼表原文存 IndexedDB（`codeTableStore`）並在進站後台重算恢復；本地方案存 localStorage；方案配置用 Zod（`src/schemas/importScheme.ts`）校驗。

## 頁面與路由

| 路由          | 内容                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`           | 方案卡片、創建/導入方案、碼表解析彈窗（含全息字根、字集覆蓋、解析統計）                                                                                                                                                               |
| `/analysis`   | 分析：靜態重碼 / 動態選重（`?tab=dynamic`）/ 速度當量（`?tab=speed`）/ 鍵位熱力（`?tab=heatmap`）/ 簡碼效率（`?tab=efficiency`）/ 字根手感（`?tab=fingering`）/ 整句測評（`?tab=sentence`，整句概覽 + 連擊分析，對標 nova-eval 口徑） |
| `/comparison` | 方案對比                                                                                                                                                                                                                              |
| 舊路由        | `/duplicate`、`/static`、`/dynamic`、`/speed`、`/heatmap`、`/efficiency`、`/sentence` 均重定向到合併後的頁面                                                                                                                          |

## 開發約定

- 命名遵循 [NOMENCLATURE.md](./NOMENCLATURE.md)；變量/函數用繁體中文且自顯示。
- 提交前 Husky + lint-staged 會做字形轉換、Bun lint/fmt 檢查、Markdownlint。
- 每次改動跑：`bun run lint`、`bun run typecheck`、`bun run test`、`bun run build`；涉及頁面交互時跑 `bun run test:e2e`。
- 首屏體積敏感：分析頁按路由懶加載，數據按路由預加載（`dataPreloadService`），避免把 WASM/字頻塞進首頁。

## 待辦方向

- 持續對標外部輸入法評測口徑，把有價值的指標接入整句測評；第三方語料與數據優先運行時抓取，不入公開倉庫。
- 效能：長循環使用時間片讓出主線程，Worker 只負責移出主線程的重計算。
- 精簡：維持功能入口清晰，避免重複頁面與死代碼回流。
