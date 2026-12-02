/**
 * IndexedDB offline catalog cache & offline invoice queue.
 * Hydrates an in-memory lookup index for < 5ms barcode/PLU/SKU resolution.
 */
import type { CatalogVariant, OfflineQueuedInvoice } from "../types/pos";

const DB_NAME = "mega_retail_pos_db";
const DB_VERSION = 1;
const STORE_VARIANTS = "variants";
const STORE_OFFLINE_QUEUE = "offline_invoices";

class OfflinePosDatabase {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private byBarcode = new Map<string, CatalogVariant>();
  private bySku = new Map<string, CatalogVariant>();
  private byPlu = new Map<string, CatalogVariant>();
  private byId = new Map<number, CatalogVariant>();

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_VARIANTS)) {
          const store = db.createObjectStore(STORE_VARIANTS, { keyPath: "id" });
          store.createIndex("barcode", "barcode", { unique: false });
          store.createIndex("sku", "sku", { unique: false });
          store.createIndex("plu_code", "plu_code", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_OFFLINE_QUEUE)) {
          db.createObjectStore(STORE_OFFLINE_QUEUE, {
            keyPath: "client_offline_id",
          });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.dbPromise;
  }

  private indexInMemory(variants: CatalogVariant[]): void {
    this.byBarcode.clear();
    this.bySku.clear();
    this.byPlu.clear();
    this.byId.clear();
    for (const v of variants) {
      this.byId.set(v.id, v);
      if (v.barcode) this.byBarcode.set(v.barcode.trim(), v);
      if (v.sku) this.bySku.set(v.sku.trim().toUpperCase(), v);
      if (v.plu_code) this.byPlu.set(v.plu_code.trim(), v);
    }
  }

  async saveCatalog(variants: CatalogVariant[]): Promise<void> {
    this.indexInMemory(variants);
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VARIANTS, "readwrite");
      const store = tx.objectStore(STORE_VARIANTS);
      store.clear();
      for (const v of variants) {
        store.put(v);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async loadCatalog(): Promise<CatalogVariant[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VARIANTS, "readonly");
      const req = tx.objectStore(STORE_VARIANTS).getAll();
      req.onsuccess = () => {
        const list = (req.result || []) as CatalogVariant[];
        this.indexInMemory(list);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  findByCodeFast(code: string): CatalogVariant | undefined {
    const clean = code.trim();
    return (
      this.byBarcode.get(clean) ||
      this.bySku.get(clean.toUpperCase()) ||
      this.byPlu.get(clean)
    );
  }

  findByPluFast(pluCode: string): CatalogVariant | undefined {
    return this.byPlu.get(pluCode.trim());
  }

  searchLocal(query: string): CatalogVariant[] {
    const q = query.trim().toLowerCase();
    const all = Array.from(this.byId.values());
    if (!q) return all.slice(0, 50);
    return all
      .filter(
        (v) =>
          v.product_name.toLowerCase().includes(q) ||
          v.sku.toLowerCase().includes(q) ||
          v.barcode.toLowerCase().includes(q) ||
          (v.plu_code && v.plu_code.includes(q)) ||
          v.hsn_code.toLowerCase().includes(q)
      )
      .slice(0, 50);
  }

  getAllCached(): CatalogVariant[] {
    return Array.from(this.byId.values());
  }

  async enqueueOfflineInvoice(entry: OfflineQueuedInvoice): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_OFFLINE_QUEUE, "readwrite");
      tx.objectStore(STORE_OFFLINE_QUEUE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getOfflineQueue(): Promise<OfflineQueuedInvoice[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_OFFLINE_QUEUE, "readonly");
      const req = tx.objectStore(STORE_OFFLINE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result || []) as OfflineQueuedInvoice[]);
      req.onerror = () => reject(req.error);
    });
  }

  async removeOfflineInvoice(clientOfflineId: string): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_OFFLINE_QUEUE, "readwrite");
      tx.objectStore(STORE_OFFLINE_QUEUE).delete(clientOfflineId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export const offlineDb = new OfflinePosDatabase();
