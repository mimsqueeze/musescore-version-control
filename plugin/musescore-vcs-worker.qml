import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import MuseScore 3.0

/**
 * MuseScore VCS — Persistent In-Process Render Worker Plugin (MuseScore Studio 4.x)
 *
 * Keeps MuseScore Studio's engraving engine warm in RAM and exposes a localhost
 * WebSocket server (ws://127.0.0.1:4174) using MuseScore 4's built-in `api.websocketserver`.
 * Eliminates the 1-6 second per-click Qt/MuseSampler cold-boot overhead!
 *
 * Install:
 *   msvcs install-plugin
 *   (or copy this file to Documents\MuseScore4\Plugins\musescore-vcs-worker.qml)
 * Enable:
 *   MuseScore Studio -> Plugins -> Plugin Manager -> enable "MuseScore VCS Render Worker"
 *   Then click Plugins -> MuseScore VCS Render Worker to start listening.
 */
MuseScore {
    id: root

    title: "MuseScore VCS Render Worker"
    menuPath: "Plugins.MuseScore VCS Render Worker"
    description: "Persistent localhost WebSocket engraving worker for instant musescore-vcs merge rendering"
    version: "0.2.0"
    pluginType: "dialog"
    width: 410
    height: 270

    property int listenPort: 4174
    property bool serverListening: false
    property int activeClients: 0
    property int completedJobs: 0
    property int lastRenderMs: -1
    property string lastEngine: "-"
    property string statusText: "Starting WebSocket server..."
    property string lastError: ""
    // "auto" tries api.converter.batch first then falls back to PluginAPI readScore/writeScore
    property string engineMode: "auto"

    function stripExt(filePath) {
        return filePath.replace(/\.[^.\/\\]+$/, "");
    }

    function runWithConverterBatch(dir, jobs) {
        if (typeof api === "undefined" || !api.converter || typeof api.converter.batch !== "function") {
            return { ok: false, error: "api.converter.batch unavailable" };
        }
        var batchJobs = [];
        for (var i = 0; i < jobs.length; i++) {
            var j = jobs[i];
            batchJobs.push({
                "in": j.in,
                "out": [j.svgOut, j.mposOut]
            });
        }
        var ok = api.converter.batch(dir, JSON.stringify(batchJobs), "", function() {});
        return { ok: Boolean(ok), error: ok ? "" : "api.converter.batch returned false" };
    }

    function runWithPluginApi(jobs) {
        if (typeof readScore !== "function" || typeof writeScore !== "function") {
            return { ok: false, error: "PluginAPI readScore/writeScore unavailable" };
        }
        for (var i = 0; i < jobs.length; i++) {
            var j = jobs[i];
            var score = readScore(j.in, true);
            if (!score) {
                return { ok: false, error: "readScore failed for " + j.in };
            }
            var svgOk = writeScore(score, stripExt(j.svgOut), "svg");
            var mposOk = writeScore(score, stripExt(j.mposOut), "mpos");
            if (typeof closeScore === "function") {
                closeScore(score);
            }
            if (!svgOk) {
                return { ok: false, error: "writeScore(svg) failed for " + j.in };
            }
            if (!mposOk) {
                return { ok: false, error: "writeScore(mpos) failed for " + j.in };
            }
        }
        return { ok: true, error: "" };
    }

    function handleMessage(clientId, rawMsg) {
        var req;
        try {
            req = JSON.parse(rawMsg);
        } catch (e) {
            api.websocketserver.send(clientId, JSON.stringify({
                ok: false,
                error: "Invalid JSON: " + String(e)
            }));
            return;
        }

        if (req.type === "ping") {
            api.websocketserver.send(clientId, JSON.stringify({
                type: "pong",
                id: req.id || null,
                engineMode: root.engineMode,
                capabilities: {
                    batch: Boolean(typeof api !== "undefined" && api.converter && typeof api.converter.batch === "function"),
                    pluginApi: Boolean(typeof readScore === "function" && typeof writeScore === "function")
                }
            }));
            return;
        }

        if (req.type === "render") {
            var t0 = Date.now();
            var jobs = req.jobs || [];
            var dir = req.dir || "";
            var usedEngine = "";
            var res = { ok: false, error: "No engine ran" };

            try {
                if (root.engineMode === "batch") {
                    usedEngine = "batch";
                    res = runWithConverterBatch(dir, jobs);
                } else if (root.engineMode === "pluginapi") {
                    usedEngine = "pluginapi";
                    res = runWithPluginApi(jobs);
                } else {
                    usedEngine = "batch";
                    res = runWithConverterBatch(dir, jobs);
                    if (!res.ok) {
                        usedEngine = "pluginapi";
                        res = runWithPluginApi(jobs);
                    }
                }
            } catch (err) {
                res = { ok: false, error: String(err) };
            }

            var dt = Date.now() - t0;
            root.lastRenderMs = dt;
            root.lastEngine = usedEngine;
            if (res.ok) {
                root.completedJobs += jobs.length;
                root.lastError = "";
                root.statusText = "Rendered " + jobs.length + " score(s) in " + dt + " ms (" + usedEngine + ")";
            } else {
                root.lastError = res.error;
                root.statusText = "Render failed (" + usedEngine + "): " + res.error;
            }

            api.websocketserver.send(clientId, JSON.stringify({
                type: "render-result",
                id: req.id,
                ok: res.ok,
                ms: dt,
                engine: usedEngine,
                error: res.error || undefined
            }));
        }
    }

    onRun: {
        if (typeof api === "undefined" || !api.websocketserver || typeof api.websocketserver.listen !== "function") {
            root.serverListening = false;
            root.statusText = "api.websocketserver is not available in this MuseScore build.";
            return;
        }

        try {
            api.websocketserver.listen(root.listenPort, function(clientId) {
                root.activeClients += 1;
                root.statusText = "Connected to musescore-vcs (client #" + clientId + ")";
                api.websocketserver.onMessage(clientId, function(msg) {
                    root.handleMessage(clientId, msg);
                });
            });
            root.serverListening = true;
            root.statusText = "Listening on ws://127.0.0.1:" + root.listenPort + " — waiting for msvcs...";
        } catch (err) {
            root.serverListening = false;
            root.lastError = String(err);
            root.statusText = "Failed to listen on port " + root.listenPort + ": " + String(err);
        }
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 16
        spacing: 10

        RowLayout {
            Layout.fillWidth: true
            spacing: 8

            Rectangle {
                width: 10
                height: 10
                radius: 5
                color: root.serverListening ? "#10b981" : "#ef4444"
            }

            Label {
                text: "MuseScore VCS Render Worker"
                font.bold: true
                font.pixelSize: 15
                Layout.fillWidth: true
            }
        }

        Label {
            text: root.statusText
            wrapMode: Text.WordWrap
            font.pixelSize: 12
            Layout.fillWidth: true
        }

        Rectangle {
            Layout.fillWidth: true
            height: 1
            color: "#3a3a3a"
            opacity: 0.3
        }

        GridLayout {
            columns: 2
            columnSpacing: 14
            rowSpacing: 4
            Layout.fillWidth: true

            Label { text: "Endpoint:"; opacity: 0.7; font.pixelSize: 12 }
            Label { text: "ws://127.0.0.1:" + root.listenPort; font.pixelSize: 12 }

            Label { text: "Completed scores:"; opacity: 0.7; font.pixelSize: 12 }
            Label { text: String(root.completedJobs); font.pixelSize: 12 }

            Label { text: "Last render:"; opacity: 0.7; font.pixelSize: 12 }
            Label {
                text: root.lastRenderMs >= 0
                    ? (root.lastRenderMs + " ms (" + root.lastEngine + ")")
                    : "—"
                font.pixelSize: 12
            }
        }

        RowLayout {
            Layout.fillWidth: true
            spacing: 6

            Label {
                text: "Engine:"
                opacity: 0.7
                font.pixelSize: 12
            }

            Button {
                text: "Auto"
                highlighted: root.engineMode === "auto"
                onClicked: root.engineMode = "auto"
            }

            Button {
                text: "Batch"
                highlighted: root.engineMode === "batch"
                onClicked: root.engineMode = "batch"
            }

            Button {
                text: "PluginAPI"
                highlighted: root.engineMode === "pluginapi"
                onClicked: root.engineMode = "pluginapi"
            }
        }

        Label {
            visible: root.lastError.length > 0
            text: "Error: " + root.lastError
            color: "#dc2626"
            wrapMode: Text.WordWrap
            font.pixelSize: 11
            Layout.fillWidth: true
        }

        Item { Layout.fillHeight: true }

        Label {
            text: "Keep this window open while resolving merges in your browser."
            opacity: 0.65
            font.pixelSize: 11
            wrapMode: Text.WordWrap
            Layout.fillWidth: true
        }
    }
}
