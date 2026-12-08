"use client";
import { secureFetch } from "@/lib/fetcher";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { parseOrderText, type ParsedItem } from "@/lib/order-parser";
import { formatHkd } from "@/lib/ledger";

type Assignment =
  | { customerId: string }
  | { splits: Array<{ customerId: string; quantity: number }> };

interface CreatedSplitOrder {
  splNumber: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  description: string;
  quantity: number;
  unitPrice: number;
  subtotalJpy: number;
}

export default function SplitOrderPage() {
  const router = useRouter();
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([]);
  const [rawText, setRawText] = useState("");
  const [orderTitle, setOrderTitle] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().split("T")[0]);
  const [parsedItems, setParsedItems] = useState<ParsedItem[]>([]);
  const [assignments, setAssignments] = useState<Record<number, Assignment>>({});
  const [exchangeRate, setExchangeRate] = useState("0.052");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [createdOrders, setCreatedOrders] = useState<CreatedSplitOrder[]>([]);
  const [createdBatchId, setCreatedBatchId] = useState<string>("");
  const [createdTitle, setCreatedTitle] = useState<string | null>(null);

  useEffect(() => {
    secureFetch("/api/customers")
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setCustomers(data);
      })
      .catch((err) => console.error("Fetch customers failed:", err));
  }, []);

  const handleParse = () => {
    const items = parseOrderText(rawText);
    setParsedItems(items);
    setAssignments({});
  };

  const updateAssignment = (idx: number, assignment: Assignment) => {
    setAssignments((prev) => ({ ...prev, [idx]: assignment }));
  };

  const isItemAssigned = (item: ParsedItem, assignment?: Assignment): boolean => {
    if (!assignment) return false;
    if ("customerId" in assignment) {
      return Boolean(assignment.customerId.trim());
    }
    if (!assignment.splits || assignment.splits.length === 0) return false;
    const allHaveCustomerAndQty = assignment.splits.every(
      (s) => Boolean(s.customerId.trim()) && Number.isFinite(s.quantity) && s.quantity > 0
    );
    if (!allHaveCustomerAndQty) return false;
    const totalQty = assignment.splits.reduce((sum, s) => sum + Number(s.quantity), 0);
    return totalQty === item.quantity;
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      const res = await secureFetch("/api/split-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: rawText,
          title: orderTitle.trim() || undefined,
          assignments,
          exchangeRate: Number(exchangeRate),
          status: "Ordered",
          purchaseDate,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setCreatedOrders(data.orders || []);
        setCreatedBatchId(data.batchId || "");
        setCreatedTitle(data.title || null);
        setSubmitted(true);
      } else {
        alert(data.error || "分單失敗");
      }
    } catch (error) {
      console.error("Submit failed:", error);
      alert("分單失敗，請檢查網路連線");
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="min-h-screen bg-background pb-32">
        <div className="p-6 max-w-lg mx-auto">
          <div className="text-center mb-8">
            <div className="w-20 h-20 bg-success/20 text-success rounded-full flex items-center justify-center mx-auto mb-6">
              <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
            <h1 className="text-2xl font-black mb-2">分單成功</h1>
            <p className="text-muted-foreground text-sm">
              {createdTitle ? `大單「${createdTitle}」` : `大單 ${createdBatchId}`} · 已產生 {createdOrders.length} 張子訂單
            </p>
          </div>

          <div className="space-y-3 mb-6">
            {createdOrders.map((order, idx) => (
              <div key={idx} className="bg-card border-2 border-border p-4 rounded-2xl">
                <div className="text-xs font-black text-primary mb-1">{order.splNumber}</div>
                <div className="font-bold text-sm mb-1">{order.description}</div>
                <div className="text-xs text-muted-foreground">
                  客戶：{order.customerName} | 數量：{order.quantity} | 金額：¥{order.subtotalJpy.toLocaleString()}
                </div>
              </div>
            ))}
          </div>

          {createdBatchId && (
            <div className="space-y-2.5 mb-4">
              <Link
                href={`/orders/${createdBatchId}`}
                className="block w-full bg-primary text-white p-4 rounded-2xl font-black text-sm text-center shadow-lg shadow-primary/20"
              >
                📋 查看呢張大單（可改匯率 / 買家 / 金額）
              </Link>
              <Link
                href={`/split-shipping?batchId=${createdBatchId}`}
                className="block w-full bg-card border-2 border-primary text-primary p-4 rounded-2xl font-black text-sm text-center"
              >
                📦 為此大單分運費
              </Link>
            </div>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => {
                setSubmitted(false);
                setCreatedOrders([]);
                setCreatedBatchId("");
                setCreatedTitle(null);
                setRawText("");
                setOrderTitle("");
                setParsedItems([]);
                setAssignments({});
              }}
              className="flex-1 bg-card border-2 border-border p-4 rounded-2xl font-bold text-sm"
            >
              繼續分單
            </button>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="flex-1 bg-card border-2 border-border p-4 rounded-2xl font-bold text-sm"
            >
              返回首頁
            </button>
          </div>
        </div>
      </div>
    );
  }

  const allAssigned =
    parsedItems.length > 0 &&
    Number(exchangeRate) > 0 &&
    parsedItems.every((item, idx) => isItemAssigned(item, assignments[idx]));
  const totalJpy = parsedItems.reduce((sum, item) => sum + item.subtotal, 0);
  const rate = Number(exchangeRate || 0);

  return (
    <main className="min-h-screen bg-background pb-32">
      <div className="p-6 max-w-lg mx-auto">
        <header className="mb-8">
          <div className="flex items-center justify-between gap-2 mb-4">
            <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-muted-foreground hover:text-primary transition-colors">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
              返回首頁
            </Link>
            <Link href="/orders" className="text-xs font-black text-primary hover:underline">
              睇返過往大單 →
            </Link>
          </div>
          <h1 className="text-4xl font-black tracking-tight">訂單分單</h1>
          <p className="text-muted-foreground text-sm mt-1">貼上大單文字 → 分配客戶 → 生成大單及子帳目</p>
        </header>

        {/* STEP 1: Paste text & optional master order title */}
        <section className="bg-card border-2 border-border p-6 rounded-3xl shadow-sm mb-6 space-y-4">
          <label className="text-xs font-black uppercase tracking-widest text-primary px-1 block">1. 大單資料與訂單文字</label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-black text-muted-foreground px-1">大單名稱（可選）</label>
              <input
                type="text"
                className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3 rounded-xl font-bold text-xs"
                placeholder="例如：駿河屋 12月團"
                value={orderTitle}
                onChange={(e) => setOrderTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-black text-muted-foreground px-1">購買日期</label>
              <input
                type="date"
                className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3 rounded-xl font-bold text-xs"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </div>
          </div>

          <textarea
            className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-4 rounded-2xl font-mono text-xs min-h-[200px] resize-y transition-all"
            placeholder={`246939\nアイドルマスター...ライト：1×1,300円=1,300円\n\n246947\nアイドルマスター...ライト：1×1,300円=1,300円`}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
          />
          <button
            type="button"
            onClick={handleParse}
            disabled={!rawText.trim()}
            className="w-full bg-primary text-white p-4 rounded-2xl font-black text-sm active:scale-[0.98] transition-all disabled:opacity-50"
          >
            解析訂單
          </button>
        </section>

        {/* STEP 2: Assign customers */}
        {parsedItems.length > 0 && (
          <section className="bg-card border-2 border-border p-6 rounded-3xl shadow-sm mb-6 animate-in slide-in-from-bottom duration-500">
            <label className="text-xs font-black uppercase tracking-widest text-primary px-1 mb-3 block">2. 分配客戶</label>

            <div className="mb-4 p-3.5 bg-muted/40 rounded-2xl text-xs space-y-2">
              <div className="font-bold">共 {parsedItems.length} 件商品</div>
              <div className="text-muted-foreground tabular-nums">
                合計：¥{totalJpy.toLocaleString()} ≈ HKD ${formatHkd(totalJpy * rate)}
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-muted-foreground">全單匯率</label>
                <input
                  type="number"
                  step="0.0001"
                  className="w-full bg-background border border-border p-2 rounded-lg font-bold text-xs mt-1 tabular-nums"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-4">
              {parsedItems.map((item, idx) => {
                const currentSplits =
                  assignments[idx] && "splits" in assignments[idx]
                    ? (assignments[idx] as { splits: Array<{ customerId: string; quantity: number }> }).splits
                    : [];
                const assignedQty = currentSplits.reduce((s, x) => s + (Number(x.quantity) || 0), 0);

                return (
                  <div key={idx} className="border-2 border-border rounded-2xl p-4">
                    <div className="text-[10px] font-black text-primary mb-1">#{item.orderNumber}</div>
                    <div className="font-bold text-sm mb-2 leading-tight">{item.description}</div>
                    <div className="text-xs text-muted-foreground mb-3 tabular-nums">
                      數量：{item.quantity} | 單價：¥{item.unitPrice.toLocaleString()} | 小計：¥{item.subtotal.toLocaleString()}
                    </div>

                    {item.quantity === 1 ? (
                      <select
                        className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3 rounded-xl font-bold text-xs transition-all"
                        value={assignments[idx] && "customerId" in assignments[idx] ? assignments[idx].customerId : ""}
                        onChange={(e) => updateAssignment(idx, { customerId: e.target.value })}
                      >
                        <option value="">-- 選擇客戶 --</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    ) : (
                      <div className="space-y-2">
                        <div className={`text-[11px] font-bold ${assignedQty === item.quantity ? "text-success" : "text-muted-foreground"}`}>
                          已分配 {assignedQty} / {item.quantity} 件
                        </div>
                        {currentSplits.map((split, sIdx) => (
                          <div key={sIdx} className="flex gap-2 items-center">
                            <select
                              className="flex-1 bg-background border-2 border-border focus:border-primary focus:ring-0 p-2 rounded-lg font-bold text-xs"
                              value={split.customerId}
                              onChange={(e) => {
                                const updated = currentSplits.map((sp, i) =>
                                  i === sIdx ? { ...sp, customerId: e.target.value } : sp
                                );
                                updateAssignment(idx, { splits: updated });
                              }}
                            >
                              <option value="">-- 客戶 --</option>
                              {customers.map((c) => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min={1}
                              className="w-16 bg-background border-2 border-border focus:border-primary focus:ring-0 p-2 rounded-lg font-bold text-xs text-center tabular-nums"
                              value={split.quantity}
                              onChange={(e) => {
                                const updated = currentSplits.map((sp, i) =>
                                  i === sIdx ? { ...sp, quantity: Number(e.target.value) } : sp
                                );
                                updateAssignment(idx, { splits: updated });
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const updated = currentSplits.filter((_, i) => i !== sIdx);
                                if (updated.length === 0) {
                                  const next = { ...assignments };
                                  delete next[idx];
                                  setAssignments(next);
                                } else {
                                  updateAssignment(idx, { splits: updated });
                                }
                              }}
                              className="text-destructive text-xs font-bold p-2"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const remaining = Math.max(1, item.quantity - assignedQty);
                              updateAssignment(idx, {
                                splits: [...currentSplits, { customerId: "", quantity: remaining }],
                              });
                            }}
                            className="flex-1 bg-muted border-2 border-border p-2 rounded-xl font-bold text-xs"
                          >
                            + 新增分單
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* FIXED FOOTER */}
        <div className="fixed bottom-0 left-0 right-0 p-6 bg-background/80 backdrop-blur-lg border-t border-border z-50">
          <div className="max-w-lg mx-auto">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={loading || !allAssigned}
              className="w-full bg-primary text-white p-5 rounded-2xl font-black text-lg shadow-xl shadow-primary/20 active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {loading ? "處理中..." : `確認分單 (${parsedItems.length} 件)`}
            </button>
            {parsedItems.length > 0 && !allAssigned && (
              <p className="text-[10px] text-center text-destructive font-bold uppercase mt-2">
                請完整分配所有客戶及正確數量，並確認匯率有效
              </p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
