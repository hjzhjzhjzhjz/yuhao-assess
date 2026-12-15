/**
 * 4-gram delta 重排表（`sentence-4gram-delta.bin`）
 *
 * Hime 的做法：Δ = log P4 − log P3，只重排 top5 候選就能拿到几乎全部收益。
 * 表由 `scripts/生成4gramDelta表.mts` 從内置訓練語料生成，與本站三元模型同源；
 * 這裏只負責解碼二進制與打分，缺失的四元組記 0，不改動候選的原始分數。
 */

import { 公開路徑 } from '../../utils/publicPath'

export const 四元Delta文件 = '/data/sentence-4gram-delta.bin'
/** 只重排前 N 候選：Hime 實測 top5 已拿滿收益，往後重排只增加抖動 */
export const delta重排上限 = 5

export interface 四元Delta表 {
  取值(文本: string): number
  /** 命中數（打分時順便計，用来在頁面上區分「表没載入」和「命中爲 0」） */
  命中數: number
  get 條目數(): number
}

let 表請求: Promise<四元Delta表 | null> | null = null

/** 按需加載；數據不入倉庫不光是體積，也避免訓練語料被當成測評語料打包 */
export function 加載4gramDelta表(): Promise<四元Delta表 | null> {
  if (!表請求) {
    表請求 = (async () => {
      try {
        const 響應 = await fetch(公開路徑(四元Delta文件))
        if (!響應.ok) return null
        const 位元組 = new Uint8Array(await 響應.arrayBuffer())
        if (位元組.length < 16) return null
        const 視圖 = new DataView(位元組.buffer, 位元組.byteOffset, 位元組.byteLength)
        if (
          位元組[0] !== 0x44 ||
          位元組[1] !== 0x46 ||
          位元組[2] !== 0x47 ||
          位元組[3] !== 0x34 ||
          視圖.getUint32(4, true) !== 1
        ) {
          return null
        }
        const 條目數 = 視圖.getUint32(8, true)
        if (條目數 <= 0 || 位元組.length < 16 + 條目數 * 12) return null
        const 表 = new Map<string, number>()
        for (let i = 0; i < 條目數; i++) {
          const 起 = 16 + i * 12
          const 字 = String.fromCharCode(
            視圖.getUint16(起, true),
            視圖.getUint16(起 + 2, true),
            視圖.getUint16(起 + 4, true),
            視圖.getUint16(起 + 6, true)
          )
          表.set(字, 視圖.getFloat32(起 + 8, true))
        }
        return {
          取值: (文本: string) => {
            const 字列 = [...文本]
            let 和 = 0
            for (let i = 0; i + 4 <= 字列.length; i++) {
              const 值 = 表.get(字列.slice(i, i + 4).join(''))
              if (值 === undefined) continue
              和 += 值
            }
            return 和
          },
          命中數: 0,
          get 條目數() {
            return 表.size
          },
        }
      } catch {
        return null
      }
    })()
    表請求.catch(() => {
      表請求 = null
    })
  }
  return 表請求
}

/** 供測試與主線程直接使用：也能從一份 Map 造表 */
export function 建立4gramDelta表(條目: Iterable<[string, number]>): 四元Delta表 {
  const 表 = new Map(條目)
  return {
    取值: (文本: string) => {
      const 字列 = [...文本]
      let 和 = 0
      for (let i = 0; i + 4 <= 字列.length; i++) {
        const 值 = 表.get(字列.slice(i, i + 4).join(''))
        if (值 === undefined) continue
        和 += 值
      }
      return 和
    },
    命中數: 0,
    get 條目數() {
      return 表.size
    },
  }
}
