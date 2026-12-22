# pini.mqtt.KNX

KNX/MQTT bridge with a visual Routing Designer.

## Architecture

- **Group addresses** (`groupaddresses.json`) define KNX addresses, names, DPTs and comments. They do not define routing direction.
- **Devices** (`devices.json`) group KNX addresses into typed signals. A Switch requires a command address; its status address is optional.
- **Routing Designer** (`routing.json`) is the sole source of truth for enabled connections, their direction and value transformations. KNX→MQTT, MQTT→KNX, bidirectional and KNX→KNX connections are configured here.
- Einzelne MQTT-Endpunkte und MQTT-Devices können im Routing Designer über das Stiftsymbol bearbeitet werden. „Speichern & aktivieren“ behält die Verbindungs-IDs bei, speichert die Konfiguration und aktualisiert benötigte MQTT-Subscriptions ohne Neustart. Nicht mehr benötigte Topics werden abgemeldet; reine Publish-Ziele werden nicht abonniert. Bei fehlender Brokerverbindung gilt die neue Konfiguration ab dem nächsten Reconnect. Bereits separat als MQTT-Freigabe in einem Logikbaustein eingetragene Topics bleiben eigenständige Eingänge und müssen bei Bedarf dort geändert werden. Ein laufender Treppenhauslicht-Timer muss vor einer Änderung seines Zieltopics beendet sein.
- **MQTT devices** define topics and payload types. The bridge subscribes to topics referenced by enabled routes rather than implicitly subscribing to `knx/#`.

Only enabled Routing Designer connections forward telegrams. Merely adding a group address or a device does **not** automatically publish to MQTT or accept MQTT commands.

## Configuration

```json
[
  { "address": "1/0/0", "name": "Living room light", "dpt": "1.001", "comment": "Switch command" },
  { "address": "1/0/1", "name": "Living room status", "dpt": "1.011" }
]
```

The GA editor and ETS XML import preserve only the address, name, DPT and comment fields. Existing configurations may still contain obsolete fields; these are ignored by the runtime and omitted when the corresponding address is saved.

The web dashboard manages KNX group addresses and devices. Use **Routing Designer** to connect signals to MQTT topics, configure directions, enable/disable routes and edit transformations.

### Internes Astro-Device

Das **Astro-Device ist ein interner Logikbaustein**. Es benötigt weder einen externen MQTT-Astro-Publisher noch eine eigene MQTT-Verbindung.

1. Im **Routing Designer** auf **Hinzufügen → Logik → Internen Astro-Baustein anlegen** klicken.
2. Name, Breitengrad und Längengrad festlegen. Breitengrad und Längengrad werden in Dezimalgrad gespeichert.
3. Optional für **Sunrise Start**, **Sunrise End**, **Sunset Start**, **Sunset End** und **Tag/Nacht** separate Offsets in Minuten konfigurieren. Positive Werte verzögern, negative verfrühen die Schaltzeitpunkte.
4. Übernehmen und **Änderungen aktivieren** auswählen.

Die fünf Ausgänge erscheinen direkt in der mittleren Logik-Ebene des Routing Designers. Der Baustein kann über seinen Kopf verschoben werden; diese Bildschirmposition wird nur während der aktuellen Seitensitzung gehalten. **Tag/Nacht** liefert TRUE am Tag und FALSE in der Nacht. Sunrise-/Sunset-Kanäle liefern Boolean-Zustände entsprechend den jeweiligen astronomischen Schwellenwerten, keine Impulse.

Ein Ausgang kann direkt als Quelle einer KNX- oder MQTT-Route ausgewählt werden. Für das Treppenhauslicht lässt sich ein Astro-Ausgang außerdem direkt mit dem **Enable-Port** verbinden (oder über **Externe Freigabe → Astro (intern)** im Verbindungsdialog auswählen). Mit **Enable invertieren** kann die Freigabe beispielsweise auf die Nacht begrenzt werden: TRUE (Tag) sperrt und FALSE (Nacht) gibt frei.

Die Standortdaten und Offsets werden in `routing.json` unter `astroBlocks` gespeichert. Nach dem Containerstart initialisiert die Bridge die aktuellen Zustände selbst; es werden keine Portainer-Umgebungsvariablen `ASTRO_*` mehr benötigt. Die Berechnung verwendet eine astronomische Näherungsformel und ist nicht für sicherheitskritische Anwendungen bestimmt.

**Migration:** Frühere MQTT-Astro-Devices, die ausschließlich als Quelle verwendet wurden, werden beim Laden in interne Astro-Bausteine umgewandelt; vorhandene Routen behalten ihre Zuordnung. Migrierte Bausteine sind zunächst **deaktiviert**, da die alte MQTT-Konfiguration keine Standortkoordinaten enthält. Den Baustein bearbeiten, Standort setzen und aktivieren. Vor dem Deployment die Konfiguration sichern. Bei alten Astro-Devices, die als *Ziel* verwendet wurden, erfolgt keine automatische Konvertierung; in diesem Fall erscheint eine Warnung im Backend-Log.

Dashboard switch and heating setpoint controls send explicit diagnostic KNX writes; they do not constitute MQTT routes or actuator confirmation.

## Deployment

Use the supplied `docker-compose.yml`, `Dockerfile` and `.env.example` for environment settings. Persist the configuration volume, especially `groupaddresses.json`, `devices.json` and `routing.json`.

Before deploying this breaking architecture cleanup, back up your configuration and verify that all desired data flows are represented by enabled routes. Implicit routing and migration/cleanup endpoints are no longer available.

### Build information (Docker / Portainer)

All application pages display the image build time and Git provenance in the footer. The regular Compose/Portainer deployment remains a source build (`build.context: .`); no extra configuration or Git checkout inside the build context is required.

- Without source metadata the build succeeds and the footer displays **Git-Stand unbekannt** with the actual image build timestamp.
- For a verified revision, provide the following optional **build arguments** (in Portainer, configure them as stack environment variables before building; they are passed through by Compose):
  - `BUILD_SOURCE_BRANCH`: the checked-out branch, e.g. `main`
  - `BUILD_SOURCE_COMMIT`: its full 40-character commit SHA (not a tag or shortened SHA)
  - `BUILD_SOURCE_REPOSITORY`: defaults to `https://github.com/AgentP9/pini.mqtt.KNX.git`
  - `BUILD_INFO_STRICT`: defaults to `false`; optionally set `true` for CI/release builds that must reject unavailable or mismatched provenance.

Example for a clean checkout in Bash:

```sh
BUILD_SOURCE_BRANCH="$(git branch --show-current)" \
BUILD_SOURCE_COMMIT="$(git rev-parse HEAD)" docker compose build
docker compose up -d
```

The optional verification checks the explicit remote branch head and all application files copied into the image against the given commit. A stale SHA, changed source, missing credentials or unavailable repository results in **unknown**, never an invented revision. Strict mode fails instead. Without arguments, there is no remote Git request. No Git client is included in the final image. The build timestamp is generated when the image layer is built, not when a container starts (Docker may reuse that layer). To refresh the timestamp for otherwise identical inputs, rebuild with `--no-cache`.

The JSON is served at `/build-info.json` with no-store caching. A local Node.js run without this generated file also shows the unknown Git status. OCI source labels identify the repository; revision/branch labels are intentionally not set from unverified arguments.

## Testing

Run `node --test tests/*.test.js` to execute the Node.js regression tests. The focused Astro, routing and staircase checks run automatically through GitHub Actions. Verify real KNX and MQTT traffic in your installation before relying on automation.

## Progressive Web App (PWA)

The dashboard, KNX-Devices, group-address editor, Routing Designer and settings can be opened as one installable app. The web app manifest and service worker are served from the application origin. Use **App installieren** when offered by the browser, or on iOS use Safari → Share → Add to Home Screen.

**HTTPS is required** for service workers and installation on remote hosts (localhost is exempt). When using an IP address or local HTTP domain, configure a trusted HTTPS reverse proxy; the PWA cannot be installed reliably over plain HTTP.

The service worker caches only the static shell resources and the offline notice. It deliberately does **not** cache KNX/MQTT values, API responses, configuration screens or Socket.IO messages. If the server cannot be reached, navigation displays an offline notice rather than stale controls. All writes and live interactions require the server.

Test installability and the app icon in Chrome/Edge and Safari on the actual deployment origin. The current SVG icon is provided in the manifest; platform-specific PNG icons may be needed for optimal installation on some devices.

## Mobile live monitor

Open **Live-Monitor** in the navigation or directly at `/monitor.html`. This is a read-only diagnostic interface designed for phones at the physical KNX switch or sensor. It provides:

- **Geräte**: KNX device signals, last confirmed received values and separately marked pending outbound writes. Values that have not been received since the bridge started are marked unknown.
- **Beobachten**: Select one device to follow its assigned group addresses and the Routing Designer events associated with that device. The device selection is preserved in the URL (`/monitor.html?device=<device-id>`).
- **Live-Log**: Last 200 incoming KNX/bridge events with address/topic/value search, pause and clear.

The monitor uses the existing Socket.IO connection; no page reloads, commands or configuration writes are performed. It also appears as a PWA shortcut. The bridge does not retain KNX value history across restarts, so the initial device status is the last value observed by the current process, **not** a fresh read of the KNX bus.

### Device-aware PWA start view

The PWA retains a single manifest (`id: /`, `start_url: /`) and a single service worker. When launched **standalone** on a narrow touch-screen phone (viewport under 768px with coarse pointer), its root URL redirects to `/monitor.html`. Desktop launches continue to open the dashboard. Explicit navigation to the dashboard (`/?dashboard=1`) and dashboard deep links (`/#view-devices`, `/#view-addresses`) bypass the redirect. This avoids creating a second PWA or changing the installed app identity.

## openHAB ZIP export

In **Verbindungen**, choose **openHAB Export (.zip)** to download a snapshot of all configured MQTT endpoint and MQTT-device topics. The ZIP contains:

- `knx-mqtt.things`: one openHAB MQTT Generic Thing with channels for every topic.
- `knx-mqtt.items`: linked openHAB Items (Switch, Number, String).
- `README.txt`: installation instructions, topic counts and warnings.

Set the MQTT broker UID in the generated `.things` file (default placeholder: `mqtt:broker:knx`) and place the files in the corresponding `things` and `items` directories under `$OPENHAB_CONF`. The export respects enabled Routing Designer directions: KNX→MQTT uses a state topic, MQTT→KNX uses a command topic, and bidirectional routes use both. Unconnected topics are included as read-only channels for completeness. A command-only channel is **not** treated as confirmed actuator state. Transformations continue to run in the bridge; review payload types and conversions before using the Items in automations. No credentials or secrets are included.

The endpoint is `GET /api/export/openhab`. The download is generated on demand and is not cached.
