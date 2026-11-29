import argparse
import getpass
import logging
import os
from pathlib import Path

from navigator115.core import Settings, Store, now, password_hash, uid

logger = logging.getLogger("navigator115.manage")


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description="Управление локальным Навигатором-115")
    sub = parser.add_subparsers(dest="command", required=True)
    user = sub.add_parser("create-user")
    user.add_argument("--username", required=True)
    user.add_argument("--name", required=True)
    user.add_argument("--role", choices=["officer", "client"], required=True)
    user.add_argument("--bank-id", default="bank-1")
    user.add_argument("--bank-name", default="Банк")
    sub.add_parser("init")
    purge = sub.add_parser("purge")
    purge.add_argument("--days", type=int, required=True)
    purge.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    store = Store(Settings.env())
    store.init()
    if args.command == "create-user":
        password = os.getenv("NAV_BOOTSTRAP_PASSWORD") or getpass.getpass("Пароль нового пользователя: ")
        if len(password) < 12:
            parser.error("Пароль должен содержать не менее 12 символов")
        with store.db() as db:
            db.execute("INSERT OR IGNORE INTO banks VALUES(?,?)", (args.bank_id, args.bank_name))
            db.execute("INSERT INTO users(id,bank_id,username,name,role,password) VALUES(?,?,?,?,?,?)", (uid(), args.bank_id, args.username.casefold(), args.name, args.role, password_hash(password)))
        logger.info("Пользователь создан. Пароль в лог не записан.")
    elif args.command == "purge":
        if args.days < 1:
            parser.error("Срок хранения должен быть положительным")
        with store.db() as db:
            values = db.execute("SELECT id FROM cases WHERE status='closed' AND updated<?", (now() - args.days * 86400,)).fetchall()
            logger.info("Закрытых дел, подходящих под политику удаления: %s", len(values))
            if args.apply:
                for value in values:
                    for doc in db.execute("SELECT path FROM documents WHERE case_id=?", (value[0],)).fetchall():
                        path = Path(doc[0]).resolve()
                        if path.parent == store.uploads.resolve():
                            path.unlink(missing_ok=True)
                    db.execute("DELETE FROM events WHERE case_id=?", (value[0],))
                    db.execute("DELETE FROM cases WHERE id=?", (value[0],))
                logger.info("Данные выбранных дел удалены. Резервные копии обслуживаются отдельно.")
    else:
        logger.info("База данных инициализирована: %s", store.path)


if __name__ == "__main__":
    main()
