/**
 * 從內置訓練語料生成 4-gram delta 重排表
 *
 * 用法：bun scripts/生成4gramDelta表.mts
 * 產物：public/data/sentence-4gram-delta.bin
 *
 * 口徑對齊 Hime 的 delta 重排：Δ = log P4(c4|c1,c2,c3) − log P3(c4|c2,c3)。
 * P3 直接取已部署的三元模型，P4 用訓練語料計數 + 向 P3 插值估計；只留 |Δ| ≥ 0.5
 * 的條目（Hime 實測剪掉小 delta 仍拿到幾乎全部收益），缺失的 4-gram 記 0。
 *
 * 訓練集與 sentence-ngram-small.hng 同一份（前 5000 句留作對照，不參與訓練），
 * 不引入外部模型/語料，也不把 nova-eval 的測試句放進來。
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { 整句語言模型 } from '../src/services/sentenceEngine/hfngmf'

const 根 = join(import.meta.dir, '..')
// 訓練語料不再入庫（不參與站點運行），生成前需自備：
// 從 https://zhuyuhao.com/yuhao-assess-data/data/sentences-zh-50k.txt 下載，或用 SENTENCE_CORPUS 指定路徑
const 語料路徑 = Bun.env.SENTENCE_CORPUS || join(根, 'public/data/sentences-zh-50k.txt')
const 模型路徑 = join(根, 'public/data/sentence-ngram-small.hng')
const 產物路徑 = join(根, 'public/data/sentence-4gram-delta.bin')

/** 向 P3 插值的強度：低頻 4-gram 不會因為一次偶然共現就得到巨大 delta */
const 插值 = 8
const 最小三元组數 = 3
const 最小_delta = 0.5
const 上限 = 300_000
/** 文件大小上限内按「顯著性 × 次數」排序，留最值得重排的條目 */

const 模型 = 整句語言模型.讀取(new Uint8Array(readFileSync(模型路徑)))
const 訓練集 = readFileSync(語料路徑, 'utf8')
  .split(/\r?\n/)
  .map(行 => 行.trim())
  .filter(Boolean)
  .slice(5000)

const 三元計數 = new Map<string, number>()
const 四元計數 = new Map<string, number>()
for (const 句 of 訓練集) {
  const 字 = [...句].filter(c => {
    const cp = c.codePointAt(0) ?? 0
    return cp > 0 && cp <= 0xffff && 模型.有詞(cp)
  })
  for (let i = 2; i < 字.length; i++) {
    const 三 = 字.slice(i - 2, i + 1).join('')
    三元計數.set(三, (三元計數.get(三) ?? 0) + 1)
  }
  for (let i = 3; i < 字.length; i++) {
    const 四 = 字.slice(i - 3, i + 1).join('')
    四元計數.set(四, (四元計數.get(四) ?? 0) + 1)
  }
}

interface 條目 {
  字: string
  delta: number
  顯著: number
}
const 候選: 條目[] = []
for (const [四, 四次] of 四元計數) {
  const 三次 = 三元計數.get(四.slice(1)) ?? 0
  if (三次 < 最小三元组數) continue
  const cp = [...四].map(c => c.codePointAt(0) ?? 0)
  const p3 = Math.exp(模型.logp(cp[1] as number, cp[2] as number, cp[3] as number))
  const p4 = (四次 + 插值 * p3) / (三次 + 插值)
  const delta = Math.log(p4) - Math.log(p3)
  if (!Number.isFinite(delta) || Math.abs(delta) < 最小_delta) continue
  候選.push({ 字: 四, delta, 顯著: Math.abs(delta) * Math.sqrt(四次) })
}
候選.sort((甲, 乙) => 乙.顯著 - 甲.顯著 || (甲.字 < 乙.字 ? -1 : 甲.字 > 乙.字 ? 1 : 0))
const 入選 = 候選.slice(0, 上限).sort((甲, 乙) => (甲.字 < 乙.字 ? -1 : 甲.字 > 乙.字 ? 1 : 0))

const 緩衝 = new ArrayBuffer(16 + 入選.length * 12)
const 視圖 = new DataView(緩衝)
const 位元組 = new Uint8Array(緩衝)
;['D', 'F', 'G', '4'].forEach((c, i) => {
  位元組[i] = c.charCodeAt(0)
})
視圖.setUint32(4, 1, true)
視圖.setUint32(8, 入選.length, true)
視圖.setFloat32(12, 插值, true)
入選.forEach((項, i) => {
  const 起 = 16 + i * 12
  const cp = [...項.字].map(c => c.codePointAt(0) ?? 0)
  for (let k = 0; k < 4; k++) 視圖.setUint16(起 + k * 2, cp[k] as number, true)
  視圖.setFloat32(起 + 8, 項.delta, true)
})
writeFileSync(產物路徑, 位元組)

console.log(`訓練語料 ${訓練集.length} 句 · 三元 ${三元計數.size} · 四元 ${四元計數.size}`)
console.log(`delta 候選 ${候選.length} → 寫入 ${入選.length} 條（|Δ| ≥ ${最小_delta}）`)
console.log(`已寫入 ${產物路徑}（${(位元組.byteLength / 1024 / 1024).toFixed(2)} MB）`)
process.exit(0)
