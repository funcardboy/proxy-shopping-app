"use client";
import { secureFetch } from "@/lib/fetcher";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

type TimelineTx = {
  kind: "item" | "payment";
  id: string;
  label: string;
  date: string;
  note: string;
  side: "sam" | "cust";
  amountHkd: number;
  direction?: "in" | "out";
};

export default function CustomerDetail() {
  const { id } = useParams();
  const [customer, setCustomer] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState<null | TimelineTx>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function fetchData(opts?: { showLoading?: boolean }) {
    if (opts?.showLoading) setLoading(true);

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
      if (opts?.showLoading) setLoading(false);
    }
  }

  useEffect(() => {
    fetchData({ showLoading: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (loading) return <div className="p-10 text-center font-bold">載入中...</div>;

  const samBuyForCust = items.reduce((sum, i) => sum + i.costHkd, 0);
  const samPayToCust = payments
    .filter((p) => p.direction === "out")
    .reduce((sum, p) => sum + p.amountHkd, 0);
  const custToSam = payments
    .filter((p) => p.direction === "in")
    .reduce((sum, p) => sum + p.amountHkd, 0);

  const totalOwedByCust = samBuyForCust + samPayToCust;
  const totalOwedBySam = custToSam;
  const balance = totalOwedByCust - totalOwedBySam;

  const timeline: TimelineTx[] = [
    ...items.map((i) => ({
      kind: "item" as const,
      id: i.id,
      label: "我幫客買野",
      date: i.purchaseDate,
      note: i.description,
      amountHkd: i.costHkd,
      side: "sam" as const,
    })),
    ...payments
      .filter((p) => p.direction === "out")
      .map((p) => ({
        kind: "payment" as const,
        id: p.id,
        direction: "out" as const,
        label: "我還錢比客",
        date: p.paymentDate,
        note: p.note,
        amountHkd: p.amountHkd,
        side: "sam" as const,
      })),
    ...payments
      .filter((p) => p.direction !== "out")
      .map((p) => ({
        kind: "payment" as const,
        id: p.id,
        direction: "in" as const,
        label: "客比錢/物我",
        date: p.paymentDate,
        note: p.note,
        amountHkd: p.amountHkd,
        side: "cust" as const,
      })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  async function onSaveEdit() {
    if (!editing) return;

    const parsed = Number(editAmount);
    if (!Number.isFinite(parsed)) {
      setEditError("金額格式唔啱");
      return;
    }
    if (parsed < 0) {
      setEditError("金額唔可以係負數");
      return;
    }

    const rounded = Math.round(parsed * 100) / 100;

    setSaving(true);
    setEditError(null);

    try {
      const url =
        editing.kind === "item" ? `/api/items/${editing.id}` : `/api/payments/${editing.id}`;

      const body = editing.kind === "item" ? { costHkd: rounded } : { amountHkd: rounded };

      const res = await secureFetch(url, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setEditError(data?.error || "更新失敗");
        return;
      }

      setEditing(null);
      await fetchData();
    } catch (e) {
      setEditError("更新失敗");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-background p-6">
      <div className="max-w-lg mx-auto">
        <Link href="/" className="text-xs font-black uppercase text-muted-foreground mb-4 inline-block">
          ← 返回收數簿
        </Link>

        <header className="mb-8">
          <h1 className="text-4xl font-black">{customer?.name}</h1>
          <div
            className={`mt-4 p-6 rounded-3xl border-2 ${
              balance > 0.01
                ? "border-destructive bg-destructive/5 text-destructive"
                : balance < -0.01
                  ? "border-success bg-success/5 text-success"
                  : "border-border bg-card"
            }`}
          >
            <div className="text-[10px] font-black uppercase tracking-widest opacity-60 mb-1">
              最終對帳結餘
            </div>
            <div className="text-4xl font-black">
              {balance > 0.01
                ? `佢欠我 $${balance.toLocaleString()}`
                : balance < -0.01
                  ? `我欠佢 $${Math.abs(balance).toLocaleString()}`
                  : "已結清"}
            </div>
          </div>
        </header>

        <div className="grid grid-cols-2 gap-3 mb-8">
          <div className="p-4 bg-card border border-border rounded-2xl">
            <div className="text-[10px] font-black uppercase text-muted-foreground mb-1">客欠我 (總額)</div>
            <div className="text-xl font-black">${totalOwedByCust.toLocaleString()}</div>
          </div>
          <div className="p-4 bg-card border border-border rounded-2xl">
            <div className="text-[10px] font-black uppercase text-muted-foreground mb-1">我欠客 (總額)</div>
            <div className="text-xl font-black">${totalOwedBySam.toLocaleString()}</div>
          </div>
        </div>

        <div className="space-y-3">
          <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground px-1">流水對帳表</h2>
          {timeline.map((tx) => (
            <div
              key={`${tx.kind}-${tx.id}`}
              className="bg-card border border-border rounded-2xl p-4 flex justify-between items-center"
            >
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className={`text-[9px] font-black px-1.5 py-0.5 rounded ${
                      tx.side === "sam"
                        ? "bg-destructive/10 text-destructive"
                        : "bg-success/10 text-success"
                    }`}
                  >
                    {tx.label}
                  </span>
                  <span className="text-[10px] font-bold text-muted-foreground">{tx.date}</span>
                </div>
                <div className="font-bold text-sm">{tx.note}</div>
              </div>

              <div className="flex flex-col items-end gap-1">
                <div className={`text-lg font-black ${tx.side === "sam" ? "text-destructive" : "text-success"}`}>
                  {tx.side === "sam"
                    ? `-$${tx.amountHkd.toLocaleString()}`
                    : `+$${tx.amountHkd.toLocaleString()}`}
                </div>
                <button
                  onClick={() => {
                    setEditing(tx);
                    setEditAmount(String(tx.amountHkd));
                    setEditError(null);
                  }}
                  className="text-[10px] font-black px-2 py-1 rounded bg-muted text-foreground"
                >
                  改
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-card border border-border p-4">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <div className="text-xs font-black uppercase tracking-widest text-muted-foreground">改金額 (HKD)</div>
                <div className="mt-1 font-black">
                  {editing.label} <span className="text-xs font-bold text-muted-foreground">{editing.date}</span>
                </div>
              </div>
              <button
                disabled={saving}
                onClick={() => {
                  if (saving) return;
                  setEditing(null);
                  setEditError(null);
                }}
                className="text-xs font-black text-muted-foreground"
              >
                ✕
              </button>
            </div>

            <input
              value={editAmount}
              onChange={(e) => setEditAmount(e.target.value)}
              type="number"
              min={0}
              step="0.01"
              className="w-full rounded-xl border border-border bg-background px-3 py-2 font-bold"
              placeholder="輸入金額"
              disabled={saving}
            />

            {editError && <div className="mt-2 text-sm font-bold text-destructive">{editError}</div>}

            <div className="mt-4 flex gap-2 justify-end">
              <button
                disabled={saving}
                onClick={() => {
                  if (saving) return;
                  setEditing(null);
                  setEditError(null);
                }}
                className="px-4 py-2 rounded-xl border border-border font-black"
              >
                取消
              </button>
              <button
                disabled={saving}
                onClick={onSaveEdit}
                className="px-4 py-2 rounded-xl bg-foreground text-background font-black"
              >
                {saving ? "儲存中..." : "儲存"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
