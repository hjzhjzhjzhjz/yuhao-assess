/**
 * HFNGMF 冷三元桶查找：对齐 Hime `bucket_search`（bed5499）
 * 旧版线性插值探针在稀疏 Zipfian 桶中 overshoot 时会漏掉目标键。
 */
import { describe, expect, it } from 'bun:test'
import { 整句語言模型, 寫入模型 } from '../src/services/sentenceEngine/hfngmf.ts'

const 熱區 = 3
const prev1 = 5
const 詞表 = [0, 0x0002, 0x0003, ...Array.from({ length: 1006 }, (_, i) => 0x4e00 + i)]

function 建模型(older鍵列: number[]): 整句語言模型 {
  const 三元行 = new Map<number, { 後繼: Map<number, number>; λ: number }>()
  for (const older of older鍵列)
    三元行.set((older << 16) | prev1, { 後繼: new Map([[10, 0.5]]), λ: 0.5 })
  const 字節 = 寫入模型({
    詞表,
    一元: new Float64Array(詞表.length).fill(0.001),
    二元行: new Map(),
    三元行,
    熱區,
    倍頻程: 8,
    構建標識: 'test',
    元數據: '',
  })
  return 整句語言模型.讀取(字節)
}

interface 私有模型 {
  段: Int32Array
  桶查找: (鍵起: number, 低: number, 高: number, 目標: number) => number | null
  取三元引用: (a: number, b: number) => number
}

function 私有(模型: 整句語言模型): 私有模型 {
  return 模型 as unknown as 私有模型
}

describe('HFNGMF 冷三元桶查找', () => {
  it('稀疏桶插值 overshoot 的目标不丢失（Hime bed5499 回归）', () => {
    // keys = [3, 1000, 1001, 1002, 1003]；旧插值对 1000 探测到 1002 后只向右扫，静默漏检
    const 鍵列 = [3, 1000, 1001, 1002, 1003]
    const 模型 = 建模型(鍵列)
    const 內 = 私有(模型)
    for (const older of 鍵列) expect(內.取三元引用(older, prev1)).toBeGreaterThan(0)
    expect(內.取三元引用(999, prev1)).toBe(0)
    expect(內.取三元引用(1004, prev1)).toBe(0)
    expect(內.取三元引用(4, prev1)).toBe(0)

    // 命中后 logp 确实使用三元插值（0.5 + 0.5·p2 > p2）
    const 目標cp = 詞表[10] as number
    const 命中 = 模型.logp(詞表[1000] as number, 詞表[prev1] as number, 目標cp)
    const 未命中 = 模型.logp(詞表[999] as number, 詞表[prev1] as number, 目標cp)
    expect(命中).toBeGreaterThan(未命中)
  })

  it('覆盖首/末/单元素/越界/缺失键，与线性扫描逐项一致', () => {
    for (const 鍵列 of [
      [3],
      [3, 1000],
      [3, 1000, 1001, 1002, 1003],
      [3, 4, 5, 6, 1000],
      Array.from({ length: 60 }, (_, i) => 3 + i * 17),
    ]) {
      const 模型 = 建模型(鍵列)
      const 內 = 私有(模型)
      const 低 = (模型 as unknown as { u32: (o: number) => number }).u32(
        (內.段[3] as number) + prev1 * 4
      )
      const 高 = (模型 as unknown as { u32: (o: number) => number }).u32(
        (內.段[3] as number) + (prev1 + 1) * 4
      )
      const 鍵起 = 內.段[8] as number
      for (let 目標 = 0; 目標 <= 1020; 目標++) {
        const 期望 = 鍵列.indexOf(目標)
        const 期望位 = 期望 < 0 ? null : 低 + 期望
        expect(內.桶查找(鍵起, 低, 高, 目標)).toBe(期望位)
      }
    }
  })
})
