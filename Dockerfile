FROM python:3.12-slim AS build
WORKDIR /src/repomind-ai
COPY . .
ARG PUBLIC_CONTEXT=0
RUN mkdir /public && set -- && \
    if [ "$PUBLIC_CONTEXT" = 1 ]; then set -- --include-context; fi && \
    python dashboard.py . --focus repomind.py "$@" --out /public/index.html

FROM python:3.12-slim
WORKDIR /public
COPY --from=build /public/index.html .
USER 10001:10001
EXPOSE 8080
CMD ["python", "-B", "-m", "http.server", "8080", "--bind", "0.0.0.0"]
