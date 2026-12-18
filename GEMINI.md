# Contexto del Proyecto: Desafío UC CHRISTUS - Problema 1 (No-show: cupos que no se pierden)

Aplicación full-stack ambulatoria para gestionar agenda diaria, registrar llegadas/inasistencias/cancelaciones y ofrecer cupos liberados a la lista de espera priorizada.

## Stack Técnico
- **Backend:** Python 3.11+, FastAPI, SQLite (SQLAlchemy o sqlite3 limpio), Pydantic, Pytest.
- **Frontend:** React + Vite + Tailwind CSS + Lucide Icons.
- **Datos fuente:** Carpeta `./01_no_show/` (NO modificar los CSV ni JSON originales).

## Reglas de Datos Exactas
- **Fecha/hora de referencia por defecto:** `2026-12-16 12:00` (el sistema debe soportar un reloj simulado configurable desde la UI/API).
- **`agenda.csv`:** columnas `cita_id,fecha_hora,duracion_min,profesional_id,box,especialidad,especialidad_codigo,tipo_consulta_codigo,paciente_id,tipo_identificador,estado`. Todas las citas iniciales pertenecen a `CEN-01`.
- **`centros.csv`:** `centro_id,nombre,codigo_deis,region_codigo,comuna_codigo`.
- **`lista_espera.csv`:** `paciente_id,tipo_identificador,especialidad,especialidad_codigo,prioridad,fecha_ingreso,centro_id`.
- **`historial_asistencia.csv`:** `paciente_id,fecha,estado_final` (`asistio`, `no_asistio`, `cancelada`).
- **Estados exactos de cita (SIN tildes):** `agendada`, `confirmada`, `llego`, `atendida`, `cancelada`, `no_asistio`.

## Reglas de Negocio (R1 - R7)
- **R1 (Máquina de estados):**
  - `agendada` -> `confirmada`, `cancelada`, `no_asistio`
  - `confirmada` -> `llego`, `cancelada`, `no_asistio`
  - `llego` -> `atendida`
  - Cualquier otra transición (ej. `atendida` -> `no_asistio`) debe rechazarse con HTTP 409/422.
- **R2 (Liberación de cupo):**
  - Al cancelar una cita, solo queda liberado si `(fecha_hora_cita - reloj_simulado) >= 60 minutos`.
  - Si faltan < 60 min o el estado es `no_asistio`, el cupo NO se libera (queda perdido).
- **R3 (Priorización lista de espera):**
  - Orden: `prioridad` (`Alta`=1, `Media`=2, `Baja`=3) y luego `fecha_ingreso` más antigua (ASC).
- **R4 (Elegibilidad):**
  - Solo candidatos del mismo `especialidad_codigo` (Norma N°231), mismo `centro_id`, activos en lista de espera y SIN otra cita activa en `agenda` que se solape con el bloque horario del cupo.
- **R5 (Ofertas inmutables):**
  - Tabla `ofertas_cupos` *append-only* (prohibido borrar o sobrescribir ofertas).
  - Si rechaza o no contesta, el cupo pasa al siguiente candidato elegible excluyendo a quienes ya fueron ofertados para ese cupo.
  - Si acepta, se crea automáticamente la nueva cita en ese box/profesional/horario y se marca al paciente como `asignado` en lista de espera.
- **R6 (Sin tope de box):**
  - Dos citas activas (`agendada`, `confirmada`, `llego`, `atendida`) no pueden ocupar el mismo `(centro_id, box)` en horarios solapados.
- **R7 (Riesgo de inasistencia):**
  - Paciente con >= 2 eventos `no_asistio` en los últimos 90 días contados desde la fecha de referencia (`2026-12-16`, es decir >= `2026-09-17`), considerando `historial_asistencia` + `agenda`.

## Criterios de Aceptación Obligatorios (en `pytest`)
- **CA1:** Cardiología en `CEN-01`: `PAC-022` (Alta, 2026-11-28) -> `PAC-014` (Alta, 2026-12-01) -> `PAC-031` (Media, 2026-11-20).
- **CA2:** Cuando `PAC-022` rechaza, el siguiente es `PAC-014` y quedan 2 ofertas registradas.
- **CA3:** Cita `2026-12-17 10:00` cancelada a las `2026-12-17 09:30` (30 min antes) NO libera cupo.
- **CA4:** Transición `atendida` -> `no_asistio` rechazada.
- **CA5:** `PAC-052` (no_asistio el `2026-10-05` y `2026-11-20`) tiene `riesgo_inasistencia = true` al `2026-12-16`.
- **Extra `CIT-0068`:** Al liberarse Cardiología en `CEN-01`, 1° `PAC-022`, 2° `PAC-014`, excluyendo `PAC-070` (`CEN-02`).
- **Extra `CIT-0088`:** Al liberarse Dermatología `2026-12-17 11:00`, 1° `PAC-061`, saltando a `PAC-060` porque ya tiene `CIT-0086` a la misma hora.