#!/usr/bin/env bun
/**
 * 型別檢查：直接用 Bun check 多核心平行檢查，實測比 tsc 快 4~5 倍。
 * 本專案強制 Bun 1.4.3+，不再保留 tsc 回退分支。
 */

const 根目錄 = import.meta.dir + '/..'
const 結果 = Bun.spawnSync([process.execPath, 'check', '--no-script'], {
  cwd: 根目錄,
  stdout: 'inherit',
  stderr: 'inherit',
})
process.exit(結果.exitCode)
