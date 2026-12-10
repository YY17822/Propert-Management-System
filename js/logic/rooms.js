/* =========================================================
   房間、物件、收款帳戶（第 2 階段起：從資料表讀，不再寫死在程式裡）
     data.properties  物件（目前只有一棟；第 4 階段加上「目前物件」切換）
     data.rooms       房間：{ id, propertyId, code 房號, kind suite／garage／common, sortOrder, active }
     data.bankAccounts 銀行帳戶：{ id, name, bankName, accountNo, holder, openingDate, openingBalance, active }
   其他資料記的房間目前還是「房號」（例如 '101'）；第 4 階段有第二棟時改成房間編號
   ========================================================= */
const currentProperty = () => (data && data.properties && data.properties[0]) || null;
function roomsOfProperty(){
  const p = currentProperty();
  return (data.rooms || []).filter(r => r.active !== false && (!p || r.propertyId === p.id))
    .slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}
const roomList = () => roomsOfProperty().filter(r => r.kind !== 'common').map(r => r.code);   // 可以出租的房間（含車庫）
const locationList = () => roomsOfProperty().map(r => r.code);                               // 房間＋公共區域（設備、維護整修的位置）
// 這一棟的收款帳戶（催繳訊息的 {收款帳號}、對帳）
function receivingAccount(){
  const p = currentProperty(), list = data.bankAccounts || [];
  return (p && list.find(a => a.id === p.receivingAccountId)) || list[0] || {};
}
