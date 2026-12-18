const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '');

async function request(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const config = {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  };

  let response;
  try {
    response = await fetch(url, config);
  } catch {
    throw new Error(
      `No se pudo conectar con la API en ${API_BASE}. Verifica que el backend esté corriendo.`
    );
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    const text = await response.text();
    data = text ? { detail: text } : null;
  }

  if (!response.ok) {
    const msg =
      (data && (data.detail || data.message)) ||
      `Error HTTP ${response.status} al consultar ${path}`;
    const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      qs.set(key, String(value));
    }
  });
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export function getApiBase() {
  return API_BASE;
}

export function getCentros() {
  return request('/api/centros');
}

export function getReloj() {
  return request('/api/reloj');
}

export function setReloj(relojSimulado) {
  return request('/api/reloj', {
    method: 'PUT',
    body: JSON.stringify({ reloj_simulado: relojSimulado }),
  });
}

export function resetDatos() {
  return request('/api/admin/reset', {
    method: 'POST',
  });
}

export function getAgenda({ fecha, centro_id, profesional_id, box } = {}) {
  return request(
    `/api/agenda${buildQuery({ fecha, centro_id, profesional_id, box })}`
  );
}

export function cambiarEstadoCita(citaId, estado, relojSimulado) {
  const payload = { estado };
  if (relojSimulado) {
    payload.reloj_simulado = relojSimulado;
  }
  return request(`/api/citas/${encodeURIComponent(citaId)}/estado`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getCuposLiberados({ estado, centro_id } = {}) {
  return request(`/api/cupos-liberados${buildQuery({ estado, centro_id })}`);
}

export function getCandidatosCupo(cupoId) {
  return request(`/api/cupos-liberados/${encodeURIComponent(cupoId)}/candidatos`);
}

export function registrarOferta(cupoId, { paciente_id, resultado, notas } = {}) {
  const payload = { resultado };
  if (paciente_id) payload.paciente_id = paciente_id;
  if (notas !== undefined && notas !== null && notas.trim() !== '') {
    payload.notas = notas.trim();
  }
  return request(`/api/cupos-liberados/${encodeURIComponent(cupoId)}/ofertas`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getOfertas({ cupo_id, paciente_id } = {}) {
  return request(`/api/ofertas${buildQuery({ cupo_id, paciente_id })}`);
}

export function getRecordatorios({ centro_id, fecha } = {}) {
  return request(`/api/recordatorios${buildQuery({ centro_id, fecha })}`);
}

export function getDashboard() {
  return request('/api/dashboard');
}
