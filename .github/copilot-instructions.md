# 項目指引

> 面向 AI 協作者的簡明約定。更完整信息見 [README.md](../README.md) 與 [docs/NOMENCLATURE.md](../docs/NOMENCLATURE.md)。

## 語言與命名

- 對用户回覆與代碼註釋使用繁體中文。
- 變量、類型、函數名遵循繁體中文命名，要求具體、自顯示，不用縮寫或别名。
- 組件文件名 PascalCase；業務邏輯放 `src/services/`，狀態放 `src/atoms/`。

## 驗證命令（Bun 1.5.0）

```bash
bun run lint       # Bun 内置 lint + fmt 檢查
bun run format     # Bun 内置格式化
bun run typecheck  # Bun check 型别檢查
bun run test       # bun test 單元測試
bun run build      # typecheck + Bun.build
bun run test:e2e   # 需先 build；本機 Chrome/Edge，CI 用 Playwright Chromium
```

提交前 Husky + lint-staged 會自動做字形轉換（台灣繁體 → 大陸通規繁體）、Bun lint/fmt 檢查與 Markdownlint。

## 關鍵約定

- **路由**：`/`、`/analysis`、`/comparison`；舊路由 `/duplicate` `/static` `/dynamic` `/speed` `/heatmap` `/efficiency` `/sentence` 重定向到 `/analysis` 對應 Tab。
- **數據**：`public/data/` 數據隨倉庫提供；`bun run fetch` 從 `https://zhuyuhao.com/yuhao-assess-data/` 更新字頻、字符集與内置方案。方案索引 `public/settings/schemes-index.json` 由腳本生成，不手改。
- **碼表持久化**：原文存 IndexedDB，進站後台重算恢復；`atomWithStorage` 需等方案到位再用。
- **性能**：分析頁按路由懶加載；首屏不預載字頻/WASM；長循環用 `src/utils/yieldToMain.ts` 讓出主線程。
- **公開資源路徑**：使用 `src/utils/publicPath.ts` 的 `公開路徑()`，兼容 GitHub Pages 子路徑。
- **第三方語料**：nova-eval 等許可不明的語料運行時抓取，不入公開倉庫。
- **Ant Design 6**：避免已廢棄屬性（如 `Alert` 用 `title` 而非 `message`，`Space` 用 `orientation`）。

## 提交

- 直接用繁體中文描述修改内容，不用 `feat:`/`fix:` 前綴。
- 完成並通過驗證後直接提交推送，GitHub Actions 會自動部署 Pages。
