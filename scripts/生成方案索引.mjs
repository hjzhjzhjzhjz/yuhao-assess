#!/usr/bin/env bun
/**
 * 生成方案索引 public/settings/schemes-index.json
 *
 * 首頁方案卡片只需要 元數據 / 方案參數 / 碼表元數據，而 public/schemes/*.json 的大頭是
 * 預先算好的 測評結果（每份幾十 KB）。若首屏把 17 份完整方案全抓下來，光是這裡就
 * 300 KB（gzip）。索引只留骨架（合計約 6 KB），完整方案等用户選中時再按需加載。
 *
 * 這份索引由本腳本從 builtin-schemes.json + schemes/*.json 派生，不要手改；
 * 構建（scripts/build-bun.mjs）和 `bun run schemes-index` 都會重新生成，
 * tests/schemes-index.test.mts 會檢查它和源文件保持一致。
 */

import path from 'node:path'

const 根目錄 = path.resolve(import.meta.dir, '..')
const 方案目錄 = path.join(根目錄, 'public', 'schemes')
const 設置目錄 = path.join(根目錄, 'public', 'settings')
const 內置列表文件 = path.join(設置目錄, 'builtin-schemes.json')
const 索引文件 = path.join(設置目錄, 'schemes-index.json')

/**
 * 生成並寫入方案索引。
 * @param {{ quiet?: boolean }} 選項
 * @returns {Promise<{ 數量: number, 跳過: string[] }>}
 */
export async function 生成方案索引({ quiet = false } = {}) {
  const 內置 = JSON.parse(await Bun.file(內置列表文件).text())
  const 啟用列表 = (內置.schemes ?? []).filter(項 => 項.enabled !== false)

  const 索引項 = []
  const 跳過 = []
  for (const { key } of 啟用列表) {
    const 文件 = Bun.file(path.join(方案目錄, `${key}.json`))
    if (!(await 文件.exists())) {
      跳過.push(key)
      continue
    }
    try {
      const 方案 = await 文件.json()
      if (!方案?.元數據 || !方案?.方案參數) {
        跳過.push(key)
        continue
      }
      const 項 = {
        key,
        元數據: 方案.元數據,
        方案參數: 方案.方案參數,
        ...(方案.碼表元數據 ? { 碼表元數據: 方案.碼表元數據 } : {}),
      }
      索引項.push(項)
    } catch {
      跳過.push(key)
    }
  }

  await Bun.write(索引文件, `${JSON.stringify({ schemes: 索引項 }, null, 2)}\n`)
  if (!quiet) {
    console.log(
      `[schemes-index] 已生成 ${索引項.length} 個方案索引${跳過.length ? `，跳過 ${跳過.join('、')}` : ''}`
    )
  }
  return { 數量: 索引項.length, 跳過 }
}

if (import.meta.main) {
  const 結果 = await 生成方案索引()
  if (結果.數量 === 0) {
    console.error('[schemes-index] 沒有生成任何方案，檢查 public/schemes/*.json')
    process.exit(1)
  }
}
