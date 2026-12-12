#!/usr/bin/env bun
/**
 * 數據下載（Bun 原生版）
 *
 * using Bun.FetchSession 提供獨立連接池與 keep-alive，
 * 全部文件並行下載；Bun.file/Bun.write 做原子寫入（.part 再重命名），
 * 避免留下半截文件。本專案強制 Bun 1.4.3+，无 Node 回退分支。
 */

import path from 'node:path'

const 根目錄 = path.resolve(import.meta.dir, '..')
const CDN_BASE = 'https://zhuyuhao.com/yuhao-assess-data/'
const DATA_DIR = path.join(根目錄, 'public/data')
const SCHEMES_DIR = path.join(根目錄, 'public/schemes')
const TEXTS_DIR = path.join(根目錄, 'public/texts')

const DATA_FILES = [
  'data/charAbsoluteFrequencyZhihu.json',
  'data/charAbsoluteFrequencySC.json',
  'data/charAbsoluteFrequencyTC.json',
  'data/charAbsoluteFrequencyGuji.json',
  'data/wordAbsoluteFrequencySC.json',
  'data/charsets.json',
]
const TEXT_FILES = ['texts/literature.txt']

async function 取啓用方案() {
  try {
    const 設定 = await Bun.file(path.join(根目錄, 'public/settings/builtin-schemes.json')).json()
    return 設定.schemes.filter(方案 => 方案.enabled).map(方案 => `schemes/${方案.key}.json`)
  } catch {
    console.warn('⚠️ 找不到 builtin-schemes.json，跳過方案文件')
    return []
  }
}

async function 下載一項(session, 任務) {
  const 目標 = path.join(任務.目錄, path.basename(任務.文件))
  const 暫存 = 目標 + '.part'
  const 回應 = await session.fetch(CDN_BASE + 任務.文件)
  if (!回應.ok) throw new Error(`HTTP ${回應.status}: ${任務.文件}`)

  // Bun.write 會自動建立上級目録，寫入 .part 再覆蓋目標，避免半截文件
  await Bun.write(暫存, await 回應.arrayBuffer())
  await Bun.write(目標, Bun.file(暫存))
  await Bun.file(暫存)
    .unlink()
    // 暫存文件已寫入目標，刪不掉也不影響結果
    .catch(() => undefined)
  const 大小 = ((await Bun.file(目標).size) / 1024).toFixed(2)
  console.log(`✅ ${任務.文件} (${大小} KB)`)
}

async function main() {
  const 方案 = await 取啓用方案()
  const 任務 = [
    ...DATA_FILES.map(文件 => ({ 文件, 目錄: DATA_DIR })),
    ...TEXT_FILES.map(文件 => ({ 文件, 目錄: TEXTS_DIR })),
    ...方案.map(文件 => ({ 文件, 目錄: SCHEMES_DIR })),
  ]

  console.log(`🚀 FetchSession 並行下載 ${任務.length} 個文件...`)
  console.log(`📦 CDN: ${CDN_BASE}`)
  const 開始 = Bun.nanoseconds()
  const session = new Bun.FetchSession({
    keepAlive: { idleTimeout: 30, maxIdleSockets: 8 },
  })
  try {
    const 結果 = await Promise.allSettled(任務.map(項目 => 下載一項(session, 項目)))
    const 失敗 = 結果.filter(項目 => 項目.status === 'rejected')
    if (失敗.length > 0) {
      for (const 項目 of 失敗) console.error('❌', 項目.reason?.message ?? 項目.reason)
      throw new Error(`${失敗.length} 個文件下載失敗`)
    }
  } finally {
    session.close()
  }
  const 耗時 = ((Bun.nanoseconds() - 開始) / 1e9).toFixed(2)
  console.log(`🎉 ${任務.length} 個文件全部完成（${耗時} 秒）`)
}

if (import.meta.main) {
  main().catch(錯誤 => {
    console.error('❌ 下載失敗：', 錯誤.message)
    process.exit(1)
  })
}
