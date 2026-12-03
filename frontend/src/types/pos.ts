export type UnitType = "PCS" | "KG" | "MTR";
export type PaymentMode = "CASH" | "UPI" | "CARD" | "CREDIT_NOTE";
export type InvoiceStatus = "PAID" | "HELD" | "RETURNED" | "PARTIAL_RETURN";
export type QueueSyncStatus = "PENDING" | "SYNCING" | "FAILED";

export interface CatalogVariant {
  id: number;
  product: number;
  product_id: number;
  product_name: string;
  department_id: number;
  department_name: string;
  department_code: string;
  category_name: string;
  hsn_code: string;
  tax_inclusive: boolean;
  is_apparel_slab: boolean;
  sku: string;
  barcode: string;
  plu_code: string | null;
  size: string;
  color: string;
  unit_type: UnitType;
  mrp: number;
  selling_price: number;
  cost_price: number;
  gst_rate: number;
  stock_qty: number;
}

export interface CartItem {
  variant: CatalogVariant;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  effectiveGstRate: number;
  taxableValue: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  lineTotal: number;
}

export interface PaymentEntry {
  mode: PaymentMode;
  amount: number;
  reference_number?: string;
}

export interface InvoiceItemDTO {
  id: number;
  variant: number;
  sku: string;
  barcode: string;
  product_name: string;
  hsn_code: string;
  unit_type: UnitType;
  size: string;
  color: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  taxable_value: number;
  cgst_rate: number;
  cgst_amount: number;
  sgst_rate: number;
  sgst_amount: number;
  igst_rate: number;
  igst_amount: number;
  line_total: number;
  returned_qty: number;
}

export interface CreditNoteDTO {
  id: number;
  code: string;
  original_invoice: number;
  original_invoice_number: string;
  amount: number;
  is_redeemed: boolean;
  expires_at: string;
  created_at: string;
}

export interface InvoiceDTO {
  id: number;
  invoice_number: string;
  counter_id: string;
  cashier_username?: string;
  customer_name: string;
  customer_phone: string;
  subtotal: number;
  total_cgst: number;
  total_sgst: number;
  total_igst: number;
  discount_amount: number;
  round_off: number;
  grand_total: number;
  status: InvoiceStatus;
  is_interstate: boolean;
  client_offline_id?: string | null;
  created_at: string;
  items: InvoiceItemDTO[];
  payments: PaymentEntry[];
  issued_credit_notes?: CreditNoteDTO[];
  change_due?: number;
  is_offline_queued?: boolean;
  sync_status?: QueueSyncStatus;
  sync_error?: string;
}

export interface OfflineQueuedInvoice {
  client_offline_id: string;
  created_at: string;
  sync_status?: QueueSyncStatus;
  retry_count?: number;
  last_error?: string;
  next_retry_at?: number;
  payload: {
    held_invoice_id?: number | null;
    client_offline_id: string;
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
  };
  preview_invoice: InvoiceDTO;
}

export interface DailyReportSummary {
  date: string;
  invoice_count: number;
  subtotal: number;
  total_cgst: number;
  total_sgst: number;
  total_igst: number;
  discount_amount: number;
  grand_total: number;
  payment_breakdown: Array<{ mode: string; total: number }>;
  department_breakdown: Array<{
    department_code: string;
    department_name: string;
    total_qty: number;
    sales_total: number;
  }>;
  hsn_summary: Array<{
    hsn_code: string;
    gst_rate: number;
    total_qty: number;
    taxable_value: number;
    cgst_amount: number;
    sgst_amount: number;
    igst_amount: number;
    line_total: number;
  }>;
}

export interface StockLedgerDTO {
  id: number;
  variant: number;
  sku: string;
  product_name: string;
  change_qty: number;
  balance_after: number;
  reason: "SALE" | "PURCHASE" | "RETURN" | "ADJUSTMENT";
  reference_id: string;
  created_at: string;
  sync_status?: QueueSyncStatus;
  sync_error?: string;
  client_op_id?: string;
}

export interface StockAdjustOpPayload {
  variant_id: number;
  delta_qty: number;
  reason: "PURCHASE" | "ADJUSTMENT";
  reference_id: string;
  client_op_id: string;
}

export interface NewProductOpPayload {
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
  client_op_id: string;
}

export interface PriceUpdateOpPayload {
  variant_id: number;
  mrp: number;
  selling_price: number;
  cost_price: number;
  gst_rate: number;
}

export type CatalogQueueEntry =
  | {
      client_op_id: string;
      created_at: string;
      sync_status: QueueSyncStatus;
      retry_count: number;
      last_error?: string;
      next_retry_at?: number;
      kind: "STOCK_ADJUST";
      label: string;
      payload: StockAdjustOpPayload;
    }
  | {
      client_op_id: string;
      created_at: string;
      sync_status: QueueSyncStatus;
      retry_count: number;
      last_error?: string;
      next_retry_at?: number;
      kind: "NEW_PRODUCT";
      label: string;
      temp_variant_id: number;
      payload: NewProductOpPayload;
      preview_variant: CatalogVariant;
    }
  | {
      client_op_id: string;
      created_at: string;
      sync_status: QueueSyncStatus;
      retry_count: number;
      last_error?: string;
      next_retry_at?: number;
      kind: "PRICE_UPDATE";
      label: string;
      payload: PriceUpdateOpPayload;
    };

export interface AnalyticsResponse {
  range_days: number;
  start_date: string;
  end_date: string;
  summary: {
    invoice_count: number;
    grand_total: number;
    subtotal: number;
    total_gst: number;
    discount_amount: number;
    avg_bill_value: number;
    estimated_profit: number;
    profit_margin_pct: number;
    total_items_sold: number;
  };
  daily_series: Array<{
    date: string;
    invoice_count: number;
    grand_total: number;
    taxable_value: number;
    total_gst: number;
  }>;
  payment_breakdown: Array<{
    mode: string;
    count: number;
    total: number;
  }>;
  department_breakdown: Array<{
    department_code: string;
    department_name: string;
    total_qty: number;
    sales_total: number;
    taxable_value: number;
    estimated_profit: number;
  }>;
  top_products: Array<{
    sku: string;
    product_name: string;
    department_name: string;
    unit_type: UnitType;
    total_qty: number;
    revenue: number;
    estimated_profit: number;
  }>;
  hourly_breakdown: Array<{
    hour: number;
    label: string;
    invoice_count: number;
    grand_total: number;
  }>;
}
