/* =========================================================
   支出（第 2 階段起：維護整修、管銷、帳單合成一張 data.expenses，用 category 分）
     category：maint 維護整修／opex 管銷／bill 帳單（第 3 階段起還有 equipment 設備購置）
   樣板也一樣：data.expenseTemplates（category：maint／opex）
   ========================================================= */
const expensesOf = cat => (data.expenses || []).filter(x => x.category === cat);
const templatesOf = cat => (data.expenseTemplates || []).filter(x => x.category === cat);
