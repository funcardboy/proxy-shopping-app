"use client";
import { secureFetch } from "@/lib/fetcher";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

type TabKey = "summary" | "timeline";

export default function CustomerDetail() {
  const params = useParams() as any;
  const id = params?.id as string;

  const [tab, setTab] = useState<TabKey>("summary");
  const [customer, setCustomer] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingPaymentId, setUpdatingPaymentId] = useState<string | null>(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState<string>("");
  const [editDirection, setEditDirection] = useState<"in" | "out">("in");

  const [updatingItemId, setUpdatingItemId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemCurrency, setEditItemCurrency] = useState<"JPY" | "HKD">("JPY");
  const [editCostJpy, setEditCostJpy] = useState<string>("");
  const [editExchangeRate, setEditExchangeRate] = useState<string>("");
  const [editCostHkd, setEditCostHkd] = useState<string>("");

  const fetchData = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [custRes, itemRes, payRes] = await Promise.all([
        secureFetch(`/api/customers`),
        secureFetch(`/api/items`),
        secureFetch(`/api/payments`),
      ]);

      const customers = await custRes.json();
      setCustomer(customers.find((c: any) => c.id === id));

      const allItems = await itemRes.json();
      setItems(allItems.filter((i: any) => i.customerId === id));

      const allPayments = await payRes.json();
      setPayments(allPayments.filter((p: any) => p.customerId === id));
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const patchPayment = async (
    paymentId: string,
    patch: { direction?: "in" | "out"; amountHkd?: number }
  ) => {
    setUpdatingPaymentId(paymentId);
    try {
      const res = await secureFetch(`/api/payments/${paymentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "更新失敗");
        return false;
      }

      await fetchData();
      return true;
    } catch (e) {
      alert("更新失敗，請檢查網路連線");
      return false;
    } finally {
      setUpdatingPaymentId(null);
    }
  };

  const startEditPayment = (tx: any) => {
    setEditingPaymentId(tx.id);
    setEditAmount(String(Number(tx.amountHkd) || 0));
    setEditDirection((tx.direction as "in" | "out") || "in");
  };

  const patchItem = async (
    itemId: string,
    payload:
      | { currency: "JPY"; costJpy: number; exchangeRate: number }
      | { currency: "HKD"; costHkd: number }
  ) => {
    setUpdatingItemId(itemId);
    try {
      const res = await secureFetch(`/api/items/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "更新失敗");
        return false;
      }

      await fetchData();
      return true;
    } catch (e) {
      alert("更新失敗，請檢查網路連線");
      return false;
    } finally {
      setUpdatingItemId(null);
    }
  };

  const startEditItem = (tx: any) => {
    setEditingItemId(tx.id);

    const costJpy = Number(tx.costJpy) || 0;
    const exchangeRate = Number(tx.exchangeRate) || 0;
    const costHkd = Number(tx.amountHkd) || 0;

    if (costJpy > 0) {
      setEditItemCurrency("JPY");
      setEditCostJpy(String(costJpy));
      setEditExchangeRate(String(exchangeRate || 0.052));
      setEditCostHkd(String(costHkd));
    } else {
      setEditItemCurrency("HKD");
      setEditCostHkd(String(costHkd));
      setEditCostJpy("0");
      setEditExchangeRate("1");
    }
  };

  const cancelEditItem = () => setEditingItemId(null);

  const saveEditItem = async (itemId: string) => {
    if (editItemCurrency === "HKD") {
      const costHkd = Number(editCostHkd);
      if (!Number.isFinite(costHkd) || costHkd < 0) {
        alert("金額格式唔啱");
        return;
      }
      const ok = await patchItem(itemId, { currency: "HKD", costHkd });
      if (ok) setEditingItemId(null);
      return;
    }

    const costJpy = Number(editCostJpy);
    const exchangeRate = Number(editExchangeRate);
    if (!Number.isFinite(costJpy) || costJpy < 0) {
      alert("JPY 金額格式唔啱");
      return;
    }
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      alert("匯率格式唔啱");
      return;
    }

    const ok = await patchItem(itemId, { currency: "JPY", costJpy, exchangeRate });
    if (ok) setEditingItemId(null);
  };

  const cancelEditPayment = () => {
    setEditingPaymentId(null);
  };

  const saveEditPayment = async (paymentId: string) => {
    const amountHkd = Number(editAmount);
    if (!Number.isFinite(amountHkd) || amountHkd < 0) {
      alert("金額格式唔啱");
      return;
    }

    const ok = await patchPayment(paymentId, { amountHkd, direction: editDirection });
    if (ok) setEditingPaymentId(null);
  };

  const summary = useMemo(() => {
    const samBuyForCust = items.reduce((sum, i) => sum + (Number(i.costHkd) || 0), 0);
    const samPayToCust = payments
      .filter((p) => p.direction === "out")
      .reduce((sum, p) => sum + (Number(p.amountHkd) || 0), 0);
    const custToSam = payments
      .filter((p) => p.direction === "in")
      .reduce((sum, p) => sum + (Number(p.amountHkd) || 0), 0);

    const totalOwedByCust = samBuyForCust + samPayToCust;
    const totalOwedBySam = custToSam;
    const balance = totalOwedByCust - totalOwedBySam;

    return {
      samBuyForCust,
      samPayToCust,
      custToSam,
      totalOwedByCust,
      totalOwedBySam,
      balance,
    };
  }, [items, payments]);

  const timeline = useMemo(() => {
    const txs: any[] = [];

    for (const i of items) {
      const costJpy = Number(i.costJpy) || 0;
      const exchangeRate = Number(i.exchangeRate) || 0;
      const costHkd = Number(i.costHkd) || 0;

      txs.push({
        kind: "item",
        id: i.id,
        label: "我幫客買野",
        date: i.purchaseDate,
        note: i.description,
        amountHkd: costHkd,
        side: "sam",
        costJpy,
        exchangeRate,
        breakdown:
          costJpy > 0
            ? `¥${costJpy.toLocaleString()} @ ${exchangeRate} = HKD ${costHkd.toLocaleString(undefined, {
                maximumFractionDigits: 2,
              })}`
            : null,
      });
    }

    for (const p of payments) {
      const direction = (p.direction as "in" | "out") || "in";
      const amountHkd = Number(p.amountHkd) || 0;

      txs.push({
        kind: "payment",
        id: p.id,
        direction,
        label: direction === "in" ? "客比錢/物我" : "我找數",
        date: p.paymentDate,
        note: p.note,
        amountHkd,
        side: direction === "in" ? "cust" : "sam",
      });
    }

    return txs.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [items, payments]);

  if (loading) return <div className="p-10 text-center font-bold">載入中...</div>;

  const balanceTone =
    summary.balance > 0.01
      ? "border-destructive bg-destructive/5 text-destructive"
      : summary.balance < -0.01
        ? "border-success bg-success/5 text-success"
        : "border-border bg-card";

  return (
    <main className="min-h-screen bg-background p-6">
      <div className="max-w-lg mx-auto">
        <Link href="/" className="text-xs font-black uppercase text-muted-foreground mb-4 inline-block">
          ← 返回收數簿
        </Link>

        <header className="mb-6">
          <h1 className="text-4xl font-black">{customer?.name}</h1>
          <div className={`mt-4 p-6 rounded-3xl border-2 ${balanceTone}`}>
            <div className="text-[10px] font-black uppercase tracking-widest opacity-60 mb-1">最終對帳結餘</div>
            <div className="text-4xl font-black">
              {summary.balance > 0.01
                ? `佢欠我 $${summary.balance.toLocaleString()}`
                : summary.balance < -0.01
                  ? `我欠佢 $${Math.abs(summary.balance).toLocaleString()}`
                  : "已結清"}
            </div>
          </div>
        </header>

        {/* Tabs */}
        <div className="mb-6 bg-muted/40 border border-border rounded-2xl p-1 grid grid-cols-2 gap-1">
          <button
            className={`py-3 rounded-xl font-black text-sm transition-all ${tab === "summary" ? "bg-card shadow-sm" : "text-muted-foreground"}`}
            onClick={() => setTab("summary")}
          >
            結餘
          </button>
          <button
            className={`py-3 rounded-xl font-black text-sm transition-all ${tab === "timeline" ? "bg-card shadow-sm" : "text-muted-foreground"}`}
            onClick={() => setTab("timeline")}
          >
            流水
          </button>
        </div>

        {tab === "summary" && (
          <div className="grid grid-cols-2 gap-3 mb-2">
            <div className="p-4 bg-card border border-border rounded-2xl">
              <div className="text-[10px] font-black uppercase text-muted-foreground mb-1">客欠我 (總額)</div>
              <div className="text-xl font-black">${summary.totalOwedByCust.toLocaleString()}</div>
            </div>
            <div className="p-4 bg-card border border-border rounded-2xl">
              <div className="text-[10px] font-black uppercase text-muted-foreground mb-1">我欠客 (總額)</div>
              <div className="text-xl font-black">${summary.totalOwedBySam.toLocaleString()}</div>
            </div>
          </div>
        )}

        {tab === "timeline" && (
          <div className="space-y-3">
            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground px-1">流水對帳表</h2>
            {timeline.map((tx, idx) => (
              <div key={`${tx.kind}-${tx.id}-${idx}`} className="bg-card border border-border rounded-2xl p-4">
                <div className="flex justify-between items-start gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className={`text-[9px] font-black px-1.5 py-0.5 rounded ${
                          tx.side === "sam" ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success"
                        }`}
                      >
                        {tx.label}
                      </span>
                      <span className="text-[10px] font-bold text-muted-foreground">{tx.date}</span>
                    </div>
                    <div className="font-bold text-sm truncate">{tx.note}</div>
                    {tx.kind === "item" && tx.breakdown && (
                      <div className="text-[10px] font-bold text-muted-foreground mt-1 tabular-nums">{tx.breakdown}</div>
                    )}

                    {tx.kind === "item" && (
                      <div className="mt-2">
                        {editingItemId === tx.id ? (
                          <div className="space-y-2">
                            {editItemCurrency === "JPY" ? (
                              <>
                                <div className="grid grid-cols-2 gap-2">
                                  <div className="space-y-1">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">JPY</div>
                                    <input
                                      className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 px-3 py-2 rounded-xl font-black tabular-nums"
                                      type="number"
                                      value={editCostJpy}
                                      onChange={(e) => setEditCostJpy(e.target.value)}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">匯率</div>
                                    <input
                                      className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 px-3 py-2 rounded-xl font-black tabular-nums"
                                      type="number"
                                      step="0.0001"
                                      value={editExchangeRate}
                                      onChange={(e) => setEditExchangeRate(e.target.value)}
                                    />
                                  </div>
                                </div>
                                <div className="text-[10px] font-bold text-muted-foreground tabular-nums px-1">
                                  ≈ HKD {(Number(editCostJpy || 0) * Number(editExchangeRate || 0)).toLocaleString(undefined, {
                                    maximumFractionDigits: 2,
                                  })}
                                </div>
                              </>
                            ) : (
                              <div className="space-y-1">
                                <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">金額(HKD)</div>
                                <input
                                  className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 px-3 py-2 rounded-xl font-black tabular-nums"
                                  type="number"
                                  value={editCostHkd}
                                  onChange={(e) => setEditCostHkd(e.target.value)}
                                />
                              </div>
                            )}

                            <div className="flex gap-2">
                              <button
                                disabled={updatingItemId === tx.id}
                                onClick={() => saveEditItem(tx.id)}
                                className="px-4 py-2 rounded-xl bg-primary text-white text-[11px] font-black"
                              >
                                儲存
                              </button>
                              <button
                                disabled={updatingItemId === tx.id}
                                onClick={cancelEditItem}
                                className="px-4 py-2 rounded-xl bg-background border border-border text-[11px] font-black text-muted-foreground"
                              >
                                取消
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-[10px] font-bold text-muted-foreground">
                              {tx.costJpy > 0 ? "可改 ¥ + 匯率" : "可改 HKD"}
                            </div>
                            <button
                              onClick={() => startEditItem(tx)}
                              className="text-[11px] font-black text-muted-foreground underline"
                            >
                              改
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {tx.kind === "payment" && (
                      <div className="mt-2">
                        {editingPaymentId === tx.id ? (
                          <div className="space-y-2">
                            <div className="flex gap-2">
                              <button
                                disabled={updatingPaymentId === tx.id}
                                onClick={() => setEditDirection("in")}
                                className={`px-3 py-2 rounded-xl text-[11px] font-black border transition-all ${
                                  editDirection === "in"
                                    ? "bg-success/10 border-success/30 text-success"
                                    : "bg-background border-border text-muted-foreground"
                                } ${updatingPaymentId === tx.id ? "opacity-60" : ""}`}
                              >
                                客比錢/物我
                              </button>
                              <button
                                disabled={updatingPaymentId === tx.id}
                                onClick={() => setEditDirection("out")}
                                className={`px-3 py-2 rounded-xl text-[11px] font-black border transition-all ${
                                  editDirection === "out"
                                    ? "bg-destructive/10 border-destructive/30 text-destructive"
                                    : "bg-background border-border text-muted-foreground"
                                } ${updatingPaymentId === tx.id ? "opacity-60" : ""}`}
                              >
                                我找數
                              </button>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">金額(HKD)</span>
                              <input
                                className="flex-1 bg-background border-2 border-border focus:border-primary focus:ring-0 px-3 py-2 rounded-xl font-black tabular-nums"
                                type="number"
                                value={editAmount}
                                onChange={(e) => setEditAmount(e.target.value)}
                              />
                            </div>

                            <div className="flex gap-2">
                              <button
                                disabled={updatingPaymentId === tx.id}
                                onClick={() => saveEditPayment(tx.id)}
                                className="px-4 py-2 rounded-xl bg-primary text-white text-[11px] font-black"
                              >
                                儲存
                              </button>
                              <button
                                disabled={updatingPaymentId === tx.id}
                                onClick={cancelEditPayment}
                                className="px-4 py-2 rounded-xl bg-background border border-border text-[11px] font-black text-muted-foreground"
                              >
                                取消
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex gap-2">
                              <button
                                disabled={updatingPaymentId === tx.id}
                                onClick={() => patchPayment(tx.id, { direction: "in" })}
                                className={`px-3 py-2 rounded-xl text-[11px] font-black border transition-all ${
                                  tx.direction === "in"
                                    ? "bg-success/10 border-success/30 text-success"
                                    : "bg-background border-border text-muted-foreground"
                                } ${updatingPaymentId === tx.id ? "opacity-60" : ""}`}
                              >
                                客比錢/物我
                              </button>
                              <button
                                disabled={updatingPaymentId === tx.id}
                                onClick={() => patchPayment(tx.id, { direction: "out" })}
                                className={`px-3 py-2 rounded-xl text-[11px] font-black border transition-all ${
                                  tx.direction === "out"
                                    ? "bg-destructive/10 border-destructive/30 text-destructive"
                                    : "bg-background border-border text-muted-foreground"
                                } ${updatingPaymentId === tx.id ? "opacity-60" : ""}`}
                              >
                                我找數
                              </button>
                            </div>

                            <button
                              onClick={() => startEditPayment(tx)}
                              className="text-[11px] font-black text-muted-foreground underline"
                            >
                              改
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div
                    className={`text-lg font-black tabular-nums whitespace-nowrap ${
                      tx.side === "sam" ? "text-destructive" : "text-success"
                    }`}
                  >
                    {tx.side === "sam" ? `-$${Number(tx.amountHkd).toLocaleString()}` : `+$${Number(tx.amountHkd).toLocaleString()}`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
