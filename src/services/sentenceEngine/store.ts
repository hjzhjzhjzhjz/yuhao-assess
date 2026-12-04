/**
 * 用户模型的瀏覽器持久化（IndexedDB）
 *
 * `user.hng` 是二進制、可達數 MB，localStorage 放不下也不適合，因此單獨存一條
 * Blob 記録。没有 IndexedDB（隱私模式）時退化爲内存，頁面内仍可正常學習。
 */

const 庫名 = 'yuhao-assess'
const 表名 = 'sentence-engine'
const 鍵 = 'user.hng'

let 内存副本: Uint8Array | null = null

function 開庫(): Promise<IDBDatabase | null> {
  return new Promise(解決 => {
    if (typeof indexedDB === 'undefined') {
      解決(null)
      return
    }
    const 請求 = indexedDB.open(庫名, 1)
    請求.onupgradeneeded = () => {
      const 庫 = 請求.result
      if (!庫.objectStoreNames.contains(表名)) 庫.createObjectStore(表名)
    }
    請求.onsuccess = () => 解決(請求.result)
    請求.onerror = () => 解決(null)
  })
}

export async function 讀取用户模型字節(): Promise<Uint8Array | null> {
  const 庫 = await 開庫()
  if (!庫) return 内存副本
  try {
    return await new Promise<Uint8Array | null>(解決 => {
      const 事務 = 庫.transaction(表名, 'readonly')
      const 請求 = 事務.objectStore(表名).get(鍵)
      請求.onsuccess = () => {
        const 值 = 請求.result as ArrayBuffer | Uint8Array | undefined
        if (!值) {
          解決(null)
        } else if (值 instanceof Uint8Array) {
          解決(值)
        } else {
          解決(new Uint8Array(值))
        }
      }
      請求.onerror = () => 解決(null)
    })
  } finally {
    庫.close()
  }
}

export async function 保存用户模型字節(字節: Uint8Array): Promise<void> {
  内存副本 = 字節
  const 庫 = await 開庫()
  if (!庫) return
  try {
    await new Promise<void>(解決 => {
      const 事務 = 庫.transaction(表名, 'readwrite')
      事務.objectStore(表名).put(字節, 鍵)
      事務.oncomplete = () => 解決()
      事務.onerror = () => 解決()
    })
  } finally {
    庫.close()
  }
}

export async function 清除用户模型字節(): Promise<void> {
  内存副本 = null
  const 庫 = await 開庫()
  if (!庫) return
  try {
    await new Promise<void>(解決 => {
      const 事務 = 庫.transaction(表名, 'readwrite')
      事務.objectStore(表名).delete(鍵)
      事務.oncomplete = () => 解決()
      事務.onerror = () => 解決()
    })
  } finally {
    庫.close()
  }
}
