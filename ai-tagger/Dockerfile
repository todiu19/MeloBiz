FROM python:3.11-slim-bookworm
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 NUMBA_CACHE_DIR=/tmp/numba OMP_NUM_THREADS=2
RUN apt-get update && apt-get install -y --no-install-recommends libsndfile1 ffmpeg libgomp1 && rm -rf /var/lib/apt/lists/*
COPY ai-tagger/requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    if [ "$(uname -m)" = x86_64 ]; then pip install torch==2.8.0 --index-url https://download.pytorch.org/whl/cpu; else pip install torch==2.8.0; fi && \
    pip install -r requirements.txt
COPY ai-tagger/*.py ./
USER 10001:10001
CMD ["uvicorn","app:app","--host","0.0.0.0","--port","8000"]
