# Audiocontainer

Eigenständiger Radio-Dienst für Proxmox. Ein Monkeyboard empfängt DAB+, ein Stereo-Line-In digitalisiert das analoge Signal und FFmpeg liefert MP3 an Icecast. Der Dienst bietet fünf Programmplätze, einen gemeinsamen Player und eine API für die spätere Einbindung in Lesezeichen.

Ein physischer Empfänger liefert ein gemeinsames Programm. Eine Umschaltung wirkt auf alle Zuhörer. Die Anwendung Lesezeichen bleibt separat.

## Als Docker-Container starten

Docker baut ein Image mit Node.js, FFmpeg, ALSA-Werkzeugen und Icecast. Der Demomodus benötigt weder USB noch ALSA-Geräte. Der Hardwarebetrieb verwendet denselben Container und übergibt die Geräte über eine zusätzliche Compose-Datei.

    git clone https://github.com/44sac/Audiocontainer.git
    cd Audiocontainer

### Docker-Demo

Im Projektordner auf dem Docker-Host mit Compose v2 starten.

    docker compose up -d --build
    docker compose ps

Der Standard bindet Port 9910 an die Loopback-Adresse des Docker-Hosts. Für den Zugriff von einem anderen PC setze bei einer neuen Installation `RADIO_PUBLISH_IP` in der lokalen `.env` auf die LAN-IP **des Docker-Hosts**, sofern du Docker-Portfreigaben verwendest. Ist der Dienst im LAN bereits erreichbar, kannst du seine bestehende Adresse direkt verwenden. Durch Antippen der fünf Kacheln werden im Demomodus Testtöne abgespielt.

### Zugriff von einem anderen PC prüfen

Öffne im Browser `http://<LAN-IP>:9910/` mit der tatsächlichen LAN-Adresse des Dienstes. Für den API-Test von deinem PC aus, ersetze die Beispieladresse im ersten Befehl:

    radio_url=http://192.0.2.10:9910
    curl -fsS "$radio_url/api/health"

Erwartet wird `{"ok":true,"mode":"demo"}` oder im Hardwarebetrieb `{"ok":true,"mode":"hardware"}`. Der Healthcheck im Dockerfile läuft **im Container** und nutzt dort `127.0.0.1:9910`.

### Docker mit Monkeyboard DAB Pro an USB 1-1

1. Stelle sicher, dass der **Docker-Host** das Monkeyboard als `/dev/ttyACM0` und die **TerraTec AUREON 5.1 USB MKII** als ALSA-Aufnahmegerät erkennt. Läuft Docker in einem Gast, müssen beide Geräte zuvor dort sichtbar sein. Verbinde den analogen Monkeyboard-Ausgang mit dem Stereo-Line-In der TerraTec und prüfe das Signal wie unten beschrieben.
2. Kopiere `docker.env.example` nach `.env` und `stations.example.json` nach `stations.json`. Die Datei dient als Vorlage für die fünf Kacheln. Die Zuordnung zu Sendern kannst du anschließend im Browser ändern. Ermittle die numerischen Gerätegruppen mit `stat -c '%g %n' /dev/ttyACM0 /dev/snd/controlC* /dev/snd/pcm*c` und trage in `.env` die passenden GIDs als `RADIO_TTY_GID` und `RADIO_AUDIO_GID` ein. Verwende für `ALSA_DEVICE` dieselbe TerraTec-Kennung wie bei der erfolgreichen Probeaufnahme.
3. Baue die Sendersteuerung für **DAB Pro** mit der Herstellerbibliothek `ubuntupc_keystone.tgz`. Die Downloads und den Build-Befehl findest du in der [Monkeyboard-Anleitung](monkeyboard/README.md). Der Launcher `monkeyboard/start` wird über `/opt/monkeyboard` eingebunden.
4. Für den Zugriff aus dem LAN setze `RADIO_PUBLISH_IP` in `.env` auf die private IP des Docker-Hosts. Jeder Client mit Zugriff auf Port 9910 kann den Sender wechseln. Beschränke den Port per Firewall auf die vorgesehenen Clients im LAN. Icecast und die Sendersteuerung bleiben im Container auf Loopback.

5. Starte den Hardwarebetrieb.

       docker compose -f compose.yaml -f compose.hardware.yaml config --quiet
       docker compose -f compose.yaml -f compose.hardware.yaml up -d --build
       docker compose -f compose.yaml -f compose.hardware.yaml logs -f

Öffne **DAB-Monkeyboard** über die LAN-Adresse des Dienstes. Die **Senderliste** startet eingeklappt. Über ihre Überschrift kannst du sie öffnen. Die Kacheln zeigen das Senderlogo, sobald es verfügbar ist. Die eingestellte Kachelfarbe erscheint bei der Senderwahl an der aktiven Kachel. Bei leerer Liste startet die Steuerung beim Hochlaufen automatisch einen Suchlauf. Über **Bearbeiten** wählst du einen Sender aus der Liste und kannst Kachelfarbe und Senderlogo speichern. Für bekannte Sendernamen lädt die Kachel automatisch das zugeordnete Vorschaulogo des [DAB+-Logoservice von Media Broadcast](https://www.media-broadcast.com/dab-logoservice). Die Zuordnung verwendet den Programmnamen oder ein eindeutiges Kurzlabel. Der Browser benötigt Internetzugang, um die Logos zu laden. Ein eigener Upload (PNG, JPEG oder WebP bis 128 KiB) hat Vorrang. Beim Wechsel auf einen anderen Sender wird dessen Zuordnung verwendet. Im Editor kannst du das Logo ausblenden. Die Zuordnungen stehen in `public/station-logos.json`. Docker speichert die Kacheln im Volume `radio-config`.

Bei einem Update halte den Hardware-Container an und baue die Monkeyboard-Steuerung mit den bereits heruntergeladenen Herstellerarchiven neu, bevor du den Container mit `up -d --build` startest. [Build-Anleitung für DAB Pro](monkeyboard/README.md)

Der Audiocontainer speichert die Senderzuordnung nach Namen. Beim Antippen ermittelt er den aktuellen DAB-Index aus der Senderliste. Bei identischen Namen wird der erste Eintrag der Liste gewählt. Nach der Senderwahl zeigt die Seite Sendername, DAB-Bitrate und Feldstärke in Prozent an. Sobald FFmpeg Audio liefert, steht der Stream unter `/radio/live.mp3` bereit.

### TerraTec AUREON 5.1 USB MKII als Aufnahmegerät

Verbinde den Stereoausgang des Monkeyboard per **3,5-mm-Stereokabel** mit dem **Stereo-Line-In** der TerraTec. Die Karte hat einen analogen Stereo-Eingang mit 16 Bit und unterstützt dort 48 kHz. Die 5.1-Angabe bezieht sich auf die Wiedergabe. Unter Linux wird die USB-Audiokarte von `snd_usb_audio` angesprochen. [TerraTec-Datenblatt](https://www.terratec.de/treiber/Audio/Aureon/Aureon5.1USB_MKII/TechnicalData/Aureon5.1USB_MKII_TechnicalData_DE.pdf) · [ALSA-Geräteinformationen](https://alsa.opensrc.org/Terratec_Aureon_5.1_USB_MK.2/)

Ermittle die Aufnahme-Kennung auf dem Docker-Host, während die TerraTec per USB angeschlossen ist.

    lsusb
    arecord -l

Bei einer bekannten Revision meldet sich die Karte als USB-Gerät `0ccd:0028` und ALSA zeigt **Audio [USB Audio]**, Gerät **0**. Verwende den tatsächlich angezeigten Kartenbezeichner und die Gerätenummer. Läuft der Capture-Dienst bereits, halte ihn für die Probeaufnahme kurz an. Wähle am Monkeyboard einen hörbaren Sender und nimm zehn Sekunden in Stereo auf, zum Beispiel:

    probe=$(mktemp --suffix=.wav)
    arecord -D hw:CARD=Audio,DEV=0 -f S16_LE -r 48000 -c 2 -d 10 "$probe"
    printf '%s\n' "$probe"

Ersetze `Audio` und `0` im Befehl, falls deine Ausgabe abweicht. Falls ALSA eine Auswahl für die Aufnahmequelle anbietet, wähle **Line In** und prüfe den Aufnahmepegel mit `alsamixer -c Audio` (Capture-Ansicht über **F4**). Höre die WAV-Datei ab, bevor du den Streaming-Dienst startest.

Verwende in `.env` die Kennung aus der erfolgreichen Aufnahme, zum Beispiel `ALSA_DEVICE=hw:CARD=Audio,DEV=0`. Setze `ALSA_CAPTURE_CHANNELS=2` und `ALSA_STEREO_PAIR=1`. Bei einem Wechsel von einer anderen USB-Soundkarte aktualisiere auch `RADIO_AUDIO_GID` anhand der zur TerraTec gehörenden Capture- und Control-Knoten. Die fünf Kacheln wählen weiterhin die DAB-Programme.

#### Line-In und Aufnahmepegel dauerhaft einstellen

Trage die ALSA-Kartenkennung und deine gewünschte Verstärkung in `.env` ein. Für einen direkten systemd-Betrieb trage dieselben Werte in `/etc/audiocontainer/radio.env` ein. Beispiel für die TerraTec mit Kartenkennung `Aureon51MkII` und einem Aufnahmepegel von +3 dB:

```dotenv
ALSA_LINE_IN_CARD=Aureon51MkII
ALSA_LINE_IN_GAIN=3dB
```

Beim Start aktiviert der Aufnahmedienst den Regler `Line` als Aufnahmequelle und setzt den absoluten Aufnahmepegel für beide Kanäle. Verwende den dB-Wert hinter `Capture` aus `amixer -c Aureon51MkII sget Line`. Ohne Pegelangabe gelten `0dB`. Wenn `ALSA_LINE_IN_CARD` leer bleibt, überspringt der Aufnahmedienst die Mixer-Einstellung.

Übernimm die Änderung in Docker und prüfe die Capture-Werte:

```bash
docker compose -f compose.yaml -f compose.hardware.yaml up -d --build
docker compose -f compose.yaml -f compose.hardware.yaml \
  exec audiocontainer amixer -c Aureon51MkII sget Line
```

### Internetstream auf der sechsten Kachel

Öffne **Bearbeiten** an der Kachel **Internet-Stream**. Trage einen Namen und die direkte HTTP- oder HTTPS-Adresse eines Audiostreams ein, beispielsweise die MP3-Stream-URL eines Senders. Farbe und ein eigenes Logo sind optional. Du kannst die Adresse wieder löschen, um die Kachel zu deaktivieren.

Der Browser spielt den Stream direkt ab, unabhängig vom DAB-Empfänger. Die URL muss im Browser erreichbar sein und ein unterstütztes Audioformat liefern. Verwende bei einer per HTTPS geöffneten Oberfläche nach Möglichkeit auch eine HTTPS-Stream-Adresse. Die Kachel wird zusammen mit den DAB-Kacheln im Docker-Volume gespeichert.

## Ohne Hardware ausprobieren

Mit Node.js 24 im Projektordner starten. Der Demomodus erzeugt fünf verschiedene kurze Testtöne.

Linux:

    RADIO_MODE=demo node server.mjs

PowerShell:

    $env:RADIO_MODE = 'demo'
    node server.mjs

Auf dem Rechner, auf dem du Node gestartet hast, danach [http://127.0.0.1:9910/](http://127.0.0.1:9910/) öffnen. Der Demomodus braucht weder FFmpeg noch Internet, Icecast oder das Monkeyboard. Die Testtöne sind WAV-Dateien. Der Hardwarebetrieb liefert dagegen einen fortlaufenden MP3-Stream.

## Hardware im Debian-LXC in Betrieb nehmen

1. Das Monkeyboard per USB an den Proxmox-Host anschließen. Den analogen 3,5-mm-Stereoausgang mit einem Stereo-Line-In verbinden. Verwende bei einem externen USB-Audiointerface dessen Line-Eingang.
2. Die serielle Schnittstelle des Boards sowie die nötigen ALSA-Geräteknoten für Aufnahme und Steuerung in den eigenen, unprivilegierten LXC durchreichen. Für den Anschluss des Monkeyboard siehe [USB-Port 1-1 zuordnen](#usb-port-1-1-zuordnen). Bei Bedarf die passenden UID-, GID- und Mode-Werte im Proxmox-Geräte-Passthrough setzen. [Proxmox-Geräteoptionen](https://github.com/proxmox/pve-docs/blob/master/generated/pct.conf.5-opts.adoc)
3. Im LXC Node.js 24, FFmpeg mit `libmp3lame`, Icecast2 und `alsa-utils` bereitstellen. Mit `arecord -l` und einer Probeaufnahme prüfen, welches Gerät echten Zweikanalton liefert. Das Gerät als `ALSA_DEVICE` eintragen. Im Beispiel wird mit 48 kHz aufgenommen und mit 128 kbit/s Stereo codiert.
4. Die zur Board-Variante passende Linux-Bibliothek und den dauerhaft laufenden TCP-Steuerdienst einrichten. Der Adapter erwartet das vom Hersteller dokumentierte Format des verlinkten netzwerkfähigen Steuerprogramms. Es erhält auf Loopback-Port 20000 einen Dezimalindex mit Zeilenende. Dieser Dienst allein öffnet die Hardware-Schnittstelle. Er muss das Board initialisieren, den Sendersuchlauf bzw. die Senderdatenbank bereitstellen, die Ausgangslautstärke setzen und Stereo aktivieren. Vor dem App-Start mit einem bekannten Index prüfen, ob der passende Sender tatsächlich am Line-Out hörbar ist. Der Hersteller unterscheidet mehrere Pakete und weist auf Timing-Probleme in virtuellen Maschinen hin. Der genaue Linux-Treiber und das Verhalten im LXC müssen anhand deiner Platine geprüft werden. [Monkeyboard-Anleitung und Linux-Pakete](https://www.monkeyboard.org/tutorials/78-interfacing/87-raspberry-pi-linux-dab-fm-digital-radio)
5. `stations.example.json` nach `stations.json` kopieren. Für jeden der fünf Plätze den gewünschten Anzeigenamen und den tatsächlichen DAB-Index aus der Senderliste eintragen. Die Beispiel-Indizes sind Platzhalter. Nach einem neuen Sendersuchlauf die Zuordnung prüfen.

Der API-Status `sent` bedeutet, dass der Steuerdienst verbunden war und der Befehl abgeschickt wurde. Falls dein Steuerdienst eine eindeutige Erfolgsmeldung liefert, lege einen passenden regulären Ausdruck in `MONKEYBOARD_TUNE_ACK` fest. Dann meldet die API bei dieser Antwort `acknowledged`. Eine Antwort bestätigt die Steuerung. Ob Audio anliegt, prüfst du am Stream.

### USB-Port 1-1 zuordnen

Am **Proxmox-Host** gehören Anschlusstopologie und Gerätename zusammen. Den zu `1-1` gehörenden seriellen Geräteknoten kannst du so ermitteln.

```sh
for dev in /dev/ttyACM* /dev/ttyUSB*; do
    [ -c "$dev" ] || continue
    device_path=$(udevadm info --query=path --name="$dev") || continue
    case "$device_path" in
        */1-1/1-1:*) printf '%s  %s\n' "$dev" "$device_path" ;;
    esac
done
pct list
```

Wähle anhand der Ausgabe den Geräteknoten und die ID des Audio-LXC. Wenn zum Beispiel `/dev/ttyACM0` und CT-ID `123` passen, prüfe zuerst mit `pct config 123`, ob `dev0` frei ist. Den Knoten kannst du dann mit `pct set 123 -dev0 path=/dev/ttyACM0` zuordnen. Prüf nach dem LXC-Neustart mit `pct exec 123 -- ls -l /dev/ttyACM0`, ob der Knoten vorhanden ist, und gib dem Benutzer des Monkeyboard-Steuerdienstes Zugriff über die passende Gerätegruppe. Verwende den gefundenen Knoten in dessen Konfiguration. Wenn sich der TTY-Name nach dem Umstecken geändert hat, prüfe die Zuordnung erneut.

Der USB-Anschluss dient der Sendersteuerung. Für die Stereoaufnahme braucht der LXC zusätzlich den ALSA-Knoten des Line-In.

## Dienste installieren

Beispiel für einen Debian-LXC mit systemd. Das Projekt nach `/opt/audiocontainer` kopieren und erforderlichenfalls den Node-Pfad in der Unit anpassen.

    sudo useradd --system --no-create-home --shell /usr/sbin/nologin audiocontainer
    sudo install -d -m 0750 -o root -g audiocontainer /etc/audiocontainer
    sudo install -m 0640 -o root -g audiocontainer deploy/radio.env.example /etc/audiocontainer/radio.env

In `/etc/audiocontainer/radio.env` insbesondere den ALSA-Gerätenamen anpassen. Setze `MONKEYBOARD_DATA_DIR` im Monkeyboard-Dienst und in `radio.env` auf dasselbe Verzeichnis. Der Monkeyboard-Dienst benötigt dort Schreibzugriff und die API Lesezugriff auf `list.txt`, `rate.txt` und `strength.txt`. Icecast2 in seiner Paketkonfiguration auf Loopback und Port 8000 binden. Quell- und Admin-Passwörter setzen. Das Quellpasswort für den Benutzer `source` zusätzlich in `/etc/audiocontainer/source.secret` hinterlegen, Eigentümer `root:audiocontainer`, Dateimodus 0640. Icecast und den Monkeyboard-Steuerdienst im LXC halten. [Icecast-Grundeinrichtung](https://icecast.org/docs/icecast-trunk/basic_setup/)

    sudo install -m 0644 deploy/audiocontainer*.service /etc/systemd/system/
    sudo systemctl daemon-reload
    sudo systemctl enable --now icecast2 audiocontainer audiocontainer-capture
    curl -fsS http://127.0.0.1:9910/api/health

Die Aufnahme benötigt den nötigen Zugriff auf das ALSA-Gerät. Meldungen der Dienste lassen sich mit `journalctl -u audiocontainer -u audiocontainer-capture -u icecast2` prüfen. Der Healthcheck bestätigt den gestarteten API-Dienst. Den vollständigen Pfad prüfst du durch Senderwahl und Wiedergabe.

## Schnittstelle für Lesezeichen

| Anfrage | Ergebnis |
|---|---|
| `GET /api/radio/stations` | Fünf IDs und Anzeigenamen für die Kacheln |
| `POST /api/radio/station` mit `{"id":"p1"}` | Wechselt das Programm und meldet den Status |
| `GET /api/radio/status` | Programmplatz, Status des Steuerbefehls und Stream-Pfad |
| `GET /radio/live.mp3` | Gemeinsamer MP3-Stream im Hardwarebetrieb |

Die API bindet standardmäßig an Loopback. Für die spätere Kopplung an Lesezeichen setze `RADIO_BIND` auf eine private LXC-Adresse und beschränke den API-Port per LXC-Firewall auf den Lesezeichen-Server. Clients mit Zugriff auf den API-Port können den Sender wechseln.

Im Menü **„Im Auto“** kann Lesezeichen die fünf Kacheln unter **BLACK CAT** rendern und nach dem Antippen den gemeinsamen Stream laden. Die API und den Stream über feste Pfade derselben App-Adresse weiterreichen. Die Wiedergabe am Tesla zuerst im Stand testen. Dieses Projekt enthält die eigenständige Testseite. Die Integration in Lesezeichen ist noch separat umzusetzen.

## Tests

Die Testskripte und Aufrufbeispiele stehen unter [Test](Test/README.md).
