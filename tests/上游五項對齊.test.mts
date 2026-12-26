/**
 * 對齊 hertz-hwang/Hime 與 nova-ime/nova-eval 的五項回歸測試：
 * #1 嚴格字準率（缺字句按全句皆錯計入分母）
 * #2 最長匹配詞碼鍵流（eval.rs::sentence_keys / usable_code）
 * #3 逐鍵提前上屏狀態機（auto_commit.rs）
 * #4 擴展過程增量聚合（AGGREGATE_DURING_EXPANSION_THRESHOLD=128）
 * #5 split / context 列解析與分片、帶上下文統計
 */
import { describe, expect, test } from 'bun:test'
import { 解析標註語料 } from '../src/services/corpusTsv'
import { 解析nova文本 } from '../src/services/novaEvalCorpus'
import {
  提前上屏狀態機常量,
  逐鍵提前上屏,
  type 狀態機代,
} from '../src/services/sentenceEngine/earlyCommit'
import { 整句解碼器 } from '../src/services/sentenceEngine/decoder'
import { 整句詞圖 } from '../src/services/sentenceEngine/lexicon'
import {
  評估句準率,
  取最長匹配詞碼分段,
  最大詞字數,
  可用詞碼,
} from '../src/services/sentenceEngine'
import type { 整句解碼器 as 解碼器型別 } from '../src/services/sentenceEngine'
import type { 處理後的碼表結果介面 } from '../src/types'

describe('#1 嚴格字準率對齊 nova-eval.score', () => {
  const 碼表 = {
    全碼表: new Map([
      ['甲', ['a']],
      ['乙', ['b']],
      ['丙', ['c']],
    ]),
  } as unknown as 處理後的碼表結果介面
  const 解碼器 = {
    解碼: (碼: string) => (碼 === 'ab' ? [{ 文本: '甲乙' }] : []),
    解碼含證據: () => ({ 候選: [], 證據: { prefixes: [] } }),
  } as unknown as 解碼器型別

  test('缺字句字數計入字準率分母，與 nova-eval 缺輸出按空串計分一致', async () => {
    const 結果 = await 評估句準率(解碼器, 碼表, ['甲乙', '甲乙戊'], { 提前上屏上限: 0 })
    expect(結果.句數).toBe(1)
    expect(結果.缺字句).toBe(1)
    expect(結果.字準率).toBe(100)
    expect(結果.字總數).toBe(2)
    /* 缺字句 3 字全錯：錯 3 / 總 5 = 40% */
    expect(結果.嚴格字準率).toBeCloseTo(40, 6)
    expect(結果.嚴格錯字數).toBe(3)
    expect(結果.嚴格字總數).toBe(5)
  })
})

describe('#2 最長匹配詞碼（Hime eval.rs）', () => {
  /* 詞語表：甲乙丙(abc, 首選)、甲乙(abd, 首選)、甲乙(abe, 非首選)、丁(fj)、戊(gh) */
  const 圖 = 整句詞圖.解析(
    [
      '甲乙丙\tabc',
      '甲乙\tabd',
      '甲乙丙\tabe',
      '甲乙\tabf',
      '丁\tfj',
      '戊\tgh',
      '戊\tg', // 1 鍵，低於最小詞碼鍵數
    ].join('\n')
  )

  test('從最長 ≤8 字開始匹配，且多字詞只接受 rank=1 的碼', () => {
    expect(最大詞字數).toBe(8)
    expect(可用詞碼(圖, '甲乙丙')).toBe('abc') // abe 是 rank=2，被排掉
    expect(可用詞碼(圖, '甲乙')).toBe('abd') // abf 是 rank=2
    expect(可用詞碼(圖, '戊')).toBe('gh') // g 只有 1 鍵
    expect(取最長匹配詞碼分段('甲乙丙丁', 圖)).toEqual(['abc', 'fj'])
  })

  test('單字不限名次，任何 ≥2 鍵拼法皆可用', () => {
    const 單字圖 = 整句詞圖.解析('甲\tab\n甲\tac\n乙\tbc')
    expect(可用詞碼(單字圖, '甲')).toBe('ab')
    expect(取最長匹配詞碼分段('甲乙', 單字圖)).toEqual(['ab', 'bc'])
  })

  test('任一字無可用碼則整句返回 null（缺字句）', () => {
    expect(取最長匹配詞碼分段('甲乙己', 圖)).toBeNull()
  })
})

describe('#3 逐鍵提前上屏狀態機（Hime auto_commit.rs）', () => {
  const 前綴 = (文本: string, 原始長度: number, 份額 = 0.999999) => ({
    文本,
    原始長度,
    份額,
    邊界份額: 份額,
    邊界閉合: true,
    字數: [...文本].length,
  })
  const 代 = (
    碼: string,
    前綴列: ReturnType<typeof 前綴>[],
    超: Partial<狀態機代> = {}
  ): 狀態機代 => ({
    碼,
    前綴: 前綴列,
    截斷: false,
    合併未完成尾: false,
    中性低置信: false,
    ...超,
  })

  test('首 4 鍵免疫，連續 3 代達 99.5% 才成熟提交', () => {
    const 列: 狀態機代[] = []
    for (let k = 1; k <= 8; k++) {
      列.push(代('abcdefgh'.slice(0, k), [前綴('甲乙', 2)]))
    }
    const 事件 = 逐鍵提前上屏(列)
    expect(提前上屏狀態機常量.首鍵免疫).toBe(4)
    expect(提前上屏狀態機常量.所需證據代).toBe(3)
    expect(事件.length).toBe(1)
    expect(事件[0]?.文本).toBe('甲乙')
    expect(事件[0]?.原始長度).toBe(2)
  })

  test('2 次強確認（99.999%）可提前成熟', () => {
    const 列 = [1, 2, 3, 4, 5, 6].map(k => 代('abcdef'.slice(0, k), [前綴('甲乙', 2, 0.999999)]))
    const 事件 = 逐鍵提前上屏(列)
    expect(事件.length).toBe(1)
    expect(事件[0]?.代).toBe(6)
  })

  test('束截斷時作廢證據，不提交', () => {
    const 列 = [1, 2, 3, 4, 5, 6, 7, 8].map(k =>
      代('abcdefgh'.slice(0, k), [前綴('甲乙', 2)], { 截斷: true })
    )
    expect(逐鍵提前上屏(列)).toEqual([])
  })
})

describe('#4 擴展過程增量聚合（128 門檻）', () => {
  test('追加超過 128 條狀態後按文本聚合，質量以 logsumexp 合併且代表最優', () => {
    const 解碼器 = new 整句解碼器({} as never, 整句詞圖.解析('甲\tab'))
    const 狀態 = Array.from({ length: 150 }, (_, i) => ({
      分數: -10 - (i % 5) * 0.5,
      最大名次: 1 + (i % 3),
      文本: `字${i % 7}`,
      質量: -20 - (i % 5) * 0.5,
      邊數: 1 + (i % 4),
    }))
    const 內 = 解碼器 as unknown as {
      取狀態: (n: number) => (typeof 狀態)[number]
      優於同文本: (a: (typeof 狀態)[number], b: (typeof 狀態)[number]) => boolean
      追加: (桶: { 項: number[]; 已聚合: boolean }, 序: number) => void
    }
    內.取狀態 = n => 狀態[n] as (typeof 狀態)[number]
    const 桶 = { 項: [] as number[], 已聚合: false }
    for (let i = 0; i < 狀態.length; i++) 內.追加(桶, i)
    expect(桶.已聚合).toBe(true)
    expect(桶.項).toHaveLength(7)
    expect(桶.項.map(序 => 狀態[序]?.文本).sort()).toEqual(
      Array.from({ length: 7 }, (_, i) => `字${i}`)
    )
    /* 每組代表必須是該文本中名次最小、分數最高、邊數最少者 */
    for (const 序 of 桶.項) {
      const 代表 = 狀態[序] as (typeof 狀態)[number]
      const 同組 = 狀態.filter(項 => 項.文本 === 代表.文本)
      for (const 項 of 同組) if (項 !== 代表) expect(內.優於同文本(代表, 項)).toBe(true)
    }
  })
})

describe('#5 split / context 列與分片、帶上下文統計', () => {
  test('標註語料解析保留 context 與 split，忽略列只剩 zrm/pinyin', () => {
    const 語料 = 解析標註語料(
      'id\tsplit\tdomain\tsentence\tzrm\tpinyin\tcontext\n1\teval0\t文學\t甲乙丙\tabc\tjiayibing\t上文一\n'
    )
    expect(語料).not.toBeNull()
    expect(語料?.分片).toEqual(['eval0'])
    expect(語料?.上下文).toEqual(['上文一'])
    expect(語料?.有分片).toBe(true)
    expect(語料?.有上下文).toBe(true)
    expect(語料?.忽略列).toEqual(['zrm', 'pinyin'])
  })

  test('nova-eval 解析保留 split / context，與句子等長', () => {
    const 集 = 解析nova文本(
      'id\tsplit\tdomain\tsentence\tzrm\tpinyin\tcontext\n1\teval0\t文學\t甲乙丙\tabc\tjiayibing\t上文一\n2\teval1\t新聞\t甲乙\tab\tjiayi\t\n'
    )
    expect(集.分片).toEqual(['eval0', 'eval1'])
    expect(集.上下文).toEqual(['上文一', ''])
  })

  test('傳入分片與上文時，引擎產出分片對照並把上文送進解碼器', async () => {
    const 碼表 = {
      全碼表: new Map([
        ['甲', ['a']],
        ['乙', ['b']],
      ]),
    } as unknown as 處理後的碼表結果介面
    const 收到的上下文: string[] = []
    const 解碼器 = {
      解碼: (碼: string, 上下文: string) => {
        收到的上下文.push(上下文)
        return [{ 文本: 碼 === 'ab' ? '甲乙' : '甲' }]
      },
      解碼含證據: () => ({ 候選: [], 證據: { prefixes: [] } }),
    } as unknown as 解碼器型別
    const 結果 = await 評估句準率(解碼器, 碼表, ['甲乙', '甲乙'], {
      提前上屏上限: 0,
      分片: ['eval0', 'eval1'],
      上文: ['前文一', '前文二'],
    })
    expect(結果.分片對照.map(項 => 項.名稱)).toEqual(['eval0', 'eval1'])
    expect(結果.分片對照[0]?.句準率).toBe(100)
    expect(收到的上下文).toEqual(['前文一', '前文二'])
  })
})
