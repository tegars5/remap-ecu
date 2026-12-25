import type { Session } from './project.ts'
import type { SessionStorage } from './session.ts'

const DB = 'remap-ecu'
const STORE = 'session'
const VERSION = 1

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('penyimpanan sedang dipakai tab lain'))
  })
}

/** Jalankan satu transaksi; selesai hanya setelah semua datanya tersimpan. */
async function transact(mode: IDBTransactionMode, use: (store: IDBObjectStore) => void): Promise<void> {
  const db = await open()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('transaksi dibatalkan'))
      use(tx.objectStore(STORE))
    })
  } finally {
    db.close()
  }
}

/** Setiap field disimpan di kunci sendiri supaya satu edit tidak menulis ulang BIN referensi dan XDF. */
export function idbStorage(): SessionStorage {
  const owner = crypto.getRandomValues(new Uint32Array(4)).join('-')
  let last: Session | null = null
  return {
    async read() {
      const out: Record<string, unknown> = {}
      await transact('readonly', store => {
        store.openCursor().onsuccess = e => {
          const cursor = (e.target as IDBRequest<IDBCursorWithValue | null>).result
          if (!cursor) return
          out[String(cursor.key)] = cursor.value
          cursor.continue()
        }
      })
      return out.version === VERSION ? (out as unknown as Session) : null
    },
    async write(session) {
      const prev = last
      last = null
      await transact('readwrite', store => {
        store.get('owner').onsuccess = e => {
          // Tab lain menulis terakhir: tulis semuanya, agar BIN satu tab tidak bercampur dengan XDF tab lain.
          const mine = prev && (e.target as IDBRequest).result === owner
          for (const key of Object.keys(session) as (keyof Session)[]) {
            if (!mine || prev[key] !== session[key]) store.put(session[key], key)
          }
          store.put(owner, 'owner')
          store.put(VERSION, 'version')
        }
      })
      last = session
    },
    async clear() {
      last = null
      await transact('readwrite', store => { store.clear() })
    },
  }
}
