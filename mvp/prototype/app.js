/*
 * 115-Навигатор — кликабельный прототип (Pulsar, «Академия Финтеха 2026»).
 * Всё работает в браузере, без сервера и внешних библиотек.
 * Извлечение — детерминированные правила и регулярные выражения.
 * В MVP этот слой заменяет on-prem LLM (+ Docling для PDF/сканов).
 */
'use strict';
(function () {
  /* ============================ утилиты ============================ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const trimPunct = (s) => clean(s).replace(/[\s;:,.]+$/, '');
  const cut = (s, n = 220) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s);
  function plural(n, one, few, many) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }
  const wd = (n) => `${n} ${plural(n, 'рабочий день', 'рабочих дня', 'рабочих дней')}`;

  /* ====================== производственный календарь ======================
   * Упрощённо: выходные + нерабочие праздничные дни 2026 и начало 2027
   * (с учётом переносов 2026: 03.01→09.01, 04.01→31.12). */
  const HOLIDAYS = new Set([
    '2026-01-01', '2026-01-02', '2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09',
    '2026-02-23', '2026-03-09', '2026-05-01', '2026-05-11', '2026-06-12', '2026-11-04', '2026-12-31',
    '2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08',
  ]);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => (d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '');
  const fromIso = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  };
  const fromRu = (s) => {
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s || '');
    return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
  };
  const WEEK = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const ru = (d) => (d ? `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}` : '—');
  const ruW = (d) => (d ? `${ru(d)}, ${WEEK[d.getDay()]}` : '—');
  const today0 = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
  const isWorkday = (d) => d.getDay() !== 0 && d.getDay() !== 6 && !HOLIDAYS.has(iso(d));
  function addWorkdays(date, n) {
    const d = new Date(date);
    const step = n >= 0 ? 1 : -1;
    let left = Math.abs(n);
    while (left > 0) { d.setDate(d.getDate() + step); if (isWorkday(d)) left--; }
    return d;
  }
  function addDays(date, n) { const d = new Date(date); d.setDate(d.getDate() + n); return d; }
  /** Рабочие дни после `from` до `to` включительно (отрицательное — если `to` раньше). */
  function workdaysBetween(from, to) {
    if (iso(to) < iso(from)) return -workdaysBetween(to, from);
    let n = 0; const d = new Date(from);
    while (iso(d) < iso(to)) { d.setDate(d.getDate() + 1); if (isWorkday(d)) n++; }
    return n;
  }
  const before = (a, b) => iso(a) < iso(b);
  const lastWorkdayOnOrBefore = (d) => { const x = new Date(d); while (!isWorkday(x)) x.setDate(x.getDate() - 1); return x; };

  /* ======================== синтетические тексты ========================
   * Банки, люди, ИНН и счета вымышлены. Даты считаются от сегодняшнего дня,
   * чтобы демо выглядело осмысленно в любой день показа. */
  function sampleDates() {
    const t = lastWorkdayOnOrBefore(today0());
    return { A: ru(addWorkdays(t, -2)), B: ru(t), C: ru(addWorkdays(t, -3)) };
  }
  const SAMPLES = {
    A: {
      label: 'Синтетический запрос банка А', sub: 'Запрос документов · 115-ФЗ',
      text: (D) => `АО «Банк Северная Гавань»
Исх. № СГ-115/4471 от ${D.A}

Кому: ИП Соколова Мария Андреевна, ИНН 500100000017

ЗАПРОС О ПРЕДСТАВЛЕНИИ ДОКУМЕНТОВ И СВЕДЕНИЙ

Уважаемая Мария Андреевна!

В рамках исполнения требований Федерального закона от 07.08.2001 № 115-ФЗ «О противодействии легализации (отмыванию) доходов, полученных преступным путём, и финансированию терроризма» Банк просит в течение 5 рабочих дней с даты получения настоящего запроса представить документы и сведения по операциям по счёту № 40802810000000000001 за период с 01.07.2026 по 30.09.2026:

1. Договор с контрагентом ООО «Тестовый Поставщик» (ИНН 7700000000) со всеми приложениями и дополнительными соглашениями.
2. Акты выполненных работ (оказанных услуг) и/или товарные накладные по договору, указанному в п. 1.
3. Счета на оплату, по которым проведены платежи в адрес ООО «Тестовый Поставщик».
4. Письменные пояснения об экономическом смысле операций по зачислению денежных средств от физических лиц.
5. Книгу учёта доходов и расходов (КУДиР) за 3 квартал 2026 года.
6. Документы, подтверждающие наличие помещения для ведения деятельности (договор аренды или выписка из ЕГРН).

Документы направляются через раздел «Запросы банка» в интернет-банке «Гавань Бизнес» в виде скан-копий, подписанных ИП.

В случае непредставления документов в установленный срок Банк вправе отказать в выполнении распоряжений о совершении операций в соответствии с п. 11 ст. 7 Федерального закона № 115-ФЗ, а также ограничить дистанционное банковское обслуживание.

По вопросам: 8-800-000-00-01, чат в интернет-банке.

Отдел финансового мониторинга АО «Банк Северная Гавань»`,
    },
    B: {
      label: 'Синтетический запрос банка Б', sub: 'Приостановка операции · 161-ФЗ',
      text: (D) => `ПАО «Банк Речная Пристань»
Уведомление от ${D.B} № RP-161-20931

Клиент: ИП Гарипов Тимур Ренатович, ИНН 160200000045

Уведомляем, что исполнение Вашего распоряжения (платёжное поручение № 318 от ${D.B} на сумму 186 000,00 руб., получатель — ИП Ковалёв А.С.) приостановлено на срок до 2 рабочих дней в соответствии со ст. 8 Федерального закона от 27.06.2011 № 161-ФЗ «О национальной платёжной системе» в связи с выявлением признаков осуществления перевода денежных средств без добровольного согласия клиента.

Что нужно сделать: подтвердите распоряжение или откажитесь от него не позднее следующего рабочего дня — по телефону банка 8-800-000-00-02 (звонок с номера, указанного в договоре) или в мобильном приложении «Пристань Бизнес» в разделе «Уведомления». При подтверждении можно приложить документы, подтверждающие основание платежа:
- счёт или договор с получателем;
- документ, подтверждающий поставку товара или оказание услуги (при наличии).

Если распоряжение не будет подтверждено, оно не будет исполнено, денежные средства останутся на Вашем счёте.

Если Вы не согласны с действиями банка, Вы можете направить обращение в банк через приложение или жалобу в Банк России через интернет-приёмную.`,
    },
    C: {
      label: 'Синтетический запрос банка В', sub: 'Отказ в операции · право на реабилитацию',
      text: (D) => `АО «Банк Тёплый Ветер»
Уведомление об отказе в выполнении распоряжения
Исх. № ТВ-ОТК-0712 от ${D.C}

Клиент: ООО «Лесная Мастерская», ИНН 6900000002

Настоящим уведомляем, что ${D.C} Банк отказал в выполнении распоряжения клиента о совершении операции (платёжное поручение № 1204 от ${D.C} на сумму 640 000,00 руб.) на основании п. 11 ст. 7 Федерального закона от 07.08.2001 № 115-ФЗ.

Причина отказа: у Банка возникли подозрения, что операция совершается в целях легализации (отмывания) доходов, полученных преступным путём; экономический смысл операции из имеющихся у Банка сведений не усматривается.

В соответствии с п. 13.4 ст. 7 Федерального закона № 115-ФЗ Вы вправе представить в Банк документы и (или) сведения об отсутствии оснований для принятия решения об отказе. Банк рассмотрит их в срок не более 7 рабочих дней со дня получения. Для устранения оснований отказа рекомендуем представить:
1. Договор поставки с получателем платежа со спецификациями.
2. Товарные накладные (УПД) по договору поставки.
3. Документы, подтверждающие происхождение денежных средств (выписки по счетам в других банках).
4. Пояснения о характере деятельности и экономическом смысле операции.

Документы направляются через раздел «Документы по запросу банка» в системе «Ветер Онлайн» или в любом офисе банка.

Если Банк не отменит решение об отказе, Вы вправе обратиться в межведомственную комиссию при Банке России (п. 13.5 ст. 7 Федерального закона № 115-ФЗ); комиссия рассматривает заявление в срок до 20 рабочих дней.`,
    },
  };

  const NOTICES = {
    good: {
      label: '«Хорошее» уведомление', sub: 'Вымышленный банк · ожидаем зелёный',
      text: (D) => `АО «Банк Демо-Вектор»
Уведомление об отказе в выполнении распоряжения от ${D.B} № DV-OT-5521

Клиент: ИП Орлова Анна Сергеевна, ИНН 330500000031

Что произошло. ${D.B} Банк отказал в выполнении распоряжения о совершении операции (платёжное поручение № 77 от ${D.B} на сумму 95 000,00 руб.) на основании п. 11 ст. 7 Федерального закона от 07.08.2001 № 115-ФЗ.

Что сделать для снятия ограничения. Представьте в Банк документы и сведения об отсутствии оснований для отказа: договор с получателем платежа, документы об исполнении договора (акты, УПД), пояснения о характере операции. Банк рассмотрит их в срок не более 7 рабочих дней со дня получения (п. 13.4 ст. 7 Федерального закона № 115-ФЗ).

Как связаться. Мобильное приложение «Вектор Бизнес» остаётся доступным: раздел «Запросы банка» — загрузка документов и чат с сотрудником. Телефон: 8-800-000-00-03.

Как обжаловать. Если Банк не отменит решение, Вы вправе обратиться в межведомственную комиссию при Банке России (пп. 13.5–13.6 ст. 7 Федерального закона № 115-ФЗ); комиссия рассматривает заявление до 20 рабочих дней. Порядок и шаблоны заявлений — в рекомендациях Банка России для предпринимателей на сайте cbr.ru.`,
    },
    bad: {
      label: '«Плохое» уведомление', sub: 'Вымышленный банк · ожидаем красный',
      text: () => `Банк «Быстрый Рубль»

Уважаемый клиент!

Ваш счёт заблокирован. Сведения о Ваших операциях переданы в Росфинмониторинг. Операции получили высокий риск-скоринг по внутренним критериям банка (87 баллов при пороге 70).

Для разблокировки обратитесь в отделение банка лично.

Совет: в дальнейшем разбивайте платежи на суммы до 100 тыс. руб., чтобы не попадать под проверку.`,
    },
  };

  /* ============================ правила разбора ============================ */
  const NUM_WORDS = {
    один: 1, одного: 1, два: 2, двух: 2, три: 3, трёх: 3, трех: 3, четыре: 4, четырёх: 4, четырех: 4,
    пять: 5, пяти: 5, шесть: 6, шести: 6, семь: 7, семи: 7, десять: 10, десяти: 10,
    пятнадцать: 15, пятнадцати: 15, двадцать: 20, двадцати: 20, тридцать: 30, тридцати: 30,
  };

  const MEASURES = [
    { type: 'refusal', label: 'Отказ в проведении операции',
      re: /уведомл[а-яё]*\s+об\s+отказе|отказал[аи]?\s|решени[а-яё]*\s+об\s+отказе|отказ\s+в\s+(?:выполнении|проведении|исполнении|совершении)/i },
    { type: 'suspension', label: 'Приостановление операции', re: /приостановл|приостановил/i },
    { type: 'block', label: 'Блокировка / ограничение счёта или ДБО',
      re: /заблокирова|блокировк|заморож|ограничен[а-яё]*\s+(?:дистанционн|ДБО|доступ)|(?:доступ|ДБО|дистанционн[а-яё]*\s+обслуживани[а-яё]*)[^.]{0,40}ограничен/i },
    { type: 'request', label: 'Запрос документов и сведений', re: /запрос|прос[иья][а-яё]*[^.]{0,200}представ/i },
  ];

  const NORM_RE = /(?:((?:пп?\.|подп\.|пункт[а-яё]*|ч\.|част[а-яё]*)\s*\d[\d.\-–]*(?:\s*(?:,|и|–|-)\s*\d[\d.\-–]*)*)\s+)?(?:ст\.|стать[а-яё]*)\s*(\d+(?:\.\d+)?)\s+(?:Федерального\s+закона\s+)?(?:от\s+[\d.]+\s+(?:г\.\s*)?)?(?:№\s*)?(115|161)-ФЗ/gi;
  const LAW_RE = /(115|161)-ФЗ/;

  const RE = {
    clientVerb: /(представ|подтверд|направ|предостав|откажитесь)/i,
    bankReview: /рассм[ао]тр/i,
    mvk: /(межведомственн|МВК)/i,
    action: /(прос[иья][а-яё]*[^.]{0,200}представ|подтвердите|представьте|вправе\s+представить|рекомендуем\s+представить|для\s+(?:снятия|разблокировки|устранения|возобновления))/i,
    consequence: /(в\s+случае\s+непредставлени|при\s+непредставлени|если\s+(?:распоряжение|документы|вы|сведения)[^.]{0,80}\sне\s)/i,
    channel: /(интернет-банк|(?:мобильн[а-яё]*|в|через)\s+приложени|онлайн|(?:^|[^а-яё])чат|телефон|8-800|систем[а-яё]*\s+«|личн[а-яё]*\s+кабинет|электронн[а-яё]*\s+почт|офис|отделени)/i,
    remote: /(интернет-банк|(?:мобильн[а-яё]*|в|через)\s+приложени|онлайн|(?:^|[^а-яё])чат|телефон|8-800|систем[а-яё]*\s+«|личн[а-яё]*\s+кабинет|электронн)/i,
    appeal: /(межведомственн|МВК|обжал|интернет-при[её]мн|не\s+согласны)/i,
    reason: /(причин[а-яё]*\s+отказа|возникли\s+подозрени|в\s+связи\s+с\s+(?:выявлением|возникновением))/i,
  };

  function splitSentences(text) {
    return text.split(/\n+/)
      .flatMap((line) => line.split(/(?<=[а-яёА-ЯЁa-z)»\d]{2}[.!?])\s+(?=[А-ЯЁA-Z«])/))
      .map(clean).filter(Boolean);
  }

  function parseTerm(s) {
    const next = s.match(/следующ[а-яё]*\s+рабоч[а-яё]*\s+дн[а-яё]*/i);
    if (next) return { n: 1, unit: 'work', raw: next[0] };
    const m = s.match(/(?:в\s+течение|в\s+срок\s+(?:не\s+более|до)|не\s+позднее|на\s+срок\s+до|не\s+более|до)\s+(\d+|[а-яё]+)\s*(?:\(\s*\d+\s*\)\s*)?(рабоч[а-яё]*|календарн[а-яё]*)?\s*(?:дн[а-яё]*|сут)/i);
    if (m) {
      const n = /^\d+$/.test(m[1]) ? +m[1] : NUM_WORDS[m[1].toLowerCase()];
      if (n) return { n, unit: /календ/i.test(m[2] || '') ? 'cal' : 'work', raw: m[0] };
    }
    const d = s.match(/(?:до|не\s+позднее)\s+(\d{2}\.\d{2}\.\d{4})/i);
    if (d) return { date: fromRu(d[1]), raw: d[0] };
    return null;
  }
  const termText = (t) => (t.date ? `до ${ru(t.date)}` : t.unit === 'cal' ? `${t.n} календ. дн.` : wd(t.n));

  function normLabel(m) {
    const p = m[1] ? clean(m[1]).replace(/^пункт[а-яё]*/i, 'п.').replace(/^част[а-яё]*/i, 'ч.') + ' ' : '';
    return `${p}ст. ${m[2]} ${m[3]}-ФЗ`;
  }

  /** Перечень «в строку»: «…просим представить пояснения и выписки по счетам». */
  function extractInlineDocs(sentences) {
    const s = sentences.find((x) => /представ(?:ить|ьте)\s+/i.test(x) && !RE.bankReview.test(x));
    if (!s) return [];
    let obj = s.split(/представ(?:ить|ьте)\s+/i).slice(1).join(' ');
    const colon = obj.indexOf(':');
    if (colon >= 0) obj = obj.slice(colon + 1);
    else obj = obj.replace(/^(?:в\s+банк\s+)?(?:следующие\s+)?документы(?:\s+и\s+(?:\(или\)\s+)?сведения)?\s*$/i, '');
    obj = obj.replace(/\s+(?:в\s+течение|не\s+позднее|до\s+\d|через)\s.*$/i, '');
    // делим по запятым и «и» вне скобок
    const parts = [];
    let depth = 0, cur = '';
    for (let i = 0; i < obj.length; i++) {
      const ch = obj[i];
      if (ch === '(') depth++;
      if (ch === ')') depth = Math.max(0, depth - 1);
      if (depth === 0 && (ch === ',' || ch === ';' || (obj.slice(i, i + 3) === ' и ' && /[а-яё]/i.test(obj[i + 3] || '')))) {
        parts.push(cur); cur = ''; if (ch === ' ') i += 2; continue;
      }
      cur += ch;
    }
    parts.push(cur);
    return parts.map(trimPunct).filter((x) => x.length > 3)
      .map((name) => ({ name: name[0].toUpperCase() + name.slice(1), optional: false }));
  }

  function extractDocs(text) {
    const docs = [];
    let ctx = '';
    text.split('\n').forEach((line) => {
      const m = line.match(/^\s*(?:\d{1,2}[.)]|[-–—•*])\s+(.{4,})$/);
      if (m) {
        const name = trimPunct(m[1]);
        const optional = /(можно|при\s+желании|по\s+возможности)/i.test(ctx) || /при\s+наличии/i.test(name);
        docs.push({ name, optional });
      } else if (line.trim()) {
        ctx = line;
      }
    });
    return docs;
  }

  /** Главный разбор текста запроса/уведомления. Чистая функция. */
  function parse(raw) {
    const text = String(raw || '').replace(/\r/g, '');
    const S = splitSentences(text);
    const first = (re) => S.find((s) => re.test(s)) || null;

    const bankM = text.match(/(?:(?:ПАО|АО|ООО|АКБ|КБ)\s+)?«[^»\n]*Банк[^»\n]*»|Банк\s+«[^»\n]+»/);
    const bank = bankM ? clean(bankM[0]) : null;

    let docDate = null;
    const dateRe = /от\s+(\d{2}\.\d{2}\.\d{4})(?!\s*(?:г\.?\s*)?№\s*\d+-ФЗ)/g;
    let dm;
    while ((dm = dateRe.exec(text))) { docDate = fromRu(dm[1]); break; }
    if (!docDate) { const any = text.match(/\d{2}\.\d{2}\.\d{4}/); if (any) docDate = fromRu(any[0]); }

    const innM = text.match(/ИНН\s*(\d{12}|\d{10})/);
    const clientM = text.match(/(?:Кому|Клиент)\s*:\s*([^,\n]+)/i) ||
      text.match(/(ИП\s+[А-ЯЁ][а-яё]+(?:\s+[А-ЯЁ][а-яё]+){0,2}|ООО\s+«[^»]+»)/);
    const client = clientM ? trimPunct(clientM[1]) : null;

    const mDef = MEASURES.find((m) => m.re.test(text)) || null;
    const measure = mDef ? { type: mDef.type, label: mDef.label } : null;

    // нормы закона с контекстом
    const norms = [];
    S.forEach((s, idx) => {
      NORM_RE.lastIndex = 0;
      let m;
      while ((m = NORM_RE.exec(s))) norms.push({ label: normLabel(m), law: m[3], hasPoint: !!m[1], idx, sentence: s });
    });
    const basisSentence = (mDef && S.find((s) => mDef.re.test(s) && LAW_RE.test(s))) || first(LAW_RE);
    const basisIdx = basisSentence ? S.indexOf(basisSentence) : -1;
    const basisNorm = norms.find((n) => n.idx === basisIdx) || null;
    const lawM = basisSentence ? basisSentence.match(LAW_RE) : text.match(LAW_RE);
    const law = basisNorm ? basisNorm.law : lawM ? lawM[1] : null;
    const uniq = (arr) => Array.from(new Set(arr));
    const otherNorms = uniq(norms.filter((n) => n !== basisNorm).map((n) => n.label));

    let normStatus;
    if (basisNorm) normStatus = { status: 'ok', detail: `Основание: ${basisNorm.label}` };
    else if (norms.length) normStatus = { status: 'partial', detail: `Закон указан (${law}-ФЗ), но пункт-основание меры не назван; в тексте упомянуто: ${otherNorms.join('; ')}` };
    else if (law) normStatus = { status: 'partial', detail: `Указан только закон (${law}-ФЗ), без статьи и пункта` };
    else normStatus = { status: 'missing', detail: 'Ни закон, ни норма не указаны' };

    // сроки
    let clientTerm = null, bankTerm = null, suspTerm = null;
    for (const s of S) {
      const t = parseTerm(s);
      if (!t) continue;
      if (!suspTerm && /приостановл/i.test(s)) { suspTerm = { ...t, sentence: s }; continue; }
      if (!bankTerm && RE.bankReview.test(s) && !RE.mvk.test(s)) { bankTerm = { ...t, sentence: s }; continue; }
      if (!clientTerm && RE.clientVerb.test(s) && !RE.bankReview.test(s) && !RE.mvk.test(s)) clientTerm = { ...t, sentence: s };
    }

    const consequence = S.find((s) => RE.consequence.test(s) && !RE.mvk.test(s)) || null;
    const actionSentence = first(RE.action);
    let action = actionSentence;
    if (actionSentence) {
      const am = actionSentence.match(RE.action);
      const from = am.index > 60 ? actionSentence.lastIndexOf(' ', am.index - 1) + 1 : 0;
      action = (from ? '…' : '') + actionSentence.slice(from);
    }
    const isListItem = (s) => /^(?:\d{1,2}[.)]|[-–—•*])\s/.test(s);
    const channelSentence = S.find((s) => RE.channel.test(s) && !RE.mvk.test(s) && !isListItem(s) && s !== consequence) || null;
    const channelRemote = !!(channelSentence && RE.remote.test(channelSentence));
    const appeal = first(RE.appeal);
    const hasReason = RE.reason.test(text);

    const sumM = text.match(/на\s+сумму\s+([\d\s ]+(?:,\d{2})?)\s*руб/i);
    const ppM = text.match(/платёжное\s+поручение\s+№\s*(\d+)(?:\s+от\s+(\d{2}\.\d{2}\.\d{4}))?/i);
    const operation = ppM ? `платёжное поручение № ${ppM[1]}${ppM[2] ? ' от ' + ppM[2] : ''}${sumM ? ' на сумму ' + clean(sumM[1]) + ' руб.' : ''}` : null;

    return {
      bank, docDate, inn: innM ? innM[1] : null, client, measure, law, basisNorm, otherNorms, normStatus,
      clientTerm, bankTerm, suspTerm, docs: (() => { const d = extractDocs(text); return d.length ? d : extractInlineDocs(S); })(), consequence, action,
      channel: channelSentence, channelRemote, appeal, hasReason, operation, basisSentence,
    };
  }

  /* ===================== проверка по письмам ЦБ (общий движок) ===================== */
  const FORBIDDEN = [
    { id: 'rfm', label: 'Упоминание Росфинмониторинга или передачи сведений',
      basis: 'п. 6 ст. 7 115-ФЗ: нельзя сообщать о передаче сведений в уполномоченный орган',
      re: /(росфинмониторинг|ФСФМ|уполномоченн[а-яё]*\s+орган|переда[а-яё]*\s+(?:сведени|информаци|сообщени|данн)|направ[а-яё]*\s+сообщени[а-яё]*\s+в)/gi },
    { id: 'internal', label: 'Внутренние критерии, пороги, скоринг банка',
      basis: 'Правила внутреннего контроля (критерии, пороги, модели) банк не раскрывает',
      re: /(риск-?скоринг[а-яё]*|скоринг[а-яё]*|риск-?скор[а-яё]*|(?:^|[^а-яё])балл[а-яё]*|порог[а-яё]*|внутренн[а-яё]*\s+(?:критери|модел|алгоритм|оценк|рейтинг)[а-яё]*|антифрод[а-яё-]*\s+модел[а-яё]*)/gi },
    { id: 'bypass', label: 'Подсказки, как обойти контроль',
      basis: 'Никаких «советов как обойти» — недопустимо для банка и для сервиса',
      re: /(разб(?:е|и)[йв][а-яё]*\s+(?:платеж|платёж|сумм)[а-яё]*|дробит[а-яё]*|раздел(?:и|я)[а-яё]*\s+(?:платеж|платёж|сумм)[а-яё]*|сумм[а-яё]*\s+до\s+\d+[^.\n]{0,12}тыс|измени[а-яё]*\s+назначени[а-яё]*|переформулир[а-яё]*|не\s+попада[а-яё]*\s+под\s+проверк[а-яё]*)/gi },
  ];

  function audit(text) {
    const p = parse(text);
    const term = p.clientTerm || p.bankTerm || p.suspTerm;
    const R = (id, label, source, status, detail, re) => ({ id, label, source, status, detail, re });
    const required = [
      R('kind', 'Вид ограничения (меры)', 'ИН-01-59/98', p.measure ? 'ok' : 'missing',
        p.measure ? p.measure.label : 'Не понятно, какая мера применена', RE_HL.kind),
      R('norm', 'Закон и конкретная норма', 'ИН-01-59/98', p.normStatus.status, p.normStatus.detail, RE_HL.norm),
      R('action', 'Что сделать для снятия ограничения', 'ИН-01-59/98', p.action ? 'ok' : 'missing',
        p.action ? cut(p.action, 140) : 'Нет инструкции, что сделать клиенту', RE_HL.action),
      R('term', 'Срок (для клиента или банка)', 'ИН-03-59/11 · пошаговая инструкция', term ? 'ok' : 'missing',
        term ? [p.clientTerm && `клиенту: ${termText(p.clientTerm)}`, p.bankTerm && `банку: ${termText(p.bankTerm)}`, p.suspTerm && `приостановка: ${termText(p.suspTerm)}`].filter(Boolean).join('; ') : 'Сроки не указаны', RE_HL.term),
      R('channel', 'Канал связи с банком', 'ИН-03-59/11 · дистанционный канал', p.channel ? (p.channelRemote ? 'ok' : 'partial') : 'missing',
        p.channel ? (p.channelRemote ? cut(p.channel, 140) : 'Только очный визит — письмо ЦБ требует сохранить дистанционный канал') : 'Канал связи не указан', RE_HL.channel),
      R('appeal', 'Порядок обжалования', 'ИН-03-59/11', p.appeal ? 'ok' : 'missing',
        p.appeal ? cut(p.appeal, 140) : 'Не сказано, куда и как обжаловать', RE_HL.appeal),
    ];
    const forbidden = FORBIDDEN.map((f) => {
      const found = [];
      f.re.lastIndex = 0;
      let m;
      while ((m = f.re.exec(text))) { found.push(clean(m[0])); if (m[0] === '') f.re.lastIndex++; }
      return { ...f, found: Array.from(new Set(found)) };
    }).filter((f) => f.found.length);
    const light = forbidden.length ? 'red' : required.some((r) => r.status !== 'ok') ? 'yellow' : 'green';
    return { parsed: p, required, forbidden, light };
  }

  // Регулярки только для подсветки найденных элементов в тексте
  const RE_HL = {
    kind: /(уведомл[а-яё]*\s+об\s+отказе|отказал[аи]?|отказ\s+в\s+выполнении|приостановлен[а-яё]*|заблокирован[а-яё]*|запрос\s+(?:о|на)\s+представлени[а-яё]*)/gi,
    norm: new RegExp(NORM_RE.source, 'gi'),
    action: /(подтвердите|представьте|вправе\s+представить|рекомендуем\s+представить|просит[^.\n]{0,40}|для\s+(?:снятия|разблокировки|устранения|возобновления)(?:\s+[а-яё]+){0,3})/gi,
    term: /((?:в\s+течение|в\s+срок\s+не\s+более|в\s+срок\s+до|не\s+позднее|на\s+срок\s+до|до)\s+\d+\s+рабоч[а-яё]*\s+дн[а-яё]*|не\s+позднее\s+следующего\s+рабочего\s+дня)/gi,
    channel: /(мобильн[а-яё]*\s+приложени[а-яё]*(?:\s+«[^»]+»)?|интернет-банк[а-яё]*(?:\s+«[^»]+»)?|8-800-[\d-]+|(?:^|[^а-яё])чат[а-яё]*|систем[а-яё]*\s+«[^»]+»|отделени[а-яё]*)/gi,
    appeal: /(межведомственн[а-яё]*\s+комисси[а-яё]*(?:\s+при\s+Банке\s+России)?|интернет-при[её]мн[а-яё]*|обжал[а-яё]*)/gi,
  };

  function highlight(text, ranges) {
    ranges.sort((a, b) => a.s - b.s || b.e - a.e);
    let out = '', pos = 0;
    for (const r of ranges) {
      if (r.s < pos) continue;
      out += esc(text.slice(pos, r.s)) + `<mark class="${r.cls}">${esc(text.slice(r.s, r.e))}</mark>`;
      pos = r.e;
    }
    return out + esc(text.slice(pos));
  }
  function collectRanges(text, re, cls) {
    const out = [];
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m;
    while ((m = g.exec(text))) {
      if (!m[0]) { g.lastIndex++; continue; }
      let s = m.index, e = m.index + m[0].length;
      const lead = m[0].match(/^[^а-яёА-ЯЁa-zA-Z0-9]+/); // отрезаем захваченный разделитель
      if (lead) s += lead[0].length;
      out.push({ s, e, cls });
    }
    return out;
  }

  /* ============================== подсказки к документам ============================== */
  const HINTS = [
    { re: /аренд|помещени|ЕГРН/i, items: ['договор аренды (субаренды) или выписка из ЕГРН о праве собственности', 'адрес совпадает с местом фактической деятельности', 'если аренда у физлица — расписки/платёжки об оплате аренды'] },
    { re: /акт|накладн|УПД|поставк[а-яё]*\s+товар|оказани/i, items: ['акты / УПД / товарные накладные за тот же период, что и операции', 'суммы и даты сходятся с платежами по выписке', 'подписи обеих сторон'] },
    { re: /сч[её]т(?:а|ов)?\s+(?:на\s+оплату|или)|счета-фактур|сч[её]т\s+или/i, items: ['счета, на которые ссылаются платёжные поручения', 'номер и дата счёта — как в назначении платежа'] },
    { re: /пояснени/i, items: ['кратко и по фактам: кто контрагент, что поставлено или оказано, как это связано с вашей деятельностью', 'по каждому факту — ссылка на прилагаемый документ', 'не пишите того, что не можете подтвердить документами'] },
    { re: /КУДиР|книг[а-яё]*\s+уч[её]та/i, items: ['выгрузка книги ровно за период из запроса', 'заверение — так, как указано в запросе (подпись / ЭП)'] },
    { re: /выписк|происхожден/i, items: ['выписки по счетам в других банках за тот же период', 'документы об источнике средств: договоры займа, продажи имущества, выручка'] },
    { re: /персонал|сотрудник|работник/i, items: ['трудовые или ГПХ-договоры', 'отчётность по сотрудникам за тот же период'] },
    { re: /договор/i, items: ['подписанный договор со всеми приложениями, спецификациями и доп. соглашениями', 'реквизиты сторон и предмет совпадают с назначением платежей', 'если договор заключён через ЭДО — выгрузка с отметкой о подписании'] },
  ];
  const hintFor = (name) => (HINTS.find((h) => h.re.test(name)) || { items: ['документ в той форме, которую указал банк', 'копии заверяются так, как указано в запросе'] }).items;

  /* ================================== состояние ================================== */
  const state = {
    text: '', sample: null, parsed: null, pkg: [], dates: {}, mvk: {}, guardSample: null, openHints: new Set([0]),
  };

  function loadParsed(text, sampleId) {
    const p = parse(text);
    state.text = text;
    state.sample = sampleId || null;
    state.parsed = p;
    state.pkg = p.docs.map((d) => ({ ...d, checked: false, files: [] }));
    state.openHints = new Set([0]);
    const received = p.docDate || today0();
    state.dates = { received: iso(received), today: iso(today0()), submitted: '', answer: 'none', mvk: '' };
    state.mvk = {
      name: p.client || '', inn: p.inn || '', ogrn: '', contacts: '', bank: p.bank || '',
      decisionDate: p.measure && p.measure.type === 'refusal' ? iso(received) : '',
      decisionKind: p.measure && p.measure.type === 'refusal' ? 'отказ в выполнении распоряжения клиента о совершении операции' : 'отказ в выполнении распоряжения клиента о совершении операции (если будет принят)',
      norm: p.basisNorm ? p.basisNorm.label : p.law ? `${p.law}-ФЗ (пункт не указан банком)` : '',
      operation: p.operation || '',
      facts: '',
    };
    return p;
  }

  /* ================================== роутер ================================== */
  const CLIENT_STEPS = ['start', 'card', 'package', 'deadlines', 'mvk'];
  const VIEWS = CLIENT_STEPS.concat('guard');
  const RENDER = { card: renderCard, package: renderPackage, deadlines: renderDeadlines, mvk: renderMvk };

  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const [path, query] = h.split('?');
    const params = new URLSearchParams(query || '');
    return { view: VIEWS.includes(path) ? path : 'start', params };
  }

  function route() {
    const { view, params } = parseHash();
    // Диплинки для демо и скриншотов: #/card?demo=A, #/package?demo=A&files=1, #/guard?demo=bad
    const demo = params.get('demo');
    if (demo && SAMPLES[demo] && state.sample !== demo) {
      const t = SAMPLES[demo].text(sampleDates());
      $('#req-text').value = t;
      loadParsed(t, demo);
      if (params.get('files')) fillDemoFiles();
      // &sent=N — документы направлены N рабочих дней назад; &answer=refused|lifted
      if (params.has('sent')) {
        const sent = addWorkdays(today0(), -Math.abs(parseInt(params.get('sent'), 10) || 0));
        state.dates.submitted = iso(before(sent, fromIso(state.dates.received)) ? fromIso(state.dates.received) : sent);
      }
      if (['refused', 'lifted', 'none'].includes(params.get('answer'))) state.dates.answer = params.get('answer');
    }
    if (view === 'guard' && demo && NOTICES[demo]) { setGuardSample(demo); runGuard(); }

    $$('.view').forEach((v) => v.classList.toggle('hidden', v.id !== 'view-' + view));
    $('#stepper').classList.toggle('hidden', view === 'guard');
    $$('.mode').forEach((m) => m.classList.toggle('is-active', (m.dataset.mode === 'bank') === (view === 'guard')));
    $$('#stepper a').forEach((a) => {
      a.classList.toggle('is-active', a.dataset.step === view);
      a.classList.toggle('is-locked', a.dataset.step !== 'start' && !state.parsed);
      if (a.dataset.step === view) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
    });
    $$('.sample[data-sample]').forEach((b) => b.classList.toggle('is-active', b.dataset.sample === state.sample));
    if (RENDER[view]) RENDER[view]();
    window.scrollTo(0, 0);
  }

  const emptyState = () => `<div class="card empty"><h2>Сначала вставьте запрос</h2>
    <p class="muted">Шаги 2–5 строятся из разобранного текста запроса или уведомления банка.</p>
    <a class="btn btn--primary" href="#/start">← К шагу 1</a></div>`;

  function stepNav(prev, next, nextLabel) {
    return `<div class="actions actions--split">
      ${prev ? `<a class="btn" href="#/${prev}">← Назад</a>` : '<span></span>'}
      ${next ? `<a class="btn btn--primary" href="#/${next}">${esc(nextLabel)} →</a>` : ''}</div>`;
  }

  const STATUS_CHIP = {
    ok: '<span class="chip chip--ok">✓ указано</span>',
    partial: '<span class="chip chip--warn">◐ частично</span>',
    missing: '<span class="chip chip--bad">✕ не указано</span>',
  };

  /* ============================ 2. Карточка запроса ============================ */
  function renderCard() {
    const el = $('#view-card');
    const p = state.parsed;
    if (!p) { el.innerHTML = emptyState(); return; }
    const a = audit(state.text);
    const received = fromIso(state.dates.received);
    const deadline = clientDeadline();
    const q = (s, needle) => {
      if (!s) return '';
      let frag = s;
      const i = needle ? s.indexOf(needle) : -1;
      if (i > 80) { const from = s.lastIndexOf(' ', i - 60) + 1; frag = '…' + s.slice(from); }
      return `<span class="quote">«${esc(cut(frag, 200))}»</span>`;
    };

    let consequence;
    if (p.consequence) consequence = esc(cut(p.consequence, 260));
    else if (p.measure && p.measure.type === 'refusal') consequence = 'Отказ уже принят: операция не проведена. Решение может быть отменено банком по итогам рассмотрения ваших документов.';
    else consequence = '<span class="muted">В тексте не указано</span>';

    let termHtml;
    if (p.clientTerm) {
      termHtml = `<b>${esc(termText(p.clientTerm))}</b>${deadline ? ` — до <b>${ruW(deadline)}</b>` : ''}${q(p.clientTerm.sentence, p.clientTerm.raw)}`;
    } else {
      termHtml = '<span class="muted">Срок для клиента в тексте не указан — направляйте документы как можно раньше.</span>';
    }
    if (p.bankTerm) termHtml += `<div class="small" style="margin-top:6px">Срок банка: ${esc(termText(p.bankTerm))} на рассмотрение документов.</div>`;
    if (p.suspTerm) termHtml += `<div class="small" style="margin-top:6px">Операция приостановлена на ${esc(termText(p.suspTerm))}.</div>`;

    const lawLine = p.basisNorm
      ? `<b>${esc(p.basisNorm.label)}</b>`
      : p.law ? `<b>по ${esc(p.law)}-ФЗ</b> <span class="muted">(пункт-основание в тексте не назван)</span>` : '<span class="muted">не указана</span>';
    const other = p.otherNorms.length ? `<div class="small muted" style="margin-top:4px">Также упомянуто: ${esc(p.otherNorms.join('; '))}</div>` : '';

    const docs = p.docs.length
      ? `<ol class="doclist">${p.docs.map((d) => `<li>${esc(d.name)}${d.optional ? ' <span class="chip">по желанию</span>' : ''}</li>`).join('')}</ol>`
      : '<span class="muted">Перечень документов в тексте не найден</span>';

    const missing = a.required.filter((r) => r.status !== 'ok');
    el.innerHTML = `
      <div class="view-head"><div>
        <div class="eyebrow">Шаг 2 · карточка запроса</div>
        <h1>${esc(p.measure ? p.measure.label : 'Мера не распознана')}</h1>
        <p>${esc(p.bank || 'Банк не распознан')} · документ от ${ru(p.docDate)}${p.client ? ' · ' + esc(p.client) : ''}</p>
      </div><span class="chip chip--active">извлечено правилами · в MVP — on-prem LLM</span></div>
      <div class="grid-2">
        <div class="card">
          <div class="kv">
            <div class="k">Вид меры</div><div><span class="measure">${esc(p.measure ? p.measure.label : '—')}</span></div>
            <div class="k">Норма закона</div><div>${lawLine}${other}${q(p.basisSentence)}</div>
            <div class="k">Запрошенные документы</div><div>${docs}</div>
            <div class="k">Срок ответа клиента</div><div>${termHtml}</div>
            <div class="k">Что будет, если не ответить</div><div>${consequence}</div>
            <div class="k">Канал связи</div><div>${p.channel ? esc(cut(p.channel, 220)) : '<span class="muted">не указан</span>'}</div>
            ${p.operation ? `<div class="k">Операция</div><div>${esc(p.operation)}</div>` : ''}
            <div class="k">Клиент</div><div>${esc(p.client || '—')}${p.inn ? ', ИНН ' + esc(p.inn) : ''}</div>
          </div>
        </div>
        <div class="stack">
          <div class="card">
            <h3>Что банк должен был указать</h3>
            <p class="small muted">По письмам Банка России ИН-01-59/98 (26.08.2025) и ИН-03-59/11 (24.03.2026). Для запроса документов часть пунктов применима по аналогии.</p>
            <ul class="checks">${a.required.map((r) => `<li>${STATUS_CHIP[r.status]}<div><div class="lbl">${esc(r.label)}</div><div class="src">${esc(r.source)}</div><div class="det">${esc(r.detail)}</div></div></li>`).join('')}</ul>
          </div>
          ${missing.length ? `<div class="callout callout--info small"><b>Чего не хватает или указано не полностью:</b> ${esc(missing.map((r) => r.label.toLowerCase()).join(', '))}. Можно вежливо запросить это у банка через указанный канал связи — это ваше право по рекомендациям ЦБ.</div>` : '<div class="callout callout--ok small"><b>Все обязательные элементы на месте.</b></div>'}
          <details class="card card--flat refs"><summary>Справка по нормам</summary><ul>
            <li>п. 11 ст. 7 115-ФЗ — право банка отказать в выполнении распоряжения о совершении операции.</li>
            <li>п. 13.1-1 ст. 7 — дата и причины отказа сообщаются клиенту не позднее 5 рабочих дней.</li>
            <li>п. 13.4 ст. 7 — банк рассматривает документы клиента до 7 рабочих дней.</li>
            <li>пп. 13.5–13.6 ст. 7 — межведомственная комиссия при Банке России, рассмотрение до 20 рабочих дней.</li>
            <li>ст. 8 161-ФЗ — приостановление перевода при признаках перевода без добровольного согласия клиента.</li>
            <li>Сверяйте с актуальной редакцией (КонсультантПлюс, cbr.ru).</li>
          </ul></details>
        </div>
      </div>
      ${stepNav('start', 'package', 'Собрать пакет')}`;
  }

  /* ============================ 3. Чек-лист пакета ============================ */
  let fileTarget = -1;
  function fillDemoFiles() {
    state.pkg.forEach((d, i) => {
      if (d.optional) return;
      const slug = d.name.toLowerCase().replace(/[^а-яёa-z0-9]+/gi, '_').replace(/^_|_$/g, '').slice(0, 28);
      d.files = [`${pad(i + 1)}_${slug}.pdf`];
      d.checked = true;
    });
    // одну позицию оставляем незаполненной, чтобы показать неполный пакет
    const req = state.pkg.filter((d) => !d.optional);
    if (req.length > 2) { const last = req[req.length - 1]; last.files = []; last.checked = false; }
  }

  function renderPackage() {
    const el = $('#view-package');
    const p = state.parsed;
    if (!p) { el.innerHTML = emptyState(); return; }
    const required = state.pkg.filter((d) => !d.optional);
    const base = required.length ? required : state.pkg;
    const done = base.filter((d) => d.checked).length;
    const pct = base.length ? Math.round((done / base.length) * 100) : 0;
    const full = base.length > 0 && pct === 100;

    const items = state.pkg.map((d, i) => `
      <li class="${d.checked ? 'is-done' : ''}">
        <div class="pkg__row">
          <input type="checkbox" id="pkg-${i}" data-check="${i}" ${d.checked ? 'checked' : ''}>
          <label class="pkg__name" for="pkg-${i}">${esc(d.name)} ${d.optional ? '<span class="chip">по желанию</span>' : ''}</label>
          <button class="btn btn--sm" type="button" data-add="${i}">＋ Добавить файл</button>
        </div>
        ${d.files.length ? `<div class="pkg__files">${d.files.map((f, j) => `<span class="file">${esc(f)}<button type="button" aria-label="Убрать файл ${esc(f)}" data-rm="${i}:${j}">×</button></span>`).join('')}</div>` : ''}
        <details class="pkg__hint" data-hint="${i}" ${state.openHints.has(i) ? 'open' : ''}><summary>Что обычно прикладывают к этому документу</summary>
          <ul>${hintFor(d.name).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
          <div class="small" style="margin-top:4px">Обобщение рекомендаций Банка России для предпринимателей и типовой практики — не исчерпывающий список.</div>
        </details>
      </li>`).join('');

    el.innerHTML = `
      <div class="view-head"><div>
        <div class="eyebrow">Шаг 3 · пакет документов</div>
        <h1>Чек-лист строго по запросу</h1>
        <p>${esc(p.bank || 'Банк')} · ${esc(p.measure ? p.measure.label.toLowerCase() : '')}</p>
      </div></div>
      <div class="grid-2">
        <div class="card">
          ${state.pkg.length ? `<ul class="pkg">${items}</ul>` : '<p class="muted">Банк не перечислил документы. Уточните перечень через канал связи из запроса — не собирайте «всё подряд».</p>'}
        </div>
        <div class="stack">
          <div class="card">
            <div class="eyebrow">Готовность</div>
            <div class="pct" id="pkg-pct">Пакет полон на ${pct} %</div>
            <div class="progress ${full ? 'is-full' : ''}"><i style="width:${pct}%"></i></div>
            <div class="small muted">${done} из ${base.length} ${required.length ? 'обязательных' : 'необязательных'} позиций${required.length !== state.pkg.length && required.length ? ` · ещё ${state.pkg.length - required.length} по желанию` : ''}</div>
            <div class="actions" style="margin-top:12px">
              <button class="btn btn--sm" type="button" id="btn-demo-files">Заполнить демо-файлами</button>
              <button class="btn btn--sm btn--ghost" type="button" id="btn-reset-files">Сбросить</button>
            </div>
            ${full ? `<div class="callout callout--ok small" style="margin-top:12px"><b>Пакет собран.</b> Отправьте его через канал из запроса${p.channel ? ': ' + esc(cut(p.channel, 140)) : ''}</div>` : ''}
          </div>
          <div class="callout callout--warn small"><b>Не прикладывайте документы, которые не запрашивали.</b> Лишнее не ускоряет проверку и может породить новые вопросы. Если документа нет — честно напишите об этом в сопроводительном письме.</div>
          <div class="callout callout--info small">Файлы не загружаются на сервер — в прототипе сохраняются только их имена. В MVP пакет проверяется Docling + on-prem LLM: тот ли документ, тот ли период, совпадают ли суммы.</div>
        </div>
      </div>
      ${stepNav('card', 'deadlines', 'Трекер сроков')}`;
  }

  /* ============================ 4. Трекер сроков ============================ */
  function clientDeadline() {
    const p = state.parsed;
    if (!p || !p.clientTerm) return null;
    const d0 = fromIso(state.dates.received);
    if (p.clientTerm.date) return p.clientTerm.date;
    return p.clientTerm.unit === 'cal' ? addDays(d0, p.clientTerm.n) : addWorkdays(d0, p.clientTerm.n);
  }

  function buildTimeline() {
    const p = state.parsed, D = state.dates;
    const today = fromIso(D.today) || today0();
    const D0 = fromIso(D.received);
    const S = fromIso(D.submitted);
    const M = fromIso(D.mvk);
    const ev = [];
    const st = (s, text) => ({ s, text });

    ev.push({ date: D0, title: `Получено: ${p.measure ? p.measure.label.toLowerCase() : 'уведомление банка'}`, law: `${p.bank || 'Банк'}, документ от ${ru(p.docDate)}`, status: st('done', 'получено') });

    if (p.law === '161') {
      const cd = clientDeadline();
      if (cd) {
        let s;
        if (D.answer === 'lifted') s = st('done', 'распоряжение подтверждено');
        else if (before(cd, today)) s = st('overdue', 'срок подтверждения прошёл');
        else s = st('active', `ваш ход: осталось ${wd(Math.max(0, workdaysBetween(today, cd)))}`);
        ev.push({ date: cd, title: 'Подтвердите или отмените распоряжение', law: `срок из уведомления: ${termText(p.clientTerm)}`, status: s });
      }
      const n = p.suspTerm ? p.suspTerm.n : 2;
      const end = addWorkdays(D0, n);
      let s2;
      if (D.answer === 'lifted') s2 = st('done', 'операция исполнена');
      else if (D.answer === 'refused') s2 = st('appeal', 'можно обжаловать: обращение в банк → Банк России');
      else if (before(end, today)) s2 = st('overdue', 'срок приостановки истёк — уточните статус в банке');
      else s2 = st('wait', 'ждём ответ банка');
      ev.push({ date: end, title: 'Окончание приостановки операции', law: `до ${wd(n)}, ст. 8 161-ФЗ`, status: s2 });
      ev.push({ date: null, title: 'Сроки 5 / 7 / 20 рабочих дней и МВК относятся к мерам по 115-ФЗ', law: 'Если не согласны с действиями банка — обращение в банк, затем жалоба в Банк России через интернет-приёмную.', status: st('info', 'к этой мере не применяется') });
      return { ev, hero: heroFor(ev, today) };
    }

    // ---- 115-ФЗ ----
    const isRefusal = p.measure && p.measure.type === 'refusal';
    if (isRefusal) {
      const r = addWorkdays(D0, 5);
      ev.push({ date: r, title: 'Банк сообщает дату и причины отказа', law: 'не позднее 5 рабочих дней, п. 13.1-1 ст. 7 115-ФЗ',
        status: p.hasReason ? st('done', 'причина указана в уведомлении') : before(r, today) ? st('overdue', 'причина не сообщена — запросите') : st('wait', 'ждём от банка') });
    } else {
      ev.push({ date: null, title: 'Если банк откажет в операции — дата и причины отказа сообщаются не позднее 5 рабочих дней', law: 'п. 13.1-1 ст. 7 115-ФЗ', status: st('info', 'на случай отказа') });
    }

    const cd = clientDeadline();
    if (cd) {
      let s;
      if (S) s = before(cd, S) ? st('overdue', `направлено с опозданием на ${wd(workdaysBetween(cd, S))}`) : st('done', 'документы направлены в срок');
      else if (before(cd, today)) s = st('overdue', 'срок истёк — направьте как можно скорее');
      else s = st('active', `ваш ход: осталось ${wd(Math.max(0, workdaysBetween(today, cd)))}`);
      ev.push({ date: cd, title: 'Ваш срок представить документы', law: `из запроса: ${termText(p.clientTerm)} с даты получения`, status: s });
    } else if (!S) {
      ev.push({ date: null, title: 'Направьте документы в банк', law: 'срок в тексте не указан — чем раньше, тем быстрее рассмотрение', status: st('active', 'ваш ход') });
    }

    const bankDays = (p.bankTerm && p.bankTerm.n) || 7;
    let bankEnd = null, appealOpen = false;
    if (S) {
      ev.push({ date: S, title: 'Документы направлены в банк', law: 'сохраните подтверждение отправки', status: st('done', 'отправлено') });
      bankEnd = addWorkdays(S, bankDays);
      let s;
      if (D.answer === 'lifted') s = st('done', 'ограничение снято');
      else if (D.answer === 'refused') { s = st('appeal', 'отказ не отменён — можно обжаловать'); appealOpen = true; }
      else if (before(bankEnd, today)) { s = st('overdue', 'срок рассмотрения истёк'); appealOpen = isRefusal; }
      else s = st('wait', `ждём ответ банка: осталось ${wd(Math.max(0, workdaysBetween(today, bankEnd)))}`);
      ev.push({ date: bankEnd, title: 'Банк рассматривает документы', law: `до ${wd(bankDays)}, п. 13.4 ст. 7 115-ФЗ`, status: s });
    } else {
      ev.push({ date: null, title: `Рассмотрение банком — до ${wd(bankDays)} с получения документов`, law: 'п. 13.4 ст. 7 115-ФЗ', status: st('future', 'после отправки пакета') });
    }

    if (M) {
      ev.push({ date: M, title: 'Заявление подано в МВК при Банке России', law: 'пп. 13.5–13.6 ст. 7 115-ФЗ', status: st('done', 'подано') });
      const mEnd = addWorkdays(M, 20);
      ev.push({ date: mEnd, title: 'МВК рассматривает заявление', law: 'до 20 рабочих дней', status: before(mEnd, today) ? st('overdue', 'срок рассмотрения истёк') : st('wait', `ждём решение МВК: осталось ${wd(Math.max(0, workdaysBetween(today, mEnd)))}`) });
    } else {
      ev.push({ date: null, title: 'Заявление в межведомственную комиссию при Банке России', law: 'рассмотрение до 20 рабочих дней, пп. 13.5–13.6 ст. 7 115-ФЗ',
        status: appealOpen ? st('appeal', 'можно обжаловать') : D.answer === 'lifted' ? st('info', 'не требуется') : st('future', 'если банк не отменит отказ') });
    }
    return { ev, hero: heroFor(ev, today), appealOpen };
  }

  function heroFor(ev) {
    const pick = (s) => ev.find((e) => e.status.s === s);
    const lifted = ev.find((e) => /снято|исполнена|подтверждено/.test(e.status.text) && e.status.s === 'done' && e !== ev[0]);
    if (state.dates.answer === 'lifted' && lifted) return { tone: 'ok', title: 'Ограничение снято', text: 'Сохраните переписку и пакет — пригодятся при следующем запросе.' };
    const mvk = ev.find((e) => /решение МВК/.test(e.status.text));
    if (mvk) return { tone: 'warn', title: 'МВК рассматривает заявление', text: `Решение ожидается до ${ruW(mvk.date)}.` };
    const ap = pick('appeal');
    if (ap) return { tone: 'violet', title: 'Можно обжаловать', text: ap.title.includes('МВК') || state.parsed.law !== '161' ? 'Черновик заявления в МВК уже заполнен — шаг 5.' : ap.status.text, link: state.parsed.law !== '161' };
    const over = pick('overdue');
    if (over) return { tone: 'bad', title: 'Срок прошёл', text: `${over.title}: ${over.status.text}.` };
    const act = pick('active');
    if (act) return { tone: 'active', title: 'Ваш ход', text: act.date ? `${act.title} — до ${ruW(act.date)} (${act.status.text.replace('ваш ход: ', '')}).` : act.title + '.' };
    const wait = pick('wait');
    if (wait) return { tone: 'warn', title: 'Ждём ответ банка', text: `${wait.title} — до ${ruW(wait.date)}.` };
    return { tone: 'active', title: 'Следим за сроками', text: '' };
  }

  function renderDeadlines() {
    const el = $('#view-deadlines');
    const p = state.parsed;
    if (!p) { el.innerHTML = emptyState(); return; }
    const D = state.dates;
    const today = fromIso(D.today) || today0();
    const { ev, hero } = buildTimeline();
    const is161 = p.law === '161';

    // строки таймлайна + маркер «сегодня»
    let todayPlaced = false;
    const rows = [];
    ev.forEach((e) => {
      if (!todayPlaced && e.date && before(today, e.date)) {
        rows.push(`<li class="today-mark"><span></span><span></span><span class="line">Сегодня, ${ruW(today)}</span></li>`);
        todayPlaced = true;
      }
      const rel = e.date ? (() => {
        if (iso(e.date) === iso(today)) return 'сегодня';
        const n = workdaysBetween(today, e.date);
        if (n === 0) { const c = Math.round((e.date - today) / 864e5); return c > 0 ? `через ${c} дн.` : `${-c} дн. назад`; }
        return n > 0 ? `через ${n} р.д.` : `${-n} р.д. назад`;
      })() : '';
      const chipCls = { done: 'chip--ok', active: 'chip--active', wait: 'chip--warn', appeal: 'chip--violet', overdue: 'chip--bad' }[e.status.s] || '';
      rows.push(`<li data-s="${e.status.s}">
        <span class="date">${e.date ? ru(e.date).slice(0, 5) + `<small>${WEEK[e.date.getDay()]} · ${rel}</small>` : '<small>—</small>'}</span>
        <span class="node"></span>
        <div><div class="ttl">${esc(e.title)}</div><div class="law">${esc(e.law || '')}</div><div class="st"><span class="chip ${chipCls}">${esc(e.status.text)}</span></div></div>
      </li>`);
    });
    if (!todayPlaced) rows.push(`<li class="today-mark"><span></span><span></span><span class="line">Сегодня, ${ruW(today)}</span></li>`);

    const answerLabels = is161
      ? { none: 'ещё нет решения', lifted: 'подтверждено, операция исполнена', refused: 'банк отказал в операции' }
      : { none: 'ответа пока нет', lifted: 'ограничение снято / вопросов нет', refused: 'отказ (решение не отменено)' };

    el.innerHTML = `
      <div class="view-head"><div>
        <div class="eyebrow">Шаг 4 · трекер сроков</div>
        <h1>Сроки в рабочих днях</h1>
        <p>Считаем от даты получения документа по производственному календарю 2026 (упрощённо).</p>
      </div></div>
      <div class="card status-hero" data-tone="${hero.tone}"><span class="dot"></span><div><b>${esc(hero.title)}</b><span class="muted">${esc(hero.text)}</span></div>
        ${hero.link ? '<a class="btn btn--primary" style="margin-left:auto" href="#/mvk">К заявлению в МВК →</a>' : ''}</div>
      <div class="grid-2" style="margin-top:16px">
        <div class="card"><ol class="timeline">${rows.join('')}</ol></div>
        <div class="stack">
          <div class="card">
            <h3>Даты</h3>
            <div class="fields">
              <label class="field"><span>Дата получения</span><input type="date" data-date="received" value="${esc(D.received)}"></label>
              <label class="field"><span>«Сегодня» (для демо)</span><input type="date" data-date="today" value="${esc(D.today)}"></label>
              ${is161 ? '' : `<label class="field"><span>Документы направлены</span><input type="date" data-date="submitted" value="${esc(D.submitted)}"></label>
              <label class="field"><span>Заявление в МВК подано</span><input type="date" data-date="mvk" value="${esc(D.mvk)}"></label>`}
              <label class="field wide"><span>Ответ банка</span><select data-date="answer">${Object.entries(answerLabels).map(([k, v]) => `<option value="${k}" ${D.answer === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
            </div>
            ${is161 ? '' : `<div class="actions" style="margin-top:12px">
              <button class="btn btn--sm" type="button" id="btn-sent-today">Документы направлены сегодня</button>
              <button class="btn btn--sm" type="button" id="btn-refused">Банк не отменил отказ</button>
            </div>`}
          </div>
          <div class="callout callout--info small"><b>Ориентиры по 115-ФЗ:</b> 5 р.д. — банк сообщает дату и причины отказа (п. 13.1-1 ст. 7); 7 р.д. — банк рассматривает документы клиента (п. 13.4); 20 р.д. — МВК при Банке России (пп. 13.5–13.6).</div>
        </div>
      </div>
      ${stepNav('package', is161 ? null : 'mvk', 'Заявление в МВК')}`;
  }

  /* ============================ 5. Заявление в МВК ============================ */
  function mvkText() {
    const m = state.mvk, p = state.parsed, D = state.dates;
    const line = (v, ph) => (clean(v) ? clean(v) : `[${ph}]`);
    const dot = (v) => (/[.!?]$/.test(v) ? v : v + '.');
    const signer = /^ИП\s/.test(clean(m.name)) ? clean(m.name) : '[ФИО, должность руководителя]';
    const att = [`Копия ${p.measure && p.measure.type === 'request' ? 'запроса' : 'уведомления'} банка от ${ru(p.docDate)}${p.bank ? ' (' + p.bank + ')' : ''}.`];
    state.pkg.filter((d) => d.checked).forEach((d) => att.push(`${d.name}${d.files.length ? ' — ' + d.files.join(', ') : ''}.`));
    if (D.submitted) att.push(`Подтверждение направления документов в банк от ${ru(fromIso(D.submitted))}.`);
    const sent = D.submitted ? `${ru(fromIso(D.submitted))}` : '[дата направления документов в банк]';
    const result = D.answer === 'refused' ? 'решение об отказе банком не отменено' : '[результат рассмотрения банком: решение не отменено / ответ не получен]';
    const facts = clean(m.facts) ? m.facts.trim() : `[Кратко и только фактами: чем занимается заявитель; кто контрагент и что по операции поставлено или оказано; какими документами из приложений это подтверждается. Не указывайте того, что не подтверждено документами.]`;
    return `В Межведомственную комиссию при Банке России

Заявитель: ${line(m.name, 'наименование / ФИО ИП')}
ИНН: ${line(m.inn, 'ИНН')}    ОГРН / ОГРНИП: ${line(m.ogrn, 'ОГРН / ОГРНИП')}
Адрес, телефон, e-mail: ${line(m.contacts, 'контакты для связи')}

ЗАЯВЛЕНИЕ
о рассмотрении решения кредитной организации

1. Кредитная организация: ${dot(line(m.bank, 'наименование банка'))}
2. Решение банка: ${line(m.decisionKind, 'вид решения')}, дата решения: ${m.decisionDate ? ru(fromIso(m.decisionDate)) : '[дата отказа]'}.
   Основание, указанное банком: ${line(m.norm, 'норма закона')}.
3. Операция: ${dot(line(m.operation, 'реквизиты операции: № и дата платёжного поручения, сумма'))}
4. Документы и сведения об отсутствии оснований для отказа направлены в банк ${sent}; ${result}.
5. Обстоятельства:
${facts}

6. Прошу рассмотреть настоящее заявление и принять решение об отсутствии оснований для принятия банком указанного решения (пп. 13.5–13.6 ст. 7 Федерального закона № 115-ФЗ).

Приложения:
${att.map((a, i) => `${i + 1}. ${a}`).join('\n')}

Дата: ____________        Подпись: ____________ / ${signer}

—
Черновик подготовлен в прототипе «115-Навигатор» (синтетические данные). Структура — по общей логике шаблонов из рекомендаций Банка России для предпринимателей; перед подачей сверьте с актуальной формой и способом подачи на cbr.ru.`;
  }

  function renderMvk() {
    const el = $('#view-mvk');
    const p = state.parsed;
    if (!p) { el.innerHTML = emptyState(); return; }
    if (p.law === '161') {
      el.innerHTML = `<div class="card empty"><h2>МВК к этой мере не применяется</h2>
        <p class="muted">Межведомственная комиссия рассматривает отказы по 115-ФЗ. Для приостановки по 161-ФЗ: подтвердите распоряжение в банке; если не согласны — обращение в банк, затем жалоба в Банк России через интернет-приёмную.</p>
        <a class="btn" href="#/deadlines">← К срокам</a></div>`;
      return;
    }
    const m = state.mvk;
    const notYet = p.measure && p.measure.type !== 'refusal' && state.dates.answer !== 'refused';
    const f = (key, label, extra = '') => `<label class="field ${extra}"><span>${label}</span><input type="text" data-mvk="${key}" value="${esc(m[key])}"></label>`;
    el.innerHTML = `
      <div class="view-head"><div>
        <div class="eyebrow">Шаг 5 · обжалование</div>
        <h1>Заявление в МВК при Банке России</h1>
        <p>Поля заполнены из запроса и пакета. Проверьте и дополните — особенно раздел «Обстоятельства».</p>
      </div></div>
      ${notYet ? '<div class="callout callout--info small" style="margin-bottom:16px"><b>Пока не нужно.</b> Заявление подают, если банк отказал в операции и не отменил решение после рассмотрения документов. Ниже — черновик на этот случай.</div>' : ''}
      <div class="grid-2">
        <div class="card">
          <div class="fields">
            ${f('name', 'Заявитель (наименование / ФИО ИП)', 'wide')}
            ${f('inn', 'ИНН')}
            ${f('ogrn', 'ОГРН / ОГРНИП')}
            ${f('contacts', 'Адрес, телефон, e-mail', 'wide')}
            ${f('bank', 'Банк', 'wide')}
            ${f('decisionKind', 'Решение банка (суть)', 'wide')}
            <label class="field"><span>Дата отказа</span><input type="date" data-mvk="decisionDate" value="${esc(m.decisionDate)}"></label>
            ${f('norm', 'Основание, указанное банком')}
            ${f('operation', 'Операция', 'wide')}
            <label class="field wide"><span>Обстоятельства (только факты)</span><textarea data-mvk="facts" style="min-height:120px" placeholder="Чем занимаетесь; кто контрагент; что поставлено или оказано; какими документами подтверждается">${esc(m.facts)}</textarea></label>
          </div>
          <p class="small muted" style="margin-top:10px">Перечень приложений берётся из отмеченных документов шага 3.</p>
        </div>
        <div class="stack">
          <div class="actions">
            <button class="btn btn--primary" type="button" id="btn-mvk-txt">Скачать .txt</button>
            <button class="btn" type="button" id="btn-mvk-print">Печать</button>
          </div>
          <pre class="doc-preview" id="mvk-preview">${esc(mvkText())}</pre>
        </div>
      </div>
      ${stepNav('deadlines', null)}`;
  }

  function downloadText(name, text) {
    const blob = new Blob(['﻿' + text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ============================ 6. Страж уведомлений ============================ */
  function setGuardSample(id) {
    state.guardSample = id;
    $('#guard-text').value = NOTICES[id].text(sampleDates());
    $$('.sample[data-notice]').forEach((b) => b.classList.toggle('is-active', b.dataset.notice === id));
  }

  function runGuard() {
    const text = $('#guard-text').value;
    const box = $('#guard-result');
    if (!text.trim()) { box.innerHTML = '<p class="muted">Вставьте текст уведомления или выберите пример.</p>'; $('#guard-marked-card').classList.add('hidden'); return; }
    const a = audit(text);
    const V = {
      green: ['Можно отправлять', 'Все обязательные элементы на месте, запрещённых не найдено.'],
      yellow: ['Доработать перед отправкой', 'Запрещённого нет, но не хватает обязательных элементов.'],
      red: ['Нельзя отправлять', 'Текст раскрывает то, что раскрывать запрещено.'],
    }[a.light];
    const okCount = a.required.filter((r) => r.status === 'ok').length;
    box.innerHTML = `
      <div class="verdict"><div class="light" data-v="${a.light}" role="img" aria-label="Светофор: ${V[0]}"><i></i><i></i><i></i></div>
        <div><b>${V[0]}</b><span class="muted small">${V[1]}</span></div></div>
      <h3 style="margin-top:18px">Запрещённые элементы ${a.forbidden.length ? `<span class="chip chip--bad">${a.forbidden.length}</span>` : '<span class="chip chip--ok">0</span>'}</h3>
      ${a.forbidden.length ? `<ul class="checks">${a.forbidden.map((f) => `<li><span class="chip chip--bad">✕ нельзя</span><div><div class="lbl">${esc(f.label)}</div><div class="det">Найдено: ${f.found.map((x) => '«' + esc(x) + '»').join(', ')}</div><div class="src">${esc(f.basis)}</div></div></li>`).join('')}</ul>` : '<p class="small muted">Росфинмониторинг, внутренние критерии и «советы как обойти» не обнаружены.</p>'}
      <h3 style="margin-top:18px">Обязательные элементы <span class="chip ${okCount === a.required.length ? 'chip--ok' : 'chip--warn'}">${okCount} из ${a.required.length}</span></h3>
      <ul class="checks">${a.required.map((r) => `<li>${STATUS_CHIP[r.status]}<div><div class="lbl">${esc(r.label)}</div><div class="src">${esc(r.source)}</div><div class="det">${esc(r.detail)}</div></div></li>`).join('')}</ul>
      <p class="small muted" style="margin-top:12px">Правила детерминированные: страж не переписывает текст сам. В MVP LLM лишь перефразирует утверждённые формулировки из белого списка, а страж повторно проверяет результат.</p>`;

    let ranges = [];
    a.required.filter((r) => r.status !== 'missing' && r.re).forEach((r) => { ranges = ranges.concat(collectRanges(text, r.re, 'hl-ok')); });
    const bad = [];
    a.forbidden.forEach((f) => { bad.push(...collectRanges(text, f.re, 'hl-bad')); });
    // запрещённое важнее: убираем зелёные диапазоны, пересекающиеся с красными
    ranges = ranges.filter((g) => !bad.some((b) => g.s < b.e && b.s < g.e)).concat(bad);
    $('#guard-marked').innerHTML = highlight(text, ranges);
    $('#guard-marked-card').classList.remove('hidden');
  }

  /* ================================== события ================================== */
  function init() {
    $('#samples').innerHTML = Object.entries(SAMPLES).map(([id, s]) =>
      `<button type="button" class="sample" data-sample="${id}"><b>${esc(s.label)}</b><span>${esc(s.sub)}</span></button>`).join('');
    $('#guard-samples').innerHTML = Object.entries(NOTICES).map(([id, s]) =>
      `<button type="button" class="sample" data-notice="${id}"><b>${esc(s.label)}</b><span>${esc(s.sub)}</span></button>`).join('');

    document.addEventListener('click', (e) => {
      const t = e.target.closest('button, [data-sample], [data-notice]');
      if (!t) return;
      if (t.dataset.sample) {
        $('#req-text').value = SAMPLES[t.dataset.sample].text(sampleDates());
        state.sample = t.dataset.sample;
        $$('.sample[data-sample]').forEach((b) => b.classList.toggle('is-active', b === t));
        $('#parse-msg').textContent = 'Пример вставлен — нажмите «Разобрать запрос».';
        $('#btn-parse').focus();
        return;
      }
      if (t.dataset.notice) { setGuardSample(t.dataset.notice); runGuard(); return; }
      if (t.dataset.add !== undefined) { fileTarget = +t.dataset.add; $('#file-input').click(); return; }
      if (t.dataset.rm) {
        const [i, j] = t.dataset.rm.split(':').map(Number);
        state.pkg[i].files.splice(j, 1);
        if (!state.pkg[i].files.length) state.pkg[i].checked = false;
        renderPackage();
        return;
      }
      switch (t.id) {
        case 'btn-parse': {
          const text = $('#req-text').value;
          if (!text.trim()) { $('#parse-msg').textContent = 'Вставьте текст или выберите пример.'; return; }
          const sample = Object.keys(SAMPLES).find((id) => SAMPLES[id].text(sampleDates()) === text) || null;
          loadParsed(text, sample);
          location.hash = '#/card';
          return;
        }
        case 'btn-clear':
          $('#req-text').value = ''; state.sample = null; $('#parse-msg').textContent = '';
          $$('.sample[data-sample]').forEach((b) => b.classList.remove('is-active'));
          return;
        case 'btn-demo-files': fillDemoFiles(); renderPackage(); return;
        case 'btn-reset-files': state.pkg.forEach((d) => { d.files = []; d.checked = false; }); renderPackage(); return;
        case 'btn-sent-today': state.dates.submitted = state.dates.today; renderDeadlines(); return;
        case 'btn-refused':
          if (!state.dates.submitted) state.dates.submitted = state.dates.today;
          state.dates.answer = 'refused'; renderDeadlines(); return;
        case 'btn-mvk-txt': downloadText('zayavlenie-v-MVK-chernovik.txt', mvkText()); return;
        case 'btn-mvk-print': window.print(); return;
        case 'btn-guard': runGuard(); return;
        case 'btn-guard-clear':
          $('#guard-text').value = ''; state.guardSample = null;
          $$('.sample[data-notice]').forEach((b) => b.classList.remove('is-active'));
          runGuard(); return;
        default:
      }
    });

    document.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.check !== undefined) { state.pkg[+t.dataset.check].checked = t.checked; renderPackage(); return; }
      if (t.dataset.date) { state.dates[t.dataset.date] = t.value; if (t.dataset.date === 'today' && !t.value) state.dates.today = iso(today0()); renderDeadlines(); return; }
      if (t.dataset.mvk === 'decisionDate') { state.mvk.decisionDate = t.value; $('#mvk-preview').textContent = mvkText(); }
    });

    document.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.mvk && t.dataset.mvk !== 'decisionDate') { state.mvk[t.dataset.mvk] = t.value; $('#mvk-preview').textContent = mvkText(); }
    });

    document.addEventListener('toggle', (e) => {
      const d = e.target;
      if (d.dataset && d.dataset.hint !== undefined) { if (d.open) state.openHints.add(+d.dataset.hint); else state.openHints.delete(+d.dataset.hint); }
    }, true);

    $('#file-input').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      if (fileTarget >= 0 && files.length) {
        state.pkg[fileTarget].files.push(...files.map((f) => f.name));
        state.pkg[fileTarget].checked = true;
        renderPackage();
      }
      e.target.value = '';
    });

    $('#req-text').addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') $('#btn-parse').click();
    });

    window.addEventListener('hashchange', route);
    route();
  }

  // экспорт для отладки и автотестов в консоли
  window.Navigator115 = { parse, audit, addWorkdays, workdaysBetween, SAMPLES, NOTICES, state };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
