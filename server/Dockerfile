FROM python:3.12-slim AS build
WORKDIR /app/repomind-ai
COPY . .
RUN python dashboard.py . --include-context --focus repomind.py --out /tmp/index.html

FROM python:3.12-slim
WORKDIR /app
COPY server/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server/app.py server/schema.sql server/__init__.py ./server/
COPY --from=build /tmp/index.html ./server/index.html
USER 10001:10001
CMD ["sh","-c","exec uvicorn server.app:app --host 0.0.0.0 --port ${PORT:-8000} --no-access-log"]
