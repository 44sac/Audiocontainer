#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"
compose() { docker compose -f compose.yaml -f compose.hardware.yaml "$@"; }
if [ "$#" -gt 1 ] || { [ "$#" -eq 1 ] && [ "$1" != "--pegel" ]; }; then
  printf 'Aufruf: %s [--pegel]\n' "$0" >&2
  exit 2
fi
if [ "$#" -eq 1 ]; then
  compose exec audiocontainer sh -c '
    ffmpeg -hide_banner -loglevel error -i http://127.0.0.1:8000/live.mp3 -f s16le -ac 2 -ar 48000 - |
    aplay -D null -t raw -f S16_LE -r 48000 -c 2 -vv -V stereo
  '
  exit
fi

compose ps audiocontainer
compose exec -T audiocontainer arecord -l
compose exec -T audiocontainer sh -c '
  if [ -n "${ALSA_LINE_IN_CARD:-}" ]; then
    amixer -c "$ALSA_LINE_IN_CARD" sget Line
  else
    amixer -c Aureon51MkII sget Line
  fi
'
compose exec -T audiocontainer node -e '
  const s = require("node:net").createConnection(20000, "127.0.0.1", () => s.write("V\n"));
  s.setTimeout(5000, () => s.destroy(Error("Keine Antwort vom Monkeyboard.")));
  let reply = "";
  s.on("data", chunk => { reply += chunk; });
  s.on("end", () => {
    if (!/^OK volume (?:[0-9]|1[0-6])\r?\n$/.test(reply)) throw Error("Monkeyboard: " + reply.trim());
    process.stdout.write(reply);
  });
'
compose exec -T audiocontainer node --input-type=module -e '
  const url = "http://127.0.0.1:9910";
  let selected = false;
  for (const path of ["/api/health", "/api/radio/status", "/api/radio/catalog"]) {
    const response = await fetch(url + path, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw Error(path + ": HTTP " + response.status);
    const data = await response.json();
    console.log(path, path.endsWith("catalog") ? (data.stations?.length ?? 0) + " Sender" : data);
    if (path.endsWith("status")) selected = Boolean(data.selected);
  }
  if (!selected) {
    console.log("Für den MP3-Test einen Sender in der Oberfläche wählen.");
  } else {
    const stream = await fetch(url + "/radio/live.mp3", { signal: AbortSignal.timeout(8000) });
    if (!stream.ok || !stream.headers.get("content-type")?.startsWith("audio/mpeg")) throw Error("MP3: HTTP " + stream.status);
    const reader = stream.body.getReader();
    try {
      const sample = await reader.read();
      if (!sample.value?.length) throw Error("Keine MP3-Daten empfangen.");
      console.log("MP3: " + sample.value.length + " Bytes empfangen.");
    } finally {
      await reader.cancel();
    }
  }
'
