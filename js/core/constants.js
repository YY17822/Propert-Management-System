/* =========================================================
   固定設定：版本號、房間清單、選項
   ========================================================= */
// 版本號：每次修改程式就 +1
const APP_VERSION = 120;
// 預設的房間清單：只在建立新資料時用（第 2 階段起房間清單存在 data.rooms，用 roomList() 讀）
const DEFAULT_ROOMS = ['101','102','103','201','202','203','301','302','303','車庫'];
// 選項
const PAY_CYCLE = { month:'月繳', quarter:'季繳', year:'年繳' };
const UTIL_MODE = { monthly:'每月 5 號收款', withRent:'跟房租一起收' };
const CYCLE_MONTHS = { month:1, quarter:3, year:12 };
const PAY_METHODS  = ['轉帳','現金','其他'];
// 全系統的設定（第 4 階段 4d）：不分物件的畫面偏好；其他設定都是「這棟的設定」
const SYSTEM_SETTING_KEYS = ['noteOnlyPinned', 'noteCompact', 'miscCompress', 'expCats', 'lastBackupAt', 'backupRemindDays'];   // expCats：支出大類別（4e 之後）
// 位置的標籤（l＝房間編號，4c 起）：車庫、公共區域依房間種類加圖示
const locLabel = l => isGarage(l) ? '🚗 ' + roomCode(l) : isCommonArea(l) ? '🏢 ' + roomCode(l) : '🚪 ' + roomCode(l);
