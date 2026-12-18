# Dockerfile liviano para Coolify (contexto de build: raíz del repositorio '/')
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /workspace

# Instalar dependencias Python aprovechando cache de capas
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r ./backend/requirements.txt

# Copiar datos fuente (solo lectura) y código del backend
COPY 01_no_show/ ./01_no_show/
COPY backend/ ./backend/

# Directorio para SQLite (ensure_initialized() inicializa no_show.db al arrancar)
RUN mkdir -p /workspace/backend/data

WORKDIR /workspace/backend

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
