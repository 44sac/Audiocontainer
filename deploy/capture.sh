#!/bin/sh
set -eu
password=$(cat "$ICECAST_SOURCE_PASSWORD_FILE")
test -n "$password"

channels=${ALSA_CAPTURE_CHANNELS:-2}
pair=${ALSA_STEREO_PAIR:-1}
case "$channels" in 2|4|6|8) ;; *) echo 'ALSA_CAPTURE_CHANNELS muss 2, 4, 6 oder 8 sein.' >&2; exit 2 ;; esac
case "$pair" in 1|2|3|4) ;; *) echo 'ALSA_STEREO_PAIR muss zwischen 1 und 4 liegen.' >&2; exit 2 ;; esac
if [ "$((pair * 2))" -gt "$channels" ]; then
  echo 'Das gewählte Stereopaar liegt außerhalb der Capture-Kanäle.' >&2
  exit 2
fi

if [ -n "${ALSA_LINE_IN_CARD:-}" ]; then
  gain=${ALSA_LINE_IN_GAIN:-0dB}
  if ! printf '%s\n' "$gain" | LC_ALL=C grep -Eq '^-?[0-9]+([.][0-9]+)?dB$'; then
    echo 'ALSA_LINE_IN_GAIN muss ein absoluter dB-Wert sein (z. B. 3dB).' >&2
    exit 2
  fi
  LC_ALL=C amixer -c "$ALSA_LINE_IN_CARD" -- sset Line capture "$gain" cap
fi

set -- -f alsa -sample_rate 48000
if [ "$channels" -gt 2 ]; then
  set -- "$@" -channels "$channels"
fi
set -- "$@" -i "$ALSA_DEVICE"
if [ "$channels" -gt 2 ]; then
  left=$((pair * 2 - 2))
  right=$((left + 1))
  set -- "$@" -af "pan=stereo|c0=c$left|c1=c$right"
fi

exec ffmpeg -nostdin -hide_banner -loglevel warning \
  "$@" \
  -c:a libmp3lame -b:a 128k -ac 2 -ar 48000 \
  -content_type audio/mpeg -password "$password" \
  -f mp3 "icecast://source@127.0.0.1:$ICECAST_PORT/live.mp3"
