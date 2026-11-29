import csv
import hashlib
import io
import json
import logging
import math
import re
import secrets
import sqlite3
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from navigator115 import __version__
from navigator115.core import Settings, Store, audit, bump, dumps, now, password_hash, password_ok, token_hash, uid
from navigator115.documents import POLICY_VERSION, analyse, extract_isolated, facts_from_text, guard, operation_candidates, parse_operations, request_text, validate_file
from navigator115.models import CaseDetails, CaseInput, Comment, DocType, Finance, Heartbeat, Link, Login, NewClient, Requirement, Review, TextInput, Transition

logger = logging.getLogger("navigator115")
ROOT = Path(__file__).resolve().parent
PARSERS = threading.BoundedSemaphore(2)
STATUS_NAMES = {"draft": "Черновик", "sent": "Запрос опубликован", "in_progress": "Подготовка ответа", "submitted": "Ответ представлен", "needs_info": "Нужно уточнение", "closed": "Рассмотрение завершено"}


class BodyLimitMiddleware:
    """Bound actual ASGI bytes, including requests without Content-Length."""

    def __init__(self, app, limit):
        self.app, self.limit = app, limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] in {"GET", "HEAD", "OPTIONS"}:
            return await self.app(scope, receive, send)
        headers = dict(scope.get("headers", []))
        try:
            declared = int(headers.get(b"content-length", b"0"))
        except ValueError:
            return await JSONResponse({"detail": "Некорректный размер запроса"}, status_code=400)(scope, receive, send)
        if declared < 0 or declared > self.limit:
            return await JSONResponse({"detail": "Превышен размер запроса"}, status_code=413)(scope, receive, send)
        messages, total = [], 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            total += len(message.get("body", b""))
            if total > self.limit:
                return await JSONResponse({"detail": "Превышен размер запроса"}, status_code=413)(scope, receive, send)
            messages.append(message)
            if not message.get("more_body", False):
                break
        index = 0

        async def bounded_receive():
            nonlocal index
            if index < len(messages):
                message = messages[index]
                index += 1
                return message
            return await receive()

        await self.app(scope, bounded_receive, send)


def public_user(user):
    return {k: user[k] for k in ("id", "bank_id", "username", "name", "role")}


def rows(db, sql, args=()):
    return [dict(x) for x in db.execute(sql, args).fetchall()]


def create_app(settings=None):
    settings = settings or Settings.env()
    store = Store(settings)

    @asynccontextmanager
    async def lifespan(app):
        store.init()
        yield

    app = FastAPI(title="Навигатор-115: рабочее место", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url="/api/openapi.json")
    app.state.store = store

    @app.middleware("http")
    async def protect(request, call_next):
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            if origin and urlparse(origin).netloc != request.headers.get("host"):
                return JSONResponse({"detail": "Недопустимый источник запроса"}, status_code=403)
            try:
                length = int(request.headers.get("content-length", "0"))
            except ValueError:
                return JSONResponse({"detail": "Некорректный размер запроса"}, status_code=400)
            if length > settings.max_body_bytes:
                return JSONResponse({"detail": "Превышен размер запроса"}, status_code=413)
            if request.headers.get("transfer-encoding"):
                return JSONResponse({"detail": "Потоковая загрузка не поддерживается. Передайте файл с Content-Length."}, status_code=411)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    app.add_middleware(BodyLimitMiddleware, limit=settings.max_body_bytes)

    def user(request: Request):
        token = request.cookies.get("nav_session", "")
        with store.db() as db:
            value = db.execute("SELECT u.*,s.csrf FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1", (token_hash(token), now())).fetchone()
        if not value:
            raise HTTPException(401, "Войдите в систему")
        value = dict(value)
        if request.method not in {"GET", "HEAD"} and not secrets.compare_digest(request.headers.get("x-csrf-token", ""), value["csrf"]):
            raise HTTPException(403, "Не прошла проверка CSRF. Обновите страницу.")
        return value

    def officer(current=Depends(user)):
        if current["role"] != "officer":
            raise HTTPException(403, "Действие доступно сотруднику банка")
        return current

    def case_for(db, case_id, current):
        value = db.execute("SELECT * FROM cases WHERE id=? AND bank_id=?", (case_id, current["bank_id"])).fetchone()
        if not value or (current["role"] == "client" and (value["client_id"] != current["id"] or value["status"] == "draft")):
            raise HTTPException(404, "Дело не найдено")
        return dict(value)

    def editable(case):
        if case["status"] == "closed":
            raise HTTPException(409, "Закрытое дело нельзя изменять")

    def require_operation(db, operation_id, case_id):
        if operation_id and not db.execute("SELECT 1 FROM operations WHERE id=? AND case_id=?", (operation_id, case_id)).fetchone():
            raise HTTPException(422, "Операция не относится к этому делу")

    def insert_requirements(db, case_id, requirements):
        for req in requirements:
            data = req.model_dump(mode="json")
            require_operation(db, data.get("operation_id"), case_id)
            db.execute("INSERT INTO requirements(id,case_id,label,doc_type,period_from,period_to,period_mode,amount,currency,inn,contract_number,operation_id,required) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", (uid(), case_id, data["label"], data["doc_type"], data["period_from"], data["period_to"], data["period_mode"], data["amount"], data["currency"], data["inn"], data["contract_number"], data["operation_id"], int(data["required"])))

    def compose_request(db, case):
        reqs = rows(db, "SELECT * FROM requirements WHERE case_id=? ORDER BY rowid", (case["id"],))
        for req in reqs:
            if req["operation_id"]:
                op = db.execute("SELECT * FROM operations WHERE id=?", (req["operation_id"],)).fetchone()
                req["label"] += f". Платёж № {op['number']} от {op['date']}, {op['amount']} {op['currency']}"
        bank_name = db.execute("SELECT name FROM banks WHERE id=?", (case["bank_id"],)).fetchone()[0]
        client_name = db.execute("SELECT name FROM users WHERE id=?", (case["client_id"],)).fetchone()[0]
        return request_text(case, reqs, bank_name, client_name)

    def payload(db, case, current):
        reqs = rows(db, "SELECT * FROM requirements WHERE case_id=? ORDER BY rowid", (case["id"],))
        ops = rows(db, "SELECT * FROM operations WHERE case_id=? ORDER BY date,number", (case["id"],))
        docs = rows(db, "SELECT * FROM documents WHERE case_id=? ORDER BY created", (case["id"],))
        for doc in docs:
            doc.pop("path", None)
            doc["extraction"] = json.loads(doc["extraction"])
        active = [x for x in docs if x["active"]]
        link_rows = rows(db, "SELECT l.* FROM links l JOIN documents d ON d.id=l.document_id WHERE d.case_id=? AND d.active=1", (case["id"],))
        links = {}
        for link in link_rows:
            links.setdefault(link["document_id"], set()).add(link["operation_id"])
        reviews = {x["requirement_id"]: x for x in rows(db, "SELECT * FROM reviews WHERE case_id=? AND revision=?", (case["id"], case["revision"]))}
        analysis = analyse(reqs, active, ops, links, reviews)
        for doc in active:
            doc["suggestions"] = operation_candidates(doc["extraction"], ops)
            doc["links"] = sorted(links.get(doc["id"], set()))
        if current["role"] == "officer" and case["mode"] == "manual":
            analysis = {"disabled": True, "note": "Режим ручной обработки. Автоматическая матрица скрыта для сравнения процесса."}
            for doc in docs:
                doc["extraction"] = {"doc_type": "other", "warnings": [], "facts": {}}
                doc["suggestions"] = []
        comments = rows(db, "SELECT c.*,u.name AS author FROM comments c JOIN users u ON u.id=c.actor WHERE c.case_id=? AND (?=1 OR c.internal=0) ORDER BY c.created", (case["id"], int(current["role"] == "officer")))
        events = rows(db, "SELECT e.*,u.name AS author FROM events e LEFT JOIN users u ON u.id=e.actor WHERE e.case_id=? AND e.bank_id=? ORDER BY e.id", (case["id"], current["bank_id"])) if current["role"] == "officer" else []
        for event in events:
            event["details"] = json.loads(event["details"])
        result = {**case, "requirements": reqs, "operations": ops, "documents": docs, "links": link_rows, "analysis": analysis, "comments": comments, "events": events, "status_name": STATUS_NAMES[case["status"]]}
        return result

    @app.get("/api/health")
    def health():
        return {"status": "ok", "version": __version__, "demo": settings.demo, "policy_version": POLICY_VERSION}

    @app.post("/api/login")
    def login(data: Login, request: Request, response: Response):
        if request.headers.get("x-requested-with") != "Navigator115":
            raise HTTPException(403, "Некорректный запрос входа")
        key = token_hash(data.username.casefold() + "|" + (request.client.host if request.client else "local"))
        with store.db() as db:
            attempt = db.execute("SELECT * FROM auth_attempts WHERE key=?", (key,)).fetchone()
            if attempt and now() - attempt["since"] < 900 and attempt["attempts"] >= 5:
                raise HTTPException(429, "Слишком много попыток. Повторите через 15 минут.")
            value = db.execute("SELECT * FROM users WHERE username=? AND active=1", (data.username.casefold(),)).fetchone()
            valid = password_ok(data.password, value["password"] if value else "")
            if not valid:
                if attempt and now() - attempt["since"] < 900:
                    db.execute("UPDATE auth_attempts SET attempts=attempts+1 WHERE key=?", (key,))
                else:
                    db.execute("INSERT OR REPLACE INTO auth_attempts VALUES(?,1,?)", (key, now()))
                db.commit()
                raise HTTPException(401, "Неверный логин или пароль")
            db.execute("DELETE FROM auth_attempts WHERE key=?", (key,))
            db.execute("DELETE FROM sessions WHERE expires<?", (now(),))
            token, csrf = secrets.token_urlsafe(40), secrets.token_urlsafe(32)
            db.execute("INSERT INTO sessions VALUES(?,?,?,?)", (token_hash(token), value["id"], csrf, now() + settings.session_hours * 3600))
        response.set_cookie("nav_session", token, httponly=True, secure=settings.secure_cookie, samesite="strict", max_age=settings.session_hours * 3600, path="/")
        return {**public_user(value), "csrf": csrf}

    @app.get("/api/me")
    def me(current=Depends(user)):
        return {**public_user(current), "csrf": current["csrf"]}

    @app.post("/api/logout")
    def logout(request: Request, response: Response, current=Depends(user)):
        with store.db() as db:
            db.execute("DELETE FROM sessions WHERE token=?", (token_hash(request.cookies.get("nav_session", "")),))
        response.delete_cookie("nav_session", path="/")
        return {"ok": True}

    @app.get("/api/clients")
    def clients(current=Depends(officer)):
        with store.db() as db:
            return rows(db, "SELECT id,name,username FROM users WHERE bank_id=? AND role='client' AND active=1 ORDER BY name", (current["bank_id"],))

    @app.post("/api/clients", status_code=201)
    def new_client(data: NewClient, current=Depends(officer)):
        with store.db() as db:
            client_id = uid()
            try:
                db.execute("INSERT INTO users(id,bank_id,username,name,role,password) VALUES(?,?,?,?,'client',?)", (client_id, current["bank_id"], data.username.casefold(), data.name, password_hash(data.password)))
            except sqlite3.IntegrityError:
                raise HTTPException(409, "Логин уже занят")
            audit(db, current, "client_created", client_id=client_id)
            return {"id": client_id, "name": data.name, "username": data.username.casefold()}

    @app.get("/api/cases")
    def case_list(current=Depends(user)):
        with store.db() as db:
            query = "SELECT c.*,u.name AS client_name FROM cases c JOIN users u ON u.id=c.client_id WHERE c.bank_id=?"
            args = [current["bank_id"]]
            if current["role"] == "client":
                query += " AND c.client_id=? AND c.status<>'draft'"
                args.append(current["id"])
            values = rows(db, query + " ORDER BY c.updated DESC", args)
            for value in values:
                value["status_name"] = STATUS_NAMES[value["status"]]
            return values

    @app.post("/api/cases", status_code=201)
    def new_case(data: CaseInput, current=Depends(officer)):
        with store.db() as db:
            client = db.execute("SELECT 1 FROM users WHERE id=? AND bank_id=? AND role='client' AND active=1", (data.client_id, current["bank_id"])).fetchone()
            if not client:
                raise HTTPException(422, "Выберите клиента своего банка")
            case_id = uid()
            db.execute("INSERT INTO cases(id,bank_id,client_id,title,scenario,mode,legal_basis,channel,deadline,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)", (case_id, current["bank_id"], data.client_id, data.title, data.scenario, data.mode, data.legal_basis, data.channel, data.deadline.isoformat(), now(), now()))
            insert_requirements(db, case_id, data.requirements)
            case = case_for(db, case_id, current)
            db.execute("UPDATE cases SET request_text=? WHERE id=?", (compose_request(db, case), case_id))
            audit(db, current, "case_created", case_id, mode=data.mode)
            return {"id": case_id}

    @app.get("/api/cases/{case_id}")
    def case_detail(case_id: str, current=Depends(user)):
        with store.db() as db:
            return payload(db, case_for(db, case_id, current), current)

    @app.put("/api/cases/{case_id}/requirements")
    def update_requirements(case_id: str, data: list[Requirement], current=Depends(officer)):
        if not 1 <= len(data) <= 30:
            raise HTTPException(422, "Нужно от 1 до 30 требований")
        with store.db() as db:
            case = case_for(db, case_id, current)
            if case["status"] != "draft":
                raise HTTPException(409, "Менять требования можно только до публикации запроса")
            for req in data:
                require_operation(db, req.operation_id, case_id)
            db.execute("DELETE FROM requirements WHERE case_id=?", (case_id,))
            insert_requirements(db, case_id, data)
            bump(db, case_id)
            db.execute("UPDATE cases SET request_text=? WHERE id=?", (compose_request(db, case), case_id))
            audit(db, current, "requirements_updated", case_id, count=len(data))
        return {"ok": True}

    @app.patch("/api/cases/{case_id}")
    def edit_case(case_id: str, data: CaseDetails, current=Depends(officer)):
        with store.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case = case_for(db, case_id, current)
            if case["status"] != "draft":
                raise HTTPException(409, "Реквизиты запроса меняются только в черновике")
            db.execute("UPDATE cases SET title=?,scenario=?,mode=?,legal_basis=?,channel=?,deadline=? WHERE id=?", (data.title, data.scenario, data.mode, data.legal_basis, data.channel, data.deadline.isoformat(), case_id))
            bump(db, case_id)
            case = case_for(db, case_id, current)
            db.execute("UPDATE cases SET request_text=? WHERE id=?", (compose_request(db, case), case_id))
            audit(db, current, "request_updated", case_id)
        return {"ok": True}

    @app.post("/api/guard")
    def check_guard(data: TextInput, current=Depends(officer)):
        return guard(data.text)

    @app.post("/api/cases/{case_id}/transition")
    def transition(case_id: str, data: Transition, current=Depends(user)):
        with store.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case = case_for(db, case_id, current)
            allowed = {"officer": {"draft": {"sent"}, "submitted": {"needs_info", "closed"}, "needs_info": {"closed"}}, "client": {"sent": {"in_progress", "submitted"}, "in_progress": {"submitted"}, "needs_info": {"submitted"}}}
            if data.expected_revision is not None and data.expected_revision != case["revision"]:
                raise HTTPException(409, "Версия дела изменилась. Обновите страницу и проверьте новые документы.")
            if data.status == "closed" and data.expected_revision is None:
                raise HTTPException(422, "Для завершения укажите проверенную ревизию дела")
            if data.status not in allowed.get(current["role"], {}).get(case["status"], set()):
                raise HTTPException(409, "Недопустимый переход статуса для этой роли")
            if data.status == "sent":
                if not data.policy_ack:
                    raise HTTPException(422, "Сотрудник должен подтвердить проверку текста")
                checks = guard(case["request_text"])
                if checks["blocked"]:
                    raise HTTPException(422, "В запросе есть критические замечания стража. Измените поля конструктора.")
            if data.status in {"needs_info", "closed"} and len(data.text.strip()) < 3:
                raise HTTPException(422, "Добавьте комментарий сотрудника")
            if data.status == "needs_info" and guard(data.text)["blocked"]:
                raise HTTPException(422, "В уточнении есть критические замечания стража")
            if data.status == "submitted" and not db.execute("SELECT 1 FROM documents WHERE case_id=? AND active=1", (case_id,)).fetchone():
                raise HTTPException(422, "Сначала добавьте документы")
            db.execute("UPDATE cases SET status=?,updated=? WHERE id=?", (data.status, now(), case_id))
            if data.text:
                db.execute("INSERT INTO comments VALUES(?,?,?,?,0,?)", (uid(), case_id, current["id"], data.text, now()))
            audit(db, current, "status_changed", case_id, previous=case["status"], status=data.status, revision=case["revision"])
        return {"ok": True}

    @app.post("/api/cases/{case_id}/comments")
    def add_comment(case_id: str, data: Comment, current=Depends(user)):
        if data.internal and current["role"] != "officer":
            raise HTTPException(403, "Внутренние комментарии доступны сотруднику")
        with store.db() as db:
            case_for(db, case_id, current)
            db.execute("INSERT INTO comments VALUES(?,?,?,?,?,?)", (uid(), case_id, current["id"], data.text, int(data.internal), now()))
            audit(db, current, "comment_added", case_id, internal=data.internal)
        return {"ok": True}

    @app.post("/api/cases/{case_id}/operations")
    def import_operations(case_id: str, file: UploadFile, current=Depends(officer)):
        with store.db() as db:
            editable(case_for(db, case_id, current))
        data = file.file.read(2 * 1024 * 1024 + 1)
        if len(data) > 2 * 1024 * 1024:
            raise HTTPException(413, "CSV превышает 2 МБ")
        try:
            values = parse_operations(data)
        except (ValueError, UnicodeError, csv.Error) as exc:
            raise HTTPException(422, str(exc))
        with store.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case = case_for(db, case_id, current)
            editable(case)
            added = 0
            for row in values:
                existing = db.execute("SELECT * FROM operations WHERE case_id=? AND external_id=?", (case_id, row["external_id"])).fetchone()
                if existing:
                    if any(existing[k] != row[k] for k in row):
                        raise HTTPException(409, "Идентификатор уже существует с другими реквизитами. Загрузите исправление как отдельную операцию.")
                    continue
                db.execute("INSERT INTO operations VALUES(?,?,?,?,?,?,?,?,?)", (uid(), case_id, row["external_id"], row["number"], row["date"], row["amount"], row["currency"], row["counterparty"], row["inn"]))
                added += 1
            if added:
                bump(db, case_id)
            audit(db, current, "operations_imported", case_id, added=added, skipped=len(values) - added)
        return {"added": added, "skipped": len(values) - added}

    @app.post("/api/cases/{case_id}/documents", status_code=201)
    def upload(case_id: str, file: UploadFile, current=Depends(user)):
        with store.db() as db:
            editable(case_for(db, case_id, current))
            if db.execute("SELECT COUNT(*) FROM documents WHERE case_id=?", (case_id,)).fetchone()[0] >= 100:
                raise HTTPException(422, "В деле допускается до 100 версий документов")
        data = file.file.read(settings.max_file_bytes + 1)
        if not data or len(data) > settings.max_file_bytes:
            raise HTTPException(413, "Пустой файл или размер больше 10 МБ")
        name = re.sub(r"[\x00-\x1f\x7f]", "", Path((file.filename or "document").replace("\\", "/")).name)[:200]
        try:
            suffix = validate_file(name, data)
        except ValueError as exc:
            raise HTTPException(422, str(exc))
        digest, document_id = hashlib.sha256(data).hexdigest(), uid()
        path = store.uploads / (document_id + suffix)
        with path.open("xb") as handle:
            handle.write(data)
        path.chmod(0o600)
        try:
            with PARSERS:
                extraction = extract_isolated(path)
        except ValueError as exc:
            extraction = {**facts_from_text(""), "error": str(exc)}
        inserted = False
        try:
            with store.db() as db:
                db.execute("BEGIN IMMEDIATE")
                editable(case_for(db, case_id, current))
                same = db.execute("SELECT id FROM documents WHERE case_id=? AND name=? AND sha256=? AND active=1", (case_id, name, digest)).fetchone()
                if same:
                    return {"id": same["id"], "duplicate": True}
                if db.execute("SELECT COUNT(*) FROM documents WHERE case_id=?", (case_id,)).fetchone()[0] >= 100:
                    raise HTTPException(422, "В деле допускается до 100 версий документов")
                version = db.execute("SELECT COALESCE(MAX(version),0)+1 FROM documents WHERE case_id=? AND name=?", (case_id, name)).fetchone()[0]
                db.execute("UPDATE documents SET active=0 WHERE case_id=? AND name=?", (case_id, name))
                db.execute("INSERT INTO documents VALUES(?,?,?,?,?,?,1,?,?,?)", (document_id, case_id, name, str(path), digest, version, dumps(extraction), now(), current["id"]))
                bump(db, case_id)
                audit(db, current, "document_uploaded", case_id, document_id=document_id, version=version, sha256=digest)
                inserted = True
            return {"id": document_id, "version": version, "warnings": extraction.get("warnings", []), "error": extraction.get("error")}
        finally:
            if not inserted:
                path.unlink(missing_ok=True)

    def document_for(db, document_id, current):
        doc = db.execute("SELECT * FROM documents WHERE id=?", (document_id,)).fetchone()
        if not doc:
            raise HTTPException(404, "Документ не найден")
        case = case_for(db, doc["case_id"], current)
        return dict(doc), case

    @app.get("/api/documents/{document_id}/download")
    def download(document_id: str, current=Depends(user)):
        with store.db() as db:
            doc, case = document_for(db, document_id, current)
            audit(db, current, "document_downloaded", case["id"], document_id=document_id)
        return FileResponse(doc["path"], media_type="application/octet-stream", filename=doc["name"], headers={"Cache-Control": "no-store"})

    @app.patch("/api/documents/{document_id}/type")
    def change_type(document_id: str, data: DocType, current=Depends(officer)):
        with store.db() as db:
            doc, case = document_for(db, document_id, current)
            editable(case)
            ex = json.loads(doc["extraction"])
            ex.update(doc_type=data.doc_type, confidence=1.0, manual_type=True)
            db.execute("UPDATE documents SET extraction=? WHERE id=?", (dumps(ex), document_id))
            bump(db, case["id"])
            audit(db, current, "document_type_corrected", case["id"], document_id=document_id, doc_type=data.doc_type)
            db.execute("INSERT INTO comments VALUES(?,?,?,?,1,?)", (uid(), case["id"], current["id"], data.comment, now()))
        return {"ok": True}

    @app.post("/api/documents/{document_id}/links")
    def confirm_link(document_id: str, data: Link, current=Depends(user)):
        with store.db() as db:
            doc, case = document_for(db, document_id, current)
            editable(case)
            if not doc["active"]:
                raise HTTPException(409, "Выберите актуальную версию файла")
            require_operation(db, data.operation_id, case["id"])
            existed = db.execute("SELECT 1 FROM links WHERE document_id=? AND operation_id=?", (document_id, data.operation_id)).fetchone()
            if not existed:
                db.execute("INSERT INTO links VALUES(?,?,?,?)", (document_id, data.operation_id, current["id"], now()))
                bump(db, case["id"])
                audit(db, current, "operation_linked", case["id"], document_id=document_id, operation_id=data.operation_id)
        return {"ok": True}

    @app.delete("/api/documents/{document_id}/links/{operation_id}")
    def unlink(document_id: str, operation_id: str, current=Depends(user)):
        with store.db() as db:
            doc, case = document_for(db, document_id, current)
            editable(case)
            count = db.execute("DELETE FROM links WHERE document_id=? AND operation_id=?", (document_id, operation_id)).rowcount
            if count:
                bump(db, case["id"])
                audit(db, current, "operation_unlinked", case["id"], document_id=document_id, operation_id=operation_id)
        return {"ok": True}

    @app.post("/api/cases/{case_id}/reviews/{requirement_id}")
    def review(case_id: str, requirement_id: str, data: Review, current=Depends(officer)):
        with store.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case = case_for(db, case_id, current)
            editable(case)
            if data.expected_revision != case["revision"]:
                raise HTTPException(409, "Документы изменились. Обновите страницу перед сохранением проверки.")
            if not db.execute("SELECT 1 FROM requirements WHERE id=? AND case_id=?", (requirement_id, case_id)).fetchone():
                raise HTTPException(404, "Пункт запроса не найден")
            db.execute("INSERT OR REPLACE INTO reviews VALUES(?,?,?,?,?,?,?)", (case_id, case["revision"], requirement_id, data.status, data.comment, current["id"], now()))
            audit(db, current, "review_saved", case_id, requirement_id=requirement_id, revision=case["revision"], status=data.status)
        return {"ok": True}

    @app.get("/api/cases/{case_id}/followup")
    def followup(case_id: str, current=Depends(officer)):
        with store.db() as db:
            case = case_for(db, case_id, current)
            if case["mode"] == "manual":
                return {"text": "", "note": "В ручном режиме сформулируйте уточнение самостоятельно."}
            value = payload(db, case, current)["analysis"]
        lines = ["Просим уточнить или дополнить представленный ответ:"]
        for item in value["items"]:
            if item["required"] and item["status"] != "matched":
                lines.append(f"• {item['label']}: {'; '.join(item['reasons'])}")
        if len(lines) == 1:
            return {"text": "", "note": "Проверяемые поля сопоставлены. Дополнительные вопросы определяет сотрудник."}
        lines.append(f"Направьте ответ через канал: {case['channel']}. Если документ представить невозможно, поясните причину.")
        return {"text": "\n".join(lines), "policy_version": POLICY_VERSION, "guard": guard("\n".join(lines))}

    @app.get("/api/cases/{case_id}/request.docx")
    def request_docx(case_id: str, current=Depends(user)):
        from docx import Document
        with store.db() as db:
            case = case_for(db, case_id, current)
            audit(db, current, "request_exported", case_id)
        doc = Document()
        doc.add_heading("Запрос документов", 0)
        for line in case["request_text"].splitlines():
            doc.add_paragraph(line)
        doc.add_paragraph(f"Идентификатор дела: {case_id}. Версия правил конструктора: {POLICY_VERSION}.")
        buf = io.BytesIO()
        doc.save(buf)
        return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document", headers={"Content-Disposition": 'attachment; filename="bank-request.docx"'})

    @app.post("/api/cases/{case_id}/work/start")
    def work_start(case_id: str, current=Depends(officer)):
        with store.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case = case_for(db, case_id, current)
            editable(case)
            active = db.execute("SELECT * FROM work_sessions WHERE actor=? AND ended IS NULL", (current["id"],)).fetchone()
            if active:
                if now() - active["heartbeat"] < 90:
                    raise HTTPException(409, "Сначала завершите предыдущую сессию работы")
                db.execute("UPDATE work_sessions SET ended=heartbeat WHERE id=?", (active["id"],))
            session_id = uid()
            db.execute("INSERT INTO work_sessions(id,case_id,actor,mode,started,heartbeat) VALUES(?,?,?,?,?,?)", (session_id, case_id, current["id"], case["mode"], now(), now()))
        return {"id": session_id, "seconds": 0, "mode": case["mode"]}

    def tick(session_id, data, current, end=False):
        with store.db() as db:
            row = db.execute("SELECT * FROM work_sessions WHERE id=? AND actor=? AND ended IS NULL", (session_id, current["id"])).fetchone()
            if not row:
                raise HTTPException(404, "Сессия не найдена или завершена")
            case_for(db, row["case_id"], current)
            elapsed = max(0, now() - row["heartbeat"])
            increment = elapsed if data.active and elapsed <= 30 else 0
            total = row["seconds"] + increment
            db.execute("UPDATE work_sessions SET seconds=?,heartbeat=?,ended=? WHERE id=?", (total, now(), now() if end else None, session_id))
            if end:
                audit(db, current, "work_recorded", row["case_id"], mode=row["mode"], seconds=round(total, 2))
        return {"id": session_id, "seconds": round(total, 2), "ended": end}

    @app.post("/api/work/{session_id}/heartbeat")
    def heartbeat(session_id: str, data: Heartbeat, current=Depends(officer)):
        return tick(session_id, data, current)

    @app.post("/api/work/{session_id}/stop")
    def work_stop(session_id: str, data: Heartbeat, current=Depends(officer)):
        return tick(session_id, data, current, end=True)

    def metrics_value(current):
        with store.db() as db:
            cases = rows(db, "SELECT * FROM cases WHERE bank_id=?", (current["bank_id"],))
            sessions = rows(db, "SELECT w.* FROM work_sessions w JOIN cases c ON c.id=w.case_id WHERE c.bank_id=? AND w.ended IS NOT NULL", (current["bank_id"],))
            events = rows(db, "SELECT kind,details FROM events WHERE bank_id=?", (current["bank_id"],))
            finance_row = db.execute("SELECT settings FROM finance WHERE bank_id=?", (current["bank_id"],)).fetchone()
        config = Finance.model_validate_json(finance_row[0]) if finance_row else Finance()
        grouped = {"manual": {}, "assisted": {}}
        closed = {x["id"] for x in cases if x["status"] == "closed"}
        for session in sessions:
            if session["case_id"] in closed:
                bucket = grouped[session["mode"]]
                bucket[session["case_id"]] = bucket.get(session["case_id"], 0) + session["seconds"]
        stats = {mode: {"cases": len(values), "mean_minutes": round(sum(values.values()) / len(values) / 60, 3) if values else None} for mode, values in grouped.items()}
        corrections = sum(x["kind"] in {"review_saved", "document_type_corrected"} for x in events)
        followups = sum(x["kind"] == "status_changed" and json.loads(x["details"]).get("status") == "needs_info" for x in events)
        basis = "insufficient"
        before, after = stats["manual"]["mean_minutes"], stats["assisted"]["mean_minutes"]
        if config.use_assumptions:
            before, after = config.baseline_minutes, config.assisted_minutes
            if before is not None and after is not None:
                basis = "assumptions"
        elif before is not None and after is not None:
            basis = "observations"
        cfg = config.model_dump(mode="json")
        recurring = float(config.license + config.infrastructure + config.internal_support)
        upfront = float(config.integration + config.equipment)
        result = {"basis": basis, "annual_benefit": None, "first_year_cost": round(recurring + upfront, 2), "annual_recurring": round(recurring, 2), "upfront": round(upfront, 2), "first_year_net": None, "roi": None, "payback_months": None, "vendor_margin": None}
        if basis != "insufficient" and config.hourly_cost is not None:
            benefit = config.annual_cases * (float(before) - float(after)) / 60 * float(config.hourly_cost)
            net = benefit - recurring - upfront
            result.update(annual_benefit=round(benefit, 2), first_year_net=round(net, 2), roi=round(net / (recurring + upfront), 4) if recurring + upfront > 0 else None, payback_months=round(upfront / (benefit - recurring) * 12, 2) if benefit > recurring else None)
        if config.vendor_support is not None and config.vendor_core_share is not None:
            result["vendor_margin"] = float(config.license - config.vendor_support - config.vendor_core_share)
        return {"cases": len(cases), "closed": len(closed), "recorded_minutes": round(sum(x["seconds"] for x in sessions) / 60, 2), "followups": followups, "reviews": corrections, "groups": stats, "settings": cfg, "forecast": result, "note": "Замеры отражают зарегистрированную работу, а не причинный эффект. Финансовая оценка требует сопоставимых дел. Ожидание свыше 30 секунд без heartbeat не засчитывается. Амортизация повторно не вычитается."}

    @app.get("/api/metrics")
    def metrics(current=Depends(officer)):
        return metrics_value(current)

    @app.put("/api/metrics/settings")
    def save_finance(data: Finance, current=Depends(officer)):
        with store.db() as db:
            db.execute("INSERT OR REPLACE INTO finance VALUES(?,?)", (current["bank_id"], data.model_dump_json()))
            audit(db, current, "finance_updated")
        return metrics_value(current)

    @app.get("/api/metrics/export.csv")
    def export_metrics(current=Depends(officer)):
        result = metrics_value(current)
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["metric", "value", "basis"])
        for key in ("cases", "closed", "recorded_minutes", "followups", "reviews"):
            writer.writerow([key, result[key], "observed"])
        for mode, value in result["groups"].items():
            writer.writerow([mode + "_cases", value["cases"], "observed"])
            writer.writerow([mode + "_mean_minutes", value["mean_minutes"], "observed"])
        for key, value in result["forecast"].items():
            if key != "basis":
                writer.writerow([key, value, result["forecast"]["basis"]])
        return Response(("\ufeff" + buf.getvalue()).encode(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="navigator-metrics.csv"'})

    @app.get("/api/examples")
    def examples(current=Depends(user)):
        if not settings.demo:
            raise HTTPException(404)
        return [p.name for p in sorted((ROOT.parent / "examples").glob("*")) if p.is_file()]

    @app.post("/api/demo/case", status_code=201)
    def demo_case(current=Depends(officer)):
        from datetime import date, timedelta
        if not settings.demo:
            raise HTTPException(404)
        with store.db() as db:
            client = db.execute("SELECT id FROM users WHERE username='client' AND bank_id=?", (current["bank_id"],)).fetchone()
        if not client:
            raise HTTPException(404)
        value = CaseInput(client_id=client[0], title="Синтетика: документы по платежу №52", scenario="doc_request", legal_basis="Демонстрационное основание. Перед внедрением заменить утверждённым текстом банка.", channel="Ответ в этом деле, раздел «Документы»", deadline=date.today() + timedelta(days=14), requirements=[Requirement(label="Договор №17", doc_type="contract", contract_number="17"), Requirement(label="Акт за ноябрь 2026 года", doc_type="act", period_from=date(2026, 11, 1), period_to=date(2026, 11, 30))])
        result = new_case(value, current)
        with store.db() as db:
            op_id = uid()
            db.execute("INSERT INTO operations VALUES(?,?,?,?,?,?,?,?,?)", (op_id, result["id"], "demo-52", "52", "2026-11-20", "150000.00", "RUB", "ООО Демо-поставка (синтетика)", ""))
            db.execute("UPDATE requirements SET operation_id=? WHERE case_id=?", (op_id, result["id"]))
            case = case_for(db, result["id"], current)
            db.execute("UPDATE cases SET request_text=? WHERE id=?", (compose_request(db, case), result["id"]))
            audit(db, current, "operations_imported", result["id"], added=1, synthetic=True)
        return result

    @app.get("/api/examples/{name}")
    def example(name: str, current=Depends(user)):
        if not settings.demo or name != Path(name).name:
            raise HTTPException(404)
        path = ROOT.parent / "examples" / name
        if not path.is_file():
            raise HTTPException(404)
        return FileResponse(path, filename=name, media_type="application/octet-stream")

    app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
    legacy = ROOT.parent / "mvp" / "prototype"
    if legacy.is_dir():
        app.mount("/legacy", StaticFiles(directory=legacy, html=True), name="legacy")

    @app.get("/")
    def index():
        return FileResponse(ROOT / "static" / "index.html", headers={"Cache-Control": "no-store"})

    return app


app = create_app()
