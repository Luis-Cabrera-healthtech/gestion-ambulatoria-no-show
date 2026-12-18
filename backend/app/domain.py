"""Reglas de negocio puras (R1 a R7) para No-show: cupos que no se pierden."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Iterable, Mapping

DEFAULT_RELOJ_SIMULADO = "2026-12-16 12:00"

ESTADOS_VALIDOS: frozenset[str] = frozenset(
    {"agendada", "confirmada", "llego", "atendida", "cancelada", "no_asistio"}
)
ESTADOS_ACTIVOS: frozenset[str] = frozenset(
    {"agendada", "confirmada", "llego", "atendida"}
)

TRANSICIONES_VALIDAS: dict[str, frozenset[str]] = {
    "agendada": frozenset({"confirmada", "cancelada", "no_asistio"}),
    "confirmada": frozenset({"llego", "cancelada", "no_asistio"}),
    "llego": frozenset({"atendida"}),
    "atendida": frozenset(),
    "cancelada": frozenset(),
    "no_asistio": frozenset(),
}

PRIORIDAD_ORDEN: dict[str, int] = {
    "Alta": 1,
    "Media": 2,
    "Baja": 3,
}

RESULTADOS_OFERTA_VALIDOS: frozenset[str] = frozenset(
    {"aceptada", "rechazada", "no_contesta"}
)

MINUTOS_MINIMOS_LIBERACION = 60
VENTANA_RIESGO_DIAS = 90
UMBRAL_RIESGO_NO_ASISTIO = 2


@dataclass(frozen=True)
class ResultadoLiberacion:
    se_libera: bool
    minutos_anticipacion: int | None
    motivo: str


def parse_datetime(valor: str | datetime) -> datetime:
    """Parsea fecha/hora en formato YYYY-MM-DD HH:MM(:SS) o ISO 8601."""
    if isinstance(valor, datetime):
        return valor.replace(tzinfo=None)
    texto = valor.strip().replace("T", " ")
    for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(texto, fmt)
        except ValueError:
            continue
    raise ValueError(
        f"Formato de fecha/hora inválido: '{valor}'. Use 'YYYY-MM-DD HH:MM'."
    )


def format_datetime(valor: datetime) -> str:
    return valor.strftime("%Y-%m-%d %H:%M")


def parse_date(valor: str | date | datetime) -> date:
    """Extrae fecha YYYY-MM-DD desde string, date o datetime."""
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    texto = valor.strip()
    if len(texto) >= 10:
        return datetime.strptime(texto[:10], "%Y-%m-%d").date()
    raise ValueError(f"Formato de fecha inválido: '{valor}'. Use 'YYYY-MM-DD'.")


def hay_solapamiento(
    inicio_a: str | datetime,
    duracion_a_min: int,
    inicio_b: str | datetime,
    duracion_b_min: int,
) -> bool:
    """Retorna True si los intervalos semiabiertos [inicio, fin) se solapan."""
    dt_a = parse_datetime(inicio_a)
    dt_b = parse_datetime(inicio_b)
    fin_a = dt_a + timedelta(minutes=int(duracion_a_min))
    fin_b = dt_b + timedelta(minutes=int(duracion_b_min))
    return dt_a < fin_b and dt_b < fin_a


# ---------------------------------------------------------------------------
# R1: Máquina de estados de cita
# ---------------------------------------------------------------------------
def transiciones_permitidas(estado_actual: str) -> list[str]:
    return sorted(TRANSICIONES_VALIDAS.get(estado_actual, frozenset()))


def validar_transicion_estado(estado_actual: str, nuevo_estado: str) -> tuple[bool, str]:
    """Valida R1: transiciones permitidas de la máquina de estados."""
    if estado_actual not in ESTADOS_VALIDOS:
        return False, f"Estado actual desconocido: '{estado_actual}'."
    if nuevo_estado not in ESTADOS_VALIDOS:
        return (
            False,
            f"Estado destino inválido: '{nuevo_estado}'. "
            f"Estados válidos: {', '.join(sorted(ESTADOS_VALIDOS))}.",
        )
    permitidos = TRANSICIONES_VALIDAS[estado_actual]
    if nuevo_estado not in permitidos:
        permitidos_txt = ", ".join(sorted(permitidos)) if permitidos else "ninguna (estado terminal)"
        return (
            False,
            f"Transición rechazada por R1: '{estado_actual}' -> '{nuevo_estado}' no está permitida. "
            f"Transiciones válidas desde '{estado_actual}': {permitidos_txt}.",
        )
    return True, f"Transición válida: '{estado_actual}' -> '{nuevo_estado}'."


# ---------------------------------------------------------------------------
# R2: Liberación de cupo (>= 60 min de anticipación respecto a reloj_simulado)
# ---------------------------------------------------------------------------
def evaluar_liberacion_cupo(
    fecha_hora_cita: str | datetime,
    reloj_simulado: str | datetime,
    nuevo_estado: str,
) -> ResultadoLiberacion:
    """Evalúa R2: solo una cancelación con >= 60 min libera el cupo."""
    if nuevo_estado == "no_asistio":
        return ResultadoLiberacion(
            se_libera=False,
            minutos_anticipacion=None,
            motivo="Inasistencia del paciente (no_asistio): el cupo no se libera y queda perdido.",
        )

    if nuevo_estado != "cancelada":
        return ResultadoLiberacion(
            se_libera=False,
            minutos_anticipacion=None,
            motivo=f"El estado '{nuevo_estado}' no genera liberación de cupo.",
        )

    dt_cita = parse_datetime(fecha_hora_cita)
    dt_reloj = parse_datetime(reloj_simulado)
    delta_segundos = (dt_cita - dt_reloj).total_seconds()
    minutos = int(delta_segundos // 60)

    if delta_segundos >= MINUTOS_MINIMOS_LIBERACION * 60:
        return ResultadoLiberacion(
            se_libera=True,
            minutos_anticipacion=minutos,
            motivo=(
                f"Cancelación con {minutos} min de anticipación (>= {MINUTOS_MINIMOS_LIBERACION} min): "
                "cupo liberado para lista de espera."
            ),
        )

    return ResultadoLiberacion(
        se_libera=False,
        minutos_anticipacion=minutos,
        motivo=(
            f"Cancelación tardía con {minutos} min de anticipación (< {MINUTOS_MINIMOS_LIBERACION} min): "
            "el cupo no se libera y queda perdido."
        ),
    )


# ---------------------------------------------------------------------------
# R6 & R4: No solapamiento de box y no solapamiento de paciente
# ---------------------------------------------------------------------------
def verificar_tope_box(
    centro_id: str,
    box: str,
    fecha_hora: str | datetime,
    duracion_min: int,
    citas_existentes: Iterable[Mapping[str, Any]],
    excluir_cita_id: str | None = None,
) -> tuple[bool, dict[str, Any] | None]:
    """Valida R6: dos citas activas no pueden ocupar el mismo (centro_id, box) en horarios solapados."""
    for cita in citas_existentes:
        if excluir_cita_id and cita.get("cita_id") == excluir_cita_id:
            continue
        if cita.get("estado") not in ESTADOS_ACTIVOS:
            continue
        if cita.get("centro_id", "CEN-01") != centro_id:
            continue
        if cita.get("box") != box:
            continue
        if hay_solapamiento(fecha_hora, duracion_min, cita["fecha_hora"], cita["duracion_min"]):
            return True, dict(cita)
    return False, None


def verificar_solapamiento_paciente(
    paciente_id: str,
    fecha_hora: str | datetime,
    duracion_min: int,
    citas_existentes: Iterable[Mapping[str, Any]],
    excluir_cita_id: str | None = None,
) -> tuple[bool, dict[str, Any] | None]:
    """Valida R4: un paciente no puede tener otra cita activa en horario solapado."""
    for cita in citas_existentes:
        if excluir_cita_id and cita.get("cita_id") == excluir_cita_id:
            continue
        if cita.get("estado") not in ESTADOS_ACTIVOS:
            continue
        if cita.get("paciente_id") != paciente_id:
            continue
        if hay_solapamiento(fecha_hora, duracion_min, cita["fecha_hora"], cita["duracion_min"]):
            return True, dict(cita)
    return False, None


# ---------------------------------------------------------------------------
# R3, R4 y R5: Ranking de lista de espera con explicación legible
# ---------------------------------------------------------------------------
def _clave_prioridad(candidato: Mapping[str, Any]) -> tuple[int, str, str]:
    prioridad = str(candidato.get("prioridad", "Baja"))
    peso = PRIORIDAD_ORDEN.get(prioridad, 99)
    fecha_ingreso = str(candidato.get("fecha_ingreso", "9999-12-31"))
    paciente_id = str(candidato.get("paciente_id", ""))
    return (peso, fecha_ingreso, paciente_id)


def rankear_candidatos(
    cupo: Mapping[str, Any],
    lista_espera: Iterable[Mapping[str, Any]],
    citas_agenda: Iterable[Mapping[str, Any]],
    pacientes_ya_ofertados: Iterable[str] = (),
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Aplica R3 (prioridad + antigüedad), R4 (especialidad, centro, sin solapamiento)
    y R5 (excluye pacientes ya ofertados para este cupo).

    Retorna (elegibles_ordenados, descartados_relevantes).
    """
    ofertados_set = set(pacientes_ya_ofertados)
    citas_lista = [dict(c) for c in citas_agenda]

    cupo_esp_cod = int(cupo["especialidad_codigo"])
    cupo_centro = str(cupo["centro_id"])
    cupo_fecha_hora = cupo["fecha_hora"]
    cupo_duracion = int(cupo["duracion_min"])
    cupo_esp_nombre = str(cupo.get("especialidad", f"código {cupo_esp_cod}"))

    elegibles_raw: list[dict[str, Any]] = []
    descartados: list[dict[str, Any]] = []

    for item in lista_espera:
        cand = dict(item)
        estado_le = cand.get("estado", "activo")
        cand_esp_cod = int(cand["especialidad_codigo"])

        # Solo evaluamos o reportamos candidatos de la misma especialidad N°231
        if cand_esp_cod != cupo_esp_cod:
            continue

        if estado_le != "activo":
            descartados.append(
                {
                    **cand,
                    "motivo_descarte": f"Estado en lista de espera es '{estado_le}' (ya asignado).",
                }
            )
            continue

        if str(cand["centro_id"]) != cupo_centro:
            descartados.append(
                {
                    **cand,
                    "motivo_descarte": (
                        f"Excluido por R4: pertenece al centro {cand['centro_id']} "
                        f"(el cupo corresponde a {cupo_centro})."
                    ),
                }
            )
            continue

        if cand["paciente_id"] in ofertados_set:
            descartados.append(
                {
                    **cand,
                    "motivo_descarte": "Excluido por R5: ya recibió una oferta previa para este cupo.",
                }
            )
            continue

        tiene_tope, cita_conflicto = verificar_solapamiento_paciente(
            paciente_id=cand["paciente_id"],
            fecha_hora=cupo_fecha_hora,
            duracion_min=cupo_duracion,
            citas_existentes=citas_lista,
        )
        if tiene_tope and cita_conflicto is not None:
            descartados.append(
                {
                    **cand,
                    "motivo_descarte": (
                        f"Excluido por R4: ya tiene la cita activa {cita_conflicto['cita_id']} "
                        f"({cita_conflicto['especialidad']}) en horario solapado ({cita_conflicto['fecha_hora']})."
                    ),
                    "cita_conflicto_id": cita_conflicto["cita_id"],
                }
            )
            continue

        elegibles_raw.append(cand)

    elegibles_ordenados = sorted(elegibles_raw, key=_clave_prioridad)
    descartados_ordenados = sorted(descartados, key=_clave_prioridad)

    # Identificamos si algún candidato con mejor prioridad/antigüedad del mismo centro fue saltado por tope horario
    saltados_tope = [
        d for d in descartados_ordenados
        if d.get("centro_id") == cupo_centro and d.get("cita_conflicto_id")
    ]

    resultado: list[dict[str, Any]] = []
    for idx, cand in enumerate(elegibles_ordenados, start=1):
        partes = [
            f"#{idx} elegible",
            f"Prioridad {cand['prioridad']}",
            f"ingreso {cand['fecha_ingreso']}",
            f"misma especialidad ({cupo_esp_nombre}, N°231 cód. {cupo_esp_cod}) y centro {cupo_centro}",
            "sin tope horario",
        ]
        if idx == 1:
            partes[2] = f"ingreso más antiguo en su prioridad ({cand['fecha_ingreso']})"
            # Mencionar si se saltó a alguien de mayor prioridad/antigüedad por tope horario
            saltados_antes = [
                s for s in saltados_tope if _clave_prioridad(s) < _clave_prioridad(cand)
            ]
            if saltados_antes:
                nombres = ", ".join(
                    f"{s['paciente_id']} (cita {s['cita_conflicto_id']})"
                    for s in saltados_antes
                )
                partes.append(f"se saltó a {nombres} por solapamiento horario")
        else:
            prev = elegibles_ordenados[idx - 2]
            if PRIORIDAD_ORDEN.get(cand["prioridad"], 99) == PRIORIDAD_ORDEN.get(prev["prioridad"], 99):
                partes[2] = (
                    f"ingreso {cand['fecha_ingreso']} "
                    f"(después de {prev['paciente_id']} del {prev['fecha_ingreso']})"
                )
            else:
                partes[1] = f"Prioridad {cand['prioridad']} (después de prioridad {prev['prioridad']})"

        resultado.append(
            {
                **cand,
                "posicion": idx,
                "motivo": " — ".join(partes[:2]) + ": " + ", ".join(partes[2:]) + ".",
            }
        )

    return resultado, descartados_ordenados


# ---------------------------------------------------------------------------
# R5: Validación de registro de oferta inmutable
# ---------------------------------------------------------------------------
def validar_oferta_nueva(
    cupo_estado: str,
    paciente_id: str,
    resultado: str,
    pacientes_ya_ofertados: Iterable[str],
    candidatos_elegibles_ids: Iterable[str],
) -> tuple[bool, str]:
    """Valida que una oferta pueda registrarse en la tabla append-only."""
    if cupo_estado != "disponible":
        return (
            False,
            f"El cupo no está disponible para ofertas (estado actual: '{cupo_estado}').",
        )
    if resultado not in RESULTADOS_OFERTA_VALIDOS:
        return (
            False,
            f"Resultado de oferta inválido: '{resultado}'. "
            f"Valores permitidos: {', '.join(sorted(RESULTADOS_OFERTA_VALIDOS))}.",
        )
    if paciente_id in set(pacientes_ya_ofertados):
        return (
            False,
            f"R5: el paciente {paciente_id} ya recibió una oferta previa para este cupo.",
        )
    if paciente_id not in set(candidatos_elegibles_ids):
        return (
            False,
            f"R4: el paciente {paciente_id} no es elegible para este cupo "
            "(verifique centro, especialidad, estado activo y solapamiento horario).",
        )
    return True, "Oferta válida."


# ---------------------------------------------------------------------------
# R7: Riesgo de inasistencia (>= 2 no_asistio en los últimos 90 días)
# ---------------------------------------------------------------------------
def calcular_riesgo_todos_pacientes(
    historial_asistencia: Iterable[Mapping[str, Any]],
    citas_agenda: Iterable[Mapping[str, Any]],
    fecha_referencia: str | date | datetime = DEFAULT_RELOJ_SIMULADO,
) -> dict[str, dict[str, Any]]:
    """Calcula R7 para todos los pacientes presentes en historial o agenda."""
    ref_date = parse_date(fecha_referencia)
    inicio_ventana = ref_date - timedelta(days=VENTANA_RIESGO_DIAS)

    eventos_por_paciente: dict[str, list[str]] = {}

    for row in historial_asistencia:
        if row.get("estado_final") != "no_asistio":
            continue
        ev_date = parse_date(row["fecha"])
        if inicio_ventana <= ev_date <= ref_date:
            pid = str(row["paciente_id"])
            eventos_por_paciente.setdefault(pid, []).append(ev_date.isoformat())

    for cita in citas_agenda:
        if cita.get("estado") != "no_asistio":
            continue
        ev_date = parse_date(cita["fecha_hora"])
        if inicio_ventana <= ev_date <= ref_date:
            pid = str(cita["paciente_id"])
            eventos_por_paciente.setdefault(pid, []).append(ev_date.isoformat())

    resultado: dict[str, dict[str, Any]] = {}
    for pid, fechas in eventos_por_paciente.items():
        fechas_ord = sorted(fechas)
        conteo = len(fechas_ord)
        resultado[pid] = {
            "riesgo_inasistencia": conteo >= UMBRAL_RIESGO_NO_ASISTIO,
            "no_asistencias_90d": conteo,
            "fechas_no_asistencia_90d": fechas_ord,
            "ventana_desde": inicio_ventana.isoformat(),
            "ventana_hasta": ref_date.isoformat(),
        }
    return resultado


def calcular_riesgo_inasistencia(
    paciente_id: str,
    historial_asistencia: Iterable[Mapping[str, Any]],
    citas_agenda: Iterable[Mapping[str, Any]],
    fecha_referencia: str | date | datetime = DEFAULT_RELOJ_SIMULADO,
) -> dict[str, Any]:
    """Calcula R7 para un paciente específico."""
    ref_date = parse_date(fecha_referencia)
    inicio_ventana = ref_date - timedelta(days=VENTANA_RIESGO_DIAS)

    todos = calcular_riesgo_todos_pacientes(
        historial_asistencia=historial_asistencia,
        citas_agenda=citas_agenda,
        fecha_referencia=ref_date,
    )
    return todos.get(
        paciente_id,
        {
            "riesgo_inasistencia": False,
            "no_asistencias_90d": 0,
            "fechas_no_asistencia_90d": [],
            "ventana_desde": inicio_ventana.isoformat(),
            "ventana_hasta": ref_date.isoformat(),
        },
    )
