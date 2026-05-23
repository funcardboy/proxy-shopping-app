# Design Spec — 流水對帳表「改金額」(Items + Payments)

Date: 2026-05-23
Repo: `proxy-shopping-app`
Owner: sam

## 1. 背景 / 目標
現時客戶詳情頁（`/customer/[id]`）有「流水對帳表」timeline，把：
- Items：`我幫客買野`（成本 `costHkd`）
- Payments：`客比錢/物我`、`我還錢比客`（金額 `amountHkd`）

以卡片形式排序顯示。

**目標：**
- 用戶可在「流水對帳表」直接修改每筆紀錄的**金額**。
- 同時支援 Items 及 Payments。
- 修改後即時反映 totals / balance / timeline。

## 2. Non-goals（今次唔做）
- 不做刪除（delete）
- 不做改日期/備註
- 不做 direction/customerId 等欄位修改
- 不做 audit log / 版本控制（只做直接覆寫）

## 3. 使用者互動（UI/UX）
### 3.1 入口
在客戶詳情頁 `src/app/customer/[id]/page.tsx` 的 timeline 每張卡片加入「改」按鈕。

### 3.1.1 Timeline 資料必須保留原始紀錄資訊（避免改錯筆）
「改」按鈕必須帶到 modal 的 payload 需要包含：
- kind: `"item" | "payment"`
- id: string（對應 Items/Payments sheet 的 A 欄 uuid）
- direction（只限 payment）：`"in" | "out"`
- amountHkd（payment）/ costHkd（item）：number

注意：timeline list 的 React `key` 應使用 `${kind}-${id}`，不可用 idx（避免排序後 key 變動造成錯誤更新）。

### 3.2 Modal（只改金額）
- 點「改」後彈出 modal：
  - 顯示交易類型（label）+ 日期（只顯示，不可改）
  - Input：金額（HKD）
  - Buttons：取消 / 儲存
- 儲存期間：disable buttons + 顯示 saving 狀態
- 成功：關 modal，刷新/更新 state（items/payments），令 totals/balance/timeline 即時更新
- 失敗：在 modal 顯示錯誤訊息（不關閉）

### 3.3 金額更新規則
- **Items**：允許直接 override `costHkd`（不會同步更新 `costJpy` / `exchangeRate`）
- **Payments**：直接 override `amountHkd`

#### 金額輸入驗證
- 金額必須為有限數字（`Number.isFinite`）
- 不接受空值 / NaN
- 建議規則：`>= 0`（不允許負數；正負號語意由 payment.direction / timeline side 決定）
- 小數：允許，最多 2 位小數
  - 實作建議：在送出前做 `Math.round(amount * 100) / 100`，避免 float 尾數；寫入 Sheets 時保持同一個值

## 4. API 設計
新增兩條 Next.js route：

> Next.js App Router 路由檔案：
> - `src/app/api/items/[id]/route.ts`（PATCH）
> - `src/app/api/payments/[id]/route.ts`（PATCH）
> 保留現有 `src/app/api/items/route.ts`、`src/app/api/payments/route.ts` 的 GET/POST。

### 4.1 Items
- `PATCH /api/items/:id`
- Body: `{ costHkd: number }`
- Response: `{ success: true }` 或 `{ error: string }`

### 4.2 Payments
- `PATCH /api/payments/:id`
- Body: `{ amountHkd: number }`
- Response: `{ success: true }` 或 `{ error: string }`

### 4.3 錯誤處理
- Body 驗證失敗（缺欄位 / 非數字 / 負數）：回 400
- 找唔到 id：回 404
- id 重覆（資料異常）：回 409
- Google API 失敗：回 500

### 4.4 Auth / 權限（現狀確認）
前端 `secureFetch` 會帶 `x-api-key`（`NEXT_PUBLIC_APP_API_KEY`），但現時 API routes 未見有 server-side 驗證。

本功能預設跟隨現狀（即：**不新增** server-side auth gate，避免破壞既有 GET/POST）。如需加強保護，應該一次過對所有 `/api/*` routes 加同一套驗證（另開一個 task）。

## 5. Google Sheets 更新策略（避免錯行）
**不使用 rowIndex 暫存**（避免插行/排序導致改錯行）。

### 5.1 Items sheet
- ID column：`Items!A`
- costHkd column：`Items!G`
- 做法：讀取 `Items!A2:A` 取得 id 列表 → 找到 matching id 的 index → 計 rowNum = index + 2 → update `Items!G{rowNum}`
  - 如果 id 出現多於一次（資料異常），API 應返回錯誤（建議 409 或 500），避免靜默更新第一筆

### 5.2 Payments sheet
- ID column：`Payments!A`
- amountHkd column：`Payments!C`
- 做法：讀取 `Payments!A2:A` → 找 rowNum → update `Payments!C{rowNum}`
  - 如果 id 出現多於一次（資料異常），API 應返回錯誤（建議 409 或 500），避免靜默更新第一筆

## 6. 前端資料流
- 現時頁面透過 `secureFetch` 同步抓：`/api/customers` `/api/items` `/api/payments`
- PATCH 成功後：
  - 方案 A（簡單穩陣）：重新 fetch items/payments
  - 方案 B（較快）：本地更新 state 內的單一筆紀錄

本 spec 建議先做 **方案 A**（減少狀態邏輯錯誤），後續需要再優化。

實作上：將現有 page.tsx 的 `fetchData()` 抽成可重用 function（或 `useCallback`），PATCH success 後直接呼叫以刷新 items/payments 並重算 totals/balance/timeline。

## 7. 驗收準則
- 在 timeline 任意一筆 Items 可以改金額；改完 totals/balance 正確更新
- 在 timeline 任意一筆 Payments 可以改金額；改完 totals/balance 正確更新
- Google Sheets 對應 cell 被更新（Items:G, Payments:C）
- 找不到 id / body 錯誤時 UI 顯示錯誤
- 確認所有 totals/balance 計算以 HKD 欄位為準（Items 用 `costHkd`、Payments 用 `amountHkd`）

## 8. 測試/驗證（最低要求）
- 本地 `npm run build` 可過
- 手動：開 customer page → 改一筆 item / payment 金額 → reload 後仍然正確（確定已寫入 Sheets）
