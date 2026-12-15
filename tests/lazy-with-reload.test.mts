/**
 * 懒加載容錯工具測試：缓存破壞 URL 與加載超時
 */
import { describe, expect, test } from 'bun:test'
import { 建立刷新URL, 限時加載 } from '../src/utils/lazyWithReload.ts'

describe('懒加載容錯', () => {
  test('刷新 URL 保留路徑、查詢參數與 hash，只覆蓋 _v', () => {
    const 新地址 = 建立刷新URL('https://example.com/yuhao-assess/analysis?tab=sentence#top', 123)
    const url = new URL(新地址)
    expect(url.pathname).toBe('/yuhao-assess/analysis')
    expect(url.searchParams.get('tab')).toBe('sentence')
    expect(url.searchParams.get('_v')).toBe('123')
    expect(url.hash).toBe('#top')

    // 已有 _v 時覆蓋而不是追加
    const 再次 = new URL(建立刷新URL(新地址, 456))
    expect(再次.searchParams.getAll('_v')).toEqual(['456'])
  })

  test('加載成功時原樣返回結果', async () => {
    const 值 = await 限時加載(async () => ({ default: 'ok' }), 1000)
    expect(值).toEqual({ default: 'ok' })
  })

  test('加載器失敗時把錯誤傳出去', async () => {
    await expect(
      限時加載(async () => {
        throw new Error('boom')
      }, 1000)
    ).rejects.toThrow('boom')
  })

  test('加載器挂住時按超時拒絕，不讓 Suspense 永遠轉圈', async () => {
    await expect(限時加載(() => new Promise<never>(() => undefined), 20)).rejects.toThrow(
      'Loading chunk timed out'
    )
  })
})
