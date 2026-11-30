"""Small, dependency-free schema migration runner.

The project started with ``Base.metadata.create_all`` and no Alembic.  The
advanced research suite adds both new tables (created by ``create_all``) and
two columns on the existing ``papers`` table.  This runner applies only those
additive changes and records each version in ``schema_migrations`` so the same
database can be upgraded safely more than once.

It intentionally avoids destructive changes: every migration is idempotent and
works on SQLite and PostgreSQL.
"""
from __future__ import annotations

import logging
from datetime import datetime

from sqlalchemy import Engine, inspect, text

logger = logging.getLogger(__name__)


def _column_names(connection, table: str) -> set[str]:
    try:
        return {column["name"] for column in inspect(connection).get_columns(table)}
    except Exception:
        return set()


def _add_paper_index_metadata(connection) -> None:
    columns = _column_names(connection, "papers")
    if "chunk_count" not in columns:
        connection.execute(text("ALTER TABLE papers ADD COLUMN chunk_count INTEGER DEFAULT 0"))
    if "indexed_at" not in columns:
        connection.execute(text("ALTER TABLE papers ADD COLUMN indexed_at TIMESTAMP"))
    # Existing rows should read as zero rather than NULL.
    connection.execute(text("UPDATE papers SET chunk_count = 0 WHERE chunk_count IS NULL"))


MIGRATIONS: list[tuple[str, object]] = [
    ("0001_paper_index_metadata", _add_paper_index_metadata),
]


def run_migrations(engine: Engine) -> None:
    with engine.begin() as connection:
        connection.execute(
            text(
                "CREATE TABLE IF NOT EXISTS schema_migrations ("
                "id VARCHAR(100) PRIMARY KEY, "
                "applied_at TIMESTAMP NOT NULL"
                ")"
            )
        )
        applied = {
            row[0]
            for row in connection.execute(text("SELECT id FROM schema_migrations")).fetchall()
        }
        for migration_id, migration in MIGRATIONS:
            if migration_id in applied:
                continue
            logger.info("Applying database migration %s", migration_id)
            migration(connection)  # type: ignore[operator]
            connection.execute(
                text("INSERT INTO schema_migrations (id, applied_at) VALUES (:id, :applied_at)"),
                {"id": migration_id, "applied_at": datetime.utcnow()},
            )
