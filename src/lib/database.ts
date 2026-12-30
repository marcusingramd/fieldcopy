type Action<T> = (store: IDBObjectStore) => IDBRequest<T>

const clears: (() => Promise<void>)[] = []

/** Empties every database that the app uses. */
export const clearDatabases = () => Promise.all(clears.map((clear) => clear()))

/** Storage for things too big for where settings are kept. Failures are reported where it is used. */
export function openDatabase(name: string, stores: Record<string, IDBObjectStoreParameters>) {
  const database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      for (const [store, options] of Object.entries(stores)) request.result.createObjectStore(store, options)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  database.catch(() => {})
  clears.push(async () => {
    const names = Object.keys(stores)
    const transaction = (await database).transaction(names, 'readwrite')
    for (const store of names) transaction.objectStore(store).clear()
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = transaction.onerror = () => reject(transaction.error)
    })
  })
  return async <T>(store: string, mode: IDBTransactionMode, action: Action<T>): Promise<T> => {
    const transaction = (await database).transaction(store, mode)
    const request = action(transaction.objectStore(store))
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = transaction.onerror = () => reject(transaction.error)
    })
  }
}
