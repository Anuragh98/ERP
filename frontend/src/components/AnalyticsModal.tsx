import React, { useEffect, useState } from "react";
import {
  Activity,
  Clock,
  CreditCard,
  IndianRupee,
  Layers,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  X,
} from "lucide-react";

import { usePosStore } from "../store/usePosStore";
import type { AnalyticsResponse } from "../types/pos";
import { posApi } from "../utils/api";

const CACHE_PREFIX = "mega_pos_analytics_v1_";

function readCachedAnalytics(days: number): AnalyticsResponse | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${days}`);
    return raw ? (JSON.parse(raw) as AnalyticsResponse) : null;
  } catch {
    return null;
  }
}

function writeCachedAnalytics(days: number, data: AnalyticsResponse): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${days}`, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatCompactInr(amount: number): string {
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)}L`;
  if (amount >= 1000) return `₹${(amount / 1000).toFixed(1)}k`;
  return `₹${amount.toFixed(0)}`;
}

const DEPT_COLORS = [
  "bg-indigo-500",
  "bg-amber-500",
  "bg-emerald-500",
  "bg-sky-500",
  "bg-rose-500",
];

const PAYMENT_COLORS: Record<string, string> = {
  UPI: "bg-indigo-500",
  CASH: "bg-emerald-500",
  CARD: "bg-sky-500",
  CREDIT_NOTE: "bg-amber-500",
};

export const AnalyticsModal: React.FC = () => {
  const { setActiveModal } = usePosStore();
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<AnalyticsResponse | null>(() =>
    readCachedAnalytics(30)
  );
  const [refreshing, setRefreshing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  const loadAnalytics = async (rangeDays: number) => {
    const cached = readCachedAnalytics(rangeDays);
    if (cached) setData(cached);
    setRefreshing(true);
    setError(null);
    try {
      const fresh = await posApi.getAnalytics(rangeDays);
      setData(fresh);
      writeCachedAnalytics(rangeDays, fresh);
    } catch (err) {
      if (!cached) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load analytics (check backend server)."
        );
      }
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    setHoveredDayIdx(null);
    void loadAnalytics(days);
  }, [days]);

  const dailySeries = data?.daily_series ?? [];
  const maxDailyRev = Math.max(
    1,
    ...dailySeries.map((d) => d.grand_total)
  );
  const hoveredDay =
    hoveredDayIdx !== null && dailySeries[hoveredDayIdx]
      ? dailySeries[hoveredDayIdx]
      : null;

  const hourly = data?.hourly_breakdown ?? [];
  const maxHourlyRev = Math.max(1, ...hourly.map((h) => h.grand_total));

  const totalPaymentVol = Math.max(
    1,
    data?.payment_breakdown.reduce((acc, p) => acc + p.total, 0) ?? 0
  );
  const maxDeptSales = Math.max(
    1,
    ...(data?.department_breakdown.map((d) => d.sales_total) ?? [0])
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Store Sales &amp; Margin Analytics
                </h2>
                {refreshing && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    Refreshing...
                  </span>
                )}
              </div>
              {data && (
                <p className="font-mono text-[11px] text-slate-500">
                  {data.start_date} to {data.end_date} ({data.range_days} days)
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {[7, 30, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                    days === d
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadAnalytics(days)}
              disabled={refreshing}
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              title="Refresh analytics"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>

            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="mt-4 flex-1 space-y-4 overflow-y-auto pr-1">
          {refreshing && !data ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Loading {days}-day analytics from MySQL...
            </div>
          ) : error && !data ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-8 text-center text-xs text-rose-700">
              {error}
            </div>
          ) : data ? (
            <>
              {data.summary.invoice_count === 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                  No finalized bills found in the last {days} days.
                </div>
              )}

              {/* KPI Cards */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
                    <span>Total Revenue</span>
                    <IndianRupee className="h-3.5 w-3.5 text-indigo-600" />
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-slate-900">
                    {formatInr(data.summary.grand_total)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                    Avg Bill: {formatInr(data.summary.avg_bill_value)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
                    <span>Est. Gross Profit</span>
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-emerald-700">
                    {formatInr(data.summary.estimated_profit)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-emerald-600">
                    Margin: {data.summary.profit_margin_pct.toFixed(1)}% (ex-GST)
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
                    <span>Bills &amp; Volume</span>
                    <ShoppingBag className="h-3.5 w-3.5 text-amber-600" />
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-slate-900">
                    {data.summary.invoice_count} bills
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                    {data.summary.total_items_sold} units / kg sold
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
                    <span>GST Collected</span>
                    <Layers className="h-3.5 w-3.5 text-sky-600" />
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-sky-700">
                    {formatInr(data.summary.total_gst)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                    Disc: {formatInr(data.summary.discount_amount)}
                  </div>
                </div>
              </div>

              {/* Daily Revenue Trend Chart */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase text-slate-600">
                      Daily Revenue Trend ({days} Days)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Hover over any bar to inspect daily sales, bills, and GST
                    </p>
                  </div>
                  {hoveredDay ? (
                    <div className="rounded-lg border border-indigo-200 bg-white px-3 py-1 font-mono text-xs text-slate-800 shadow-sm">
                      <span className="font-bold text-indigo-700">
                        {hoveredDay.date}
                      </span>{" "}
                      • {formatInr(hoveredDay.grand_total)} •{" "}
                      {hoveredDay.invoice_count} bill(s) • GST{" "}
                      {formatInr(hoveredDay.total_gst)}
                    </div>
                  ) : (
                    <div className="font-mono text-[11px] text-slate-500">
                      Peak Day:{" "}
                      {formatCompactInr(maxDailyRev)}
                    </div>
                  )}
                </div>

                <div className="flex h-40 items-end gap-1 rounded-lg border border-slate-200 bg-white px-3 pb-2 pt-4">
                  {dailySeries.map((day, idx) => {
                    const heightPct =
                      day.grand_total > 0
                        ? Math.max(6, Math.round((day.grand_total / maxDailyRev) * 100))
                        : 2;
                    const isHovered = hoveredDayIdx === idx;
                    const isToday = idx === dailySeries.length - 1;
                    return (
                      <div
                        key={day.date}
                        onMouseEnter={() => setHoveredDayIdx(idx)}
                        onMouseLeave={() => setHoveredDayIdx(null)}
                        className="group flex h-full flex-1 cursor-pointer flex-col items-center justify-end"
                      >
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={`w-full rounded-t transition-all ${
                            day.grand_total === 0
                              ? "bg-slate-200"
                              : isHovered
                              ? "bg-indigo-700"
                              : isToday
                              ? "bg-amber-500"
                              : "bg-indigo-500/85 hover:bg-indigo-600"
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
                {dailySeries.length > 0 && (
                  <div className="mt-1.5 flex justify-between font-mono text-[10px] text-slate-500">
                    <span>{dailySeries[0].date}</span>
                    {dailySeries.length > 2 && (
                      <span>
                        {dailySeries[Math.floor(dailySeries.length / 2)].date}
                      </span>
                    )}
                    <span>{dailySeries[dailySeries.length - 1].date} (Today)</span>
                  </div>
                )}
              </div>

              {/* Department Performance + Payment Mix */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="mb-3 text-xs font-bold uppercase text-slate-600">
                    Department Revenue &amp; Profit
                  </h3>
                  {data.department_breakdown.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      No department sales in selected range.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {data.department_breakdown.map((dept, i) => {
                        const pct = Math.max(
                          4,
                          Math.round((dept.sales_total / maxDeptSales) * 100)
                        );
                        return (
                          <div key={dept.department_code}>
                            <div className="mb-1 flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-800">
                                {dept.department_name}
                              </span>
                              <span className="font-mono font-bold text-slate-900">
                                {formatInr(dept.sales_total)}
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                              <div
                                className={`h-full rounded-full ${
                                  DEPT_COLORS[i % DEPT_COLORS.length]
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                              <span>Qty: {dept.total_qty}</span>
                              <span className="text-emerald-700">
                                Profit: {formatInr(dept.estimated_profit)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase text-slate-600">
                      Payment Mode Split
                    </h3>
                    <CreditCard className="h-3.5 w-3.5 text-slate-400" />
                  </div>
                  {data.payment_breakdown.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      No payment entries in selected range.
                    </div>
                  ) : (
                    <>
                      <div className="mb-4 flex h-3 w-full overflow-hidden rounded-full bg-slate-200">
                        {data.payment_breakdown.map((p) => {
                          const share = (p.total / totalPaymentVol) * 100;
                          return (
                            <div
                              key={p.mode}
                              style={{ width: `${share}%` }}
                              className={
                                PAYMENT_COLORS[p.mode] || "bg-slate-500"
                              }
                              title={`${p.mode}: ${share.toFixed(1)}%`}
                            />
                          );
                        })}
                      </div>
                      <div className="space-y-2.5">
                        {data.payment_breakdown.map((p) => {
                          const share = (p.total / totalPaymentVol) * 100;
                          return (
                            <div
                              key={p.mode}
                              className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={`h-2.5 w-2.5 rounded-full ${
                                    PAYMENT_COLORS[p.mode] || "bg-slate-500"
                                  }`}
                                />
                                <span className="font-bold text-slate-800">
                                  {p.mode.replace("_", " ")}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                                  {p.count} txns
                                </span>
                              </div>
                              <div className="text-right font-mono">
                                <span className="font-bold text-slate-900">
                                  {formatInr(p.total)}
                                </span>
                                <span className="ml-2 text-[11px] text-slate-500">
                                  ({share.toFixed(1)}%)
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Peak Store Hours */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-600">
                    <Clock className="h-3.5 w-3.5 text-amber-600" />
                    Peak Billing Hours (Revenue &amp; Traffic)
                  </h3>
                  <span className="font-mono text-[11px] text-slate-500">
                    {hourly.reduce((s, h) => s + h.invoice_count, 0)} bills bucketed by hour
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-[repeat(14,minmax(0,1fr))]">
                  {hourly.map((h) => {
                    const pct =
                      h.grand_total > 0
                        ? Math.max(10, Math.round((h.grand_total / maxHourlyRev) * 100))
                        : 4;
                    return (
                      <div
                        key={h.hour}
                        className="flex flex-col items-center rounded-lg border border-slate-200 bg-white px-1 py-2"
                        title={`${h.label}: ${h.invoice_count} bills (${formatInr(h.grand_total)})`}
                      >
                        <div className="flex h-16 w-full items-end justify-center px-1.5">
                          <div
                            style={{ height: `${pct}%` }}
                            className={`w-full rounded-t ${
                              h.grand_total > 0 ? "bg-amber-500" : "bg-slate-200"
                            }`}
                          />
                        </div>
                        <div className="mt-1 font-mono text-[10px] font-bold text-slate-700">
                          {h.hour}h
                        </div>
                        <div className="font-mono text-[9px] text-slate-500">
                          {h.invoice_count}b
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Top Selling Products */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h3 className="mb-2 text-xs font-bold uppercase text-slate-600">
                  Top 10 Selling Products
                </h3>
                {data.top_products.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    No product sales recorded in this period.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                        <tr className="border-b border-slate-200">
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">Product</th>
                          <th className="px-3 py-2">Department</th>
                          <th className="px-3 py-2 text-right">Qty Sold</th>
                          <th className="px-3 py-2 text-right">Revenue</th>
                          <th className="px-3 py-2 text-right">Est. Profit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {data.top_products.map((prod, idx) => (
                          <tr key={prod.sku} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono font-bold text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-slate-900">
                                {prod.product_name}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500">
                                {prod.sku}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {prod.department_name}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-slate-700">
                              {prod.total_qty} {prod.unit_type}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">
                              {formatInr(prod.revenue)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">
                              {formatInr(prod.estimated_profit)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
