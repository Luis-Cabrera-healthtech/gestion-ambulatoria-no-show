"""Aplicación FastAPI para gestión de agenda ambulatoria y recuperación de cupos (No-show)."""

from __future__ import annotations

import os
import re
import sqlite3
from contextlib import asynccontextmanager
from typing import Any, Mapping, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from .db import (
    db_session,
    get_reloj_simulado,
    set_reloj_simulado,
)
from .domain import (
    ESTADOS_ACTIVOS,
    calcular_riesgo_todos_pacientes,
    evaluar_liberacion_cupo,
    format_datetime,
    parse_datetime,
    rankear_candidatos,
    transiciones_permitidas,
    validar_oferta_nueva,
    validar_transicion_estado,
    verificar_solapamiento_paciente,
    verificar_tope_box,
)
from .schemas import (
    ActualizarRelojRequest,
    CambioEstadoRequest,
    CrearCitaRequest,
    RegistrarOfertaRequest,
)
from .seed import ensure_initialized, reset_and_seed


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_initialized()
    yield


app = FastAPI(
    title="UC CHRISTUS - Gestión Ambulatoria No-Show API",
    description=(
        "API REST para gestión de agenda diaria, máquina de estados (R1), "
        "liberación de cupos >= 60 min (R2), lista de espera priorizada (R3-R4), "
        "ofertas inmutables append-only (R5), prevención de tope de box (R6) "
        "y detección de riesgo de inasistencia (R7)."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

_default_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]
_extra_origins = [
    o.strip()
    for o in os.getenv("CORS_ORIGINS", "").split(",")
    if o.strip()
]
_origin_regex = os.getenv(
    "CORS_ORIGIN_REGEX",
    r"^https://([a-zA-Z0-9-]+\.vercel\.app|([a-zA-Z0-9-]+\.)?idiag\.cl)$",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_default_origins + _extra_origins,
    allow_origin_regex=_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Helpers internos de consulta y serialización
# ---------------------------------------------------------------------------
def _cargar_historial_y_agenda(
    conn: sqlite3.Connection,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    historial = [
        dict(r)
        for r in conn.execute(
            "SELECT paciente_id, fecha, estado_final FROM historial_asistencia"
        ).fetchall()
    ]
    agenda = [
        dict(r)
        for r in conn.execute("SELECT * FROM agenda").fetchall()
    ]
    return historial, agenda


def _riesgo_por_paciente(
    conn: sqlite3.Connection, fecha_referencia: str
) -> dict[str, dict[str, Any]]:
    historial, agenda = _cargar_historial_y_agenda(conn)
    return calcular_riesgo_todos_pacientes(
        historial_asistencia=historial,
        citas_agenda=agenda,
        fecha_referencia=fecha_referencia,
    )


def _riesgo_default(fecha_referencia: str) -> dict[str, Any]:
    return {
        "riesgo_inasistencia": False,
        "no_asistencias_90d": 0,
        "fechas_no_asistencia_90d": [],
    }


def _enriquecer_cita(
    row: Mapping[str, Any] | sqlite3.Row,
    riesgos: dict[str, dict[str, Any]],
    fecha_ref: str,
) -> dict[str, Any]:
    item = dict(row)
    riesgo = riesgos.get(item["paciente_id"], _riesgo_default(fecha_ref))
    item["cupo_liberado"] = bool(item.get("cupo_liberado", 0))
    item["riesgo_inasistencia"] = riesgo["riesgo_inasistencia"]
    item["no_asistencias_90d"] = riesgo["no_asistencias_90d"]
    item["fechas_no_asistencia_90d"] = riesgo["fechas_no_asistencia_90d"]
    item["transiciones_permitidas"] = transiciones_permitidas(item["estado"])
    return item


def _siguiente_cita_id(conn: sqlite3.Connection) -> str:
    rows = conn.execute("SELECT cita_id FROM agenda").fetchall()
    max_num = 0
    for r in rows:
        match = re.search(r"(\d+)$", r["cita_id"])
        if match:
            max_num = max(max_num, int(match.group(1)))
    return f"CIT-{max_num + 1:04d}"


def _obtener_cupo_o_404(conn: sqlite3.Connection, cupo_id: int) -> dict[str, Any]:
    row = conn.execute(
        """
        SELECT
            cl.*,
            c.nombre AS centro_nombre,
            ce.valor AS especialidad_oficial,
            cc.valor AS tipo_consulta_nombre
        FROM cupos_liberados cl
        LEFT JOIN centros c ON c.centro_id = cl.centro_id
        LEFT JOIN cat_especialidades ce ON ce.codigo = cl.especialidad_codigo
        LEFT JOIN cat_consulta_clinica cc ON cc.codigo = cl.tipo_consulta_codigo
        WHERE cl.cupo_id = ?
        """,
        (cupo_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Cupo liberado {cupo_id} no encontrado.")
    return dict(row)


def _calcular_candidatos_cupo(
    conn: sqlite3.Connection,
    cupo: dict[str, Any],
    reloj_simulado: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    lista_espera = [
        dict(r) for r in conn.execute("SELECT * FROM lista_espera").fetchall()
    ]
    citas_agenda = [dict(r) for r in conn.execute("SELECT * FROM agenda").fetchall()]
    ofertas_previas = [
        dict(r)
        for r in conn.execute(
            """
            SELECT oferta_id, cupo_id, lista_espera_id, paciente_id, resultado,
                   motivo_seleccion, notas, creada_en
            FROM ofertas_cupos
            WHERE cupo_id = ?
            ORDER BY oferta_id ASC
            """,
            (cupo["cupo_id"],),
        ).fetchall()
    ]
    ya_ofertados = [o["paciente_id"] for o in ofertas_previas]

    elegibles, descartados = rankear_candidatos(
        cupo=cupo,
        lista_espera=lista_espera,
        citas_agenda=citas_agenda,
        pacientes_ya_ofertados=ya_ofertados,
    )

    riesgos = _riesgo_por_paciente(conn, reloj_simulado)
    for cand in elegibles:
        r = riesgos.get(cand["paciente_id"], _riesgo_default(reloj_simulado))
        cand["riesgo_inasistencia"] = r["riesgo_inasistencia"]
        cand["no_asistencias_90d"] = r["no_asistencias_90d"]
        cand["lista_espera_id"] = cand["id"]

    return elegibles, descartados, ofertas_previas


# ---------------------------------------------------------------------------
# Endpoints utilitarios: health, reloj simulado, centros, catálogos, lista espera
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/reloj")
def obtener_reloj() -> dict[str, str]:
    with db_session() as conn:
        return {"reloj_simulado": get_reloj_simulado(conn)}


@app.put("/api/reloj")
@app.post("/api/reloj")
def actualizar_reloj(body: ActualizarRelojRequest) -> dict[str, str]:
    try:
        dt = parse_datetime(body.reloj_simulado)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    normalizado = format_datetime(dt)
    with db_session() as conn:
        set_reloj_simulado(conn, normalizado)
    return {"reloj_simulado": normalizado}


@app.get("/api/centros")
def listar_centros() -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT
                c.centro_id,
                c.nombre,
                c.codigo_deis,
                c.region_codigo,
                r.valor AS region_nombre,
                c.comuna_codigo,
                co.valor AS comuna_nombre
            FROM centros c
            LEFT JOIN cat_regiones r ON r.codigo = c.region_codigo
            LEFT JOIN cat_comunas co ON co.codigo = c.comuna_codigo
            ORDER BY c.centro_id ASC
            """
        ).fetchall()
        return [dict(r) for r in rows]


@app.get("/api/catalogos")
def obtener_catalogos() -> dict[str, list[dict[str, Any]]]:
    with db_session() as conn:
        return {
            "especialidades": [
                dict(r)
                for r in conn.execute(
                    "SELECT codigo, valor FROM cat_especialidades ORDER BY codigo"
                ).fetchall()
            ],
            "consulta_clinica": [
                dict(r)
                for r in conn.execute(
                    "SELECT codigo, valor FROM cat_consulta_clinica ORDER BY codigo"
                ).fetchall()
            ],
            "tipo_identificador": [
                dict(r)
                for r in conn.execute(
                    "SELECT codigo, valor FROM cat_tipo_identificador ORDER BY codigo"
                ).fetchall()
            ],
            "regiones": [
                dict(r)
                for r in conn.execute(
                    "SELECT codigo, valor FROM cat_regiones ORDER BY codigo"
                ).fetchall()
            ],
            "comunas": [
                dict(r)
                for r in conn.execute(
                    "SELECT codigo, valor FROM cat_comunas ORDER BY codigo"
                ).fetchall()
            ],
        }


@app.get("/api/lista-espera")
def listar_lista_espera(
    centro_id: Optional[str] = Query(default=None),
    especialidad_codigo: Optional[int] = Query(default=None),
    estado: Optional[str] = Query(default=None),
) -> list[dict[str, Any]]:
    with db_session() as conn:
        reloj = get_reloj_simulado(conn)
        riesgos = _riesgo_por_paciente(conn, reloj)
        clauses: list[str] = []
        params: list[Any] = []
        if centro_id:
            clauses.append("le.centro_id = ?")
            params.append(centro_id)
        if especialidad_codigo is not None:
            clauses.append("le.especialidad_codigo = ?")
            params.append(especialidad_codigo)
        if estado:
            clauses.append("le.estado = ?")
            params.append(estado)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT
                le.*,
                c.nombre AS centro_nombre,
                ce.valor AS especialidad_oficial
            FROM lista_espera le
            LEFT JOIN centros c ON c.centro_id = le.centro_id
            LEFT JOIN cat_especialidades ce ON ce.codigo = le.especialidad_codigo
            {where_sql}
            ORDER BY
                CASE le.prioridad WHEN 'Alta' THEN 1 WHEN 'Media' THEN 2 WHEN 'Baja' THEN 3 ELSE 4 END,
                le.fecha_ingreso ASC,
                le.paciente_id ASC
            """,
            params,
        ).fetchall()

        res = []
        for row in rows:
            item = dict(row)
            r = riesgos.get(item["paciente_id"], _riesgo_default(reloj))
            item["riesgo_inasistencia"] = r["riesgo_inasistencia"]
            item["no_asistencias_90d"] = r["no_asistencias_90d"]
            res.append(item)
        return res


# ---------------------------------------------------------------------------
# 1. GET /api/agenda y POST /api/citas
# ---------------------------------------------------------------------------
@app.get("/api/agenda")
def obtener_agenda(
    fecha: Optional[str] = Query(default=None, description="Filtrar por fecha YYYY-MM-DD"),
    centro_id: Optional[str] = Query(default=None),
    profesional_id: Optional[str] = Query(default=None),
    box: Optional[str] = Query(default=None),
    estado: Optional[str] = Query(default=None),
    especialidad_codigo: Optional[int] = Query(default=None),
) -> list[dict[str, Any]]:
    with db_session() as conn:
        reloj = get_reloj_simulado(conn)
        riesgos = _riesgo_por_paciente(conn, reloj)

        clauses: list[str] = []
        params: list[Any] = []
        if fecha:
            clauses.append("substr(a.fecha_hora, 1, 10) = ?")
            params.append(fecha.strip())
        if centro_id:
            clauses.append("a.centro_id = ?")
            params.append(centro_id.strip())
        if profesional_id:
            clauses.append("a.profesional_id = ?")
            params.append(profesional_id.strip())
        if box:
            clauses.append("a.box = ?")
            params.append(box.strip())
        if estado:
            clauses.append("a.estado = ?")
            params.append(estado.strip())
        if especialidad_codigo is not None:
            clauses.append("a.especialidad_codigo = ?")
            params.append(especialidad_codigo)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT
                a.*,
                c.nombre AS centro_nombre,
                ce.valor AS especialidad_oficial,
                cc.valor AS tipo_consulta_nombre,
                ti.valor AS tipo_identificador_nombre
            FROM agenda a
            LEFT JOIN centros c ON c.centro_id = a.centro_id
            LEFT JOIN cat_especialidades ce ON ce.codigo = a.especialidad_codigo
            LEFT JOIN cat_consulta_clinica cc ON cc.codigo = a.tipo_consulta_codigo
            LEFT JOIN cat_tipo_identificador ti ON ti.codigo = a.tipo_identificador
            {where_sql}
            ORDER BY a.fecha_hora ASC, a.box ASC, a.cita_id ASC
            """,
            params,
        ).fetchall()

        return [_enriquecer_cita(r, riesgos, reloj) for r in rows]


@app.post("/api/citas", status_code=201)
def crear_cita(body: CrearCitaRequest) -> dict[str, Any]:
    """Crea una nueva cita validando R6 (sin tope de box) y solapamiento de paciente."""
    try:
        fecha_hora_norm = format_datetime(parse_datetime(body.fecha_hora))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    with db_session() as conn:
        centro = conn.execute(
            "SELECT centro_id FROM centros WHERE centro_id = ?", (body.centro_id,)
        ).fetchone()
        if centro is None:
            raise HTTPException(
                status_code=404, detail=f"Centro '{body.centro_id}' no encontrado."
            )

        citas_existentes = [dict(r) for r in conn.execute("SELECT * FROM agenda").fetchall()]

        if body.estado in ESTADOS_ACTIVOS:
            hay_tope_box, cita_box = verificar_tope_box(
                centro_id=body.centro_id,
                box=body.box,
                fecha_hora=fecha_hora_norm,
                duracion_min=body.duracion_min,
                citas_existentes=citas_existentes,
            )
            if hay_tope_box and cita_box is not None:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"R6 (tope de box): el box {body.box} en {body.centro_id} ya está ocupado "
                        f"por la cita activa {cita_box['cita_id']} ({cita_box['fecha_hora']}, "
                        f"{cita_box['duracion_min']} min)."
                    ),
                )

            hay_tope_pac, cita_pac = verificar_solapamiento_paciente(
                paciente_id=body.paciente_id,
                fecha_hora=fecha_hora_norm,
                duracion_min=body.duracion_min,
                citas_existentes=citas_existentes,
            )
            if hay_tope_pac and cita_pac is not None:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Solapamiento de paciente: {body.paciente_id} ya tiene la cita activa "
                        f"{cita_pac['cita_id']} en {cita_pac['fecha_hora']}."
                    ),
                )

        nueva_id = _siguiente_cita_id(conn)
        conn.execute(
            """
            INSERT INTO agenda (
                cita_id, centro_id, fecha_hora, duracion_min, profesional_id, box,
                especialidad, especialidad_codigo, tipo_consulta_codigo, paciente_id,
                tipo_identificador, estado
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                nueva_id,
                body.centro_id,
                fecha_hora_norm,
                body.duracion_min,
                body.profesional_id,
                body.box,
                body.especialidad,
                body.especialidad_codigo,
                body.tipo_consulta_codigo,
                body.paciente_id,
                body.tipo_identificador,
                body.estado,
            ),
        )
        reloj = get_reloj_simulado(conn)
        riesgos = _riesgo_por_paciente(conn, reloj)
        row = conn.execute(
            """
            SELECT
                a.*,
                c.nombre AS centro_nombre,
                ce.valor AS especialidad_oficial,
                cc.valor AS tipo_consulta_nombre,
                ti.valor AS tipo_identificador_nombre
            FROM agenda a
            LEFT JOIN centros c ON c.centro_id = a.centro_id
            LEFT JOIN cat_especialidades ce ON ce.codigo = a.especialidad_codigo
            LEFT JOIN cat_consulta_clinica cc ON cc.codigo = a.tipo_consulta_codigo
            LEFT JOIN cat_tipo_identificador ti ON ti.codigo = a.tipo_identificador
            WHERE a.cita_id = ?
            """,
            (nueva_id,),
        ).fetchone()
        return _enriquecer_cita(row, riesgos, reloj)


# ---------------------------------------------------------------------------
# 2. POST /api/citas/{cita_id}/estado
# ---------------------------------------------------------------------------
@app.post("/api/citas/{cita_id}/estado")
def cambiar_estado_cita(cita_id: str, body: CambioEstadoRequest) -> dict[str, Any]:
    with db_session() as conn:
        cita_row = conn.execute(
            "SELECT * FROM agenda WHERE cita_id = ?", (cita_id,)
        ).fetchone()
        if cita_row is None:
            raise HTTPException(status_code=404, detail=f"Cita '{cita_id}' no encontrada.")

        cita = dict(cita_row)
        es_valida, msg_r1 = validar_transicion_estado(cita["estado"], body.estado)
        if not es_valida:
            raise HTTPException(status_code=409, detail=msg_r1)

        if body.reloj_simulado is not None:
            try:
                reloj_eval = format_datetime(parse_datetime(body.reloj_simulado))
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc
        else:
            reloj_eval = get_reloj_simulado(conn)

        eval_r2 = evaluar_liberacion_cupo(
            fecha_hora_cita=cita["fecha_hora"],
            reloj_simulado=reloj_eval,
            nuevo_estado=body.estado,
        )

        cupo_creado: dict[str, Any] | None = None

        if body.estado == "cancelada":
            if eval_r2.se_libera:
                conn.execute(
                    """
                    UPDATE agenda
                    SET estado = ?, cancelada_en = ?, cupo_liberado = 1, motivo_no_liberacion = NULL
                    WHERE cita_id = ?
                    """,
                    (body.estado, reloj_eval, cita_id),
                )
                cur = conn.execute(
                    """
                    INSERT INTO cupos_liberados (
                        cita_origen_id, centro_id, fecha_hora, duracion_min,
                        profesional_id, box, especialidad, especialidad_codigo,
                        tipo_consulta_codigo, liberado_en, estado
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'disponible')
                    """,
                    (
                        cita["cita_id"],
                        cita["centro_id"],
                        cita["fecha_hora"],
                        cita["duracion_min"],
                        cita["profesional_id"],
                        cita["box"],
                        cita["especialidad"],
                        cita["especialidad_codigo"],
                        cita["tipo_consulta_codigo"],
                        reloj_eval,
                    ),
                )
                cupo_creado = _obtener_cupo_o_404(conn, int(cur.lastrowid))
            else:
                conn.execute(
                    """
                    UPDATE agenda
                    SET estado = ?, cancelada_en = ?, cupo_liberado = 0, motivo_no_liberacion = ?
                    WHERE cita_id = ?
                    """,
                    (body.estado, reloj_eval, eval_r2.motivo, cita_id),
                )
        elif body.estado == "no_asistio":
            conn.execute(
                """
                UPDATE agenda
                SET estado = ?, cupo_liberado = 0, motivo_no_liberacion = ?
                WHERE cita_id = ?
                """,
                (body.estado, eval_r2.motivo, cita_id),
            )
        else:
            conn.execute(
                "UPDATE agenda SET estado = ? WHERE cita_id = ?",
                (body.estado, cita_id),
            )

        reloj_actual = get_reloj_simulado(conn)
        riesgos = _riesgo_por_paciente(conn, reloj_actual)
        actualizada = conn.execute(
            """
            SELECT
                a.*,
                c.nombre AS centro_nombre,
                ce.valor AS especialidad_oficial,
                cc.valor AS tipo_consulta_nombre,
                ti.valor AS tipo_identificador_nombre
            FROM agenda a
            LEFT JOIN centros c ON c.centro_id = a.centro_id
            LEFT JOIN cat_especialidades ce ON ce.codigo = a.especialidad_codigo
            LEFT JOIN cat_consulta_clinica cc ON cc.codigo = a.tipo_consulta_codigo
            LEFT JOIN cat_tipo_identificador ti ON ti.codigo = a.tipo_identificador
            WHERE a.cita_id = ?
            """,
            (cita_id,),
        ).fetchone()

        return {
            "cita": _enriquecer_cita(actualizada, riesgos, reloj_actual),
            "cupo_liberado": eval_r2.se_libera,
            "cupo": cupo_creado,
            "motivo_liberacion": eval_r2.motivo,
            "minutos_anticipacion": eval_r2.minutos_anticipacion,
            "reloj_evaluado": reloj_eval,
        }


# ---------------------------------------------------------------------------
# 3. GET /api/cupos-liberados y GET /api/cupos-liberados/{cupo_id}/candidatos
# ---------------------------------------------------------------------------
@app.get("/api/cupos-liberados")
def listar_cupos_liberados(
    estado: Optional[str] = Query(default=None),
    centro_id: Optional[str] = Query(default=None),
    especialidad_codigo: Optional[int] = Query(default=None),
) -> list[dict[str, Any]]:
    with db_session() as conn:
        reloj = get_reloj_simulado(conn)
        clauses: list[str] = []
        params: list[Any] = []
        if estado:
            clauses.append("cl.estado = ?")
            params.append(estado.strip())
        if centro_id:
            clauses.append("cl.centro_id = ?")
            params.append(centro_id.strip())
        if especialidad_codigo is not None:
            clauses.append("cl.especialidad_codigo = ?")
            params.append(especialidad_codigo)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT
                cl.*,
                c.nombre AS centro_nombre,
                ce.valor AS especialidad_oficial,
                cc.valor AS tipo_consulta_nombre
            FROM cupos_liberados cl
            LEFT JOIN centros c ON c.centro_id = cl.centro_id
            LEFT JOIN cat_especialidades ce ON ce.codigo = cl.especialidad_codigo
            LEFT JOIN cat_consulta_clinica cc ON cc.codigo = cl.tipo_consulta_codigo
            {where_sql}
            ORDER BY cl.fecha_hora ASC, cl.cupo_id ASC
            """,
            params,
        ).fetchall()

        resultado: list[dict[str, Any]] = []
        for r in rows:
            cupo = dict(r)
            elegibles, _descartados, ofertas_previas = _calcular_candidatos_cupo(
                conn, cupo, reloj
            )
            cupo["ofertas_realizadas"] = len(ofertas_previas)
            cupo["candidatos_elegibles_count"] = (
                len(elegibles) if cupo["estado"] == "disponible" else 0
            )
            cupo["siguiente_candidato"] = (
                elegibles[0] if (cupo["estado"] == "disponible" and elegibles) else None
            )
            resultado.append(cupo)
        return resultado


@app.get("/api/cupos-liberados/{cupo_id}/candidatos")
def obtener_candidatos_cupo(cupo_id: int) -> dict[str, Any]:
    with db_session() as conn:
        reloj = get_reloj_simulado(conn)
        cupo = _obtener_cupo_o_404(conn, cupo_id)
        elegibles, descartados, ofertas_previas = _calcular_candidatos_cupo(
            conn, cupo, reloj
        )
        return {
            "cupo": cupo,
            "candidatos": elegibles,
            "descartados": descartados,
            "ofertas_previas": ofertas_previas,
        }


# ---------------------------------------------------------------------------
# 4. POST /api/cupos-liberados/{cupo_id}/ofertas
# ---------------------------------------------------------------------------
@app.post("/api/cupos-liberados/{cupo_id}/ofertas", status_code=201)
def registrar_oferta_cupo(
    cupo_id: int, body: RegistrarOfertaRequest
) -> dict[str, Any]:
    with db_session() as conn:
        reloj = get_reloj_simulado(conn)
        cupo = _obtener_cupo_o_404(conn, cupo_id)
        elegibles, _descartados, ofertas_previas = _calcular_candidatos_cupo(
            conn, cupo, reloj
        )

        if cupo["estado"] != "disponible":
            raise HTTPException(
                status_code=409,
                detail=f"El cupo {cupo_id} no está disponible (estado actual: '{cupo['estado']}').",
            )

        ya_ofertados = {o["paciente_id"] for o in ofertas_previas}
        elegibles_por_id = {c["paciente_id"]: c for c in elegibles}

        if body.paciente_id is None:
            if not elegibles:
                raise HTTPException(
                    status_code=409,
                    detail="No quedan candidatos elegibles en la lista de espera para este cupo.",
                )
            candidato = elegibles[0]
            paciente_id = candidato["paciente_id"]
        else:
            paciente_id = body.paciente_id.strip()
            es_valida, msg = validar_oferta_nueva(
                cupo_estado=cupo["estado"],
                paciente_id=paciente_id,
                resultado=body.resultado,
                pacientes_ya_ofertados=ya_ofertados,
                candidatos_elegibles_ids=elegibles_por_id.keys(),
            )
            if not es_valida:
                raise HTTPException(status_code=409, detail=msg)
            candidato = elegibles_por_id[paciente_id]

        nueva_cita: dict[str, Any] | None = None

        if body.resultado == "aceptada":
            citas_existentes = [
                dict(r) for r in conn.execute("SELECT * FROM agenda").fetchall()
            ]
            # R6: Validar que el box en ese centro y bloque horario no tenga tope con otra cita activa
            hay_tope_box, cita_conflicto = verificar_tope_box(
                centro_id=cupo["centro_id"],
                box=cupo["box"],
                fecha_hora=cupo["fecha_hora"],
                duracion_min=cupo["duracion_min"],
                citas_existentes=citas_existentes,
            )
            if hay_tope_box and cita_conflicto is not None:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"R6 (tope de box): no se puede agendar el cupo {cupo_id} porque el box "
                        f"{cupo['box']} en {cupo['centro_id']} ya está ocupado por la cita activa "
                        f"{cita_conflicto['cita_id']} ({cita_conflicto['fecha_hora']})."
                    ),
                )

            # R4 re-check de solapamiento de paciente al momento de aceptar
            hay_tope_pac, cita_pac = verificar_solapamiento_paciente(
                paciente_id=paciente_id,
                fecha_hora=cupo["fecha_hora"],
                duracion_min=cupo["duracion_min"],
                citas_existentes=citas_existentes,
            )
            if hay_tope_pac and cita_pac is not None:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"R4: el paciente {paciente_id} tiene la cita activa "
                        f"{cita_pac['cita_id']} en horario solapado."
                    ),
                )

        # R5: Insertar en tabla ofertas_cupos (append-only)
        cur = conn.execute(
            """
            INSERT INTO ofertas_cupos (
                cupo_id, lista_espera_id, paciente_id, resultado,
                motivo_seleccion, notas, creada_en
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                cupo_id,
                candidato["id"],
                paciente_id,
                body.resultado,
                candidato["motivo"],
                body.notas,
                reloj,
            ),
        )
        oferta_id = int(cur.lastrowid)

        if body.resultado == "aceptada":
            nueva_cita_id = _siguiente_cita_id(conn)
            conn.execute(
                """
                INSERT INTO agenda (
                    cita_id, centro_id, fecha_hora, duracion_min, profesional_id,
                    box, especialidad, especialidad_codigo, tipo_consulta_codigo,
                    paciente_id, tipo_identificador, estado, origen_cupo_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmada', ?)
                """,
                (
                    nueva_cita_id,
                    cupo["centro_id"],
                    cupo["fecha_hora"],
                    cupo["duracion_min"],
                    cupo["profesional_id"],
                    cupo["box"],
                    cupo["especialidad"],
                    cupo["especialidad_codigo"],
                    cupo["tipo_consulta_codigo"],
                    paciente_id,
                    int(candidato.get("tipo_identificador", 7)),
                    cupo_id,
                ),
            )
            conn.execute(
                "UPDATE lista_espera SET estado = 'asignado' WHERE id = ?",
                (candidato["id"],),
            )
            conn.execute(
                """
                UPDATE cupos_liberados
                SET estado = 'recuperado', nueva_cita_id = ?
                WHERE cupo_id = ?
                """,
                (nueva_cita_id, cupo_id),
            )

            riesgos = _riesgo_por_paciente(conn, reloj)
            cita_row = conn.execute(
                """
                SELECT
                    a.*,
                    c.nombre AS centro_nombre,
                    ce.valor AS especialidad_oficial,
                    cc.valor AS tipo_consulta_nombre,
                    ti.valor AS tipo_identificador_nombre
                FROM agenda a
                LEFT JOIN centros c ON c.centro_id = a.centro_id
                LEFT JOIN cat_especialidades ce ON ce.codigo = a.especialidad_codigo
                LEFT JOIN cat_consulta_clinica cc ON cc.codigo = a.tipo_consulta_codigo
                LEFT JOIN cat_tipo_identificador ti ON ti.codigo = a.tipo_identificador
                WHERE a.cita_id = ?
                """,
                (nueva_cita_id,),
            ).fetchone()
            nueva_cita = _enriquecer_cita(cita_row, riesgos, reloj)

        cupo_actualizado = _obtener_cupo_o_404(conn, cupo_id)
        oferta_creada = dict(
            conn.execute(
                "SELECT * FROM ofertas_cupos WHERE oferta_id = ?", (oferta_id,)
            ).fetchone()
        )

        elegibles_restantes: list[dict[str, Any]] = []
        siguiente_candidato: dict[str, Any] | None = None
        if cupo_actualizado["estado"] == "disponible":
            elegibles_restantes, _desc, _ofr = _calcular_candidatos_cupo(
                conn, cupo_actualizado, reloj
            )
            siguiente_candidato = elegibles_restantes[0] if elegibles_restantes else None

        total_ofertas_cupo = conn.execute(
            "SELECT COUNT(*) AS n FROM ofertas_cupos WHERE cupo_id = ?", (cupo_id,)
        ).fetchone()["n"]

        return {
            "oferta": oferta_creada,
            "cupo": cupo_actualizado,
            "nueva_cita": nueva_cita,
            "siguiente_candidato": siguiente_candidato,
            "candidatos_restantes": elegibles_restantes,
            "total_ofertas_cupo": total_ofertas_cupo,
        }


# ---------------------------------------------------------------------------
# 5. GET /api/ofertas (historial inmutable)
# ---------------------------------------------------------------------------
@app.get("/api/ofertas")
def listar_ofertas(
    cupo_id: Optional[int] = Query(default=None),
    paciente_id: Optional[str] = Query(default=None),
) -> list[dict[str, Any]]:
    with db_session() as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if cupo_id is not None:
            clauses.append("o.cupo_id = ?")
            params.append(cupo_id)
        if paciente_id:
            clauses.append("o.paciente_id = ?")
            params.append(paciente_id.strip())

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT
                o.*,
                cl.cita_origen_id,
                cl.centro_id,
                cl.fecha_hora AS cupo_fecha_hora,
                cl.box AS cupo_box,
                cl.profesional_id AS cupo_profesional_id,
                cl.especialidad AS cupo_especialidad,
                cl.especialidad_codigo AS cupo_especialidad_codigo,
                cl.estado AS cupo_estado,
                cl.nueva_cita_id
            FROM ofertas_cupos o
            JOIN cupos_liberados cl ON cl.cupo_id = o.cupo_id
            {where_sql}
            ORDER BY o.oferta_id ASC
            """,
            params,
        ).fetchall()
        return [dict(r) for r in rows]


# ---------------------------------------------------------------------------
# 6. GET /api/recordatorios (citas 'agendada' priorizadas por riesgo R7)
# ---------------------------------------------------------------------------
@app.get("/api/recordatorios")
def listar_recordatorios(
    fecha: Optional[str] = Query(default=None),
    centro_id: Optional[str] = Query(default=None),
) -> list[dict[str, Any]]:
    with db_session() as conn:
        reloj = get_reloj_simulado(conn)
        riesgos = _riesgo_por_paciente(conn, reloj)

        clauses = ["a.estado = 'agendada'"]
        params: list[Any] = []
        if fecha:
            clauses.append("substr(a.fecha_hora, 1, 10) = ?")
            params.append(fecha.strip())
        if centro_id:
            clauses.append("a.centro_id = ?")
            params.append(centro_id.strip())

        where_sql = f"WHERE {' AND '.join(clauses)}"
        rows = conn.execute(
            f"""
            SELECT
                a.*,
                c.nombre AS centro_nombre,
                ce.valor AS especialidad_oficial,
                cc.valor AS tipo_consulta_nombre
            FROM agenda a
            LEFT JOIN centros c ON c.centro_id = a.centro_id
            LEFT JOIN cat_especialidades ce ON ce.codigo = a.especialidad_codigo
            LEFT JOIN cat_consulta_clinica cc ON cc.codigo = a.tipo_consulta_codigo
            {where_sql}
            ORDER BY a.fecha_hora ASC, a.cita_id ASC
            """,
            params,
        ).fetchall()

        recordatorios: list[dict[str, Any]] = []
        for r in rows:
            item = _enriquecer_cita(r, riesgos, reloj)
            if item["riesgo_inasistencia"]:
                fechas_txt = ", ".join(item["fechas_no_asistencia_90d"])
                item["nivel_prioridad_recordatorio"] = "Alta"
                item["motivo_prioridad"] = (
                    f"Alto riesgo (R7): {item['no_asistencias_90d']} inasistencias "
                    f"en los últimos 90 días ({fechas_txt})."
                )
            elif item["no_asistencias_90d"] == 1:
                fechas_txt = ", ".join(item["fechas_no_asistencia_90d"])
                item["nivel_prioridad_recordatorio"] = "Media"
                item["motivo_prioridad"] = (
                    f"1 inasistencia previa en los últimos 90 días ({fechas_txt})."
                )
            else:
                item["nivel_prioridad_recordatorio"] = "Normal"
                item["motivo_prioridad"] = "Sin inasistencias recientes en los últimos 90 días."
            recordatorios.append(item)

        recordatorios.sort(
            key=lambda x: (
                0 if x["riesgo_inasistencia"] else 1,
                -x["no_asistencias_90d"],
                x["fecha_hora"],
                x["cita_id"],
            )
        )
        return recordatorios


# ---------------------------------------------------------------------------
# 7. GET /api/dashboard (KPIs de la jefa)
# ---------------------------------------------------------------------------
@app.get("/api/dashboard")
def obtener_dashboard() -> dict[str, Any]:
    with db_session() as conn:
        reloj = get_reloj_simulado(conn)
        dt_reloj = parse_datetime(reloj)
        riesgos = _riesgo_por_paciente(conn, reloj)

        citas = [dict(r) for r in conn.execute("SELECT * FROM agenda").fetchall()]
        cupos = [dict(r) for r in conn.execute("SELECT * FROM cupos_liberados").fetchall()]
        ofertas = [dict(r) for r in conn.execute("SELECT * FROM ofertas_cupos").fetchall()]

        citas_por_estado: dict[str, int] = {
            "agendada": 0,
            "confirmada": 0,
            "llego": 0,
            "atendida": 0,
            "cancelada": 0,
            "no_asistio": 0,
        }
        for c in citas:
            citas_por_estado[c["estado"]] = citas_por_estado.get(c["estado"], 0) + 1

        liberados_total = len(cupos)
        recuperados_total = sum(1 for cp in cupos if cp["estado"] == "recuperado")

        disponibles_activos = 0
        perdidos_detalle: list[dict[str, Any]] = []
        perdidos_por_motivo: dict[str, dict[str, Any]] = {
            "no_asistio": {
                "codigo": "no_asistio",
                "descripcion": "Inasistencia del paciente (no_asistio)",
                "cantidad": 0,
            },
            "cancelacion_tardia_menor_60m": {
                "codigo": "cancelacion_tardia_menor_60m",
                "descripcion": "Cancelación tardía (< 60 minutos de anticipación)",
                "cantidad": 0,
            },
            "liberado_expirado_sin_reasignar": {
                "codigo": "liberado_expirado_sin_reasignar",
                "descripcion": "Cupo liberado expirado sin reasignar",
                "cantidad": 0,
            },
        }

        por_especialidad: dict[str, dict[str, Any]] = {}

        def _esp_bucket(esp: str, esp_cod: int) -> dict[str, Any]:
            if esp not in por_especialidad:
                por_especialidad[esp] = {
                    "especialidad": esp,
                    "especialidad_codigo": esp_cod,
                    "liberados": 0,
                    "recuperados": 0,
                    "disponibles": 0,
                    "perdidos": 0,
                }
            return por_especialidad[esp]

        for cp in cupos:
            bucket = _esp_bucket(cp["especialidad"], int(cp["especialidad_codigo"]))
            bucket["liberados"] += 1
            if cp["estado"] == "recuperado":
                bucket["recuperados"] += 1
            elif cp["estado"] == "disponible":
                dt_cupo = parse_datetime(cp["fecha_hora"])
                if dt_cupo <= dt_reloj:
                    bucket["perdidos"] += 1
                    perdidos_por_motivo["liberado_expirado_sin_reasignar"]["cantidad"] += 1
                    perdidos_detalle.append(
                        {
                            "cita_id": cp["cita_origen_id"],
                            "cupo_id": cp["cupo_id"],
                            "fecha_hora": cp["fecha_hora"],
                            "especialidad": cp["especialidad"],
                            "box": cp["box"],
                            "profesional_id": cp["profesional_id"],
                            "motivo_codigo": "liberado_expirado_sin_reasignar",
                            "motivo": "Cupo liberado que alcanzó su hora sin ser reasignado.",
                        }
                    )
                else:
                    disponibles_activos += 1
                    bucket["disponibles"] += 1

        for c in citas:
            if c["estado"] == "no_asistio":
                bucket = _esp_bucket(c["especialidad"], int(c["especialidad_codigo"]))
                bucket["perdidos"] += 1
                perdidos_por_motivo["no_asistio"]["cantidad"] += 1
                perdidos_detalle.append(
                    {
                        "cita_id": c["cita_id"],
                        "cupo_id": None,
                        "fecha_hora": c["fecha_hora"],
                        "especialidad": c["especialidad"],
                        "box": c["box"],
                        "profesional_id": c["profesional_id"],
                        "paciente_id": c["paciente_id"],
                        "motivo_codigo": "no_asistio",
                        "motivo": "Inasistencia del paciente (no_asistio): el cupo no se libera.",
                    }
                )
            elif c["estado"] == "cancelada" and not c.get("cupo_liberado"):
                bucket = _esp_bucket(c["especialidad"], int(c["especialidad_codigo"]))
                bucket["perdidos"] += 1
                perdidos_por_motivo["cancelacion_tardia_menor_60m"]["cantidad"] += 1
                perdidos_detalle.append(
                    {
                        "cita_id": c["cita_id"],
                        "cupo_id": None,
                        "fecha_hora": c["fecha_hora"],
                        "especialidad": c["especialidad"],
                        "box": c["box"],
                        "profesional_id": c["profesional_id"],
                        "paciente_id": c["paciente_id"],
                        "motivo_codigo": "cancelacion_tardia_menor_60m",
                        "motivo": c.get("motivo_no_liberacion")
                        or "Cancelación tardía (< 60 minutos de anticipación).",
                    }
                )

        perdidos_total = len(perdidos_detalle)
        tasa_recuperacion = (
            round((recuperados_total / liberados_total) * 100.0, 1)
            if liberados_total > 0
            else 0.0
        )

        ofertas_por_resultado = {"aceptada": 0, "rechazada": 0, "no_contesta": 0}
        for o in ofertas:
            ofertas_por_resultado[o["resultado"]] = (
                ofertas_por_resultado.get(o["resultado"], 0) + 1
            )

        alto_riesgo_agendados = sum(
            1
            for c in citas
            if c["estado"] == "agendada"
            and riesgos.get(c["paciente_id"], _riesgo_default(reloj))[
                "riesgo_inasistencia"
            ]
        )

        return {
            "reloj_simulado": reloj,
            "total_citas": len(citas),
            "citas_por_estado": citas_por_estado,
            "liberados": liberados_total,
            "recuperados": recuperados_total,
            "disponibles": disponibles_activos,
            "perdidos": perdidos_total,
            "tasa_recuperacion": tasa_recuperacion,
            "perdidos_por_motivo": list(perdidos_por_motivo.values()),
            "detalle_perdidos": sorted(
                perdidos_detalle, key=lambda x: (x["fecha_hora"], x["cita_id"])
            ),
            "ofertas_registradas": len(ofertas),
            "ofertas_por_resultado": ofertas_por_resultado,
            "pacientes_alto_riesgo_agendados": alto_riesgo_agendados,
            "por_especialidad": sorted(
                por_especialidad.values(), key=lambda x: x["especialidad"]
            ),
        }


# ---------------------------------------------------------------------------
# 8. POST /api/admin/reset (recarga idempotente desde los CSV)
# ---------------------------------------------------------------------------
@app.post("/api/admin/reset")
def reset_datos() -> dict[str, Any]:
    resumen = reset_and_seed()
    return {
        "status": "ok",
        "mensaje": "Base de datos reiniciada y recargada desde 01_no_show/.",
        "resumen": resumen,
    }
