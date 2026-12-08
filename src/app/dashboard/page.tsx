"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { secureFetch } from "@/lib/fetcher";
import type { Customer, Item, Payment } from "@/lib/google-sheets/api";
import { parseItemDescription, round2 } from "@/lib/item-tags";
import { calculateCustomerBalance, formatBalanceText, formatHkd } from "@/lib/ledger";

type PeriodFilter = "all" | "this_month" | "last_month" | "last_3m" | "this_year";
type CategoryFilter = "all" | "goods" | "shipping";
type LeaderboardSort = "spend" | "count" | "balance";

function extractYearMonth(dateStr: string): { year: number; month: number; ym: string } | null {
  const match = String(dateStr || "").trim().match(/^(\d{4})-(\d{1,2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!year || month < 1 || month > 12) return null;
  return {
    year,
    month,
    ym: `${year}-${String(month).padStart(2, "0")}`,
  };
}

function matchesPeriod(dateStr: string, period: PeriodFilter, now: Date): boolean {
  if (period === "all") return true;
  const parsed = extractYearMonth(dateStr);
  if (!parsed) return false;

  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;

  if (period === "this_month") {
    return parsed.year === curYear && parsed.month === curMonth;
  }
  if (period === "last_month") {
    const prev = new Date(curYear, curMonth - 2, 1);
    return parsed.year === prev.getFullYear() && parsed.month === prev.getMonth() + 1;
  }
  if (period === "last_3m") {
    const curIdx = curYear * 12 + (curMonth - 1);
    const targetIdx = parsed.year * 12 + (parsed.month - 1);
    return targetIdx >= curIdx - 2 && targetIdx <= curIdx;
  }
  if (period === "this_year") {
    return parsed.year === curYear;
  }
  return true;
}

export default function SpendingDashboardPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);

  const [period, setPeriod] = useState<PeriodFilter>("all");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [includeCleared, setIncludeCleared] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [sortBy, setSortBy] = useState<LeaderboardSort>("spend");
  const [search, setSearch] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(30);

  useEffect(() => {
    async function load() {
      try {
        const [custRes, itemRes, payRes] = await Promise.all([
          secureFetch("/api/customers"),
          secureFetch("/api/items?includeCleared=true"),
          secureFetch("/api/payments?includeCleared=true"),
        ]);
        const [custData, itemData, payData] = await Promise.all([
          custRes.json(),
          itemRes.json(),
          payRes.json(),
        ]);
        if (Array.isArray(custData)) setCustomers(custData);
        if (Array.isArray(itemData)) setItems(itemData);
        if (Array.isArray(payData)) setPayments(payData);
      } catch (error) {
        console.error("Failed to fetch dashboard data:", error);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c.name])),
    [customers]
  );

  // Active uncleared balance per customer (always calculated on uncleared items/payments)
  const activeBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of customers) {
      map.set(c.id, calculateCustomerBalance(c.id, items, payments).balance);
    }
    return map;
  }, [customers, items, payments]);

  const totalNetBalance = useMemo(() => {
    let sum = 0;
    for (const b of activeBalances.values()) {
      sum += b;
    }
    return round2(sum);
  }, [activeBalances]);

  const enrichedItems = useMemo(() => {
    return items.map((item) => {
      const parsed = parseItemDescription(item.description);
      const isShipping = parsed.type === "shipping";
      const ymInfo = extractYearMonth(item.purchaseDate);
      return {
        ...item,
        customerName: customerMap.get(item.customerId) || "未知客戶",
        parsed,
        isShipping,
        ym: ymInfo?.ym || "未知日期",
        batchLinkId: parsed.batchId || parsed.linkedOrderBatchId || null,
      };
    });
  }, [items, customerMap]);

  const periodFilteredItems = useMemo(() => {
    const now = new Date();
    return enrichedItems.filter((item) => {
      if (!includeCleared && item.cleared) return false;
      if (category === "goods" && item.isShipping) return false;
      if (category === "shipping" && !item.isShipping) return false;
      if (!matchesPeriod(item.purchaseDate, period, now)) return false;
      return true;
    });
  }, [enrichedItems, includeCleared, category, period]);

  const periodFilteredPaymentsIn = useMemo(() => {
    const now = new Date();
    return payments.filter((p) => {
      if (!includeCleared && p.cleared) return false;
      if ((p.direction || "in") !== "in") return false;
      if (!matchesPeriod(p.paymentDate, period, now)) return false;
      return true;
    });
  }, [payments, includeCleared, period]);

  // Monthly chart buckets
  const monthlySeries = useMemo(() => {
    const map = new Map<string, { ym: string; totalHkd: number; totalJpy: number; count: number }>();
    for (const item of periodFilteredItems) {
      if (item.ym === "未知日期") continue;
      const existing = map.get(item.ym);
      if (existing) {
        existing.totalHkd = round2(existing.totalHkd + item.costHkd);
        existing.totalJpy = round2(existing.totalJpy + item.costJpy);
        existing.count += 1;
      } else {
        map.set(item.ym, {
          ym: item.ym,
          totalHkd: round2(item.costHkd),
          totalJpy: round2(item.costJpy),
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  }, [periodFilteredItems]);

  const activeMonthData = useMemo(
    () => monthlySeries.find((m) => m.ym === selectedMonth) || null,
    [monthlySeries, selectedMonth]
  );

  // Items further narrowed by selectedMonth (if clicked on chart)
  const scopedItems = useMemo(() => {
    if (!selectedMonth) return periodFilteredItems;
    return periodFilteredItems.filter((i) => i.ym === selectedMonth);
  }, [periodFilteredItems, selectedMonth]);

  // KPI metrics
  const kpis = useMemo(() => {
    const totalSpendHkd = round2(scopedItems.reduce((s, i) => s + i.costHkd, 0));
    const totalSpendJpy = round2(scopedItems.reduce((s, i) => s + i.costJpy, 0));
    const itemCount = scopedItems.length;

    const scopedPaymentsIn = selectedMonth
      ? periodFilteredPaymentsIn.filter((p) => extractYearMonth(p.paymentDate)?.ym === selectedMonth)
      : periodFilteredPaymentsIn;
    const totalPaidInHkd = round2(scopedPaymentsIn.reduce((s, p) => s + p.amountHkd, 0));

    const activeBuyerIds = new Set(scopedItems.map((i) => i.customerId));
    const activeBuyerCount = activeBuyerIds.size;
    const avgPerBuyer = activeBuyerCount > 0 ? round2(totalSpendHkd / activeBuyerCount) : 0;

    return {
      totalSpendHkd,
      totalSpendJpy,
      itemCount,
      totalPaidInHkd,
      activeBuyerCount,
      avgPerBuyer,
    };
  }, [scopedItems, periodFilteredPaymentsIn, selectedMonth]);

  // Customer Leaderboard
  const leaderboard = useMemo(() => {
    const map = new Map<
      string,
      {
        customerId: string;
        customerName: string;
        totalHkd: number;
        totalJpy: number;
        goodsCount: number;
        shippingCount: number;
        totalCount: number;
        lastDate: string;
        activeBalance: number;
      }
    >();

    for (const c of customers) {
      map.set(c.id, {
        customerId: c.id,
        customerName: c.name,
        totalHkd: 0,
        totalJpy: 0,
        goodsCount: 0,
        shippingCount: 0,
        totalCount: 0,
        lastDate: "",
        activeBalance: activeBalances.get(c.id) ?? 0,
      });
    }

    for (const item of scopedItems) {
      let entry = map.get(item.customerId);
      if (!entry) {
        entry = {
          customerId: item.customerId,
          customerName: item.customerName,
          totalHkd: 0,
          totalJpy: 0,
          goodsCount: 0,
          shippingCount: 0,
          totalCount: 0,
          lastDate: "",
          activeBalance: activeBalances.get(item.customerId) ?? 0,
        };
        map.set(item.customerId, entry);
      }

      entry.totalHkd = round2(entry.totalHkd + item.costHkd);
      entry.totalJpy = round2(entry.totalJpy + item.costJpy);
      entry.totalCount += 1;
      if (item.isShipping) entry.shippingCount += 1;
      else entry.goodsCount += 1;
      if (!entry.lastDate || item.purchaseDate > entry.lastDate) {
        entry.lastDate = item.purchaseDate;
      }
    }

    const list = Array.from(map.values()).filter(
      (x) => x.totalCount > 0 || Math.abs(x.activeBalance) > 0.01
    );

    if (sortBy === "count") {
      list.sort((a, b) => b.totalCount - a.totalCount || b.totalHkd - a.totalHkd);
    } else if (sortBy === "balance") {
      list.sort((a, b) => b.activeBalance - a.activeBalance || b.totalHkd - a.totalHkd);
    } else {
      list.sort((a, b) => b.totalHkd - a.totalHkd || b.totalCount - a.totalCount);
    }

    return list;
  }, [customers, scopedItems, activeBalances, sortBy]);

  const maxCustomerSpend = useMemo(
    () => Math.max(1, ...leaderboard.map((x) => x.totalHkd)),
    [leaderboard]
  );

  // Records Table
  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedItems
      .filter((item) => {
        if (selectedCustomerId && item.customerId !== selectedCustomerId) return false;
        if (!q) return true;
        return (
          item.parsed.cleanDescription.toLowerCase().includes(q) ||
          item.customerName.toLowerCase().includes(q) ||
          (item.parsed.batchTitle || "").toLowerCase().includes(q) ||
          (item.parsed.orderNumber || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.purchaseDate || "").localeCompare(a.purchaseDate || ""));
  }, [scopedItems, selectedCustomerId, search]);

  const visibleRecords = filteredRecords.slice(0, visibleLimit);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  const maxMonthlyHkd = Math.max(1, ...monthlySeries.map((m) => m.totalHkd));

  return (
    <main className="min-h-screen bg-background pb-24">
      <div className="p-6 max-w-2xl mx-auto space-y-6">
        <header>
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-sm font-bold text-muted-foreground hover:text-primary transition-colors mb-4"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
            返回首頁
          </Link>
          <h1 className="text-4xl font-black tracking-tight">顧客消費總覽</h1>
          <p className="text-sm text-muted-foreground mt-1">
            追蹤每位顧客消費額、趨勢與對帳狀況
          </p>
        </header>

        {/* Filters */}
        <section className="bg-card border border-border rounded-3xl p-4 space-y-3 shadow-sm">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { key: "all", label: "全部" },
                { key: "this_month", label: "本月" },
                { key: "last_month", label: "上月" },
                { key: "last_3m", label: "近3個月" },
                { key: "this_year", label: "今年" },
              ] as const
            ).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setPeriod(p.key);
                  setSelectedMonth("");
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all ${
                  period === p.key
                    ? "bg-primary text-white"
                    : "bg-muted/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-1.5 bg-muted/40 p-1 rounded-2xl border border-border">
            {(
              [
                { key: "all", label: "全部消費" },
                { key: "goods", label: "代購商品" },
                { key: "shipping", label: "運費分攤" },
              ] as const
            ).map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setCategory(c.key)}
                className={`py-2 rounded-xl text-xs font-black transition-all ${
                  category === c.key ? "bg-card shadow-sm text-foreground" : "text-muted-foreground"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between text-xs font-bold text-muted-foreground cursor-pointer px-1">
            <span>包含已清數紀錄（現時結餘只計未清數）</span>
            <input
              type="checkbox"
              className="w-4 h-4 rounded border-border text-primary"
              checked={includeCleared}
              onChange={(e) => setIncludeCleared(e.target.checked)}
            />
          </label>
        </section>

        {/* KPI 2x2 Grid */}
        <section className="grid grid-cols-2 gap-3">
          <div className="bg-card border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
              期間總消費
            </div>
            <div className="text-2xl font-black text-primary tabular-nums">
              HKD ${formatHkd(kpis.totalSpendHkd)}
            </div>
            <div className="text-[11px] font-bold text-muted-foreground mt-1 tabular-nums">
              ¥{kpis.totalSpendJpy.toLocaleString()} · {kpis.itemCount} 筆
            </div>
          </div>

          <div className="bg-card border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
              期間已收款 / 客代買
            </div>
            <div className="text-2xl font-black text-success tabular-nums">
              HKD ${formatHkd(kpis.totalPaidInHkd)}
            </div>
            <div className="text-[11px] font-bold text-muted-foreground mt-1">
              方向：客俾錢／幫我買
            </div>
          </div>

          <div className="bg-card border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
              活躍消費客戶
            </div>
            <div className="text-2xl font-black tabular-nums">
              {kpis.activeBuyerCount} / {customers.length} 位
            </div>
            <div className="text-[11px] font-bold text-muted-foreground mt-1 tabular-nums">
              平均每位 ${formatHkd(kpis.avgPerBuyer)}
            </div>
          </div>

          <div className="bg-card border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
              現時總應收結餘
            </div>
            <div
              className={`text-xl font-black tabular-nums ${
                totalNetBalance > 0.01
                  ? "text-destructive"
                  : totalNetBalance < -0.01
                    ? "text-success"
                    : "text-muted-foreground"
              }`}
            >
              {totalNetBalance > 0.01
                ? `總客欠我 $${formatHkd(totalNetBalance)}`
                : totalNetBalance < -0.01
                  ? `總我欠客 $${formatHkd(Math.abs(totalNetBalance))}`
                  : "全部已清數"}
            </div>
            <div className="text-[11px] font-bold text-muted-foreground mt-1">
              未結清淨額
            </div>
          </div>
        </section>

        {/* Monthly Trend Bar Chart */}
        {monthlySeries.length > 0 && (
          <section className="bg-card border border-border rounded-3xl p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                每月消費趨勢（點擊柱條篩選）
              </h2>
              {selectedMonth && (
                <button
                  type="button"
                  onClick={() => setSelectedMonth("")}
                  className="text-xs font-black text-primary underline"
                >
                  清除月份 ({selectedMonth})
                </button>
              )}
            </div>

            <div className="flex items-end gap-2 h-40 pt-4 overflow-x-auto pb-1">
              {monthlySeries.map((m) => {
                const heightPct = Math.max(8, Math.round((m.totalHkd / maxMonthlyHkd) * 100));
                const isSelected = selectedMonth === m.ym;

                return (
                  <button
                    key={m.ym}
                    type="button"
                    onClick={() => setSelectedMonth(isSelected ? "" : m.ym)}
                    className="flex-1 min-w-[44px] flex flex-col items-center gap-1.5 h-full justify-end group"
                  >
                    <div className="text-[10px] font-bold text-muted-foreground tabular-nums">
                      ${formatHkd(m.totalHkd)}
                    </div>
                    <div className="w-full flex items-end justify-center flex-1">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full max-w-[36px] rounded-t-xl transition-all ${
                          isSelected
                            ? "bg-primary shadow-md shadow-primary/30"
                            : "bg-primary/40 group-hover:bg-primary/70"
                        }`}
                      />
                    </div>
                    <div
                      className={`text-[10px] font-black tabular-nums ${
                        isSelected ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {m.ym.slice(2)}
                    </div>
                  </button>
                );
              })}
            </div>

            {activeMonthData && (
              <div className="bg-primary/5 border border-primary/20 rounded-2xl px-4 py-2.5 flex items-center justify-between text-xs font-black">
                <span>已選月份：{activeMonthData.ym}（{activeMonthData.count} 筆）</span>
                <span className="text-primary tabular-nums">
                  HKD ${formatHkd(activeMonthData.totalHkd)}
                  {activeMonthData.totalJpy > 0 && ` / ¥${activeMonthData.totalJpy.toLocaleString()}`}
                </span>
              </div>
            )}
          </section>
        )}

        {/* Customer Spending Leaderboard */}
        <section className="bg-card border border-border rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">
              顧客消費排行榜
            </h2>
            <div className="flex gap-1 bg-muted/50 p-1 rounded-xl">
              {(
                [
                  { key: "spend", label: "按消費額" },
                  { key: "count", label: "按件數" },
                  { key: "balance", label: "按未結清欠款" },
                ] as const
              ).map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setSortBy(s.key)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all ${
                    sortBy === s.key ? "bg-card shadow-sm text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {leaderboard.map((row, idx) => {
              const barPct = Math.min(100, Math.round((row.totalHkd / maxCustomerSpend) * 100));
              const isFiltered = selectedCustomerId === row.customerId;

              return (
                <div
                  key={row.customerId}
                  className={`border rounded-2xl p-3.5 transition-all ${
                    isFiltered ? "border-primary bg-primary/5" : "border-border bg-background"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedCustomerId(isFiltered ? "" : row.customerId)
                      }
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-muted text-[10px] font-black flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-black text-sm truncate">{row.customerName}</span>
                        <span
                          className={`text-[10px] font-black px-1.5 py-0.5 rounded tabular-nums ${
                            row.activeBalance > 0.01
                              ? "bg-destructive/10 text-destructive"
                              : row.activeBalance < -0.01
                                ? "bg-success/10 text-success"
                                : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {formatBalanceText(row.activeBalance)}
                        </span>
                      </div>

                      <div className="mt-2 w-full bg-muted rounded-full h-2 overflow-hidden">
                        <div
                          style={{ width: `${barPct}%` }}
                          className="h-full bg-primary rounded-full transition-all"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] font-bold text-muted-foreground tabular-nums">
                        <span>代購 {row.goodsCount} 件</span>
                        <span>·</span>
                        <span>運費 {row.shippingCount} 筆</span>
                        {row.lastDate && (
                          <>
                            <span>·</span>
                            <span>最近 {row.lastDate}</span>
                          </>
                        )}
                      </div>
                    </button>

                    <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                      <div className="text-base font-black text-primary tabular-nums">
                        ${formatHkd(row.totalHkd)}
                      </div>
                      {row.totalJpy > 0 && (
                        <div className="text-[10px] font-bold text-muted-foreground tabular-nums">
                          ¥{row.totalJpy.toLocaleString()}
                        </div>
                      )}
                      <Link
                        href={`/customer/${row.customerId}`}
                        className="text-[11px] font-black text-primary hover:underline"
                      >
                        對帳頁 →
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
            {leaderboard.length === 0 && (
              <div className="text-center py-6 text-sm text-muted-foreground">
                呢段時間暫時未有消費數據
              </div>
            )}
          </div>
        </section>

        {/* Consumption Records List */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">
              消費記錄明細 ({filteredRecords.length} 筆)
            </h2>
            {selectedCustomerId && (
              <button
                type="button"
                onClick={() => setSelectedCustomerId("")}
                className="text-xs font-black text-primary underline"
              >
                顯示全部客戶
              </button>
            )}
          </div>

          <div className="bg-card border border-border rounded-2xl p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 shadow-sm">
            <select
              className="bg-background border-2 border-border focus:border-primary px-3 py-2 rounded-xl text-xs font-bold"
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
            >
              <option value="">全部客戶</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input
              type="text"
              className="bg-background border-2 border-border focus:border-primary px-3 py-2 rounded-xl text-xs font-bold"
              placeholder="搜尋貨品、大單名稱或客戶..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="space-y-2.5">
            {visibleRecords.map((item) => (
              <div key={item.id} className="bg-card border border-border rounded-2xl p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-bold text-muted-foreground">
                        {item.purchaseDate}
                      </span>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded bg-primary/10 text-primary">
                        {item.customerName}
                      </span>
                      <span
                        className={`text-[10px] font-black px-1.5 py-0.5 rounded ${
                          item.isShipping
                            ? "bg-muted text-foreground"
                            : "bg-destructive/10 text-destructive"
                        }`}
                      >
                        {item.isShipping ? "📦 運費" : "🛍️ 代購"}
                      </span>
                      {item.cleared && (
                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          已清數
                        </span>
                      )}
                      {item.batchLinkId && (
                        <Link
                          href={`/orders/${item.batchLinkId}`}
                          className="text-[10px] font-black px-1.5 py-0.5 rounded bg-primary/10 text-primary hover:underline"
                        >
                          📋 {item.parsed.batchTitle || "大單"}
                        </Link>
                      )}
                    </div>

                    <div className="font-bold text-sm break-words">
                      {item.parsed.cleanDescription}
                    </div>

                    {item.costJpy > 0 && (
                      <div className="text-[11px] font-bold text-muted-foreground tabular-nums">
                        ¥{item.costJpy.toLocaleString()} @ {item.exchangeRate}
                      </div>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-base font-black tabular-nums">
                      HKD ${formatHkd(item.costHkd)}
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {filteredRecords.length === 0 && (
              <div className="bg-card border border-border rounded-2xl p-8 text-center text-sm text-muted-foreground">
                未有符合篩選條件的消費記錄
              </div>
            )}

            {filteredRecords.length > visibleLimit && (
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + 30)}
                className="w-full bg-card border border-border p-3.5 rounded-2xl text-xs font-black text-primary hover:border-primary/50"
              >
                載入更多（剩餘 {filteredRecords.length - visibleLimit} 筆）
              </button>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
