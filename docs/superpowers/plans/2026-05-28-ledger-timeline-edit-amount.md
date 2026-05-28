# Ledger Timeline Edit Amount (Items + Payments) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow editing the HKD amount for any Item (`costHkd`) or Payment (`amountHkd`) directly from the customer timeline; persist to Google Sheets; refresh totals/balance/timeline; show consistent modal errors.

**Architecture:** Add two PATCH API routes (`/api/items/:id`, `/api/payments/:id`) that locate the row by UUID in Sheets and update the correct HKD cell. Frontend adds an “改” button per timeline card, opens a modal to edit HKD amount, PATCHes, then refetches items/payments to refresh derived UI.

**Tech Stack:** Next.js App Router (route handlers), React client component, Tailwind classes, Google Sheets API (googleapis).

---

## Scope / spec mapping
Spec: `docs/superpowers/specs/2026-05-23-ledger-timeline-edit-amount-design.md`

In scope:
- Items: edit `costHkd` only (do not recompute `costJpy` / `exchangeRate`)
- Payments: edit `amountHkd` only
- Errors: 400/404/409/500 with `{ error: string }`
- UI: modal, saving state, close on success, inline error on failure
- Totals/balance: all based on HKD fields

Out of scope (explicit non-goals): delete, edit date/note, audit log/versioning, auth gating.

---

## File map (what changes where)

**Create**
- `src/app/api/items/[id]/route.ts` — PATCH item costHkd
- `src/app/api/payments/[id]/route.ts` — PATCH payment amountHkd

**Modify**
- `src/lib/google-sheets/api.ts` — add row-lookup + update helpers for Items/Payments
- `src/app/customer/[id]/page.tsx` — timeline payload fixes (id/kind/direction), stable React key, edit button + modal + PATCH + refetch
- (Optional) `uat-test.ts` — extend UAT to exercise update helpers (mutates real sheet)

---

## Task 1: Add Google Sheets update helpers (row lookup + update)

**Files:**
- Modify: `src/lib/google-sheets/api.ts`

### Design
We need a shared helper that:
1) reads the ID column for the sheet (`A2:A`)
2) finds matching row indices
3) returns:
- 404 when none
- 409 when >1 (duplicate id anomaly)
- rowNum (= index + 2) when exactly one

Then update the target HKD column:
- Items: `Items!G{rowNum}`
- Payments: `Payments!C{rowNum}`

### Steps
- [ ] **Step 1: Add a small error type** (so route handlers can map to status codes)

Add near top of `api.ts`:
```ts
export class SheetsPatchError extends Error {
  status: 400 | 404 | 409 | 500;
  constructor(status: 400 | 404 | 409 | 500, message: string) {
    super(message);
    this.status = status;
  }
}
```

- [ ] **Step 2: Add helper to find unique row by id**

```ts
async function findUniqueRowNumById(opts: {
  sheetName: 'Items' | 'Payments';
  spreadsheetId: string;
  id: string;
}) {
  const sheets = await getGoogleSheetsClient();
  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId: opts.spreadsheetId,
    range: `${opts.sheetName}!A2:A`,
  });

  const rows = resp.data.values || [];
  const matches: number[] = [];

  for (let i = 0; i < rows.length; i++) {
    if ((rows[i]?.[0] || '') === opts.id) matches.push(i);
  }

  if (matches.length === 0) {
    throw new SheetsPatchError(404, `Record not found: ${opts.sheetName} id=${opts.id}`);
  }
  if (matches.length > 1) {
    throw new SheetsPatchError(409, `Duplicate id detected: ${opts.sheetName} id=${opts.id}`);
  }

  return matches[0] + 2; // +2 because A2 is first data row
}
```

- [ ] **Step 3: Add update helpers exported for route handlers**

```ts
export async function updateItemCostHkdById(id: string, costHkd: number) {
  const spreadsheetId = getSheetId();
  if (!spreadsheetId) throw new SheetsPatchError(500, 'Missing GOOGLE_SHEET_ID');

  const rowNum = await findUniqueRowNumById({
    sheetName: 'Items',
    spreadsheetId,
    id,
  });

  const sheets = await getGoogleSheetsClient();
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Items!G${rowNum}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [[costHkd]] },
  });
}

export async function updatePaymentAmountHkdById(id: string, amountHkd: number) {
  const spreadsheetId = getSheetId();
  if (!spreadsheetId) throw new SheetsPatchError(500, 'Missing GOOGLE_SHEET_ID');

  const rowNum = await findUniqueRowNumById({
    sheetName: 'Payments',
    spreadsheetId,
    id,
  });

  const sheets = await getGoogleSheetsClient();
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Payments!C${rowNum}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [[amountHkd]] },
  });
}
```

- [ ] **Step 4: Quick local typecheck/build sanity**

Run: `npm run build`
Expected: build succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/lib/google-sheets/api.ts
git commit -m "feat: add sheets helpers to patch item/payment HKD amounts"
```

---

## Task 2: Implement PATCH /api/items/:id

**Files:**
- Create: `src/app/api/items/[id]/route.ts`
- Uses: `updateItemCostHkdById`, `SheetsPatchError`

### Contract
- Route: `PATCH /api/items/:id`
- Body: `{ costHkd: number }`
- Success: `200 { success: true }`
- Errors: `400|404|409|500 { error: string }`

### Steps
- [ ] **Step 1: Create route handler skeleton**

```ts
import { NextResponse } from 'next/server';
import { SheetsPatchError, updateItemCostHkdById } from '@/lib/google-sheets/api';

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params;
    const body = await req.json().catch(() => null);

    const costHkdRaw = body?.costHkd;
    const costHkd = Number(costHkdRaw);

    if (!Number.isFinite(costHkd)) {
      return NextResponse.json({ error: 'Invalid costHkd' }, { status: 400 });
    }
    if (costHkd < 0) {
      return NextResponse.json({ error: 'costHkd must be >= 0' }, { status: 400 });
    }

    const rounded = Math.round(costHkd * 100) / 100;
    await updateItemCostHkdById(id, rounded);

    return NextResponse.json({ success: true });
  } catch (err: any) {
    if (err instanceof SheetsPatchError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to update item' }, { status: 500 });
  }
}
```

- [ ] **Step 2: Build sanity**

Run: `npm run build`
Expected: build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/items/[id]/route.ts
git commit -m "feat(api): patch item costHkd by id"
```

---

## Task 3: Implement PATCH /api/payments/:id

**Files:**
- Create: `src/app/api/payments/[id]/route.ts`

### Contract
- Route: `PATCH /api/payments/:id`
- Body: `{ amountHkd: number }`

### Steps
- [ ] **Step 1: Create route handler** (same pattern as items)

```ts
import { NextResponse } from 'next/server';
import { SheetsPatchError, updatePaymentAmountHkdById } from '@/lib/google-sheets/api';

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params;
    const body = await req.json().catch(() => null);

    const amountHkdRaw = body?.amountHkd;
    const amountHkd = Number(amountHkdRaw);

    if (!Number.isFinite(amountHkd)) {
      return NextResponse.json({ error: 'Invalid amountHkd' }, { status: 400 });
    }
    if (amountHkd < 0) {
      return NextResponse.json({ error: 'amountHkd must be >= 0' }, { status: 400 });
    }

    const rounded = Math.round(amountHkd * 100) / 100;
    await updatePaymentAmountHkdById(id, rounded);

    return NextResponse.json({ success: true });
  } catch (err: any) {
    if (err instanceof SheetsPatchError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to update payment' }, { status: 500 });
  }
}
```

- [ ] **Step 2: Build sanity**

Run: `npm run build`
Expected: build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/payments/[id]/route.ts
git commit -m "feat(api): patch payment amountHkd by id"
```

---

## Task 4: Frontend — timeline payload, stable keys, edit modal, PATCH + refetch

**Files:**
- Modify: `src/app/customer/[id]/page.tsx`

### UI behavior checklist (from spec)
- Each card has “改” button
- Modal shows label + date (read-only), input HKD amount, Cancel/Save
- Save: disable buttons + show saving
- Success: close modal, refresh items/payments, totals/balance/timeline update
- Failure: keep modal open, show error string from API
- Timeline key: `${kind}-${id}` (no idx)

### Steps
- [ ] **Step 1: Refactor fetchData into reusable function**

Inside component:
- create `async function fetchData()` (or `useCallback`) that does the existing Promise.all and sets customer/items/payments.
- keep `useEffect(() => { fetchData(); }, [id])`

- [ ] **Step 2: Define a strongly-shaped timeline item (include id/kind/direction)**

Replace current `timeline = [...]` mapping with something like:
```ts
type TimelineTx = {
  kind: 'item' | 'payment';
  id: string;
  label: string;
  date: string;
  note: string;
  side: 'sam' | 'cust';
  amountHkd: number;
  direction?: 'in' | 'out';
};

const timeline: TimelineTx[] = [
  ...items.map((i) => ({
    kind: 'item',
    id: i.id,
    label: '我幫客買野',
    date: i.purchaseDate,
    note: i.description,
    side: 'sam',
    amountHkd: i.costHkd,
  })),
  ...payments.filter(p => p.direction === 'out').map((p) => ({
    kind: 'payment',
    id: p.id,
    direction: 'out',
    label: '我還錢比客',
    date: p.paymentDate,
    note: p.note,
    side: 'sam',
    amountHkd: p.amountHkd,
  })),
  ...payments.filter(p => p.direction !== 'out').map((p) => ({
    kind: 'payment',
    id: p.id,
    direction: 'in',
    label: '客比錢/物我',
    date: p.paymentDate,
    note: p.note,
    side: 'cust',
    amountHkd: p.amountHkd,
  })),
].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
```

- [ ] **Step 3: Add edit state + modal state**

Add state:
```ts
const [editing, setEditing] = useState<null | TimelineTx>(null);
const [editAmount, setEditAmount] = useState('');
const [editError, setEditError] = useState<string | null>(null);
const [saving, setSaving] = useState(false);
```

When clicking “改”:
- `setEditing(tx)`
- `setEditAmount(String(tx.amountHkd))`
- `setEditError(null)`

- [ ] **Step 4: Add PATCH submit handler**

```ts
async function onSaveEdit() {
  if (!editing) return;

  const parsed = Number(editAmount);
  if (!Number.isFinite(parsed)) {
    setEditError('金額格式唔啱');
    return;
  }
  if (parsed < 0) {
    setEditError('金額唔可以係負數');
    return;
  }

  const rounded = Math.round(parsed * 100) / 100;

  setSaving(true);
  setEditError(null);

  try {
    const url = editing.kind === 'item'
      ? `/api/items/${editing.id}`
      : `/api/payments/${editing.id}`;

    const body = editing.kind === 'item'
      ? { costHkd: rounded }
      : { amountHkd: rounded };

    const res = await secureFetch(url, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setEditError(data?.error || '更新失敗');
      return;
    }

    setEditing(null);
    await fetchData();
  } catch (e) {
    setEditError('更新失敗');
  } finally {
    setSaving(false);
  }
}
```

- [ ] **Step 5: Render “改” button & use stable key**

In timeline render:
- `key={`${tx.kind}-${tx.id}`}`
- add a small button near amount:
```tsx
<button
  onClick={() => { setEditing(tx); setEditAmount(String(tx.amountHkd)); setEditError(null); }}
  className="text-[10px] font-black px-2 py-1 rounded bg-muted text-foreground"
>
  改
</button>
```

- [ ] **Step 6: Render modal (simple inline JSX)**

A minimal modal at bottom of return:
- overlay
- shows `editing.label`, `editing.date`
- input bound to `editAmount`
- show `editError` text in red
- cancel closes modal unless saving
- save calls `onSaveEdit`

- [ ] **Step 7: Build sanity**

Run: `npm run build`
Expected: build succeeds.

- [ ] **Step 8: Commit**

```bash
git add src/app/customer/[id]/page.tsx
git commit -m "feat(ui): edit item/payment HKD amount from customer timeline"
```

---

## Task 5 (optional but recommended): Extend UAT script to verify patch helpers

**Files:**
- Modify: `uat-test.ts`

### Notes
This script writes to the real sheet. It already creates dummy data, so extending it to update an item/payment amount is consistent with current practice.

### Steps
- [ ] Add imports: `updateItemCostHkdById`, `updatePaymentAmountHkdById`
- [ ] After creating dummy item/payment, fetch them back, grab their ids, call update helpers
- [ ] Re-fetch and assert the HKD values changed as expected

Run: `node --loader ts-node/esm uat-test.ts` (or whatever existing doc/script uses)
If no ts-node setup exists, keep as manual run via existing workflow (do not introduce new tooling unless needed).

Commit (optional):
```bash
git add uat-test.ts
git commit -m "test(uat): verify patch amount helpers"
```

---

## Manual verification checklist (acceptance)
- [ ] Start dev server: `npm run dev`
- [ ] Open `http://localhost:3000/customer/<id>`
- [ ] Click “改” on an Item, change amount, Save
  - modal closes
  - timeline amount updates
  - totals/balance updates
  - reload page: value persists (Sheets updated)
- [ ] Repeat for a Payment
- [ ] Error cases:
  - invalid body (simulate by typing non-number): client blocks + shows error
  - server 404 (temporarily edit id in request in devtools): modal shows API error

---

## Rollback / safety
- Because this mutates Sheets cells directly, keep changes reversible:
  - during manual verification, note the original cell value before saving
  - for any unexpected update, revert the cell in Google Sheets UI

---

## Implementation handoff
Plan saved at:
- `docs/superpowers/plans/2026-05-28-ledger-timeline-edit-amount.md`
