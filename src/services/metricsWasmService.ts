/**
 * `@forfudan/yuhao-metrics` 的薄封裝：緩存碼表序列化，避免每次 WASM 呼叫
 * 都把整張碼表（10 萬字 ≈ 2.2 MB）重新 `JSON.stringify` 一遍。
 *
 * 包的 `stats/*.js` wrapper 每次呼叫都做 `JSON.stringify(Array.from(map.entries()))`；
 * 靜態重碼頁對同一張碼表呼叫 28 次、原地重算再 26 次，光序列化就花 300+ ms（實測）。
 * 這裏直接調 Rust 導出的原始 WASM 方法，傳入緩存好的 JSON 字符串；
 * 字段映射逐條照抄 wrapper，運算仍在 Rust 同一份公式——**數值同源，不改 golden**。
 */
import { getWasmModule } from '@forfudan/yuhao-metrics'

import type { 碼表型别 } from '../types'

/** 碼表 → 序列化 JSON。WeakMap：碼表被回收時 JSON 一起回收，不留内存洩漏 */
const 碼表序列化快取 = new WeakMap<object, string>()

/**
 * 與包 wrapper 内部的 `c()` 逐字等價：`Map.entries()` 的數組形態（保序）。
 * 包另匯出的 `serializeCodeTable` 也是這個形態，但每次仍重新 stringify，故不用。
 */
function 序列化碼表(碼表: 碼表型别): string {
  const 快取 = 碼表序列化快取.get(碼表)
  if (快取 !== undefined) return 快取
  const json = JSON.stringify(Array.from(碼表.entries()))
  碼表序列化快取.set(碼表, json)
  return json
}

interface 靜態重碼原始結果 {
  total_chars: number
  duplicate_count: number
  duplicate_groups: number
  duplicate_rate: number
  unique_codes: number
  duplicate_chars: number
}

export interface 靜態重碼結果 {
  totalChars: number
  duplicateCount: number
  duplicateGroups: number
  duplicateRate: number
  uniqueCodes: number
  duplicateChars: number
}

/** 對應包 `calculateStaticDuplicates`；字段映射照抄 stats/index.js 的 `w()` */
export async function 計算靜態重碼(
  碼表: 碼表型别,
  charset?: Iterable<string>
): Promise<靜態重碼結果> {
  const wasm = await getWasmModule()
  const r = wasm.static_duplicates(
    序列化碼表(碼表),
    charset ? JSON.stringify(Array.from(charset)) : null
  ) as 靜態重碼原始結果
  return {
    totalChars: r.total_chars,
    duplicateCount: r.duplicate_count,
    duplicateGroups: r.duplicate_groups,
    duplicateRate: r.duplicate_rate,
    uniqueCodes: r.unique_codes,
    duplicateChars: r.duplicate_chars,
  }
}

/** 對應包 `calculateKeyCounts`；選重鍵表缺省不折算，與 wrapper 的 `N()` 一致 */
export async function 計算按鍵計數(
  碼表: 碼表型别,
  字頻: Record<string, number>,
  選重鍵表?: object
): Promise<Record<string, number>> {
  const wasm = await getWasmModule()
  return wasm.key_counts(
    序列化碼表(碼表),
    JSON.stringify(字頻),
    選重鍵表 ? JSON.stringify(選重鍵表) : undefined
  ) as Record<string, number>
}

/** 對應包 `calculateErgoScore`；剖面名映射照抄 wrapper 的 `q()` */
export async function 計算手感評分(
  碼表: 碼表型别,
  字頻: Record<string, number>,
  剖面: 'zigen' | 'shortCode' = 'zigen',
  noZ = false
): Promise<number> {
  const wasm = await getWasmModule()
  return wasm.ergo_score(
    序列化碼表(碼表),
    JSON.stringify(字頻),
    剖面 === 'shortCode' ? 'short_code' : 'zigen',
    noZ
  )
}

/** 對應包 `calculateSingleHandMass`；默認 minLen = 4，與 wrapper 的 `C()` 一致 */
export async function 計算單手長碼(
  碼表: 碼表型别,
  字頻: Record<string, number>,
  minLen = 4
): Promise<number> {
  const wasm = await getWasmModule()
  return wasm.single_hand_mass(序列化碼表(碼表), JSON.stringify(字頻), minLen)
}
