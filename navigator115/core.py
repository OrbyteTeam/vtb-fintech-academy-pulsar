import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
import uuid
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path


@dataclass
class Settings:
    data_dir: Path
    demo: bool = False
    secure_cookie: bool = False
    max_file_bytes: int = 10 * 1024 * 1024
    max_body_bytes: int = 12 * 1024 * 1024
    session_hours: int = 8

    @classmethod
    def env(cls):
        return cls(Path(os.getenv("NAV_DATA_DIR", "./var")).resolve(), os.getenv("NAV_DEMO_MODE", "0") == "1", os.getenv("NAV_SECURE_COOKIE", "0") == "1")


def uid():
    return uuid.uuid4().hex


def now():
    return time.time()


def dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def password_hash(password):
    salt = secrets.token_hex(16)
    value = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 600000).hex()
    return f"pbkdf2_sha256$600000${salt}${value}"


def password_ok(password, encoded):
    try:
        _, count, salt, value = encoded.split("$")
        result = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), int(count)).hex()
        return hmac.compare_digest(result, value)
    except (ValueError, TypeError):
        return False


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


SCHEMA = """
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS banks(id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, bank_id TEXT NOT NULL REFERENCES banks(id), username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('officer','client')), password TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, csrf TEXT NOT NULL, expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS auth_attempts(key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, since REAL NOT NULL);
CREATE TABLE IF NOT EXISTS cases(id TEXT PRIMARY KEY, bank_id TEXT NOT NULL REFERENCES banks(id), client_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, scenario TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'assisted', legal_basis TEXT NOT NULL, channel TEXT NOT NULL, deadline TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', revision INTEGER NOT NULL DEFAULT 1, request_text TEXT NOT NULL DEFAULT '', created REAL NOT NULL, updated REAL NOT NULL);
CREATE INDEX IF NOT EXISTS cases_bank ON cases(bank_id,client_id,status);
CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, external_id TEXT NOT NULL, number TEXT NOT NULL, date TEXT NOT NULL, amount TEXT NOT NULL, currency TEXT NOT NULL, counterparty TEXT NOT NULL DEFAULT '', inn TEXT NOT NULL DEFAULT '', UNIQUE(case_id,external_id));
CREATE TABLE IF NOT EXISTS requirements(id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, label TEXT NOT NULL, doc_type TEXT NOT NULL, period_from TEXT, period_to TEXT, period_mode TEXT NOT NULL DEFAULT 'date', amount TEXT, currency TEXT NOT NULL DEFAULT 'RUB', inn TEXT, contract_number TEXT, operation_id TEXT REFERENCES operations(id), required INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL, version INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, extraction TEXT NOT NULL, created REAL NOT NULL, uploaded_by TEXT NOT NULL REFERENCES users(id), UNIQUE(case_id,name,version));
CREATE TABLE IF NOT EXISTS links(document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, operation_id TEXT NOT NULL REFERENCES operations(id) ON DELETE CASCADE, confirmed_by TEXT NOT NULL REFERENCES users(id), created REAL NOT NULL, PRIMARY KEY(document_id,operation_id));
CREATE TABLE IF NOT EXISTS reviews(case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, revision INTEGER NOT NULL, requirement_id TEXT NOT NULL REFERENCES requirements(id) ON DELETE CASCADE, status TEXT NOT NULL, comment TEXT NOT NULL, actor TEXT NOT NULL REFERENCES users(id), created REAL NOT NULL, PRIMARY KEY(case_id,revision,requirement_id));
CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, actor TEXT NOT NULL REFERENCES users(id), text TEXT NOT NULL, internal INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, bank_id TEXT NOT NULL, case_id TEXT, actor TEXT NOT NULL, kind TEXT NOT NULL, details TEXT NOT NULL, created REAL NOT NULL);
CREATE INDEX IF NOT EXISTS events_case ON events(case_id,id);
CREATE TABLE IF NOT EXISTS work_sessions(id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, actor TEXT NOT NULL REFERENCES users(id), mode TEXT NOT NULL, started REAL NOT NULL, heartbeat REAL NOT NULL, seconds REAL NOT NULL DEFAULT 0, ended REAL);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_session ON work_sessions(actor) WHERE ended IS NULL;
CREATE TABLE IF NOT EXISTS finance(bank_id TEXT PRIMARY KEY REFERENCES banks(id), settings TEXT NOT NULL);
"""


class Store:
    def __init__(self, settings):
        self.settings = settings
        settings.data_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.uploads = settings.data_dir / "documents"
        self.uploads.mkdir(exist_ok=True, mode=0o700)
        self.path = settings.data_dir / "navigator.sqlite3"

    @contextmanager
    def db(self):
        db = sqlite3.connect(self.path, timeout=20)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def init(self):
        with self.db() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(SCHEMA)
        if self.settings.demo:
            self.seed()

    def seed(self):
        with self.db() as db:
            db.execute("INSERT OR IGNORE INTO banks VALUES('demo','Демо-банк (синтетика)')")
            db.execute("INSERT OR IGNORE INTO banks VALUES('second','Другой демо-банк (синтетика)')")
            users = [("officer", "demo", "Сотрудник демо-банка", "officer", "DemoOfficer2026!"), ("client", "demo", "ООО Демо-поставка (синтетика)", "client", "DemoClient2026!"), ("client2", "demo", "ООО Другой клиент (синтетика)", "client", "DemoClientTwo2026!"), ("otherbank", "second", "Сотрудник другого банка", "officer", "DemoOtherBank2026!")]
            for username, bank, name, role, password in users:
                if not db.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
                    db.execute("INSERT INTO users(id,bank_id,username,name,role,password) VALUES(?,?,?,?,?,?)", (uid(), bank, username, name, role, password_hash(password)))


def audit(db, user, kind, case_id=None, **details):
    db.execute("INSERT INTO events(bank_id,case_id,actor,kind,details,created) VALUES(?,?,?,?,?,?)", (user["bank_id"], case_id, user["id"], kind, dumps(details), now()))


def bump(db, case_id):
    db.execute("UPDATE cases SET revision=revision+1,updated=? WHERE id=?", (now(), case_id))
