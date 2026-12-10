/* =========================================================
   設定值（預設值、讀取）
   ========================================================= */
const DEFAULT_SETTINGS = {
  billTypes: ['電費','水費','貸款利息','其他'],
  opexTypes: ['廣告','管理人事','稅費','保險','雜支','其他'],
  remindDaysBefore: 3,
  leaseRemindDays: 30,
  overdueDaysAfter: 1,
  tplUpcoming:
`{姓名} 您好，提醒您 {房號} 的費用將於 {應繳日} 到期：
{明細}
合計 {金額}

請於期限前匯款至：
{收款帳號}
匯款後麻煩告知帳號末五碼，謝謝！`,
  tplOverdue:
`{姓名} 您好，{房號} 目前還有款項未繳，最早一筆已逾期 {逾期天數} 天：
{明細}
尚欠合計 {金額}

請儘速匯款至：
{收款帳號}
如已匯款，麻煩告知帳號末五碼，謝謝！`
};
const settingsOf = () => ({ ...DEFAULT_SETTINGS, ...(data.settings || {}) });
const PLACEHOLDERS = [['{姓名}','房客姓名'],['{房號}','例如 101 房'],['{應繳日}','例如 12/05'],['{明細}','每筆項目和金額'],
                      ['{金額}','合計金額'],['{逾期天數}','最早一筆逾期幾天'],['{收款帳號}','設定裡的收款銀行、帳號、戶名']];
const billTypesOf = () => { const t = settingsOf().billTypes; return Array.isArray(t) && t.length ? t : DEFAULT_SETTINGS.billTypes; };
const opexTypesOf = () => { const t = settingsOf().opexTypes; return Array.isArray(t) && t.length ? t : DEFAULT_SETTINGS.opexTypes; };
