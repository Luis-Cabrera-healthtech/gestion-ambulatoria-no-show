"""Pruebas de aceptación obligatorias (CA1-CA5, CIT-0068, CIT-0088, R1-R7)."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.db import get_connection
from app.domain import (
    calcular_riesgo_inasistencia,
    evaluar_liberacion_cupo,
    rankear_candidatos,
    validar_transicion_estado,
    verificar_tope_box,
)
from app.main import app
from app.seed import reset_and_seed


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provee un TestClient aislado con una SQLite temporal inicializada desde 01_no_show/."""
    db_file = tmp_path / "test_no_show.db"
    monkeypatch.setenv("NO_SHOW_DB_PATH", str(db_file))
    reset_and_seed(db_path=db_file)
    with TestClient(app) as test_client:
        yield test_client


# ---------------------------------------------------------------------------
# CA1: Priorización lista de espera Cardiología CEN-01
# ---------------------------------------------------------------------------
def test_ca1_priorizacion_cardiologia_dominio():
    cupo = {
        "especialidad": "Cardiología",
        "especialidad_codigo": 3,
        "centro_id": "CEN-01",
        "fecha_hora": "2026-12-17 10:00",
        "duracion_min": 30,
    }
    lista_espera = [
        {
            "id": 1,
            "paciente_id": "PAC-014",
            "especialidad": "Cardiología",
            "especialidad_codigo": 3,
            "prioridad": "Alta",
            "fecha_ingreso": "2026-12-01",
            "centro_id": "CEN-01",
            "estado": "activo",
        },
        {
            "id": 2,
            "paciente_id": "PAC-022",
            "especialidad": "Cardiología",
            "especialidad_codigo": 3,
            "prioridad": "Alta",
            "fecha_ingreso": "2026-11-28",
            "centro_id": "CEN-01",
            "estado": "activo",
        },
        {
            "id": 3,
            "paciente_id": "PAC-031",
            "especialidad": "Cardiología",
            "especialidad_codigo": 3,
            "prioridad": "Media",
            "fecha_ingreso": "2026-11-20",
            "centro_id": "CEN-01",
            "estado": "activo",
        },
    ]

    elegibles, _descartados = rankear_candidatos(
        cupo=cupo, lista_espera=lista_espera, citas_agenda=[]
    )
    orden = [c["paciente_id"] for c in elegibles]
    assert orden == ["PAC-022", "PAC-014", "PAC-031"]
    assert all(c["motivo"] for c in elegibles)


def test_ca1_y_extra_cit_0068_cardiologia_excluye_cen_02(client: TestClient):
    """CA1 + Extra CIT-0068: al liberarse CIT-0068 (Cardiología CEN-01),
    el ranking es PAC-022 -> PAC-014 -> PAC-031 y se excluye PAC-070 (CEN-02)."""
    resp_estado = client.post(
        "/api/citas/CIT-0068/estado",
        json={"estado": "cancelada", "reloj_simulado": "2026-12-16 12:00"},
    )
    assert resp_estado.status_code == 200
    data_estado = resp_estado.json()
    assert data_estado["cupo_liberado"] is True
    cupo_id = data_estado["cupo"]["cupo_id"]

    resp_cand = client.get(f"/api/cupos-liberados/{cupo_id}/candidatos")
    assert resp_cand.status_code == 200
    payload = resp_cand.json()

    candidatos_ids = [c["paciente_id"] for c in payload["candidatos"]]
    assert candidatos_ids[:3] == ["PAC-022", "PAC-014", "PAC-031"]
    assert "PAC-070" not in candidatos_ids

    # Validar motivo explicativo de descarte de PAC-070 por centro CEN-02
    descartados_por_id = {d["paciente_id"]: d for d in payload["descartados"]}
    assert "PAC-070" in descartados_por_id
    assert "CEN-02" in descartados_por_id["PAC-070"]["motivo_descarte"]

    # Validar motivo legible en los candidatos
    assert "Alta" in payload["candidatos"][0]["motivo"]
    assert "2026-11-28" in payload["candidatos"][0]["motivo"]


# ---------------------------------------------------------------------------
# CA2: Rechazo de PAC-022 -> siguiente PAC-014 y ofertas append-only (2 registradas)
# ---------------------------------------------------------------------------
def test_ca2_rechazo_y_ofertas_inmutables_append_only(client: TestClient):
    # Liberamos CIT-0068 (Cardiología CEN-01, 2026-12-17 10:00)
    resp_lib = client.post("/api/citas/CIT-0068/estado", json={"estado": "cancelada"})
    assert resp_lib.status_code == 200
    cupo_id = resp_lib.json()["cupo"]["cupo_id"]

    # 1ª oferta: PAC-022 rechaza
    resp_o1 = client.post(
        f"/api/cupos-liberados/{cupo_id}/ofertas",
        json={"paciente_id": "PAC-022", "resultado": "rechazada", "notas": "No puede asistir"},
    )
    assert resp_o1.status_code == 201
    data_o1 = resp_o1.json()
    assert data_o1["oferta"]["paciente_id"] == "PAC-022"
    assert data_o1["oferta"]["resultado"] == "rechazada"
    assert data_o1["siguiente_candidato"]["paciente_id"] == "PAC-014"
    assert data_o1["cupo"]["estado"] == "disponible"

    # Reintentar ofertar a PAC-022 debe fallar por R5
    resp_dup = client.post(
        f"/api/cupos-liberados/{cupo_id}/ofertas",
        json={"paciente_id": "PAC-022", "resultado": "aceptada"},
    )
    assert resp_dup.status_code == 409

    # 2ª oferta: PAC-014 acepta -> se agenda la cita y quedan 2 ofertas registradas
    resp_o2 = client.post(
        f"/api/cupos-liberados/{cupo_id}/ofertas",
        json={"paciente_id": "PAC-014", "resultado": "aceptada"},
    )
    assert resp_o2.status_code == 201
    data_o2 = resp_o2.json()
    assert data_o2["cupo"]["estado"] == "recuperado"
    assert data_o2["nueva_cita"] is not None
    assert data_o2["nueva_cita"]["paciente_id"] == "PAC-014"
    assert data_o2["nueva_cita"]["box"] == "B1"
    assert data_o2["nueva_cita"]["profesional_id"] == "PROF-01"
    assert data_o2["nueva_cita"]["fecha_hora"] == "2026-12-17 10:00"
    assert data_o2["total_ofertas_cupo"] == 2

    # Historial inmutable en GET /api/ofertas contiene ambas ofertas
    resp_hist = client.get(f"/api/ofertas?cupo_id={cupo_id}")
    assert resp_hist.status_code == 200
    ofertas = resp_hist.json()
    assert len(ofertas) == 2
    assert [(o["paciente_id"], o["resultado"]) for o in ofertas] == [
        ("PAC-022", "rechazada"),
        ("PAC-014", "aceptada"),
    ]

    # Verificar que PAC-014 quedó marcado como 'asignado' en lista_espera
    le_resp = client.get("/api/lista-espera?centro_id=CEN-01&especialidad_codigo=3")
    estados_le = {row["paciente_id"]: row["estado"] for row in le_resp.json()}
    assert estados_le["PAC-014"] == "asignado"
    assert estados_le["PAC-022"] == "activo"

    # Verificar inmutabilidad real a nivel de SQLite (triggers bloquean UPDATE y DELETE)
    conn = get_connection()
    try:
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "UPDATE ofertas_cupos SET resultado = 'aceptada' WHERE oferta_id = 1"
            )
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("DELETE FROM ofertas_cupos WHERE oferta_id = 1")
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# CA3: Cancelación con < 60 min NO libera cupo
# ---------------------------------------------------------------------------
def test_ca3_cancelacion_tardia_no_libera_cupo(client: TestClient):
    # Prueba pura en domain.py (30 min antes -> False; 60 min exactos -> True; no_asistio -> False)
    r_tardia = evaluar_liberacion_cupo("2026-12-17 10:00", "2026-12-17 09:30", "cancelada")
    assert r_tardia.se_libera is False
    assert r_tardia.minutos_anticipacion == 30

    r_limite = evaluar_liberacion_cupo("2026-12-17 10:00", "2026-12-17 09:00", "cancelada")
    assert r_limite.se_libera is True
    assert r_limite.minutos_anticipacion == 60

    r_no_show = evaluar_liberacion_cupo("2026-12-17 10:00", "2026-12-16 12:00", "no_asistio")
    assert r_no_show.se_libera is False

    # Prueba vía API: CIT-0068 es el 2026-12-17 10:00; reloj en 2026-12-17 09:30 (30 min antes)
    cupos_antes = len(client.get("/api/cupos-liberados").json())

    resp_reloj = client.put("/api/reloj", json={"reloj_simulado": "2026-12-17 09:30"})
    assert resp_reloj.status_code == 200

    resp = client.post("/api/citas/CIT-0068/estado", json={"estado": "cancelada"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["cupo_liberado"] is False
    assert body["cupo"] is None
    assert body["minutos_anticipacion"] == 30
    assert body["cita"]["estado"] == "cancelada"

    cupos_despues = len(client.get("/api/cupos-liberados").json())
    assert cupos_despues == cupos_antes

    # Verificar que aparece en perdidos del dashboard con motivo cancelación tardía
    dash = client.get("/api/dashboard").json()
    motivos = {m["codigo"]: m["cantidad"] for m in dash["perdidos_por_motivo"]}
    assert motivos["cancelacion_tardia_menor_60m"] == 1


# ---------------------------------------------------------------------------
# CA4: Máquina de estados R1 rechaza atendida -> no_asistio
# ---------------------------------------------------------------------------
def test_ca4_transicion_atendida_a_no_asistio_rechazada(client: TestClient):
    ok, msg = validar_transicion_estado("atendida", "no_asistio")
    assert ok is False
    assert "R1" in msg

    # CIT-0001 inicia en estado 'atendida'
    resp = client.post("/api/citas/CIT-0001/estado", json={"estado": "no_asistio"})
    assert resp.status_code in (409, 422)

    # También rechazar saltos inválidos (ej. agendada -> atendida)
    resp_salto = client.post("/api/citas/CIT-0049/estado", json={"estado": "atendida"})
    assert resp_salto.status_code == 409

    # Verificar cadena válida: agendada -> confirmada -> llego -> atendida
    assert client.post("/api/citas/CIT-0049/estado", json={"estado": "confirmada"}).status_code == 200
    assert client.post("/api/citas/CIT-0049/estado", json={"estado": "llego"}).status_code == 200
    assert client.post("/api/citas/CIT-0049/estado", json={"estado": "atendida"}).status_code == 200
    # Y una vez atendida, rechazar no_asistio
    assert client.post("/api/citas/CIT-0049/estado", json={"estado": "no_asistio"}).status_code == 409


# ---------------------------------------------------------------------------
# CA5: Riesgo de inasistencia (R7) para PAC-052 al 2026-12-16
# ---------------------------------------------------------------------------
def test_ca5_riesgo_inasistencia_pac_052(client: TestClient):
    # Prueba pura en domain.py
    historial = [
        {"paciente_id": "PAC-052", "fecha": "2026-07-14", "estado_final": "asistio"},
        {"paciente_id": "PAC-052", "fecha": "2026-10-05", "estado_final": "no_asistio"},
        {"paciente_id": "PAC-052", "fecha": "2026-11-20", "estado_final": "no_asistio"},
    ]
    riesgo = calcular_riesgo_inasistencia("PAC-052", historial, [], "2026-12-16")
    assert riesgo["riesgo_inasistencia"] is True
    assert riesgo["no_asistencias_90d"] == 2
    assert riesgo["fechas_no_asistencia_90d"] == ["2026-10-05", "2026-11-20"]

    # Prueba vía GET /api/agenda (PAC-052 tiene CIT-0049 el 2026-12-16 14:00)
    agenda = client.get("/api/agenda?fecha=2026-12-16&centro_id=CEN-01").json()
    cit_49 = next(c for c in agenda if c["cita_id"] == "CIT-0049")
    assert cit_49["paciente_id"] == "PAC-052"
    assert cit_49["riesgo_inasistencia"] is True
    assert cit_49["no_asistencias_90d"] == 2

    # PAC-239 tiene 1 no_asistio en historial (2026-12-06) + 1 en agenda (CIT-0026 2026-12-16) = 2
    cit_26 = next(c for c in agenda if c["cita_id"] == "CIT-0026")
    assert cit_26["paciente_id"] == "PAC-239"
    assert cit_26["riesgo_inasistencia"] is True
    assert cit_26["no_asistencias_90d"] == 2

    # Verificar que /api/recordatorios prioriza citas 'agendada' de alto riesgo (PAC-052 primero el 16-12)
    recordatorios = client.get("/api/recordatorios").json()
    assert len(recordatorios) > 0
    assert recordatorios[0]["riesgo_inasistencia"] is True
    assert recordatorios[0]["cita_id"] == "CIT-0049"
    assert recordatorios[0]["paciente_id"] == "PAC-052"


# ---------------------------------------------------------------------------
# Extra CIT-0088: Dermatología 2026-12-17 11:00 -> salta PAC-060 (tope CIT-0086)
# ---------------------------------------------------------------------------
def test_extra_cit_0088_dermatologia_salta_pac_060_por_solapamiento(client: TestClient):
    resp_lib = client.post(
        "/api/citas/CIT-0088/estado",
        json={"estado": "cancelada", "reloj_simulado": "2026-12-16 12:00"},
    )
    assert resp_lib.status_code == 200
    cupo_id = resp_lib.json()["cupo"]["cupo_id"]

    resp_cand = client.get(f"/api/cupos-liberados/{cupo_id}/candidatos")
    assert resp_cand.status_code == 200
    payload = resp_cand.json()

    candidatos_ids = [c["paciente_id"] for c in payload["candidatos"]]
    assert candidatos_ids[0] == "PAC-061"
    assert "PAC-060" not in candidatos_ids
    assert "PAC-060" in payload["candidatos"][0]["motivo"]
    assert "CIT-0086" in payload["candidatos"][0]["motivo"]

    descartados_por_id = {d["paciente_id"]: d for d in payload["descartados"]}
    assert "PAC-060" in descartados_por_id
    assert "CIT-0086" in descartados_por_id["PAC-060"]["motivo_descarte"]


# ---------------------------------------------------------------------------
# R6: Sin tope de box (dominio + POST /api/citas + aceptación de oferta)
# ---------------------------------------------------------------------------
def test_r6_sin_tope_de_box(client: TestClient):
    # 1) Dominio puro
    existentes = [
        {
            "cita_id": "CIT-0068",
            "centro_id": "CEN-01",
            "box": "B1",
            "fecha_hora": "2026-12-17 10:00",
            "duracion_min": 30,
            "estado": "confirmada",
        }
    ]
    hay_tope, conflicto = verificar_tope_box("CEN-01", "B1", "2026-12-17 10:15", 30, existentes)
    assert hay_tope is True
    assert conflicto["cita_id"] == "CIT-0068"

    # Horario consecutivo (10:30) no se solapa
    hay_tope_ok, _ = verificar_tope_box("CEN-01", "B1", "2026-12-17 10:30", 30, existentes)
    assert hay_tope_ok is False

    # Mismo horario pero distinto centro (CEN-02) no se solapa
    hay_tope_centro, _ = verificar_tope_box("CEN-02", "B1", "2026-12-17 10:00", 30, existentes)
    assert hay_tope_centro is False

    # 2) Vía POST /api/citas: intentar crear una cita en (CEN-01, B1) a las 2026-12-17 10:00 (ocupado por CIT-0068)
    resp_conflicto = client.post(
        "/api/citas",
        json={
            "centro_id": "CEN-01",
            "fecha_hora": "2026-12-17 10:00",
            "duracion_min": 30,
            "profesional_id": "PROF-01",
            "box": "B1",
            "especialidad": "Cardiología",
            "especialidad_codigo": 3,
            "tipo_consulta_codigo": 1,
            "paciente_id": "PAC-999",
            "estado": "agendada",
        },
    )
    assert resp_conflicto.status_code == 409
    assert "R6" in resp_conflicto.json()["detail"]

    # 3) Vía aceptación de oferta: liberamos CIT-0068, luego alguien ocupa ese mismo box B1 a las 10:00,
    #    y al intentar aceptar el cupo liberado debe rechazarse por R6.
    resp_lib = client.post("/api/citas/CIT-0068/estado", json={"estado": "cancelada"})
    assert resp_lib.status_code == 200
    cupo_id = resp_lib.json()["cupo"]["cupo_id"]

    # Ocupamos el box B1 a las 2026-12-17 10:00 con otra cita directa
    resp_ocupar = client.post(
        "/api/citas",
        json={
            "centro_id": "CEN-01",
            "fecha_hora": "2026-12-17 10:00",
            "duracion_min": 30,
            "profesional_id": "PROF-01",
            "box": "B1",
            "especialidad": "Cardiología",
            "especialidad_codigo": 3,
            "tipo_consulta_codigo": 1,
            "paciente_id": "PAC-999",
            "estado": "confirmada",
        },
    )
    assert resp_ocupar.status_code == 201

    # Intentar aceptar la oferta para PAC-022 ahora viola R6 -> HTTP 409
    resp_aceptar = client.post(
        f"/api/cupos-liberados/{cupo_id}/ofertas",
        json={"paciente_id": "PAC-022", "resultado": "aceptada"},
    )
    assert resp_aceptar.status_code == 409
    assert "R6" in resp_aceptar.json()["detail"]


# ---------------------------------------------------------------------------
# Endpoints adicionales: Dashboard, Catálogos N°231, no_contesta y Reset idempotente
# ---------------------------------------------------------------------------
def test_dashboard_catalogos_y_reset_idempotente(client: TestClient):
    # Catálogos N°231 cargados correctamente (UTF-8 BOM + ';')
    cats = client.get("/api/catalogos").json()
    esp_map = {e["codigo"]: e["valor"] for e in cats["especialidades"]}
    assert esp_map[3] == "Cardiología"
    assert esp_map[12] == "Dermatología"
    com_map = {c["codigo"]: c["valor"] for c in cats["comunas"]}
    assert com_map[13123] == "Providencia"
    assert com_map[13120] == "Ñuñoa"

    # Dashboard inicial: 5 cupos liberados iniciales (canceladas futuras del CSV), 9 no_asistio perdidos
    dash_ini = client.get("/api/dashboard").json()
    assert dash_ini["liberados"] == 5
    assert dash_ini["recuperados"] == 0
    assert dash_ini["perdidos"] == 9
    assert dash_ini["tasa_recuperacion"] == 0.0

    # Tomamos el primer cupo liberado de Cardiología (CIT-0052): PAC-022 no_contesta, PAC-014 acepta
    cupos = client.get("/api/cupos-liberados?especialidad_codigo=3").json()
    cupo_id = cupos[0]["cupo_id"]

    r1 = client.post(
        f"/api/cupos-liberados/{cupo_id}/ofertas",
        json={"paciente_id": "PAC-022", "resultado": "no_contesta"},
    )
    assert r1.status_code == 201
    assert r1.json()["siguiente_candidato"]["paciente_id"] == "PAC-014"

    r2 = client.post(
        f"/api/cupos-liberados/{cupo_id}/ofertas",
        json={"paciente_id": "PAC-014", "resultado": "aceptada"},
    )
    assert r2.status_code == 201

    dash_post = client.get("/api/dashboard").json()
    assert dash_post["liberados"] == 5
    assert dash_post["recuperados"] == 1
    assert dash_post["tasa_recuperacion"] == 20.0
    assert dash_post["ofertas_registradas"] == 2

    # POST /api/admin/reset restaura todo de forma idempotente
    r_reset = client.post("/api/admin/reset")
    assert r_reset.status_code == 200
    assert r_reset.json()["resumen"]["agenda"] == 153
    assert r_reset.json()["resumen"]["lista_espera"] == 40
    assert r_reset.json()["resumen"]["historial_asistencia"] == 396

    dash_reset = client.get("/api/dashboard").json()
    assert dash_reset["liberados"] == 5
    assert dash_reset["recuperados"] == 0
    assert dash_reset["ofertas_registradas"] == 0
    assert client.get("/api/reloj").json()["reloj_simulado"] == "2026-12-16 12:00"


def test_agenda_filtros_y_cors(client: TestClient):
    resp = client.get(
        "/api/agenda?fecha=2026-12-17&centro_id=CEN-01&profesional_id=PROF-01&box=B1",
        headers={"Origin": "http://localhost:5173"},
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") in ("http://localhost:5173", "*")

    citas = resp.json()
    assert len(citas) > 0
    for c in citas:
        assert c["fecha_hora"].startswith("2026-12-17")
        assert c["centro_id"] == "CEN-01"
        assert c["profesional_id"] == "PROF-01"
        assert c["box"] == "B1"
        assert "riesgo_inasistencia" in c

