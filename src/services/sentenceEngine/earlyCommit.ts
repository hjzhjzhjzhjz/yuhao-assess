/**
 * 逐鍵提前上屏狀態機（移植自 Hime `crates/hime-core/src/sentence/auto_commit.rs`）
 *
 * 本站原有的「一次性提前上屏」是在完整鍵流上取 `份額 ≥ 99.5%` 的最長前綴，
 * 只看最後一代的後驗，没有「連續幾代才算成熟」與「截斷時禁止提交」的制約。
 * Hime 的自動上屏是逐鍵狀態機：每個前綴按 `(文本, 原始碼長)` 攢證據代，
 * 連續 3 代達 99.5% 或 2 代達 99.999% 才成熟，首 4 鍵免疫，中性代最多容忍 3 次，
 * 束截斷時作廢證據（近上限 59 鍵時放寬到 90% 兜底以免按鍵漏給宿主）。
 *
 * 這裏把純狀態機獨立出來，由 `評估句準率` 用逐代解碼的證據驅動；
 * 與一次性口徑並列對照，不覆蓋原有指標。
 */

/** Hime `sentence/mod.rs::config` 常量，逐項對齊 */
export const 提前上屏狀態機常量 = {
  最大原始碼長: 64,
  最低份額: 0.995,
  強確認份額: 0.99999,
  閉合邊界份額: 0.99999,
  所需證據代: 3,
  所需強證據: 2,
  最大中性間隔: 3,
  提交後保留鍵數: 3,
  首鍵免疫: 4,
  近上限代數: 5,
  近上限最低份額: 0.9,
} as const

export interface 前綴證據項 {
  文本: string
  原始長度: number
  份額: number
  邊界份額: number
  邊界閉合: boolean
  字數: number
}

/** 一代（敲完一個鍵）的解碼證據快照 */
export interface 狀態機代 {
  /** 該代累計鍵流 */
  碼: string
  前綴: 前綴證據項[]
  /** 束/證據池是否截斷（`confidenceTruncated`） */
  截斷: boolean
  /** 是否合併了未完成碼尾（`mergedIncompleteTail`） */
  合併未完成尾: boolean
  /** 是否低置信代（`neutralLowConfidence`） */
  中性低置信: boolean
  /** 可見候選路徑上的邊界集合，鍵爲 `${原始長度}\u001F${文本}` */
  可見邊界?: Set<string>
}

export interface 提交事件 {
  /** 提交時已敲的鍵數 */
  代: number
  文本: string
  原始長度: number
  字數: number
}

interface 追蹤器 {
  文本: string
  字數: number
  原始長度: number
  證據代: number
  強證據: number
  間隔: number
  末份額: number
}

function 鍵(文本: string, 原始長度: number): string {
  return `${文本}\u001F${原始長度}`
}

function 追蹤器更優(甲: 追蹤器, 乙: 追蹤器): boolean {
  if (甲.字數 !== 乙.字數) return 甲.字數 > 乙.字數
  if (甲.末份額 !== 乙.末份額) return 甲.末份額 > 乙.末份額
  return 甲.原始長度 < 乙.原始長度
}

function 公共前綴字數(甲: string, 乙: string): number {
  const 甲字 = [...甲]
  const 乙字 = [...乙]
  let 數 = 0
  while (數 < 甲字.length && 數 < 乙字.length && 甲字[數] === 乙字[數]) 數 += 1
  return 數
}

function 找前綴(前綴: 前綴證據項[], 文本: string, 原始長度: number): 前綴證據項 | undefined {
  return 前綴.find(項 => 項.文本 === 文本 && 項.原始長度 === 原始長度)
}

/** 出現更優的分歧前綴（共同詞幹但走法不同）時作廢舊追蹤器 */
function 前綴矛盾(器: 追蹤器, 前綴: 前綴證據項[]): boolean {
  if (前綴.length === 0) return false
  const 自身 = 找前綴(前綴, 器.文本, 器.原始長度)
  const 自身份額 = 自身?.份額 ?? 0
  for (const 項 of 前綴) {
    if (!項.文本 || 項.文本 === 器.文本) continue
    if (器.文本.startsWith(項.文本) || 項.文本.startsWith(器.文本)) continue
    const 詞幹 = 公共前綴字數(項.文本, 器.文本)
    if (詞幹 > 0 && 詞幹 < 器.字數 && (自身 === undefined || 項.份額 > 自身份額)) return true
  }
  return false
}

/** 中性代：保留未被矛盾的追蹤器但不計證據，最多容忍 `最大中性間隔` 代 */
function 保留中性代(追蹤器: Map<string, 追蹤器>, 前綴: 前綴證據項[]): void {
  for (const [k, 器] of [...追蹤器]) {
    if (前綴矛盾(器, 前綴)) {
      追蹤器.delete(k)
      continue
    }
    const 當前 = 找前綴(前綴, 器.文本, 器.原始長度)
    if (!當前) {
      追蹤器.delete(k)
      continue
    }
    器.間隔 += 1
    if (器.間隔 > 提前上屏狀態機常量.最大中性間隔) {
      追蹤器.delete(k)
    } else {
      器.末份額 = 當前.份額
    }
  }
}

/**
 * 餵入逐代證據，返回所有自動提交事件（按時間順序）。
 * 空碼提交（`empty-code commit`）屬在線糾錯路徑，離線全鍵流重放不建模。
 */
export function 逐鍵提前上屏(代列: 狀態機代[]): 提交事件[] {
  const C = 提前上屏狀態機常量
  const 提交列: 提交事件[] = []
  let 追蹤器 = new Map<string, 追蹤器>()
  let 上代碼 = ''
  let 上次提交碼長 = 0
  /* 離線重放喂的是完整鍵流，而 Hime 提交後會把已消費的鍵從 input 緩衝移除、
     只保留未consumed 的尾巴。記録已提交碼長，避免同一前綴被重複提交兩次。 */
  let 已提交碼長 = 0

  const 重置證據 = () => {
    追蹤器 = new Map()
    上代碼 = ''
  }

  const 提交 = (碼: string, 文本: string, 原始長度: number, 字數: number, 代序: number) => {
    提交列.push({ 代: 代序, 文本, 原始長度, 字數 })
    上次提交碼長 = 原始長度
    已提交碼長 = Math.max(已提交碼長, 原始長度)
    重置證據()
  }

  const 成熟前綴 = (代: 狀態機代): boolean => {
    const 碼 = 代.碼
    const 近上限 = 碼.length >= C.最大原始碼長 - C.近上限代數
    const 所需代 = 近上限 ? 1 : C.所需證據代
    let 最佳: 追蹤器 | null = null
    for (const 器 of 追蹤器.values()) {
      const 成熟 = 器.證據代 >= 所需代 || 器.強證據 >= C.所需強證據
      const 合適 =
        器.原始長度 > 已提交碼長 &&
        器.原始長度 <= 碼.length &&
        碼.length >= 器.原始長度 + C.提交後保留鍵數 &&
        器.字數 > 0
      if (成熟 && 合適 && (最佳 === null || 追蹤器更優(器, 最佳))) 最佳 = 器
    }
    if (!最佳) return false
    if (!近上限 && 碼.length < 上次提交碼長 + C.提交後保留鍵數) return false
    提交(碼, 最佳.文本, 最佳.原始長度, 最佳.字數, 碼.length)
    return true
  }

  const 近上限兜底 = (代: 狀態機代): void => {
    const 碼 = 代.碼
    const 上限 = 碼.length - C.提交後保留鍵數
    if (碼.length < C.最大原始碼長 - C.近上限代數 || 上限 < 1) return
    let 最深: 前綴證據項 | null = null
    for (const 項 of 代.前綴) {
      if (項.原始長度 <= 已提交碼長 || 項.原始長度 > 上限 || 項.字數 <= 0) continue
      if (
        !最深 ||
        項.原始長度 > 最深.原始長度 ||
        (項.原始長度 === 最深.原始長度 && 項.份額 > 最深.份額)
      ) {
        最深 = 項
      }
    }
    if (最深) 提交(碼, 最深.文本, 最深.原始長度, 最深.字數, 碼.length)
  }

  for (const 代 of 代列) {
    const 碼 = 代.碼
    if (碼.length <= C.首鍵免疫) {
      重置證據()
      continue
    }
    const 近上限 = 碼.length >= C.最大原始碼長 - C.近上限代數
    if (代.截斷 && !近上限) {
      重置證據()
      continue
    }
    if (上代碼 === 碼) {
      if (!成熟前綴(代)) 近上限兜底(代)
      continue
    }
    const 延續 = 上代碼 === '' || (碼.length === 上代碼.length + 1 && 碼.startsWith(上代碼))
    if (!延續) 追蹤器.clear()
    上代碼 = 碼

    const 最低份額 = 近上限 ? C.近上限最低份額 : C.最低份額
    const 可見 = 代.可見邊界
    const 合格: 前綴證據項[] = []
    for (const 項 of 代.前綴) {
      if (!項.文本 || 項.字數 <= 0 || 項.原始長度 <= 已提交碼長 || 項.原始長度 >= 碼.length)
        continue
      const 邊界閉合 = 項.邊界閉合 || (近上限 && 項.邊界份額 >= C.近上限最低份額)
      if (!邊界閉合 || 項.份額 < 最低份額) continue
      if (!代.合併未完成尾 && 可見 && !可見.has(鍵(項.文本, 項.原始長度))) continue
      合格.push(項)
    }

    /* 低置信／合併未完成尾的中性代：保留舊證據但不計代 */
    const 中性 = 合格.length === 0 && (代.中性低置信 || 代.合併未完成尾)
    if (中性) {
      保留中性代(追蹤器, 代.前綴)
      if (!成熟前綴(代)) 近上限兜底(代)
      continue
    }

    const 下一 = new Map<string, 追蹤器>()
    for (const 項 of 合格) {
      const k = 鍵(項.文本, 項.原始長度)
      let 器 = 追蹤器.get(k)
      if (!器) {
        器 = {
          文本: 項.文本,
          字數: 項.字數,
          原始長度: 項.原始長度,
          證據代: 0,
          強證據: 0,
          間隔: 0,
          末份額: 0,
        }
      }
      器.證據代 = Math.min(C.所需證據代, 器.證據代 + 1)
      器.強證據 = 項.份額 >= C.強確認份額 ? Math.min(C.所需強證據, 器.強證據 + 1) : 0
      器.間隔 = 0
      器.末份額 = 項.份額
      下一.set(k, 器)
    }
    追蹤器 = 下一
    if (!成熟前綴(代)) 近上限兜底(代)
  }
  return 提交列
}
