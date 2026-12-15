/**
 * 「候選外」口徑統一測試
 *
 * 頁面以前只看名次 ≥6，會把真實第 6 名誤標成候選外；現在以引擎的布爾標記爲準，
 * 候選外的名次記 候選上限 + 1，避免與真實第 6 名混淆。
 */
import { describe, expect, test } from 'bun:test'
import type { 整句解碼器 } from '../src/services/sentenceEngine'
import { 候選上限, 評估句準率 } from '../src/services/sentenceEngine'
import type { 處理後的碼表結果介面 } from '../src/types'

const 全碼表 = new Map([
  ['甲', ['a']],
  ['乙', ['b']],
  ['丙', ['c']],
  ['丁', ['d']],
  ['戊', ['e']],
  ['己', ['f']],
  ['庚', ['g']],
  ['辛', ['h']],
  ['壬', ['i']],
])
const 碼表 = { 全碼表 } as unknown as 處理後的碼表結果介面

const 候選 = (文本: string) => ({ 文本 })
const 解碼列表 = (碼: string) =>
  碼 === 'abcd'
    ? ['戊乙丙丁', '甲乙戊丁', '甲乙丙戊', '戊己丙丁', '戊己庚丁', '甲乙丙丁'].map(候選)
    : 碼 === 'efgh'
      ? ['戊己庚壬'].map(候選)
      : []
const 解碼器 = {
  解碼: 解碼列表,
  解碼含證據: (碼: string) => ({ 候選: 解碼列表(碼), 證據: { prefixes: [] } }),
} as unknown as 整句解碼器

describe('候選外口徑', () => {
  test('候選上限與引擎統計一致', () => {
    expect(候選上限).toBe(20)
  })

  test('第 6 名不誤標候選外，真正掉出候選才標', async () => {
    const 結果 = await 評估句準率(解碼器, 碼表, ['甲乙丙丁', '戊己庚辛'], {
      提前上屏上限: 0,
    })
    expect(結果.候選外.句數).toBe(1)
    const 第六 = 結果.錯例.find(項 => 項.句子 === '甲乙丙丁')
    const 候選外 = 結果.錯例.find(項 => 項.句子 === '戊己庚辛')
    expect(第六?.名次).toBe(6)
    expect(第六?.候選外).toBe(false)
    expect(候選外?.名次).toBe(候選上限 + 1)
    expect(候選外?.候選外).toBe(true)
  })
})
