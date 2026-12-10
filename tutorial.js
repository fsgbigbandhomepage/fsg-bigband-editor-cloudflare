/* Tutorial des Editors: führt Schritt für Schritt durch alle Bereiche.
 *
 * WICHTIG – bei jeder Änderung am Editor (neuer Tab, neue Funktion, geänderte Bedienung) diese Schritte mitpflegen.
 * Der UI-Test (gen/ui-test.js) schlägt fehl, wenn ein Tab keinen Schritt hat oder ein Ziel (sel) nicht mehr existiert.
 *
 * Aufbau eines Schritts: { tab: 'events'  (wechselt vorher in diesen Bereich, optional),
 *                          sel: '#event-form'  (wird hervorgehoben, optional),
 *                          title, text (Absätze mit Leerzeile trennen) } */
(function () {
  'use strict';

  var STEPS = [
    { title: 'Willkommen im Editor',
      text: 'Hier pflegst du die Website der FSG-BigBand: Termine, Fotos, Aufnahmen, Repertoire und mehr. Du brauchst dafür kein technisches Wissen.\n\n' +
        'Dieses Tutorial führt dich durch alles. Weiter geht es mit der Leertaste, einem Klick, ↓ oder → oder dem Knopf „Weiter“. Zurück geht es mit Rechtsklick, ↑ oder ← oder dem Knopf „Zurück“. Mit Esc beendest du das Tutorial. Du kannst es jederzeit über den Knopf „Tutorial“ oben links neu starten.' },
    { sel: '#btn-publish', title: 'Veröffentlichen',
      text: 'Wichtigste Regel: Alles, was du im Editor änderst, ist zunächst nur ein Entwurf. Die öffentliche Seite ändert sich erst, wenn du auf „Veröffentlichen“ klickst.\n\n' +
        'Danach dauert es ein bis zwei Minuten, bis die Änderungen auf der Seite zu sehen sind. Neue Fotos und Aufnahmen werden dabei einzeln hochgeladen; in der Statuszeile steht, bei welcher Datei der Editor gerade ist. Solange etwas nicht veröffentlicht ist, steht oben „Nicht veröffentlicht“.\n\nBei allen wichtigen Aktionen fragt der Editor nach: Der Knopf ändert sich dann zu „Wirklich …?“, und du klickst noch einmal. Das gilt für Veröffentlichen, Löschen, Änderungen verwerfen, Passwort zurücksetzen, Bandcode ändern sowie Umfragen öffnen oder schließen. Wenn du nicht noch einmal klickst, passiert nichts.' },
    { sel: '#btn-discard', title: 'Änderungen verwerfen',
      text: 'Mit diesem Knopf wirfst du alle noch nicht veröffentlichten Änderungen weg und der Editor lädt den aktuellen Stand der Seite neu. Das geht nicht rückgängig, deshalb fragt der Knopf vorher noch einmal nach.' },
    { sel: '.tabs', title: 'Die Bereiche',
      text: 'Jeder Reiter ist ein Bereich der Seite: Termine, Fotos, Aufnahmen (die Seite „Hören“), Repertoire, Meilensteine und die Bewertungen der Musiker. Dazu kommen Umfragen, Stückvorschläge, ein Hinweis-Banner und „Erweitert“ für einzelne Texte und Kacheln.\n\nWir gehen sie nacheinander durch.' },
    { sel: 'aside', title: 'Die Vorschau',
      text: 'Rechts siehst du deine Seite so, wie sie nach dem Veröffentlichen aussieht, inklusive deiner Entwürfe. Oben wählst du die Seite aus. Klickst du in der Vorschau einen Text oder eine Kachel an, springt der Editor zum passenden Feld (im Bereich „Erweitert“).' },

    { tab: 'events', sel: '#event-form', title: 'Termine eintragen',
      text: 'Datum, Beginn, Ende, Titel, Ort und eine kurze Beschreibung. Optional gibt es ein Bild. Mit „Termin speichern“ landet er im Entwurf und erscheint nach dem Veröffentlichen auf der Seite.\n\n' +
        'Besucher können jeden Termin mit einem Klick in ihren Kalender übernehmen oder den Kalender der BigBand abonnieren. Diese Kalenderdatei aktualisiert sich beim Veröffentlichen von selbst.' },
    { tab: 'events', sel: '#event-list', title: 'Termine ändern und löschen',
      text: 'Hier stehen alle Termine. Mit „Bearbeiten“ lädst du einen Termin zurück ins Formular, mit „Löschen“ entfernst du ihn (ein zweiter Klick bestätigt). Vergangene Termine zeigt die Seite automatisch nicht mehr unter „Kommende Termine“.' },

    { tab: 'photos', sel: '#tab-photos .file-btn', title: 'Fotos hochladen',
      text: 'Wähle ein oder mehrere Fotos aus. Der Editor verkleinert sie automatisch, damit die Seite schnell bleibt. Bitte nur Fotos verwenden, für die eine Einwilligung der abgebildeten Personen vorliegt, und Dateien nicht nach Personen benennen.' },
    { tab: 'photos', sel: '#photo-list', title: 'Fotos einstellen',
      text: 'Jedes Foto hat eine Beschreibung (für Screenreader), eine Unterschrift und eine Breite. Die Breite stellst du mit dem Regler ein oder tippst sie als Prozentzahl ein (20 bis 100 %). Die Vorschau zeigt, wie das Foto auf der Seite aussieht.\n\n' +
        'Ein Foto kannst du einem Meilenstein zuordnen. Es erscheint dann dort und trotzdem auch in der Galerie. Mit „Beim Meilenstein in der Vorschau zeigen“ springst du in der Seitenvorschau direkt dorthin.' },
    { tab: 'photos', sel: '#tab-photos .repo-size', title: 'Speicherplatz',
      text: 'Diese Zeile zeigt, wie voll der Speicher der Seite ist (GitHub erlaubt höchstens 5 GB, empfohlen ist weniger). Ist ein Medien-Repo eingerichtet, werden neue Fotos und Aufnahmen ab einer Grenze (Standard 2,5 GB) automatisch dort gespeichert. Das merkst du nur an dieser Zeile.\n\nWird es eng, wirst du hier gewarnt.' },

    { tab: 'recordings', sel: '#group-list', title: 'Aufnahmen: Gruppen und Titel',
      text: 'So ist die Seite „Hören“ aufgebaut: Gruppen (zum Beispiel ein Konzert oder ein Jahr) mit Titeln darin. Jeder Titel ist entweder eine MP3-Datei auf der Seite (höchstens 15 MB), ein YouTube-Video (nicht gelistet) oder eine MP3 von einer Internetadresse. Mit den Pfeilen sortierst du, „Übernehmen“ speichert den Titel im Entwurf.' },
    { tab: 'recordings', sel: '#group-list', title: 'YouTube-Video selbst erstellen',
      text: 'Mit „Video erstellen und bei YouTube hochladen …“ lässt du ein Video erzeugen. Den Knopf findest du bei „Titel hinzufügen“ (neuer Titel) und beim Bearbeiten eines vorhandenen Titels (dann wird dieser Titel zum YouTube-Video): Du wählst eine MP3-Datei und ein Bild, der Editor macht daraus ein Video und lädt es auf den YouTube-Kanal der BigBand hoch. Du kannst auch ein fertiges Video auswählen.\n\n' +
        'Der Titel bei YouTube lautet „Titel arr. Arrangeur“. Mit dem Haken „Nicht gelistet“ ist das Video nur mit Link sichtbar, ohne Haken ist es öffentlich. Danach ist es automatisch eingetragen.\n\n' +
        'Die Sichtbarkeit kannst du später jederzeit mit dem Knopf „Sichtbarkeit bei YouTube …“ ändern (nur bei Videos, die über den Editor hochgeladen wurden bzw. zum verbundenen Kanal gehören).\n\n' +
        'Beim Erstellen muss dieses Browserfenster offen und sichtbar bleiben. Es dauert etwa so lange wie das Stück. Ist der Upload noch nicht eingerichtet, erklärt dir das Fenster, was noch fehlt.' },
    { tab: 'recordings', sel: '#group-list', title: 'YouTube oder MP3: Vor- und Nachteile',
      text: 'Vorteile von YouTube:\n• Spart Speicherplatz auf der Seite, denn das Video liegt bei YouTube und nicht im Repo.\n• Keine Größengrenze von 15 MB, auch lange Aufnahmen sind möglich.\n• Startet schnell und läuft auch bei vielen Besuchern flüssig.\n\n' +
        'Nachteile:\n• YouTube rechnet die Datei neu um, das ergibt einen kaum hörbaren Qualitätsverlust.\n• Das Video entsteht im Browser in Echtzeit und das Fenster muss offen bleiben.\n• Die Seite hängt von YouTube ab (Werbung bei fremden Stücken oder Rechte-Hinweise sind möglich).\n• YouTube erlaubt nur eine begrenzte Zahl von Uploads pro Tag, und im Testmodus der Google-App muss alle 7 Tage neu verbunden werden.\n\n' +
        'Faustregel: Kurze, wichtige Aufnahmen als MP3 auf der Seite, alles Lange und Viele bei YouTube.' },
    { tab: 'recordings', sel: '#group-form', title: 'Neue Gruppe',
      text: 'Mit einem Namen und einer Beschreibung legst du eine neue Gruppe an. Danach fügst du ihr Titel hinzu.' },

    { tab: 'pieces', sel: '#piece-form', title: 'Repertoire: ein Stück',
      text: 'Titel und Arrangeur, dazu optional YouTube-Links für das Arrangement und die BigBand-Aufnahme oder MP3-Dateien. „Unvollständig“ markiert ein Arrangement, dem noch Stimmen fehlen. Bei einem Stück ohne Video zeigt die Seite keinen Knopf.\n\n' +
        'Neben jedem YouTube-Link kannst du mit „Video erstellen und hochladen“ aus MP3 und Bild ein Video erzeugen lassen und es sofort eintragen. Mit „Sichtbarkeit bei YouTube …“ stellst du ein bereits hochgeladenes Video nachträglich auf „nicht gelistet“ oder „öffentlich“.' },
    { tab: 'pieces', sel: '#bulk-form', title: 'Viele Stücke auf einmal',
      text: 'Füge eine Liste ein, ein Stück pro Zeile:\n\nTitel, Arrangeur, YouTube-Link Arrangement, YouTube-Link BigBand\n\n' +
        'Titel und Arrangeur sind Pflicht. Mit nur einem Link ist es der des Arrangements, ohne Link gibt es kein Video. Ein Titel mit Komma kommt in Anführungszeichen. Zeilen mit Fehlern bleiben zum Korrigieren stehen, schon vorhandene Titel werden nicht geändert.' },
    { tab: 'pieces', sel: '#piece-list', title: 'Alle Stücke',
      text: 'Hier stehen alle Stücke. Mit „Bearbeiten“ lädst du ein Stück ins Formular. Die Musiker bewerten genau diese Stücke auf der Bewertungsseite.' },

    { tab: 'timeline', sel: '#tl-fixed', title: 'Meilensteine: Gründung und Jetzt',
      text: 'Die Geschichte der BigBand als Zeitleiste. „Gründung“ und „Jetzt“ sind feste Punkte am Anfang und Ende und immer sichtbar. Sie haben je eine Jahreszahl, einen Titel und einen Text.' },
    { tab: 'timeline', sel: '#tl-form', title: 'Weitere Meilensteine',
      text: 'Hier fügst du Meilensteine dazu: Jahr, Titel und Text. Auf der Seite erscheinen sie in zeitlicher Reihenfolge hinter dem Knopf „Mehr anzeigen“. Besucher wählen einen Meilenstein aus und sehen dann den Text und die zugeordneten Fotos.' },

    { tab: 'votes', sel: '#tab-votes', title: 'Bewertungen der Musiker',
      text: 'Die Musiker bewerten die Stücke des Repertoires auf einer eigenen Bewertungsseite (von 1 bis 10, auch in halben Punkten). Hier siehst du die Auswertung: welche Stücke gern gespielt werden und wie die Instrumentengruppen abgestimmt haben.\n\n' +
        'Auf der Bewertungsseite werden die Musiker gebeten, die 10 sparsam zu vergeben, und bei sehr vielen Zehnern erscheint eine Warnung. Sie können die Stücke außerdem nach Beliebtheit in der Band sortieren (beste oder schlechteste zuerst, ohne ehemalige Mitglieder). Dabei sehen sie nur die Reihenfolge, keine Durchschnittswerte.\n\n' +
        'Neue Musiker legen sich mit dem 4-stelligen Bandcode ein Konto an. Den Code änderst du hier. Außerdem kannst du den Knopf „Stücke bewerten“ auf der Seite ein- und ausschalten und Konten löschen oder Passwörter zurücksetzen.\n\n' +
        'Wer zählt in der Auswertung? Vor jedem Namen in der Mitgliederliste steht „zählt mit“. Nimmst du den Haken weg, wird diese Person in der Tabelle nicht mehr mitgerechnet (zum Beispiel bei einem Ausreißer oder einem Scherzvotum). Es wird nichts gelöscht, die Änderung gilt nur in deiner Ansicht und gilt wieder zurück, wenn du die Seite neu lädst. Außerdem wählst du bei „Wert“ zwischen Durchschnitt und Median. Der Median ist der mittlere Wert aller Bewertungen und reagiert weniger auf einzelne sehr hohe oder sehr niedrige Punkte.\n\n' +
        'In der Mitgliederliste zeigt „Bewertungen ansehen“, wie ein einzelnes Mitglied bewertet hat: seine Punkte für jedes Stück und seine Antworten in Umfragen, bei denen Namen sichtbar sind (anonyme Umfragen bleiben anonym). Mitglieder können auf der Bewertungsseite auch ihren Nutzernamen, ihre Stimme und ihr Abi-Jahr selbst ändern.\n\n' +
        'Die Bewertungsseite läuft auf einem Gratis-Dienst. Wenn sie lange niemand besucht hat, braucht sie nach dem Öffnen etwa eine Minute zum Aufwachen. Dann einfach kurz warten.' },
    { tab: 'surveys', sel: '#tab-surveys', title: 'Umfragen',
      text: 'Mit Umfragen fragst du die Musiker etwas, zum Beispiel nach Terminen oder Wünschen. Du kannst Einzelauswahl, Mehrfachauswahl und Bewertung von 1 bis 10 kombinieren und die Umfrage anonym machen. Die Musiker beantworten sie auf der Bewertungsseite. Hier siehst du die Ergebnisse. Bei „Wert“ wechselst du zwischen Durchschnitt und Median. Bei namentlichen Umfragen steht unter der Tabelle „Wer zählt mit?“: Dort nimmst du einzelne Personen mit dem Haken aus der Auswertung (nur in deiner Ansicht, nichts wird gelöscht). Anonyme Umfragen haben keine Namen und daher keine Haken.' },
    { tab: 'proposals', sel: '#tab-proposals', title: 'Stückvorschläge',
      text: 'Musiker können auf der Bewertungsseite Stücke vorschlagen (Titel, Arrangeur, Link zur Kaufseite, Level, optional Aufnahmen und eine Nachricht). Hier siehst du alle Vorschläge, auch von wem sie kommen (Name und Stimme), damit du nachfragen kannst. Mit dem Schalter oben schaltest du die Funktion ein oder aus.' },

    { tab: 'notice', sel: '#tab-notice', title: 'Hinweis-Banner',
      text: 'Ein kurzer Hinweis, der oben auf der Seite erscheint, zum Beispiel „Probe fällt aus“. Er kann auf eine Seite verlinken. Leer lassen bedeutet: kein Hinweis.' },
    { tab: 'advanced', sel: '#tab-advanced', title: 'Erweitert: Seiten selbst bearbeiten',
      text: 'Hier änderst du einzelne Texte, Schriften, Farben, Links und Kachelbilder direkt: Klick in der Vorschau auf das Element und stelle es hier ein. So lässt sich fast alles anpassen, ohne dass etwas an der Technik geändert werden muss. Änderungen, die nicht mehr zu einem Element passen, erscheinen unten unter „Nicht mehr gefundene Änderungen“.' },

    { sel: '#btn-logout', title: 'Fertig',
      text: 'Das war alles. Kurz zusammengefasst:\n\n• Ändern, in der Vorschau prüfen, dann „Veröffentlichen“.\n• Nichts ist endgültig, solange es nicht veröffentlicht ist.\n• Am Ende „Abmelden“, besonders an fremden Geräten.\n\nDas Tutorial startest du jederzeit wieder über den Knopf oben links.' }
  ];

  var overlay, hole, card, elStep, elTitle, elText, btnBack, btnNext, bar;
  var idx = 0, active = false, restoreTab = null, restoreFocus = null, timer = null;

  function $(s) { return document.querySelector(s); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function build() {
    overlay = el('div', 'tut-overlay');
    overlay.setAttribute('aria-hidden', 'true');
    hole = el('div', 'tut-hole');
    card = el('div', 'tut-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'tut-title');
    card.tabIndex = -1;
    bar = el('div', 'tut-bar'); bar.appendChild(el('span'));
    elStep = el('p', 'tut-step');
    elTitle = el('h2', 'tut-title'); elTitle.id = 'tut-title';
    elText = el('div', 'tut-text');
    elText.setAttribute('aria-live', 'polite');
    var keys = el('p', 'tut-keys', 'Weiter: Leertaste, Klick, ↓ oder →. Zurück: Rechtsklick, ↑ oder ←. Beenden: Esc.');
    var row = el('div', 'tut-actions');
    btnBack = el('button', 'btn tut-nav', '← Zurück'); btnBack.id = 'tut-back'; btnBack.type = 'button';
    btnNext = el('button', 'btn tut-nav primary', 'Weiter →'); btnNext.id = 'tut-next'; btnNext.type = 'button';
    var btnEnd = el('button', 'btn tut-end', 'Beenden'); btnEnd.id = 'tut-end'; btnEnd.type = 'button';
    row.appendChild(btnBack); row.appendChild(btnNext); row.appendChild(btnEnd);
    card.appendChild(bar); card.appendChild(elStep); card.appendChild(elTitle); card.appendChild(elText); card.appendChild(keys); card.appendChild(row);
    btnBack.addEventListener('click', function (e) { e.stopPropagation(); go(-1); });
    btnNext.addEventListener('click', function (e) { e.stopPropagation(); go(1); });
    btnEnd.addEventListener('click', function (e) { e.stopPropagation(); close(); });
    card.addEventListener('click', function (e) { e.stopPropagation(); });
    card.addEventListener('contextmenu', function (e) { e.preventDefault(); e.stopPropagation(); go(-1); });
    overlay.addEventListener('click', function (e) { if (e.button === 0) go(1); });
    overlay.addEventListener('contextmenu', function (e) { e.preventDefault(); go(-1); });
    document.body.appendChild(overlay);
    document.body.appendChild(hole);
    document.body.appendChild(card);
  }

  function visible(e) {
    if (!e) return false;
    var r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !e.closest('[hidden]');
  }

  function place() {
    if (!active) return;
    var s = STEPS[idx];
    var t = s.sel ? $(s.sel) : null;
    var pad = 6;
    if (t && visible(t)) {
      var r = t.getBoundingClientRect();
      // zu hohe Ziele (ganze Bereiche) nur oben ausschneiden
      var h = Math.min(r.height, window.innerHeight * 0.6);
      hole.style.display = 'block';
      hole.style.left = (r.left - pad) + 'px';
      hole.style.top = (r.top - pad) + 'px';
      hole.style.width = (r.width + pad * 2) + 'px';
      hole.style.height = (h + pad * 2) + 'px';
      overlay.style.background = 'transparent';
      positionCard({ left: r.left, top: r.top, width: r.width, height: h });
    } else {
      hole.style.display = 'none';
      overlay.style.background = 'rgba(13,13,13,.72)';
      positionCard(null);
    }
  }

  function positionCard(r) {
    var narrow = window.innerWidth < 760;
    card.style.left = card.style.top = card.style.bottom = card.style.right = card.style.transform = '';
    if (narrow) return; // per CSS unten angedockt
    var cw = card.offsetWidth, ch = card.offsetHeight, vw = window.innerWidth, vh = window.innerHeight, gap = 16;
    if (!r) { card.style.left = Math.max(12, (vw - cw) / 2) + 'px'; card.style.top = Math.max(12, (vh - ch) / 2) + 'px'; return; }
    var left, top;
    if (r.top + r.height + gap + ch <= vh - 12) { top = r.top + r.height + gap; left = r.left; }          // unterhalb
    else if (r.top - gap - ch >= 12) { top = r.top - gap - ch; left = r.left; }                           // oberhalb
    else if (r.left + r.width + gap + cw <= vw - 12) { left = r.left + r.width + gap; top = Math.max(12, r.top); } // rechts daneben
    else if (r.left - gap - cw >= 12) { left = r.left - gap - cw; top = Math.max(12, r.top); }           // links daneben
    else { left = (vw - cw) / 2; top = vh - ch - 12; }                                                    // unten über dem Ziel
    card.style.left = Math.min(Math.max(12, left), vw - cw - 12) + 'px';
    card.style.top = Math.min(Math.max(12, top), vh - ch - 12) + 'px';
  }

  function show() {
    var s = STEPS[idx];
    if (s.tab) {
      var tabBtn = $('.tab[data-tab="' + s.tab + '"]');
      if (tabBtn && tabBtn.getAttribute('aria-selected') !== 'true') tabBtn.click();
    }
    elStep.textContent = 'Schritt ' + (idx + 1) + ' von ' + STEPS.length;
    elTitle.textContent = s.title;
    while (elText.firstChild) elText.removeChild(elText.firstChild);
    s.text.split('\n\n').forEach(function (para) {
      var p = el('p', null, '');
      para.split('\n').forEach(function (line, i) { if (i) p.appendChild(document.createElement('br')); p.appendChild(document.createTextNode(line)); });
      elText.appendChild(p);
    });
    btnBack.disabled = idx === 0;
    btnNext.textContent = idx === STEPS.length - 1 ? 'Fertig ✓' : 'Weiter →';
    bar.firstChild.style.width = Math.round((idx + 1) / STEPS.length * 100) + '%';
    var t = s.sel ? $(s.sel) : null;
    if (t && visible(t)) t.scrollIntoView({ block: 'center', inline: 'nearest' });
    place();
    clearTimeout(timer);
    timer = setTimeout(place, 120); // nach dem Umschalten von Bereichen und Nachladen nochmals ausrichten
  }

  function go(d) {
    var n = idx + d;
    if (n >= STEPS.length) { close(); return; }
    if (n < 0) return;
    idx = n;
    show();
  }

  function onKey(e) {
    if (!active) return;
    var k = e.key;
    var next = k === ' ' || k === 'Spacebar' || k === 'ArrowDown' || k === 'ArrowRight';
    var back = k === 'ArrowUp' || k === 'ArrowLeft';
    if (!next && !back && k !== 'Escape') {
      if (k === 'Tab') { e.preventDefault(); return; } // Fokus bleibt im Tutorial
      return;
    }
    e.preventDefault(); e.stopPropagation();
    if (e.repeat) return;
    if (k === 'Escape') close(); else if (next) go(1); else go(-1);
  }

  function open() {
    if (active) return;
    if (!overlay) build();
    var cur = $('.tab[aria-selected="true"]');
    restoreTab = cur ? cur.getAttribute('data-tab') : null;
    restoreFocus = document.activeElement;
    active = true;
    idx = 0;
    overlay.style.display = 'block'; card.style.display = 'block';
    document.body.classList.add('tut-on');
    show();
    card.focus({ preventScroll: true });
  }

  function close() {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    overlay.style.display = 'none'; hole.style.display = 'none'; card.style.display = 'none';
    document.body.classList.remove('tut-on');
    if (restoreTab) {
      var b = $('.tab[data-tab="' + restoreTab + '"]');
      if (b && b.getAttribute('aria-selected') !== 'true') b.click();
    }
    window.scrollTo(0, 0);
    if (restoreFocus && restoreFocus.focus) { try { restoreFocus.focus({ preventScroll: true }); } catch (e) { /* egal */ } }
  }

  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  var start = $('#btn-tutorial');
  if (start) start.addEventListener('click', open);

  window.FSGTutorial = { steps: STEPS, open: open, close: close, isOpen: function () { return active; }, index: function () { return idx; } };
})();
