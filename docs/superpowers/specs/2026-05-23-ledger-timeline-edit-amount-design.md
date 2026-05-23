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

## 4. API 設計
新增兩條 Next.js route：

### 4.1 Items
- `PATCH /api/items/:id`
- Body: `{ costHkd: number }`
- Response: `{ success: true }` 或 `{ error: string }`

### 4.2 Payments
- `PATCH /api/payments/:id`
- Body: `{ amountHkd: number }`
- Response: `{ success: true }` 或 `{ error: string }`

### 4.3 錯誤處理
- 找唔到 id：回 404
- Google API 失敗：回 500

## 5. Google Sheets 更新策略（避免錯行）
**不使用 rowIndex 暫存**（避免插行/排序導致改錯行）。

### 5.1 Items sheet
- ID column：`Items!A`
- costHkd column：`Items!G`
- 做法：讀取 `Items!A2:A` 取得 id 列表 → 找到 matching id 的 index → 計 rowNum = index + 2 → update `Items!G{rowNum}`

### 5.2 Payments sheet
- ID column：`Payments!A`
- amountHkd column：`Payments!C`
- 做法：讀取 `Payments!A2:A` → 找 rowNum → update `Payments!C{rowNum}`

## 6. 前端資料流
- 現時頁面透過 `secureFetch` 同步抓：`/api/customers` `/api/items` `/api/payments`
- PATCH 成功後：
  - 方案 A（簡單穩陣）：重新 fetch items/payments
  - 方案 B（較快）：本地更新 state 內的單一筆紀錄

本 spec 建議先做 **方案 A**（減少狀態邏輯錯誤），後續需要再優化。

## 7. 驗收準則
- 在 timeline 任意一筆 Items 可以改金額；改完 totals/balance 正確更新
- 在 timeline 任意一筆 Payments 可以改金額；改完 totals/balance 正確更新
- Google Sheets 對應 cell 被更新（Items:G, Payments:C）
- 找不到 id 時 UI 顯示錯誤

## 8. 測試/驗證（最低要求）
- 本地 `npm run build` 可過
- 手動：開 customer page → 改一筆 item / payment 金額 → reload 後仍然正確（確定已寫入 Sheets）
