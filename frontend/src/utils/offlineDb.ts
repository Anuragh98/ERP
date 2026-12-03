/**
 * IndexedDB offline catalog cache & offline invoice queue.
 * Hydrates an in-memory lookup index for < 5ms barcode/PLU/SKU resolution.
 */
import type {
  CatalogQueueEntry,
  CatalogVariant,
  InvoiceDTO,
  OfflineQueuedInvoice,
  StockLedgerDTO,
} from "../types/pos";

const DB_NAME = "mega_retail_pos_db";
const DB_VERSION = 3;
const STORE_VARIANTS = "variants";
const STORE_OFFLINE_QUEUE = "offline_invoices";
const STORE_RECENT_INVOICES = "recent_invoices";
const STORE_CATALOG_QUEUE = "catalog_queue";
const STORE_STOCK_LEDGER = "stock_ledger";

interface CachedInvoiceRecord {
  cache_key: string;
  created_at_ms: number;
  invoice: InvoiceDTO;
}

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
        if (!db.objectStoreNames.contains(STORE_RECENT_INVOICES)) {
          db.createObjectStore(STORE_RECENT_INVOICES, {
            keyPath: "cache_key",
          });
        }
        if (!db.objectStoreNames.contains(STORE_CATALOG_QUEUE)) {
          db.createObjectStore(STORE_CATALOG_QUEUE, {
            keyPath: "client_op_id",
          });
        }
        if (!db.objectStoreNames.contains(STORE_STOCK_LEDGER)) {
          db.createObjectStore(STORE_STOCK_LEDGER, {
            keyPath: "key",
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

  async updateCachedVariantStocks(
    deltas: Array<{ variantId: number; deltaQty: number }>
  ): Promise<void> {
    if (deltas.length === 0) return;
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VARIANTS, "readwrite");
      const store = tx.objectStore(STORE_VARIANTS);
      for (const { variantId, deltaQty } of deltas) {
        const mem = this.byId.get(variantId);
        if (mem) {
          const updated: CatalogVariant = {
            ...mem,
            stock_qty: Math.max(0, Number((mem.stock_qty + deltaQty).toFixed(3))),
          };
          this.byId.set(variantId, updated);
          if (updated.barcode) this.byBarcode.set(updated.barcode.trim(), updated);
          if (updated.sku) this.bySku.set(updated.sku.trim().toUpperCase(), updated);
          if (updated.plu_code) this.byPlu.set(updated.plu_code.trim(), updated);
          store.put(updated);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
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

  async updateOfflineInvoice(
    clientOfflineId: string,
    patch: Partial<OfflineQueuedInvoice>
  ): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_OFFLINE_QUEUE, "readwrite");
      const store = tx.objectStore(STORE_OFFLINE_QUEUE);
      const req = store.get(clientOfflineId);
      req.onsuccess = () => {
        const existing = req.result as OfflineQueuedInvoice | undefined;
        if (existing) {
          store.put({
            ...existing,
            ...patch,
            preview_invoice: patch.preview_invoice ?? {
              ...existing.preview_invoice,
              sync_status: patch.sync_status ?? existing.sync_status,
              sync_error:
                patch.last_error !== undefined
                  ? patch.last_error
                  : existing.last_error,
            },
          });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getOfflineQueue(): Promise<OfflineQueuedInvoice[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_OFFLINE_QUEUE, "readonly");
      const req = tx.objectStore(STORE_OFFLINE_QUEUE).getAll();
      req.onsuccess = () => {
        const rows = ((req.result || []) as OfflineQueuedInvoice[]).sort((a, b) =>
          a.created_at.localeCompare(b.created_at)
        );
        resolve(rows);
      };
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

  async loadRecentInvoices(): Promise<InvoiceDTO[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_RECENT_INVOICES, "readonly");
      const req = tx.objectStore(STORE_RECENT_INVOICES).getAll();
      req.onsuccess = () => {
        const records = (req.result || []) as CachedInvoiceRecord[];
        records.sort((a, b) => b.created_at_ms - a.created_at_ms);
        resolve(records.map((r) => r.invoice));
      };
      req.onerror = () => reject(req.error);
    });
  }

  async saveRecentInvoices(invoices: InvoiceDTO[]): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_RECENT_INVOICES, "readwrite");
      const store = tx.objectStore(STORE_RECENT_INVOICES);
      store.clear();
      for (const inv of invoices.slice(0, 100)) {
        const cacheKey = inv.client_offline_id || `id:${inv.id}`;
        store.put({
          cache_key: cacheKey,
          created_at_ms: Date.parse(inv.created_at) || Date.now(),
          invoice: inv,
        } satisfies CachedInvoiceRecord);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async upsertRecentInvoice(invoice: InvoiceDTO): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_RECENT_INVOICES, "readwrite");
      const cacheKey = invoice.client_offline_id || `id:${invoice.id}`;
      tx.objectStore(STORE_RECENT_INVOICES).put({
        cache_key: cacheKey,
        created_at_ms: Date.parse(invoice.created_at) || Date.now(),
        invoice,
      } satisfies CachedInvoiceRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async replaceOfflineInvoiceWithServer(
    clientOfflineId: string,
    serverInvoice: InvoiceDTO
  ): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(
        [STORE_OFFLINE_QUEUE, STORE_RECENT_INVOICES],
        "readwrite"
      );
      tx.objectStore(STORE_OFFLINE_QUEUE).delete(clientOfflineId);
      const invStore = tx.objectStore(STORE_RECENT_INVOICES);
      invStore.delete(clientOfflineId);
      const serverKey = serverInvoice.client_offline_id || `id:${serverInvoice.id}`;
      invStore.put({
        cache_key: serverKey,
        created_at_ms: Date.parse(serverInvoice.created_at) || Date.now(),
        invoice: serverInvoice,
      } satisfies CachedInvoiceRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async upsertCachedVariant(variant: CatalogVariant): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VARIANTS, "readwrite");
      tx.objectStore(STORE_VARIANTS).put(variant);
      this.byId.set(variant.id, variant);
      if (variant.barcode) this.byBarcode.set(variant.barcode.trim(), variant);
      if (variant.sku) this.bySku.set(variant.sku.trim().toUpperCase(), variant);
      if (variant.plu_code) this.byPlu.set(variant.plu_code.trim(), variant);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async updateCachedVariantFields(
    variantId: number,
    patch: Partial<CatalogVariant>
  ): Promise<void> {
    const mem = this.byId.get(variantId);
    if (!mem) return;
    await this.upsertCachedVariant({ ...mem, ...patch });
  }

  async replaceCachedTempVariant(
    tempId: number,
    serverVariant: CatalogVariant
  ): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VARIANTS, "readwrite");
      const store = tx.objectStore(STORE_VARIANTS);
      store.delete(tempId);
      store.put(serverVariant);
      const old = this.byId.get(tempId);
      if (old) {
        this.byId.delete(tempId);
        if (old.barcode) this.byBarcode.delete(old.barcode.trim());
        if (old.sku) this.bySku.delete(old.sku.trim().toUpperCase());
        if (old.plu_code) this.byPlu.delete(old.plu_code.trim());
      }
      this.byId.set(serverVariant.id, serverVariant);
      if (serverVariant.barcode) {
        this.byBarcode.set(serverVariant.barcode.trim(), serverVariant);
      }
      if (serverVariant.sku) {
        this.bySku.set(serverVariant.sku.trim().toUpperCase(), serverVariant);
      }
      if (serverVariant.plu_code) {
        this.byPlu.set(serverVariant.plu_code.trim(), serverVariant);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async enqueueCatalogOp(entry: CatalogQueueEntry): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CATALOG_QUEUE, "readwrite");
      tx.objectStore(STORE_CATALOG_QUEUE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async updateCatalogOp(
    clientOpId: string,
    patch: Partial<CatalogQueueEntry>
  ): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CATALOG_QUEUE, "readwrite");
      const store = tx.objectStore(STORE_CATALOG_QUEUE);
      const req = store.get(clientOpId);
      req.onsuccess = () => {
        const existing = req.result as CatalogQueueEntry | undefined;
        if (existing) {
          store.put({ ...existing, ...patch } as CatalogQueueEntry);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getCatalogQueue(): Promise<CatalogQueueEntry[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CATALOG_QUEUE, "readonly");
      const req = tx.objectStore(STORE_CATALOG_QUEUE).getAll();
      req.onsuccess = () => {
        const rows = ((req.result || []) as CatalogQueueEntry[]).sort((a, b) =>
          a.created_at.localeCompare(b.created_at)
        );
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async removeCatalogOp(clientOpId: string): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CATALOG_QUEUE, "readwrite");
      tx.objectStore(STORE_CATALOG_QUEUE).delete(clientOpId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async loadStockLedger(): Promise<StockLedgerDTO[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STOCK_LEDGER, "readonly");
      const req = tx.objectStore(STORE_STOCK_LEDGER).get("latest");
      req.onsuccess = () => {
        const rec = req.result as
          | { key: string; entries: StockLedgerDTO[] }
          | undefined;
        resolve(rec?.entries || []);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async saveStockLedger(entries: StockLedgerDTO[]): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STOCK_LEDGER, "readwrite");
      tx.objectStore(STORE_STOCK_LEDGER).put({
        key: "latest",
        entries: entries.slice(0, 200),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export const offlineDb = new OfflinePosDatabase();
