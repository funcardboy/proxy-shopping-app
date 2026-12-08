"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { secureFetch } from "@/lib/fetcher";
import type { Customer, Item } from "@/lib/google-sheets/api";
import { rewriteSplitOrderPrefix, round2 } from "@/lib/item-tags";
import { formatHkd, type MasterOrder, type MasterOrderItem } from "@/lib/ledger";

const STATUS_LABELS: Record<Item["status"], string> = {
  Ordered: "已落單",
  Received: "已到貨",
  Delivered: "已交收",
};

export default function MasterOrderDetailPage() {
  const params = useParams() as { batchId?: string };
  const batchId = params?.batchId || "";

  const [order, setOrder] = useState<MasterOrder | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // Title editing
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState("");
  const [savingBatch, setSavingBatch] = useState(false);

  // Batch exchange rate adjustment
  const [batchRateInput, setBatchRateInput] = useState("");
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Line-item editing
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editCustomerId, setEditCustomerId] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCurrency, setEditCurrency] = useState<"JPY" | "HKD">("JPY");
  const [editCostJpy, setEditCostJpy] = useState("");
  const [editRate, setEditRate] = useState("");
  const [editCostHkd, setEditCostHkd] = useState("");
  const [editStatus, setEditStatus] = useState<Item["status"]>("Ordered");
  const [savingItemId, setSavingItemId] = useState<string | null>(null);

  // Add item to master order
  const [showAddForm, setShowAddForm] = useState(false);
  const [newCustomerId, setNewCustomerId] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newOrderNumber, setNewOrderNumber] = useState("");
  const [newCurrency, setNewCurrency] = useState<"JPY" | "HKD">("JPY");
  const [newCostJpy, setNewCostJpy] = useState("");
  const [newRate, setNewRate] = useState("0.052");
  const [newCostHkd, setNewCostHkd] = useState("");
  const [newStatus, setNewStatus] = useState<Item["status"]>("Ordered");
  const [addingItem, setAddingItem] = useState(false);

  const fetchOrder = async () => {
    if (!batchId) return;
    try {
      const [orderRes, custRes] = await Promise.all([
        secureFetch(`/api/orders/${batchId}`),
        secureFetch("/api/customers"),
      ]);

      if (orderRes.status === 404 || orderRes.status === 400) {
        setNotFound(true);
        setOrder(null);
      } else if (orderRes.ok) {
        setNotFound(false);
        const orderData: MasterOrder = await orderRes.json();
        setOrder(orderData);
        setTitleInput(orderData.title || "");
        const defaultRate =
          orderData.exchangeRates.length > 0 ? String(orderData.exchangeRates[0]) : "0.052";
        setBatchRateInput(defaultRate);
        setNewRate(defaultRate);
      }

      const custData = await custRes.json();
      if (Array.isArray(custData)) {
        setCustomers(custData);
      }
    } catch (error) {
      console.error("Failed to fetch master order:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!batchId) return;
    let cancelled = false;
    (async () => {
      try {
        const [orderRes, custRes] = await Promise.all([
          secureFetch(`/api/orders/${batchId}`),
          secureFetch("/api/customers"),
        ]);
        if (cancelled) return;

        if (orderRes.status === 404 || orderRes.status === 400) {
          setNotFound(true);
          setOrder(null);
        } else if (orderRes.ok) {
          const orderData: MasterOrder = await orderRes.json();
          if (cancelled) return;
          setNotFound(false);
          setOrder(orderData);
          setTitleInput(orderData.title || "");
          const defaultRate =
            orderData.exchangeRates.length > 0 ? String(orderData.exchangeRates[0]) : "0.052";
          setBatchRateInput(defaultRate);
          setNewRate(defaultRate);
        }

        const custData = await custRes.json();
        if (!cancelled && Array.isArray(custData)) {
          setCustomers(custData);
        }
      } catch (error) {
        console.error("Failed to fetch master order:", error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [batchId]);

  const jpyItemsTotal = useMemo(() => {
    if (!order) return 0;
    return order.items
      .filter((i) => i.costJpy > 0)
      .reduce((sum, i) => sum + i.costJpy, 0);
  }, [order]);

  const hkdOnlyItemsTotal = useMemo(() => {
    if (!order) return 0;
    return order.items
      .filter((i) => i.costJpy <= 0)
      .reduce((sum, i) => sum + i.costHkd, 0);
  }, [order]);

  const previewBatchRate = Number(batchRateInput);
  const hasValidBatchRate = Number.isFinite(previewBatchRate) && previewBatchRate > 0;
  const previewNewTotalHkd = useMemo(() => {
    if (!order || !hasValidBatchRate) return null;
    const jpyHkd = order.items
      .filter((i) => i.costJpy > 0)
      .reduce((sum, i) => sum + round2(i.costJpy * previewBatchRate), 0);
    return round2(jpyHkd + hkdOnlyItemsTotal);
  }, [order, hasValidBatchRate, previewBatchRate, hkdOnlyItemsTotal]);

  const handleSaveTitle = async () => {
    if (!order) return;
    setSavingBatch(true);
    try {
      const res = await secureFetch(`/api/orders/${order.batchId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: titleInput.trim() }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        alert(d?.error || "改名失敗");
        return;
      }
      setEditingTitle(false);
      await fetchOrder();
    } finally {
      setSavingBatch(false);
    }
  };

  const handleApplyBatchRate = async () => {
    if (!order || !hasValidBatchRate) return;
    setSavingBatch(true);
    try {
      const res = await secureFetch(`/api/orders/${order.batchId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exchangeRate: previewBatchRate }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        alert(d?.error || "更新匯率失敗");
        return;
      }
      await fetchOrder();
    } finally {
      setSavingBatch(false);
    }
  };

  const startEditItem = (item: MasterOrderItem) => {
    setEditingItemId(item.id);
    setEditCustomerId(item.customerId);
    setEditDescription(item.cleanDescription);
    setEditStatus(item.status || "Ordered");

    if (item.costJpy > 0) {
      setEditCurrency("JPY");
      setEditCostJpy(String(item.costJpy));
      setEditRate(String(item.exchangeRate || 0.052));
      setEditCostHkd(String(item.costHkd));
    } else {
      setEditCurrency("HKD");
      setEditCostHkd(String(item.costHkd));
      setEditCostJpy("0");
      setEditRate("1");
    }
  };

  const handleSaveItem = async (item: MasterOrderItem) => {
    if (!editCustomerId) {
      alert("請選擇買家");
      return;
    }
    if (!editDescription.trim()) {
      alert("請輸入貨品名稱");
      return;
    }

    const updatedRawDesc = rewriteSplitOrderPrefix(item.rawDescription, {
      newCleanDescription: editDescription.trim(),
    });

    const payload: Record<string, unknown> = {
      customerId: editCustomerId,
      description: updatedRawDesc,
      status: editStatus,
    };

    if (editCurrency === "HKD") {
      const costHkd = Number(editCostHkd);
      if (!Number.isFinite(costHkd) || costHkd < 0) {
        alert("請輸入有效 HKD 金額");
        return;
      }
      payload.currency = "HKD";
      payload.costHkd = costHkd;
    } else {
      const costJpy = Number(editCostJpy);
      const exchangeRate = Number(editRate);
      if (!Number.isFinite(costJpy) || costJpy < 0) {
        alert("請輸入有效 JPY 金額");
        return;
      }
      if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
        alert("請輸入有效匯率");
        return;
      }
      payload.currency = "JPY";
      payload.costJpy = costJpy;
      payload.exchangeRate = exchangeRate;
    }

    setSavingItemId(item.id);
    try {
      const res = await secureFetch(`/api/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        alert(d?.error || "更新項目失敗");
        return;
      }
      setEditingItemId(null);
      await fetchOrder();
    } catch {
      alert("更新失敗，請檢查網路連線");
    } finally {
      setSavingItemId(null);
    }
  };

  const handleAddItemToBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    if (!newCustomerId || !newDescription.trim()) return;

    setAddingItem(true);
    try {
      const body =
        newCurrency === "HKD"
          ? {
              customerId: newCustomerId,
              description: newDescription.trim(),
              orderNumber: newOrderNumber.trim() || undefined,
              currency: "HKD",
              costHkd: Number(newCostHkd),
              status: newStatus,
            }
          : {
              customerId: newCustomerId,
              description: newDescription.trim(),
              orderNumber: newOrderNumber.trim() || undefined,
              currency: "JPY",
              costJpy: Number(newCostJpy),
              exchangeRate: Number(newRate),
              status: newStatus,
            };

      const res = await secureFetch(`/api/orders/${order.batchId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        alert(d?.error || "新增項目失敗");
        return;
      }

      setNewDescription("");
      setNewOrderNumber("");
      setNewCostJpy("");
      setNewCostHkd("");
      setShowAddForm(false);
      await fetchOrder();
    } catch {
      alert("新增失敗，請檢查網路連線");
    } finally {
      setAddingItem(false);
    }
  };

  const handleCopyOrderSummary = async () => {
    if (!order) return;
    const lines = [
      `📋 【${order.title || "大單明細"}】(${order.purchaseDate})`,
      `總計：¥${order.totalJpy.toLocaleString()} / HKD $${formatHkd(order.totalHkd)}`,
      order.shippingTotalHkd > 0 ? `關聯運費合計：HKD $${formatHkd(order.shippingTotalHkd)}` : null,
      "---",
      ...order.customers.map(
        (c) =>
          `• ${c.customerName}（${c.itemCount}件）：¥${c.totalJpy.toLocaleString()} / HKD $${formatHkd(c.totalHkd)}`
      ),
    ].filter(Boolean);
    const text = lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      alert(text);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (notFound || !order) {
    return (
      <main className="min-h-screen bg-background p-6">
        <div className="max-w-lg mx-auto text-center py-16 space-y-4">
          <h1 className="text-2xl font-black">搵唔到呢張大單</h1>
          <Link href="/orders" className="inline-block px-5 py-3 rounded-xl bg-primary text-white text-sm font-black">
            返回大單列表
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background pb-24">
      <div className="p-6 max-w-2xl mx-auto space-y-6">
        <header>
          <Link
            href="/orders"
            className="inline-flex items-center gap-1 text-sm font-bold text-muted-foreground hover:text-primary transition-colors mb-4"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
            返回大單列表
          </Link>

          {editingTitle ? (
            <div className="flex gap-2 items-center mb-2">
              <input
                type="text"
                className="flex-1 bg-card border-2 border-primary px-3.5 py-2 rounded-xl font-black text-lg"
                placeholder="輸入大單名稱..."
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
              />
              <button
                type="button"
                disabled={savingBatch}
                onClick={handleSaveTitle}
                className="px-4 py-2.5 rounded-xl bg-primary text-white text-xs font-black"
              >
                儲存
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingTitle(false);
                  setTitleInput(order.title || "");
                }}
                className="px-3 py-2.5 rounded-xl bg-card border border-border text-xs font-black text-muted-foreground"
              >
                取消
              </button>
            </div>
          ) : (
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-3xl font-black tracking-tight break-words">
                {order.title || "未命名大單"}
              </h1>
              <button
                type="button"
                onClick={() => setEditingTitle(true)}
                className="shrink-0 text-xs font-black text-muted-foreground underline mt-2"
              >
                改名
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-muted-foreground mt-1">
            <span>{order.purchaseDate}</span>
            <span>·</span>
            <span className="font-mono">{order.batchId}</span>
            <span>·</span>
            <span>{order.itemCount} 件商品</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 mt-4">
            <Link
              href={`/split-shipping?batchId=${order.batchId}`}
              className="bg-card border-2 border-primary text-primary p-3 rounded-2xl text-xs font-black text-center active:scale-95 transition-all"
            >
              📦 分攤此大單運費
            </Link>
            <button
              type="button"
              onClick={handleCopyOrderSummary}
              className="bg-card border border-border p-3 rounded-2xl text-xs font-black text-center active:scale-95 transition-all"
            >
              {copiedSummary ? "已複製大單明細 ✓" : "📋 複製大單明細"}
            </button>
          </div>
        </header>

        {/* Master Order Overview & Batch Exchange Rate Card */}
        <section className="bg-card border-2 border-border rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-muted/50 rounded-2xl p-3.5">
              <div className="text-[10px] font-black uppercase text-muted-foreground mb-1">商品總日圓</div>
              <div className="text-xl font-black tabular-nums">¥{order.totalJpy.toLocaleString()}</div>
            </div>
            <div className="bg-muted/50 rounded-2xl p-3.5">
              <div className="text-[10px] font-black uppercase text-muted-foreground mb-1">商品總港幣</div>
              <div className="text-xl font-black text-primary tabular-nums">HKD ${formatHkd(order.totalHkd)}</div>
            </div>
          </div>

          {order.shippingItems.length > 0 && (
            <div className="bg-primary/5 border border-primary/20 rounded-2xl px-4 py-2.5 flex items-center justify-between text-xs font-black">
              <span>已關聯運費分攤（{order.shippingItems.length} 筆）</span>
              <span className="tabular-nums text-primary">HKD ${formatHkd(order.shippingTotalHkd)}</span>
            </div>
          )}

          {jpyItemsTotal > 0 && (
            <div className="pt-3 border-t border-border space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                  全單匯率調整
                </span>
                <span className="text-xs font-bold text-muted-foreground tabular-nums">
                  現時匯率：{order.exchangeRates.join(" / ")}
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  className="flex-1 bg-background border-2 border-border focus:border-primary focus:ring-0 px-3.5 py-2.5 rounded-xl font-black text-sm tabular-nums"
                  value={batchRateInput}
                  onChange={(e) => setBatchRateInput(e.target.value)}
                />
                <button
                  type="button"
                  disabled={savingBatch || !hasValidBatchRate}
                  onClick={handleApplyBatchRate}
                  className="px-4 py-2.5 rounded-xl bg-primary text-white text-xs font-black disabled:opacity-50"
                >
                  {savingBatch ? "套用中..." : "套用至全單"}
                </button>
              </div>
              {previewNewTotalHkd !== null && Math.abs(previewNewTotalHkd - order.totalHkd) > 0.009 && (
                <div className="text-xs font-bold text-primary tabular-nums">
                  套用後商品總額：HKD ${formatHkd(order.totalHkd)} → HKD ${formatHkd(previewNewTotalHkd)}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Per-Customer Subtotals */}
        <section className="bg-card border border-border rounded-3xl p-5 space-y-3 shadow-sm">
          <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">
            各客戶小計 ({order.customers.length} 人)
          </h2>
          <div className="divide-y divide-border">
            {order.customers.map((c) => (
              <div key={c.customerId} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Link
                    href={`/customer/${c.customerId}`}
                    className="font-black text-sm text-primary hover:underline truncate"
                  >
                    {c.customerName}
                  </Link>
                  <span className="text-[11px] font-bold text-muted-foreground">
                    {c.itemCount} 件
                  </span>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <span className="text-xs font-bold text-muted-foreground mr-2">
                    ¥{c.totalJpy.toLocaleString()}
                  </span>
                  <span className="text-sm font-black">HKD ${formatHkd(c.totalHkd)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Linked Shipping Items */}
        {order.shippingItems.length > 0 && (
          <section className="bg-card border border-border rounded-3xl p-5 space-y-3 shadow-sm">
            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">
              關聯運費明細
            </h2>
            <div className="divide-y divide-border">
              {order.shippingItems.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-bold truncate">{s.description}</div>
                    <div className="text-xs font-bold text-muted-foreground">
                      {s.customerName} · {s.purchaseDate}
                    </div>
                  </div>
                  <div className="font-black tabular-nums shrink-0">
                    HKD ${formatHkd(s.costHkd)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Line Items List with Inline Editing */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">
              商品明細（可改買家 / 金額 / 匯率）
            </h2>
            <button
              type="button"
              onClick={() => setShowAddForm(!showAddForm)}
              className="text-xs font-black text-primary"
            >
              {showAddForm ? "收起新增" : "+ 新增項目到此大單"}
            </button>
          </div>

          {showAddForm && (
            <form
              onSubmit={handleAddItemToBatch}
              className="bg-card border-2 border-primary/40 rounded-3xl p-5 space-y-4 shadow-sm"
            >
              <div className="text-xs font-black uppercase text-primary">新增項目到此大單</div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-black text-muted-foreground">邊個買 *</label>
                  <select
                    required
                    className="w-full bg-background border-2 border-border p-2.5 rounded-xl font-bold text-xs"
                    value={newCustomerId}
                    onChange={(e) => setNewCustomerId(e.target.value)}
                  >
                    <option value="">-- 選擇客戶 --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-black text-muted-foreground">訂單編號（可選）</label>
                  <input
                    type="text"
                    className="w-full bg-background border-2 border-border p-2.5 rounded-xl font-bold text-xs"
                    placeholder="例如：246950"
                    value={newOrderNumber}
                    onChange={(e) => setNewOrderNumber(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-black text-muted-foreground">貨品名稱 *</label>
                <input
                  type="text"
                  required
                  className="w-full bg-background border-2 border-border p-2.5 rounded-xl font-bold text-xs"
                  placeholder="輸入貨品描述..."
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                />
              </div>

              <div className="flex gap-2">
                {(["JPY", "HKD"] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setNewCurrency(cur)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black border ${
                      newCurrency === cur
                        ? "bg-primary text-white border-primary"
                        : "bg-background border-border text-muted-foreground"
                    }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>

              {newCurrency === "JPY" ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-black text-muted-foreground">日圓金額 (¥) *</label>
                    <input
                      type="number"
                      required
                      min="0"
                      className="w-full bg-background border-2 border-border p-2.5 rounded-xl font-bold text-xs tabular-nums"
                      value={newCostJpy}
                      onChange={(e) => setNewCostJpy(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-black text-muted-foreground">匯率 *</label>
                    <input
                      type="number"
                      required
                      step="0.0001"
                      min="0"
                      className="w-full bg-background border-2 border-border p-2.5 rounded-xl font-bold text-xs tabular-nums"
                      value={newRate}
                      onChange={(e) => setNewRate(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="text-[11px] font-black text-muted-foreground">港幣金額 (HKD) *</label>
                  <input
                    type="number"
                    required
                    step="0.01"
                    min="0"
                    className="w-full bg-background border-2 border-border p-2.5 rounded-xl font-bold text-xs tabular-nums"
                    value={newCostHkd}
                    onChange={(e) => setNewCostHkd(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[11px] font-black text-muted-foreground">狀態</label>
                <select
                  className="w-full bg-background border-2 border-border p-2.5 rounded-xl font-bold text-xs"
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as Item["status"])}
                >
                  <option value="Ordered">已落單</option>
                  <option value="Received">已到貨</option>
                  <option value="Delivered">已交收</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={addingItem}
                className="w-full bg-primary text-white p-3 rounded-xl font-black text-xs disabled:opacity-50"
              >
                {addingItem ? "新增中..." : "確認新增項目"}
              </button>
            </form>
          )}

          {order.items.map((item) => {
            const isEditing = editingItemId === item.id;
            const isSaving = savingItemId === item.id;

            return (
              <div key={item.id} className="bg-card border border-border rounded-2xl p-4 shadow-sm">
                {isEditing ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black text-primary">
                        #{item.seq} {item.orderNumber ? `· 訂單 ${item.orderNumber}` : ""}
                      </span>
                      <span className="text-[10px] font-bold text-muted-foreground">編輯項目</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-[10px] font-black uppercase text-muted-foreground">邊個買</label>
                        <select
                          className="w-full bg-background border-2 border-border focus:border-primary p-2.5 rounded-xl font-bold text-xs"
                          value={editCustomerId}
                          onChange={(e) => setEditCustomerId(e.target.value)}
                        >
                          {customers.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-black uppercase text-muted-foreground">狀態</label>
                        <select
                          className="w-full bg-background border-2 border-border focus:border-primary p-2.5 rounded-xl font-bold text-xs"
                          value={editStatus}
                          onChange={(e) => setEditStatus(e.target.value as Item["status"])}
                        >
                          <option value="Ordered">已落單</option>
                          <option value="Received">已到貨</option>
                          <option value="Delivered">已交收</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-muted-foreground">貨品名稱</label>
                      <input
                        type="text"
                        className="w-full bg-background border-2 border-border focus:border-primary p-2.5 rounded-xl font-bold text-xs"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                      />
                    </div>

                    <div className="flex gap-2">
                      {(["JPY", "HKD"] as const).map((cur) => (
                        <button
                          key={cur}
                          type="button"
                          onClick={() => setEditCurrency(cur)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black border ${
                            editCurrency === cur
                              ? "bg-primary text-white border-primary"
                              : "bg-background border-border text-muted-foreground"
                          }`}
                        >
                          {cur}
                        </button>
                      ))}
                    </div>

                    {editCurrency === "JPY" ? (
                      <div className="space-y-1.5">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <label className="text-[10px] font-black uppercase text-muted-foreground">JPY 金額</label>
                            <input
                              type="number"
                              min="0"
                              className="w-full bg-background border-2 border-border focus:border-primary p-2.5 rounded-xl font-black text-xs tabular-nums"
                              value={editCostJpy}
                              onChange={(e) => setEditCostJpy(e.target.value)}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[10px] font-black uppercase text-muted-foreground">匯率</label>
                            <input
                              type="number"
                              step="0.0001"
                              min="0"
                              className="w-full bg-background border-2 border-border focus:border-primary p-2.5 rounded-xl font-black text-xs tabular-nums"
                              value={editRate}
                              onChange={(e) => setEditRate(e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="text-[11px] font-bold text-muted-foreground tabular-nums">
                          ≈ HKD ${formatHkd((Number(editCostJpy) || 0) * (Number(editRate) || 0))}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <label className="text-[10px] font-black uppercase text-muted-foreground">HKD 金額</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="w-full bg-background border-2 border-border focus:border-primary p-2.5 rounded-xl font-black text-xs tabular-nums"
                          value={editCostHkd}
                          onChange={(e) => setEditCostHkd(e.target.value)}
                        />
                      </div>
                    )}

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleSaveItem(item)}
                        className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-black disabled:opacity-50"
                      >
                        {isSaving ? "儲存中..." : "儲存"}
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => setEditingItemId(null)}
                        className="px-4 py-2 rounded-xl bg-background border border-border text-xs font-black text-muted-foreground"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-black text-primary">#{item.seq}</span>
                        {item.orderNumber && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                            {item.orderNumber}
                          </span>
                        )}
                        <span className="text-[10px] font-black px-2 py-0.5 rounded bg-primary/10 text-primary">
                          {item.customerName}
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-muted/70 text-muted-foreground">
                          {STATUS_LABELS[item.status] || item.status}
                        </span>
                        {item.cleared && (
                          <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                            已清數
                          </span>
                        )}
                      </div>

                      <div className="font-bold text-sm leading-snug break-words">
                        {item.cleanDescription}
                      </div>

                      <div className="text-[11px] font-bold text-muted-foreground tabular-nums">
                        {item.costJpy > 0
                          ? `¥${item.costJpy.toLocaleString()} @ ${item.exchangeRate} = HKD $${formatHkd(item.costHkd)}`
                          : `HKD $${formatHkd(item.costHkd)}`}
                      </div>
                    </div>

                    <div className="text-right shrink-0 flex flex-col items-end gap-2">
                      <div className="text-base font-black tabular-nums">
                        ${formatHkd(item.costHkd)}
                      </div>
                      <button
                        type="button"
                        onClick={() => startEditItem(item)}
                        className="text-xs font-black text-primary underline"
                      >
                        改
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>
    </main>
  );
}
