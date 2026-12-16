/**
 * 結果緩存鍵測試：任何會改變數字的輸入都必須換鍵，
 * 否則用户會看到「换碼表但指標没變」這種最難查的錯。
 */
import { describe, expect, test } from 'bun:test'
import { 生成測評緩存鍵 } from '../src/services/sentenceCache'

const 基準 = {
  碼表指紋: 'a'.repeat(64),
  語料哈希: '56abc452',
  領域哈希: '0f3a1b2c',
  方案標識符: 'tiger',
  選重鍵表: { '2': ';', '3': "'" },
  當量表命中: true,
}

describe('測評結果緩存鍵', () => {
  test('同一組參數得到同一個鍵', () => {
    expect(生成測評緩存鍵({ ...基準 })).toBe(生成測評緩存鍵({ ...基準 }))
  })

  test('碼表、語料、領域、方案、選重鍵表與當量表任一變化都換鍵', () => {
    const 原 = 生成測評緩存鍵(基準)
    const 變化 = [
      { 碼表指紋: 'b'.repeat(64) },
      { 語料哈希: 'deadbeef' },
      { 領域哈希: 'cafebabe' },
      { 方案標識符: 'other' },
      { 選重鍵表: { '2': ',', '3': '.' } },
      { 當量表命中: false },
      { delta主排序: true },
    ]
    for (const 改動 of 變化) {
      expect(生成測評緩存鍵({ ...基準, ...改動 })).not.toBe(原)
    }
  })
})
