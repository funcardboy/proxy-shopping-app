# JPY 價格/匯率顯示 + 客戶頁 Tabs + Payment 單據方向切換 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 1) 新增貨品時（JPY）清楚顯示 JPY + 匯率 + 換算 HKD；2) 客戶頁用 Tabs 分開結餘/流水；3) 流水內 Payment 單據可切換 `in/out`（客比錢/物我 ↔ 我找數）並寫回 Google Sheets。

**Architecture:** 保持所有結餘以 HKD 為準。Items 表沿用現有欄位（costJpy/exchangeRate/costHkd），HKD 入帳會以 costJpy=0、exchangeRate=1、costHkd=HKD 落地。Payments 表提供 PATCH API 只更新 direction 欄（H）。

**Tech Stack:** Next.js App Router, React, TypeScript, Google Sheets API.

---

## File map (will change)
- Modify: `src/lib/google-sheets/api.ts` — 新增 `updatePaymentDirection` + 調整 `addItem` 支援 HKD/JPY 寫入
- Create: `src/app/api/payments/[id]/route.ts` — PATCH direction
- Modify: `src/app/add-item/page.tsx` — JPY 顯示匯率+換算 HKD；提交時 HKD/JPY 寫入正確欄
- Modify: `src/app/customer/[id]/page.tsx` — Tabs + Payment 卡片內切換 direction

## Verification (no test runner in repo)
- Run: `npm run lint`
- Run: `npm run build`
- Manual smoke:
  - /add-item: currency=JPY 輸入 ¥100 + rate=0.05 → 顯示 ≈ HKD 5；提交後在 Sheets Items 行見到 costJpy=100, rate=0.05, costHkd=5
  - /add-item: currency=HKD 輸入 123 → Sheets Items 行見到 costJpy=0, rate=1, costHkd=123
  - /customer/:id timeline: Payment 卡片可由 in ↔ out 切換；切換後餘額顏色/數字跟住變

---

### Task 1: Backend — Payment direction PATCH + Item add HKD/JPY normalization

**Files:**
- Modify: `src/lib/google-sheets/api.ts`
- Create: `src/app/api/payments/[id]/route.ts`

- [ ] Step 1: Implement `updatePaymentDirection(paymentId, direction)`
  - Reads: `Payments!A2:H`, finds matching id in column A
  - Updates: `Payments!H{rowNum}` to `in|out`

- [ ] Step 2: Extend `addItem` to accept HKD input
  - If `currency==='HKD'`: write `costJpy=0, exchangeRate=1, costHkd=<input>`
  - If `currency==='JPY'`: write `costHkd=costJpy*exchangeRate`

- [ ] Step 3: Add API route `PATCH /api/payments/:id`
  - Body: `{ direction: 'in' | 'out' }`
  - Calls `updatePaymentDirection`

- [ ] Step 4: Commit


### Task 2: UI — Add-item JPY 匯率/換算顯示 + 正確提交

**Files:**
- Modify: `src/app/add-item/page.tsx`

- [ ] Step 1: Add computed HKD preview when currency=JPY (manual + OCR rows)
- [ ] Step 2: Change submission payload
  - currency=JPY → send `{ costJpy, exchangeRate }`
  - currency=HKD → send `{ costHkd }`
- [ ] Step 3: Commit


### Task 3: UI — Customer page Tabs + Payment 卡片內切換 direction

**Files:**
- Modify: `src/app/customer/[id]/page.tsx`

- [ ] Step 1: Add Tabs UI (Summary / Timeline)
- [ ] Step 2: In timeline payment cards, render a two-state toggle (in/out)
- [ ] Step 3: On toggle, call `PATCH /api/payments/:id` and refresh state
- [ ] Step 4: Commit


### Task 4: Verification + final push

- [ ] Step 1: `npm run lint`
- [ ] Step 2: `npm run build`
- [ ] Step 3: Commit (if needed) + push
