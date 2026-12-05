/**
 * 碼表持久化（IndexedDB）
 *
 * 碼表一直是内存態，刷新一次就得重新上傳；抓取靈明碼表要幾十分鐘，代價太大。
 * 這裏只存「原始文本」：比處理後的六張 Map 小得多，也不會因處理邏輯升級而讀不出來，
 * 恢復時按當前方案參數重算一遍即可（約一兩秒）。
 *
 * 隱私模式、配額不足、瀏覽器不支援時一律靜默失敗——持久化是加分項，
 * 不能因爲它擋住正常的上傳與解析。
 */

const 庫名 = 'yuhao-assess'
const 庫版本 = 1
const 倉名 = 'codeTables'
const 記録鍵 = 'current'
/** 超過這個字符數就不存（約 8MB 文本），避免把瀏覽器配額喫滿 */
const 最大字符數 = 8_000_000

/** 解析這份碼表時用的參數：恢復時照原樣再解析一次，不必依賴方案是否還在 */
export interface 碼表解析參數 {
  分隔符: '空格' | '製表符' | '逗號' | '分號'
  第一列類型: '字符' | '編碼'
  最大碼長: number
  編碼終止指示符列表?: string[]
}

/** 一條碼表記録：只留原始文本與幾項元信息，處理後的結構不入庫 */
export interface 碼表記録 {
  文本: string
  檔名: string
  /** 文件來自本地上傳，還是方案裏的抓取鏈接 */
  來源: 'upload' | 'fetch'
  /** 解析時所屬的方案標識符；換了方案就不該把這份碼表套上去 */
  方案標識符: string
  字符數: number
  /** 解析完成的時間戳 */
  時間戳: number
  /** 解析參數（舊記録可能没有，那時退回當前方案的值） */
  參數?: 碼表解析參數
  /** 記録格式版本；日後改結構時用來判斷能否讀 */
  版本: 1
}

function 打開庫(): Promise<IDBDatabase | null> {
  return new Promise(解決 => {
    if (typeof indexedDB === 'undefined') {
      解決(null)
      return
    }

    /* 打開後必須確認倉在：同名庫可能是早期版本、或别的代碼建出來的（版本號一樣，
      不會觸發 onupgradeneeded），那種情况下所有寫入都會靜默失敗。
      遇到就提一版觸發升級，把倉補上。 */
    const 開啓 = (版本?: number) => {
      let 請求: IDBOpenDBRequest
      try {
        請求 = 版本 ? indexedDB.open(庫名, 版本) : indexedDB.open(庫名, 庫版本)
      } catch {
        解決(null)
        return
      }
      請求.onupgradeneeded = () => {
        const 庫 = 請求.result
        if (!庫.objectStoreNames.contains(倉名)) 庫.createObjectStore(倉名)
      }
      請求.onsuccess = () => {
        const 庫 = 請求.result
        if (庫.objectStoreNames.contains(倉名)) {
          解決(庫)
          return
        }
        // 没倉又没觸發升級：關掉後用更高版本重開一次
        const 下一版 = 庫.version + 1
        庫.close()
        開啓(下一版)
      }
      請求.onerror = () => 解決(null)
      請求.onblocked = () => 解決(null)
    }
    開啓()
  })
}

/** 發一次事務並等結果；任何失敗都返回默認值，不抛錯 */
async function 執行<T>(
  模式: IDBTransactionMode,
  操作: (倉: IDBObjectStore) => IDBRequest,
  默認值: T
): Promise<T> {
  const 庫 = await 打開庫()
  if (!庫) return 默認值
  return new Promise<T>(解決 => {
    try {
      const 交易 = 庫.transaction(倉名, 模式)
      const 請求 = 操作(交易.objectStore(倉名))
      請求.onsuccess = () => 解決((請求.result as T) ?? 默認值)
      請求.onerror = () => 解決(默認值)
      交易.oncomplete = () => 庫.close()
      交易.onabort = () => 解決(默認值)
    } catch {
      庫.close()
      解決(默認值)
    }
  })
}

/** 存一份碼表（覆蓋上一份：只保留最近用過的，不累積佔空間） */
export async function 保存碼表(記録: Omit<碼表記録, '版本'>): Promise<boolean> {
  if (!記録.文本 || 記録.文本.length > 最大字符數) return false
  const 完整: 碼表記録 = { ...記録, 版本: 1 }
  const 結果 = await 執行<boolean>('readwrite', 倉 => 倉.put(完整, 記録鍵), false)
  return 結果 !== false
}

/** 讀回上次存的碼表；記録損壞或版本不符時當作没有 */
export async function 讀取碼表(): Promise<碼表記録 | null> {
  const 記録 = await 執行<碼表記録 | undefined>('readonly', 倉 => 倉.get(記録鍵), undefined)
  if (!記録 || 記録.版本 !== 1) return null
  if (typeof 記録.文本 !== 'string' || 記録.文本.length === 0) return null
  return 記録
}

/** 清掉本機保存的碼表 */
export async function 清除碼表(): Promise<void> {
  await 執行<undefined>('readwrite', 倉 => 倉.delete(記録鍵), undefined)
}
