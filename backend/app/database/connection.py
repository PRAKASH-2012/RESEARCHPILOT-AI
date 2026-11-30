"""SQLAlchemy engine/session setup with a SQLite development fallback."""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    pass


def _resolve_database_url() -> str:
    url = settings.database_url.strip()
    if not url:
        sqlite_path = Path(settings.sqlite_path)
        if not sqlite_path.is_absolute():
            sqlite_path = (Path(__file__).resolve().parent.parent.parent / sqlite_path).resolve()
        sqlite_path.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{sqlite_path.as_posix()}"
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DATABASE_URL = _resolve_database_url()
IS_SQLITE = DATABASE_URL.startswith("sqlite")

engine_kwargs: dict = {"pool_pre_ping": True, "future": True}
if IS_SQLITE:
    engine_kwargs["connect_args"] = {"check_same_thread": False, "timeout": 30}

engine = create_engine(DATABASE_URL, **engine_kwargs)

if IS_SQLITE:

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_connection, _connection_record):  # pragma: no cover - driver hook
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=30000")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False, class_=Session)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create tables (SQLite/dev) and seed the demo account."""
    from app.database import models  # noqa: F401  (register models)
    from app.database.migrations import run_migrations
    from app.database.models import User
    from app.utils.security import hash_password

    Base.metadata.create_all(bind=engine)
    run_migrations(engine)
    logger.info("Database ready at %s", DATABASE_URL.rsplit("@", 1)[-1] if "@" in DATABASE_URL else DATABASE_URL)

    db = SessionLocal()
    try:
        demo = db.query(User).filter(User.email == settings.demo_email.lower()).first()
        if demo is None:
            demo = User(
                email=settings.demo_email.lower(),
                full_name="Demo Researcher",
                password_hash=hash_password(settings.demo_password),
                citation_format="APA",
                notification_prefs={"in_app": True, "deadlines": True, "new_papers": True},
            )
            db.add(demo)
            db.commit()
            logger.info("Seeded demo account %s", settings.demo_email)
    finally:
        db.close()


def check_database() -> bool:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:  # pragma: no cover - depends on environment
        logger.exception("Database health check failed")
        return False
