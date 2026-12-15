import { describe, expect, test } from 'bun:test'
import path from 'node:path'
import type { 方案索引文件, 方案索引項介面 } from '../src/services/schemeService'

const 根目錄 = path.resolve(import.meta.dir, '..')
const 設置目錄 = path.join(根目錄, 'public', 'settings')
const 方案目錄 = path.join(根目錄, 'public', 'schemes')

/**
 * public/settings/schemes-index.json 是首頁方案卡片唯一的數據源。
 * 它由 scripts/生成方案索引.mjs 從 builtin-schemes.json + schemes/*.json 派生，
 * 這裏檢查它和源文件一致——改了方案文件卻忘了重新生成索引時測試會失敗。
 */
describe('方案索引與源文件一致', () => {
  test('每個啟用的內置方案都在索引裏，骨架逐字段一致', async () => {
    const 內置 = await Bun.file(path.join(設置目錄, 'builtin-schemes.json')).json()
    const 索引: 方案索引文件 = await Bun.file(path.join(設置目錄, 'schemes-index.json')).json()

    const 啟用鍵名: string[] = 內置.schemes
      .filter((s: { enabled?: boolean }) => s.enabled !== false)
      .map((s: { key: string }) => s.key)
    expect(索引.schemes.map(項 => 項.key)).toEqual(啟用鍵名)

    for (const 項 of 索引.schemes as 方案索引項介面[]) {
      const 源 = await Bun.file(path.join(方案目錄, `${項.key}.json`)).json()
      expect(項.元數據).toEqual(源.元數據)
      expect(項.方案參數).toEqual(源.方案參數)
      expect(項.碼表元數據).toEqual(源.碼表元數據)
    }
  })

  test('索引不包含 測評結果（保持輕量）', async () => {
    const 索引: 方案索引文件 = await Bun.file(path.join(設置目錄, 'schemes-index.json')).json()
    for (const 項 of 索引.schemes) {
      expect((項 as unknown as Record<string, unknown>).測評結果).toBeUndefined()
    }
  })
})
