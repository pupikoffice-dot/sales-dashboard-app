/**
 * Data reports map: which ERP report feeds which dashboard data. Information only, kept BY HAND.
 *
 * Derived on 2026-12-01 from the sync code (beta/sync/excel_parser.py: detect_file_type, and sync_to_supabase.py: which table
 * each file kind loads), src/lib/oversiteSourceFiles.ts, src/modules/registry.ts and the database migrations (which tables each
 * page's functions read). When a sync file pattern or a page changes, update this file; the unit test checks that every
 * report named below exists and that every dashboard item has at least one source.
 *
 * `confirm` marks a link that is NOT proven by the code (a best reading): the page shows it as "to confirm".
 */

export const DATA_REPORTS_LAST_CHECKED = '2026-12-01'

export type MapCompany = 'pupik' | 'mt' | 'grow' | 'gold'
export const MAP_COMPANIES: MapCompany[] = ['pupik', 'mt', 'grow', 'gold']

/** Text in both languages. */
export interface Bi { en: string; he: string }

/** One ERP report (or export file family) the sync reads. */
export interface ErpReport {
  /** The report number as the owner knows it; also the key used everywhere below. */
  id: string
  /** File name pattern the sync looks for. */
  file: string
  /** Companies that have this file. */
  companies: MapCompany[]
  /** What the report is, in plain words. */
  name: Bi
  /** The database table it is loaded into. */
  table: string
  /** Set when something about the report itself is not certain. */
  confirm?: Bi
}

/** One link: this dashboard item takes data from this report. */
export interface ItemSource {
  report: string
  /** Only when it differs from the report's own companies. */
  companies?: MapCompany[]
  /** What the report contributes to this item. */
  role: Bi
  /** True when this link is a best reading, not proven by the code. */
  confirm?: boolean
}

export type ItemArea = 'oversight' | 'main' | 'operations' | 'rnd' | 'admin'

export interface DataItem {
  id: string
  area: ItemArea
  name: Bi
  /** Where the user sees it. */
  where: Bi
  sources: ItemSource[]
}

const ALL: MapCompany[] = ['pupik', 'mt', 'grow', 'gold']
const PM: MapCompany[] = ['pupik', 'mt']
const PMG: MapCompany[] = ['pupik', 'mt', 'gold']

export const ERP_REPORTS: ErpReport[] = [
  {
    id: '891', file: 'rep891<company>.xls  (closed years: rep891<company><year>.xls)', companies: ALL,
    name: { en: 'Sales invoice lines (every invoice line, current month, refreshed during the day)', he: 'שורות חשבוניות מכירה (כל שורת חשבונית, החודש הנוכחי, מתעדכן במהלך היום)' },
    table: 'sales_lines (line_source rep891...)',
  },
  {
    id: '894', file: 'rep894<company>.xls', companies: ALL,
    name: { en: 'The same as 891 but for the whole year; fills in older months once a week', he: 'כמו 891 אבל לכל השנה; משלים חודשים קודמים פעם בשבוע' },
    table: 'sales_lines (same as 891)',
  },
  {
    id: '854', file: '854<company>.xls', companies: ALL,
    name: { en: 'Agent month sales (same columns as 891, lines marked "agent month sales")', he: 'מכירות סוכן לחודש (אותן עמודות כמו 891, השורות מסומנות כמכירות סוכן)' },
    table: 'sales_lines (line_source 854)',
    confirm: { en: 'Is this export still produced, and for which companies? The code reads it but no doc says it is current.', he: 'האם הייצוא עדיין רץ ולאילו חברות? הקוד קורא אותו אך אין מסמך שמאשר שהוא עדכני.' },
  },
  {
    id: '887', file: '887<company>.xls', companies: ALL,
    name: { en: 'External sales (same columns as 891, lines marked "external sale")', he: 'מכירות חיצוניות (אותן עמודות כמו 891, השורות מסומנות כמכירה חיצונית)' },
    table: 'sales_lines (line_source 887)',
    confirm: { en: 'Is this export still produced, and for which companies?', he: 'האם הייצוא עדיין רץ ולאילו חברות?' },
  },
  {
    id: '888', file: '888<company>.xls', companies: ALL,
    name: { en: 'Sales between group companies (same columns as 891, marked "intercompany")', he: 'מכירות בין חברות הקבוצה (אותן עמודות כמו 891, מסומן בין-חברתי)' },
    table: 'sales_lines (line_source 888)',
    confirm: { en: 'Is this export still produced, and for which companies?', he: 'האם הייצוא עדיין רץ ולאילו חברות?' },
  },
  {
    id: '855', file: '855PUP.xls / 855MT.xls  (closed years: rep855<company><year>.xls)', companies: PM,
    name: { en: 'Credit notes / returns of the running month (Pupik also has the return reason)', he: 'זיכויים / החזרות של החודש השוטף (בפופיק יש גם סיבת החזרה)' },
    table: 'sales_lines (line_source 855)',
  },
  {
    id: '897', file: 'rep897<company>.xls', companies: PM,
    name: { en: 'The 855 report from 1 January (weekly); fills in earlier months of the year', he: 'דוח 855 מ-1 בינואר (שבועי); משלים חודשים קודמים בשנה' },
    table: 'sales_lines (line_source 855)',
  },
  {
    id: '720', file: '720<company>.xls', companies: ALL,
    name: { en: 'Delivery notes not yet invoiced', he: 'תעודות משלוח שטרם חויבו' },
    table: 'sales_lines (line_source 720-open-delivery)',
  },
  {
    id: '721', file: '721<company>.xls', companies: ALL,
    name: { en: 'Open orders (ordered, not yet delivered)', he: 'הזמנות פתוחות (הוזמנו ועדיין לא סופקו)' },
    table: 'sales_lines (line_source 721-open-order)',
  },
  {
    id: '722', file: '722<company>.xls', companies: ALL,
    name: { en: 'All orders placed (month by month)', he: 'כל ההזמנות שהוזמנו (חודש אחר חודש)' },
    table: 'sales_lines (line_source 722-order)',
  },
  {
    id: '724', file: '724<company>.xls', companies: ALL,
    name: { en: 'The 722 report for the whole year; fills in older months once a week', he: 'דוח 722 לכל השנה; משלים חודשים קודמים פעם בשבוע' },
    table: 'sales_lines (line_source 722-order)',
  },
  {
    id: '893', file: 'rep893<company>.xls', companies: PM,
    name: { en: 'Delivery logistics lines: cartons (ZZ1) and pallets (ZZ2) per delivery', he: 'שורות לוגיסטיקת משלוחים: קרטונים (ZZ1) ומשטחים (ZZ2) לכל משלוח' },
    table: 'ops_delivery_lines',
  },
  {
    id: '895', file: 'rep895<company>.xls', companies: PMG,
    name: { en: 'Purchases of the last two months: imports (document B8) and local purchases (document 76)', he: 'רכש בחודשיים האחרונים: יבוא (מסמך B8) ורכש מקומי (מסמך 76)' },
    table: 'stock_moves',
  },
  {
    id: '896', file: 'rep896<company>.xls  (closed years: rep896<company><year>.xls)', companies: PMG,
    name: { en: 'Purchases of the whole year: imports (B8) and local purchases (76); weekly', he: 'רכש של כל השנה: יבוא (B8) ורכש מקומי (76); שבועי' },
    table: 'stock_moves',
  },
  {
    id: '063', file: 'rep063<company>.xls', companies: PMG,
    name: { en: 'Open orders placed with suppliers (document B2), not yet arrived', he: 'הזמנות פתוחות אצל ספקים (מסמך B2), שטרם הגיעו' },
    table: 'supplier_pipeline (kind B2)',
    confirm: { en: 'Which companies have this file: the test on 2026-11-15 covered pupik and mt (gold had nothing open); grow is not exported.', he: 'לאילו חברות יש את הקובץ: בבדיקה ב-15.11.2026 נבדקו פופיק ו-MT (בגולד לא היה דבר פתוח); גרו לא מיוצא.' },
  },
  {
    id: '064', file: 'rep064<company>.xls', companies: PMG,
    name: { en: 'Supplier invoices on the way (document B6), goods shipped but not yet received', he: 'חשבוניות ספק בדרך (מסמך B6), סחורה שנשלחה וטרם התקבלה' },
    table: 'supplier_pipeline (kind B6)',
  },
  {
    id: '000', file: '000pupik.xls / 000mt.xls', companies: PM,
    name: { en: 'Warehouse (WMS) stock on hand, per item, refreshed every 2 hours', he: 'מלאי מחסן (WMS) לפי פריט, מתעדכן כל שעתיים' },
    table: 'inventory (and the daily copy inventory_daily)',
  },
  {
    id: '902', file: 'stock902gold.xls', companies: ['gold'],
    name: { en: 'Goldbug stock per item (ERP item report)', he: 'מלאי גולדבאג לפי פריט (דוח פריטים של ה-ERP)' },
    table: 'inventory',
  },
  {
    id: '103', file: 'item103<company>.xls', companies: ALL,
    name: { en: 'Item master: SKU, ERP categories, supplier (loaded only after a new export)', he: 'מאסטר פריטים: מק"ט, קטגוריות ERP, ספק (נטען רק אחרי ייצוא חדש)' },
    table: 'item_catalog',
  },
  {
    id: '104', file: 'item104<company>.xls', companies: ALL,
    name: { en: 'The 103 list with category numbers instead of names (needs the 103 file next to it)', he: 'רשימת 103 עם מספרי קטגוריות במקום שמות (דורש את קובץ 103 לידו)' },
    table: 'item_category_codes',
  },
  {
    id: '907', file: 'rep907<company>.xls', companies: ALL,
    name: { en: 'Price list: list price, cost, FOB, barcode, order limit', he: 'מחירון: מחיר מחירון, עלות, FOB, ברקוד, מגבלת כמות' },
    table: 'item_pricing, item_pricing_admin (cost and FOB, restricted)',
    confirm: { en: 'Which companies export 907 (the code reads pupik and mt layouts; grow and gold not confirmed).', he: 'אילו חברות מייצאות 907 (הקוד קורא פריסות של פופיק ו-MT; גרו וגולד לא מאושרים).' },
  },
  {
    id: '101', file: 'acc101<company>.xls', companies: ALL,
    name: { en: 'Client master: client number, name, agent, address', he: 'מאסטר לקוחות: מספר לקוח, שם, סוכן, כתובת' },
    table: 'clients',
  },
  {
    id: '801', file: 'acc801<company>[<year>].xls', companies: ['pupik', 'mt', 'gold'],
    name: { en: 'Expense details of the year (Baloo too, an expenses-only company)', he: 'פירוט הוצאות השנה (גם באלו, חברה שמופיעה רק בהוצאות)' },
    table: 'expense_lines, expense_cards',
  },
  {
    id: '008', file: 'collectyear008<company>.xls', companies: PM,
    name: { en: 'Collections: money received from clients (receipts), by date', he: 'גבייה: כספים שהתקבלו מלקוחות (קבלות), לפי תאריך' },
    table: 'receipt_lines (restricted)',
    confirm: { en: 'Grow had a file but its export stopped (data-health marks it "known broken").', he: 'לגרו היה קובץ אך הייצוא הופסק (ניטור הנתונים מסמן אותו כתקול).' },
  },
  {
    id: '007', file: 'Debt<company>.xls  ->  Debt clients.xlsm', companies: ['pupik', 'mt', 'grow'],
    name: { en: 'Debt aging: open client debt split by age (Friday run; the dashboard reads the Debt clients.xlsm workbook it fills)', he: 'גיול חובות: חוב פתוח של לקוחות לפי גיל (ריצת יום שישי; הדשבורד קורא את חוברת Debt clients.xlsm שהדוח ממלא)' },
    table: 'client_debt_lines, debt_meta',
    confirm: { en: 'The code reads the workbook and the Debt###.xls name; that report 007 produces it comes from the ops notes. Grow: is it still updated?', he: 'הקוד קורא את החוברת ואת השם Debt###.xls; שדוח 007 מייצר אותה מגיע מתיעוד התפעול. גרו: האם עדיין מתעדכן?' },
  },
  {
    id: '624', file: '624<company>... .xls', companies: ALL,
    name: { en: 'Stock received per item and month, in shekels (older history)', he: 'סחורה שנקלטה למלאי לפי פריט וחודש, בשקלים (היסטוריה ישנה)' },
    table: 'item_monthly_stock_in',
    confirm: { en: 'It is loaded, but no dashboard page was found that reads it. Still needed?', he: 'הדוח נטען, אך לא נמצא עמוד בדשבורד שקורא אותו. האם עדיין נחוץ?' },
  },
]

const SALES_ROLE: Bi = { en: 'The invoice lines: quantities, amounts, clients, items, agents', he: 'שורות החשבוניות: כמויות, סכומים, לקוחות, פריטים, סוכנים' }

export const DATA_ITEMS: DataItem[] = [
  // ---- Oversight tiles
  {
    id: 'ov_orders', area: 'oversight',
    name: { en: 'Orders today / Orders MTD', he: 'הזמנות היום / הזמנות מתחילת החודש' },
    where: { en: 'Oversight', he: 'מבט-על' },
    sources: [
      { report: '722', role: { en: 'Every order placed', he: 'כל ההזמנות שהוזמנו' } },
      { report: '724', role: { en: 'Fills in older months from the yearly copy', he: 'משלים חודשים קודמים מהעותק השנתי' } },
    ],
  },
  {
    id: 'ov_open_orders', area: 'oversight',
    name: { en: 'Open orders', he: 'הזמנות פתוחות' },
    where: { en: 'Oversight, Open Orders page', he: 'מבט-על, עמוד הזמנות פתוחות' },
    sources: [
      { report: '721', role: { en: 'Orders not yet delivered', he: 'הזמנות שטרם סופקו' } },
    ],
  },
  {
    id: 'ov_delivery_notes', area: 'oversight',
    name: { en: 'Delivery notes not invoiced', he: 'תעודות משלוח שלא חויבו' },
    where: { en: 'Oversight', he: 'מבט-על' },
    sources: [
      { report: '720', role: { en: 'Delivery notes waiting to be invoiced', he: 'תעודות משלוח שממתינות לחיוב' } },
    ],
  },
  {
    id: 'ov_sales_mtd', area: 'oversight',
    name: { en: 'Sales MTD, top items, suppliers', he: 'מכירות מתחילת החודש, פריטים מובילים, ספקים' },
    where: { en: 'Oversight, Sales page', he: 'מבט-על, עמוד מכירות' },
    sources: [
      { report: '891', role: SALES_ROLE },
      { report: '894', role: { en: 'Older months of the year', he: 'חודשים קודמים בשנה' } },
    ],
  },
  {
    id: 'ov_returns', area: 'oversight',
    name: { en: 'Returns MTD (credit notes)', he: 'החזרות מתחילת החודש (זיכויים)' },
    where: { en: 'Oversight (the Returns page itself is a placeholder)', he: 'מבט-על (עמוד ההחזרות עצמו עדיין ריק)' },
    sources: [
      { report: '855', role: { en: 'Credit notes of the running month; Pupik adds the return reason', he: 'זיכויים של החודש השוטף; בפופיק גם סיבת החזרה' } },
      { report: '897', role: { en: 'Credit notes from 1 January', he: 'זיכויים מ-1 בינואר' } },
    ],
  },
  {
    id: 'ov_debt', area: 'oversight',
    name: { en: 'Open debt', he: 'חוב פתוח' },
    where: { en: 'Oversight (the Debt page itself is a placeholder)', he: 'מבט-על (עמוד החוב עצמו עדיין ריק)' },
    sources: [
      { report: '007', role: { en: 'Debt by age, per client', he: 'חוב לפי גיל, לכל לקוח' } },
      { report: '101', role: { en: 'Client names and agents next to the debt', he: 'שמות לקוחות וסוכנים ליד החוב' }, confirm: true },
    ],
  },
  {
    id: 'ov_receipts', area: 'oversight',
    name: { en: 'Receipts (collections)', he: 'קבלות (גבייה)' },
    where: { en: 'Oversight (only users with the receipts tick)', he: 'מבט-על (רק למשתמשים עם סימון קבלות)' },
    sources: [
      { report: '008', role: { en: 'Money received per client and date', he: 'כסף שהתקבל לפי לקוח ותאריך' } },
    ],
  },
  {
    id: 'ov_stock_alerts', area: 'oversight',
    name: { en: 'Stock alerts', he: 'התראות מלאי' },
    where: { en: 'Oversight (the Stock Alerts page itself is a placeholder)', he: 'מבט-על (עמוד התראות המלאי עצמו עדיין ריק)' },
    sources: [
      { report: '891', role: { en: 'How fast each item sells', he: 'באיזו מהירות כל פריט נמכר' } },
      { report: '000', role: { en: 'Stock on hand to compare with', he: 'מלאי קיים להשוואה' }, companies: PM },
      { report: '902', role: { en: 'Goldbug stock', he: 'מלאי גולדבאג' }, confirm: true },
    ],
  },
  {
    id: 'ov_mtd_ledger', area: 'oversight',
    name: { en: 'Sales MTD client list and invoices', he: 'רשימת לקוחות וחשבוניות מתחילת החודש' },
    where: { en: 'Sales MTD extended report', he: 'דוח מכירות מורחב מתחילת החודש' },
    sources: [
      { report: '891', role: { en: 'This month\'s invoices and lines', he: 'חשבוניות ושורות החודש' } },
      { report: '007', role: { en: 'Open debt shown next to each client', he: 'חוב פתוח ליד כל לקוח' } },
      { report: '008', role: { en: 'Receipts this month per client', he: 'קבלות החודש לכל לקוח' }, companies: PM },
    ],
  },

  // ---- Main pages
  {
    id: 'sales_page', area: 'main',
    name: { en: 'Sales performance', he: 'ביצועי מכירות' },
    where: { en: 'Sales page', he: 'עמוד מכירות' },
    sources: [
      { report: '891', role: SALES_ROLE },
      { report: '894', role: { en: 'Older months of the year', he: 'חודשים קודמים בשנה' } },
      { report: '855', role: { en: 'Credit notes that reduce the sales', he: 'זיכויים שמקטינים את המכירות' }, companies: PM, confirm: true },
      { report: '854', role: { en: 'Lines marked agent month sales', he: 'שורות המסומנות כמכירות סוכן' }, confirm: true },
      { report: '887', role: { en: 'Lines marked external sale', he: 'שורות המסומנות כמכירה חיצונית' }, confirm: true },
      { report: '888', role: { en: 'Lines marked intercompany sale', he: 'שורות המסומנות כמכירה בין-חברתית' }, confirm: true },
    ],
  },
  {
    id: 'orders_mtd_page', area: 'main',
    name: { en: 'Orders MTD', he: 'הזמנות מתחילת החודש' },
    where: { en: 'Orders MTD page', he: 'עמוד הזמנות' },
    sources: [
      { report: '722', role: { en: 'Every order placed', he: 'כל ההזמנות שהוזמנו' } },
      { report: '724', role: { en: 'Older months from the yearly copy', he: 'חודשים קודמים מהעותק השנתי' } },
    ],
  },

  // ---- Operations
  {
    id: 'ops_deliveries', area: 'operations',
    name: { en: 'Deliveries', he: 'משלוחים' },
    where: { en: 'Operations > Deliveries', he: 'תפעול > משלוחים' },
    sources: [
      { report: '893', role: { en: 'Cartons and pallets per delivery, by agent and client', he: 'קרטונים ומשטחים לכל משלוח, לפי סוכן ולקוח' } },
    ],
  },
  {
    id: 'ops_stock', area: 'operations',
    name: { en: 'Stock and Stock by brand', he: 'מלאי ומלאי לפי מותג' },
    where: { en: 'Operations > Stock, Stock by brand', he: 'תפעול > מלאי, מלאי לפי מותג' },
    sources: [
      { report: '000', role: { en: 'Quantity on hand per item', he: 'כמות קיימת לכל פריט' }, companies: PM },
      { report: '902', role: { en: 'Goldbug quantity on hand', he: 'כמות קיימת בגולדבאג' } },
      { report: '907', role: { en: 'Cost and prices to value the stock', he: 'עלות ומחירים להערכת שווי המלאי' } },
    ],
  },
  {
    id: 'ops_stock_history', area: 'operations',
    name: { en: 'Stock history', he: 'היסטוריית מלאי' },
    where: { en: 'Operations > Stock history', he: 'תפעול > היסטוריית מלאי' },
    sources: [
      { report: '000', role: { en: 'Daily real readings (from 13 Oct 2026)', he: 'קריאות יומיות אמיתיות (מ-13.10.2026)' }, companies: PM },
      { report: '895', role: { en: 'Stock in, used to rebuild days before the first reading', he: 'כניסות מלאי, לשחזור ימים לפני הקריאה הראשונה' }, companies: PM },
      { report: '896', role: { en: 'Stock in (yearly), same use', he: 'כניסות מלאי (שנתי), אותו שימוש' }, companies: PM },
      { report: '891', role: { en: 'Stock out: sales lines', he: 'יציאות מלאי: שורות מכירה' }, companies: PM },
      { report: '855', role: { en: 'Returns put back into stock', he: 'החזרות שחוזרות למלאי' }, companies: PM },
      { report: '907', role: { en: 'Item prices for the value column', he: 'מחירי פריט לעמודת השווי' }, companies: PM },
    ],
  },
  {
    id: 'ops_items', area: 'operations',
    name: { en: 'Items index', he: 'אינדקס פריטים' },
    where: { en: 'Operations > Items', he: 'תפעול > פריטים' },
    sources: [
      { report: '103', role: { en: 'Item list, categories, supplier', he: 'רשימת פריטים, קטגוריות, ספק' } },
      { report: '104', role: { en: 'Category numbers', he: 'מספרי קטגוריות' } },
      { report: '907', role: { en: 'Prices and cost (landed cost)', he: 'מחירים ועלות (עלות נחיתה)' } },
      { report: '000', role: { en: 'Which items are in stock', he: 'אילו פריטים במלאי' }, companies: PM },
      { report: '902', role: { en: 'Goldbug stock', he: 'מלאי גולדבאג' } },
    ],
  },

  // ---- R&D
  {
    id: 'rnd_monthly', area: 'rnd',
    name: { en: 'Monthly data', he: 'נתונים חודשיים' },
    where: { en: 'R&D > Monthly data', he: 'מחקר ופיתוח > נתונים חודשיים' },
    sources: [
      { report: '891', role: SALES_ROLE },
      { report: '894', role: { en: 'Older months of the year', he: 'חודשים קודמים בשנה' } },
      { report: '855', role: { en: 'Credit notes', he: 'זיכויים' }, companies: PM, confirm: true },
    ],
  },
  {
    id: 'rnd_yearly', area: 'rnd',
    name: { en: 'Yearly data and Multi-year data', he: 'נתונים שנתיים ורב-שנתיים' },
    where: { en: 'R&D > Yearly data, Multi-year data', he: 'מחקר ופיתוח > נתונים שנתיים, רב-שנתיים' },
    sources: [
      { report: '891', role: { en: 'Net sales per month (closed years come from rep891<company><year>)', he: 'מכירות נטו לחודש (שנים סגורות מ-rep891<company><year>)' } },
      { report: '894', role: { en: 'Older months of the year', he: 'חודשים קודמים בשנה' } },
      { report: '855', role: { en: 'Returns (credit notes) and the return rate', he: 'החזרות (זיכויים) ושיעור ההחזרה' }, companies: PM },
      { report: '008', role: { en: 'Receivables: money received by year', he: 'תקבולים: כסף שהתקבל לפי שנה' }, companies: PM },
      { report: '896', role: { en: 'Imports (B8): pieces and value', he: 'יבוא (B8): יחידות וערך' } },
      { report: '895', role: { en: 'Imports of the last two months', he: 'יבוא בחודשיים האחרונים' } },
      { report: '907', role: { en: 'Cost for gross margin where an item had no import that year', he: 'עלות לרווח גולמי כשלפריט לא היה יבוא באותה שנה' } },
    ],
  },
  {
    id: 'rnd_client_card', area: 'rnd',
    name: { en: 'Client card', he: 'כרטיס לקוח' },
    where: { en: 'R&D > Cards > Client card', he: 'מחקר ופיתוח > כרטיסים > כרטיס לקוח' },
    sources: [
      { report: '891', role: { en: 'What the client bought, by item and month', he: 'מה הלקוח קנה, לפי פריט וחודש' } },
      { report: '894', role: { en: 'Older months', he: 'חודשים קודמים' } },
      { report: '855', role: { en: 'Credit notes and the return reason (Pupik)', he: 'זיכויים וסיבת ההחזרה (פופיק)' }, companies: PM },
      { report: '101', role: { en: 'Client details and agent', he: 'פרטי לקוח וסוכן' } },
      { report: '007', role: { en: 'Open debt in the credit check', he: 'חוב פתוח בבדיקת האשראי' }, confirm: true },
      { report: '000', role: { en: 'Current stock of the items', he: 'מלאי נוכחי של הפריטים' }, companies: PM },
      { report: '907', role: { en: 'Item prices and gross margin', he: 'מחירי פריטים ורווח גולמי' } },
      { report: '896', role: { en: 'Import cost for the margin', he: 'עלות יבוא לרווח הגולמי' } },
    ],
  },
  {
    id: 'rnd_item_card', area: 'rnd',
    name: { en: 'Item card', he: 'כרטיס פריט' },
    where: { en: 'R&D > Cards > Item card', he: 'מחקר ופיתוח > כרטיסים > כרטיס פריט' },
    sources: [
      { report: '891', role: { en: 'Who bought the item, by client and month', he: 'מי קנה את הפריט, לפי לקוח וחודש' } },
      { report: '894', role: { en: 'Older months', he: 'חודשים קודמים' } },
      { report: '855', role: { en: 'Returns of the item', he: 'החזרות של הפריט' }, companies: PM },
      { report: '103', role: { en: 'Item details and category', he: 'פרטי פריט וקטגוריה' } },
      { report: '907', role: { en: 'Prices and item cost (index)', he: 'מחירים ועלות פריט (אינדקס)' } },
      { report: '896', role: { en: 'Past import costs and quantities', he: 'עלויות וכמויות יבוא בעבר' } },
      { report: '895', role: { en: 'Recent imports', he: 'יבוא אחרון' } },
      { report: '000', role: { en: 'Stock on hand and stock history', he: 'מלאי קיים והיסטוריית מלאי' }, companies: PM },
    ],
  },
  {
    id: 'rnd_brand_card', area: 'rnd',
    name: { en: 'Brand card', he: 'כרטיס מותג' },
    where: { en: 'R&D > Cards > Brand card', he: 'מחקר ופיתוח > כרטיסים > כרטיס מותג' },
    sources: [
      { report: '891', role: { en: 'Sales of the brand by item, client and month', he: 'מכירות המותג לפי פריט, לקוח וחודש' } },
      { report: '894', role: { en: 'Older months', he: 'חודשים קודמים' } },
      { report: '907', role: { en: 'Item names and costs', he: 'שמות פריטים ועלויות' } },
      { report: '896', role: { en: 'Import cost for the margin', he: 'עלות יבוא לרווח הגולמי' } },
      { report: '063', role: { en: 'Open supplier orders', he: 'הזמנות ספק פתוחות' } },
      { report: '064', role: { en: 'Supplier invoices on the way', he: 'חשבוניות ספק בדרך' } },
      { report: '000', role: { en: 'Stock on hand', he: 'מלאי קיים' }, companies: PM },
    ],
  },
  {
    id: 'rnd_order_reco', area: 'rnd',
    name: { en: 'Order recommendation', he: 'המלצת הזמנה' },
    where: { en: 'R&D > Import > Order recommendation', he: 'מחקר ופיתוח > יבוא > המלצת הזמנה' },
    sources: [
      { report: '891', role: { en: 'Sales speed over the last 12 months', he: 'קצב מכירות ב-12 החודשים האחרונים' } },
      { report: '894', role: { en: 'Older sales months for the year-on-year trend', he: 'חודשי מכירה קודמים למגמה שנה מול שנה' } },
      { report: '000', role: { en: 'Stock on hand', he: 'מלאי קיים' }, companies: PM },
      { report: '902', role: { en: 'Goldbug stock on hand', he: 'מלאי קיים בגולדבאג' }, confirm: true },
      { report: '063', role: { en: 'Already ordered from suppliers (B2): subtracted from the need', he: 'כבר הוזמן מספקים (B2): מופחת מהצורך' } },
      { report: '064', role: { en: 'Invoiced and on the way (B6): counted as coming stock', he: 'חויב ובדרך (B6): נספר כמלאי שמגיע' } },
      { report: '896', role: { en: 'Last import date and quantity, second sales speed', he: 'תאריך וכמות יבוא אחרון, קצב מכירה שני' } },
      { report: '103', role: { en: 'Item and supplier details', he: 'פרטי פריט וספק' }, confirm: true },
    ],
  },
  {
    id: 'rnd_import_cover', area: 'rnd',
    name: { en: 'Import stock cover', he: 'כיסוי מלאי יבוא' },
    where: { en: 'R&D > Import > Import stock cover', he: 'מחקר ופיתוח > יבוא > כיסוי מלאי יבוא' },
    sources: [
      { report: '000', role: { en: 'Stock on hand', he: 'מלאי קיים' }, companies: PM },
      { report: '891', role: { en: 'Sales speed (months of cover)', he: 'קצב מכירות (חודשי כיסוי)' } },
      { report: '063', role: { en: 'Open supplier orders', he: 'הזמנות ספק פתוחות' } },
      { report: '064', role: { en: 'Supplier invoices on the way', he: 'חשבוניות ספק בדרך' } },
      { report: '896', role: { en: 'Import history', he: 'היסטוריית יבוא' } },
    ],
  },
  {
    id: 'rnd_sales_specifics', area: 'rnd',
    name: { en: 'Sales specifics (deals per range)', he: 'פרטי מכירות (עסקאות לפי טווח)' },
    where: { en: 'R&D > Sales specifics', he: 'מחקר ופיתוח > פרטי מכירות' },
    sources: [
      { report: '891', role: { en: 'The invoices counted in each cell', he: 'החשבוניות הנספרות בכל תא' }, companies: PMG },
      { report: '894', role: { en: 'Older months of the year', he: 'חודשים קודמים בשנה' }, companies: PMG, confirm: true },
    ],
  },
  {
    id: 'rnd_margin', area: 'rnd',
    name: { en: 'Gross margin and margin exceptions', he: 'רווח גולמי וחריגות מרווח' },
    where: { en: 'R&D reports (monthly, yearly, cards) and the margin exceptions report; users with the cost tick', he: 'דוחות מחקר ופיתוח (חודשי, שנתי, כרטיסים) ודוח חריגות מרווח; למשתמשים עם סימון עלות' },
    sources: [
      { report: '891', role: { en: 'Net sales and quantities', he: 'מכירות וכמויות נטו' } },
      { report: '896', role: { en: 'Average import cost per year (B8, 76 documents)', he: 'עלות יבוא ממוצעת לשנה (מסמכי B8, 76)' } },
      { report: '895', role: { en: 'Recent import cost', he: 'עלות יבוא אחרונה' } },
      { report: '907', role: { en: 'Current item cost (used when no import that year) and the cost-mismatch check', he: 'עלות פריט נוכחית (כשאין יבוא באותה שנה) ובדיקת פער עלויות' } },
      { report: '103', role: { en: 'Item category for the exceptions list', he: 'קטגוריית פריט לרשימת החריגות' }, confirm: true },
    ],
  },

  // ---- Expenses (super admin)
  {
    id: 'expenses', area: 'rnd',
    name: { en: 'Expenses (group, company, cards)', he: 'הוצאות (קבוצה, חברה, כרטיסים)' },
    where: { en: 'R&D > Expenses (super admin only)', he: 'מחקר ופיתוח > הוצאות (מנהל על בלבד)' },
    sources: [
      { report: '801', role: { en: 'Every expense and revenue card line of the year', he: 'כל שורות כרטיסי ההוצאות וההכנסות של השנה' } },
    ],
  },
]

/** All the data items fed by one report, with the link itself (the reverse map). */
export function itemsForReport(reportId: string): Array<{ item: DataItem; source: ItemSource }> {
  const out: Array<{ item: DataItem; source: ItemSource }> = []
  for (const item of DATA_ITEMS) {
    for (const source of item.sources) {
      if (source.report === reportId) out.push({ item, source })
    }
  }
  return out
}

/** The companies a link applies to: its own list, else the report's. */
export function sourceCompanies(source: ItemSource): MapCompany[] {
  if (source.companies) return source.companies
  return ERP_REPORTS.find(r => r.id === source.report)?.companies ?? []
}

/** Every "to confirm" point: report-level notes and unproven links. */
export function confirmList(): Array<{ ref: string; en: string; he: string }> {
  const out: Array<{ ref: string; en: string; he: string }> = []
  for (const r of ERP_REPORTS) {
    if (r.confirm) out.push({ ref: `Report ${r.id}`, ...r.confirm })
  }
  for (const item of DATA_ITEMS) {
    for (const s of item.sources) {
      if (s.confirm) {
        out.push({
          ref: `${item.name.en} / ${s.report}`,
          en: 'Is this report really used here?',
          he: 'האם הדוח הזה באמת משמש כאן?',
        })
      }
    }
  }
  return out
}
