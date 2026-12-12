#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -f -- "$work/bin/amixer" "$work/bin/ffmpeg" "$work/source.secret" "$work/result"; rmdir -- "$work/bin" "$work"' EXIT
mkdir "$work/bin"
printf "%s\n" test-only > "$work/source.secret"
cat > "$work/bin/amixer" <<'STUB'
#!/bin/sh
printf amixer
printf ' <%s>' "$@"
printf '\n'
test "${FAIL_MIXER:-0}" -eq 0
STUB
cat > "$work/bin/ffmpeg" <<'STUB'
#!/bin/sh
printf ffmpeg
printf ' <%s>' "$@"
printf '\n'
STUB
chmod +x "$work/bin/amixer" "$work/bin/ffmpeg"
export PATH="$work/bin:$PATH"
export ICECAST_SOURCE_PASSWORD_FILE="$work/source.secret"
export ICECAST_PORT=8000
export ALSA_DEVICE='hw:CARD=Aureon51MkII,DEV=0'
unset ALSA_LINE_IN_CARD ALSA_LINE_IN_GAIN ALSA_CAPTURE_CHANNELS ALSA_STEREO_PAIR FAIL_MIXER
capture() { sh "$root/deploy/capture.sh" > "$work/result"; }

expected='amixer <-c> <Aureon51MkII> <--> <sset> <Line> <capture> <3dB> <cap>'
for start in 1 2; do
  ALSA_LINE_IN_CARD=Aureon51MkII ALSA_LINE_IN_GAIN=3dB capture
  test "$(head -n 1 "$work/result")" = "$expected"
  tail -n 1 "$work/result" | grep -q '^ffmpeg '
done
ALSA_LINE_IN_CARD=Aureon51MkII capture
head -n 1 "$work/result" | grep -Fq '<capture> <0dB> <cap>'
capture
test "$(wc -l < "$work/result")" -eq 1
grep -q '^ffmpeg ' "$work/result"
if ALSA_LINE_IN_CARD=Aureon51MkII ALSA_LINE_IN_GAIN=3dB+ capture 2>/dev/null; then exit 1; fi
test ! -s "$work/result"
if ALSA_LINE_IN_CARD=Aureon51MkII FAIL_MIXER=1 capture; then exit 1; fi
test "$(wc -l < "$work/result")" -eq 1
grep -q '^amixer ' "$work/result"
printf '%s\n' 'ALSA-Mixer-Startkonfiguration geprüft.'
