/* =========================================================
   設定值（預設值、讀取）
   ========================================================= */
const DEFAULT_SETTINGS = {
  maintTypes: ['維修','清潔','耗材','其他'],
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
// 設定分成兩種（第 4 階段 4d）：
//   這棟的設定 data.propertySettings[物件編號]：提醒時機、訊息範本、帳單／管銷類別（存成資料表 settings，每一棟一筆）
//   全系統的設定 data.settings：筆記本的顯示方式等畫面偏好（SYSTEM_SETTING_KEYS）
// propSettings(物件)：那一棟的設定（可以直接改）；沒給物件＝目前這棟
function propSettings(pid){
  pid = pid || curPid();
  const all = data.propertySettings = data.propertySettings || {};
  return all[pid] = all[pid] || { billTypesLoan: 1 };   // 新的一棟：類別清單用預設值（已經有「貸款利息」）
}
const settingsOf = pid => ({ ...DEFAULT_SETTINGS, ...propSettings(pid) });
const PLACEHOLDERS = [['{姓名}','房客姓名'],['{房號}','例如 101 房'],['{應繳日}','例如 12/05'],['{明細}','每筆項目和金額'],
                      ['{金額}','合計金額'],['{逾期天數}','最早一筆逾期幾天'],['{收款帳號}','設定裡的收款銀行、帳號、戶名']];
const billTypesOf = () => { const t = settingsOf().billTypes; return Array.isArray(t) && t.length ? t : DEFAULT_SETTINGS.billTypes; };
const maintTypesOf = () => { const t = settingsOf().maintTypes; return Array.isArray(t) && t.length ? t : DEFAULT_SETTINGS.maintTypes; };
const opexTypesOf = () => { const t = settingsOf().opexTypes; return Array.isArray(t) && t.length ? t : DEFAULT_SETTINGS.opexTypes; };
