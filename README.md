# fsg-bigband-editor-cloudflare

Oberfläche des Editors (`editor.html`, `editor.js`, `editor.css`, `tutorial.js`). Wird vom Worker (`fsg-bigband-worker-cloudflare`) unter `/editor/` ausgeliefert. Hier stehen keine Geheimnisse.

Wichtig: Die Datei `tutorial.js` bei jeder Änderung am Editor mitpflegen.
Nach einer Änderung hier muss der Worker neu veröffentlicht werden (Cloudflare → Deployments → „Retry build“).
