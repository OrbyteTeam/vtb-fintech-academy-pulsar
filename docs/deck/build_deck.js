const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const SKILL = "/Users/e.aleksanian/Library/Application Support/Claude/local-agent-mode-sessions/skills-plugin/b3217a5c-b62f-45e4-9d8a-1676be287ff3/d2531fad-d8af-4a51-8f09-90165c3cc5db/skills/pptx";
const { applyTheme } = require(SKILL + "/scripts/apply_theme.js");

const ROOT = "/Users/e.aleksanian/Desktop/Hackatons/ВТБ2026";
const OUT = process.argv[2] || path.join(ROOT, "docs/deck/Pulsar_115-Navigator_zayavka.pptx");

// palette: one accent (dark blue) + neutrals
const NAVY = "0F2D6B";
const NAVY2 = "1E3F80"; // slightly lighter navy, only on dark title slide
const TINT = "EDF2F9";
const TINT2 = "DCE5F2";
const INK = "1B2430";
const MUTED = "5A6474";
const LINE = "C9D3E2";
const WHITE = "FFFFFF";
const ICE = "C9D8F0";
const FONT = "Arial";

const THEME = {
  name: "Pulsar 115",
  headFontFace: FONT,
  bodyFontFace: FONT,
  colors: {
    dk1: INK, lt1: WHITE, dk2: NAVY, lt2: TINT,
    accent1: NAVY, accent2: MUTED, accent3: LINE, accent4: NAVY2, accent5: "8A94A6", accent6: TINT2,
    hlink: NAVY, folHlink: MUTED,
  },
};

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5
pres.theme = { headFontFace: FONT, bodyFontFace: FONT };
pres.author = "Команда Pulsar";
pres.company = "Pulsar";
pres.title = "115-Навигатор — заявка Pulsar";

const W = 13.333, MX = 0.6, CW = W - 2 * MX; // content width 12.133

pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: WHITE },
  objects: [],
  placeholders: [],
  slideNumber: { x: 12.25, y: 7.05, w: 0.5, h: 0.3, fontFace: FONT, fontSize: 10, color: MUTED, align: "right" },
});
pres.defineSlideMaster({ title: "COVER", background: { color: NAVY }, objects: [] });

// ---------- helpers ----------
function T(slide, text, o) {
  slide.addText(text, Object.assign({ isTextBox: true, fontFace: FONT, color: INK, fontSize: 14, margin: 0, valign: "top" }, o));
}
function box(slide, x, y, w, h, fill, o = {}) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, Object.assign({ x, y, w, h, fill: { color: fill }, line: { color: fill, width: 0 }, rectRadius: 0.08 }, o));
}
function title(slide, text) {
  T(slide, text, { x: MX, y: 0.42, w: CW, h: 0.85, fontSize: 28, bold: true, color: NAVY, valign: "middle", objectName: "Title" });
}
function foot(slide, runs) {
  // runs: array of strings; numbered automatically if they start with a digit token
  T(slide, runs.join("   ·   "), { x: MX, y: 6.55, w: 11.5, h: 0.75, fontSize: 10, color: MUTED, valign: "bottom", objectName: "Sources" });
}
function sup(n) { return { text: String(n), options: { superscript: true } }; }
function arrow(slide, x, y, w) {
  slide.addShape(pres.shapes.LINE, { x, y, w, h: 0, line: { color: NAVY, width: 1.5, endArrowType: "triangle" } });
}

// ---------- 1. Cover ----------
{
  const s = pres.addSlide({ masterName: "COVER" });
  T(s, "115", { x: 7.6, y: 0.9, w: 5.4, h: 3.6, fontSize: 210, bold: true, color: NAVY2, align: "right", valign: "middle", objectName: "BigMark" });
  T(s, "Командная заявка · Академия Финтеха 2026", { x: MX, y: 0.6, w: 8, h: 0.4, fontSize: 14, color: ICE });
  T(s, "115-Навигатор", { x: MX, y: 2.2, w: 9.5, h: 1.1, fontSize: 54, bold: true, color: WHITE, valign: "middle", objectName: "Title" });
  T(s, [{ text: "Понятный путь клиента при ограничениях", options: { breakLine: true } }, { text: "по 115-ФЗ/161-ФЗ — для ИП и для банка" }],
    { x: MX, y: 3.4, w: 7.4, h: 1.0, fontSize: 22, color: ICE, valign: "top" });
  s.addShape(pres.shapes.LINE, { x: MX, y: 5.25, w: CW, h: 0, line: { color: NAVY2, width: 1 } });
  T(s, "Команда Pulsar · ВМК МГУ", { x: MX, y: 5.5, w: 7, h: 0.45, fontSize: 20, bold: true, color: WHITE });
  T(s, "Е. Алексанян (капитан), А. Качалкина, П. Колесников", { x: MX, y: 6.0, w: 7, h: 0.4, fontSize: 16, color: ICE });
  T(s, [
    { text: "Трек «Финтех без границ»", options: { bold: true, color: WHITE, breakLine: true } },
    { text: "ВТБ × Финансовый университет", options: { color: ICE } },
  ], { x: 7.9, y: 5.5, w: 4.83, h: 0.9, fontSize: 16, align: "right" });
}

// ---------- 2. Problem ----------
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  title(s, "Блокировки — самая быстрорастущая тема жалоб в ЦБ");
  const cards = [
    { big: "×2,25", bigSize: 40, txt: ["жалоб на антифрод-меры банков: 40,5 тыс. в 2025 году против 18 тыс. в 2024", 1] },
    { big: "+45,2 %", bigSize: 40, txt: ["жалоб на отказы в операциях и приостановку ДБО: I кв. 2026 к I кв. 2025", 2] },
    { big: "«Перегнули палку»", bigSize: 24, txt: ["Э. Набиуллина о борьбе с мошенничеством и блокировках, 18.11.2025", 3] },
  ];
  const cw = (CW - 2 * 0.3) / 3;
  cards.forEach((c, i) => {
    const x = MX + i * (cw + 0.3), y = 1.45;
    box(s, x, y, cw, 1.8, TINT, { objectName: "StatCard" + (i + 1) });
    T(s, c.big, { x: x + 0.22, y: y + 0.15, w: cw - 0.44, h: 0.7, fontSize: c.bigSize, bold: true, color: NAVY, valign: "middle" });
    T(s, [{ text: c.txt[0] }, sup(c.txt[1])], { x: x + 0.22, y: y + 0.95, w: cw - 0.44, h: 0.8, fontSize: 14, color: INK });
  });
  // own corpus band
  const by = 3.45, bh = 1.6;
  box(s, MX, by, CW, bh, NAVY, { objectName: "CorpusBand" });
  T(s, [
    { text: "Наш корпус: 45 реальных уведомлений банков", options: { bold: true, breakLine: true } },
    { text: "публичные отзывы, предварительно", options: { color: ICE } }, { text: "4", options: { superscript: true, color: ICE } },
  ], { x: MX + 0.25, y: by + 0.2, w: 3.0, h: bh - 0.4, fontSize: 14, color: WHITE, valign: "middle" });
  const st = [["16 %", "указана норма закона"], ["22 %", "указан срок"], ["36 %", "сказано, что делать для снятия"], ["2 %", "порядок обжалования вне банка"], ["0", "упоминаний МВК"]];
  const sx0 = MX + 3.45, sw = (CW - 3.45 - 0.2) / 5;
  st.forEach((v, i) => {
    const x = sx0 + i * sw;
    if (i > 0) s.addShape(pres.shapes.LINE, { x: x - 0.05, y: by + 0.3, w: 0, h: bh - 0.6, line: { color: NAVY2, width: 1 } });
    T(s, v[0], { x: x + 0.08, y: by + 0.2, w: sw - 0.2, h: 0.6, fontSize: 30, bold: true, color: WHITE });
    T(s, v[1], { x: x + 0.08, y: by + 0.82, w: sw - 0.2, h: 0.65, fontSize: 14, color: ICE });
  });
  // quote + regulator
  const qy = 5.3;
  T(s, [
    { text: "«Не были предоставлены конкретные причины блокировки, указан лишь формальный 115-ФЗ»", options: { italic: true, breakLine: true } },
    { text: "Отзыв клиента ВТБ", options: { color: MUTED, fontSize: 14 } }, sup(5),
  ], { x: MX, y: qy, w: 6.2, h: 1.1, fontSize: 16, color: INK });
  const rx = 7.2, rw = W - MX - rx;
  T(s, [
    { text: "ЦБ: ", options: { bold: true, color: NAVY } },
    { text: "банки «зачастую не объясняли клиентам, в чём причина ограничений, и что делать, чтобы их снять»" }, sup(1),
    { text: ". Ответ — письма ИН-01-59/98 и ИН-03-59/11" }, sup(6),
  ], { x: rx, y: qy, w: rw, h: 1.1, fontSize: 14, color: INK });
  foot(s, [
    "1 ЦБ, пресс-релиз 06.02.2026, cbr.ru/press/event/?id=28287",
    "2 ЦБ, cbr.ru/press/event/?id=28531",
    "3 Новая газета Европа, 18.11.2025 (пересказ)",
    "4 research/corpus-requests.md, N=45, 10+ банков, 10.10.2026; «что делать» — из 39 применимых текстов; выборка смещена к конфликтным случаям",
    "5 ru.myfin.by, отзыв о ВТБ",
    "6 kontur.ru/articles/4681 (пересказ ИН-01-59/98); rulaws.ru (текст ИН-03-59/11)",
  ]);
}

// ---------- 3. Audience & market ----------
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  title(s, "Аудитория: ИП и микробизнес под ограничениями банка");
  // left: market stats
  const lx = MX, lw = 6.3;
  T(s, "Рынок", { x: lx, y: 1.45, w: lw, h: 0.35, fontSize: 16, bold: true, color: NAVY });
  const st = [["4,84 млн", "ИП", 1], ["6,6 млн", "субъектов МСП", 2], [">15 млн", "самозанятых (вторичная ЦА)", 3]];
  const sw = (lw - 2 * 0.2) / 3;
  st.forEach((v, i) => {
    const x = lx + i * (sw + 0.2);
    box(s, x, 1.9, sw, 1.2, TINT);
    T(s, v[0], { x: x + 0.15, y: 1.98, w: sw - 0.3, h: 0.5, fontSize: 24, bold: true, color: NAVY });
    T(s, [{ text: v[1] }, sup(v[2])], { x: x + 0.15, y: 2.5, w: sw - 0.3, h: 0.55, fontSize: 14 });
  });
  // funnel
  T(s, "Сколько сталкиваются с ограничениями", { x: lx, y: 3.35, w: lw, h: 0.35, fontSize: 16, bold: true, color: NAVY });
  const fun = [
    [lw, "~7 млн юрлиц и ИП оценивает платформа ЦБ «Знай своего клиента»", 4, TINT2, INK],
    [lw * 0.82, "≈189 тыс. с «жёлтым» или «красным» риском (2,7 %, оценка)", null, TINT2, INK],
    [lw * 0.64, "ВТБ: >1 млн клиентов СМБ", 5, NAVY, WHITE],
  ];
  fun.forEach((f, i) => {
    const y = 3.8 + i * 0.62;
    box(s, lx, y, f[0], 0.52, f[3]);
    const runs = [{ text: f[1] }];
    if (f[2]) runs.push(sup(f[2]));
    T(s, runs, { x: lx + 0.15, y, w: f[0] - 0.3, h: 0.52, fontSize: 14, color: f[4], valign: "middle" });
  });
  T(s, [
    { text: "15 / 27 / 50 тыс.", options: { bold: true, color: NAVY } },
    { text: " клиентов ВТБ в год получают запрос или ограничение (оценка: 1,5 / 2,7 / 5 % базы)" },
  ], { x: lx, y: 5.72, w: lw, h: 0.6, fontSize: 14 });

  // right: who needs / who pays
  const rx = 7.3, rw = W - MX - rx;
  T(s, "Кому нужно и кто платит", { x: rx, y: 1.45, w: rw, h: 0.35, fontSize: 16, bold: true, color: NAVY });
  const rows = [
    ["Клиент", "ИП, микробизнес, бухгалтер", "Понять запрос, собрать пакет с первого раза, не пропустить срок. Бесплатно в Бизнес Платформе"],
    ["Банк платит", "Продукт МСБ, Бизнес Платформа", "Меньше обращений в КЦ и жалоб в ЦБ, письма ЦБ исполнены, клиенты МСБ остаются"],
    ["Комплаенс", "ПОД/ФТ, сотрудники КЦ и отделений", "Пакет разложен по пунктам запроса, уведомления проверены стражем"],
  ];
  rows.forEach((r, i) => {
    const y = 1.9 + i * 1.47;
    box(s, rx, y, rw, 1.37, WHITE, { line: { color: LINE, width: 1 } });
    T(s, r[0], { x: rx + 0.2, y: y + 0.15, w: 1.35, h: 0.4, fontSize: 14, bold: true, color: NAVY });
    T(s, [
      { text: r[1], options: { bold: true, breakLine: true } },
      { text: r[2], options: { color: MUTED } },
    ], { x: rx + 1.6, y: y + 0.12, w: rw - 1.75, h: 1.15, fontSize: 14, paraSpaceAfter: 2 });
  });
  T(s, "Внешний канал для бухгалтеров и клиентов других банков — подписка, гипотеза",
    { x: rx, y: 6.33, w: rw, h: 0.3, fontSize: 12, italic: true, color: MUTED });
  foot(s, [
    "1 ФНС через Точку, апрель 2026, allo.tochka.com/news/chislo-ip-26",
    "2 buh.ru, реестр МСП на 10.07.2026",
    "3 retail.ru",
    "4 ЦБ, данные ЗСК на 02.03.2023, cbr.ru/press/event/?id=14591",
    "5 ДП, 23.01.2023 (свежее число не найдено)",
    "Оценки — расчёт команды по долям риска ЗСК; годовой поток проверяем интервью и пилотом",
  ]);
}

// ---------- 4. Solution ----------
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  title(s, "Решение: от непонятного запроса к полному пакету");
  // legend
  const lg = [["LLM", NAVY, WHITE], ["Правила и шаблоны", TINT2, NAVY]];
  let lgx = 9.0;
  lg.forEach((l) => {
    box(s, lgx, 1.48, l[0] === "LLM" ? 0.75 : 2.1, 0.32, l[1], { rectRadius: 0.16 });
    T(s, l[0], { x: lgx, y: 1.48, w: l[0] === "LLM" ? 0.75 : 2.1, h: 0.32, fontSize: 12, bold: true, color: l[2], align: "center", valign: "middle" });
    lgx += (l[0] === "LLM" ? 0.75 : 2.1) + 0.2;
  });
  T(s, "Клиент · работает с запросом любого банка", { x: MX, y: 1.45, w: 7, h: 0.38, fontSize: 16, bold: true, color: NAVY });
  const steps = [
    ["Запрос", "PDF, скриншот или текст любого банка", "OCR", "R"],
    ["Карточка", "вид меры, норма, документы, срок; у поля — цитата", "LLM", "L"],
    ["Чек-лист", "только из пунктов запроса и норм ЦБ", "Правила", "R"],
    ["Пакет", "сверка: договор → счёт → акт → платёж, опись", "LLM + правила", "L"],
    ["Трекер 5/7/20", "рабочих дней по ст. 7 115-ФЗ, напоминания", "Правила", "R"],
    ["МВК", "заявление по шаблону ЦБ, если банк отказал", "Шаблон", "R"],
  ];
  const ag = 0.3, bw = (CW - 5 * ag) / 6, by = 1.98, bh = 1.85;
  steps.forEach((st, i) => {
    const x = MX + i * (bw + ag);
    box(s, x, by, bw, bh, TINT, { objectName: "Step" + (i + 1) });
    T(s, st[0], { x: x + 0.12, y: by + 0.12, w: bw - 0.24, h: 0.38, fontSize: 15, bold: true, color: NAVY });
    T(s, st[1], { x: x + 0.12, y: by + 0.52, w: bw - 0.24, h: bh - 0.6, fontSize: 14, color: INK });
    const llm = st[3] === "L";
    box(s, x + 0.12, by + bh + 0.1, bw - 0.24, 0.32, llm ? NAVY : TINT2, { rectRadius: 0.16 });
    T(s, st[2], { x: x + 0.12, y: by + bh + 0.1, w: bw - 0.24, h: 0.32, fontSize: 12, bold: true, color: llm ? WHITE : NAVY, align: "center", valign: "middle" });
    if (i < 5) arrow(s, x + bw + 0.04, by + bh / 2, ag - 0.08);
  });
  // bank side
  const y2 = 4.52;
  T(s, "Банк · пилот в Бизнес Платформе ВТБ", { x: MX, y: y2, w: 7, h: 0.38, fontSize: 16, bold: true, color: NAVY });
  const bank = [
    ["Приёмка пакета", "Пакет приходит в систему кейсов комплаенса уже разложенным по пунктам запроса (в MVP — мок API). Решение принимает сотрудник"],
    ["Страж уведомлений", "Проверяет каждое сообщение об ограничении: обязательные элементы писем ЦБ ИН-01-59/98 и ИН-03-59/11, запрещённое ст. 4 и п. 6 ст. 7 115-ФЗ"],
    ["Граница LLM", "Только извлекает, классифицирует и перефразирует утверждённый текст. Пояснений за клиента не пишет. Отправку подтверждает человек"],
  ];
  const cw3 = (CW - 2 * 0.3) / 3;
  bank.forEach((b, i) => {
    const x = MX + i * (cw3 + 0.3);
    const last = i === 2;
    box(s, x, y2 + 0.46, cw3, 1.55, last ? NAVY : WHITE, last ? {} : { line: { color: LINE, width: 1 } });
    T(s, [
      { text: b[0], options: { bold: true, color: last ? WHITE : NAVY, fontSize: 15, breakLine: true } },
      { text: b[1], options: { color: last ? WHITE : INK } },
    ], { x: x + 0.18, y: y2 + 0.6, w: cw3 - 0.36, h: 1.4, fontSize: 14, paraSpaceAfter: 4 });
  });
  foot(s, [
    "Сроки 5/7/20 раб. дней: пп. 13.1-1, 13.4, 13.5–13.6 ст. 7 115-ФЗ (consultant.ru)",
    "ИН-01-59/98 от 26.08.2025 (пересказ: kontur.ru/articles/4681); ИН-03-59/11 от 24.03.2026 (rulaws.ru)",
    "Шаблон заявления в МВК и рекомендации для бизнеса: cbr.ru/protection_rights/recomendation",
  ]);
}

// ---------- 5. Uniqueness ----------
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  title(s, "Уникальность: ВТБ догоняет Сбер и Точку и обгоняет всех");
  const Y = "✓", P = "частично", N = "—";
  const cols = ["Сбер", "Точка", "Модульбанк", "Юристы", "ВТБ", "115-Навигатор"];
  const rows = [
    ["Разбор запроса любого банка", P, N, N, Y, N, Y],
    ["Чек-лист документов", Y, P, P, Y, N, Y],
    ["Проверка полноты пакета", Y, P, P, Y, N, Y],
    ["Трекер сроков 5/7/20", P, N, N, P, N, Y],
    ["Автозаявление в МВК", N, N, N, Y, N, Y],
    ["Приёмка пакета банком", Y, Y, N, N, N, Y],
    ["Страж уведомлений", N, N, N, N, N, Y],
  ];
  const fw = 2.95, colw = (CW - fw - 1.85) / 5;
  const hdrOpts = (i) => ({ bold: true, color: i === 6 ? WHITE : NAVY, fill: { color: i === 6 ? NAVY : WHITE }, align: i === 0 ? "left" : "center", fontSize: 14, valign: "middle" });
  const tbl = [[{ text: "Функция", options: hdrOpts(0) }].concat(cols.map((c, i) => ({ text: c, options: hdrOpts(i + 1) })))];
  rows.forEach((r) => {
    const row = [{ text: r[0], options: { align: "left", fontSize: 14, color: INK, valign: "middle" } }];
    for (let i = 1; i <= 6; i++) {
      const v = r[i];
      const hl = i === 6;
      const o = { align: "center", valign: "middle", fill: { color: hl ? TINT : WHITE } };
      if (v === Y) Object.assign(o, { fontSize: 18, bold: true, color: NAVY });
      else if (v === P) Object.assign(o, { fontSize: 13, color: MUTED });
      else Object.assign(o, { fontSize: 14, color: "9AA3B2" });
      row.push({ text: v, options: o });
    }
    tbl.push(row);
  });
  s.addTable(tbl, {
    x: MX, y: 1.4, w: CW, colW: [fw].concat(Array(5).fill(colw), [1.85]), rowH: 0.4,
    fontFace: FONT, margin: [0, 0.05, 0, 0.12],
    border: { type: "solid", pt: 0.75, color: LINE },
  });
  const py = 4.8, pw = (CW - 0.3) / 2;
  box(s, MX, py, pw, 1.55, TINT);
  T(s, [
    { text: "Догоняет", options: { bold: true, color: NAVY, fontSize: 16, breakLine: true } },
    { text: "У Сбера и Точки клиентский путь по запросу документов уже есть. У ВТБ публичного сервиса не найдено: «Светофор» проверяет только контрагента" },
  ], { x: MX + 0.22, y: py + 0.15, w: pw - 0.44, h: 1.3, fontSize: 14, paraSpaceAfter: 4 });
  box(s, MX + pw + 0.3, py, pw, 1.55, NAVY);
  T(s, [
    { text: "Обгоняет", options: { bold: true, fontSize: 16, breakLine: true } },
    { text: "1) работает с запросом любого банка; 2) законные сроки и заявление в МВК в одном сценарии; 3) страж уведомлений под письма ЦБ 2025–2026 — публичного аналога нет ни у кого" },
  ], { x: MX + pw + 0.52, y: py + 0.15, w: pw - 0.44, h: 1.3, fontSize: 14, color: WHITE, paraSpaceAfter: 4 });
  foot(s, [
    "✓ — подтверждено публично; «частично» — близкая функция; «—» — публично не найдено (проверено 10.10.2026, внутри банка может быть). 115-Навигатор — целевой состав MVP к 08.12",
    "Источники: sberbank.ru, tochka.com/compliance-assistant, comnews.ru (Модульбанк, 30.05.2023), sostav.ru (юрфирмы), vtb.ru («Светофор»)",
  ]);
}

// ---------- 6. Effect & metrics ----------
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  title(s, "Эффект: главная метрика — полный пакет с первого раза");
  // metric tree
  const tx = MX, tw = 5.3;
  box(s, tx, 1.45, tw, 0.95, NAVY);
  T(s, [
    { text: "Северная звезда", options: { fontSize: 12, color: ICE, breakLine: true } },
    { text: "Доля клиентов, сдавших полный пакет с первого раза", options: { fontSize: 15, bold: true, color: WHITE } },
  ], { x: tx + 0.2, y: 1.52, w: tw - 0.4, h: 0.82, valign: "middle" });
  const br = [
    ["Клиент", "время на пакет; дни ожидания; понимание запроса"],
    ["Банк", "обращения в КЦ; жалобы в ЦБ; уведомления по письмам ЦБ"],
    ["Комплаенс", "время на пакет; повторные циклы; 0 пропусков запрещённого"],
  ];
  const bgap = 0.2, bw = (tw - 2 * bgap) / 3, byy = 2.85;
  s.addShape(pres.shapes.LINE, { x: tx + tw / 2, y: 2.4, w: 0, h: 0.22, line: { color: NAVY, width: 1.25 } });
  s.addShape(pres.shapes.LINE, { x: tx + bw / 2, y: 2.62, w: tw - bw, h: 0, line: { color: NAVY, width: 1.25 } });
  br.forEach((b, i) => {
    const x = tx + i * (bw + bgap);
    s.addShape(pres.shapes.LINE, { x: x + bw / 2, y: 2.62, w: 0, h: 0.23, line: { color: NAVY, width: 1.25 } });
    box(s, x, byy, bw, 2.1, TINT);
    T(s, [
      { text: b[0], options: { bold: true, color: NAVY, fontSize: 15, breakLine: true } },
      { text: b[1], options: { fontSize: 14 } },
    ], { x: x + 0.14, y: byy + 0.12, w: bw - 0.28, h: 1.9, paraSpaceAfter: 4 });
  });
  // scenarios table
  const sx = 6.2, sw = W - MX - sx;
  const H = (t, i) => ({ text: t, options: { bold: true, color: WHITE, fill: { color: NAVY }, align: i ? "center" : "left" } });
  const R = (a, b, c, d, bold) => [a, b, c, d].map((t, i) => ({ text: t, options: { align: i ? "center" : "left", bold: !!bold && i > 0, color: bold && i ? NAVY : INK } }));
  s.addTable([
    [H("Сценарий, в год", 0), H("Конс.", 1), H("Баз.", 2), H("Опт.", 3)],
    R("Клиенты ВТБ с запросом", "15 тыс.", "27 тыс.", "50 тыс."),
    R("Пользуются сервисом", "1,5 тыс.", "6,75 тыс.", "20 тыс."),
    R("Избежано повторных циклов", "68", "675", "3 500"),
    R("Экономия банка, ₽", "0,31 млн", "3,86 млн", "22,8 млн", true),
    R("Сэкономлено часов клиентов", "3 тыс.", "20 тыс.", "80 тыс."),
  ], { x: sx, y: 1.45, w: sw, colW: [sw - 3 * 1.11, 1.11, 1.11, 1.11], rowH: 0.4, fontFace: FONT, fontSize: 14, margin: [0, 0.1, 0, 0.12], valign: "middle", border: { type: "solid", pt: 0.75, color: LINE } });
  T(s, [
    { text: "Допущения: ", options: { bold: true } },
    { text: "доля с запросом 1,5 / 2,7 / 5 % (ЗСК ЦБ; 5 % — оценка); пользуются 10 / 25 / 40 %; повторный запрос 30 / 40 / 50 %, снижение 15 / 25 / 35 % (ориентир Klarna); час сотрудника 1 420 ₽. Кроме базы и долей ЗСК — оценки команды" },
  ], { x: sx, y: 4.0, w: sw, h: 1.05, fontSize: 14, color: MUTED });
  // pilot metrics
  const py = 5.22;
  T(s, "Метрики пилота (цели — оценка, уточняем с ВТБ)", { x: MX, y: py, w: 8, h: 0.33, fontSize: 14, bold: true, color: NAVY });
  const pm = ["+10 п.п. пакетов без повторного запроса", "−15 % обращений в КЦ, без роста", "0 пропусков запрещённого", "Точность извлечения ≥90 %", "CSAT клиента ≥4 из 5"];
  const pg = 0.2, pw = (CW - 4 * pg) / 5;
  pm.forEach((m, i) => {
    const x = MX + i * (pw + pg);
    box(s, x, py + 0.4, pw, 0.8, WHITE, { line: { color: NAVY, width: 1 } });
    T(s, m, { x: x + 0.12, y: py + 0.4, w: pw - 0.24, h: 0.8, fontSize: 14, color: INK, valign: "middle" });
  });
  foot(s, [
    "База >1 млн клиентов СМБ ВТБ: ДП, 23.01.2023",
    "Доли ЗСК: cbr.ru/press/event/?id=14591",
    "Час сотрудника: 180 тыс. ₽ (Коммерсантъ, 27.04.2026) × 1,302 / 165 ч",
    "Klarna −25 % повторных обращений: Benzinga, самоотчёт компании",
    "Затраты и окупаемость — финмодель спринта 2",
  ]);
}

// ---------- 7. Prototype & plan ----------
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  title(s, "Стадия: прототип на синтетике, MVP — к 8 декабря");
  const SH = "/private/tmp/claude-502/-Users-e-aleksanian-Desktop-Hackatons----2026/226265b9-a19d-4f7d-ac3b-c78bf571ca14/scratchpad/shots/";
  const shots = [[SH + "01.png", "Карточка запроса"], [SH + "04.png", "Страж уведомлений"]];
  const gw = 3.6, gh = gw * 795 / 1100, sy = 1.45;
  shots.forEach((p, i) => {
    const x = MX + i * (gw + 0.2);
    s.addImage({ path: p[0], x, y: sy, w: gw, h: gh, objectName: "Screenshot" + (i + 1) });
    s.addShape(pres.shapes.RECTANGLE, { x, y: sy, w: gw, h: gh, fill: { color: WHITE, transparency: 100 }, line: { color: LINE, width: 1 } });
  });
  T(s, "Прототип, синтетические данные: карточка запроса и страж уведомлений", { x: MX, y: sy + gh + 0.08, w: 2 * gw + 0.2, h: 0.3, fontSize: 12, italic: true, color: MUTED });
  // stage
  const hx = MX + 2 * gw + 0.2 + 0.35, hw = W - MX - hx;
  box(s, hx, sy, hw, 2.95, TINT);
  T(s, [
    { text: "Честно о стадии", options: { bold: true, color: NAVY, fontSize: 15, breakLine: true } },
    { text: "Есть: исследование ниши; разбор идеи жюри и красной командой; кликабельный прототип на синтетике; корпус из 45 реальных текстов уведомлений банков размечен по чек-листу писем ЦБ.", options: { breakLine: true } },
    { text: "Ещё нет: парсера на реальных данных, интервью, контакта с комплаенсом ВТБ", options: { color: MUTED } },
  ], { x: hx + 0.2, y: sy + 0.15, w: hw - 0.4, h: 2.5, fontSize: 14, paraSpaceAfter: 5 });
  // bottom row: 3 sprints + stack + regulation
  const ry = 4.55, rh = 1.8, g = 0.18, cw = (CW - 4 * g) / 5;
  const cols = [
    ["Спринт 1 · до 01.11", "Корпус ≥30 запросов; парсер с цитатами; чек-лист, трекер; 10 интервью", 1],
    ["Спринт 2 · до 29.11", "Проверка пакета; страж и red-team; аудит 200 уведомлений; МВК; финмодель", 0],
    ["Спринт 3 · до 08.12", "Пилот в Бизнес Платформе на моках API; план масштаба; питч", 0],
    ["Стек on-prem", "Docling (MIT); T-pro-it-2.0 (Apache-2.0), GigaChat-20B (MIT); FastAPI", 2],
    ["Регуляторика", "152-ФЗ: ПДн в контуре, маскирование; ст. 4 115-ФЗ: белый список; решает человек", 2],
  ];
  cols.forEach((c, i) => {
    const x = MX + i * (cw + g);
    const hdr = c[2] === 1 ? NAVY : c[2] === 0 ? TINT2 : WHITE;
    if (c[2] === 2) box(s, x, ry, cw, rh, WHITE, { line: { color: LINE, width: 1 } });
    else { box(s, x, ry, cw, 0.42, hdr); box(s, x, ry + 0.47, cw, rh - 0.47, TINT); }
    T(s, c[0], { x: x + 0.12, y: ry, w: cw - 0.24, h: 0.42, fontSize: 13, bold: true, color: c[2] === 1 ? WHITE : NAVY, valign: "middle" });
    T(s, c[1], { x: x + 0.12, y: ry + 0.55, w: cw - 0.24, h: rh - 0.62, fontSize: 13 });
  });
  foot(s, [
    "Сроки спринтов: fintechacademy.ru/task-1",
    "Лицензии: карточки моделей на huggingface.co, github.com/docling-project/docling",
    "Human-in-the-loop — по 3-МР ЦБ (cbr.ru/press/event/?id=32627)",
    "Корпус: research/corpus-requests.md; объёмы в спринтах — план, не результат",
  ]);
}

// ---------- 8. Pilot & team ----------
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  title(s, "Пилот в ВТБ и команда");
  const lx = MX, lw = 7.45;
  T(s, [
    { text: "Владелец: ", options: { bold: true, color: NAVY } },
    { text: "продукт Бизнес Платформы ВТБ (МСБ). ", options: {} },
    { text: "Соавтор словаря формулировок: ", options: { bold: true, color: NAVY } },
    { text: "комплаенс ПОД/ФТ. Участники: КЦ МСБ, ИБ" },
  ], { x: lx, y: 1.45, w: lw, h: 0.65, fontSize: 14 });
  const stg = [["Согласование", "2–4 нед."], ["Теневой режим", "4 нед."], ["Пилот", "8–12 нед., контрольная группа"], ["Масштаб", "все клиенты МСБ, затем розница"]];
  const g = 0.15, cw = (lw - 3 * g) / 4;
  stg.forEach((t, i) => {
    const x = lx + i * (cw + g);
    box(s, x, 2.2, cw, 1.0, i === 2 ? NAVY : TINT);
    T(s, [
      { text: t[0], options: { bold: true, breakLine: true } },
      { text: t[1] },
    ], { x: x + 0.12, y: 2.2, w: cw - 0.24, h: 1.0, fontSize: 14, color: i === 2 ? WHITE : INK, valign: "middle" });
  });
  const cy = 3.4, ch = 2.95, hw = (lw - 0.25) / 2;
  box(s, lx, cy, hw, ch, WHITE, { line: { color: LINE, width: 1 } });
  T(s, "Интеграции (в MVP — моки)", { x: lx + 0.18, y: cy + 0.12, w: hw - 0.36, h: 0.35, fontSize: 14, bold: true, color: NAVY });
  T(s, ["модуль в Бизнес Платформе", "API выдачи текста запроса", "API приёмки пакета в систему кейсов", "шина уведомлений для стража", "производственный календарь"].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
    { x: lx + 0.18, y: cy + 0.55, w: hw - 0.36, h: ch - 0.65, fontSize: 14, paraSpaceAfter: 4 });
  const gx = lx + hw + 0.25;
  box(s, gx, cy, hw, ch, WHITE, { line: { color: LINE, width: 1 } });
  T(s, [
    { text: "Go — всё вместе:", options: { bold: true, color: NAVY, breakLine: true } },
    { text: "+5 п.п. пакетов без повторного запроса; 0 пропусков запрещённого; КЦ без роста; точность ≥90 %", options: { breakLine: true } },
    { text: "No-go — любое:", options: { bold: true, color: NAVY, breakLine: true } },
    { text: "утечка запрещённого; рост обращений в КЦ; точность <80 %" },
  ], { x: gx + 0.18, y: cy + 0.12, w: hw - 0.36, h: ch - 0.22, fontSize: 14, paraSpaceAfter: 4 });

  // team
  const rx = 8.4, rw = W - MX - rx;
  T(s, "Команда Pulsar · ВМК МГУ, 4 курс", { x: rx, y: 1.45, w: rw, h: 0.35, fontSize: 15, bold: true, color: NAVY });
  const team = [
    ["ЕА", "Екатерина Алексанян", "капитан; продукт, данные и метрики"],
    ["АК", "Александра Качалкина", "LLM-извлечение, классификация, страж"],
    ["ПК", "Павел Колесников", "бэкенд, интеграции, on-prem сборка"],
  ];
  team.forEach((m, i) => {
    const y = 1.95 + i * 0.8;
    s.addShape(pres.shapes.OVAL, { x: rx, y, w: 0.6, h: 0.6, fill: { color: NAVY }, line: { color: NAVY, width: 0 } });
    T(s, m[0], { x: rx, y, w: 0.6, h: 0.6, fontSize: 14, bold: true, color: WHITE, align: "center", valign: "middle" });
    T(s, [
      { text: m[1], options: { bold: true, breakLine: true } },
      { text: m[2], options: { color: MUTED } },
    ], { x: rx + 0.75, y: y - 0.06, w: rw - 0.75, h: 0.72, fontSize: 14, valign: "middle" });
  });
  const ay = 4.3, ah = 2.05;
  box(s, rx, ay, rw, ah, NAVY);
  T(s, [
    { text: "Просим у ВТБ", options: { bold: true, fontSize: 15, breakLine: true } },
    { text: "1. Контакт комплаенса ПОД/ФТ и МСБ", options: { breakLine: true } },
    { text: "2. Обезличенный корпус запросов", options: { breakLine: true } },
    { text: "3. Отзыв на белый список формулировок" },
  ], { x: rx + 0.2, y: ay + 0.15, w: rw - 0.4, h: ah - 0.25, fontSize: 14, color: WHITE, paraSpaceAfter: 5 });
  foot(s, [
    "Длительности этапов и пороги go/no-go — оценка команды, уточняются с ВТБ",
    "Антиметрика «рост обращений в КЦ» — по опыту CommBank (fstech.co.uk)",
  ]);
}

(async () => {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log("written", OUT);
})();
