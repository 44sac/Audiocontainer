#!/bin/sh
set -eu
if [ "$#" -ne 2 ]; then
  printf 'Aufruf: %s STEUERPROGRAMM_ZIP DAB_PRO_TGZ\n' "$0" >&2
  exit 2
fi
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -f -- "$work/Keystone_DAB.c" "$work/board-files"; rmdir -- "$work"' EXIT
sh -n "$root/monkeyboard/start"
sh -n "$root/monkeyboard/build-i386"
unzip -p "$1" Keystone_DAB.c > "$work/Keystone_DAB.c"
tar -tzf "$2" > "$work/board-files"
for file in KeyStoneCOMM/KeyStoneCOMM.h KSDeviceLibrary/mot.h KSDeviceLibrary/datatype.h KeyStoneCOMM/libkeystonecomm.so.1.0; do
  grep -Fxq "keystonecomm/$file" "$work/board-files"
done
patch --dry-run --batch -p0 -d "$work" -i "$root/monkeyboard/Keystone_DAB.patch"
printf '%s\n' 'Launcher, Build-Syntax, Herstellerpaket und Patch geprüft.'
