#!/usr/bin/env bun
/**
 * Cloudflare Pages 構建模擬腳本
 *
 * 模擬 Cloudflare Pages 環境：
 * 1. 暫時移走 public/data/ 目録（模擬没有運行 bun run fetch 的情况）
 * 2. 跑型別檢查和 Bun.build 構建（Bun.$ 執行 shell 命令）
 * 3. 恢復 public/data/ 目録
 *
 * 用途：在本地測試代碼能否在没有 public/data/ 的情况下構建成功
 */

import { existsSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const rootDir = join(import.meta.dir, '..')
const publicDataDir = join(rootDir, 'public/data')
const backupDataDir = join(rootDir, 'public/data.backup')

console.log('🚀 Cloudflare Pages 構建模擬開始...\n')

const hasDataDir = existsSync(publicDataDir)
if (hasDataDir) {
  console.log('📦 暫時移走 public/data/ -> public/data.backup/')
  renameSync(publicDataDir, backupDataDir)
} else {
  console.log('ℹ️  public/data/ 目録不存在（符合 Cloudflare Pages 環境）')
}

let buildSuccess
try {
  console.log('\n🔨 運行 TypeScript 型別檢查...')
  await Bun.$`${process.execPath} check --no-script`.cwd(rootDir).env({ NODE_ENV: 'production' })

  console.log('\n📦 運行 Bun.build 構建...')
  await Bun.$`${process.execPath} scripts/build-bun.mjs`
    .cwd(rootDir)
    .env({ NODE_ENV: 'production' })

  buildSuccess = true
  console.log('\n✅ 構建成功！代碼可以在 Cloudflare Pages 環境中構建。')
} catch {
  console.error('\n❌ 構建失敗！請檢查錯誤信息。')
  buildSuccess = false
} finally {
  if (hasDataDir && existsSync(backupDataDir)) {
    console.log('\n🔄 恢復 public/data/ 目録...')
    if (existsSync(publicDataDir)) {
      rmSync(publicDataDir, { recursive: true, force: true })
    }
    renameSync(backupDataDir, publicDataDir)
    console.log('✅ public/data/ 已恢復')
  }
}

console.log('\n' + '='.repeat(60))
if (buildSuccess) {
  console.log('✅ Cloudflare Pages 構建模擬完成：成功')
  console.log('\n提示：這意味着代碼可以在 Cloudflare Pages 上正常部署')
  process.exit(0)
} else {
  console.log('❌ Cloudflare Pages 構建模擬完成：失敗')
  console.log('\n請修復以上錯誤後再試')
  process.exit(1)
}
