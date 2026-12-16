// 编辑器草稿持久化：
// - 表单字段（标题 / 分类 / 标签 / 正文等）存入 localStorage；
// - 待上传图片的 Blob 存入 IndexedDB（容量大，刷新页面不丢图）。
// 任何一步失败都不影响正常写作，只是草稿不持久化。

export interface EditorFields {
  title: string;
  slug: string;
  slugTouched: boolean;
  date: string;
  category: string;
  subcategory: string;
  tags: string[];
  excerpt: string;
  cover: string;
  content: string;
}

export interface StoredImage {
  id: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
}

const DRAFT_KEY = 'blog-editor-draft-v1';
const DB_NAME = 'blog-editor';
const DB_VERSION = 1;
const IMAGE_STORE = 'draft-images';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function todayString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function createEmptyFields(): EditorFields {
  return {
    title: '',
    slug: '',
    slugTouched: false,
    date: todayString(),
    category: '',
    subcategory: '',
    tags: [],
    excerpt: '',
    cover: '',
    content: '',
  };
}

export function saveDraftFields(fields: EditorFields): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ fields, updatedAt: Date.now() }));
  } catch {
    // 存储不可用（隐私模式 / 配额满）时忽略
  }
}

export function loadDraftFields(): { fields: EditorFields; updatedAt: number } | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { fields?: Partial<EditorFields>; updatedAt?: number };
    if (!parsed.fields) return null;
    const merged: EditorFields = { ...createEmptyFields(), ...parsed.fields };
    merged.tags = Array.isArray(merged.tags) ? merged.tags.map(String).filter(Boolean) : [];
    return { fields: merged, updatedAt: parsed.updatedAt ?? 0 };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// IndexedDB：待上传图片草稿
// ---------------------------------------------------------------------------

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB 不可用'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IMAGE_STORE)) {
        db.createObjectStore(IMAGE_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// IndexedDB 里存 ArrayBuffer 而不是 Blob：部分 Chromium 环境下直接存 Blob 会报
// "Failed to write blobs (TimestampError)"，转成 ArrayBuffer 存储最稳妥。
interface StoredImageRecord {
  id: string;
  name: string;
  type: string;
  size: number;
  data: ArrayBuffer;
}

async function writeImages(images: StoredImage[]): Promise<void> {
  try {
    const records: StoredImageRecord[] = [];
    for (const img of images) {
      records.push({
        id: img.id,
        name: img.name,
        type: img.type,
        size: img.size,
        data: await img.blob.arrayBuffer(),
      });
    }
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE, 'readwrite');
      const store = tx.objectStore(IMAGE_STORE);
      store.clear();
      for (const record of records) store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    // 忽略：图片草稿持久化失败不阻塞写作
    console.warn('[draftStore] 图片草稿保存失败：', err);
  }
}

// 串行化写入，避免连续添加图片时多个事务互相覆盖（旧状态晚写入把新状态清掉）
let imageSaveChain: Promise<void> = Promise.resolve();

export function saveDraftImages(images: StoredImage[]): Promise<void> {
  imageSaveChain = imageSaveChain.then(() => writeImages(images));
  return imageSaveChain;
}

export async function loadDraftImages(): Promise<StoredImage[]> {
  try {
    const db = await openDb();
    const raw = await new Promise<Array<Partial<StoredImageRecord> & Partial<StoredImage>>>(
      (resolve, reject) => {
        const tx = db.transaction(IMAGE_STORE, 'readonly');
        const req = tx.objectStore(IMAGE_STORE).getAll();
        req.onsuccess = () => resolve((req.result as Array<Partial<StoredImageRecord>>) ?? []);
        req.onerror = () => reject(req.error);
      }
    );
    db.close();

    const images: StoredImage[] = [];
    for (const record of raw) {
      if (!record || !record.id || !record.name) continue;
      if (record.data instanceof ArrayBuffer) {
        images.push({
          id: record.id,
          name: record.name,
          type: record.type ?? '',
          size: record.size ?? record.data.byteLength,
          blob: new Blob([record.data], { type: record.type || 'application/octet-stream' }),
        });
      } else if (record.blob instanceof Blob) {
        // 兼容旧版本直接存 Blob 的草稿
        images.push({
          id: record.id,
          name: record.name,
          type: record.type ?? record.blob.type,
          size: record.size ?? record.blob.size,
          blob: record.blob,
        });
      }
    }
    return images;
  } catch {
    return [];
  }
}

export function clearDraftFields(): void {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

export async function clearDraftStorage(): Promise<void> {
  clearDraftFields();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE, 'readwrite');
      tx.objectStore(IMAGE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
