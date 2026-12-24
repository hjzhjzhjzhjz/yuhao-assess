# 宇浩漢字輸入法測評系統

基於 React + TypeScript 的輸入法性能測評工具，支持重碼率、動態選重、速度當量、鍵位熱力、簡碼效率、整句測評與方案對比。

在線站點：<https://hjzhjzhjzhjz.github.io/yuhao-assess/>

## 重要文檔

- **[命名規範 (NOMENCLATURE.md)](./docs/NOMENCLATURE.md)** — **必讀**，所有變量、類型、函數命名規範
- **[開發路線圖 (ROADMAP.md)](./docs/ROADMAP.md)** — 當前架構與後續計劃

## 開發須知

**本倉庫採用繁體中文命名規範**：

- 所有變量、類型、函數名使用繁體中文
- 命名要求：具體、詳細、準確、自顯示
- 禁止使用縮寫、俗稱、别名
- 詳見 [docs/NOMENCLATURE.md](./docs/NOMENCLATURE.md)

```typescript
// 正確
const 當前方案原子狀態 = atom<方案配置 | null>(null)
function 加載方案(方案鍵名: string): Promise<方案配置> { ... }

// 錯誤
const currentScheme = atom<SchemeConfig | null>(null)
function loadScheme(key: string): Promise<Config> { ... }
```

## 快速開始

需要 Bun 1.5.x（固定使用 1.5.0）。

```bash
bun install           # 安裝依賴
bun run fetch         # 下載字頻表、字符集與内置方案（開發前先跑一次）
bun run dev           # 開發模式（默認 http://localhost:3000）
bun run build         # 型别檢查 + 構建生産版本到 dist/
bun run preview       # 預覽構建産物
bun run lint          # Bun 内置 lint + fmt 檢查
bun run format        # Bun 内置格式化
bun run tc            # 字形轉換（台灣繁體 → 大陸通規繁體）
bun run test          # 單元測試（bun test）
bun run test:e2e      # 端到端檢查（用本機 Chrome/Edge，需先 bun run build）
```

環境變量：`PORT`（開發/預覽端口，默認 3000）、`BASE_PATH`（子路徑部署，如 `/yuhao-assess/`）。

## 命令行測評

把網站的重碼、動態選重、速度當量、鍵位熱力、簡碼效率等測評搬到命令行，跑的是**與網頁端同一批服務代碼**。

```bash
bun run cli <碼表文件> --scheme <方案配置.jsonc> [--format json|table] [--output 文件]
```

方案檔不存在時會生成一份帶註釋的模板然後退出，填好再跑：

```bash
bun run cli ./某方案.txt --scheme ./某方案.jsonc
# → [提示] 方案配置文件不存在，已在以下路徑生成模板文件，請填寫後重新運行
```

模板裏要填的是方案名、標識符、**最大碼長**、**編碼終止指示符列表**、**選重鍵表**。

- 碼表認 `.txt`、`.csv`、`.tsv`；分隔符與首列類型讀方案裏的 `碼表元數據`。
- **進度印在 stderr，結果印在 stdout**，所以 `> 結果.json` 不會混進進度行；也可以用 `--output`。
- `--format table` 是扁平的「路徑 ⇥ 值」，好 grep；默認 `json` 是完整結構。
- 要先有數據：`bun run fetch` 把字頻表、字符集表與内置方案拉到 `public/`。
- 它**不算連續文本當量**（那是網頁端整句測評專有的）。
- 簡碼效率的 N 值網格默認是 CLI 自己那一組（到五萬）；要與網站存檔對齊得用
  `簡碼效率N值列表`，`bun run recompute` 已經這麽做了。

## 項目結構

```text
yuhao-assess/
├── docs/                  # 命名規範、樣式指南、路線圖等
├── public/
│   ├── data/              # 字頻、字符集、整句模型與字根數據（隨倉庫提供）
│   ├── schemes/           # 内置方案 JSON
│   ├── settings/          # 内置方案列表、方案索引、當量表等配置
│   └── fonts/             # 全息字根字體
├── scripts/               # 開發/構建/數據下載/方案重算腳本
├── src/
│   ├── atoms/             # Jotai 狀態管理
│   ├── cli/               # 命令行測評入口
│   ├── components/        # React 組件
│   ├── pages/             # 頁面
│   ├── schemas/           # Zod 導入校驗
│   ├── services/          # 業務邏輯服務
│   ├── types/             # TypeScript 類型定義
│   ├── utils/             # 工具函數
│   └── workers/           # 碼表解析與整句測評 Worker
└── tests/                 # 單元測試與 e2e 腳本
```

## 技術棧

- **框架**: React 19 + TypeScript 6
- **狀態管理**: Jotai
- **UI 庫**: Ant Design 6
- **構建工具**: Bun 1.5 自帶 bundler（Bun.build）+ Bun.serve 開發/預覽服務器；離線 exe 用 `bun compile --trim` AOT 編譯（`python 打包/打包成exe.py`）
- **代碼規範**: Bun 1.5 内置 lint / fmt（`bun run lint` / `bun run format`）
- **Git Hooks**: Husky + lint-staged
- **字形轉換**: normalize-traditional-chars (GujiCC)

## 開發規範

1. **提交前自動處理** (pre-commit)：
   - 字形轉換（台灣繁體 → 大陸通規繁體）
   - Bun lint / fmt 檢查與格式化
   - Markdownlint 檢查
2. **命名規範**：嚴格遵循 [NOMENCLATURE.md](./docs/NOMENCLATURE.md)，使用標準名稱與自顯示變量名。
3. **代碼組織**：
   - 類型定義放在 `src/types/`
   - 業務邏輯放在 `src/services/`
   - UI 組件放在 `src/components/`
   - 全局狀態放在 `src/atoms/`

## License

MIT
