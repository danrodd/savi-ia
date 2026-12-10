"""Puesta a punto del esquema de la BD del agente al arrancar.

Una instalación de escritorio no tiene a nadie que corra `alembic
upgrade head` a mano, así que el launcher lo hace solo.

Sobre una BD SQLite **nueva** no reproducimos el historial de
migraciones: fueron autogeneradas contra Postgres y varias no son
portables (la inicial usa `server_default=sa.text('now()')`, que SQLite
no entiende, y `a43047be72dd` referencia `postgresql.JSONB` explícito).
Creamos el esquema desde el metadata y sellamos con `stamp head`, que
deja el mismo resultado. Postgres conserva el camino de siempre.
"""

from __future__ import annotations

import logging

from alembic.config import Config
from alembic.script import ScriptDirectory
from alembic.script.revision import ResolutionError
from alembic.util.exc import CommandError
from sqlalchemy import Connection, create_engine, inspect, text

from alembic import command
from app.infrastructure.config.settings import Settings
from app.infrastructure.database.base import Base
from app.modules.auth.infrastructure.persistence.models import (
    RefreshTokenModel,
    UserTotpModel,
)
from app.modules.cloud_link.infrastructure.persistence.models import (
    CloudLinkModel,
    CloudSyncWatermarkModel,
)
from app.modules.company_knowledge.infrastructure.persistence.models import (
    CompanyDocumentAiReadModel,
    CompanyDocumentBlobModel,
    CompanyDocumentChunkModel,
    CompanyDocumentDatabaseModel,
    CompanyDocumentModel,
    CompanyDocumentPageModel,
    CompanyKnowledgeSettingsModel,
)
from app.modules.conversations.infrastructure.persistence.models import (
    ChatAttachmentBlobModel,
    ChatAttachmentModel,
    ConversationModel,
    MessageModel,
)
from app.modules.documents.infrastructure.models import ResultSetModel, StoredFileModel
from app.modules.erp_databases.infrastructure.persistence.models import (
    ErpDatabaseModel,
)
from app.modules.feedback.infrastructure.persistence.models import MessageFeedbackModel
from app.modules.free_query.infrastructure.models import AuditQueryModel
from app.modules.llm_providers.infrastructure.persistence.models import (
    LlmProviderConfigModel,
)
from app.paths import resource_dir

logger = logging.getLogger(__name__)


NEWER_SCHEMA_MESSAGE = (
    "Esta versión de SAVI es más antigua que la que se usó antes en este equipo, "
    "y no puede abrir su base de datos."
)
NEWER_SCHEMA_REMEDY = (
    "Instale la versión más reciente de SAVI. No desinstale SAVI ni borre la base: "
    "sus conversaciones y su configuración están a salvo."
)


class SchemaNewerThanAppError(Exception):
    """La base la dejó una versión de SAVI más nueva que la instalada.

    Pasa cuando se instala un instalador viejo encima de uno nuevo: la base
    queda en una migración que esta versión no conoce y alembic no puede
    seguir. No hay nada que reparar en la base; hay que instalar la versión
    más reciente.
    """

    def __init__(self, revision: str) -> None:
        super().__init__(
            f"La base de SAVI está en la migración {revision!r}, que esta versión no conoce."
        )
        self.revision = revision


# Importar los modelos es lo que los registra en el metadata de `Base`;
# sin eso `create_all` no crea ninguna tabla. La tupla existe para que el
# import quede referenciado y no lo borre un linter. Mismo conjunto que
# declara `alembic/env.py`.
_REGISTERED_MODELS = (
    ErpDatabaseModel,
    RefreshTokenModel,
    UserTotpModel,
    ConversationModel,
    MessageModel,
    ChatAttachmentModel,
    ChatAttachmentBlobModel,
    AuditQueryModel,
    LlmProviderConfigModel,
    CompanyDocumentModel,
    CompanyDocumentDatabaseModel,
    CompanyDocumentBlobModel,
    CompanyDocumentChunkModel,
    CompanyDocumentPageModel,
    CompanyDocumentAiReadModel,
    CompanyKnowledgeSettingsModel,
    MessageFeedbackModel,
    CloudLinkModel,
    CloudSyncWatermarkModel,
    ResultSetModel,
    StoredFileModel,
)


def _alembic_config(settings: Settings) -> Config:
    root = resource_dir()
    config = Config(str(root / "alembic.ini"))
    # En el bundle el cwd es arbitrario, así que el `script_location`
    # relativo del .ini no resolvería.
    config.set_main_option("script_location", str(root / "alembic"))
    # Acá alembic es una biblioteca, no el dueño del proceso: sin esto
    # `env.py` corre `fileConfig()` y le arranca al root logger los
    # handlers que ya montó el launcher, dejando el savi.log del cliente
    # mudo justo antes de que la aplicación empiece a atender peticiones.
    config.attributes["configure_logger"] = False
    # La base que se migra es la de ESTOS settings. Antes `env.py` volvía a
    # leer `get_settings()` del `.env`: con otros settings (una prueba, otra
    # base) migraba la base equivocada.
    config.attributes["agent_db_url"] = settings.agent_db_url
    return config


def _sqlite_is_fresh(settings: Settings) -> bool:
    """`True` si la BD todavía no tiene esquema.

    Usa el driver sincrónico (`sqlite3` de la stdlib) porque `inspect` y
    `create_all` no aceptan engines async.
    """
    db_path = settings.resolved_agent_db_path
    # El archivo puede no existir, pero su carpeta sí tiene que existir o
    # SQLite falla con "unable to open database file".
    db_path.parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(f"sqlite:///{db_path.as_posix()}")
    try:
        tables = set(inspect(engine).get_table_names())
        if "alembic_version" in tables or "conversations" in tables:
            return False
        logger.info("BD del agente vacía: creando esquema desde el metadata.")
        Base.metadata.create_all(engine)
        return True
    finally:
        engine.dispose()


def _upgrade(settings: Settings) -> None:
    try:
        command.upgrade(_alembic_config(settings), "head")
    except CommandError as error:
        cause = error.__cause__
        if isinstance(cause, ResolutionError) and cause.argument:
            raise SchemaNewerThanAppError(str(cause.argument)) from error
        raise


def ensure_schema(settings: Settings) -> None:
    """Deja la BD del agente lista para recibir queries. Idempotente.

    Raises:
        SchemaNewerThanAppError: la base es de una versión más nueva de SAVI.
    """
    if settings.agent_db_engine != "sqlite":
        _upgrade(settings)
        return

    if _sqlite_is_fresh(settings):
        command.stamp(_alembic_config(settings), "head")
    else:
        _upgrade(settings)


def schema_newer_than_app(settings: Settings, connection: Connection) -> str | None:
    """La migración de la base que esta versión no conoce, si la hay.

    Es lo que hace fallar `ensure_schema` con `SchemaNewerThanAppError`; el
    diagnóstico lo pregunta antes, porque la conexión en sí funciona.
    """
    if not inspect(connection).has_table("alembic_version"):
        return None
    stamped = connection.execute(text("SELECT version_num FROM alembic_version")).scalars()
    script = ScriptDirectory.from_config(_alembic_config(settings))
    for revision in stamped:
        try:
            script.get_revision(str(revision))
        except (ResolutionError, CommandError):
            return str(revision)
    return None
