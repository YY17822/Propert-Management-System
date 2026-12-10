/* =========================================================
   固定設定：版本號、房間清單、選項
   ========================================================= */
// 版本號：每次修改程式就 +1
const APP_VERSION = 89;
// 房間清單（固定）
const ROOMS = ['101','102','103','201','202','203','301','302','303','車庫'];
// 選項
const PAY_CYCLE = { month:'月繳', quarter:'季繳', year:'年繳' };
const UTIL_MODE = { monthly:'每月 5 號收款', withRent:'跟房租一起收' };
const CYCLE_MONTHS = { month:1, quarter:3, year:12 };
const PAY_METHODS  = ['轉帳','現金','其他'];
const LOCATIONS = [...ROOMS, '公共區域'];
const locLabel = l => l === '車庫' ? '🚗 車庫' : l === '公共區域' ? '🏢 公共區域' : '🚪 ' + l;
