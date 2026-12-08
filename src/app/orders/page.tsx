"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { secureFetch } from "@/lib/fetcher";
import { formatHkd, type MasterOrder } from "@/lib/ledger";

export default function OrdersListPage() {
  const [orders, setOrders] = useState<MasterOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showCleared, setShowCleared] = useState(true);

  useEffect(() => {
    async function loadOrders() {
      try {
        const res = await secureFetch("/api/orders?includeCleared=true");
        const data = await res.json();
        if (Array.isArray(data)) {
          setOrders(data);
        }
      } catch (error) {
        console.error("Failed to fetch orders:", error);
      } finally {
        setLoading(false);
      }
    }
    loadOrders();
  }, []);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (!showCleared && order.allCleared) return false;
      if (!q) return true;
      if ((order.title || "").toLowerCase().includes(q)) return true;
      if (order.batchId.toLowerCase().includes(q)) return true;
      if (order.customers.some((c) => c.customerName.toLowerCase().includes(q))) return true;
      if (
        order.items.some(
          (i) =>
            i.cleanDescription.toLowerCase().includes(q) ||
            (i.orderNumber || "").toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      return false;
    });
  }, [orders, search, showCleared]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-background pb-20">
      <div className="p-6 max-w-2xl mx-auto">
        <header className="mb-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-sm font-bold text-muted-foreground hover:text-primary transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
              返回首頁
            </Link>
            <Link
              href="/split-order"
              className="px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-black shadow-sm active:scale-95 transition-all"
            >
              + 新增分單
            </Link>
          </div>
          <h1 className="text-4xl font-black tracking-tight">大單管理</h1>
          <p className="text-sm text-muted-foreground mt-1">
            查看所有分單大單，隨時修改匯率、買家同金額
          </p>
        </header>

        {/* Filters */}
        <section className="bg-card border border-border rounded-2xl p-4 mb-6 space-y-3 shadow-sm">
          <input
            type="text"
            className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 px-3.5 py-2.5 rounded-xl text-sm font-bold"
            placeholder="搜尋大單名稱、客戶、貨品或訂單編號..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label className="flex items-center justify-between text-xs font-bold text-muted-foreground cursor-pointer px-1">
            <span>顯示已清數大單（共 {orders.length} 張）</span>
            <input
              type="checkbox"
              className="w-4 h-4 rounded border-border text-primary"
              checked={showCleared}
              onChange={(e) => setShowCleared(e.target.checked)}
            />
          </label>
        </section>

        {/* Master Orders List */}
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const rateLabel =
              order.exchangeRates.length === 0
                ? "HKD"
                : order.exchangeRates.length === 1
                  ? `@ ${order.exchangeRates[0]}`
                  : "多匯率";

            return (
              <Link
                key={order.batchId}
                href={`/orders/${order.batchId}`}
                className="block bg-card border border-border rounded-2xl p-4 shadow-sm hover:border-primary/50 active:scale-[0.99] transition-all"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-black truncate">
                        {order.title || "未命名大單"}
                      </h2>
                      {order.allCleared && (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded bg-muted text-muted-foreground">
                          已清數
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-muted-foreground">
                      <span>{order.purchaseDate}</span>
                      <span>·</span>
                      <span className="font-mono">{order.batchId}</span>
                      <span>·</span>
                      <span>{order.itemCount} 件商品</span>
                      <span>·</span>
                      <span>{rateLabel}</span>
                      {order.shippingItems.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-black">
                          📦 含運費 ${formatHkd(order.shippingTotalHkd)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {order.customers.map((c) => (
                        <span
                          key={c.customerId}
                          className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-muted/60 text-foreground"
                        >
                          {c.customerName} ×{c.itemCount}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-lg font-black text-primary tabular-nums">
                      HKD ${formatHkd(order.totalHkd)}
                    </div>
                    {order.totalJpy > 0 && (
                      <div className="text-xs font-bold text-muted-foreground tabular-nums">
                        ¥{order.totalJpy.toLocaleString()}
                      </div>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}

          {filteredOrders.length === 0 && (
            <div className="bg-card border border-border rounded-2xl p-10 text-center space-y-3">
              <div className="text-sm font-bold text-muted-foreground">
                {orders.length === 0 ? "暫時未有分單大單紀錄" : "搵唔到符合條件的大單"}
              </div>
              {orders.length === 0 && (
                <Link
                  href="/split-order"
                  className="inline-block px-4 py-2.5 rounded-xl bg-primary text-white text-xs font-black"
                >
                  去新增第一張分單
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
