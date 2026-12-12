FROM node:24-bookworm-slim
ARG MONKEYBOARD_I386_RUNTIME=0
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg icecast2 alsa-utils \
    && if [ "$MONKEYBOARD_I386_RUNTIME" = 1 ] && [ "$(dpkg --print-architecture)" = amd64 ]; then \
        dpkg --add-architecture i386 \
        && apt-get update \
        && apt-get install -y --no-install-recommends libc6:i386 libstdc++6:i386; \
    fi \
    && rm -rf /var/lib/apt/lists/*

RUN install -d -o node -g node -m 0750 /var/lib/audiocontainer \
    && install -o node -g node -m 0640 /dev/null /var/lib/audiocontainer/.keep
WORKDIR /app
COPY --chown=node:node server.mjs receiver.mjs stations.mjs stations.example.json ./
COPY --chown=node:node public ./public
COPY --chown=node:node deploy/capture.sh docker/entrypoint.mjs docker/icecast.xml ./docker/

USER node
ENV RADIO_BIND=0.0.0.0 RADIO_PORT=9910
EXPOSE 9910
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:9910/api/health', {signal: AbortSignal.timeout(2500)}).then(r => {process.exitCode = r.ok ? 0 : 1}, () => {process.exitCode = 1})"]
CMD ["node", "docker/entrypoint.mjs"]
