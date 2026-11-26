import MuseScore 3.0
import QtQuick 2.9
import QtQuick.Controls 2.2
import QtQuick.Layouts 1.3

/**
 * Thin MuseScore Studio 4 QML plugin bridge for musescore-vcs.
 * Copy into your MuseScore 4 Plugins folder and enable via Plugins -> Plugin Manager.
 * Communicates with the local `msvcs` companion server or spawns `msvcs` via MsProcess.
 */
MuseScore {
    menuPath: "Plugins.MuseScore VCS"
    description: "Save, diff, and visually resolve merge conflicts with Git via musescore-vcs"
    version: "0.1.0"
    pluginType: "dialog"
    width: 360
    height: 220

    MsProcess {
        id: vcsProc
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 16
        spacing: 10

        Label {
            text: "MuseScore VCS"
            font.bold: true
            font.pixelSize: 16
        }

        Label {
            id: statusLabel
            text: curScore ? ("Active score: " + curScore.scoreName) : "Open a score first."
            wrapMode: Text.WordWrap
            Layout.fillWidth: true
        }

        TextField {
            id: commitMsg
            placeholderText: "Commit message (e.g. Revise violin m.1-4)"
            Layout.fillWidth: true
        }

        RowLayout {
            spacing: 8
            Layout.fillWidth: true

            Button {
                text: "Save & Commit"
                enabled: Boolean(curScore)
                onClicked: {
                    var msg = commitMsg.text.length > 0 ? commitMsg.text : "Update score";
                    statusLabel.text = "Run in your repo terminal:\nmsvcs save \"" + curScore.scoreName + ".mscz\" -m \"" + msg + "\"";
                }
            }

            Button {
                text: "Open Resolver UI"
                onClicked: {
                    Qt.openUrlExternally("http://127.0.0.1:4173");
                }
            }
        }
    }
}
