"""Esquemas Pydantic de entrada/salida para la API REST."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


EstadoCitaLiteral = Literal[
    "agendada", "confirmada", "llego", "atendida", "cancelada", "no_asistio"
]
ResultadoOfertaLiteral = Literal["aceptada", "rechazada", "no_contesta"]


class CambioEstadoRequest(BaseModel):
    estado: EstadoCitaLiteral = Field(
        ...,
        description="Nuevo estado de la cita (sin tildes): agendada, confirmada, llego, atendida, cancelada, no_asistio",
    )
    reloj_simulado: Optional[str] = Field(
        default=None,
        description="Opcional: sobrescribe la hora de evaluación (YYYY-MM-DD HH:MM) para esta operación.",
    )


class CrearCitaRequest(BaseModel):
    centro_id: str = Field(default="CEN-01")
    fecha_hora: str = Field(..., description="YYYY-MM-DD HH:MM")
    duracion_min: int = Field(default=30, ge=5, le=240)
    profesional_id: str
    box: str
    especialidad: str
    especialidad_codigo: int
    tipo_consulta_codigo: int = Field(default=1)
    paciente_id: str
    tipo_identificador: int = Field(default=7)
    estado: EstadoCitaLiteral = Field(default="agendada")


class RegistrarOfertaRequest(BaseModel):
    paciente_id: Optional[str] = Field(
        default=None,
        description="ID del paciente ofertado. Si se omite, se selecciona el #1 elegible según R3/R4.",
    )
    resultado: ResultadoOfertaLiteral = Field(
        ...,
        description="Resultado de la oferta: aceptada, rechazada o no_contesta.",
    )
    notas: Optional[str] = Field(default=None, max_length=500)


class ActualizarRelojRequest(BaseModel):
    reloj_simulado: str = Field(
        ...,
        description="Fecha/hora simulada en formato YYYY-MM-DD HH:MM.",
    )
