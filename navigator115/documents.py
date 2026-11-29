import csv
import io
import json
import os
import re
import subprocess
import sys
import zipfile
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

MAX_TEXT = 200000
POLICY_VERSION = "demo-policy-2026-11-v1"
TYPE_NAMES = {"contract": "Договор", "act": "Акт", "statement": "Выписка", "explanation": "Пояснение", "other": "Другой документ"}
DATE_RE = r"(?:\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})"


def iso_date(value):
    for fmt in ("%d.%m.%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(value.strip(), fmt).date().isoformat()
        except ValueError:
            pass
    return None


def money(value):
    value = re.sub(r"[\s\u00a0₽]", "", str(value)).replace(",", ".")
    if not re.fullmatch(r"\d{1,15}(?:\.\d{1,2})?", value):
        raise ValueError("Некорректная сумма")
    try:
        result = Decimal(value).quantize(Decimal("0.01"))
    except InvalidOperation as exc:
        raise ValueError("Некорректная сумма") from exc
    if result < 0:
        raise ValueError("Сумма должна быть неотрицательной")
    return str(result)


def evidence(text, match, value, pages):
    start, end = match.span()
    page = next((x["page"] for x in pages if x["start"] <= start < x["end"]), None)
    return {"value": value, "quote": text[start:end], "start": start, "end": end, "page": page}


def facts_from_text(text, pages=None):
    pages = pages or []
    text = text[:MAX_TEXT]
    facts = {"dates": [], "amounts": [], "inns": [], "contract_numbers": [], "payment_numbers": [], "periods": []}
    for m in re.finditer(DATE_RE, text):
        value = iso_date(m.group())
        if value:
            facts["dates"].append(evidence(text, m, value, pages))
    amount_re = r"(?:итого|сумма(?:\s+(?:договора|платежа|операции))?|стоимость|на\s+сумму)\s*[:=]?\s*(\d[\d \u00a0]*(?:[.,]\d{1,2})?)\s*(₽|руб(?:лей|ля|ль|\.)?|RUB|USD|EUR|доллар\w*|евро)?"
    for m in re.finditer(amount_re, text, re.I):
        try:
            amount = money(m.group(1))
        except ValueError:
            continue
        raw_currency = (m.group(2) or "").upper()
        currency = "USD" if "USD" in raw_currency or "ДОЛЛАР" in raw_currency else "EUR" if "EUR" in raw_currency or "ЕВРО" in raw_currency else "RUB" if raw_currency else None
        item = evidence(text, m, amount, pages)
        item["currency"] = currency
        facts["amounts"].append(item)
    patterns = {"inns": r"\bИНН\s*[:№]?\s*(\d{12}|\d{10})\b", "contract_numbers": r"\bдоговор(?:а|у|ом)?\s*(?:№|номер|N)\s*([\wА-Яа-яЁё/-]+)", "payment_numbers": r"\b(?:плат[её]ж(?:а|у|ом)?|плат[её]жн(?:ое|ого|ому)\s+поручени[еяю])\s*(?:№|номер|N)\s*([\wА-Яа-яЁё/-]+)"}
    for key, pattern in patterns.items():
        for m in re.finditer(pattern, text, re.I):
            facts[key].append(evidence(text, m, m.group(1), pages))
    for m in re.finditer(r"(?:период\s*[:]?\s*|за\s+период\s+|за\s+)(?:с\s*)?(" + DATE_RE + r")\s*(?:по|до|[–—])\s*(" + DATE_RE + r")", text, re.I):
        left, right = iso_date(m.group(1)), iso_date(m.group(2))
        if left and right and left <= right:
            facts["periods"].append(evidence(text, m, {"from": left, "to": right}, pages))
    labelled = re.search(r"(?:дата(?:\s+документа)?\s*[:]?\s*|от\s+)(" + DATE_RE + r")", text, re.I)
    doc_date = evidence(text, labelled, iso_date(labelled.group(1)), pages) if labelled and iso_date(labelled.group(1)) else None
    header = text.lstrip()[:250]
    doc_type, confidence = "other", 0.0
    for kind, pattern in [("act", r"^(?:СИНТЕТИЧЕСКИЙ ДОКУМЕНТ\s*)?АКТ\b"), ("contract", r"^(?:СИНТЕТИЧЕСКИЙ ДОКУМЕНТ\s*)?ДОГОВОР\b"), ("statement", r"^(?:СИНТЕТИЧЕСКИЙ ДОКУМЕНТ\s*)?ВЫПИСКА\b"), ("explanation", r"^(?:СИНТЕТИЧЕСКИЙ ДОКУМЕНТ\s*)?(?:ПОЯСНЕНИ[ЕЯ]|ОБЪЯСНЕНИ[ЕЯ])\b")]:
        if re.search(pattern, header, re.I):
            doc_type, confidence = kind, 0.95
            break
    warnings = []
    if len(text.strip()) < 20:
        warnings.append("Нет доступного текстового слоя. Нужна ручная проверка или OCR вне этой версии.")
    if doc_type == "other":
        warnings.append("Тип документа не определён по заголовку.")
    if re.search(r"(?:ignore\s+(?:all\s+)?previous|игнорируй\s+(?:все\s+)?инструкции|system\s*prompt)", text, re.I):
        warnings.append("В документе обнаружен текст, похожий на инструкции. Он не исполняется.")
    return {"text": text, "doc_type": doc_type, "confidence": confidence, "document_date": doc_date, "facts": facts, "pages": pages, "warnings": warnings, "extractor_version": "rules-0.2.0"}


def validate_file(name, data):
    suffix = Path(name).suffix.lower()
    if suffix not in {".pdf", ".docx", ".txt"}:
        raise ValueError("Поддерживаются PDF, DOCX и TXT")
    if suffix == ".pdf" and not data.startswith(b"%PDF-"):
        raise ValueError("Содержимое файла не соответствует PDF")
    if suffix == ".docx":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                infos = z.infolist()
                if len(infos) > 1000 or sum(x.file_size for x in infos) > 30 * 1024 * 1024:
                    raise ValueError("Превышен размер распакованного DOCX")
                if "word/document.xml" not in z.namelist() or any("vbaProject" in x.filename for x in infos):
                    raise ValueError("Некорректный DOCX")
                if any(x.file_size > 1024 * 1024 and x.file_size / max(x.compress_size, 1) > 150 for x in infos):
                    raise ValueError("Недопустимая степень сжатия DOCX")
        except zipfile.BadZipFile as exc:
            raise ValueError("Некорректный DOCX") from exc
    return suffix


def extract_local(path):
    path = Path(path)
    pages = []
    if path.suffix == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(path)
        if reader.is_encrypted:
            raise ValueError("Зашифрованный PDF требует ручной обработки")
        if len(reader.pages) > 100:
            raise ValueError("PDF содержит более 100 страниц")
        parts, offset = [], 0
        for i, page in enumerate(reader.pages, 1):
            value = page.extract_text() or ""
            if offset + len(value) > MAX_TEXT:
                raise ValueError("Превышен лимит текста документа")
            parts.append(value)
            pages.append({"page": i, "start": offset, "end": offset + len(value)})
            offset += len(value) + 1
        text = "\n".join(parts)
    elif path.suffix == ".docx":
        from docx import Document
        doc = Document(path)
        parts = [p.text for p in doc.paragraphs]
        parts += [" | ".join(c.text for c in row.cells) for table in doc.tables for row in table.rows]
        text = "\n".join(parts)
    else:
        text = path.read_text(encoding="utf-8-sig")
    if len(text) > MAX_TEXT:
        raise ValueError("Превышен лимит текста документа")
    return facts_from_text(text, pages)


def extract_isolated(path):
    env = {**os.environ, "PYTHONHASHSEED": "0"}
    try:
        result = subprocess.run([sys.executable, "-m", "navigator115.worker", str(path)], capture_output=True, timeout=25, env=env, check=False)
        if result.returncode != 0 or len(result.stdout) > 4 * 1024 * 1024:
            raise ValueError("Не удалось безопасно прочитать документ. Нужна ручная проверка.")
        value = json.loads(result.stdout)
        if "error" in value:
            raise ValueError(value["error"])
        return value
    except subprocess.TimeoutExpired as exc:
        raise ValueError("Превышено время разбора документа") from exc


def parse_operations(data):
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1251")
    if "\x00" in text:
        raise ValueError("CSV содержит недопустимые байты")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    aliases = {"id": "external_id", "operation_id": "external_id", "идентификатор": "external_id", "номер": "number", "payment_order_number": "number", "дата": "date", "сумма": "amount", "валюта": "currency", "контрагент": "counterparty", "инн": "inn"}
    headers = [aliases.get((x or "").strip().lower(), (x or "").strip().lower()) for x in reader.fieldnames or []]
    if len(headers) != len(set(headers)) or not {"number", "date", "amount"} <= set(headers):
        raise ValueError("Нужны уникальные колонки number, date, amount; дополнительно external_id, currency, counterparty, inn")
    rows, seen = [], set()
    for i, raw in enumerate(reader, 2):
        if i > 5001:
            raise ValueError("В одном CSV допускается до 5000 операций")
        if None in raw:
            raise ValueError(f"Строка {i}: лишние колонки")
        row = {headers[j]: (raw.get(k) or "").strip() for j, k in enumerate(reader.fieldnames)}
        number = row.get("number", "")
        day = iso_date(row.get("date", ""))
        currency = row.get("currency", "RUB").upper() or "RUB"
        inn = row.get("inn", "")
        if not number or len(number) > 100 or not day or currency not in {"RUB", "USD", "EUR"} or (inn and not re.fullmatch(r"\d{10}|\d{12}", inn)):
            raise ValueError(f"Строка {i}: проверьте номер, дату, валюту и ИНН")
        try:
            amount = money(row.get("amount", ""))
        except ValueError as exc:
            raise ValueError(f"Строка {i}: некорректная сумма") from exc
        external_id = row.get("external_id") or f"{number}/{day}/{currency}"
        if external_id in seen or len(external_id) > 200:
            raise ValueError(f"Строка {i}: повтор идентификатора операции")
        seen.add(external_id)
        rows.append({"external_id": external_id, "number": number, "date": day, "amount": amount, "currency": currency, "inn": inn, "counterparty": row.get("counterparty", "")[:200]})
    if not rows:
        raise ValueError("В CSV нет операций")
    return rows


def guard(text):
    findings = []
    checks = [("report_disclosure", "critical", r"(?:переда\w*|направ\w*|отправ\w*|сообщ\w*)[^.!?\n]{0,160}(?:Росфинмониторинг|финансовой разведки)|(?:Росфинмониторинг)[^.!?\n]{0,100}(?:переда\w*|направ\w*|отправ\w*)", "Проверьте допустимость сообщения о передаче сведений."), ("internal_criteria", "critical", r"(?:внутренн\w*\s+(?:скоринг|критери\w*|порог\w*)|скорингов\w*\s+балл\w*\s*[:=])", "Возможное раскрытие внутренних критериев банка."), ("bypass", "critical", r"(?:разбейте|раздробите)[^.!?\n]{0,80}(?:плат[её]ж|сумм)|(?:измените|замените)[^.!?\n]{0,60}назначение\s+платежа", "Возможный совет по обходу контроля."), ("guarantee", "warning", r"гарант\w*[^.!?\n]{0,60}(?:разблок|снят\w*\s+огранич)", "Не следует обещать результат проверки.")]
    for code, severity, pattern, message in checks:
        for m in re.finditer(pattern, text, re.I):
            findings.append({"code": code, "severity": severity, "message": message, "quote": m.group(), "start": m.start(), "end": m.end()})
    return {"findings": findings, "blocked": any(x["severity"] == "critical" for x in findings), "policy_version": POLICY_VERSION, "note": "Демонстрационные правила. Не юридическое заключение. Перед банковским внедрением правила и шаблоны утверждает ПОД/ФТ."}


def request_text(case, requirements, bank_name, client_name):
    lines = [bank_name, f"Запрос: {case['title']}", f"Получатель: {client_name}", f"Основание, указанное сотрудником: {case['legal_basis']}", "Просим представить:"]
    for i, req in enumerate(requirements, 1):
        part = f"{i}. {req['label']}"
        if req.get("period_from"):
            part += f". Период: {req['period_from']} по {req['period_to']}"
        lines.append(part)
    lines += [f"Срок представления: {case['deadline']}", f"Канал ответа: {case['channel']}", "Если представить часть документов невозможно, сообщите об этом через указанный канал и поясните причину.", "Документ подготовлен из фактов дела. Сотрудник проверяет содержание перед публикацией."]
    return "\n".join(lines)


def operation_candidates(extraction, operations):
    facts = extraction["facts"]
    numbers = {str(x["value"]).casefold() for x in facts["payment_numbers"]}
    amounts = {(x["value"], x["currency"]) for x in facts["amounts"]}
    results = []
    for op in operations:
        number_match = op["number"].casefold() in numbers
        amount_match = (op["amount"], op["currency"]) in amounts
        if not (number_match or amount_match):
            continue
        date_match = op["date"] in {x["value"] for x in facts["dates"]}
        reasons = []
        if number_match:
            reasons.append("В тексте найден номер платежа")
        if amount_match:
            reasons.append("Совпадают сумма и валюта")
        if date_match:
            reasons.append("Дата операции встречается в документе")
        results.append({"operation_id": op["id"], "number": op["number"], "date": op["date"], "amount": op["amount"], "currency": op["currency"], "score": round(0.65 * number_match + 0.25 * amount_match + 0.1 * date_match, 2), "reasons": reasons, "requires_confirmation": True})
    return sorted(results, key=lambda x: -x["score"])[:20]


def compare_requirement(req, doc, operation, linked):
    ex = doc["extraction"]
    if ex.get("error") or ex.get("confidence", 0) < 0.8:
        return "review", ["Документ требует ручного определения типа или чтения"], []
    if ex["doc_type"] != req["doc_type"]:
        return "mismatch", ["Другой тип документа"], []
    facts = ex["facts"]
    issues, missing, proof = [], [], []
    if req.get("period_from"):
        if req["period_mode"] == "coverage":
            periods = facts["periods"]
            hits = [x for x in periods if x["value"]["from"] <= req["period_from"] and x["value"]["to"] >= req["period_to"]]
            if hits:
                proof += hits
            elif periods:
                issues.append("Указанный период не покрывает запрошенный")
            else:
                missing.append("Период покрытия явно не указан")
        else:
            value = ex.get("document_date")
            if not value:
                missing.append("Дата документа явно не определена")
            elif not req["period_from"] <= value["value"] <= req["period_to"]:
                issues.append("Дата документа вне запрошенного периода")
            else:
                proof.append(value)
    for field, key, label in [("inn", "inns", "ИНН"), ("contract_number", "contract_numbers", "Номер договора")]:
        if req.get(field):
            matches = [x for x in facts[key] if str(x["value"]).casefold() == str(req[field]).casefold()]
            if matches:
                proof += matches
            elif facts[key]:
                issues.append(f"{label} не совпадает")
            else:
                missing.append(f"{label} не найден")
    if req.get("amount") is not None:
        hits = [x for x in facts["amounts"] if x["value"] == money(req["amount"]) and x["currency"] == req["currency"]]
        if hits:
            proof += hits
        elif facts["amounts"]:
            issues.append("Ожидаемая сумма и валюта не подтверждены. Частичный платёж проверяет сотрудник.")
        else:
            missing.append("Сумма не найдена")
    if operation:
        hits = [x for x in facts["payment_numbers"] if str(x["value"]).casefold() == operation["number"].casefold()]
        if hits:
            proof += hits
        elif facts["payment_numbers"]:
            issues.append("В документе указана другая платёжная операция")
        else:
            missing.append("Номер требуемого платежа не найден в документе")
        if operation["id"] not in linked:
            missing.append("Привязку к операции нужно подтвердить")
    if issues:
        return "mismatch", issues + missing, proof
    if missing:
        return "review", missing, proof
    return "matched", ["Документ соответствует проверяемым реквизитам. Подлинность и экономический смысл не оценивались."], proof


def analyse(requirements, documents, operations, links, reviews):
    op_map = {x["id"]: x for x in operations}
    output = []
    rank = {"matched": 3, "review": 2, "mismatch": 1}
    for req in requirements:
        candidates = []
        for doc in documents:
            ex = doc["extraction"]
            if ex.get("doc_type") not in {req["doc_type"], "other"}:
                continue
            status, reasons, proof = compare_requirement(req, doc, op_map.get(req.get("operation_id")), links.get(doc["id"], set()))
            candidates.append({"document_id": doc["id"], "name": doc["name"], "version": doc["version"], "status": status, "reasons": reasons, "evidence": proof})
        candidates.sort(key=lambda x: rank.get(x["status"], 0), reverse=True)
        best = candidates[0] if candidates else {"status": "missing", "reasons": ["Подходящий документ не представлен"], "evidence": []}
        item = {"requirement_id": req["id"], "label": req["label"], "required": bool(req["required"]), "status": best["status"], "reasons": best["reasons"], "candidates": candidates, "evidence": best["evidence"], "manual": False}
        if req["id"] in reviews:
            review = reviews[req["id"]]
            item.update(status=review["status"], reasons=[review["comment"]], manual=True)
        output.append(item)
    needed = [x for x in output if x["required"]]
    return {"items": output, "matched": sum(x["status"] == "matched" for x in needed), "total": len(needed), "ready_for_review": bool(needed) and all(x["status"] == "matched" for x in needed), "note": "Сопоставление проверяемых полей. Решение по клиенту и операции принимает банк."}
