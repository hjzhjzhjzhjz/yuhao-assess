#!/usr/bin/env bun
/**
 * 從本地 yuhao-assess-data 文件夾複製數據文件到 public/data/
 * 用於開發環境的本地數據同步。使用 Bun.file/Bun.write 原生 API。
 */

import path from 'node:path'

const LOCAL_DATA_SOURCE = path.resolve(import.meta.dir, '../../yuhao-assess-data')
const PUBLIC_DIR = path.resolve(import.meta.dir, '../public')

async function getEnabledSchemes() {
  const 設定路徑 = path.resolve(import.meta.dir, '../public/settings/builtin-schemes.json')
  if (!(await Bun.file(設定路徑).exists())) {
    console.warn('⚠️  找不到 builtin-schemes.json')
    return []
  }
  try {
    const 設定 = JSON.parse(await Bun.file(設定路徑).text())
    return 設定.schemes
      .filter(方案 => 方案.enabled)
      .map(方案 => `${方案.key}.json`)
  } catch (錯誤) {
    console.error('❌ 解析 builtin-schemes.json 失敗:', 錯誤.message)
    return []
  }
}

/** 遞歸複製目録：用 Bun.Glob 列舉，Bun.file/Bun.write 複製 */
async function copyDir(sourceDir, targetDir) {
  const glob = new Bun.Glob('**/*')
  for await (const 相對路徑 of glob.scan({ cwd: sourceDir, dot: false, onlyFiles: true })) {
    const 來源 = path.join(sourceDir, 相對路徑)
    const 目標 = path.join(targetDir, 相對路徑)
    try {
      await Bun.write(目標, Bun.file(來源))
      const 大小 = ((await Bun.file(目標).size) / 1024).toFixed(2)
      console.log(`✅ 複製: ${相對路徑} (${大小} KB)`)
    } catch (錯誤) {
      console.error(`❌ 失敗: ${相對路徑} - ${錯誤.message}`)
    }
  }
}

async function main() {
  console.log('🚀 從本地複製數據文件...')
  console.log(`📦 源路徑: ${LOCAL_DATA_SOURCE}`)
  console.log('')

  if (!(await Bun.file(path.join(LOCAL_DATA_SOURCE, 'data')).exists())) {
    // 目録存在性用 Bun.file 無法判斷空目録，退回 node:fs 的 existsSync 語義
    const { existsSync } = await import('node:fs')
    if (!existsSync(LOCAL_DATA_SOURCE)) {
      console.error('❌ 錯誤: 找不到本地數據源目録')
      console.error(`   路徑: ${LOCAL_DATA_SOURCE}`)
      console.error('')
      console.error('💡 請確保 yuhao-assess-data 與 yuhao-assess 在同一目録下')
      process.exit(1)
    }
  }

  const { existsSync } = await import('node:fs')
  for (const 子目録 of ['data', 'schemes']) {
    if (!existsSync(path.join(LOCAL_DATA_SOURCE, 子目録))) {
      console.error(`❌ 錯誤: 找不到 ${子目録} 目録`)
      process.exit(1)
    }
  }

  console.log('📦 複製 data 文件夾...')
  await copyDir(path.join(LOCAL_DATA_SOURCE, 'data'), path.join(PUBLIC_DIR, 'data'))

  console.log('')
  console.log('📦 複製 texts 文件夾...')
  const textsSource = path.join(LOCAL_DATA_SOURCE, 'texts')
  if (existsSync(textsSource)) {
    await copyDir(textsSource, path.join(PUBLIC_DIR, 'texts'))
  } else {
    console.warn('⚠️  找不到 texts 目録，跳過連續文本語料')
  }

  console.log('')
  console.log('📦 複製 schemes 文件夾...')
  const 啓用方案 = await getEnabledSchemes()
  if (啓用方案.length === 0) {
    console.warn('⚠️  没有找到啓用的方案')
  } else {
    console.log(`   找到 ${啓用方案.length} 個啓用的方案`)
    for (const 方案文件 of 啓用方案) {
      const 來源 = path.join(LOCAL_DATA_SOURCE, 'schemes', 方案文件)
      const 目標 = path.join(PUBLIC_DIR, 'schemes', 方案文件)
      if (await Bun.file(來源).exists()) {
        await Bun.write(目標, Bun.file(來源))
        const 大小 = ((await Bun.file(目標).size) / 1024).toFixed(2)
        console.log(`✅ 複製: ${方案文件} (${大小} KB)`)
      } else {
        console.error(`❌ 找不到: ${方案文件}`)
      }
    }
  }

  console.log('')
  console.log('🎉 所有文件複製完成！')
}

if (import.meta.main) {
  await main()
}
