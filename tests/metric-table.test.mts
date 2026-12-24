import { describe, expect, test } from 'bun:test'
import {
  計算分層指標表,
  生成指標明細,
  生成當量明細,
  type 手感指標,
} from '../src/services/metricTableService.ts'
import type { 碼表型别 } from '../src/types/index.ts'

const 空當量表: Record<string, number> = {}

function 造表(項: Array<[string, string, number]>, 層級 = [1, 2, 3]) {
  const 碼表: 碼表型别 = new Map(項.map(([文本, 編碼]) => [文本, [編碼]]))
  const 字頻 = Object.fromEntries(項.map(([文本, , 頻率]) => [文本, 頻率]))
  return 計算分層指標表({ 類型: '一字全碼', 碼表, 字頻, 當量表: 空當量表, 層級列表: 層級 })
}

describe('分層指標表：效率', () => {
  test('按詞頻層級統計碼長數量與加權平均碼長', () => {
    const 表 = 造表([
      ['甲', 'ab', 0.5],
      ['乙', 'abc', 0.3],
      ['丙', 'a', 0.2],
    ])
    const [前1, 前2, 全部, 加權] = 表.層級

    expect(前1?.效率數量).toEqual([0, 1, 0])
    expect(前1?.加權碼長).toBeCloseTo(2)
    expect(前2?.效率數量).toEqual([0, 1, 1])
    expect(前2?.加權碼長).toBeCloseTo((0.5 * 2 + 0.3 * 3) / 0.8)
    expect(全部?.效率數量).toEqual([1, 1, 1])
    expect(全部?.加權碼長).toBeCloseTo((0.5 * 2 + 0.3 * 3 + 0.2) / 1)
    expect(加權?.效率占比).toEqual([0.2, 0.5, 0.3])
  })

  test('選重數字與上屏符不計入碼長，但選重鍵計入實際鍵串', () => {
    const 表 = 造表([['甲', 'ab2_', 1]])
    expect(表.單位項[0]?.碼長).toBe(2)
    expect(表.單位項[0]?.編碼).toBe('ab;')
    expect(表.單位項[0]?.選重位次).toBe(2)
    expect(表.層級[0]?.效率數量).toEqual([0, 1])
  })

  test('空碼表與全零字頻返回空結果', () => {
    expect(造表([]).單位項).toEqual([])
    expect(造表([['甲', 'ab', 0]]).層級[0]?.數量).toBe(0)
  })
})

describe('分層指標表：離散', () => {
  test('同碼非首選計為選重，按純編碼長度分桶', () => {
    const 表 = 造表([
      ['甲', 'ab', 0.5],
      ['乙', 'ab2', 0.3],
      ['丙', 'c', 0.2],
    ])
    const 全部 = 表.層級.find(x => x.名稱 === '全部')
    expect(全部?.離散數量).toEqual([0, 1])
    expect(全部?.選重詞數).toBe(1)
    expect(全部?.選重率).toBeCloseTo(0.3)
    expect(表.加權.離散占比).toEqual([0, 0.3])
  })

  test('首選與選重標記缺失時，按同碼組字頻最高者兜底判定', () => {
    const 表 = 造表([
      ['甲', 'ab', 0.2],
      ['乙', 'ab', 0.5],
    ])
    expect(表.單位項.find(x => x.文本 === '乙')?.是選重).toBe(false)
    expect(表.單位項.find(x => x.文本 === '甲')?.是選重).toBe(true)
    expect(表.加權.選重率).toBeCloseTo(0.2 / 0.7)
  })
})

describe('分層指標表：手感與當量', () => {
  test('同手、大跨與三連按實際鍵串加權統計', () => {
    const 表 = 造表([
      ['甲', 'qz', 0.4],
      ['乙', 'qqq', 0.6],
    ])
    const 全部 = 表.層級.find(x => x.名稱 === '全部')
    expect(全部?.手感次數.同手).toBeCloseTo(0.4 * 1 + 0.6 * 2)
    expect(全部?.手感次數.大跨).toBeCloseTo(0.4)
    expect(全部?.手感次數.三連).toBeCloseTo(0.6)
    expect(全部?.手感占比.同手).toBeCloseTo((0.4 + 1.2) / (0.4 + 1.2))
  })

  test('當量只統計命中的相鄰鍵對，並按字頻加權', () => {
    const 碼表: 碼表型别 = new Map([
      ['甲', ['ab2']],
      ['乙', ['xy']],
    ])
    const 表 = 計算分層指標表({
      類型: '一字全碼',
      碼表,
      字頻: { 甲: 0.75, 乙: 0.25 },
      當量表: { ab: 1, 'b;': 3 },
      層級列表: [1, 2],
    })
    expect(表.層級[0]?.當量).toBeCloseTo(2)
    expect(表.層級[1]?.當量).toBeCloseTo(2)
  })

  test('沒有命中當量表時返回 null，不伪装成 0', () => {
    const 表 = 造表([['甲', 'ab', 1]])
    expect(表.層級[0]?.當量).toBeNull()
  })
})

describe('分層指標表：範圍與明細', () => {
  test('多字全碼只保留長度大於 1 的詞', () => {
    const 碼表: 碼表型别 = new Map([
      ['甲', ['ab']],
      ['我們', ['abcd']],
    ])
    const 表 = 計算分層指標表({
      類型: '多字全碼',
      碼表,
      字頻: { 甲: 0.4, 我們: 0.6 },
      當量表: 空當量表,
      層級列表: [1],
    })
    expect(表.單位項.map(x => x.文本)).toEqual(['我們'])
  })

  test('效率、離散、手感明細按層級與子列過濾', () => {
    const 表 = 造表([
      ['甲', 'ab', 0.5],
      ['乙', 'ab2', 0.3],
      ['丙', 'qz', 0.2],
    ])
    expect(生成指標明細(表, '前 2', '效率', 2).map(x => x.文本)).toEqual(['甲', '乙'])
    expect(生成指標明細(表, '全部', '離散', 2).map(x => x.文本)).toEqual(['乙'])
    expect(生成指標明細(表, '全部', '手感', '大跨' as 手感指標).map(x => x.文本)).toEqual(['丙'])
  })

  test('當量明細逐鍵對輸出，可追溯到字詞', () => {
    const 碼表: 碼表型别 = new Map([['甲', ['ab2']]])
    const 表 = 計算分層指標表({
      類型: '一字全碼',
      碼表,
      字頻: { 甲: 1 },
      當量表: { ab: 1, 'b;': 3 },
      層級列表: [1],
    })
    const 明細 = 生成當量明細(表, '前 1')
    expect(明細.map(x => [x.文本, x.鍵對, x.當量])).toEqual([
      ['甲', 'ab', 1],
      ['甲', 'b;', 3],
    ])
  })
})
