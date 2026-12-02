/**
 * 字根手感診斷：舊版持久化數據字段遷移測試（bun:test）
 *
 * 舊版結果用台灣字形「別」（類別／類別統計），現行代碼用「别」（類别／類别統計）。
 * pre-commit 會把源碼里的「別」改成「别」，但已存 localStorage 的旧結果不改，
 * 讀取時必須遷移，否則頁面崩潰。
 *
 *   bun test tests/fingering-migration.test.mts
 */
import { describe, expect, it } from 'bun:test'
import { 遷移舊字段 } from '../src/atoms/fingeringDiagnosis.ts'

// 用碼點構造舊鍵，避免本測試文件里的「別」被 pre-commit 改寫
const 舊別 = String.fromCharCode(0x5225)
const 舊類 = String.fromCharCode(0x985e) // 類

describe('遷移舊字段', () => {
  it('把舊鍵「類別統計」遷移到現行鍵「類别統計」，值不變', () => {
    const 舊統計 = { 大跨: { 加權頻率: 0.03, 出現字符數: 2 } }
    const 舊結果 = { [`${舊類}${舊別}統計`]: 舊統計, 命中字符數: 5 }
    const 新結果 = 遷移舊字段(舊結果) as Record<string, unknown>

    expect(新結果['類别統計']).toEqual(舊統計)
    expect(新結果[`${舊類}${舊別}統計`]).toBeUndefined()
    expect(新結果.命中字符數).toBe(5)
  })

  it('把鍵對明細里的舊鍵「類別」遷移到「類别」，嵌套数组也處理', () => {
    const 舊結果 = {
      鍵對明細: [
        { 鍵對: 'qz', [`${舊類}${舊別}`]: ['錯手'], 示例字符: ['七'] },
        { 鍵對: 'as', [`${舊類}${舊別}`]: ['大跨'], 示例字符: [] },
      ],
    }
    const 新結果 = 遷移舊字段(舊結果) as {
      鍵對明細: Array<Record<string, unknown>>
    }

    expect(新結果.鍵對明細[0]?.類别).toEqual(['錯手'])
    expect(新結果.鍵對明細[0]?.[`${舊類}${舊別}`]).toBeUndefined()
    expect(新結果.鍵對明細[1]?.類别).toEqual(['大跨'])
  })

  it('完整旧结果迁移后不再有舊鍵，且已是新格式的键保持不變', () => {
    const 舊別鍵 = `${舊類}${舊別}`
    const 舊結果 = {
      字頻來源: '北語簡體字頻',
      全碼: {
        [`${舊別鍵}統計`]: {
          大跨: { 加權頻率: 0.1, 出現字符數: 3 },
          小跨: { 加權頻率: 0, 出現字符數: 0 },
        },
        鍵對明細: [{ 鍵對: 'qz', [舊別鍵]: ['錯手'], 加權頻率: 0.02 }],
      },
      類别統計: { 大跨: { 加權頻率: 0, 出現字符數: 0 } }, // 已是新格式
    }
    const 新結果 = JSON.stringify(遷移舊字段(舊結果))

    expect(新結果).not.toContain(舊別)
    expect(新結果).toContain('類别統計')
    expect(新結果).toContain('"類别"')
  })

  it('非对象值原樣返回', () => {
    expect(遷移舊字段(null)).toBeNull()
    expect(遷移舊字段(42)).toBe(42)
    expect(遷移舊字段('類別')).toBe('類別')
  })
})
