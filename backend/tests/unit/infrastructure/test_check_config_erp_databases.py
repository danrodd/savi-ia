"""El diagnóstico prueba cada base del ERP registrada en Administración.

Antes solo probaba la base del `.env`, que en una instalación con varios
clientes es apenas la primera: si la base de otro cliente no conectaba, el
diagnóstico decía que todo estaba bien.
"""

from __future__ import annotations

from app.launcher import erp_database_checks
from app.modules.erp_databases.domain.entities import ErpDatabase
from app.modules.erp_databases.domain.interfaces.connection_tester import (
    ConnectionTester,
    ConnectionTestResult,
)


class FakeTester(ConnectionTester):
    def __init__(self, failing: set[str]) -> None:
        self.failing = failing
        self.tested: list[str] = []

    async def test(self, database: ErpDatabase) -> ConnectionTestResult:
        self.tested.append(database.code)
        if database.code in self.failing:
            return ConnectionTestResult(ok=False, detail="No se encontró el servidor 'srv'.")
        return ConnectionTestResult(ok=True, detail="Conexión correcta.")


async def test_every_registered_database_is_probed() -> None:
    databases = [
        ErpDatabase(code="SEO", name="SEO Group"),
        ErpDatabase(code="SUR", name="Sur Andina"),
    ]
    tester = FakeTester(failing={"SUR"})

    checks = await erp_database_checks(databases, tester)

    assert tester.tested == ["SEO", "SUR"]
    assert [(c.label, c.ok) for c in checks] == [
        ("Base del ERP: SEO Group (SEO)", True),
        ("Base del ERP: Sur Andina (SUR)", False),
    ]
    assert "Bases de datos" in checks[1].remedy


async def test_unreadable_credentials_are_reported_without_trying_to_connect() -> None:
    database = ErpDatabase(code="SUR", name="Sur Andina", credentials_unreadable=True)
    tester = FakeTester(failing=set())

    checks = await erp_database_checks([database], tester)

    assert tester.tested == []
    assert not checks[0].ok
    assert "ERP_CREDENTIALS_KEY" in checks[0].remedy
