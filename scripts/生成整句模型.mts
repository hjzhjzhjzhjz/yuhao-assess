/**
 * 訓練內置整句模型（HFNGMF v1）
 *
 * 用法：bun scripts/生成整句模型.mts
 * 產物：public/data/sentence-ngram-small.hng
 *
 * 語料取 Hime 的 test_sentences_50k（MIT）。前 5000 句留給測評頁做默認測試集，
 * 訓練只用其餘 45000 句，避免「訓練與測試同源」把句準率頂到 100%。
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { 訓練整句模型 } from '../src/services/sentenceEngine/trainer'

const 根 = join(import.meta.dir, '..')
// 訓練語料不再入庫（不參與站點運行），生成前需自備：
// 從 https://zhuyuhao.com/yuhao-assess-data/data/sentences-zh-50k.txt 下載，或用 SENTENCE_CORPUS 指定路徑
const 語料路徑 = Bun.env.SENTENCE_CORPUS || join(根, 'public/data/sentences-zh-50k.txt')
const 產物路徑 = join(根, 'public/data/sentence-ngram-small.hng')

const 全部 = readFileSync(語料路徑, 'utf8')
  .split(/\r?\n/)
  .map(行 => 行.trim())
  .filter(Boolean)
const 訓練集 = 全部.slice(5000)
console.log(`語料 ${全部.length} 句，訓練用 ${訓練集.length} 句`)

const 結果 = 訓練整句模型(訓練集, {
  詞表上限: 20000,
  熱區: 256,
  倍頻程: 24,
  二元保留: 48,
  三元保留: 16,
  折扣: 0.5,
  三元最小頻數: 2,
  標識: 'hime-sentence-sm',
})

writeFileSync(產物路徑, 結果.字節)
console.log('統計:', 結果.統計)
console.log(`已寫入 ${產物路徑}（${(結果.字節.byteLength / 1024 / 1024).toFixed(2)} MB）`)
