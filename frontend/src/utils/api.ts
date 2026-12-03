import type {
  AnalyticsResponse,
  CatalogVariant,
  CreditNoteDTO,
  DailyReportSummary,
  InvoiceDTO,
  PaymentEntry,
  StockLedgerDTO,
} from "../types/pos";

const API_BASE = "/api";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function requestJson<T>(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const { timeoutMs = 15000, ...fetchInit } = init || {};
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let resp: Response;
  try {
    resp = await fetch(`${API_BASE}${url}`, {
      headers: {
        "Content-Type": "application/json",
        ...(fetchInit.headers || {}),
      },
      ...fetchInit,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError("Request timed out while contacting server", 0);
    }
    throw new ApiError(
      err instanceof Error ? err.message : "Network error contacting server",
      0
    );
  } finally {
    window.clearTimeout(timer);
  }

  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const body = await resp.json();
      detail = body.detail || JSON.stringify(body);
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(detail, resp.status);
  }
  if (resp.status === 204) {
    return undefined as T;
  }
  return (await resp.json()) as T;
}

export const posApi = {
  syncCatalog: () =>
    requestJson<{ synced_at: string; count: number; variants: CatalogVariant[] }>(
      "/catalog/sync/"
    ),
  lookupCode: (code: string) =>
    requestJson<
      CatalogVariant & {
        detected_weight_kg: number | null;
        is_weight_barcode: boolean;
      }
    >(`/catalog/lookup/?code=${encodeURIComponent(code)}`),
  checkout: (payload: {
    held_invoice_id?: number | null;
    client_offline_id?: string | null;
    counter_id: string;
    customer_name: string;
    customer_phone: string;
    bill_discount_amount: number;
    is_interstate: boolean;
    items: Array<{
      variant_id: number;
      quantity: number;
      unit_price: number;
      discount_percent: number;
    }>;
    payments: PaymentEntry[];
  }) =>
    requestJson<InvoiceDTO>("/billing/checkout/", {
      method: "POST",
      body: JSON.stringify(payload),
      timeoutMs: 20000,
    }),
  holdBill: (payload: {
    counter_id: string;
    customer_name: string;
    customer_phone: string;
    bill_discount_amount: number;
    is_interstate: boolean;
    items: Array<{
      variant_id: number;
      quantity: number;
      unit_price: number;
      discount_percent: number;
    }>;
  }) =>
    requestJson<InvoiceDTO>("/billing/hold/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getHeldBills: () => requestJson<InvoiceDTO[]>("/billing/held/"),
  deleteHeldBill: (id: number) =>
    requestJson<void>(`/billing/held/${id}/`, { method: "DELETE" }),
  lookupInvoice: (number: string) =>
    requestJson<InvoiceDTO>(
      `/billing/invoices/lookup/?number=${encodeURIComponent(number)}`
    ),
  processReturn: (
    invoiceId: number,
    items: Array<{ invoice_item_id: number; return_qty: number }>
  ) =>
    requestJson<{ invoice: InvoiceDTO; credit_note: CreditNoteDTO }>(
      `/billing/invoices/${invoiceId}/return/`,
      {
        method: "POST",
        body: JSON.stringify({ items }),
      }
    ),
  lookupCreditNote: (code: string) =>
    requestJson<CreditNoteDTO>(
      `/billing/credit-notes/${encodeURIComponent(code)}/`
    ),
  listCreditNotes: () => requestJson<CreditNoteDTO[]>("/billing/credit-notes/"),
  printEscpos: (invoiceId: number) =>
    requestJson<{
      printer_mode: string;
      escpos_byte_length: number;
      text_preview: string;
    }>(`/billing/invoices/${invoiceId}/print/`, { method: "POST", body: "{}" }),
  getDailySummary: (date?: string) =>
    requestJson<DailyReportSummary>(
      `/reports/daily-summary/${date ? `?date=${encodeURIComponent(date)}` : ""}`
    ),
  getAnalytics: (days = 30) =>
    requestJson<AnalyticsResponse>(`/reports/analytics/?days=${days}`),
  listInvoices: (params?: { q?: string; date?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.date) qs.set("date", params.date);
    if (params?.status) qs.set("status", params.status);
    const query = qs.toString();
    return requestJson<InvoiceDTO[]>(
      `/billing/invoices/${query ? `?${query}` : ""}`
    );
  },
  getStockLedger: (variantId?: number) =>
    requestJson<StockLedgerDTO[]>(
      `/inventory/ledger/${variantId ? `?variant=${variantId}` : ""}`
    ),
  adjustStock: (payload: {
    variant_id: number;
    delta_qty: number;
    reason: "PURCHASE" | "ADJUSTMENT";
    reference_id: string;
    client_op_id?: string;
  }) =>
    requestJson<StockLedgerDTO>("/inventory/adjust/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getDepartments: () =>
    requestJson<Array<{ id: number; name: string; code: string }>>(
      "/catalog/departments/"
    ),
  getCategories: (departmentId?: number) =>
    requestJson<
      Array<{ id: number; department: number; department_code: string; name: string }>
    >(`/catalog/categories/${departmentId ? `?department=${departmentId}` : ""}`),
  quickAddProduct: (payload: {
    department_id: number;
    category_name: string;
    product_name: string;
    hsn_code: string;
    tax_inclusive: boolean;
    is_apparel_slab: boolean;
    sku: string;
    barcode?: string;
    plu_code?: string;
    size?: string;
    color?: string;
    unit_type: "PCS" | "KG" | "MTR";
    mrp: number;
    selling_price: number;
    cost_price: number;
    gst_rate: number;
    opening_stock: number;
    client_op_id?: string;
  }) =>
    requestJson<CatalogVariant>("/catalog/quick-add/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateVariantPrice: (
    variantId: number,
    payload: {
      mrp: number;
      selling_price: number;
      cost_price: number;
      gst_rate: number;
    }
  ) =>
    requestJson<CatalogVariant>(`/catalog/variants/${variantId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
};
