import { type Session } from './session.ts';

const DB_NAME = 'macro-nation';
const STORE = 'government';
const SLOT = 'scn-01';

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('別のタブを閉じて保存データを開き直してください。'));
  });
}

export class StaleRevision extends Error {
  constructor(readonly latest: Session) {
    super('別のタブで国家が更新されました。最新の内容を確認してください。');
  }
}

/** Read, compare, reduce and write in one transaction, including time advancement. */
export async function transact(
  update: (current: Session | null) => Session,
  expectedRevision?: number,
  factory: IDBFactory = indexedDB,
): Promise<Session> {
  const db = await openDatabase(factory);
  try {
    return await new Promise<Session>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      let result: Session;
      let failure: unknown;
      const read = store.get(SLOT);
      read.onsuccess = () => {
        try {
          const current = read.result as Session | undefined;
          if (current && current.version !== 1) throw new Error('この保存バージョンは読み込めません。');
          if (current && expectedRevision !== undefined && current.revision !== expectedRevision)
            throw new StaleRevision(current);
          result = update(current ?? null);
          if (result !== current) {
            result = { ...result, revision: (current?.revision ?? 0) + 1 };
            store.put(result, SLOT);
          }
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('保存が中断されました。'));
    });
  } finally {
    db.close();
  }
}
