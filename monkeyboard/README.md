# Monkeyboard DAB Pro unter Docker

Der Launcher `start` startet das Steuerprogramm per `exec` im Vordergrund. Er arbeitet im beschreibbaren Teil des Containers. Der eingebundene Ordner `/opt/monkeyboard` kann schreibgeschützt bleiben. Die Platine wird über `/dev/ttyACM0` geöffnet. Die TCP-Schnittstelle lauscht im Container auf `127.0.0.1:20000`.

## Steuerprogramm auf einem x86_64-Docker-Host bauen

Für die **DAB-Pro-Platine** brauchst du den Quellcode des TCP-Steuerprogramms und die Linux-Bibliothek `ubuntupc_keystone.tgz`. Lade beide Archive separat von der [Monkeyboard-Herstellerseite](https://www.monkeyboard.org/tutorials/78-interfacing/87-raspberry-pi-linux-dab-fm-digital-radio) herunter.

| Datei | Zweck |
| --- | --- |
| [68070_Keystone_DAB.zip](https://www.monkeyboard.org/images/products/dab_fm/68070_Keystone_DAB.zip) | Quellcode des TCP-Steuerprogramms |
| [ubuntupc_keystone.tgz](https://www.monkeyboard.org/images/products/dab_fm/ubuntupc_keystone.tgz) | Bibliothek für DAB Pro |

Lade die beiden Archive auf dem Linux-Docker-Host mit `curl` nach `~/Downloads`.

```bash
mkdir -p "$HOME/Downloads"
curl -fL -o "$HOME/Downloads/68070_Keystone_DAB.zip" \
  https://www.monkeyboard.org/images/products/dab_fm/68070_Keystone_DAB.zip
curl -fL -o "$HOME/Downloads/ubuntupc_keystone.tgz" \
  https://www.monkeyboard.org/images/products/dab_fm/ubuntupc_keystone.tgz
```

Führe den Build im Projektordner auf dem Linux-Docker-Host aus. Halte den Hardware-Container an, falls er bereits mit diesen Dateien läuft.

```bash
sh monkeyboard/build-i386 ~/Downloads/68070_Keystone_DAB.zip ~/Downloads/ubuntupc_keystone.tgz
docker compose -f compose.yaml -f compose.hardware.yaml up -d --build
```

Der Build verwendet Debian Bookworm und prüft Bibliotheken und Symbole vor der Installation in `monkeyboard/runtime/`. Die Ubuntu-PC-Bibliothek für DAB Pro ist für i386 gebaut. Auf amd64 braucht der Linux-Kernel Unterstützung für 32-Bit-x86-Prozesse. Compose installiert im Hardware-Image die passende i386-Laufzeit. Für andere Architekturen werden eine passende Herstellerbibliothek und ein dafür gebautes `runtime/Keystone_DAB` benötigt. Der Hersteller weist auf mögliche Timing-Probleme in virtuellen Maschinen hin.

## Sender wählen

Sende den nullbasierten Dezimalindex und ein LF. Der Dienst antwortet bei erfolgreichem Aufruf der Herstellerbibliothek z. B. mit `OK 0` und schließt die Verbindung. `ERR index` bedeutet, dass es diesen Eintrag in der Senderliste nicht gibt. `ERR tune` bedeutet, dass die Bibliothek die Umschaltung abgelehnt hat. Den Pfad zu `list.txt` schreibt der Launcher ins Container-Log. Jede Zeile enthält den nullbasierten Senderindex, den Frequenzindex der Herstellerbibliothek und den Sendernamen, getrennt durch Tabulatoren. `-1` steht für eine unbekannte Frequenz. Bei leerer Liste startet die Steuerung einen Suchlauf. Mit `S` und LF lässt sich ein ergänzender Suchlauf auslösen.

Für die erste Prüfung im laufenden Container:

```bash
docker compose -f compose.yaml -f compose.hardware.yaml exec audiocontainer \
  node -e 'const s=require("node:net").createConnection(20000,"127.0.0.1",()=>s.write("0\n")); s.setTimeout(3000,()=>s.destroy(Error("Timeout"))); s.pipe(process.stdout)'
```

## Lautstärke am Monkeyboard

Sende `V` mit Zeilenende, um den Ausgangspegel der Platine auszulesen. `V12` setzt den Pegel auf Stufe 12 und liest ihn zurück. Die Skala reicht von 0 bis 16. Beim Start setzt die Steuerung Stufe 10.

```bash
docker compose -f compose.yaml -f compose.hardware.yaml exec audiocontainer \
  node -e 'const s = require("node:net").createConnection(20000, "127.0.0.1", () => s.write(process.argv[1] + "\n")); s.setTimeout(5000, () => s.destroy(Error("Timeout"))); s.pipe(process.stdout)' V
```

Ersetze das letzte `V` durch `V12`, um den Pegel einzustellen. Bei Erfolg antwortet der Dienst mit `OK volume` und dem gelesenen Wert.
