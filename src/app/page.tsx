"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { secureFetch } from "@/lib/fetcher";
import type { Customer, Item, Payment } from "@/lib/google-sheets/api";
import { calculateCustomerBalance, formatBalanceText, formatHkd } from "@/lib/ledger";
import { round2 } from "@/lib/item-tags";

interface CustomerSummary {
  id: string;
  name: string;
  totalOwedByCust: number;
  totalOwedBySam: number;
  balance: number;
}

export default function Dashboard() {
  const [summaries, setSummaries] = useState<CustomerSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const [custRes, itemRes, payRes] = await Promise.all([
          secureFetch("/api/customers"),
          secureFetch("/api/items"),
          secureFetch("/api/payments"),
        ]);

        const customers: Customer[] = await custRes.json();
        const items: Item[] = await itemRes.json();
        const payments: Payment[] = await payRes.json();

        const data: CustomerSummary[] = (Array.isArray(customers) ? customers : []).map((c) => {
          const summary = calculateCustomerBalance(
            c.id,
            Array.isArray(items) ? items : [],
            Array.isArray(payments) ? payments : []
          );

          return {
            id: c.id,
            name: c.name,
            totalOwedByCust: summary.totalOwedByCust,
            totalOwedBySam: summary.totalOwedBySam,
            balance: summary.balance,
          };
        });

        setSummaries(data);
      } catch (error) {
        console.error("Failed to fetch dashboard data", error);
      } finally {
        setLoading(false);
      }
    }

    fetchData();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  const totalOwedByCustSum = round2(summaries.reduce((sum, s) => sum + s.totalOwedByCust, 0));
  const totalOwedBySamSum = round2(summaries.reduce((sum, s) => sum + s.totalOwedBySam, 0));
  const netBalanceSum = round2(totalOwedByCustSum - totalOwedBySamSum);

  return (
    <main className="min-h-screen bg-background pb-20">
      <div className="p-6 max-w-2xl mx-auto">
        <header className="flex items-start justify-between gap-4 mb-8">
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl font-extrabold tracking-tight">fun card 收數簿</h1>
            <p className="text-sm text-muted-foreground">代購記帳 · 分單 · 分運費 · 對帳</p>
          </div>
          <Link
            href="/dashboard"
            className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-black shadow-sm hover:border-primary/50 active:scale-95 transition-all"
          >
            <span>📊</span>
            <span>消費總覽</span>
          </Link>
        </header>

        <section className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-8">
          <Link
            href="/split-order"
            className="flex flex-col items-center justify-center gap-1.5 p-4 bg-primary/10 border-2 border-primary rounded-2xl shadow-sm active:scale-95 transition-transform text-center"
          >
            <span className="text-xl">✂️</span>
            <span className="text-xs font-black text-primary">訂單分單</span>
            <span className="text-[10px] font-bold text-primary/80">貼上大單 · 分配客戶</span>
          </Link>

          <Link
            href="/orders"
            className="flex flex-col items-center justify-center gap-1.5 p-4 bg-card border border-border rounded-2xl shadow-sm active:scale-95 transition-transform text-center"
          >
            <span className="text-xl">📋</span>
            <span className="text-xs font-black">大單管理</span>
            <span className="text-[10px] font-bold text-muted-foreground">睇返大單 · 改匯率/買家</span>
          </Link>

          <Link
            href="/split-shipping"
            className="flex flex-col items-center justify-center gap-1.5 p-4 bg-card border border-border rounded-2xl shadow-sm active:scale-95 transition-transform text-center"
          >
            <span className="text-xl">📦</span>
            <span className="text-xs font-black">運費分攤</span>
            <span className="text-[10px] font-bold text-muted-foreground">我先俾運費 · 多人分帳</span>
          </Link>

          <Link
            href="/add-item"
            className="flex flex-col items-center justify-center gap-1.5 p-4 bg-card border border-border rounded-2xl shadow-sm active:scale-95 transition-transform text-center"
          >
            <span className="text-xl">🛍️</span>
            <span className="text-xs font-black">我幫客買嘢</span>
            <span className="text-[10px] font-bold text-muted-foreground">單筆代購 · 客欠我</span>
          </Link>

          <Link
            href="/add-payment"
            className="flex flex-col items-center justify-center gap-1.5 p-4 bg-card border border-border rounded-2xl shadow-sm active:scale-95 transition-transform text-center"
          >
            <span className="text-xl">💸</span>
            <span className="text-xs font-black">資金往來</span>
            <span className="text-[10px] font-bold text-muted-foreground">收款 · 客幫我買 · 我找數</span>
          </Link>

          <Link
            href="/add-customer"
            className="flex flex-col items-center justify-center gap-1.5 p-4 bg-card border border-border rounded-2xl shadow-sm active:scale-95 transition-transform text-center"
          >
            <span className="text-xl">👤</span>
            <span className="text-xs font-black">新客戶</span>
            <span className="text-[10px] font-bold text-muted-foreground">建立客戶檔案</span>
          </Link>
        </section>

        {/* Compact Ledger Overview */}
        <section className="bg-card border border-border rounded-2xl p-4 mb-6 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-[11px] font-black uppercase tracking-widest text-muted-foreground">
              總帳概覽
            </span>
            <Link
              href="/dashboard"
              className="text-xs font-black text-primary hover:underline"
            >
              睇顧客消費 Dashboard →
            </Link>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-muted/50 rounded-xl p-2.5">
              <div className="text-[10px] font-bold text-muted-foreground mb-0.5">客欠我合計</div>
              <div className="text-sm font-black tabular-nums">${formatHkd(totalOwedByCustSum)}</div>
            </div>
            <div className="bg-muted/50 rounded-xl p-2.5">
              <div className="text-[10px] font-bold text-muted-foreground mb-0.5">我欠客合計</div>
              <div className="text-sm font-black tabular-nums">${formatHkd(totalOwedBySamSum)}</div>
            </div>
            <div className="bg-muted/50 rounded-xl p-2.5">
              <div className="text-[10px] font-bold text-muted-foreground mb-0.5">總淨結餘</div>
              <div
                className={`text-sm font-black tabular-nums ${
                  netBalanceSum > 0.01
                    ? "text-destructive"
                    : netBalanceSum < -0.01
                      ? "text-success"
                      : "text-muted-foreground"
                }`}
              >
                {netBalanceSum > 0.01
                  ? `應收 $${formatHkd(netBalanceSum)}`
                  : netBalanceSum < -0.01
                    ? `應付 $${formatHkd(Math.abs(netBalanceSum))}`
                    : "已清數"}
              </div>
            </div>
          </div>
        </section>

        <div className="space-y-4">
          <h2 className="text-xs font-black text-muted-foreground uppercase tracking-widest px-1">
            結餘總覽
          </h2>
          <div className="grid gap-3">
            {summaries.map((s) => (
              <Link
                href={`/customer/${s.id}`}
                key={s.id}
                className="bg-card border border-border p-4 rounded-2xl shadow-sm active:scale-[0.98] transition-all block"
              >
                <div className="flex justify-between items-center gap-3">
                  <div className="flex flex-col gap-1 min-w-0">
                    <h3 className="text-lg font-bold truncate">{s.name}</h3>
                    <div className="text-[11px] font-bold text-muted-foreground tabular-nums">
                      <span>客欠我: ${formatHkd(s.totalOwedByCust)}</span>
                      <span className="mx-1.5">·</span>
                      <span>客已付/代買: ${formatHkd(s.totalOwedBySam)}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`text-lg font-black tabular-nums ${
                        s.balance > 0.01
                          ? "text-destructive"
                          : s.balance < -0.01
                            ? "text-success"
                            : "text-muted-foreground"
                      }`}
                    >
                      {formatBalanceText(s.balance)}
                    </div>
                  </div>
                </div>
              </Link>
            ))}
            {summaries.length === 0 && (
              <div className="bg-card border border-border rounded-2xl p-8 text-center text-sm text-muted-foreground">
                未有客戶資料，請先點擊上方「新客戶」建立。
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
