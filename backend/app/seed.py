"""Carga y reinicio idempotente de SQLite desde los CSV originales en 01_no_show/."""

from __future__ import annotations

import csv
import sqlite3
from pathlib import Path
from typing import Any

from .db import (
    DEFAULT_DATA_DIR,
    DEFAULT_RELOJ_SIMULADO,
    db_session,
    recreate_schema,
    set_reloj_simulado,
)
from .domain import evaluar_liberacion_cupo

CATALOGOS_N231: tuple[tuple[str, str], ...] = (
    ("cat_especialidades", "especialidad-subespecialidad_medica_v1.0.0.csv"),
    ("cat_consulta_clinica", "consulta_clinica_v1.0.0.csv"),
    ("cat_tipo_identificador", "tipo_identificador_v1.0.0.csv"),
    ("cat_regiones", "region_v1.0.0.csv"),
    ("cat_comunas", "comuna_v1.0.0.csv"),
)


def _cargar_catalogo_n231(
    conn: sqlite3.Connection, tabla: str, csv_path: Path
) -> int:
    """Carga un catálogo oficial N°231 (UTF-8 con BOM, separador ';', columnas Código;Valor)."""
    filas: list[tuple[int, str]] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh, delimiter=";")
        for row in reader:
            codigo_raw = (row.get("Código") or row.get("Codigo") or "").strip()
            valor_raw = (row.get("Valor") or "").strip()
            if not codigo_raw:
                continue
            filas.append((int(codigo_raw), valor_raw))

    conn.executemany(
        f"INSERT INTO {tabla} (codigo, valor) VALUES (?, ?)",
        filas,
    )
    return len(filas)


def _cargar_centros(conn: sqlite3.Connection, data_dir: Path) -> int:
    filas: list[tuple[str, str, str, int, int]] = []
    with (data_dir / "centros.csv").open("r", encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            filas.append(
                (
                    row["centro_id"].strip(),
                    row["nombre"].strip(),
                    row["codigo_deis"].strip(),
                    int(row["region_codigo"]),
                    int(row["comuna_codigo"]),
                )
            )
    conn.executemany(
        """
        INSERT INTO centros (centro_id, nombre, codigo_deis, region_codigo, comuna_codigo)
        VALUES (?, ?, ?, ?, ?)
        """,
        filas,
    )
    return len(filas)


def _cargar_agenda_y_cupos(
    conn: sqlite3.Connection, data_dir: Path, reloj_inicial: str
) -> tuple[int, int]:
    citas_filas: list[tuple[Any, ...]] = []
    cupos_filas: list[tuple[Any, ...]] = []

    with (data_dir / "agenda.csv").open("r", encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            cita_id = row["cita_id"].strip()
            centro_id = "CEN-01"  # Todas las citas iniciales pertenecen a CEN-01
            fecha_hora = row["fecha_hora"].strip()
            duracion_min = int(row["duracion_min"])
            profesional_id = row["profesional_id"].strip()
            box = row["box"].strip()
            especialidad = row["especialidad"].strip()
            especialidad_codigo = int(row["especialidad_codigo"])
            tipo_consulta_codigo = int(row["tipo_consulta_codigo"])
            paciente_id = row["paciente_id"].strip()
            tipo_identificador = int(row["tipo_identificador"])
            estado = row["estado"].strip()

            cancelada_en: str | None = None
            cupo_liberado_flag = 0
            motivo_no_liberacion: str | None = None

            if estado == "cancelada":
                cancelada_en = reloj_inicial
                eval_r2 = evaluar_liberacion_cupo(fecha_hora, reloj_inicial, estado)
                if eval_r2.se_libera:
                    cupo_liberado_flag = 1
                    cupos_filas.append(
                        (
                            cita_id,
                            centro_id,
                            fecha_hora,
                            duracion_min,
                            profesional_id,
                            box,
                            especialidad,
                            especialidad_codigo,
                            tipo_consulta_codigo,
                            reloj_inicial,
                            "disponible",
                        )
                    )
                else:
                    motivo_no_liberacion = eval_r2.motivo
            elif estado == "no_asistio":
                motivo_no_liberacion = (
                    "Inasistencia del paciente (no_asistio): el cupo no se libera y queda perdido."
                )

            citas_filas.append(
                (
                    cita_id,
                    centro_id,
                    fecha_hora,
                    duracion_min,
                    profesional_id,
                    box,
                    especialidad,
                    especialidad_codigo,
                    tipo_consulta_codigo,
                    paciente_id,
                    tipo_identificador,
                    estado,
                    cancelada_en,
                    cupo_liberado_flag,
                    motivo_no_liberacion,
                    None,
                )
            )

    conn.executemany(
        """
        INSERT INTO agenda (
            cita_id, centro_id, fecha_hora, duracion_min, profesional_id, box,
            especialidad, especialidad_codigo, tipo_consulta_codigo, paciente_id,
            tipo_identificador, estado, cancelada_en, cupo_liberado,
            motivo_no_liberacion, origen_cupo_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        citas_filas,
    )

    if cupos_filas:
        conn.executemany(
            """
            INSERT INTO cupos_liberados (
                cita_origen_id, centro_id, fecha_hora, duracion_min, profesional_id,
                box, especialidad, especialidad_codigo, tipo_consulta_codigo,
                liberado_en, estado
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            cupos_filas,
        )

    return len(citas_filas), len(cupos_filas)


def _cargar_lista_espera(conn: sqlite3.Connection, data_dir: Path) -> int:
    filas: list[tuple[Any, ...]] = []
    with (data_dir / "lista_espera.csv").open("r", encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            filas.append(
                (
                    row["paciente_id"].strip(),
                    int(row["tipo_identificador"]),
                    row["especialidad"].strip(),
                    int(row["especialidad_codigo"]),
                    row["prioridad"].strip(),
                    row["fecha_ingreso"].strip(),
                    row["centro_id"].strip(),
                    "activo",
                )
            )
    conn.executemany(
        """
        INSERT INTO lista_espera (
            paciente_id, tipo_identificador, especialidad, especialidad_codigo,
            prioridad, fecha_ingreso, centro_id, estado
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        filas,
    )
    return len(filas)


def _cargar_historial_asistencia(conn: sqlite3.Connection, data_dir: Path) -> int:
    filas: list[tuple[str, str, str]] = []
    with (data_dir / "historial_asistencia.csv").open("r", encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            filas.append(
                (
                    row["paciente_id"].strip(),
                    row["fecha"].strip(),
                    row["estado_final"].strip(),
                )
            )
    conn.executemany(
        """
        INSERT INTO historial_asistencia (paciente_id, fecha, estado_final)
        VALUES (?, ?, ?)
        """,
        filas,
    )
    return len(filas)


def reset_and_seed(
    db_path: str | Path | None = None,
    data_dir: str | Path | None = None,
    reloj_inicial: str = DEFAULT_RELOJ_SIMULADO,
) -> dict[str, Any]:
    """Recrea el esquema SQLite y carga de forma idempotente todos los CSV y catálogos N°231."""
    src_dir = Path(data_dir) if data_dir is not None else DEFAULT_DATA_DIR
    n231_dir = src_dir / "codigos_n231"

    with db_session(db_path) as conn:
        recreate_schema(conn)
        set_reloj_simulado(conn, reloj_inicial)

        catalogos_conteo: dict[str, int] = {}
        for tabla, filename in CATALOGOS_N231:
            catalogos_conteo[tabla] = _cargar_catalogo_n231(conn, tabla, n231_dir / filename)

        centros_n = _cargar_centros(conn, src_dir)
        agenda_n, cupos_n = _cargar_agenda_y_cupos(conn, src_dir, reloj_inicial)
        lista_espera_n = _cargar_lista_espera(conn, src_dir)
        historial_n = _cargar_historial_asistencia(conn, src_dir)

    return {
        "reloj_simulado": reloj_inicial,
        "centros": centros_n,
        "agenda": agenda_n,
        "cupos_liberados_iniciales": cupos_n,
        "lista_espera": lista_espera_n,
        "historial_asistencia": historial_n,
        "catalogos_n231": catalogos_conteo,
    }


def ensure_initialized(
    db_path: str | Path | None = None,
    data_dir: str | Path | None = None,
) -> bool:
    """Inicializa la base de datos solo si aún no tiene datos cargados (idempotente)."""
    with db_session(db_path) as conn:
        row = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='agenda'"
        ).fetchone()
        if row is not None:
            count = conn.execute("SELECT COUNT(*) AS n FROM agenda").fetchone()["n"]
            if count > 0:
                return False

    reset_and_seed(db_path=db_path, data_dir=data_dir)
    return True


if __name__ == "__main__":
    resumen = reset_and_seed()
    print("Base de datos inicializada correctamente:")
    for k, v in resumen.items():
        print(f"  {k}: {v}")
