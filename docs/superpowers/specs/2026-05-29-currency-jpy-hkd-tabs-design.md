# Spec (Design) — HKD/JPY 入帳 + 匯率方向 + 結餘/流水 Tabs

Date: 2026-05-29

## 背景 / 目標
Sam 想要 3 件事：
1) 當輸入貨幣係 JPY（日元），UI 同時顯示：JPY 價錢 + 匯率（同換算後 HKD）。
2) 除咗可以輸入 HKD，亦要可以輸入 JPY；當選 JPY 時要可改匯率「數值」同「方向」。
3) UI/UX：例如用分頁（Tabs）去睇結餘/流水，減少資訊混埋一堆。

## 方案選擇
採用 **Option A（不改 Google Sheet schema）**：沿用現有 Items 表欄位：
- 日元成本 (costJpy)
- 匯率 (exchangeRate)
- 港幣成本 (costHkd)

不新增 currency/rate_direction 欄位，用「寫入策略」去表達：
- 若輸入 JPY：
  - costJpy = 輸入的 JPY
  - exchangeRate = 轉成 HKD 的倍率
  - costHkd = costJpy * exchangeRate
- 若輸入 HKD：
  - costJpy = 0（或留空/0）
  - exchangeRate = 1
  - costHkd = 輸入的 HKD

> 註：因為 schema 不存 currency/rate_direction，所以「方向」只用於 UI 換算輸入；落地時一定 normalize 成 `JPY -> HKD` 的倍率（exchangeRate）。

## UX / 畫面行為
### A) 新增貨品（/add-item）
**新增「匯率方向」切換**：
- `1 JPY = X HKD`（預設）
- `1 HKD = X JPY`

**輸入規則：**
- Currency = JPY：
  - 顯示：JPY 金額欄 + 匯率欄 + 方向 toggle
  - UI 即時顯示：換算後 HKD（只係顯示，不一定要新增欄位）
  - 寫入 Sheets 時：把方向 normalize 成 `JPY->HKD`：
    - 若方向係 `1 JPY = r HKD`：exchangeRate = r
    - 若方向係 `1 HKD = r JPY`：exchangeRate = 1 / r
- Currency = HKD：
  - 顯示：HKD 金額欄（可沿用 cost input），匯率/方向 hidden 或 disabled
  - 寫入：exchangeRate=1, costHkd=HKD, costJpy=0

### B) 客戶詳情（/customer/[id]）
加 Tabs：
- Tab 1：結餘（Summary）
- Tab 2：流水（Timeline）

**Timeline 顯示：**
- Items（我幫客買野）：
  - 主金額以 HKD 顯示（保持全站結餘一致用 HKD）
  - 若 costJpy > 0：在 note/副標顯示 `¥{costJpy} @ {exchangeRate} = HKD {costHkd}`

### C) Dashboard（/）
暫時唔做大改，只維持原本 HKD 結餘計算。

## 成功標準 / 驗收
- 新增貨品：選 JPY 時，畫面可見 JPY + 匯率 + 方向；提交後 Sheets 寫入的 costHkd 正確。
- 新增貨品：選 HKD 時，只輸入 HKD 都可以提交，寫入 costHkd 正確。
- 客戶頁：有 Tabs，結餘同流水分開；流水 item 可見 JPY breakdown（如適用）。

## 非目標
- 不做 Sheets 欄位改動 / 不做 migrate。
- 不做多貨幣結餘（全部仍然以 HKD 作結餘基準）。
