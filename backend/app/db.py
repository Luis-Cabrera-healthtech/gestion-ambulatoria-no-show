"""Capa de acceso a datos SQLite para el sistema de gestión ambulatoria."""

from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Generator

BASE_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BASE_DIR.parent
DEFAULT_DATA_DIR = REPO_ROOT / "01_no_show"
DEFAULT_DB_PATH = BASE_DIR / "data" / "no_show.db"
DEFAULT_RELOJ_SIMULADO = "2026-12-16 12:00"

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS configuracion (
    clave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cat_especialidades (
    codigo INTEGER PRIMARY KEY,
    valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cat_consulta_clinica (
    codigo INTEGER PRIMARY KEY,
    valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cat_tipo_identificador (
    codigo INTEGER PRIMARY KEY,
    valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cat_regiones (
    codigo INTEGER PRIMARY KEY,
    valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cat_comunas (
    codigo INTEGER PRIMARY KEY,
    valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS centros (
    centro_id TEXT PRIMARY KEY,
    nombre TEXT NOT NULL,
    codigo_deis TEXT NOT NULL,
    region_codigo INTEGER NOT NULL,
    comuna_codigo INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS agenda (
    cita_id TEXT PRIMARY KEY,
    centro_id TEXT NOT NULL DEFAULT 'CEN-01',
    fecha_hora TEXT NOT NULL,
    duracion_min INTEGER NOT NULL,
    profesional_id TEXT NOT NULL,
    box TEXT NOT NULL,
    especialidad TEXT NOT NULL,
    especialidad_codigo INTEGER NOT NULL,
    tipo_consulta_codigo INTEGER NOT NULL,
    paciente_id TEXT NOT NULL,
    tipo_identificador INTEGER NOT NULL DEFAULT 7,
    estado TEXT NOT NULL,
    cancelada_en TEXT NULL,
    cupo_liberado INTEGER NOT NULL DEFAULT 0,
    motivo_no_liberacion TEXT NULL,
    origen_cupo_id INTEGER NULL,
    FOREIGN KEY (centro_id) REFERENCES centros(centro_id)
);

CREATE INDEX IF NOT EXISTS idx_agenda_fecha_hora ON agenda(fecha_hora);
CREATE INDEX IF NOT EXISTS idx_agenda_centro_box ON agenda(centro_id, box);
CREATE INDEX IF NOT EXISTS idx_agenda_paciente ON agenda(paciente_id);
CREATE INDEX IF NOT EXISTS idx_agenda_estado ON agenda(estado);

CREATE TABLE IF NOT EXISTS lista_espera (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    paciente_id TEXT NOT NULL,
    tipo_identificador INTEGER NOT NULL DEFAULT 7,
    especialidad TEXT NOT NULL,
    especialidad_codigo INTEGER NOT NULL,
    prioridad TEXT NOT NULL,
    fecha_ingreso TEXT NOT NULL,
    centro_id TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'activo',
    FOREIGN KEY (centro_id) REFERENCES centros(centro_id)
);

CREATE INDEX IF NOT EXISTS idx_lista_espera_busqueda
    ON lista_espera(centro_id, especialidad_codigo, estado);

CREATE TABLE IF NOT EXISTS historial_asistencia (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    paciente_id TEXT NOT NULL,
    fecha TEXT NOT NULL,
    estado_final TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_historial_paciente ON historial_asistencia(paciente_id);

CREATE TABLE IF NOT EXISTS cupos_liberados (
    cupo_id INTEGER PRIMARY KEY AUTOINCREMENT,
    cita_origen_id TEXT NOT NULL UNIQUE,
    centro_id TEXT NOT NULL,
    fecha_hora TEXT NOT NULL,
    duracion_min INTEGER NOT NULL,
    profesional_id TEXT NOT NULL,
    box TEXT NOT NULL,
    especialidad TEXT NOT NULL,
    especialidad_codigo INTEGER NOT NULL,
    tipo_consulta_codigo INTEGER NOT NULL,
    liberado_en TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'disponible',
    nueva_cita_id TEXT NULL,
    FOREIGN KEY (cita_origen_id) REFERENCES agenda(cita_id),
    FOREIGN KEY (centro_id) REFERENCES centros(centro_id)
);

CREATE INDEX IF NOT EXISTS idx_cupos_estado ON cupos_liberados(estado);

CREATE TABLE IF NOT EXISTS ofertas_cupos (
    oferta_id INTEGER PRIMARY KEY AUTOINCREMENT,
    cupo_id INTEGER NOT NULL,
    lista_espera_id INTEGER NULL,
    paciente_id TEXT NOT NULL,
    resultado TEXT NOT NULL CHECK (resultado IN ('aceptada', 'rechazada', 'no_contesta')),
    motivo_seleccion TEXT NULL,
    notas TEXT NULL,
    creada_en TEXT NOT NULL,
    FOREIGN KEY (cupo_id) REFERENCES cupos_liberados(cupo_id),
    FOREIGN KEY (lista_espera_id) REFERENCES lista_espera(id)
);

CREATE INDEX IF NOT EXISTS idx_ofertas_cupo ON ofertas_cupos(cupo_id);

CREATE TRIGGER IF NOT EXISTS trg_ofertas_no_update
BEFORE UPDATE ON ofertas_cupos
BEGIN
    SELECT RAISE(ABORT, 'R5: ofertas_cupos es inmutable (append-only), no se permite UPDATE');
END;

CREATE TRIGGER IF NOT EXISTS trg_ofertas_no_delete
BEFORE DELETE ON ofertas_cupos
BEGIN
    SELECT RAISE(ABORT, 'R5: ofertas_cupos es inmutable (append-only), no se permite DELETE');
END;
"""

DROP_TABLES_SQL = """
PRAGMA foreign_keys = OFF;
DROP TRIGGER IF EXISTS trg_ofertas_no_update;
DROP TRIGGER IF EXISTS trg_ofertas_no_delete;
DROP TABLE IF EXISTS ofertas_cupos;
DROP TABLE IF EXISTS cupos_liberados;
DROP TABLE IF EXISTS historial_asistencia;
DROP TABLE IF EXISTS lista_espera;
DROP TABLE IF EXISTS agenda;
DROP TABLE IF EXISTS centros;
DROP TABLE IF EXISTS cat_comunas;
DROP TABLE IF EXISTS cat_regiones;
DROP TABLE IF EXISTS cat_tipo_identificador;
DROP TABLE IF EXISTS cat_consulta_clinica;
DROP TABLE IF EXISTS cat_especialidades;
DROP TABLE IF EXISTS configuracion;
PRAGMA foreign_keys = ON;
"""


def get_db_path(db_path: str | Path | None = None) -> Path:
    if db_path is not None:
        return Path(db_path)
    env_path = os.getenv("NO_SHOW_DB_PATH")
    if env_path:
        return Path(env_path)
    return DEFAULT_DB_PATH


def get_connection(db_path: str | Path | None = None) -> sqlite3.Connection:
    resolved = get_db_path(db_path)
    resolved.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(resolved), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session(db_path: str | Path | None = None) -> Generator[sqlite3.Connection, None, None]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA_SQL)


def recreate_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(DROP_TABLES_SQL)
    conn.executescript(SCHEMA_SQL)


def get_reloj_simulado(conn: sqlite3.Connection) -> str:
    row = conn.execute(
        "SELECT valor FROM configuracion WHERE clave = 'reloj_simulado'"
    ).fetchone()
    return row["valor"] if row else DEFAULT_RELOJ_SIMULADO


def set_reloj_simulado(conn: sqlite3.Connection, valor: str) -> str:
    conn.execute(
        """
        INSERT INTO configuracion (clave, valor)
        VALUES ('reloj_simulado', ?)
        ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor
        """,
        (valor,),
    )
    return valor
