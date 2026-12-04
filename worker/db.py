"""Worker DB session helper.

Reuses the backend's engine/session configuration so the worker reads and writes
the same schema as the API.
"""

from __future__ import annotations

from collections.abc import Generator
from contextlib import contextmanager

from app.core.database import SessionLocal
from sqlalchemy.orm import Session


@contextmanager
def session_scope() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
