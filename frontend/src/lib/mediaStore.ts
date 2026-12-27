const DB_NAME = 'zhiyan-media-v1'
const STORE_NAME = 'blobs'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'))
  })
}

const memoryFallback = new Map<string, Blob>()
const objectUrlCache = new Map<string, string>()

export async function saveMediaBlob(key: string, blob: Blob): Promise<void> {
  const existingUrl = objectUrlCache.get(key)
  if (existingUrl) {
    URL.revokeObjectURL(existingUrl)
    objectUrlCache.delete(key)
  }
  memoryFallback.set(key, blob)
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(blob, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    })
    db.close()
  } catch {
    // 隐私模式或无 IndexedDB 环境下保留内存回退
  }
}

export async function loadMediaBlob(key: string): Promise<Blob | null> {
  const mem = memoryFallback.get(key)
  if (mem) return mem
  try {
    const db = await openDb()
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null)
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'))
    })
    db.close()
    if (blob) memoryFallback.set(key, blob)
    return blob
  } catch {
    return null
  }
}

export async function deleteMediaBlob(key: string): Promise<void> {
  const existingUrl = objectUrlCache.get(key)
  if (existingUrl) {
    URL.revokeObjectURL(existingUrl)
    objectUrlCache.delete(key)
  }
  memoryFallback.delete(key)
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'))
    })
    db.close()
  } catch {
    // ignore
  }
}

export async function resolveMediaUrl(key: string | null): Promise<string | null> {
  if (!key) return null
  const cached = objectUrlCache.get(key)
  if (cached) return cached
  const blob = await loadMediaBlob(key)
  if (!blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null
  const url = URL.createObjectURL(blob)
  objectUrlCache.set(key, url)
  return url
}
