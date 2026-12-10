/* =========================================================
   應收產生器（第 3 階段）
   ---------------------------------------------------------
   依租約、入住、抄表、退款，算出「應該有的應收」；每一筆帶固定的 key（產生來源），
   之後跟已存的應收（data.charges）用 key 比對：新的加上、變了的（沒沖過帳、沒手動改過）更新、多的拿掉
     rent|租約|期別起日      房租（每一期）
     dep|租約                押金
     pen|租約                違約金
     ded|退款                退押金時的扣款
     util|表|抄表            水電費（表＝elec:101、water:101）
   產生的規則（房租期別、不足一期、續住、續約改週期、水電交接）沿用原本的 chargesOf；
   差別：押金的金額固定是合約押金（退押金不改應收，退還的錢記在退款）
   ========================================================= */
const CHARGE_KIND = { '房租':'rent', '押金':'deposit', '押金扣款':'deposit_deduct', '違約金':'penalty', '電費':'elec', '水費':'water' };
function chargeKey(i){
  if(i.type === '房租') return `rent|${i.leaseId}|${i.period.from}`;
  if(i.type === '押金') return `dep|${i.leaseId}`;
  if(i.type === '違約金') return `pen|${i.leaseId}`;
  if(i.type === '押金扣款') return `ded|${i.refundId}`;
  if(i.reading) return `util|${i.kind}:${i.roomId}|${i.reading.id}`;
  return `other|${i.leaseId}|${i.due}|${i.type}`;
}
// 某位房客應該有的應收（依應收日排序）
function generateCharges(t){
  const leases = leasesOf(t.id), multi = leases.length > 1;
  return chargesOf_(t).map(i => {
    const l = leaseById(i.leaseId) || {};
    const c = { key: chargeKey(i), kind: CHARGE_KIND[i.type] || 'other', leaseId: i.leaseId, tenantId: t.id,
                roomId: i.roomId || l.roomId || '', dueDate: i.due, amount: i.deposit ? i.origAmount : i.amount };
    if(i.period){ c.periodFrom = i.period.from; c.periodTo = i.period.to; }
    if(i.reading){ c.periodFrom = i.reading.fromDate; c.periodTo = i.reading.date; c.meterReadingId = `${i.kind}:${i.roomId}|${i.reading.id}`; c.usage = i.reading.usage; c.rate = i.rate; }
    c.description = i.deposit ? (multi ? `【${l.roomId || '—'}】押金` : '押金') : i.desc;
    return c;
  });
}
