"use client";
import { secureFetch } from "@/lib/fetcher";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface ParsedItem {
  orderNumber: string;
  description: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

type Assignment =
  | { customerId: string }
  | { splits: Array<{ customerId: string; quantity: number }> };

export default function SplitOrderPage() {
  const router = useRouter();
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([]);
  const [rawText, setRawText] = useState("");
  const [parsedItems, setParsedItems] = useState<ParsedItem[]>([]);
  const [assignments, setAssignments] = useState<Record<number, Assignment>>({});
  const [exchangeRate, setExchangeRate] = useState("0.052");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [createdOrders, setCreatedOrders] = useState<any[]>([]);

  useEffect(() => {
    secureFetch("/api/customers")
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setCustomers(data);
      })
      .catch((err) => console.error("Fetch customers failed:", err));
  }, []);

  const handleParse = () => {
    // Client-side parse
    const items: ParsedItem[] = [];
    const lines = rawText.split('\n').map(l => l.trim()).filter(l => l.length > 0);

    let i = 0;
    while (i < lines.length) {
      if (!/^\d+$/.test(lines[i])) {
        i++;
        continue;
      }
      const orderNumber = lines[i];
      i++;
      while (i < lines.length && /^\d+$/.test(lines[i])) i++;
      if (i >= lines.length) break;

      const detailLine = lines[i];
      const match = detailLine.match(/^(.+?)[：:]\s*(\d+)\s*[×xX*]\s*([\d,]+)\s*円\s*=\s*([\d,]+)\s*円$/);

      if (match) {
        items.push({
          orderNumber,
          description: match[1].trim(),
          quantity: parseInt(match[2], 10),
          unitPrice: parseInt(match[3].replace(/,/g, ''), 10),
          subtotal: parseInt(match[4].replace(/,/g, ''), 10),
        });
      }
      i++;
    }

    setParsedItems(items);
    setAssignments({});
  };

  const updateAssignment = (idx: number, assignment: Assignment) => {
    setAssignments({ ...assignments, [idx]: assignment });
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      const res = await secureFetch("/api/split-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: rawText,
          assignments,
          exchangeRate: Number(exchangeRate),
          status: "Ordered",
          purchaseDate: new Date().toISOString().split("T")[0],
        }),
      });

      const data = await res.json();
      if (data.success) {
        setCreatedOrders(data.orders);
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
            <p className="text-muted-foreground">已產生 {createdOrders.length} 張子訂單</p>
          </div>

          <div className="space-y-3 mb-8">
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

          <div className="flex gap-3">
            <button
              onClick={() => {
                setSubmitted(false);
                setCreatedOrders([]);
                setRawText("");
                setParsedItems([]);
                setAssignments({});
              }}
              className="flex-1 bg-card border-2 border-border p-4 rounded-2xl font-bold text-sm"
            >
              繼續分單
            </button>
            <button
              onClick={() => router.push("/")}
              className="flex-1 bg-primary text-white p-4 rounded-2xl font-bold text-sm"
            >
              返回首頁
            </button>
          </div>
        </div>
      </div>
    );
  }

  const allAssigned = parsedItems.length > 0 && parsedItems.every((_, idx) => assignments[idx]);
  const totalJpy = parsedItems.reduce((sum, item) => sum + item.subtotal, 0);
  const rate = Number(exchangeRate || 0);

  return (
    <main className="min-h-screen bg-background pb-32">
      <div className="p-6 max-w-lg mx-auto">
        <header className="mb-8">
          <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-muted-foreground hover:text-primary transition-colors mb-4">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
            返回首頁
          </Link>
          <h1 className="text-4xl font-black tracking-tight">訂單分單</h1>
          <p className="text-muted-foreground">貼上訂單文字 → 分配客戶 → 確認</p>
        </header>

        {/* STEP 1: Paste text */}
        <section className="bg-card border-2 border-border p-6 rounded-3xl shadow-sm mb-6">
          <label className="text-xs font-black uppercase tracking-widest text-primary px-1 mb-3 block">1. 貼上訂單文字</label>
          <textarea
            className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-4 rounded-2xl font-mono text-xs min-h-[200px] resize-y transition-all"
            placeholder={`246939\nアイドルマスター...ライト：1×1,300円=1,300円\n\n246947\nアイドルマスター...ライト：1×1,300円=1,300円`}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
          />
          <button
            onClick={handleParse}
            disabled={!rawText.trim()}
            className="w-full mt-4 bg-primary text-white p-4 rounded-2xl font-black text-sm active:scale-[0.98] transition-all disabled:opacity-50"
          >
            解析訂單
          </button>
        </section>

        {/* STEP 2: Assign customers */}
        {parsedItems.length > 0 && (
          <section className="bg-card border-2 border-border p-6 rounded-3xl shadow-sm mb-6 animate-in slide-in-from-bottom duration-500">
            <label className="text-xs font-black uppercase tracking-widest text-primary px-1 mb-3 block">2. 分配客戶</label>

            <div className="mb-4 p-3 bg-muted/40 rounded-2xl text-xs">
              <div className="font-bold">共 {parsedItems.length} 件商品</div>
              <div className="text-muted-foreground">
                合計：¥{totalJpy.toLocaleString()} ≈ HKD {Math.round(totalJpy * rate).toLocaleString()}
              </div>
              <div className="mt-2">
                <label className="text-[10px] font-bold uppercase">匯率</label>
                <input
                  type="number"
                  step="0.0001"
                  className="w-full bg-background border border-border p-2 rounded-lg font-bold text-xs mt-1"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-4">
              {parsedItems.map((item, idx) => (
                <div key={idx} className="border-2 border-border rounded-2xl p-4">
                  <div className="text-[10px] font-black text-primary mb-1">#{item.orderNumber}</div>
                  <div className="font-bold text-sm mb-2 leading-tight">{item.description}</div>
                  <div className="text-xs text-muted-foreground mb-3">
                    數量：{item.quantity} | 單價：¥{item.unitPrice.toLocaleString()} | 小計：¥{item.subtotal.toLocaleString()}
                  </div>

                  {item.quantity === 1 ? (
                    // Single qty: simple dropdown
                    <select
                      className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3 rounded-xl font-bold text-xs transition-all"
                      value={assignments[idx] && 'customerId' in assignments[idx] ? assignments[idx].customerId : ""}
                      onChange={(e) => updateAssignment(idx, { customerId: e.target.value })}
                    >
                      <option value="">-- 選擇客戶 --</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  ) : (
                    // Multi qty: allow split
                    <div className="space-y-2">
                      {assignments[idx] && 'splits' in assignments[idx]
                        ? (assignments[idx] as { splits: any[] }).splits.map((split, sIdx) => (
                            <div key={sIdx} className="flex gap-2 items-center">
                              <select
                                className="flex-1 bg-background border-2 border-border focus:border-primary focus:ring-0 p-2 rounded-lg font-bold text-xs"
                                value={split.customerId}
                                onChange={(e) => {
                                  const newAssignments = { ...assignments };
                                  const current = newAssignments[idx] as { splits: any[] };
                                  current.splits[sIdx].customerId = e.target.value;
                                  newAssignments[idx] = current;
                                  setAssignments(newAssignments);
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
                                className="w-16 bg-background border-2 border-border focus:border-primary focus:ring-0 p-2 rounded-lg font-bold text-xs text-center"
                                value={split.quantity}
                                onChange={(e) => {
                                  const newAssignments = { ...assignments };
                                  const current = newAssignments[idx] as { splits: any[] };
                                  current.splits[sIdx].quantity = Number(e.target.value);
                                  newAssignments[idx] = current;
                                  setAssignments(newAssignments);
                                }}
                              />
                              <button
                                onClick={() => {
                                  const newAssignments = { ...assignments };
                                  const current = newAssignments[idx] as { splits: any[] };
                                  current.splits.splice(sIdx, 1);
                                  if (current.splits.length === 0) {
                                    delete newAssignments[idx];
                                  }
                                  setAssignments(newAssignments);
                                }}
                                className="text-destructive text-xs font-bold p-2"
                              >
                                ✕
                              </button>
                            </div>
                          ))
                        : null}
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            const current = assignments[idx] && 'splits' in assignments[idx]
                              ? (assignments[idx] as { splits: any[] }).splits
                              : [];
                            updateAssignment(idx, {
                              splits: [...current, { customerId: "", quantity: 1 }],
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
              ))}
            </div>
          </section>
        )}

        {/* FIXED FOOTER */}
        <div className="fixed bottom-0 left-0 right-0 p-6 bg-background/80 backdrop-blur-lg border-t border-border z-50">
          <div className="max-w-lg mx-auto">
            <button
              onClick={handleSubmit}
              disabled={loading || !allAssigned}
              className="w-full bg-primary text-white p-5 rounded-2xl font-black text-lg shadow-xl shadow-primary/20 active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {loading ? "處理中..." : `確認分單 (${parsedItems.length} 件)`}
            </button>
            {parsedItems.length > 0 && !allAssigned && (
              <p className="text-[10px] text-center text-destructive font-bold uppercase mt-2">請分配所有客戶</p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
