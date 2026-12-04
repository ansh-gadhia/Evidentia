"""Pytest fixtures.

DB-backed fixtures use a real PostgreSQL test database (provided by Docker Compose
locally and by the `postgres` service in CI). Each test runs inside a transaction
that is rolled back, so tests are isolated and the schema is created once.

Tests that don't need a database (pure unit tests) don't depend on these fixtures
and always run, even without Postgres available.
"""

from __future__ import annotations

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import hash_password
from app.main import app
from app.models.user import Role, User


@pytest.fixture(scope="session")
def engine() -> Engine:
    try:
        eng = create_engine(settings.DATABASE_URL, pool_pre_ping=True)
        with eng.connect():
            pass
    except Exception:  # noqa: BLE001
        pytest.skip("PostgreSQL not available for DB-backed tests", allow_module_level=False)
    Base.metadata.create_all(eng)
    return eng


@pytest.fixture
def db_session(engine: Engine) -> Generator[Session, None, None]:
    connection = engine.connect()
    transaction = connection.begin()
    session = sessionmaker(bind=connection, autoflush=False, future=True)()
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture
def client(db_session: Session) -> Generator[TestClient, None, None]:
    app.dependency_overrides[get_db] = lambda: db_session
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture
def superuser(db_session: Session) -> User:
    admin_role = Role(name="admin", description="Administrator", permissions=["*"])
    user = User(
        email="admin@test.local",
        hashed_password=hash_password("Sup3rSecret!"),
        full_name="Test Admin",
        is_superuser=True,
        roles=[admin_role],
    )
    db_session.add(user)
    db_session.flush()
    return user
