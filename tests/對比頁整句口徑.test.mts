/**
 * 方案對比頁「整句測評」口徑修復回歸測試
 *
 * 內置方案的靜態摘要衹存可編碼句準率，缺字句被剔除出分母；
 * 派生指標必須用摘要自帶的「句數 + 缺字句數」補算嚴格句準率與 Wilson CI，
 * 避免缺字多的方案在對比表被系統性高估。
 */
import { describe, expect, it } from 'bun:test'
import { 當前算法版本 } from '../src/services/sentenceAlgorithmVersion.ts'
import type { 整句測評摘要介面 } from '../src/services/sentenceEvaluationService.ts'
import {
  取可編碼句準率,
  取可編碼置信區間,
  取嚴格句準率,
  取嚴格置信區間,
  是否標緑最優,
  置信區間重疊,
  威爾遜區間,
} from '../src/utils/comparisonSentenceMetrics.ts'

function 造摘要(
  句數: number,
  首準率: number,
  缺字句數: number,
  置信區間: [number, number]
): 整句測評摘要介面 {
  return {
    語料: { 來源: 'nova-eval', 句數: 句數 + 缺字句數, 字數: 0, 領域數: 0, 哈希: 'test' },
    句準: {
      句數,
      首準率,
      字準率: 99,
      置信區間,
      逐字首選: null,
      提前上屏: null,
      搜索誤差: null,
    },
    全碼: {} as never,
    簡碼: {} as never,
    使用詞表: false,
    缺字句數,
    算法版本: 當前算法版本,
  }
}

describe('對比頁整句測評派生口徑', () => {
  it('缺字句計失敗：圖帕實測 598 可編碼句 + 5138 缺字句', () => {
    const 摘要 = 造摘要(598, 70.9, 5138, [67.14, 74.4])
    expect(取可編碼句準率(摘要)).toBeCloseTo(70.9, 2)
    expect(取可編碼置信區間(摘要)).toEqual([67.14, 74.4])
    expect(取嚴格句準率(摘要)).toBeCloseTo(7.39, 2)
    const 區間 = 取嚴格置信區間(摘要)
    expect(區間).not.toBeNull()
    if (區間) {
      expect(區間[0]).toBeGreaterThanOrEqual(0)
      expect(區間[1]).toBeLessThan(區間[0] + 4) // 5736 句的大樣本，區間約 6.6–8.2%
      expect(區間[1]).toBeLessThan(取可編碼置信區間(摘要)![1])
    }
  })

  it('缺字 0 時嚴格句準率與可編碼句準率一致，CI 也一致', () => {
    const 摘要 = 造摘要(5736, 96.53, 0, [96.03, 96.97])
    expect(取嚴格句準率(摘要)).toBeCloseTo(96.53, 6)
    const 嚴格 = 取嚴格置信區間(摘要)
    expect(嚴格?.[0]).toBeCloseTo(96.03, 1)
    expect(嚴格?.[1]).toBeCloseTo(96.97, 1)
  })

  it('Wilson 95% CI 與引擎同式（小樣本 100% 下界明顯低於 100）', () => {
    const [下界, 上界] = 威爾遜區間(2, 2)
    expect(下界).toBeCloseTo(34.0, 0)
    expect(上界).toBeCloseTo(100, 0)
    expect(取嚴格句準率(null)).toBeUndefined()
    expect(取嚴格置信區間(null)).toBeNull()
  })

  it('置信區間重疊判定：相鄰高分方案 CI 重疊，差距大的不重疊', () => {
    expect(置信區間重疊([90.62, 92.07], [90.34, 91.82])).toBe(true)
    expect(置信區間重疊([96.03, 96.97], [20.71, 22.84])).toBe(false)
    expect(置信區間重疊([96.03, 96.97], null)).toBe(false)
  })

  it('全列同值或單一方案不標緑，避免常數列（如救回率全 0）全體標最優', () => {
    expect(是否標緑最優([0, 0, 0, 0])).toBe(false)
    expect(是否標緑最優([96.53])).toBe(false)
    expect(是否標緑最優([])).toBe(false)
    expect(是否標緑最優([0, 0, 12.5, 0])).toBe(true)
  })

  it('新摘要帶算法版本，历史内置摘要缺失以觸發混排警示', async () => {
    expect(當前算法版本).toBe(12)
    // 內置方案 JSON 是 2026-12-16 預先算好的歷史摘要，没有算法版本字段
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const 內置 = JSON.parse(
      readFileSync(join(import.meta.dir, '..', 'public', 'schemes', 'yuhao-tupa.json'), 'utf8')
    ) as { 測評結果?: { 整句測評?: { 算法版本?: number; 缺字句數?: number } } }
    expect(內置.測評結果?.整句測評?.算法版本).toBeUndefined()
    expect(內置.測評結果?.整句測評?.缺字句數).toBe(5138)
  })
})
