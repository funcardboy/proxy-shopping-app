"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { secureFetch } from "@/lib/fetcher";
import type { Customer } from "@/lib/google-sheets/api";
import {
  calculateShippingSplits,
  formatHkd,
  type MasterOrder,
  type ShippingBatch,
  type ShippingSplitMode,
} from "@/lib/ledger";
import { round2 } from "@/lib/item-tags";

const PRESET_TITLES = ["國際運費", "日本國內運費", "集運運費", "本地運費"];

interface CreatedShippingSummary {
  shippingBatchId: string;
  title: string;
  currency: "HKD" | "JPY";
  totalAmount: number;
  exchangeRate: number;
  includeSelf: boolean;
  selfAmount: number;
  selfHkd: number;
  linkedBatchId: string | null;
  linkedOrderTitle: string | null;
  rows: Array<{
    customerId: string;
    customerName: string;
    shareAmount: number;
    shareHkd: number;
  }>;
}

function SplitShippingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialBatchIdParam = searchParams.get("batchId") || "";

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [orders, setOrders] = useState<MasterOrder[]>([]);
  const [history, setHistory] = useState<ShippingBatch[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [title, setTitle] = useState("國際運費");
  const [linkedBatchId, setLinkedBatchId] = useState(initialBatchIdParam);
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().split("T")[0]);
  const [currency, setCurrency] = useState<"HKD" | "JPY">("HKD");
  const [totalAmountStr, setTotalAmountStr] = useState("");
  const [exchangeRateStr, setExchangeRateStr] = useState("0.052");

  const [mode, setMode] = useState<ShippingSplitMode>("equal");
  const [includeSelf, setIncludeSelf] = useState(false);
  const [selfWeightStr, setSelfWeightStr] = useState("1");
  const [selfCustomStr, setSelfCustomStr] = useState("0");

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [weights, setWeights] = useState<Record<string, string>>({});
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>({});

  const [createdResult, setCreatedResult] = useState<CreatedShippingSummary | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAll = async () => {
    try {
      const [custRes, ordersRes, histRes] = await Promise.all([
        secureFetch("/api/customers"),
        secureFetch("/api/orders?includeCleared=true"),
        secureFetch("/api/split-shipping"),
      ]);
      const [custData, ordersData, histData] = await Promise.all([
        custRes.json(),
        ordersRes.json(),
        histRes.json(),
      ]);
      if (Array.isArray(custData)) setCustomers(custData);
      if (Array.isArray(ordersData)) setOrders(ordersData);
      if (Array.isArray(histData)) setHistory(histData);
    } catch (error) {
      console.error("Failed to load split-shipping data:", error);
    } finally {
      setPageLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [custRes, ordersRes, histRes] = await Promise.all([
          secureFetch("/api/customers"),
          secureFetch("/api/orders?includeCleared=true"),
          secureFetch("/api/split-shipping"),
        ]);
        const [custData, ordersData, histData] = await Promise.all([
          custRes.json(),
          ordersRes.json(),
          histRes.json(),
        ]);
        if (cancelled) return;
        if (Array.isArray(custData)) setCustomers(custData);
        if (Array.isArray(ordersData)) {
          setOrders(ordersData);
          if (initialBatchIdParam) {
            const match = (ordersData as MasterOrder[]).find(
              (o) => o.batchId === initialBatchIdParam
            );
            if (match) {
              setLinkedBatchId(match.batchId);
              setSelectedIds(match.customers.map((c) => c.customerId));
              const nextWeights: Record<string, string> = {};
              for (const c of match.customers) {
                nextWeights[c.customerId] = String(c.itemCount || 1);
              }
              setWeights(nextWeights);
              if (match.exchangeRates.length === 1 && match.exchangeRates[0] > 0) {
                setExchangeRateStr(String(match.exchangeRates[0]));
              }
            }
          }
        }
        if (Array.isArray(histData)) setHistory(histData);
      } catch (error) {
        console.error("Failed to load split-shipping data:", error);
      } finally {
        if (!cancelled) setPageLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialBatchIdParam]);

  const applyOrderParticipants = (batchIdToApply: string) => {
    const order = orders.find((o) => o.batchId === batchIdToApply);
    if (!order) return;
    const ids = order.customers.map((c) => c.customerId);
    const nextWeights: Record<string, string> = { ...weights };
    for (const c of order.customers) {
      nextWeights[c.customerId] = String(c.itemCount || 1);
    }
    setSelectedIds(ids);
    setWeights(nextWeights);
    if (order.exchangeRates.length === 1 && order.exchangeRates[0] > 0) {
      setExchangeRateStr(String(order.exchangeRates[0]));
    }
  };

  const selectedOrder = useMemo(
    () => orders.find((o) => o.batchId === linkedBatchId) || null,
    [orders, linkedBatchId]
  );

  const totalAmount = Number(totalAmountStr) || 0;
  const exchangeRate = currency === "JPY" ? Number(exchangeRateStr) || 0 : 1;

  const splitResult = useMemo(() => {
    return calculateShippingSplits({
      currency,
      totalAmount,
      exchangeRate,
      mode,
      includeSelf,
      selfWeight: Number(selfWeightStr) || 0,
      selfCustomAmount: Number(selfCustomStr) || 0,
      participants: selectedIds.map((id) => ({
        customerId: id,
        weight: Number(weights[id] ?? 1) || 0,
        customAmount: Number(customAmounts[id] ?? 0) || 0,
      })),
    });
  }, [
    currency,
    totalAmount,
    exchangeRate,
    mode,
    includeSelf,
    selfWeightStr,
    selfCustomStr,
    selectedIds,
    weights,
    customAmounts,
  ]);

  const shareMap = useMemo(
    () => new Map(splitResult.shares.map((s) => [s.customerId, s])),
    [splitResult.shares]
  );

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c.name])),
    [customers]
  );

  const toggleCustomer = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((x) => x !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
      if (weights[id] === undefined) {
        setWeights((prev) => ({ ...prev, [id]: "1" }));
      }
    }
  };

  const hasValidTotal = Number.isFinite(totalAmount) && totalAmount > 0;
  const hasValidRate = currency === "HKD" || (Number.isFinite(exchangeRate) && exchangeRate > 0);
  const hasPositiveShares =
    splitResult.shares.length > 0 && splitResult.shares.every((s) => s.shareAmount > 0);
  const customBalanced =
    mode !== "custom" || Math.abs(splitResult.remaining) <= 0.05;

  const canSubmit =
    !submitting &&
    Boolean(title.trim()) &&
    hasValidTotal &&
    hasValidRate &&
    selectedIds.length > 0 &&
    hasPositiveShares &&
    customBalanced;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const totalPeople = selectedIds.length + (includeSelf ? 1 : 0);
      const modeName =
        mode === "equal" ? "平均分" : mode === "weight" ? "按份數" : "自訂";

      const participantsPayload = splitResult.shares.map((s) => {
        const weightVal = Number(weights[s.customerId] ?? 1) || 1;
        const detail =
          mode === "weight"
            ? `按份數 ${weightVal}份`
            : `${modeName} ${totalPeople}人${includeSelf ? "・含自己" : ""}`;
        return {
          customerId: s.customerId,
          shareAmount: s.shareAmount,
          detail,
        };
      });

      const res = await secureFetch("/api/split-shipping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          currency,
          totalAmount,
          exchangeRate,
          splitMode: mode,
          includeSelf,
          selfAmount: splitResult.selfAmount,
          purchaseDate,
          linkedBatchId: linkedBatchId || null,
          participants: participantsPayload,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data?.error || "運費分攤儲存失敗");
        return;
      }

      setCreatedResult({
        shippingBatchId: data.shippingBatchId,
        title: title.trim(),
        currency,
        totalAmount,
        exchangeRate,
        includeSelf,
        selfAmount: splitResult.selfAmount,
        selfHkd: splitResult.selfHkd,
        linkedBatchId: linkedBatchId || null,
        linkedOrderTitle: selectedOrder?.title || null,
        rows: splitResult.shares.map((s) => ({
          customerId: s.customerId,
          customerName: customerMap.get(s.customerId) || "客戶",
          shareAmount: s.shareAmount,
          shareHkd: s.shareHkd,
        })),
      });
      await loadAll();
    } catch (error) {
      console.error("Failed to submit shipping split:", error);
      alert("運費分攤失敗，請檢查網路連線");
    } finally {
      setSubmitting(false);
    }
  };

  const buildWhatsAppSummary = (res: CreatedShippingSummary) => {
    const lines = [
      `📦 【${res.title}】分帳明細 (${purchaseDate})`,
      res.linkedOrderTitle ? `關聯大單：${res.linkedOrderTitle}` : null,
      res.currency === "JPY"
        ? `總運費：¥${res.totalAmount.toLocaleString()} (匯率 ${res.exchangeRate} ≈ HKD $${formatHkd(res.totalAmount * res.exchangeRate)})`
        : `總運費：HKD $${formatHkd(res.totalAmount)}`,
      "---",
      ...res.rows.map((r) =>
        res.currency === "JPY"
          ? `• ${r.customerName}：¥${r.shareAmount.toLocaleString()} ≈ HKD $${formatHkd(r.shareHkd)}`
          : `• ${r.customerName}：HKD $${formatHkd(r.shareHkd)}`
      ),
      res.includeSelf && res.selfAmount > 0
        ? `• 我自己份（不入客帳）：${
            res.currency === "JPY"
              ? `¥${res.selfAmount.toLocaleString()} ≈ HKD $${formatHkd(res.selfHkd)}`
              : `HKD $${formatHkd(res.selfHkd)}`
          }`
        : null,
    ].filter(Boolean);
    return lines.join("\n");
  };

  const handleCopySummary = async () => {
    if (!createdResult) return;
    const text = buildWhatsAppSummary(createdResult);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert(text);
    }
  };

  if (pageLoading && customers.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (createdResult) {
    return (
      <main className="min-h-screen bg-background pb-20 p-6">
        <div className="max-w-lg mx-auto">
          <div className="text-center mb-8">
            <div className="w-20 h-20 bg-success/20 text-success rounded-full flex items-center justify-center mx-auto mb-5">
              <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
            <h1 className="text-2xl font-black mb-1">運費分攤已入帳</h1>
            <p className="text-sm text-muted-foreground">
              {createdResult.title} · 已寫入 {createdResult.rows.length} 位客戶帳目
            </p>
          </div>

          <div className="bg-card border-2 border-border rounded-3xl p-5 space-y-3 mb-6">
            {createdResult.rows.map((row) => (
              <div key={row.customerId} className="flex items-center justify-between py-2 border-b border-border/60 last:border-b-0">
                <div>
                  <div className="font-black text-sm">{row.customerName}</div>
                  {createdResult.currency === "JPY" && (
                    <div className="text-[11px] font-bold text-muted-foreground tabular-nums">
                      ¥{row.shareAmount.toLocaleString()} @ {createdResult.exchangeRate}
                    </div>
                  )}
                </div>
                <div className="text-base font-black text-primary tabular-nums">
                  HKD ${formatHkd(row.shareHkd)}
                </div>
              </div>
            ))}
            {createdResult.includeSelf && createdResult.selfAmount > 0 && (
              <div className="flex items-center justify-between pt-2 text-muted-foreground text-xs font-bold">
                <span>我自己份（不入客帳）</span>
                <span className="tabular-nums">HKD ${formatHkd(createdResult.selfHkd)}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopySummary}
            className="w-full mb-4 bg-card border-2 border-primary text-primary p-4 rounded-2xl font-black text-sm active:scale-[0.98] transition-all"
          >
            {copied ? "已複製分帳訊息 ✓" : "📋 複製分帳訊息 (WhatsApp)"}
          </button>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setCreatedResult(null);
                setTotalAmountStr("");
              }}
              className="bg-card border-2 border-border p-4 rounded-2xl font-bold text-sm"
            >
              繼續分運費
            </button>
            {createdResult.linkedBatchId ? (
              <Link
                href={`/orders/${createdResult.linkedBatchId}`}
                className="bg-primary text-white p-4 rounded-2xl font-bold text-sm text-center"
              >
                查看大單
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => router.push("/")}
                className="bg-primary text-white p-4 rounded-2xl font-bold text-sm"
              >
                返回首頁
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const totalHkdPreview =
    currency === "JPY" ? round2(totalAmount * exchangeRate) : round2(totalAmount);

  return (
    <main className="min-h-screen bg-background pb-36">
      <div className="p-6 max-w-lg mx-auto">
        <header className="mb-8">
          <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-muted-foreground hover:text-primary transition-colors mb-4">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
            返回首頁
          </Link>
          <h1 className="text-4xl font-black tracking-tight">運費分攤</h1>
          <p className="text-sm text-muted-foreground mt-1">
            我先墊付運費，一頁直接分攤落幾位客戶帳目
          </p>
        </header>

        {/* STEP 1: Shipping details */}
        <section className="bg-card border-2 border-border p-6 rounded-3xl shadow-sm space-y-5 mb-6">
          <div className="text-xs font-black uppercase tracking-widest text-primary">
            1. 運費資料
          </div>

          <div className="space-y-2">
            <label className="text-xs font-black uppercase text-muted-foreground">運費說明 *</label>
            <input
              type="text"
              className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3.5 rounded-2xl font-bold text-sm"
              placeholder="例如：12月集運國際運費"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              {PRESET_TITLES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTitle(preset)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                    title === preset
                      ? "bg-primary/10 border-primary text-primary"
                      : "bg-muted/40 border-border text-muted-foreground"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-black uppercase text-muted-foreground">關聯大單（可選）</label>
            <select
              className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3.5 rounded-2xl font-bold text-sm"
              value={linkedBatchId}
              onChange={(e) => setLinkedBatchId(e.target.value)}
            >
              <option value="">-- 不關聯大單 --</option>
              {orders.map((o) => (
                <option key={o.batchId} value={o.batchId}>
                  {o.title || "未命名大單"} ({o.purchaseDate} · {o.itemCount}件)
                </option>
              ))}
            </select>
            {selectedOrder && (
              <button
                type="button"
                onClick={() => applyOrderParticipants(selectedOrder.batchId)}
                className="w-full bg-primary/10 border border-primary/30 text-primary p-2.5 rounded-xl text-xs font-black hover:bg-primary/15 transition-all"
              >
                代入大單客戶及件數（{selectedOrder.customers.length} 位客戶 · 共 {selectedOrder.itemCount} 件）
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-black uppercase text-muted-foreground">日期</label>
              <input
                type="date"
                className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3 rounded-2xl font-bold text-sm"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-black uppercase text-muted-foreground">貨幣</label>
              <select
                className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3 rounded-2xl font-bold text-sm"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as "HKD" | "JPY")}
              >
                <option value="HKD">HKD (港幣)</option>
                <option value="JPY">JPY (日元)</option>
              </select>
            </div>
          </div>

          <div className={`grid gap-3 ${currency === "JPY" ? "grid-cols-2" : "grid-cols-1"}`}>
            <div className="space-y-1.5">
              <label className="text-xs font-black uppercase text-muted-foreground">
                總運費 ({currency}) *
              </label>
              <input
                type="number"
                step={currency === "JPY" ? "1" : "0.01"}
                min="0"
                className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3.5 rounded-2xl font-black text-xl tabular-nums"
                placeholder="0"
                value={totalAmountStr}
                onChange={(e) => setTotalAmountStr(e.target.value)}
              />
            </div>
            {currency === "JPY" && (
              <div className="space-y-1.5">
                <label className="text-xs font-black uppercase text-muted-foreground">匯率 *</label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  className="w-full bg-background border-2 border-border focus:border-primary focus:ring-0 p-3.5 rounded-2xl font-black text-xl tabular-nums"
                  value={exchangeRateStr}
                  onChange={(e) => setExchangeRateStr(e.target.value)}
                />
              </div>
            )}
          </div>

          {currency === "JPY" && totalAmount > 0 && (
            <div className="bg-muted/50 rounded-2xl px-4 py-2.5 text-xs font-bold text-muted-foreground tabular-nums">
              總運費折合：¥{totalAmount.toLocaleString()} × {exchangeRate} ≈ HKD ${formatHkd(totalHkdPreview)}
            </div>
          )}
        </section>

        {/* STEP 2: Split Mode & Members */}
        <section className="bg-card border-2 border-border p-6 rounded-3xl shadow-sm space-y-5 mb-6">
          <div className="text-xs font-black uppercase tracking-widest text-primary">
            2. 分攤方式與成員
          </div>

          <div className="grid grid-cols-3 gap-1.5 bg-muted/40 p-1 rounded-2xl border border-border">
            {(
              [
                { key: "equal", label: "平均分" },
                { key: "weight", label: "按份數／重量" },
                { key: "custom", label: "自訂金額" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setMode(tab.key)}
                className={`py-2.5 px-2 rounded-xl text-xs font-black transition-all ${
                  mode === tab.key ? "bg-card shadow-sm text-foreground" : "text-muted-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Include Self Toggle */}
          <div className="bg-muted/40 border border-border rounded-2xl p-4 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-sm font-black">包埋我自己份（唔入客帳）</div>
                <div className="text-[11px] font-bold text-muted-foreground">
                  如果呢批貨有自己野，開著就會扣起自己個份唔計落客數
                </div>
              </div>
              <input
                type="checkbox"
                className="w-5 h-5 rounded border-2 border-border text-primary"
                checked={includeSelf}
                onChange={(e) => setIncludeSelf(e.target.checked)}
              />
            </label>

            {includeSelf && (
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/70">
                <div className="text-xs font-black text-muted-foreground">我自己承擔</div>
                <div className="flex items-center gap-2">
                  {mode === "weight" && (
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] font-bold text-muted-foreground">份數</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        className="w-16 bg-background border border-border rounded-lg p-1.5 text-center font-bold text-xs tabular-nums"
                        value={selfWeightStr}
                        onChange={(e) => setSelfWeightStr(e.target.value)}
                      />
                    </div>
                  )}
                  {mode === "custom" && (
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] font-bold text-muted-foreground">{currency}</span>
                      <input
                        type="number"
                        step={currency === "JPY" ? "1" : "0.01"}
                        min="0"
                        className="w-24 bg-background border border-border rounded-lg p-1.5 text-right font-bold text-xs tabular-nums"
                        value={selfCustomStr}
                        onChange={(e) => setSelfCustomStr(e.target.value)}
                      />
                    </div>
                  )}
                  <span className="text-xs font-black tabular-nums">
                    {currency === "JPY"
                      ? `¥${splitResult.selfAmount.toLocaleString()} (HKD $${formatHkd(splitResult.selfHkd)})`
                      : `HKD $${formatHkd(splitResult.selfHkd)}`}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Customer Checklist */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase text-muted-foreground">
                選擇分攤客戶 ({selectedIds.length} 人)
              </span>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const allIds = customers.map((c) => c.id);
                    setSelectedIds(allIds);
                    setWeights((prev) => {
                      const next = { ...prev };
                      for (const id of allIds) {
                        if (next[id] === undefined) next[id] = "1";
                      }
                      return next;
                    });
                  }}
                  className="text-xs font-black text-primary"
                >
                  全選
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-xs font-black text-muted-foreground"
                >
                  清除
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {customers.map((c) => {
                const checked = selectedIds.includes(c.id);
                const share = shareMap.get(c.id);

                return (
                  <div
                    key={c.id}
                    className={`border-2 rounded-2xl p-3.5 transition-all ${
                      checked ? "border-primary bg-primary/5" : "border-border bg-background"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <label className="flex items-center gap-3 cursor-pointer min-w-0 flex-1">
                        <input
                          type="checkbox"
                          className="w-5 h-5 rounded border-2 border-border text-primary"
                          checked={checked}
                          onChange={() => toggleCustomer(c.id)}
                        />
                        <span className="font-bold text-sm truncate">{c.name}</span>
                      </label>

                      {checked && (
                        <div className="flex items-center gap-2 shrink-0">
                          {mode === "weight" && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-bold text-muted-foreground">份數</span>
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                className="w-16 bg-card border border-border rounded-lg p-1.5 text-center font-bold text-xs tabular-nums"
                                value={weights[c.id] ?? "1"}
                                onChange={(e) =>
                                  setWeights((prev) => ({ ...prev, [c.id]: e.target.value }))
                                }
                              />
                            </div>
                          )}

                          {mode === "custom" && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-bold text-muted-foreground">{currency}</span>
                              <input
                                type="number"
                                step={currency === "JPY" ? "1" : "0.01"}
                                min="0"
                                className="w-24 bg-card border border-border rounded-lg p-1.5 text-right font-bold text-xs tabular-nums"
                                value={customAmounts[c.id] ?? ""}
                                placeholder="0"
                                onChange={(e) =>
                                  setCustomAmounts((prev) => ({ ...prev, [c.id]: e.target.value }))
                                }
                              />
                            </div>
                          )}

                          <div className="text-right min-w-[78px]">
                            <div className="text-xs font-black text-primary tabular-nums">
                              HKD ${formatHkd(share?.shareHkd ?? 0)}
                            </div>
                            {currency === "JPY" && (
                              <div className="text-[10px] font-bold text-muted-foreground tabular-nums">
                                ¥{(share?.shareAmount ?? 0).toLocaleString()}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {customers.length === 0 && (
                <div className="text-center text-sm text-muted-foreground py-4">
                  未有客戶，請先新增客戶。
                </div>
              )}
            </div>
          </div>
        </section>

        {/* STEP 3: Split Summary Preview */}
        <section className="bg-card border-2 border-border p-5 rounded-3xl shadow-sm space-y-2 mb-8">
          <div className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1">
            3. 分帳核對
          </div>
          <div className="flex justify-between text-sm font-bold">
            <span>總運費</span>
            <span className="tabular-nums">
              {currency === "JPY"
                ? `¥${totalAmount.toLocaleString()} (HKD $${formatHkd(totalHkdPreview)})`
                : `HKD $${formatHkd(totalHkdPreview)}`}
            </span>
          </div>
          <div className="flex justify-between text-sm font-bold">
            <span>客戶分攤合計 ({selectedIds.length} 人)</span>
            <span className="tabular-nums text-primary">
              {currency === "JPY"
                ? `¥${splitResult.customerTotal.toLocaleString()} (HKD $${formatHkd(splitResult.customerTotalHkd)})`
                : `HKD $${formatHkd(splitResult.customerTotalHkd)}`}
            </span>
          </div>
          {includeSelf && (
            <div className="flex justify-between text-sm font-bold text-muted-foreground">
              <span>我自己承擔（不入帳）</span>
              <span className="tabular-nums">
                {currency === "JPY"
                  ? `¥${splitResult.selfAmount.toLocaleString()} (HKD $${formatHkd(splitResult.selfHkd)})`
                  : `HKD $${formatHkd(splitResult.selfHkd)}`}
              </span>
            </div>
          )}
          {Math.abs(splitResult.remaining) > 0 && hasValidTotal && (
            <div
              className={`text-xs font-black pt-1 ${
                mode === "custom" && Math.abs(splitResult.remaining) > 0.05
                  ? "text-destructive"
                  : "text-muted-foreground"
              }`}
            >
              {splitResult.remaining > 0
                ? `未分配餘額：${currency === "JPY" ? `¥${splitResult.remaining}` : `$${formatHkd(splitResult.remaining)}`}`
                : `超出總額：${currency === "JPY" ? `¥${Math.abs(splitResult.remaining)}` : `$${formatHkd(Math.abs(splitResult.remaining))}`}`}
            </div>
          )}
        </section>

        {/* Recent History */}
        {history.length > 0 && (
          <section className="space-y-3 mb-8">
            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground px-1">
              最近運費分攤紀錄
            </h2>
            <div className="space-y-3">
              {history.slice(0, 10).map((batch) => (
                <div key={batch.shippingBatchId} className="bg-card border border-border rounded-2xl p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-black text-sm">{batch.title}</div>
                      <div className="text-[11px] font-bold text-muted-foreground">
                        {batch.purchaseDate} · {batch.participantCount} 位客戶
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-black tabular-nums">
                        HKD ${formatHkd(batch.totalHkd)}
                      </div>
                      {batch.totalJpy > 0 && (
                        <div className="text-[10px] font-bold text-muted-foreground tabular-nums">
                          ¥{batch.totalJpy.toLocaleString()}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {batch.linkedOrderBatchId && (
                      <Link
                        href={`/orders/${batch.linkedOrderBatchId}`}
                        className="text-[10px] font-black px-2 py-0.5 rounded bg-primary/10 text-primary hover:underline"
                      >
                        📋 關聯大單
                      </Link>
                    )}
                    {batch.items.map((it) => (
                      <span
                        key={it.id}
                        className="text-[10px] font-bold px-2 py-0.5 rounded bg-muted text-muted-foreground"
                      >
                        {it.customerName} ${formatHkd(it.costHkd)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* FIXED FOOTER */}
        <div className="fixed bottom-0 left-0 right-0 p-6 bg-background/80 backdrop-blur-lg border-t border-border z-50">
          <div className="max-w-lg mx-auto">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="w-full bg-primary text-white p-5 rounded-2xl font-black text-lg shadow-xl shadow-primary/20 active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {submitting
                ? "入帳中..."
                : `確認分攤運費並入帳 (${selectedIds.length} 位客戶)`}
            </button>
            {mode === "custom" && !customBalanced && hasValidTotal && (
              <p className="text-[10px] text-center text-destructive font-bold uppercase mt-2">
                自訂金額總和必須等於總運費
              </p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

export default function SplitShippingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
        </div>
      }
    >
      <SplitShippingContent />
    </Suspense>
  );
}
