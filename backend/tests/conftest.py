"""Тести працюють на окремій тимчасовій базі, а не на skincode.db."""
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import database  # noqa: E402


def pytest_configure(config):
    tmp = Path(config.rootpath) / ".pytest_cache" / "lumi_test.db"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.unlink(missing_ok=True)
    database.DB_PATH = tmp
    import import_csv  # noqa: E402
    import_csv.import_products_from_csv()
    import create_admin  # noqa: E402
    create_admin.main()  # admin@lumi.com / admin123


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient
    from main import app
    return TestClient(app)
