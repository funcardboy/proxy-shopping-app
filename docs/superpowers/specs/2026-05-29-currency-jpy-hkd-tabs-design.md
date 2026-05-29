# Spec (Design) — JPY 價格/匯率顯示 + 單據內切換「客比錢/物我 ↔ 我找數」+ 結餘/流水 Tabs

Date: 2026-05-29

## 背景 / 目標
Sam 想要 3 件事：
1) 當輸入貨幣係 JPY（日元），UI 同時顯示：JPY 價錢 + 匯率（同換算後 HKD）。
2) 喺「張單」（客戶頁流水卡片）入面，提供切換：
   - **客比錢/物我**（Payment direction = `in`）
   - **我找數 / 我還錢比客**（Payment direction = `out`）
   （即：單據內可改「交易方向/類型」）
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

> 註：本次「方向」指 **Payments 的 direction（in/out）**；匯率只需記錄 `JPY -> HKD` 的倍率（exchangeRate）。

## UX / 畫面行為
### A) 新增貨品（/add-item）
**目標：**當 Currency = JPY 時，除咗輸入 JPY 外，仲要清楚睇到匯率同換算後 HKD。

**輸入規則：**
- Currency = JPY：
  - 顯示：JPY 金額欄 + 匯率欄（可改）
  - UI 即時顯示：換算後 HKD（純顯示）
  - 寫入 Sheets：exchangeRate 記錄為 `JPY -> HKD` 倍率；costHkd = costJpy * exchangeRate
- Currency = HKD：
  - 顯示：HKD 金額欄
  - 匯率欄 disabled/hidden
  - 寫入 Sheets：exchangeRate=1, costHkd=HKD, costJpy=0

### B) 客戶詳情（/customer/[id]）
加 Tabs：
- Tab 1：結餘（Summary）
- Tab 2：流水（Timeline）

**Timeline 顯示：**
- Items（我幫客買野）：
  - 主金額以 HKD 顯示（保持全站結餘一致用 HKD）
  - 若 costJpy > 0：在 note/副標顯示 `¥{costJpy} @ {exchangeRate} = HKD {costHkd}`
- Payments（資金/物資往來）：
  - 每張單顯示方向 badge：`客比錢/物我 (in)` 或 `我找數 (out)`
  - 提供一個「改」/toggle，允許喺卡片內切換 in/out
  - 切換後即時 PATCH 儲存，並重新 fetch 更新結餘/流水

### C) Dashboard（/）
暫時唔做大改，只維持原本 HKD 結餘計算。

## 成功標準 / 驗收
- 新增貨品：選 JPY 時，畫面可見 JPY + 匯率 +（顯示）換算後 HKD；提交後 Sheets 寫入的 costHkd 正確。
- 新增貨品：選 HKD 時，只輸入 HKD 都可以提交，寫入 costHkd 正確。
- 客戶頁：有 Tabs，結餘同流水分開；流水 item 可見 JPY breakdown（如適用）。
- 客戶頁：Payments 單據可喺卡片內切換 `客比錢/物我(in)` ↔ `我找數(out)`，儲存後結餘/流水即時更新。

## 非目標
- 不做 Sheets 欄位改動 / 不做 migrate。
- 不做多貨幣結餘（全部仍然以 HKD 作結餘基準）。
