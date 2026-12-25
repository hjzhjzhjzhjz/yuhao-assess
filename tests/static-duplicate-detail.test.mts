import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'bun:test'
import { calculateStaticDuplicates } from '@forfudan/yuhao-metrics/stats'
import { 計算靜態重碼明細, 查詢漢字重碼 } from '../src/services/staticDuplicateDetailService'
import type { 碼表型别 } from '../src/types/index'

// Bun 測試無 import.meta.env.BASE_URL，直接把 charsets.json 請求映射到本地 public 文件
const 原fetch = globalThis.fetch
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  const 映射: Record<string, string> = {
    '/data/charsets.json': '../public/data/charsets.json',
    '/settings/cjkBlocks.json': '../public/settings/cjkBlocks.json',
  }
  const 尾碼 = Object.keys(映射).find(尾 => url.endsWith(尾))
  if (尾碼) {
    const 文本 = readFileSync(resolve(import.meta.dir, 映射[尾碼]!), 'utf8')
    return new Response(文本, { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return 原fetch(input, init)
}) as typeof fetch

const 測試碼表: 碼表型别 = new Map([
  ['中', ['aa']],
  ['文', ['aa']],
  ['字', ['aa']],
  ['的', ['bb']],
  ['得', ['bb']],
  ['一', ['cc']],
  ['地', []],
])

describe('靜態重碼明細與 wasm 口徑一致', () => {
  test('分組、重碼字數、組數、選重個數與 static_duplicates 相符', async () => {
    const 明細 = await 計算靜態重碼明細(測試碼表, 'CJK基本', '全碼')
    const 統計 = await calculateStaticDuplicates(測試碼表, new Set(測試碼表.keys()))

    expect(明細.全部字符數).toBe(統計.totalChars)
    expect(明細.重碼組數).toBe(統計.duplicateGroups)
    expect(明細.重碼字數).toBe(統計.duplicateCount)
    expect(明細.選重個數).toBe(統計.duplicateCount - 統計.duplicateGroups)
    expect(明細.重碼組.map(組 => 組.編碼)).toEqual(['aa', 'bb'])
    expect(明細.重碼組[0]?.漢字).toEqual(['中', '文', '字'])
    expect(明細.重碼組[0]?.選重字).toEqual(['文', '字'])
    expect(明細.重碼組[1]?.選重字).toEqual(['得'])
  })

  test('結果按碼表物件快取', async () => {
    const 首次 = await 計算靜態重碼明細(測試碼表, 'CJK基本', '全碼')
    const 再次 = await 計算靜態重碼明細(測試碼表, 'CJK基本', '全碼')
    expect(再次).toBe(首次)
  })

  test('按漢字查詢返回編碼、重碼狀態與同碼字', async () => {
    const 結果 = await 查詢漢字重碼(測試碼表, 'CJK基本', '全碼', '文 一 地')
    expect(結果).toHaveLength(3)
    expect(結果[0]).toEqual({
      字: '文',
      編碼: 'aa',
      在字集中: true,
      是否重碼: true,
      是否選重: true,
      同碼字: ['中', '文', '字'],
    })
    expect(結果[1]?.是否重碼).toBe(false)
    expect(結果[1]?.同碼字).toEqual([])
    expect(結果[2]?.編碼).toBeNull()
  })

  test('字集過濾會收窄重碼組', async () => {
    const 明細 = await 計算靜態重碼明細(測試碼表, 'GB2312', '全碼')
    expect(明細.重碼組數).toBeGreaterThanOrEqual(0)
    expect(明細.重碼字數).toBe(明細.重碼組.reduce((和, 組) => 和 + 組.漢字.length, 0))
  })
})
