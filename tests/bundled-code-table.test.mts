import { describe, expect, test } from 'bun:test'
import path from 'node:path'
import { 內置碼表清單, 取內置碼表路徑 } from '@/services/bundledCodeTableService'

const 根目錄 = path.resolve(import.meta.dir, '..')
const 碼表目錄 = path.join(根目錄, 'public', 'tables')

describe('內置碼表完整性', () => {
  test('17 份方案全部有內置碼表，且與方案索引一一對應', async () => {
    const 索引 = await Bun.file(path.join(根目錄, 'public/settings/schemes-index.json')).json()
    const 索引鍵 = new Set(索引.schemes.map((項: { key: string }) => 項.key))
    const 清單鍵 = new Set(Object.keys(內置碼表清單))
    expect(清單鍵.size).toBe(索引鍵.size)
    for (const 鍵 of 索引鍵) expect(清單鍵.has(鍵)).toBe(true)
  })

  test('每份內置碼表文件存在、字節數與哈希均與清單一致', async () => {
    const 索引 = await Bun.file(path.join(根目錄, 'public/settings/schemes-index.json')).json()
    const 哈希表 = new Map<string, string>(
      索引.schemes.map((項: { key: string; 碼表元數據: { 哈希值: string } }) => [
        項.key,
        項.碼表元數據.哈希值,
      ])
    )
    for (const [鍵, 條目] of Object.entries(內置碼表清單)) {
      const 文件 = Bun.file(path.join(碼表目錄, 條目.文件))
      expect(await 文件.exists()).toBe(true)
      expect(文件.size).toBe(條目.字節數)
      expect(條目.碼表哈希值).toBe(哈希表.get(鍵))
      expect(條目.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })

  test('內置路徑使用公開路徑前綴，未知標識符返回 null', () => {
    expect(取內置碼表路徑('yuhao-star')).toMatch(/tables\/yuhao-star\.txt$/)
    expect(取內置碼表路徑('克隆方案', 內置碼表清單['yuhao-ling']?.碼表下載鏈接)).toMatch(
      /tables\/yuhao-ling\.txt$/
    )
    expect(取內置碼表路徑('不存在的方案', 'https://example.com/unknown.txt')).toBeNull()
    expect(取內置碼表路徑(undefined)).toBeNull()
  })
})
