"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { secureFetch } from "@/lib/fetcher";
import type { Customer, Item, Payment } from "@/lib/google-sheets/api";
import { calculateCustomerBalance, formatBalanceText } from "@/lib/ledger";
import { round2 } from "@/lib/item-tags";

type PaymentMode = "cust_pay" | "cust_buy" | "sam_pay";

const MODE_CONFIG: Record<
  PaymentMode,
  {
    direction: "in" | "out";
    method: string;
    icon: string;
    title: string;
    subtitle: string;
    placeholder: string;
    toneClass: string;
  }
> = {
  cust_pay: {
    direction: "in",
    method: "收款",
    icon: "💰",
    title: "客還錢俾我（收款）",
    subtitle: "客過數／現金找數 · 減少「客欠我」結餘",
    placeholder: "例如：PayMe / FPS 找數",
    toneClass: "border-success bg-success/5 text-success",
  },
  cust_buy: {
    direction: "in",
    method: "客幫我買",
    icon: "🛒",
    title: "客幫我買嘢（客代購）",
    subtitle: "客幫我代買貨品 · 抵銷客欠款／計入「我欠客」",
    placeholder: "例如：客幫我買咗 XX",
    toneClass: "border-success bg-success/5 text-success",
  },
  sam_pay: {
    direction: "out",
    method: "我找數",
    icon: "💸",
    title: "我找數／退錢俾客（付款）",
    subtitle: "我過數還錢／退差額 · 減少「我欠客」結餘",
    placeholder: "例如：FPS 轉返俾客 / 退差額",
    toneClass: "border-destructive bg-destructive/5 text-destructive",
  },
};

export default function AddPayment() {
  const router = useRouter();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(false);

  const [mode, setMode] = useState<PaymentMode>("cust_pay");
  const [customerId, setCustomerId] = useState("");
  const [amountHkd, setAmountHkd] = useState("");
  const [note, setNote] = useState("");
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split("T")[0]);

  useEffect(() => {
    Promise.all([
      secureFetch("/api/customers").then((r) => r.json()),
      secureFetch("/api/items").then((r) => r.json()),
      secureFetch("/api/payments").then((r) => r.json()),
    ])
      .then(([custData, itemData, payData]) => {
        if (Array.isArray(custData)) setCustomers(custData);
        if (Array.isArray(itemData)) setItems(itemData);
        if (Array.isArray(payData)) setPayments(payData);
      })
      .catch((err) => console.error("Failed to fetch payment page data:", err));
  }, []);

  const currentSummary = useMemo(() => {
    if (!customerId) return null;
    return calculateCustomerBalance(customerId, items, payments);
  }, [customerId, items, payments]);

  const parsedAmount = Number(amountHkd);
  const hasValidAmount = Number.isFinite(parsedAmount) && parsedAmount > 0;
  const activeConfig = MODE_CONFIG[mode];

  const projectedBalance = useMemo(() => {
    if (!currentSummary || !hasValidAmount) return null;
    const delta = activeConfig.direction === "in" ? -parsedAmount : parsedAmount;
    return round2(currentSummary.balance + delta);
  }, [currentSummary, hasValidAmount, parsedAmount, activeConfig.direction]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || !hasValidAmount) return;

    setLoading(true);
    try {
      const res = await secureFetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId,
          amountHkd: round2(parsedAmount),
          direction: activeConfig.direction,
          method: activeConfig.method,
          note: note.trim(),
          paymentDate,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        alert(errData?.error || "提交失敗");
        return;
      }
      router.push("/");
    } catch {
      alert("提交失敗，請檢查網路連線");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-background p-6 pb-20">
      <div className="max-w-lg mx-auto">
        <header className="mb-8">
          <Link href="/" className="text-xs font-black uppercase text-muted-foreground mb-4 inline-block">
            ← 返回首頁
          </Link>
          <h1 className="text-4xl font-black tracking-tight">資金往來</h1>
          <p className="text-sm text-muted-foreground mt-1">
            記錄收款、客幫我買嘢，或我退錢／找數俾客
          </p>
        </header>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="bg-card border border-border p-6 rounded-3xl space-y-6 shadow-sm">
            <div className="space-y-1.5">
              <label className="text-xs font-black uppercase text-muted-foreground">1. 選擇客戶 *</label>
              <select
                className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-4 rounded-2xl font-bold"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                required
              >
                <option value="">-- 選擇客戶 --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black uppercase text-muted-foreground">2. 選擇交易類型 *</label>
              <div className="space-y-2.5">
                {(Object.keys(MODE_CONFIG) as PaymentMode[]).map((key) => {
                  const cfg = MODE_CONFIG[key];
                  const selected = mode === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setMode(key)}
                      className={`w-full text-left p-4 rounded-2xl border-2 transition-all ${
                        selected ? cfg.toneClass : "border-border bg-background hover:border-muted-foreground/30"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-lg">{cfg.icon}</span>
                        <div className="min-w-0">
                          <div className="text-sm font-black">{cfg.title}</div>
                          <div className="text-[11px] font-bold opacity-75 mt-0.5">{cfg.subtitle}</div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-black uppercase text-muted-foreground">3. 金額 (HKD) *</label>
                <input
                  className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-4 rounded-2xl font-bold text-2xl tabular-nums"
                  type="number"
                  step="0.01"
                  min="0"
                  value={amountHkd}
                  onChange={(e) => setAmountHkd(e.target.value)}
                  required
                  placeholder="0.00"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-black uppercase text-muted-foreground">4. 日期</label>
                <input
                  className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-4 rounded-2xl font-bold"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                />
              </div>
            </div>

            {/* Live Balance Preview */}
            {currentSummary && (
              <div className="bg-muted/50 border border-border rounded-2xl p-4 space-y-1.5">
                <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  即時結餘預覽
                </div>
                <div className="text-sm font-bold flex items-center justify-between">
                  <span>目前結餘</span>
                  <span
                    className={`font-black tabular-nums ${
                      currentSummary.balance > 0.01
                        ? "text-destructive"
                        : currentSummary.balance < -0.01
                          ? "text-success"
                          : "text-muted-foreground"
                    }`}
                  >
                    {formatBalanceText(currentSummary.balance)}
                  </span>
                </div>
                {projectedBalance !== null && (
                  <div className="text-sm font-black flex items-center justify-between pt-1 border-t border-border/60">
                    <span>記帳後結餘</span>
                    <span className="tabular-nums text-primary">
                      {formatBalanceText(currentSummary.balance)} → {formatBalanceText(projectedBalance)}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-black uppercase text-muted-foreground">5. 備註 *</label>
              <input
                className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-4 rounded-2xl font-bold"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                required
                placeholder={activeConfig.placeholder}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !customerId || !hasValidAmount || !note.trim()}
            className="w-full bg-primary text-white p-5 rounded-2xl font-black text-lg shadow-lg shadow-primary/20 active:scale-[0.98] transition-all disabled:opacity-50"
          >
            {loading ? "處理中..." : "確認記錄"}
          </button>
        </form>
      </div>
    </main>
  );
}
