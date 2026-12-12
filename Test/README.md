# Tests für den Audiocontainer

Führe die Befehle aus dem Projektordner aus. Die Node-Tests benötigen Node.js 24 und keine zusätzlichen Pakete. Die Tests schreiben ihre temporären Daten außerhalb des Projektordners.

## Ohne angeschlossene Hardware

```sh
node --test Test/radio-integration.test.mjs Test/logo-ui.test.mjs
sh Test/mixer-start.sh
```

| Skript | Prüft |
| --- | --- |
| [radio-integration.test.mjs](radio-integration.test.mjs) | Start und Senderwahl ohne Token, Schutz vor Anfragen fremder Websites, einklappbare Senderliste, Empfangsdaten, dauerhaft gespeicherte Kacheln, Senderwahl nach einem Indexwechsel sowie einen abgelehnten Suchlauf und Demo-WAV. Der Empfänger ist simuliert. |
| [logo-ui.test.mjs](logo-ui.test.mjs) | Logo-Wechsel bei geändertem Sendernamen, Alias-Zuordnung, Vorrang eines manuellen Logos und Ausblenden. Die Browser-Oberfläche und die API sind simuliert. |
| [mixer-start.sh](mixer-start.sh) | Wiederherstellen von Line-In und Aufnahmepegel, Standardpegel, ungültige dB-Werte und Mixerfehler. `amixer` und FFmpeg sind simuliert. |

## Mit Herstellerarchiven, Internet oder Docker

| Skript | Prüft |
| --- | --- |
| [monkeyboard-patch.sh](monkeyboard-patch.sh) | Shell-Syntax von Launcher und Build-Skript, erwartete Dateien im DAB-Pro-Paket und Anwendung des Patches auf den separat geladenen Herstellerquelltext. Benötigt `unzip`, `tar` und `patch`. |
| [logo-download-check.mjs](logo-download-check.mjs) | Die hinterlegten Bildadressen ausgewählter Sender liefern mit Internetzugang HTTP 200 und einen Bildtyp. Standard sind SWR3, Deutschlandfunk und Radio BOB!. Andere Sendernamen lassen sich als Argumente übergeben. |
| [hardware-check.sh](hardware-check.sh) | Zeigt im laufenden Docker-Container ALSA-Aufnahmegeräte und den Line-In-Mixer an. Liest Monkeyboard-Lautstärke, API-Status und Senderzahl aus. Prüft nach manueller Senderwahl, ob der MP3-Endpunkt Daten liefert. `--pegel` zeigt stattdessen den Stereo-Pegel des Streams, bis du mit Strg+C beendest. |

```sh
sh Test/monkeyboard-patch.sh ~/Downloads/68070_Keystone_DAB.zip ~/Downloads/ubuntupc_keystone.tgz
node Test/logo-download-check.mjs SWR3 Deutschlandfunk 'Radio Bob!'
sh Test/hardware-check.sh
sh Test/hardware-check.sh --pegel
```

## Archiv

[Archiv/frequenz.mjs](Archiv/frequenz.mjs) prüft die Frequenzzuordnung des später zurückgenommenen Versuchs auf Commit [`24b70f7`](https://github.com/44sac/Audiocontainer/commit/24b70f79dea7c7901607c74200b9cc316c96cff5). Verwende dafür einen separaten Checkout dieses Commits.

```sh
node Test/Archiv/frequenz.mjs /pfad/zum/historischen-checkout
```
