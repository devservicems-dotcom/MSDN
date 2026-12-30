# MS AGENT STUDIO — Runner isolé (terminal, FFmpeg, navigateur headless).
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    bash ca-certificates git curl python3 python3-pip ffmpeg chromium fonts-liberation fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home --uid 10001 runner && mkdir -p /work && chown runner:runner /work
WORKDIR /app
RUN npm init -y >/dev/null && npm install --omit=dev playwright-core && chown -R runner:runner /app
COPY server.mjs /app/server.mjs
USER runner
ENV PORT=8787 RUNNER_ROOT=/work
EXPOSE 8787
CMD ["node", "/app/server.mjs"]
