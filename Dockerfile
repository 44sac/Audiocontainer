FROM node:24-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg icecast2 alsa-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --chown=node:node server.mjs receiver.mjs stations.example.json ./
COPY --chown=node:node public ./public
COPY --chown=node:node deploy/capture.sh docker/entrypoint.mjs docker/icecast.xml ./docker/

USER node
ENV RADIO_BIND=0.0.0.0 RADIO_PORT=9910
EXPOSE 9910
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:9910/api/health', {signal: AbortSignal.timeout(2500)}).then(r => {process.exitCode = r.ok ? 0 : 1}, () => {process.exitCode = 1})"]
CMD ["node", "docker/entrypoint.mjs"]
