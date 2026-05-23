# Ledger Timeline Edit Amount Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow editing the HKD amount for any entry (Item costHkd or Payment amountHkd) directly from the customer detail ledger timeline via an inline “改” modal.

**Architecture:** Add two PATCH API routes (items/:id, payments/:id) that locate the target row in Google Sheets by UUID id (column A) then update a single cell (Items:G, Payments:C). On the client, extend the timeline objects to include kind+id and open a lightweight modal to PATCH the new amount, then refetch to refresh totals/balance.

**Tech Stack:** Next.js App Router (route handlers), React client components, Tailwind CSS, Google Sheets API via `googleapis`.

---

## Scope / References
- Spec: `docs/superpowers/specs/2026-05-23-ledger-timeline-edit-amount-design.md`
- Customer page to modify: `src/app/customer/[id]/page.tsx` (currently ~1-103)
- Sheets adapter: `src/lib/google-sheets/api.ts`

## File map (create/modify)
**Create:**
- `src/app/api/items/[id]/route.ts` — PATCH item costHkd
- `src/app/api/payments/[id]/route.ts` — PATCH payment amountHkd
- `src/app/customer/[id]/EditAmountModal.tsx` — small reusable modal component

**Modify:**
- `src/lib/google-sheets/api.ts` — add helpers to find row by id and update a single cell
- `src/app/customer/[id]/page.tsx:1-103` — include kind+id in timeline, use stable React keys, add “改” button, wire modal + PATCH + refetch

**Verify:**
- `npm run lint`
- `npm run build`
- Manual end-to-end test against the real Google Sheet

---

## Task 0: Safe workspace setup (worktree)

- [ ] **Step 1: Ensure git is clean (ignore unrelated untracked files)**

Run:
```bash
cd proxy-shopping-app
git status --porcelain=v1
```
Expected: no staged/dirty changes. (There may be unrelated untracked files; do NOT commit them.)

- [ ] **Step 2: Create a dedicated branch/worktree for implementation**

Run (example):
```bash
cd proxy-shopping-app
git checkout -b feat/ledger-edit-amount
```
(Optionally use `git worktree add` if you want a separate directory.)

---

## Task 1: Google Sheets update helpers (by id)

**Files:**
- Modify: `src/lib/google-sheets/api.ts:1-200`

- [ ] **Step 1: Add a helper to locate a unique row index by id**

Add a helper (pure function) near the top or near the new update functions:
```ts
function findUniqueRowIndexById(ids: string[][], id: string): number {
  const matches: number[] = [];
  for (let i = 0; i < ids.length; i++) {
    if (ids[i]?.[0] === id) matches.push(i);
  }
  if (matches.length === 0) return -1;
  if (matches.length > 1) throw new Error("DUPLICATE_ID");
  return matches[0];
}
```

- [ ] **Step 2: Implement `updateItemCostHkdById(id, costHkd)`**

Add an exported function:
```ts
export async function updateItemCostHkdById(id: string, costHkd: number) {
  const sheets = await getGoogleSheetsClient();
  const spreadsheetId = getSheetId();

  const idsResp = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Items!A2:A",
  });
  const ids = idsResp.data.values || [];

  const idx = findUniqueRowIndexById(ids, id);
  if (idx === -1) return { status: "not_found" as const };

  const rowNum = idx + 2;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Items!G${rowNum}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [[costHkd]] },
  });

  return { status: "ok" as const };
}
```

- [ ] **Step 3: Implement `updatePaymentAmountHkdById(id, amountHkd)`**

Add an exported function:
```ts
export async function updatePaymentAmountHkdById(id: string, amountHkd: number) {
  const sheets = await getGoogleSheetsClient();
  const spreadsheetId = getSheetId();

  const idsResp = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Payments!A2:A",
  });
  const ids = idsResp.data.values || [];

  const idx = findUniqueRowIndexById(ids, id);
  if (idx === -1) return { status: "not_found" as const };

  const rowNum = idx + 2;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Payments!C${rowNum}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [[amountHkd]] },
  });

  return { status: "ok" as const };
}
```

- [ ] **Step 4: Commit**

```bash
git add src/lib/google-sheets/api.ts
git commit -m "feat: add sheets helpers to update amounts by id"
```

---

## Task 2: Add PATCH API routes

**Files:**
- Create: `src/app/api/items/[id]/route.ts`
- Create: `src/app/api/payments/[id]/route.ts`

### Common validation rules
- Parse JSON body
- Validate `Number.isFinite(value)`
- Reject negative numbers
- Round to 2 decimals:
```ts
const rounded = Math.round(value * 100) / 100;
```

- [ ] **Step 1: Implement `PATCH /api/items/:id` route**

`src/app/api/items/[id]/route.ts`:
```ts
import { NextResponse } from "next/server";
import { updateItemCostHkdById } from "@/lib/google-sheets/api";

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params;

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const costHkdRaw = body?.costHkd;

    if (typeof costHkdRaw !== "number" || !Number.isFinite(costHkdRaw) || costHkdRaw < 0) {
      return NextResponse.json({ error: "Invalid costHkd" }, { status: 400 });
    }

    const costHkd = Math.round(costHkdRaw * 100) / 100;

    const res = await updateItemCostHkdById(id, costHkd);
    if (res.status === "not_found") {
      return NextResponse.json({ error: "Item not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    if (String(err?.message || "").includes("DUPLICATE_ID")) {
      return NextResponse.json({ error: "Duplicate id" }, { status: 409 });
    }
    return NextResponse.json({ error: "Failed to update item" }, { status: 500 });
  }
}
```

- [ ] **Step 2: Implement `PATCH /api/payments/:id` route**

`src/app/api/payments/[id]/route.ts`:
```ts
import { NextResponse } from "next/server";
import { updatePaymentAmountHkdById } from "@/lib/google-sheets/api";

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params;

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const amountHkdRaw = body?.amountHkd;

    if (typeof amountHkdRaw !== "number" || !Number.isFinite(amountHkdRaw) || amountHkdRaw < 0) {
      return NextResponse.json({ error: "Invalid amountHkd" }, { status: 400 });
    }

    const amountHkd = Math.round(amountHkdRaw * 100) / 100;

    const res = await updatePaymentAmountHkdById(id, amountHkd);
    if (res.status === "not_found") {
      return NextResponse.json({ error: "Payment not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    if (String(err?.message || "").includes("DUPLICATE_ID")) {
      return NextResponse.json({ error: "Duplicate id" }, { status: 409 });
    }
    return NextResponse.json({ error: "Failed to update payment" }, { status: 500 });
  }
}
```

- [ ] **Step 3: Commit**

```bash
git add src/app/api/items/[id]/route.ts src/app/api/payments/[id]/route.ts
git commit -m "feat: add PATCH routes to update ledger amounts"
```

---

## Task 3: Add EditAmountModal component

**Files:**
- Create: `src/app/customer/[id]/EditAmountModal.tsx`

- [ ] **Step 1: Create minimal modal component (no external deps)**

Implementation sketch:
```tsx
"use client";

import { useEffect, useState } from "react";

export type EditAmountPayload =
  | { kind: "item"; id: string; label: string; date: string; currentAmount: number }
  | {
      kind: "payment";
      id: string;
      direction: "in" | "out";
      label: string;
      date: string;
      currentAmount: number;
    };

export function EditAmountModal(props: {
  open: boolean;
  payload: EditAmountPayload | null;
  onClose: () => void;
  onSave: (newAmount: number) => Promise<void>;
}) {
  const { open, payload, onClose, onSave } = props;
  const [value, setValue] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !payload) return;
    setValue(String(payload.currentAmount));
    setError("");
    setSaving(false);
  }, [open, payload]);

  if (!open || !payload) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={() => !saving && onClose()} />
      <div className="relative w-[92vw] max-w-sm rounded-3xl bg-card border border-border p-5">
        <div className="text-xs font-black uppercase tracking-widest text-muted-foreground">改金額</div>
        <div className="mt-2 text-sm font-bold">{payload.label}</div>
        <div className="text-[10px] font-bold text-muted-foreground">{payload.date}</div>

        <label className="block mt-4 text-[10px] font-black uppercase tracking-widest text-muted-foreground">金額 (HKD)</label>
        <input
          className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 font-bold"
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={saving}
        />

        {error ? <div className="mt-2 text-xs font-bold text-destructive">{error}</div> : null}

        <div className="mt-4 flex gap-2">
          <button
            className="flex-1 rounded-2xl border border-border px-4 py-2 font-black"
            onClick={onClose}
            disabled={saving}
          >
            取消
          </button>
          <button
            className="flex-1 rounded-2xl bg-foreground text-background px-4 py-2 font-black"
            onClick={async () => {
              setError("");
              const n = Number(value);
              if (!Number.isFinite(n) || n < 0) {
                setError("請輸入有效金額");
                return;
              }
              const rounded = Math.round(n * 100) / 100;
              try {
                setSaving(true);
                await onSave(rounded);
                onClose();
              } catch (e: any) {
                setSaving(false);
                setError(e?.message || "更新失敗");
              }
            }}
            disabled={saving}
          >
            {saving ? "儲存中…" : "儲存"}
          </button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/customer/[id]/EditAmountModal.tsx
git commit -m "feat: add edit amount modal"
```

---

## Task 4: Wire modal into customer ledger timeline

**Files:**
- Modify: `src/app/customer/[id]/page.tsx:1-103`

- [ ] **Step 1: Refactor `fetchData()` into reusable function**

Convert `fetchData` to a `useCallback` (or move it outside effect but inside component) so it can be called after save:
- Called on mount/id change
- Called after successful PATCH

- [ ] **Step 2: Expand timeline entries to include `kind` + `id` + `direction`**

Replace timeline mapping around lines 49-53 with something like:
```ts
const timeline = [
  ...items.map(i => ({
    kind: "item" as const,
    id: i.id,
    label: "我幫客買野",
    date: i.purchaseDate,
    note: i.description,
    amount: i.costHkd,
    side: "sam" as const,
  })),
  ...payments.filter(p => p.direction === "out").map(p => ({
    kind: "payment" as const,
    id: p.id,
    direction: "out" as const,
    label: "我還錢比客",
    date: p.paymentDate,
    note: p.note,
    amount: p.amountHkd,
    side: "sam" as const,
  })),
  ...payments.filter(p => p.direction === "in").map(p => ({
    kind: "payment" as const,
    id: p.id,
    direction: "in" as const,
    label: "客比錢/物我",
    date: p.paymentDate,
    note: p.note,
    amount: p.amountHkd,
    side: "cust" as const,
  })),
].sort(...)
```

- [ ] **Step 3: Use stable React keys**

Replace `key={idx}` with:
```tsx
key={`${tx.kind}-${tx.id}`}
```

- [ ] **Step 4: Add “改” button + open modal state**

Add state:
```ts
const [editOpen, setEditOpen] = useState(false);
const [editTx, setEditTx] = useState<EditAmountPayload | null>(null);
```

Render a small “改” button on each card (e.g. top-right). On click, set payload using tx data.

- [ ] **Step 5: Implement save handler that calls the correct PATCH endpoint**

Pseudo:
```ts
async function saveAmount(newAmount: number) {
  if (!editTx) return;
  const url = editTx.kind === "item" ? `/api/items/${editTx.id}` : `/api/payments/${editTx.id}`;
  const body = editTx.kind === "item" ? { costHkd: newAmount } : { amountHkd: newAmount };

  const res = await secureFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || "更新失敗");
  }

  await fetchData();
}
```

- [ ] **Step 6: Commit**

```bash
git add src/app/customer/[id]/page.tsx
git commit -m "feat: enable editing ledger amounts from timeline"
```

---

## Task 5: Verification (lint/build + manual)

- [ ] **Step 1: Lint**

Run:
```bash
npm run lint
```
Expected: exit code 0.

- [ ] **Step 2: Build**

Run:
```bash
npm run build
```
Expected: Next build success.

- [ ] **Step 3: Manual E2E test**

Run:
```bash
npm run dev
```
Then:
1) Open a customer page with existing items/payments
2) Pick one Item row → 改 → change amount → 儲存
3) Confirm totals/balance changes immediately
4) Refresh the page; confirm the amount persists
5) Repeat for a Payment row

- [ ] **Step 4: Final commit (if any hotfixes)**

```bash
git add -A
git commit -m "chore: fix lint/build for ledger edit amount" || true
```

---

## Notes / Gotchas
- Keep edits minimal: no new modal libraries.
- Do not commit unrelated files (e.g. existing untracked `scripts/update-headers.js`).
- Items override only `costHkd`; mismatch with `costJpy * exchangeRate` is allowed by design.
