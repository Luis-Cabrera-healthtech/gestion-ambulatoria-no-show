# Desafío UC CHRISTUS — No-show: cupos que no se pierden

Aplicación full-stack de gestión ambulatoria orientada a reducir la pérdida de horas médicas por inasistencias (*no-show*) y cancelaciones oportunas. Permite operar la agenda diaria por box, aplicar reglas estrictas de transición de estado y liberación de cupos, ofrecer bloques liberados a la lista de espera priorizada con trazabilidad inmutable, priorizar recordatorios según riesgo de inasistencia y monitorear indicadores de recuperación para la jefatura.

> **Datos ficticios:** Todos los registros en `01_no_show/` son 100 % ficticios y **no se modifican** en tiempo de ejecución. La aplicación los importa de forma idempotente hacia SQLite.

---

## 1. Resumen ejecutivo y arquitectura

### ¿Qué resuelve?
En operación ambulatoria, cuando un paciente cancela con anticipación o no se presenta, los bloques liberados suelen perderse por falta de priorización clara, validación manual de topes horarios o ausencia de trazabilidad. Esta herramienta centraliza el flujo en cuatro vistas:

- **Agenda (Secretaria):** Operación diaria agrupada por box con filtros por día (`2026-12-16` a `2026-12-18`), profesional y box; botones restringidos a las transiciones válidas (R1), alertas de riesgo de inasistencia (R7) y apertura automática del modal de ofertas al liberar un cupo (R2).
- **Cupos Liberados:** Listado de bloques disponibles/recuperados con acceso rápido al candidato `#1`, motivo legible de priorización (R3/R4) y registro de ofertas inmutables (R5).
- **Recordatorios:** Citas en estado `agendada` priorizadas por riesgo de inasistencia (R7) para confirmar primero a los pacientes con mayor probabilidad de faltar.
- **Panel Jefa:** Indicadores ejecutivos (`liberados`, `recuperados`, `disponibles`, `perdidos` por motivo, `tasa_recuperacion`), desglose por especialidad y auditoría *append-only* de todas las ofertas emitidas.

### Stack técnico

| Capa | Tecnologías |
|---|---|
| **Backend (`backend/`)** | Python 3.11+ (probado en 3.13), FastAPI, SQLite (`sqlite3` con `foreign_keys` y triggers), Pydantic v2, Uvicorn, Pytest + HTTPX |
| **Frontend (`frontend/`)** | React 19, Vite 6, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide Icons |
| **Estándares** | Códigos oficiales **Norma Técnica N°231 (DEIS/MINSAL)** en `01_no_show/codigos_n231/` |

### Estructura de carpetas

```text
Desafio UC CHRISTUS/
├── 01_no_show/                    # Datos fuente CSV/JSON originales (solo lectura)
│   ├── agenda.csv
│   ├── centros.csv
│   ├── lista_espera.csv
│   ├── historial_asistencia.csv
│   ├── ejemplos_aceptacion.json
│   └── codigos_n231/              # Catálogos oficiales N°231 (UTF-8 con BOM, separador ';')
├── backend/
│   ├── app/
│   │   ├── db.py                  # Esquema SQLite, conexión y triggers append-only (R5)
│   │   ├── domain.py              # Reglas de negocio puras R1–R7
│   │   ├── seed.py                # Carga y reinicio idempotente desde CSV
│   │   ├── schemas.py             # Esquemas Pydantic de entrada/salida
│   │   └── main.py                # Endpoints REST FastAPI + CORS
│   ├── tests/
│   │   └── test_aceptacion.py     # Suite Pytest (10 pruebas de aceptación y reglas)
│   ├── data/                      # Base de datos SQLite generada (no_show.db)
│   ├── pytest.ini
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/client.js          # Cliente HTTP conectado a VITE_API_URL
│   │   ├── utils/formatters.js    # Etiquetas, colores semánticos y helpers de fecha/hora
│   │   ├── components/
│   │   │   ├── Sidebar.jsx        # Barra lateral institucional fija (220px): nav, centro y secretaria
│   │   │   ├── TopBar.jsx         # Barra superior delgada (52px): reloj simulado y botón reset
│   │   │   ├── AgendaTab.jsx      # Vista por box con transiciones R1 y banner R2
│   │   │   ├── CuposTab.jsx       # Gestión de cupos liberados
│   │   │   ├── RecordatoriosTab.jsx # Confirmación priorizada por riesgo R7
│   │   │   ├── DashboardTab.jsx   # KPIs de jefatura y tabla de auditoría R5
│   │   │   ├── OfferModal.jsx     # Modal de ofertas con candidato #1 y descartados
│   │   │   └── Toast.jsx          # Notificaciones no intrusivas
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css              # Configuración Tailwind v4 + tokens institucionales
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── .gitignore
├── GEMINI.md                      # Contexto y reglas del proyecto para desarrollo asistido
└── README.md
```

### Principales endpoints REST

| Método y ruta | Descripción |
|---|---|
| `GET /api/agenda` | Lista citas filtrables por `fecha`, `centro_id`, `profesional_id`, `box`, `estado`, `especialidad_codigo`. Incluye `riesgo_inasistencia`, `no_asistencias_90d` y `transiciones_permitidas`. |
| `POST /api/citas` | Crea una nueva cita validando R6 (sin tope de box) y solapamiento de paciente. |
| `POST /api/citas/{cita_id}/estado` | Valida R1 (HTTP `409` si es inválida), evalúa R2 si es `cancelada` y crea el cupo liberado si corresponde (≥ 60 min). |
| `GET /api/cupos-liberados` | Lista cupos liberados con conteo de ofertas y vista previa del siguiente candidato. |
| `GET /api/cupos-liberados/{cupo_id}/candidatos` | Retorna ranking elegible (R3/R4) con `motivo` legible, `descartados` y `ofertas_previas`. |
| `POST /api/cupos-liberados/{cupo_id}/ofertas` | Registra `aceptada`, `rechazada` o `no_contesta` en `ofertas_cupos` (*append-only*). Si acepta, agenda la nueva cita cumpliendo R6 y marca al paciente como `asignado`. |
| `GET /api/ofertas` | Historial inmutable de auditoría de ofertas. |
| `GET /api/recordatorios` | Citas `agendada` priorizadas por riesgo de inasistencia (R7). |
| `GET /api/dashboard` | KPIs de jefatura: liberados, recuperados, disponibles, perdidos con desglose por motivo, tasa de recuperación y resumen por especialidad. |
| `GET / PUT / POST /api/reloj` | Consulta o actualiza el reloj simulado (`YYYY-MM-DD HH:MM`). |
| `GET /api/centros` · `GET /api/catalogos` · `GET /api/lista-espera` | Datos maestros de centros, catálogos N°231 y lista de espera. |
| `POST /api/admin/reset` | Recarga de forma idempotente toda la base SQLite desde `01_no_show/`. |

---

## 2. Cómo ejecutar el proyecto

### Requisitos previos
- Python **3.11+** con `pip`
- Node.js **18+** con `npm` (probado en Node 24)

### Paso 1: Levantar el backend (`http://localhost:8000`)

En una primera terminal PowerShell:

```powershell
cd backend
pip install -r requirements.txt

# (Opcional) Inicializar o recargar explícitamente SQLite desde los CSV:
python -m app.seed

# Iniciar API FastAPI con recarga automática:
uvicorn app.main:app --reload --port 8000
```

> Al arrancar, `FastAPI` ejecuta `ensure_initialized()`, por lo que si `backend/data/no_show.db` no existe o está vacía, la crea y carga automáticamente. La documentación interactiva Swagger queda disponible en `http://localhost:8000/docs`.

### Paso 2: Levantar el frontend (`http://localhost:5173`)

En una segunda terminal PowerShell:

```powershell
cd frontend
npm install
npm run dev
```

Para generar el compilado de producción:

```powershell
cd frontend
npm run build
```

### Paso 3: Ejecutar la suite de pruebas (`pytest`)

```powershell
cd backend
pytest -v
```

### Notas de configuración
- **`VITE_API_URL`:** Por defecto el frontend apunta a `http://localhost:8000`. Si el backend corre en otro host o puerto, define `VITE_API_URL` antes de iniciar o compilar (por ejemplo: `$env:VITE_API_URL="http://127.0.0.1:8000"; npm run dev` o en un archivo `frontend/.env`).
- **Botón «Resetear datos»:** En la barra superior derecha existe el botón **Resetear datos**, conectado a `POST /api/admin/reset`. Recrea el esquema SQLite, vuelve a cargar todos los CSV originales de `01_no_show/` y restablece el reloj simulado a `2026-12-16 12:00`, permitiendo repetir demostraciones de forma limpia e idempotente.

---

## 3. Reglas de negocio (R1–R7), Norma Técnica N°231 y reloj simulado

### Reglas de negocio implementadas en `backend/app/domain.py`

- **R1 — Máquina de estados de cita:** Solo se permiten las transiciones:
  - `agendada` → `confirmada`, `cancelada`, `no_asistio`
  - `confirmada` → `llego`, `cancelada`, `no_asistio`
  - `llego` → `atendida`
  - `atendida`, `cancelada`, `no_asistio` son estados terminales. Cualquier transición inválida se rechaza con HTTP `409`.
- **R2 — Liberación de cupo (≥ 60 min):** Al cancelar una cita, el cupo solo se libera si `(fecha_hora_cita - reloj_simulado) >= 60 minutos`. Cancelaciones con menos de 60 minutos o eventos `no_asistio` **no** liberan cupo y se contabilizan como cupos perdidos en el dashboard.
- **R3 — Priorización de lista de espera:** Orden ascendente por `prioridad` (`Alta`=1, `Media`=2, `Baja`=3) y luego por `fecha_ingreso` más antigua.
- **R4 — Elegibilidad:** Solo se consideran candidatos activos en lista de espera del mismo `especialidad_codigo` (Norma N°231), mismo `centro_id` y **sin** otra cita activa en `agenda` que se solape con el bloque horario del cupo. Cada candidato expone un `motivo` legible y los excluidos informan `motivo_descarte`.
- **R5 — Ofertas inmutables (*append-only*):** Cada intento (`aceptada`, `rechazada`, `no_contesta`) se inserta en `ofertas_cupos` sin sobrescribir ni borrar registros. Al rechazar o no contestar, el cupo pasa al siguiente candidato excluyendo a los ya ofertados. Al aceptar, se crea automáticamente la nueva cita en el mismo box/profesional/horario y se marca al paciente como `asignado` en `lista_espera`.
- **R6 — Sin tope de box:** Dos citas activas (`agendada`, `confirmada`, `llego`, `atendida`) no pueden ocupar el mismo `(centro_id, box)` en horarios solapados. Se valida tanto al crear citas (`POST /api/citas`) como al aceptar una oferta (`POST /api/cupos-liberados/{cupo_id}/ofertas`).
- **R7 — Riesgo de inasistencia:** Un paciente se marca con `riesgo_inasistencia = true` si acumula **≥ 2** eventos `no_asistio` en los últimos 90 días respecto a la fecha de referencia del reloj simulado (`2026-09-17` a `2026-12-16` por defecto), consolidando `historial_asistencia` + `agenda`.

### Integración de la Norma Técnica N°231 (`01_no_show/codigos_n231/`)
En `backend/app/seed.py` se cargan los cinco catálogos oficiales del DEIS usando `encoding="utf-8-sig"` (UTF-8 con BOM) y `delimiter=";"` (columnas `Código;Valor`):

- `cat_especialidades` (76 registros) — desde `especialidad-subespecialidad_medica_v1.0.0.csv`
- `cat_consulta_clinica` (2 registros) — desde `consulta_clinica_v1.0.0.csv`
- `cat_tipo_identificador` (7 registros) — desde `tipo_identificador_v1.0.0.csv`
- `cat_regiones` (16 registros) — desde `region_v1.0.0.csv`
- `cat_comunas` (346 registros) — desde `comuna_v1.0.0.csv`

Estos catálogos se cruzan mediante `LEFT JOIN` en los endpoints para exponer los nombres oficiales (por ejemplo, `especialidad_oficial`, `tipo_consulta_nombre`, `region_nombre`, `comuna_nombre`) y el código N°231 en cada tarjeta de agenda, cupo y reporte.

### Triggers SQLite de inmutabilidad en `ofertas_cupos` (R5)
Además de no exponer endpoints `PUT`, `PATCH` ni `DELETE` sobre ofertas, `backend/app/db.py` garantiza la inmutabilidad directamente en el motor SQLite mediante dos triggers:

```sql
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
```

Cualquier intento directo de modificar o eliminar filas históricas falla con `sqlite3.IntegrityError`, asegurando integridad auditable.

### ¿Por qué se incluyó el reloj simulado (`2026-12-16 12:00`)?
Los datos de prueba corresponden a la ventana `2026-12-16` a `2026-12-18`. Si el sistema usara la hora real del sistema operativo, el comportamiento de **R2** (60 min antes de una cita) y **R7** (últimos 90 días) dejaría de ser determinista. Al persistir `reloj_simulado` en la tabla `configuracion` (iniciando en `2026-12-16 12:00`) y exponerlo en la barra superior de la UI y en `/api/reloj`, es posible demostrar en vivo tanto liberaciones oportunas como cancelaciones tardías (por ejemplo, cambiar el reloj a `2026-12-17 09:30` antes de cancelar `CIT-0068`).

---

## 4. Criterios de aceptación y pruebas

Suite ejecutada en `backend/tests/test_aceptacion.py` (**10/10 pruebas aprobadas** en ~1.75 s):

| Caso / Regla | Escenario verificado | Test en `test_aceptacion.py` | Estado |
|---|---|---|---|
| **CA1 (dominio)** | Cardiología `CEN-01`: `PAC-022` (Alta, `2026-11-28`) → `PAC-014` (Alta, `2026-12-01`) → `PAC-031` (Media, `2026-11-20`) | `test_ca1_priorizacion_cardiologia_dominio` | Aprobado |
| **CA1 + `CIT-0068`** | Al liberar `CIT-0068` (Cardiología `CEN-01`), orden `PAC-022` → `PAC-014` → `PAC-031`, excluyendo `PAC-070` (`CEN-02`) con motivo explícito | `test_ca1_y_extra_cit_0068_cardiologia_excluye_cen_02` | Aprobado |
| **CA2 + R5 (append-only)** | `PAC-022` rechaza → siguiente `PAC-014` → acepta; quedan 2 ofertas inmutables, bloqueo de re-oferta duplicada, `PAC-014` pasa a `asignado` y triggers SQLite bloquean `UPDATE`/`DELETE` | `test_ca2_rechazo_y_ofertas_inmutables_append_only` | Aprobado |
| **CA3 + R2** | Cita `2026-12-17 10:00` cancelada a las `2026-12-17 09:30` (30 min antes) **no** libera cupo y se refleja en `cancelacion_tardia_menor_60m` del dashboard; 60 min exactos sí libera; `no_asistio` no libera | `test_ca3_cancelacion_tardia_no_libera_cupo` | Aprobado |
| **CA4 + R1** | Transición `atendida` → `no_asistio` y saltos inválidos rechazados con HTTP `409`; cadena válida `agendada` → `confirmada` → `llego` → `atendida` permitida | `test_ca4_transicion_atendida_a_no_asistio_rechazada` | Aprobado |
| **CA5 + R7** | `PAC-052` (`no_asistio` el `2026-10-05` y `2026-11-20`) tiene `riesgo_inasistencia = true` al `2026-12-16`, `PAC-239` consolida historial + agenda y `/api/recordatorios` prioriza `CIT-0049` (`PAC-052`) | `test_ca5_riesgo_inasistencia_pac_052` | Aprobado |
| **Extra `CIT-0088`** | Al liberar Dermatología `2026-12-17 11:00`, el candidato `#1` es `PAC-061`, saltando a `PAC-060` porque ya tiene `CIT-0086` a la misma hora | `test_extra_cit_0088_dermatologia_salta_pac_060_por_solapamiento` | Aprobado |
| **R6 (tope de box)** | Validación pura de solapamiento, rechazo HTTP `409` en `POST /api/citas` y rechazo HTTP `409` al aceptar un cupo cuyo box fue ocupado entremedio | `test_r6_sin_tope_de_box` | Aprobado |
| **Dashboard, N°231 y Reset** | Catálogos N°231 (BOM + `;`), KPIs iniciales (`liberados=5`, `perdidos=9`), flujo `no_contesta` → `aceptada` y reset idempotente via `POST /api/admin/reset` | `test_dashboard_catalogos_y_reset_idempotente` | Aprobado |
| **Filtros de agenda y CORS** | `GET /api/agenda` filtrado por `fecha`, `centro_id`, `profesional_id` y `box`, incluyendo cabecera CORS para `http://localhost:5173` | `test_agenda_filtros_y_cors` | Aprobado |

---

## 5. Decisiones técnicas y qué quedó fuera de alcance

### Decisiones técnicas
- **SQLite para portabilidad:** No requiere instalar servidores externos ni contenedores para evaluar la solución; garantiza claves foráneas y triggers *append-only* reales en un único archivo `backend/data/no_show.db`.
- **Estados sin tilde en API, etiquetas con tilde en UI:** La base de datos y los endpoints usan estrictamente los códigos canónicos sin tilde (`agendada`, `confirmada`, `llego`, `atendida`, `cancelada`, `no_asistio`, `aceptada`, `rechazada`, `no_contesta`). El frontend traduce las etiquetas visibles (`Llegó`, `No asistió`, `Aceptó`, `Rechazó`, `No contestó`) únicamente en capa de presentación.
- **Carga idempotente desde `01_no_show/`:** `backend/app/seed.py` preserva intactos los CSV/JSON fuente, asigna explícitamente `CEN-01` a las citas iniciales de `agenda.csv` y permite reiniciar el estado cuantas veces sea necesario.
- **Lógica de dominio pura y testeable:** Las reglas R1–R7 viven en `backend/app/domain.py` desacopladas de FastAPI y SQLite, permitiendo probarlas tanto en forma unitaria como de extremo a extremo vía `TestClient`.
- **Estética clínica en modo claro:** Interfaz limpia basada en blanco, gris pizarra, acentos institucionales azul/morado y rojo reservado para alertas de riesgo de inasistencia (R7).

### Qué quedó fuera de alcance
- **Autenticación y roles reales:** El selector de secretaria en el panel lateral es demostrativo (sin contraseñas ni JWT).
- **Envío real de comunicaciones:** No se realizan llamadas telefónicas ni envíos reales de SMS/WhatsApp/correo; la respuesta del paciente se registra manualmente desde el modal de ofertas.
- **Integración con HIS / Ficha Clínica Electrónica:** No hay conexión con agenda productiva, motor HL7/FHIR ni validación real de RUN/NIP contra servicios externos.
- **Multicentro simultáneo en datos iniciales:** `centros.csv` define `CEN-01` y `CEN-02`, y `lista_espera.csv` incluye pacientes de ambos centros, pero las citas iniciales de `agenda.csv` pertenecen todas a `CEN-01` (al cambiar a `CEN-02`, la UI muestra un estado vacío informativo).

---

## 6. Uso y validación de IA

Este proyecto se desarrolló de forma transparente con apoyo de **Google Antigravity**, aplicando prácticas orientadas a calidad, ahorro de iteraciones y verificabilidad:

- **Planificación previa de arquitectura:** Antes de escribir código se definió la separación en capas (`db.py`, `domain.py`, `seed.py`, `schemas.py`, `main.py`), el contrato exacto de los endpoints REST y el flujo entre `AgendaTab`, `OfferModal`, `CuposTab`, `RecordatoriosTab` y `DashboardTab`.
- **Contexto estructurado en `GEMINI.md`:** Se redactó `GEMINI.md` en la raíz con las columnas exactas de los CSV, los estados sin tilde, las reglas R1–R7 y los criterios de aceptación obligatorios. Esto acotó el contexto, redujo ambigüedades y evitó re-trabajos en iteraciones posteriores.
- **Generación guiada por bloques:** Se implementó y validó de manera incremental en tres fases:
  1. Backend (`FastAPI + SQLite + seed + domain + tests`).
  2. Frontend (`React + Vite + Tailwind v4 + Lucide Icons` conectado a los endpoints).
  3. Documentación (`README.md`).
- **Validación independiente de cada entrega:**
  - Ejecución automatizada de `pytest -v` contrastando los resultados contra `01_no_show/ejemplos_aceptacion.json` (10/10 aprobados, incluyendo triggers SQLite *append-only* y R6).
  - Compilación de producción del frontend con `npm run build` sin errores ni advertencias (`dist/` generado correctamente en ~2 s).
  - Revisión explícita de cada regla R1–R7, manejo de codificación UTF-8 con BOM y delimitador `;` en `codigos_n231/` e integridad sin cambios de los archivos fuente en `01_no_show/`.

**Tiempo aproximado dedicado:** 5 horas.

---

## 7. Pregunta de defensa — Escalabilidad con 5.000 personas en lista de espera

Si la lista de espera creciera de 40 a **5.000 pacientes** (o más en una red multicentro), el enfoque actual de leer toda la tabla en memoria y filtrar en Python dejaría de ser eficiente. La solución escalaría en dos planos complementarios:

### Plano técnico
1. **Índice compuesto alineado al orden R3/R4:**
   Normalizar la prioridad como entero (`prioridad_num`: `1=Alta`, `2=Media`, `3=Baja`) y crear un índice compuesto que permita obtener candidatos ya filtrados y ordenados en O(log N) sin *filesort*:
   ```sql
   CREATE INDEX idx_le_ranking
   ON lista_espera (centro_id, especialidad_codigo, estado, prioridad_num, fecha_ingreso, paciente_id);
   ```
   El descarte de pacientes ya ofertados (R5) se resuelve directamente en SQL con `NOT EXISTS (SELECT 1 FROM ofertas_cupos o WHERE o.cupo_id = ? AND o.paciente_id = le.paciente_id)` apoyado en un índice `(cupo_id, paciente_id)`.
2. **Paginación por cursor y `LIMIT 5`:**
   En vez de traer las 5.000 filas a memoria, el endpoint `/api/cupos-liberados/{cupo_id}/candidatos` consulta en lotes pequeños (`LIMIT 5` o `LIMIT 20`) usando paginación por *keyset/cursor* sobre `(prioridad_num, fecha_ingreso, paciente_id)` para evitar el costo de `OFFSET` grandes.
3. **Validación perezosa (*lazy*) de tope horario (R4):**
   En lugar de verificar solapamiento de agenda para los 5.000 pacientes, el motor evalúa `verificar_solapamiento_paciente` **únicamente sobre el top-N candidato** que va saliendo del cursor (apoyado en índice `(paciente_id, estado, fecha_hora)`). Si el #1 tiene tope, avanza al siguiente lote hasta completar los `K` candidatos elegibles requeridos por la UI.

### Plano clínico-operacional
1. **Prevención de inanición (*starvation*) con envejecimiento dinámico (*aging*):**
   Con 5.000 pacientes, un orden estricto `Alta → Media → Baja` podría postergar indefinidamente a pacientes `Media` o `Baja` si siguen ingresando casos `Alta`. Una mejora clínica es calcular un **score dinámico** que sume puntos por cada día de espera (por ejemplo, `score = peso_prioridad + factor_aging * dias_espera`, con tope de seguridad para casos clínicamente críticos), asegurando equidad y cumpliendo metas de oportunidad de atención.
2. **Despacho por oleadas / lotes cuando el cupo es inminente:**
   Ofrecer de uno en uno por teléfono no alcanza a cubrir un cupo que se libera a 2–4 horas de distancia. En operación real conviene usar **oleadas controladas** vía SMS/WhatsApp (por ejemplo, notificar simultáneamente a los 3–5 primeros elegibles con un enlace de confirmación y una **ventana de aceptación de 15 minutos**). El primero que confirma toma el cupo de forma atómica bajo transacción/lock (respetando R6); los demás reciben aviso de cupo asignado manteniendo su lugar en lista de espera, y si nadie responde se dispara automáticamente la siguiente oleada.
