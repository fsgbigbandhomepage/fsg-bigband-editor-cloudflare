(function () {
  'use strict';

  /* ---------- Zustand ---------- */
  var siteUrl = '';
  var mediaUrl = '';
  var siteOrigin = '';
  var content = null;     // aktuelle, bearbeitete Inhalte
  var baseSha = '';
  var pending = {};       // Pfad -> { data: Base64, url: data-URL }  (noch nicht veröffentlichte Dateien)
  var deletes = {};       // Pfad -> true  (beim Veröffentlichen zu löschen)
  var dirty = false;
  var editingId = null;
  var previewReady = false;
  var currentTab = 'events';
  var elements = [];      // Elemente der Vorschau-Seite (aus der Seite gemeldet)
  var elementsPage = '';
  var advKey = null;
  var formImage = null;   // Bild im Termin-Formular: { src, alt }
  var pieceEditId = null;
  var openTrack = null;   // Titel, dessen Bearbeitungsfeld offen ist
  var tlEditId = null;
  var DEFAULT_TIMELINE = {
    start: { year: '1985', title: 'Gründung der FSG-Bigband', text: 'Am Friedrich-Schiller-Gymnasium in Marbach am Neckar entsteht die Bigband.' },
    now: { year: 'Jetzt', title: 'Die FSG-BigBand spielt immer noch', text: 'Wir treten bei Konzerten, an der Schule und auf Reisen auf. Geprobt wird freitags im Musiksaal 503.' },
    more: [
      { id: 'm-2018', year: '2018', title: 'Aufnahmen im SWR-Tonstudio', text: 'Am 8. Februar nehmen wir bei einem Tonstudioworkshop der SWR-Bigband fünf Titel auf.' },
      { id: 'm-2025', year: '2025', title: '40 Jahre FSG-Bigband', text: 'Am 5. April feiern wir das Jubiläum mit einem Konzert in der Stadthalle Marbach.' }
    ]
  };

  var $ = function (id) { return document.getElementById(id); };

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else e.setAttribute(k, v);
      });
    }
    (kids || []).forEach(function (c) {
      if (c == null) return;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  /* ---------- Anfragen ---------- */
  /* Der Editor läuft unter /editor/ (oder ganz oben): Alle Schnittstellen hängen am Ordner der Seite. */
  var BASE = location.pathname.replace(/[^/]*$/, '').replace(/\/$/, '');
  function api(method, url, body) {
    var opts = { method: method, headers: { 'X-Requested-With': 'fsg-editor' }, credentials: 'same-origin' };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(BASE + url, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) {
          var err = new Error(data.error || ('Fehler ' + r.status));
          err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }

  /* ---------- Meldungen ---------- */
  var statusTimer = null;
  function status(msg, kind) {
    var s = $('status');
    s.textContent = msg;
    s.className = 'status' + (kind ? ' ' + kind : '');
    s.hidden = !msg;
    clearTimeout(statusTimer);
    if (msg && kind !== 'err') statusTimer = setTimeout(function () { s.hidden = true; }, 12000);
  }

  function markDirty() {
    dirty = true;
    $('dirty').hidden = false;
    sendPreview();
  }
  function markClean() {
    dirty = false;
    $('dirty').hidden = true;
  }
  window.addEventListener('beforeunload', function (e) {
    if (dirty) { e.preventDefault(); e.returnValue = ''; }
  });

  /* Zweistufiger Löschknopf statt Bestätigungsdialog */
  function tempPassword() {
    var abc = 'abcdefghjkmnpqrstuvwxyz23456789', out = '', lim = 256 - (256 % abc.length), a = new Uint8Array(1);
    while (out.length < 10) { crypto.getRandomValues(a); if (a[0] < lim) out += abc[a[0] % abc.length]; }
    return out;
  }
  function derivePwh(pw, salt, iterations) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(String(pw).normalize('NFKC')), 'PBKDF2', false, ['deriveBits'])
      .then(function (k) { return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt || 'fsg-bigband-voting-v1'), iterations: iterations || 150000 }, k, 256); })
      .then(function (buf) {
        var u = new Uint8Array(buf), s = '';
        for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
        return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      });
  }
  function armed(btn, label, fn, ask) {
    var timer = null;
    btn.addEventListener('click', function () {
      if (btn.classList.contains('armed')) { clearTimeout(timer); btn.classList.remove('armed'); btn.textContent = label; fn(); return; }
      btn.classList.add('armed');
      btn.textContent = ask || 'Wirklich löschen?';
      timer = setTimeout(function () { btn.classList.remove('armed'); btn.textContent = label; }, 4000);
    });
  }

  /* ---------- Vorschau ---------- */
  function previewContent() {
    var c = JSON.parse(JSON.stringify(content));
    c.photos.forEach(function (p) { if (pending[p.src]) p.src = pending[p.src].url; });
    c.events.forEach(function (ev) { if (ev.image && pending[ev.image]) ev.image = pending[ev.image].url; });
    Object.keys(c.overrides).forEach(function (k) { var o = c.overrides[k]; if (o.image && pending[o.image]) o.image = pending[o.image].url; });
    c.groups.forEach(function (g) {
      g.tracks.forEach(function (t) { if (t.type === 'mp3' && pending[t.src]) t.src = pending[t.src].url; });
    });
    c.pieces.forEach(function (p) { ['arrangement', 'recording'].forEach(function (k) { if (p[k] && p[k].audio && pending[p[k].audio]) p[k].audio = pending[p[k].audio].url; }); });
    return c;
  }
  var previewTimer = null;
  function sendPreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(function () {
      var f = $('pv');
      if (!content || !f.contentWindow || !previewReady) return;
      f.contentWindow.postMessage({ type: 'fsg-preview', content: previewContent() }, siteOrigin);
    }, 120);
  }
  function showPage(value) {
    previewReady = false;
    var sep = value.indexOf('#') >= 0 ? value.split('#') : [value, ''];
    $('pv').src = siteUrl + '/' + sep[0] + '?preview=1' + (currentTab === 'advanced' ? '&edit=1' : '') + (sep[1] ? '#' + sep[1] : '');
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== siteOrigin || e.source !== $('pv').contentWindow) return;
    if (!e.data) return;
    if (e.data.type === 'fsg-preview-ready') {
      previewReady = true;
      elements = Array.isArray(e.data.items) ? e.data.items : [];
      elementsPage = e.data.page || '';
      renderAdvanced();
      sendPreview();
    } else if (e.data.type === 'fsg-select' && currentTab === 'advanced') {
      selectElement(String(e.data.key || ''), false);
    }
  });

  var TAB_PAGE = { events: 'veranstaltungen.html', photos: 'ueber-uns.html#fotos', recordings: 'hoeren.html', pieces: 'repertoire.html', timeline: 'ueber-uns.html', notice: 'index.html', votes: 'repertoire.html', surveys: 'repertoire.html', proposals: 'repertoire.html', advanced: 'index.html' };

  /* ---------- Hilfen ---------- */
  function uid(prefix) {
    return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function slug(s) {
    var t = String(s || '').toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return (t || 'datei').slice(0, 40);
  }
  function fileStamp() { return Date.now().toString(36); }
  function fmtDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? m[3] + '.' + m[2] + '.' + m[1] : s;
  }
  function assetUrl(src) {
    if (pending[src]) return pending[src].url;
    if (/^https?:/.test(src)) return src;
    return siteUrl + '/' + src;
  }
  function readAsDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('Datei konnte nicht gelesen werden.')); };
      r.readAsDataURL(blob);
    });
  }
  function b64(dataUrl) { return dataUrl.slice(dataUrl.indexOf(',') + 1); }
  // Datei liegt im Medien-Repo (öffentliches Zweit-Repo für große Dateien) und nicht auf einer fremden Adresse
  function isMedia(src) { return !!mediaUrl && String(src).indexOf(mediaUrl + '/') === 0; }
  function isExternal(src) { return /^https?:/.test(src) && !isMedia(src); }
  function removeFile(src) {
    if (pending[src]) delete pending[src];
    else if (/^(images|audio)\//.test(src) || isMedia(src)) deletes[src] = true;
  }

  /* Foto verkleinern: längste Seite höchstens 1800 Pixel, JPEG */
  function loadBitmap(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(file); });
    }
    return readAsDataUrl(file).then(function (u) {
      return new Promise(function (res, rej) {
        var i = new Image();
        i.onload = function () { res(i); };
        i.onerror = function () { rej(new Error('Das Bild konnte nicht gelesen werden.')); };
        i.src = u;
      });
    });
  }
  function resizeImage(file) {
    return loadBitmap(file).then(function (bmp) {
      var w = bmp.width, hgt = bmp.height, max = 1800;
      var scale = Math.min(1, max / Math.max(w, hgt));
      var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(hgt * scale));
      var cv = document.createElement('canvas');
      cv.width = cw; cv.height = ch;
      var ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(bmp, 0, 0, cw, ch);
      function enc(q) {
        return new Promise(function (res) { cv.toBlob(res, 'image/jpeg', q); });
      }
      return enc(0.85).then(function (blob) {
        if (blob && blob.size > 2.5 * 1024 * 1024) return enc(0.7);
        return blob;
      }).then(function (blob) {
        if (!blob) throw new Error('Das Bild konnte nicht verkleinert werden.');
        return readAsDataUrl(blob).then(function (url) { return { url: url, w: cw, h: ch }; });
      });
    });
  }

  /* ---------- Termine ---------- */
  function sortedEvents() {
    return content.events.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function renderEvents() {
    var list = $('event-list');
    clear(list);
    var t = todayIso();
    if (!content.events.length) list.appendChild(h('li', { class: 'hint', text: 'Noch keine Termine.' }));
    sortedEvents().forEach(function (ev) {
      var when = fmtDate(ev.date) + (ev.time ? ', ' + ev.time + (ev.endTime ? ' bis ' + ev.endTime : '') + ' Uhr' : '');
      var edit = h('button', { class: 'btn small', type: 'button', text: 'Bearbeiten' });
      edit.addEventListener('click', function () { startEvent(ev); });
      var del = h('button', { class: 'btn small danger', type: 'button', text: 'Löschen' });
      armed(del, 'Löschen', function () {
        if (ev.image) removeFile(ev.image);
        content.events = content.events.filter(function (e) { return e.id !== ev.id; });
        if (editingId === ev.id) resetEventForm();
        renderEvents(); markDirty();
      });
      list.appendChild(h('li', { class: 'item' + (ev.date < t ? ' past' : '') }, [
        ev.image ? h('img', { class: 'thumb', src: assetUrl(ev.image), alt: '' }) : null,
        h('div', { class: 'info' }, [h('b', { text: ev.title }), h('span', { text: when + (ev.place ? ', ' + ev.place : '') + ' (' + (ev.category || 'Termin') + ')' })]),
        h('div', { class: 'btns' }, [edit, del])
      ]));
    });
  }
  function showFormImage() {
    var has = !!formImage;
    $('ev-img-prev').hidden = !has;
    if (has) $('ev-img-prev').src = assetUrl(formImage.src);
    $('ev-img-remove').hidden = !has;
    $('ev-img-alt').hidden = $('ev-img-alt-label').hidden = !has;
    $('ev-img-alt').value = has ? (formImage.alt || '') : '';
    $('ev-img-label').textContent = has ? 'Anderes Bild auswählen' : 'Bild auswählen';
  }
  $('ev-img-alt').addEventListener('input', function () { if (formImage) formImage.alt = $('ev-img-alt').value; });
  $('ev-img-remove').addEventListener('click', function () { formImage = null; showFormImage(); });
  $('ev-image').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { status(file.name + ' ist kein JPEG, PNG oder WebP.', 'err'); return; }
    status('Bild wird verkleinert …', 'info');
    resizeImage(file).then(function (r) {
      var path = 'images/' + fileStamp() + '-' + slug(file.name) + '.jpg';
      pending[path] = { data: b64(r.url), url: r.url };
      formImage = { src: path, alt: formImage ? formImage.alt : '' };
      showFormImage();
      status('Bild ausgewählt. Mit „Termin übernehmen“ wird es dem Termin zugeordnet.', 'info');
    }).catch(function (err) { status(err.message, 'err'); });
  });

  function resetEventForm() {
    editingId = null;
    formImage = null;
    showFormImage();
    $('event-form').reset();
    $('event-form-title').textContent = 'Neuer Termin';
    $('ev-save').textContent = 'Termin übernehmen';
    $('ev-cancel').hidden = true;
  }
  function startEvent(ev) {
    editingId = ev.id;
    $('ev-date').value = ev.date;
    $('ev-time').value = ev.time || '';
    $('ev-end').value = ev.endTime || '';
    $('ev-title').value = ev.title;
    $('ev-category').value = ev.category || 'Konzert';
    $('ev-place').value = ev.place || '';
    $('ev-text').value = ev.text || '';
    formImage = ev.image ? { src: ev.image, alt: ev.imageAlt || '' } : null;
    showFormImage();
    $('event-form-title').textContent = 'Termin bearbeiten';
    $('ev-save').textContent = 'Änderung übernehmen';
    $('ev-cancel').hidden = false;
    $('ev-title').focus();
  }
  $('event-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var ev = {
      id: editingId || uid('ev'),
      date: $('ev-date').value,
      time: $('ev-time').value,
      endTime: $('ev-end').value,
      category: $('ev-category').value,
      title: $('ev-title').value.trim(),
      place: $('ev-place').value.trim(),
      text: $('ev-text').value.trim()
    };
    if (!ev.date || !ev.title) { status('Datum und Titel fehlen.', 'err'); return; }
    if (formImage) { ev.image = formImage.src; ev.imageAlt = (formImage.alt || '').trim(); }
    var i = content.events.findIndex(function (x) { return x.id === ev.id; });
    if (i >= 0) {
      var old = content.events[i].image;
      if (old && old !== ev.image) removeFile(old);
      content.events[i] = ev;
    } else content.events.push(ev);
    resetEventForm();
    renderEvents();
    markDirty();
    status('Termin übernommen. Er ist erst nach „Veröffentlichen“ auf der Seite.', 'info');
  });
  $('ev-cancel').addEventListener('click', resetEventForm);

  /* ---------- Fotos ---------- */
  function move(arr, i, d) {
    var j = i + d;
    if (j < 0 || j >= arr.length) return false;
    var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    return true;
  }
  function milestoneOptions() {
    var tl = content.timeline;
    var opts = [h('option', { value: '', text: 'Keinem (allgemeine Galerie)' }), h('option', { value: 'start', text: 'Gründung: ' + tl.start.title })];
    tl.more.slice().sort(msSort).forEach(function (m) { opts.push(h('option', { value: m.id, text: m.year + ': ' + m.title })); });
    opts.push(h('option', { value: 'now', text: (tl.now.year || 'Jetzt') + ': ' + tl.now.title }));
    return opts;
  }
  function milestoneExists(id) {
    return id === 'start' || id === 'now' || content.timeline.more.some(function (m) { return m.id === id; });
  }

  function renderPhotos() {
    var ul = $('photo-list');
    clear(ul);
    if (!content.photos.length) ul.appendChild(h('li', { class: 'hint', text: 'Noch keine Fotos.' }));
    content.photos.forEach(function (p, i) {
      // Vorschau im Format der Seite: gleiche Breite (in % der Reihe), echtes Seitenverhältnis, Bildunterschrift im Kasten
      var pvImg = h('img', { src: assetUrl(p.src), alt: p.alt || '' });
      if (p.w && p.h) pvImg.style.aspectRatio = p.w + ' / ' + p.h;
      var pvCap = h('figcaption', { text: p.caption || '' });
      var pvFig = h('figure', { class: 'ph-fig' }, [pvImg, pvCap]);
      var pvNote = h('p', { class: 'ph-note' });
      function syncPv() {
        pvFig.style.setProperty('--w', (p.size || 33) + '%');
        pvCap.hidden = !p.caption;
        pvCap.textContent = p.caption || '';
        pvNote.textContent = (p.size || 33) >= 100 ? 'So breit erscheint das Foto: ganze Breite.' : 'So breit erscheint das Foto in einer Reihe (' + (p.size || 33) + ' %).';
      }
      syncPv();
      var alt = h('input', { id: 'ph-alt-' + i, maxlength: '200', value: p.alt || '' });
      alt.addEventListener('input', function () { p.alt = alt.value; pvImg.alt = p.alt; markDirty(); });
      var cap = h('input', { id: 'ph-cap-' + i, maxlength: '200', value: p.caption || '' });
      cap.addEventListener('input', function () { p.caption = cap.value; syncPv(); markDirty(); });
      var up = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Foto nach vorn', text: '←' });
      up.addEventListener('click', function () { if (move(content.photos, i, -1)) { renderPhotos(); markDirty(); } });
      var down = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Foto nach hinten', text: '→' });
      down.addEventListener('click', function () { if (move(content.photos, i, 1)) { renderPhotos(); markDirty(); } });
      var size = h('input', { id: 'ph-size-' + i, type: 'range', min: '20', max: '100', step: '1', value: String(p.size || 33) });
      var sizeNum = h('input', { class: 'ph-num', type: 'number', min: '20', max: '100', step: '1', inputmode: 'numeric', value: String(p.size || 33), 'aria-label': 'Größe in Prozent' });
      var sizeOut = h('span', { class: 'ph-pct', text: '%' });
      size.addEventListener('input', function () { p.size = parseInt(size.value, 10); sizeNum.value = String(p.size); syncPv(); markDirty(); });
      // Eintippen: Zwischenstände (z. B. "4" auf dem Weg zu "45") nicht übernehmen, erst gültige Werte 20-100
      sizeNum.addEventListener('input', function () {
        var v = parseInt(sizeNum.value, 10);
        if (isNaN(v) || v < 20 || v > 100) return;
        p.size = v; size.value = String(v); syncPv(); markDirty();
      });
      sizeNum.addEventListener('change', function () {
        var v = parseInt(sizeNum.value, 10);
        if (isNaN(v)) v = p.size || 33;
        v = Math.max(20, Math.min(100, v));
        p.size = v; size.value = String(v); sizeNum.value = String(v); syncPv(); markDirty();
      });
      var msSel = h('select', { id: 'ph-ms-' + i }, milestoneOptions());
      msSel.value = p.milestone && milestoneExists(p.milestone) ? p.milestone : '';
      var showMs = h('button', { class: 'btn small', type: 'button', text: 'Beim Meilenstein in der Vorschau zeigen' });
      showMs.hidden = !msSel.value;
      showMs.addEventListener('click', function () {
        var f = $('pv'); if (f && f.contentWindow) f.contentWindow.postMessage({ type: 'fsg-show-ms', id: p.milestone }, siteOrigin);
      });
      msSel.addEventListener('change', function () {
        if (msSel.value) p.milestone = msSel.value; else delete p.milestone;
        showMs.hidden = !msSel.value;
        markDirty();
      });
      var del = h('button', { class: 'btn small danger', type: 'button', text: 'Löschen' });
      armed(del, 'Löschen', function () {
        removeFile(p.src);
        content.photos.splice(i, 1);
        renderPhotos(); markDirty();
      });
      ul.appendChild(h('li', { class: 'photo' }, [
        h('div', { class: 'ph-prev' }, [pvFig]), pvNote,
        pending[p.src] ? h('span', { class: 'new', text: 'Neu, noch nicht veröffentlicht' }) : null,
        h('label', { for: 'ph-alt-' + i, text: 'Beschreibung des Bildes' }), alt,
        h('label', { for: 'ph-cap-' + i, text: 'Bildunterschrift (leer lassen: kein Kasten unter dem Bild)' }), cap,
        h('label', { for: 'ph-size-' + i, text: 'Größe auf der Seite (33 % = drei Fotos pro Reihe, 100 % = ganze Breite)' }),
        h('div', { class: 'ph-size' }, [size, sizeNum, sizeOut]),
        h('label', { for: 'ph-ms-' + i, text: 'Zu einem Meilenstein zuordnen (das Foto erscheint dann dort auch)' }), msSel,
        h('div', { class: 'btns' }, [showMs, up, down, del])
      ]));
    });
  }
  $('photo-input').addEventListener('change', function (e) {
    var files = Array.prototype.slice.call(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    status('Fotos werden verkleinert …', 'info');
    var chain = Promise.resolve();
    var added = 0;
    files.forEach(function (file) {
      chain = chain.then(function () {
        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(file.name + ' ist kein JPEG, PNG oder WebP.');
        return resizeImage(file).then(function (r) {
          var path = 'images/' + fileStamp() + '-' + slug(file.name) + '.jpg';
          pending[path] = { data: b64(r.url), url: r.url };
          content.photos.unshift({ src: path, alt: '', caption: '', w: r.w, h: r.h });
          added += 1;
        });
      });
    });
    chain.then(function () {
      renderPhotos(); markDirty();
      status(added + ' Foto(s) hinzugefügt. Bitte Bildbeschreibungen ergänzen und dann veröffentlichen.', 'info');
    }).catch(function (err) {
      renderPhotos();
      if (added) markDirty();
      status(err.message, 'err');
    });
  });

  /* ---------- Aufnahmen ---------- */
  function youtubeId(s) {
    s = String(s || '').trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    var m = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/.exec(s);
    return m ? m[1] : '';
  }
  /* ---------- YouTube-Upload: aus MP3 + Bild ein Video machen und hochladen ---------- */
  var ytCfg = { configured: false, canConnect: false };
  function ytTitle(title, arranger) {
    var t = String(title || '').trim(), a = String(arranger || '').trim();
    return (a ? t + ' arr. ' + a : t).replace(/[<>]/g, '').slice(0, 100); // YouTube: höchstens 100 Zeichen, kein < oder >
  }
  function arrangerFor(title) { // Arrangeur aus dem Repertoire, wenn der Titel dort vorkommt
    var k = String(title || '').trim().toLowerCase();
    var p = k && content.pieces.filter(function (x) { return x.title.toLowerCase() === k; })[0];
    return p && p.arranger ? p.arranger : '';
  }
  /* Bild + MP3 → WebM-Video (Standbild mit Ton). Läuft in der Länge des Stücks im Browser ab. */
  function makeVideo(mp3, img, onProgress, ctl) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream || !window.createImageBitmap) {
      return Promise.reject(new Error('Dieser Browser kann kein Video erzeugen. Bitte Chrome, Edge oder Firefox am Computer verwenden.'));
    }
    var ac = new AC(); // bewusst sofort im Klick, damit der Browser den Ton erlaubt
    return Promise.all([mp3.arrayBuffer(), createImageBitmap(img)]).then(function (r) {
      return ac.decodeAudioData(r[0]).then(function (buf) { return { buf: buf, bmp: r[1] }; });
    }).then(function (r) {
      var buf = r.buf, bmp = r.bmp, W = 1280, H = 720;
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var cx = cv.getContext('2d');
      function draw() {
        cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
        var sc = Math.min(W / bmp.width, H / bmp.height), w = bmp.width * sc, hh = bmp.height * sc;
        cx.drawImage(bmp, (W - w) / 2, (H - hh) / 2, w, hh);
      }
      draw();
      var dest = ac.createMediaStreamDestination(), src = ac.createBufferSource();
      src.buffer = buf; src.connect(dest);
      var stream = new MediaStream(cv.captureStream(2).getVideoTracks().concat(dest.stream.getAudioTracks()));
      var mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].filter(function (t) { return MediaRecorder.isTypeSupported(t); })[0];
      if (!mime) throw new Error('Dieser Browser kann keine Videos aufnehmen. Bitte Chrome, Edge oder Firefox verwenden.');
      var rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 500000, audioBitsPerSecond: 160000 });
      return new Promise(function (resolve, reject) {
        var chunks = [], redraw = null, tick = null, t0 = 0;
        function cleanup() { clearInterval(redraw); clearInterval(tick); try { ac.close(); } catch (e) { /* egal */ } }
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = function () { cleanup(); if (ctl.cancelled) reject(new Error('Abgebrochen.')); else resolve(new Blob(chunks, { type: mime.split(';')[0] })); };
        rec.onerror = function () { cleanup(); reject(new Error('Die Aufnahme des Videos ist fehlgeschlagen.')); };
        src.onended = function () { setTimeout(function () { if (rec.state !== 'inactive') rec.stop(); }, 600); };
        ctl.stop = function () { ctl.cancelled = true; try { src.stop(); } catch (e) { /* egal */ } if (rec.state !== 'inactive') rec.stop(); else { cleanup(); reject(new Error('Abgebrochen.')); } };
        ac.resume().then(function () {
          t0 = ac.currentTime;
          rec.start(1000);
          src.start();
          redraw = setInterval(draw, 500); // immer wieder zeichnen, damit der Browser Bilder liefert
          tick = setInterval(function () { onProgress(Math.min(1, (ac.currentTime - t0) / buf.duration), buf.duration); }, 500);
        }).catch(reject);
      });
    });
  }
  function ytError(status, body) {
    var e = body && body.error, reason = e && e.errors && e.errors[0] && e.errors[0].reason, msg = e && e.message ? String(e.message) : '';
    if (reason === 'quotaExceeded' || reason === 'uploadLimitExceeded' || reason === 'rateLimitExceeded') return new Error('YouTube nimmt heute keine weiteren Uploads an (Tageslimit erreicht). Bitte morgen noch einmal versuchen.');
    if (reason === 'youtubeSignupRequired' || reason === 'channelNotFound') return new Error('Zu dem verbundenen Google-Konto gibt es keinen YouTube-Kanal. Bitte zuerst bei YouTube einen Kanal anlegen.');
    if (status === 401) return new Error('YouTube hat den Zugang abgelehnt. Bitte noch einmal versuchen oder YouTube neu verbinden.');
    if (status === 403) return new Error('YouTube erlaubt den Upload nicht' + (msg ? ' (' + msg.slice(0, 120) + ')' : '') + '.');
    return new Error('YouTube meldet einen Fehler (' + status + ')' + (msg ? ': ' + msg.slice(0, 120) : '') + '.');
  }
  function ytUpload(blob, title, privacy, token, onProgress) {
    var type = blob.type || 'video/webm';
    var meta = { snippet: { title: title, description: 'FSG-BigBand, Friedrich-Schiller-Gymnasium Marbach am Neckar', categoryId: '10' }, status: { privacyStatus: privacy, selfDeclaredMadeForKids: false } };
    return fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(blob.size), 'X-Upload-Content-Type': type },
      body: JSON.stringify(meta)
    }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) { throw ytError(r.status, d); });
      var loc = r.headers.get('Location');
      if (!loc) throw new Error('YouTube hat keine Adresse für den Upload geliefert.');
      return loc;
    }).then(function (loc) {
      return new Promise(function (resolve, reject) {
        var x = new XMLHttpRequest();
        x.open('PUT', loc);
        x.setRequestHeader('Content-Type', type);
        x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
        x.onload = function () {
          var d = {}; try { d = JSON.parse(x.responseText); } catch (e) { /* leer */ }
          if (x.status >= 200 && x.status < 300 && d.id) resolve(d.id); else reject(ytError(x.status, d));
        };
        x.onerror = function () { reject(new Error('Der Upload zu YouTube wurde unterbrochen. Bitte Internetverbindung prüfen und noch einmal versuchen.')); };
        x.send(blob);
      });
    });
  }
  /* Hinweis, wenn YouTube noch nicht verbunden ist: true = Dialog zeigt nur den Hinweis */
  function ytSetupNotice(box, cancel, back) {
    if (ytCfg.configured) return false;
    box.appendChild(h('p', { text: ytCfg.canConnect
      ? 'Der YouTube-Upload ist noch nicht mit einem Kanal verbunden. Das musst du nur einmal machen: Klicke auf „Mit YouTube verbinden“, melde dich mit dem Google-Konto des Kanals an und erlaube den Zugriff. Hast du bei Render kein Daten-Repo für die Verbindung eingetragen (YOUTUBE_TOKEN_REPO), zeigt dir die Seite danach einen Schlüssel, den du dort als YOUTUBE_REFRESH_TOKEN einträgst.'
      : 'Der YouTube-Upload ist noch nicht eingerichtet. Bei Render fehlen im Editor-Dienst die Einstellungen GOOGLE_CLIENT_ID und GOOGLE_CLIENT_SECRET (aus einem Google-Cloud-Projekt mit aktivierter „YouTube Data API v3“). Danach erscheint hier „Mit YouTube verbinden“.' }));
    box.appendChild(h('div', { class: 'actions' }, [
      ytCfg.canConnect ? h('a', { class: 'btn primary', id: 'yt-connect', href: BASE + '/api/youtube/connect', target: '_blank', rel: 'noopener', text: 'Mit YouTube verbinden' }) : null,
      cancel
    ]));
    document.body.appendChild(back);
    return true;
  }
  /* Sichtbarkeit eines schon hochgeladenen Videos lesen und ändern (nur Videos des verbundenen Kanals) */
  function ytApi(method, path, token, body) {
    return fetch('https://www.googleapis.com/youtube/v3/' + path, {
      method: method,
      headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json; charset=UTF-8' } : {}),
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok) return d;
        var e = d && d.error, reason = e && e.errors && e.errors[0] && e.errors[0].reason;
        if (reason === 'insufficientPermissions' || (e && /insufficient authentication scopes/i.test(e.message || ''))) {
          var x = new Error('Die gespeicherte YouTube-Verbindung erlaubt nur das Hochladen. Bitte einmal neu verbinden (Knopf unten), dann geht das Ändern der Sichtbarkeit.'); x.reconnect = true; throw x;
        }
        if (reason === 'quotaExceeded') throw new Error('YouTube nimmt heute keine Änderungen mehr an (Tageslimit erreicht). Bitte morgen noch einmal versuchen.');
        throw ytError(r.status, d);
      });
    });
  }
  var PRIV_NAME = { unlisted: 'Nicht gelistet (nur mit Link sichtbar)', public: 'Öffentlich (bei YouTube und Google auffindbar)', private: 'Privat (nur du, auf der Seite nicht abspielbar)' };
  function openVisibilityDialog(videoId) {
    var back = h('div', { class: 'yt-back' });
    var box = h('div', { class: 'yt-box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'yv-h' });
    back.appendChild(box);
    var prevFocus = document.activeElement;
    function close() { document.removeEventListener('keydown', onKey, true); if (back.parentNode) back.parentNode.removeChild(back); if (prevFocus && prevFocus.focus) prevFocus.focus(); }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });
    var cancel = h('button', { class: 'btn', type: 'button', text: 'Schließen' });
    cancel.addEventListener('click', close);
    box.appendChild(h('h3', { id: 'yv-h', text: 'Sichtbarkeit bei YouTube' }));
    if (ytSetupNotice(box, cancel, back)) return;
    if (!videoId) {
      box.appendChild(h('p', { text: 'Hier ist noch kein YouTube-Link eingetragen.' }));
      box.appendChild(h('div', { class: 'actions' }, [cancel]));
      document.body.appendChild(back);
      return;
    }
    var info = h('p', { id: 'yv-info', 'aria-live': 'polite', text: 'Aktuelle Sichtbarkeit wird geladen …' });
    var rUn = h('input', { type: 'radio', name: 'yv-p', id: 'yv-unlisted', value: 'unlisted' });
    var rPub = h('input', { type: 'radio', name: 'yv-p', id: 'yv-public', value: 'public' });
    var radios = h('fieldset', null, [h('legend', { text: 'Sichtbarkeit' }),
      h('label', { class: 'check', for: 'yv-unlisted' }, [rUn, document.createTextNode(' Nicht gelistet (nur mit Link sichtbar)')]),
      h('label', { class: 'check', for: 'yv-public' }, [rPub, document.createTextNode(' Öffentlich (bei YouTube und Google auffindbar)')])]);
    radios.hidden = true;
    var save = h('button', { class: 'btn primary', type: 'button', id: 'yv-save', text: 'Speichern', disabled: 'disabled' });
    var reconnect = h('a', { class: 'btn', id: 'yv-reconnect', href: BASE + '/api/youtube/connect', target: '_blank', rel: 'noopener', text: 'YouTube neu verbinden', hidden: 'hidden' });
    var msg = h('p', { class: 'yt-msg', role: 'status', 'aria-live': 'polite' });
    function say(t, err) { msg.textContent = t; msg.className = 'yt-msg' + (err ? ' err' : ''); }
    var token = null, current = null, snippetStatus = null;
    function fail(e) { info.textContent = ''; say(e.message, true); if (e.reconnect) reconnect.hidden = false; }
    api('POST', '/api/youtube/token', {}).then(function (t) {
      token = t.accessToken;
      return ytApi('GET', 'videos?part=status&id=' + encodeURIComponent(videoId), token);
    }).then(function (d) {
      var v = d.items && d.items[0];
      if (!v) throw new Error('Dieses Video gehört nicht zum verbundenen YouTube-Kanal (oder es existiert nicht mehr). Die Sichtbarkeit kann nur dort geändert werden, wo das Video hochgeladen wurde.');
      snippetStatus = v.status; current = v.status.privacyStatus;
      info.textContent = 'Aktuell: ' + (PRIV_NAME[current] || current) + '.';
      rUn.checked = current === 'unlisted'; rPub.checked = current === 'public';
      radios.hidden = false; save.disabled = false;
    }).catch(fail);
    save.addEventListener('click', function () {
      var want = rPub.checked ? 'public' : rUn.checked ? 'unlisted' : '';
      if (!want) { say('Bitte eine Sichtbarkeit auswählen.', true); return; }
      if (want === current) { say('Das Video hat diese Sichtbarkeit schon.', false); return; }
      save.disabled = true; say('Wird geändert …');
      // nur schreibbare Felder zurückschicken, damit nichts anderes überschrieben wird
      var st = { privacyStatus: want };
      ['embeddable', 'license', 'publicStatsViewable', 'selfDeclaredMadeForKids'].forEach(function (k) { if (snippetStatus && snippetStatus[k] != null) st[k] = snippetStatus[k]; });
      ytApi('PUT', 'videos?part=status', token, { id: videoId, status: st }).then(function (d) {
        current = (d.status && d.status.privacyStatus) || want;
        info.textContent = 'Aktuell: ' + (PRIV_NAME[current] || current) + '.';
        say('Gespeichert. Die Sichtbarkeit ist jetzt geändert.', false);
        save.disabled = false;
      }).catch(function (e) { save.disabled = false; fail(e); });
    });
    [info, radios, msg, h('div', { class: 'actions' }, [save, reconnect, cancel])].forEach(function (n) { box.appendChild(n); });
    document.body.appendChild(back);
  }

  /* Fenster: Titel, Quelle (MP3 + Bild oder fertiges Video), nicht gelistet ja/nein → Video-ID über onDone */
  function openYoutubeDialog(o) {
    var back = h('div', { class: 'yt-back' });
    var box = h('div', { class: 'yt-box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'yt-h' });
    back.appendChild(box);
    var prevFocus = document.activeElement;
    var ctl = { cancelled: false, stop: null };
    var busy = false;
    function close() { document.removeEventListener('keydown', onKey, true); if (back.parentNode) back.parentNode.removeChild(back); if (prevFocus && prevFocus.focus) prevFocus.focus(); }
    function onKey(e) { if (e.key === 'Escape' && !busy) { e.stopPropagation(); close(); } }
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', function (e) { if (e.target === back && !busy) close(); });
    var cancel = h('button', { class: 'btn', type: 'button', text: 'Schließen' });
    cancel.addEventListener('click', function () { if (busy && ctl.stop) { ctl.stop(); } else close(); });
    box.appendChild(h('h3', { id: 'yt-h', text: 'Video bei YouTube hochladen' }));

    if (ytSetupNotice(box, cancel, back)) return;

    var tIn = h('input', { id: 'yt-title', maxlength: '100', value: o.title || '' });
    var aIn = h('input', { id: 'yt-arr', maxlength: '100', value: o.arranger || '' });
    var fin = h('p', { class: 'yt-final', id: 'yt-final', 'aria-live': 'polite' });
    function upd() { fin.textContent = 'Titel bei YouTube: ' + (ytTitle(tIn.value, aIn.value) || '(Titel fehlt)'); }
    tIn.addEventListener('input', upd); aIn.addEventListener('input', upd); upd();

    var rMp3 = h('input', { type: 'radio', name: 'yt-src', id: 'yt-src-mp3', value: 'mp3', checked: 'checked' });
    var rVid = h('input', { type: 'radio', name: 'yt-src', id: 'yt-src-vid', value: 'video' });
    var mp3 = h('input', { type: 'file', id: 'yt-mp3', accept: 'audio/mpeg,.mp3' });
    var img = h('input', { type: 'file', id: 'yt-img', accept: 'image/jpeg,image/png,image/webp' });
    var vid = h('input', { type: 'file', id: 'yt-vid', accept: 'video/*' });
    var fsMp3 = h('fieldset', null, [h('legend', { text: 'Video aus MP3 und Bild erstellen' }),
      h('label', { for: 'yt-mp3', text: 'MP3-Datei' }), mp3, h('label', { for: 'yt-img', text: 'Bild (wird als Standbild gezeigt)' }), img,
      h('p', { class: 'hint', text: 'Der Editor erzeugt das Video in der Länge des Stücks. Das Fenster muss dabei offen und sichtbar bleiben.' })]);
    var fsVid = h('fieldset', null, [h('legend', { text: 'Fertige Videodatei hochladen' }), h('label', { for: 'yt-vid', text: 'Videodatei' }), vid]);
    function srcSync() { fsMp3.hidden = !rMp3.checked; fsVid.hidden = rMp3.checked; }
    rMp3.addEventListener('change', srcSync); rVid.addEventListener('change', srcSync); srcSync();
    var unl = h('input', { type: 'checkbox', id: 'yt-unlisted', checked: 'checked' });
    var unlHint = h('p', { class: 'hint' });
    function unlSync() { unlHint.textContent = unl.checked ? 'Das Video ist nur für Personen sichtbar, die den Link kennen (z. B. über deine Seite).' : 'Ohne Haken ist das Video öffentlich und bei YouTube und Google auffindbar.'; }
    unl.addEventListener('change', unlSync); unlSync();
    var prog = h('progress', { max: '1', value: '0', hidden: 'hidden' });
    var msg = h('p', { class: 'yt-msg', role: 'status', 'aria-live': 'polite' });
    var go = h('button', { class: 'btn primary', type: 'button', id: 'yt-go', text: 'Erstellen und hochladen' });
    function say(t, err) { msg.textContent = t; msg.className = 'yt-msg' + (err ? ' err' : ''); }
    function lock(on) { busy = on; [tIn, aIn, rMp3, rVid, mp3, img, vid, unl, go].forEach(function (e) { e.disabled = on; }); cancel.textContent = on ? 'Abbrechen' : 'Schließen'; }

    go.addEventListener('click', function () {
      var title = ytTitle(tIn.value, aIn.value);
      if (!tIn.value.trim()) { say('Bitte einen Titel eingeben.', true); tIn.focus(); return; }
      var useMp3 = rMp3.checked, f1 = mp3.files && mp3.files[0], f2 = img.files && img.files[0], f3 = vid.files && vid.files[0];
      if (useMp3) {
        if (!f1) { say('Bitte eine MP3-Datei auswählen.', true); mp3.focus(); return; }
        if (!/\.mp3$/i.test(f1.name)) { say('Es sind nur MP3-Dateien erlaubt.', true); return; }
        if (!f2) { say('Bitte ein Bild auswählen.', true); img.focus(); return; }
      } else if (!f3) { say('Bitte eine Videodatei auswählen.', true); vid.focus(); return; }
      var privacy = unl.checked ? 'unlisted' : 'public';
      ctl.cancelled = false; lock(true); prog.hidden = false; prog.value = 0;
      var blobP;
      if (useMp3) {
        say('Schritt 1 von 3: Das Video wird erstellt (so lange wie das Stück) …');
        blobP = makeVideo(f1, f2, function (p, dur) { prog.value = p; say('Schritt 1 von 3: Das Video wird erstellt … ' + Math.round(p * 100) + ' % (Länge ' + Math.round(dur) + ' s). Bitte dieses Fenster offen lassen.'); }, ctl);
      } else blobP = Promise.resolve(f3);
      blobP.then(function (blob) {
        say('Schritt 2 von 3: Verbindung zu YouTube …'); prog.value = 0;
        return api('POST', '/api/youtube/token', {}).then(function (t) {
          say('Schritt 3 von 3: Das Video wird hochgeladen … 0 %');
          return ytUpload(blob, title, privacy, t.accessToken, function (p) { prog.value = p; say('Schritt 3 von 3: Das Video wird hochgeladen … ' + Math.round(p * 100) + ' %'); });
        });
      }).then(function (id) {
        lock(false); close();
        o.onDone(id, privacy);
      }).catch(function (err) {
        lock(false); prog.hidden = true; ctl.stop = null;
        say(err.message === 'Abgebrochen.' ? 'Abgebrochen. Es wurde nichts hochgeladen.' : err.message, true);
      });
    });

    [h('label', { for: 'yt-title', text: 'Titel' }), tIn, h('label', { for: 'yt-arr', text: 'Arrangeur (optional, wird als „arr. …“ angehängt)' }), aIn, fin,
      h('fieldset', null, [h('legend', { text: 'Quelle' }),
        h('label', { class: 'check', for: 'yt-src-mp3' }, [rMp3, document.createTextNode(' MP3 und Bild zu einem Video machen')]),
        h('label', { class: 'check', for: 'yt-src-vid' }, [rVid, document.createTextNode(' Fertige Videodatei hochladen')])]),
      fsMp3, fsVid,
      h('label', { class: 'check', for: 'yt-unlisted' }, [unl, document.createTextNode(' Nicht gelistet')]), unlHint,
      prog, msg, h('div', { class: 'actions' }, [go, cancel])
    ].forEach(function (n) { box.appendChild(n); });
    document.body.appendChild(back);
    tIn.focus();
  }

  function trackLabel(t) {
    if (t.type === 'youtube') return 'YouTube-Video';
    if (pending[t.src]) return 'MP3, neu hochgeladen';
    return isExternal(t.src) ? 'MP3 von externer Adresse' : 'MP3 auf dieser Seite';
  }

  function ytUrl(id) { return 'https://www.youtube.com/watch?v=' + id; }
  function trackKind(t) {
    return t.type === 'youtube' ? 'youtube' : isExternal(t.src) ? 'link' : 'upload';
  }
  /* Bearbeitungsfeld eines Titels: Name, Art und Datei oder Link */
  function trackEditor(g, t) {
    var idp = 'te-' + Math.random().toString(36).slice(2, 7);
    var cur = trackKind(t);
    var name = h('input', { id: idp + '-n', maxlength: '120', value: t.title });
    var kind = h('select', { id: idp + '-k' }, [
      h('option', { value: 'upload', text: 'MP3-Datei auf dieser Seite' }),
      h('option', { value: 'youtube', text: 'YouTube-Video (nicht gelistet)' }),
      h('option', { value: 'link', text: 'MP3 von einer Adresse (https://…)' })
    ]);
    kind.value = cur;
    var curFile = cur === 'upload' ? h('p', { class: 'hint', text: 'Aktuelle Datei: ' + t.src.split('/').pop() + '. Neue Datei wählen, um sie zu ersetzen.' }) : null;
    var fileLabel = h('label', { for: idp + '-f', text: 'MP3-Datei (höchstens 15 MB)' });
    var file = h('input', { id: idp + '-f', type: 'file', accept: 'audio/mpeg,.mp3' });
    var linkLabel = h('label', { for: idp + '-l', text: 'Adresse' });
    var link = h('input', { id: idp + '-l', placeholder: 'https://…' });
    link.value = cur === 'youtube' ? ytUrl(t.youtubeId) : cur === 'link' ? t.src : '';
    function sync() {
      var k = kind.value;
      file.hidden = fileLabel.hidden = k !== 'upload';
      if (curFile) curFile.hidden = k !== 'upload';
      link.hidden = linkLabel.hidden = k === 'upload';
      linkLabel.textContent = k === 'youtube' ? 'YouTube-Link' : 'Adresse der MP3-Datei';
      ytVis.hidden = k !== 'youtube';
    }
    kind.addEventListener('change', sync);
    var ytMake = h('button', { class: 'btn small', type: 'button', id: idp + '-yt', text: 'Video erstellen und bei YouTube hochladen …' });
    ytMake.addEventListener('click', function () {
      openYoutubeDialog({
        title: name.value, arranger: arrangerFor(name.value),
        onDone: function (id) { kind.value = 'youtube'; sync(); link.value = ytUrl(id); save.click(); status('Video hochgeladen und eingetragen. Zum Anzeigen auf der Seite noch „Veröffentlichen“ klicken.', 'info'); }
      });
    });
    var ytVis = h('button', { class: 'btn small', type: 'button', id: idp + '-vis', text: 'Sichtbarkeit bei YouTube …' });
    ytVis.addEventListener('click', function () { openVisibilityDialog(youtubeId(link.value)); });
    sync();
    var save = h('button', { class: 'btn primary small', type: 'button', text: 'Übernehmen' });
    save.addEventListener('click', function () {
      var nm = name.value.trim();
      if (!nm) { status('Bitte einen Namen eingeben.', 'err'); name.focus(); return; }
      var k = kind.value;
      var oldLocal = t.type === 'mp3' && !isExternal(t.src) ? t.src : null;
      function done() { openTrack = null; renderGroups(); markDirty(); }
      if (k === 'youtube') {
        var id = youtubeId(link.value);
        if (!id) { status('Das ist kein gültiger YouTube-Link.', 'err'); link.focus(); return; }
        t.title = nm; t.type = 'youtube'; t.youtubeId = id; delete t.src;
        if (oldLocal) removeFile(oldLocal);
        done();
      } else if (k === 'link') {
        var u = link.value.trim();
        if (!/^https:\/\/\S+$/.test(u)) { status('Die Adresse muss mit https:// beginnen.', 'err'); link.focus(); return; }
        t.title = nm; t.type = 'mp3'; t.src = u; delete t.youtubeId;
        if (oldLocal && oldLocal !== u) removeFile(oldLocal);
        done();
      } else {
        var f = file.files && file.files[0];
        if (!f) {
          if (cur !== 'upload') { status('Bitte eine MP3-Datei auswählen.', 'err'); return; }
          t.title = nm; done(); return;
        }
        if (!/\.mp3$/i.test(f.name)) { status('Es sind nur MP3-Dateien erlaubt.', 'err'); return; }
        if (f.size > 15 * 1024 * 1024) { status('Die Datei ist größer als 15 MB. Lade lange Aufnahmen besser bei YouTube hoch.', 'err'); return; }
        readAsDataUrl(f).then(function (url) {
          var path = 'audio/' + fileStamp() + '-' + slug(f.name) + '.mp3';
          pending[path] = { data: b64(url), url: url };
          if (oldLocal) removeFile(oldLocal);
          t.title = nm; t.type = 'mp3'; t.src = path; delete t.youtubeId;
          done();
        }).catch(function (err) { status(err.message, 'err'); });
      }
    });
    return h('div', { class: 'tedit' }, [
      h('label', { for: idp + '-n', text: 'Name des Titels' }), name,
      h('label', { for: idp + '-k', text: 'Art' }), kind,
      curFile, fileLabel, file, linkLabel, link,
      h('div', { class: 'actions' }, [save, ytMake, ytVis])
    ]);
  }

  function renderGroups() {
    var box = $('group-list');
    clear(box);
    if (!content.groups.length) box.appendChild(h('p', { class: 'hint', text: 'Noch keine Gruppen.' }));
    content.groups.forEach(function (g, gi) {
      var gDel = h('button', { class: 'btn small danger', type: 'button', text: 'Gruppe löschen' });
      armed(gDel, 'Gruppe löschen', function () {
        g.tracks.forEach(function (t) { if (t.type === 'mp3') removeFile(t.src); });
        content.groups.splice(gi, 1);
        renderGroups(); markDirty();
      });
      var gUp = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Gruppe nach oben', text: '↑' });
      gUp.addEventListener('click', function () { if (move(content.groups, gi, -1)) { renderGroups(); markDirty(); } });
      var gDn = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Gruppe nach unten', text: '↓' });
      gDn.addEventListener('click', function () { if (move(content.groups, gi, 1)) { renderGroups(); markDirty(); } });

      var gTitle = h('input', { id: 'g-title-' + gi, maxlength: '100', value: g.title });
      gTitle.addEventListener('input', function () { if (gTitle.value.trim()) { g.title = gTitle.value.trim(); markDirty(); } });
      gTitle.addEventListener('change', function () { if (!gTitle.value.trim()) { gTitle.value = g.title; status('Der Titel der Gruppe darf nicht leer sein.', 'err'); } });
      var gText = h('textarea', { id: 'g-text-' + gi, rows: '2', maxlength: '600' });
      gText.value = g.text || '';
      gText.addEventListener('input', function () { g.text = gText.value.trim(); markDirty(); });
      var wrap = h('div', { class: 'group' }, [
        h('div', { class: 'gedit' }, [
          h('label', { for: 'g-title-' + gi, text: 'Name der Gruppe' }), gTitle,
          h('label', { for: 'g-text-' + gi, text: 'Beschreibung' }), gText
        ]),
        h('div', { class: 'btns' }, [gUp, gDn, gDel])
      ]);

      g.tracks.forEach(function (t, ti) {
        var up = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Titel nach oben', text: '↑' });
        up.addEventListener('click', function () { if (move(g.tracks, ti, -1)) { renderGroups(); markDirty(); } });
        var dn = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Titel nach unten', text: '↓' });
        dn.addEventListener('click', function () { if (move(g.tracks, ti, 1)) { renderGroups(); markDirty(); } });
        var del = h('button', { class: 'btn small danger', type: 'button', text: 'Löschen' });
        armed(del, 'Löschen', function () {
          if (t.type === 'mp3') removeFile(t.src);
          g.tracks.splice(ti, 1);
          renderGroups(); markDirty();
        });
        var editBtn = h('button', { class: 'btn small', type: 'button', text: openTrack === t ? 'Schließen' : 'Bearbeiten' });
        editBtn.addEventListener('click', function () { openTrack = openTrack === t ? null : t; renderGroups(); });
        wrap.appendChild(h('div', { class: 'track' + (openTrack === t ? ' open' : '') }, [
          h('span', { class: 'tt', text: t.title }),
          h('span', { class: 'kind', text: trackLabel(t) }),
          editBtn, up, dn, del
        ]));
        if (openTrack === t) wrap.appendChild(trackEditor(g, t));
      });

      /* Neuen Titel hinzufügen */
      var idp = 'add-' + gi;
      var title = h('input', { id: idp + '-title', maxlength: '120', placeholder: 'Name des Titels' });
      var kind = h('select', { id: idp + '-kind' }, [
        h('option', { value: 'upload', text: 'MP3-Datei hochladen' }),
        h('option', { value: 'youtube', text: 'YouTube-Video (nicht gelistet)' }),
        h('option', { value: 'link', text: 'MP3 von einer Adresse (https://…)' })
      ]);
      var file = h('input', { id: idp + '-file', type: 'file', accept: 'audio/mpeg,.mp3' });
      var link = h('input', { id: idp + '-link', placeholder: 'https://…', hidden: '' });
      var addBtn = h('button', { class: 'btn primary small', type: 'button', text: 'Titel hinzufügen' });
      var fileLabel = h('label', { for: idp + '-file', text: 'Datei (höchstens 15 MB)' });
      var linkLabel = h('label', { for: idp + '-link', text: 'YouTube-Link', hidden: '' });
      kind.addEventListener('change', function () {
        var k = kind.value;
        file.hidden = fileLabel.hidden = k !== 'upload';
        link.hidden = linkLabel.hidden = k === 'upload';
        linkLabel.textContent = k === 'youtube' ? 'YouTube-Link' : 'Adresse der MP3-Datei';
        link.placeholder = k === 'youtube' ? 'https://www.youtube.com/watch?v=…' : 'https://…';
      });
      addBtn.addEventListener('click', function () {
        var name = title.value.trim();
        if (!name) { status('Bitte einen Namen für den Titel eingeben.', 'err'); title.focus(); return; }
        var k = kind.value;
        if (k === 'youtube') {
          var id = youtubeId(link.value);
          if (!id) { status('Das ist kein gültiger YouTube-Link.', 'err'); link.focus(); return; }
          g.tracks.push({ title: name, type: 'youtube', youtubeId: id });
          renderGroups(); markDirty();
        } else if (k === 'link') {
          var u = link.value.trim();
          if (!/^https:\/\/\S+$/.test(u)) { status('Die Adresse muss mit https:// beginnen.', 'err'); link.focus(); return; }
          g.tracks.push({ title: name, type: 'mp3', src: u });
          renderGroups(); markDirty();
        } else {
          var f = file.files && file.files[0];
          if (!f) { status('Bitte eine MP3-Datei auswählen.', 'err'); return; }
          if (!/\.mp3$/i.test(f.name)) { status('Es sind nur MP3-Dateien erlaubt.', 'err'); return; }
          if (f.size > 15 * 1024 * 1024) { status('Die Datei ist größer als 15 MB. Lade das Video oder die lange Aufnahme besser bei YouTube hoch.', 'err'); return; }
          readAsDataUrl(f).then(function (url) {
            var path = 'audio/' + fileStamp() + '-' + slug(f.name) + '.mp3';
            pending[path] = { data: b64(url), url: url };
            g.tracks.push({ title: name, type: 'mp3', src: path });
            renderGroups(); markDirty();
          }).catch(function (err) { status(err.message, 'err'); });
        }
      });
      var addYt = h('button', { class: 'btn small', type: 'button', id: idp + '-yt', text: 'Video erstellen und bei YouTube hochladen …' });
      addYt.addEventListener('click', function () {
        openYoutubeDialog({
          title: title.value, arranger: arrangerFor(title.value),
          onDone: function (id) {
            g.tracks.push({ title: title.value.trim() || 'Neues Video', type: 'youtube', youtubeId: id });
            renderGroups(); markDirty();
            status('Video hochgeladen und eingetragen. Zum Anzeigen auf der Seite noch „Veröffentlichen“ klicken.', 'info');
          }
        });
      });
      wrap.appendChild(h('div', { class: 'addtrack' }, [
        h('h3', { text: 'Titel hinzufügen' }),
        h('label', { for: idp + '-title', text: 'Name' }), title,
        h('label', { for: idp + '-kind', text: 'Art' }), kind,
        fileLabel, file, linkLabel, link,
        h('div', { class: 'actions' }, [addBtn, addYt])
      ]));
      box.appendChild(wrap);
    });
  }
  $('group-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var title = $('gr-title').value.trim();
    if (!title) return;
    var id = slug(title);
    var n = 2, base = id;
    while (content.groups.some(function (g) { return g.id === id; })) { id = base + '-' + n; n += 1; }
    content.groups.push({ id: id, title: title, text: $('gr-text').value.trim(), tracks: [] });
    $('group-form').reset();
    renderGroups(); markDirty();
  });

  /* ---------- Repertoire ---------- */
  function sortedPieces() {
    return content.pieces.slice().sort(function (a, b) { return a.title.localeCompare(b.title, 'de'); });
  }
  function resetPieceForm() {
    pieceEditId = null;
    $('piece-form').reset();
    $('piece-form-title').textContent = 'Neues Stück';
    $('pc-save').textContent = 'Stück übernehmen';
    $('pc-cancel').hidden = true;
    pieceAudio = { arr: null, rec: null };
    syncPieceAudio();
  }
  var pieceAudio = { arr: null, rec: null };
  function syncPieceAudio() {
    [['arr', 'Arrangement'], ['rec', 'Aufnahme']].forEach(function (x) {
      var cur = pieceAudio[x[0]];
      $('pc-' + x[0] + '-cur').hidden = !cur;
      $('pc-' + x[0] + '-rm-l').hidden = !cur;
      $('pc-' + x[0] + '-rm').checked = false;
      if (cur) $('pc-' + x[0] + '-cur').textContent = 'Aktuelle MP3-Datei: ' + cur.split('/').pop() + '. Neue Datei wählen, um sie zu ersetzen.';
    });
  }
  function startPiece(p) {
    pieceEditId = p.id;
    pieceAudio = { arr: p.arrangement && p.arrangement.audio || null, rec: p.recording && p.recording.audio || null };
    syncPieceAudio();
    $('pc-title').value = p.title;
    $('pc-arr').value = p.arranger || '';
    $('pc-arr-yt').value = p.arrangement && p.arrangement.youtubeId ? ytUrl(p.arrangement.youtubeId) : '';
    $('pc-arr-inc').checked = !!(p.arrangement && p.arrangement.incomplete);
    $('pc-rec-yt').value = p.recording && p.recording.youtubeId ? ytUrl(p.recording.youtubeId) : '';
    $('pc-rec-inc').checked = !!(p.recording && p.recording.incomplete);
    $('piece-form-title').textContent = 'Stück bearbeiten';
    $('pc-save').textContent = 'Änderung übernehmen';
    $('pc-cancel').hidden = false;
    $('pc-title').focus();
  }
  function renderPieces() {
    var list = $('piece-list');
    clear(list);
    $('pc-count').textContent = content.pieces.length ? '(' + content.pieces.length + ')' : '';
    $('pc-seed').hidden = content.pieces.length > 0 || !seedTitles().length;
    if (!content.pieces.length) list.appendChild(h('li', { class: 'hint', text: 'Noch keine Stücke.' }));
    sortedPieces().forEach(function (p) {
      var badges = [];
      if (p.arrangement) badges.push('Arrangement' + (p.arrangement.audio ? ' (MP3)' : '') + (p.arrangement.incomplete ? ' (unvollständig)' : ''));
      if (p.recording) badges.push('Aufnahme' + (p.recording.audio ? ' (MP3)' : '') + (p.recording.incomplete ? ' (unvollständig)' : ''));
      var edit = h('button', { class: 'btn small', type: 'button', text: 'Bearbeiten' });
      edit.addEventListener('click', function () { startPiece(p); });
      var del = h('button', { class: 'btn small danger', type: 'button', text: 'Löschen' });
      armed(del, 'Löschen', function () {
        ['arrangement', 'recording'].forEach(function (k) { if (p[k] && p[k].audio) removeFile(p[k].audio); });
        content.pieces = content.pieces.filter(function (x) { return x.id !== p.id; });
        if (pieceEditId === p.id) resetPieceForm();
        renderPieces(); markDirty();
      });
      list.appendChild(h('li', { class: 'item' }, [
        h('div', { class: 'info' }, [
          h('b', { text: p.title }),
          p.arranger ? h('span', { text: 'Arr.: ' + p.arranger }) : null,
          badges.length ? h('div', { class: 'pc-badges' }, badges.map(function (b) { return h('span', { text: b }); })) : null
        ]),
        h('div', { class: 'btns' }, [edit, del])
      ]));
    });
  }
  function pieceVideo(inputId, incId, label) {
    var raw = $(inputId).value.trim();
    if (!raw) return { id: null };
    var id = youtubeId(raw);
    if (!id) return { error: 'Der YouTube-Link ' + label + ' ist ungültig.', focus: inputId };
    return { id: id };
  }
  // MP3 eines Stücks: neue Datei, bisherige behalten oder entfernen
  function pieceMp3(key, label) {
    var old = pieceAudio[key];
    var f = $('pc-' + key + '-mp3').files && $('pc-' + key + '-mp3').files[0];
    if (f) {
      if (!/\.mp3$/i.test(f.name)) return Promise.reject(new Error('Es sind nur MP3-Dateien erlaubt (' + label + ').'));
      if (f.size > 15 * 1024 * 1024) return Promise.reject(new Error('Die MP3-Datei ' + label + ' ist größer als 15 MB. Nimm dafür YouTube.'));
      return readAsDataUrl(f).then(function (url) {
        var path = 'audio/' + fileStamp() + '-' + slug(f.name) + '.mp3';
        pending[path] = { data: b64(url), url: url };
        if (old) removeFile(old);
        return path;
      });
    }
    if (old && $('pc-' + key + '-rm').checked) { removeFile(old); return Promise.resolve(null); }
    return Promise.resolve(old || null);
  }
  $('piece-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var title = $('pc-title').value.trim();
    if (!title) { status('Der Titel fehlt.', 'err'); return; }
    var a = pieceVideo('pc-arr-yt', 'pc-arr-inc', 'des Arrangements');
    var r = pieceVideo('pc-rec-yt', 'pc-rec-inc', 'der Aufnahme');
    var bad = a.error ? a : r.error ? r : null;
    if (bad) { status(bad.error, 'err'); $(bad.focus).focus(); return; }
    Promise.all([pieceMp3('arr', 'des Arrangements'), pieceMp3('rec', 'der Aufnahme')]).then(function (m) {
      function entry(v, mp3, incId) {
        if (!v.id && !mp3) return null;
        var o = { incomplete: $(incId).checked };
        if (v.id) o.youtubeId = v.id;
        if (mp3) o.audio = mp3;
        return o;
      }
      var p = { id: pieceEditId || uid('pc'), title: title, arranger: $('pc-arr').value.trim(), arrangement: entry(a, m[0], 'pc-arr-inc'), recording: entry(r, m[1], 'pc-rec-inc') };
      var i = content.pieces.findIndex(function (x) { return x.id === p.id; });
      if (i >= 0) content.pieces[i] = p; else content.pieces.push(p);
      resetPieceForm(); renderPieces(); markDirty();
      status('Stück übernommen. Es ist erst nach „Veröffentlichen“ auf der Seite.', 'info');
    }).catch(function (err) { status(err.message, 'err'); });
  });
  ['arr', 'rec'].forEach(function (key) {
    $('pc-' + key + '-ytvis').addEventListener('click', function () { openVisibilityDialog(youtubeId($('pc-' + key + '-yt').value)); });
  });
  ['arr', 'rec'].forEach(function (key) {
    $('pc-' + key + '-ytup').addEventListener('click', function () {
      openYoutubeDialog({
        title: $('pc-title').value, arranger: $('pc-arr').value,
        onDone: function (id) {
          $('pc-' + key + '-yt').value = ytUrl(id);
          $('piece-form').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
          setTimeout(function () { status('Video hochgeladen und beim Stück eingetragen. Zum Anzeigen auf der Seite noch „Veröffentlichen“ klicken.', 'info'); }, 300);
        }
      });
    });
  });
  $('pc-cancel').addEventListener('click', resetPieceForm);
  function addTitles(titles) {
    var have = {};
    content.pieces.forEach(function (p) { have[p.title.toLowerCase()] = true; });
    var added = 0;
    titles.forEach(function (t) {
      t = t.trim().slice(0, 120);
      if (!t || have[t.toLowerCase()]) return;
      have[t.toLowerCase()] = true;
      content.pieces.push({ id: uid('pc'), title: t, arranger: '', arrangement: null, recording: null });
      added += 1;
    });
    renderPieces();
    if (added) markDirty();
    return added;
  }
  /* Eine Zeile in Felder teilen: Tabulator (aus Excel kopiert) oder Komma; Felder dürfen in "…" stehen, z. B. "Hello, Dolly" */
  function splitLine(line) {
    if (line.indexOf('\t') >= 0) return line.split('\t').map(function (f) { return f.trim(); });
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (q) { if (ch === '"') { if (line.charAt(i + 1) === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"' && !cur.trim()) { q = true; cur = ''; }
      else if (ch === ',') { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  /* Zeilen "Titel, Arrangeur, YouTube Arrangement, YouTube BigBand" in Stücke umwandeln.
     Titel und Arrangeur sind Pflicht. Mit nur einem Link ist es der des Arrangements. */
  function parsePieceLines(text) {
    var ok = [], skipped = [];
    text.split(/\r?\n/).forEach(function (raw, i) {
      var line = raw.trim();
      if (!line) return;
      var f = splitLine(line), n = i + 1;
      var title = (f[0] || '').slice(0, 120), arranger = (f[1] || '').slice(0, 120);
      if (!title) return skipped.push('Zeile ' + n + ': Titel fehlt');
      if (!arranger) return skipped.push('Zeile ' + n + ' („' + title + '“): Arrangeur fehlt');
      var links = f.slice(2, 4);
      if (f.length > 4 && f.slice(4).some(function (x) { return x; })) return skipped.push('Zeile ' + n + ' („' + title + '“): zu viele Angaben (Titel, Arrangeur, höchstens zwei Links; Titel mit Komma bitte in "…" setzen)');
      var ids = [];
      for (var k = 0; k < links.length; k++) {
        var l = (links[k] || '').trim();
        if (!l) { ids.push(null); continue; }
        var id = youtubeId(l);
        if (!id) return skipped.push('Zeile ' + n + ' („' + title + '“): Link ' + (k + 1) + ' ist kein YouTube-Link');
        ids.push(id);
      }
      ok.push({ title: title, arranger: arranger, arr: ids[0] || null, rec: ids[1] || null });
    });
    return { pieces: ok, skipped: skipped };
  }
  function addPieceLines(text) {
    var res = parsePieceLines(text);
    var have = {};
    content.pieces.forEach(function (p) { have[p.title.toLowerCase()] = true; });
    var added = 0, dup = 0;
    res.pieces.forEach(function (x) {
      var key = x.title.toLowerCase();
      if (have[key]) { dup += 1; return; }
      have[key] = true;
      content.pieces.push({
        id: uid('pc'), title: x.title, arranger: x.arranger,
        arrangement: x.arr ? { incomplete: false, youtubeId: x.arr } : null,
        recording: x.rec ? { incomplete: false, youtubeId: x.rec } : null
      });
      added += 1;
    });
    renderPieces();
    if (added) markDirty();
    return { added: added, dup: dup, skipped: res.skipped };
  }
  $('bulk-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var r = addPieceLines($('bulk-text').value);
    var parts = [];
    parts.push(r.added ? r.added + ' Stück(e) hinzugefügt' : 'Es wurde kein Stück hinzugefügt');
    if (r.dup) parts.push(r.dup + ' schon vorhanden (nicht geändert)');
    if (r.skipped.length) parts.push(r.skipped.length + ' Zeile(n) nicht übernommen: ' + r.skipped.slice(0, 4).join('; ') + (r.skipped.length > 4 ? ' …' : ''));
    // nur die Zeilen behalten, die nicht übernommen wurden, damit man sie korrigieren kann
    var lines = $('bulk-text').value.split(/\r?\n/);
    var keep = [];
    r.skipped.forEach(function (m) { var n = parseInt(/^Zeile (\d+)/.exec(m)[1], 10); if (lines[n - 1] != null) keep.push(lines[n - 1]); });
    $('bulk-text').value = keep.join('\n');
    status(parts.join('. ') + '.', r.skipped.length || !r.added ? 'err' : 'info');
  });
  function seedTitles() {
    var seen = {}, out = [];
    content.groups.forEach(function (g) {
      g.tracks.forEach(function (t) {
        var k = t.title.toLowerCase();
        if (!seen[k]) { seen[k] = true; out.push(t.title); }
      });
    });
    return out;
  }
  $('pc-seed').addEventListener('click', function () {
    var n = addTitles(seedTitles());
    status(n + ' Titel aus den Aufnahmen übernommen. Arrangeure und Videos kannst du bei jedem Stück ergänzen.', 'info');
  });

  /* ---------- Meilensteine ---------- */
  function msSort(a, b) {
    var x = parseInt(a.year, 10), y = parseInt(b.year, 10);
    if (isNaN(x) || isNaN(y)) return String(a.year).localeCompare(String(b.year), 'de');
    return x - y;
  }
  var TL_FIELDS = [['tl-s-year', 'start', 'year'], ['tl-s-title', 'start', 'title'], ['tl-s-text', 'start', 'text'],
    ['tl-n-year', 'now', 'year'], ['tl-n-title', 'now', 'title'], ['tl-n-text', 'now', 'text']];
  TL_FIELDS.forEach(function (f) {
    $(f[0]).addEventListener('input', function () { content.timeline[f[1]][f[2]] = $(f[0]).value; markDirty(); });
  });
  function resetTlForm() {
    tlEditId = null;
    $('tl-form').reset();
    $('tl-form-title').textContent = 'Weiterer Meilenstein';
    $('tl-save').textContent = 'Meilenstein übernehmen';
    $('tl-cancel').hidden = true;
  }
  function renderTimeline() {
    if (!content || !content.timeline) return;
    TL_FIELDS.forEach(function (f) { if (document.activeElement !== $(f[0])) $(f[0]).value = content.timeline[f[1]][f[2]] || ''; });
    var list = $('tl-list');
    clear(list);
    var more = content.timeline.more.slice().sort(msSort);
    $('tl-count').textContent = more.length ? '(' + more.length + ')' : '';
    if (!more.length) list.appendChild(h('li', { class: 'hint', text: 'Noch keine weiteren Meilensteine. Dann erscheint auf der Seite kein „Weitere“-Knopf.' }));
    more.forEach(function (m, si) {
      var arr = content.timeline.more;
      function swap(dir) {
        var other = more[si + dir];
        if (!other || other.year !== m.year) return;
        var a = arr.indexOf(m), b = arr.indexOf(other);
        arr[a] = other; arr[b] = m;
        renderTimeline(); markDirty();
      }
      var canUp = si > 0 && more[si - 1].year === m.year, canDown = si < more.length - 1 && more[si + 1].year === m.year;
      var up = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Nach oben (früher im selben Jahr)', text: '↑' });
      var dn = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Nach unten (später im selben Jahr)', text: '↓' });
      up.disabled = !canUp; dn.disabled = !canDown;
      up.addEventListener('click', function () { swap(-1); });
      dn.addEventListener('click', function () { swap(1); });
      var edit = h('button', { class: 'btn small', type: 'button', text: 'Bearbeiten' });
      edit.addEventListener('click', function () {
        tlEditId = m.id;
        $('tl-year').value = m.year; $('tl-title').value = m.title; $('tl-text').value = m.text || '';
        $('tl-form-title').textContent = 'Meilenstein bearbeiten';
        $('tl-save').textContent = 'Änderung übernehmen';
        $('tl-cancel').hidden = false;
        $('tl-title').focus();
      });
      var del = h('button', { class: 'btn small danger', type: 'button', text: 'Löschen' });
      armed(del, 'Löschen', function () {
        content.timeline.more = content.timeline.more.filter(function (x) { return x.id !== m.id; });
        content.photos.forEach(function (p) { if (p.milestone === m.id) delete p.milestone; });
        if (tlEditId === m.id) resetTlForm();
        renderTimeline(); markDirty();
      });
      list.appendChild(h('li', { class: 'item' }, [
        h('div', { class: 'info' }, [h('b', { text: m.year + ': ' + m.title }), m.text ? h('span', { text: m.text }) : null]),
        h('div', { class: 'btns' }, [up, dn, edit, del])
      ]));
    });
  }
  $('tl-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var m = { id: tlEditId || uid('m'), year: $('tl-year').value.trim(), title: $('tl-title').value.trim(), text: $('tl-text').value.trim() };
    if (!m.year || !m.title) { status('Jahr und Titel fehlen.', 'err'); return; }
    var more = content.timeline.more;
    var i = more.findIndex(function (x) { return x.id === m.id; });
    if (i >= 0) more[i] = m; else more.push(m);
    resetTlForm(); renderTimeline(); markDirty();
    status('Meilenstein übernommen. Er ist erst nach „Veröffentlichen“ auf der Seite.', 'info');
  });
  $('tl-cancel').addEventListener('click', resetTlForm);

  /* ---------- Erweitert: Seiten selbst bearbeiten ---------- */
  function elLabel(it) {
    var name = it.kind === 'tile' ? 'Kachel' : it.kind === 'img' ? 'Bild' : it.btn ? 'Knopf' : it.tag === 'a' ? 'Link' : /^h[1-3]$/.test(it.tag) ? 'Überschrift' : 'Text';
    var o = content && content.overrides[it.key];
    return (o ? '● ' : '') + name + ': ' + it.label.replace(/\s+/g, ' ').slice(0, 60);
  }
  function currentItem() {
    return elements.filter(function (x) { return x.key === advKey; })[0] || null;
  }
  function renderAdvanced() {
    if (!content) return;
    var sel = $('adv-el');
    clear(sel);
    sel.appendChild(h('option', { value: '', text: elements.length ? 'Bitte ein Element wählen …' : 'Die Vorschau lädt noch …' }));
    elements.forEach(function (it) {
      var o = h('option', { value: it.key, text: elLabel(it) });
      if (it.key === advKey) o.selected = true;
      sel.appendChild(o);
    });
    fillAdvForm();
    renderOrphans();
  }
  function fillAdvForm() {
    var it = currentItem();
    $('adv-form').hidden = !it;
    if (!it) return;
    var o = content.overrides[it.key] || {};
    $('adv-title').textContent = elLabel(it).replace(/^● /, '');
    $('adv-text-row').hidden = it.kind !== 'text';
    $('adv-tile-row').hidden = !it.tile;
    if (it.tile) {
      $('adv-tile').value = o.variant || it.variant || 'k1';
      $('adv-bg-prev').hidden = $('adv-bg-remove').hidden = !o.image;
      if (o.image) $('adv-bg-prev').src = assetUrl(o.image);
    }
    $('adv-text').value = typeof o.text === 'string' ? o.text : it.text;
    var isText = it.kind === 'text';
    $('adv-fmt-row').hidden = !isText;
    $('adv-link-row').hidden = !isText || it.href != null;
    $('adv-bold').checked = !!o.bold;
    $('adv-italic').checked = !!o.italic;
    $('adv-underline').checked = !!o.underline;
    $('adv-font').value = o.font || '';
    $('adv-color').value = o.color || '';
    $('adv-link').value = o.link || '';
    $('adv-href-row').hidden = it.href == null;
    $('adv-href').value = o.href || it.href || '';
    $('adv-variant-row').hidden = !it.btn;
    $('adv-variant').value = o.variant || it.variant || 'gold';
    $('adv-size').value = o.size || 100;
    $('adv-size-out').textContent = (o.size || 100) + ' %';
    $('adv-hidden').checked = !!o.hidden;
  }
  function selectElement(key, scroll) {
    advKey = key || null;
    renderAdvanced();
    if (scroll && key && $('pv').contentWindow) $('pv').contentWindow.postMessage({ type: 'fsg-focus', key: key }, siteOrigin);
    if (key) $('adv-form').scrollIntoView({ block: 'nearest' });
  }
  $('adv-el').addEventListener('change', function () { selectElement($('adv-el').value, true); });

  function changeOverride() {
    var it = currentItem();
    if (!it) return;
    var o = {};
    var text = $('adv-text').value.replace(/\r/g, '').trim();
    if (it.kind === 'text' && text && text !== it.text) o.text = text;
    var href = $('adv-href').value.trim();
    if (it.href != null && href && href !== it.href) o.href = href;
    var v = $('adv-variant').value;
    if (it.btn && v && v !== (it.variant || 'gold')) o.variant = v;
    var tv = $('adv-tile').value;
    if (it.tile && tv && tv !== (it.variant || 'k1')) o.variant = tv;
    var prev = content.overrides[it.key];
    if (it.tile && prev && prev.image) o.image = prev.image;
    var size = parseInt($('adv-size').value, 10);
    if (size && size !== 100) o.size = size;
    if ($('adv-hidden').checked) o.hidden = true;
    if (it.kind === 'text') {
      if ($('adv-bold').checked) o.bold = true;
      if ($('adv-italic').checked) o.italic = true;
      if ($('adv-underline').checked) o.underline = true;
      if ($('adv-font').value) o.font = $('adv-font').value;
      if ($('adv-color').value) o.color = $('adv-color').value;
      var lk = $('adv-link').value.trim();
      if (it.href == null && lk) o.link = lk;
    }
    if (Object.keys(o).length) content.overrides[it.key] = o; else delete content.overrides[it.key];
    $('adv-size-out').textContent = (size || 100) + ' %';
    markDirty();
    // Liste neu zeichnen, damit der Punkt bei geänderten Elementen stimmt
    var opt = Array.prototype.filter.call($('adv-el').options, function (x) { return x.value === it.key; })[0];
    if (opt) opt.textContent = elLabel(it);
  }
  ['adv-text', 'adv-href', 'adv-bold', 'adv-italic', 'adv-underline', 'adv-font', 'adv-color', 'adv-link', 'adv-variant', 'adv-tile', 'adv-size', 'adv-hidden'].forEach(function (id) {
    $(id).addEventListener('input', changeOverride);
    $(id).addEventListener('change', changeOverride);
  });
  function setTileImage(path) {
    var it = currentItem();
    if (!it) return;
    var o = content.overrides[it.key] || {};
    if (o.image) removeFile(o.image);
    if (path) o.image = path; else delete o.image;
    if (Object.keys(o).length) content.overrides[it.key] = o; else delete content.overrides[it.key];
    fillAdvForm(); markDirty();
  }
  $('adv-bg').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { status(file.name + ' ist kein JPEG, PNG oder WebP.', 'err'); return; }
    resizeImage(file).then(function (r) {
      var path = 'images/' + fileStamp() + '-kachel-' + slug(file.name) + '.jpg';
      pending[path] = { data: b64(r.url), url: r.url };
      setTileImage(path);
    }).catch(function (err) { status(err.message, 'err'); });
  });
  $('adv-bg-remove').addEventListener('click', function () { setTileImage(null); });
  $('adv-reset').addEventListener('click', function () {
    var it = currentItem();
    if (!it || !content.overrides[it.key]) return;
    if (content.overrides[it.key].image) removeFile(content.overrides[it.key].image);
    delete content.overrides[it.key];
    renderAdvanced(); markDirty();
  });
  function renderOrphans() {
    var known = {};
    elements.forEach(function (it) { known[it.key] = true; });
    var list = $('adv-orphan-list');
    clear(list);
    var orphans = elementsPage ? Object.keys(content.overrides).filter(function (k) {
      return (k.indexOf(elementsPage + ':') === 0 || k.indexOf('g:') === 0) && !known[k];
    }) : [];
    $('adv-orphans').hidden = !orphans.length;
    orphans.forEach(function (k) {
      var del = h('button', { class: 'btn small danger', type: 'button', text: 'Entfernen' });
      del.addEventListener('click', function () { delete content.overrides[k]; renderOrphans(); markDirty(); });
      list.appendChild(h('li', { class: 'item' }, [h('div', { class: 'info' }, [h('b', { text: k.slice(0, 80) })]), h('div', { class: 'btns' }, [del])]));
    });
  }


  /* ---------- Bewertungen ---------- */
  var votesData = null, votesLoading = false, votingUrl = null, armedDel = null;
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
  function fmt(n) { return n == null ? '–' : n.toFixed(1).replace('.', ','); }
  function median(a) { if (!a.length) return null; var q = a.slice().sort(function (x, y) { return x - y; }), m = q.length >> 1; return q.length % 2 ? q[m] : (q[m - 1] + q[m]) / 2; }
  var statMode = 'avg';
  try { if (localStorage.getItem('fsg_stat') === 'median') statMode = 'median'; } catch (e) {}
  function stat(a) { return statMode === 'median' ? median(a) : avg(a); }
  function statName() { return statMode === 'median' ? 'Median' : 'Ø'; }
  function setStat(m) { statMode = m === 'median' ? 'median' : 'avg'; try { localStorage.setItem('fsg_stat', statMode); } catch (e) {} }
  function wakeVoting() { if (votingUrl) { try { new Image().src = votingUrl.replace(/\/$/, '') + '/?wake=' + Date.now(); } catch (e) {} } }
  var vtTries = 0, svTries = 0;
  function loadVotes() {
    votesLoading = true;
    if (!vtTries) wakeVoting();
    var msg = $('vt-msg');
    msg.hidden = false; msg.textContent = 'Lade Bewertungen … (nach Pausen kann das eine halbe Minute dauern)';
    $('vt-body').hidden = true;
    api('GET', '/api/votes').then(function (d) {
      votesData = d; votesLoading = false; vtTries = 0;
      msg.hidden = true; $('vt-body').hidden = false;
      $('vt-code').value = d.bandCode || '';
      syncVotingLink();
      renderVotes();
    }).catch(function (e) {
      votesLoading = false;
      if (vtTries < 12) {
        vtTries++; wakeVoting();
        msg.hidden = false; msg.textContent = 'Die Bewertungsseite startet gerade … (Versuch ' + vtTries + ' von 12)';
        setTimeout(function () { if (!votesData) loadVotes(); }, 5000);
        return;
      }
      vtTries = 0;
      msg.hidden = false; msg.textContent = e.message;
    });
  }
  var openMember = null, inclOv = {};
  function memberDetail(m, d) {
    var box = h('div', { class: 'vt-member-detail', id: 'vt-md-' + m.id });
    var mine = d.votes[m.id] || {};
    var rated = d.pieces.filter(function (p) { return mine[p.id] != null; }).sort(function (a, b) { return mine[b.id] - mine[a.id] || a.title.localeCompare(b.title, 'de'); });
    box.appendChild(h('h4', { text: 'Stücke (von 1 bis 10)' }));
    if (!rated.length) box.appendChild(h('p', { class: 'hint', text: m.name + ' hat noch kein Stück bewertet.' }));
    else box.appendChild(h('ul', { class: 'vt-md-list' }, rated.map(function (p) { return h('li', { text: p.title + ': ' + String(mine[p.id]).replace('.', ',') }); })));
    var rest = d.pieces.length - rated.length;
    if (rated.length && rest > 0) box.appendChild(h('p', { class: 'hint', text: 'Noch nicht bewertet: ' + rest + ' Stück' + (rest === 1 ? '' : 'e') + '.' }));
    var sv = h('div', { class: 'vt-md-surveys' }, [h('p', { class: 'hint', text: 'Umfragen werden geladen …' })]);
    box.appendChild(sv);
    api('GET', '/api/votes/member-answers?id=' + encodeURIComponent(m.id)).then(function (r) {
      clear(sv);
      if (!r.surveys.length) { sv.appendChild(h('p', { class: 'hint', text: 'Keine Antworten in Umfragen mit Namen.' })); return; }
      sv.appendChild(h('h4', { text: 'Umfragen (nur solche, bei denen Namen sichtbar sind)' }));
      r.surveys.forEach(function (x) {
        sv.appendChild(h('b', { text: x.title }));
        sv.appendChild(h('ul', { class: 'vt-md-list' }, x.lines.map(function (l) { return h('li', { text: l }); })));
      });
    }).catch(function (e) { clear(sv); sv.appendChild(h('p', { class: 'hint', text: 'Die Umfragen konnten nicht geladen werden: ' + e.message })); });
    return box;
  }
  function renderVotes() {
    if (!votesData) return;
    var d = votesData, withExp = $('vt-expired').checked;
    $('vt-stat').value = statMode;
    var members = {};
    d.members.forEach(function (m) { members[m.id] = m; });
    var counted = {};
    d.members.forEach(function (m) { if (Object.prototype.hasOwnProperty.call(inclOv, m.id) ? inclOv[m.id] : (withExp || !m.expired)) counted[m.id] = m; });
    var rows = d.pieces.map(function (p) {
      var all = [], by = {}, parts = {};
      Object.keys(counted).forEach(function (id) {
        var v = (d.votes[id] || {})[p.id];
        if (!v) return;
        var m = counted[id];
        all.push(v);
        (by[m.group] = by[m.group] || []).push(v);
        (parts[m.part] = parts[m.part] || []).push(v);
      });
      return { p: p, all: all, by: by, parts: parts, avg: stat(all) };
    });
    var sort = $('vt-sort').value;
    rows.sort(function (a, b) {
      if (sort === 'title') return a.p.title.localeCompare(b.p.title, 'de');
      if (sort === 'count') return b.all.length - a.all.length;
      var x = a.avg == null ? -1 : a.avg, y = b.avg == null ? -1 : b.avg;
      return sort === 'worst' ? (a.avg == null ? 1 : b.avg == null ? -1 : x - y) : y - x;
    });
    var t = $('vt-table'); clear(t);
    var head = h('tr', null, [h('th', { class: 'vt-title', text: 'Stück' }), h('th', { text: statName() }), h('th', { text: 'Anzahl' })]);
    d.groups.forEach(function (g) { head.appendChild(h('th', { text: g === 'Rhythmusgruppe' ? 'Rhythmus' : g })); });
    t.appendChild(h('thead', null, [head]));
    var tb = h('tbody');
    rows.forEach(function (r) {
      var names = Object.keys(r.parts).sort(function (a, b) { return a.localeCompare(b, 'de', { numeric: true }); });
      var detail = h('div', { class: 'vt-detail', hidden: '' }, names.length
        ? names.map(function (n) { return h('div', { text: n + ': ' + fmt(stat(r.parts[n])) + ' (' + r.parts[n].length + ')' }); })
        : [h('div', { text: 'Noch keine Bewertungen.' })]);
      var more = h('button', { type: 'button', class: 'btn tiny', text: 'Stimmen', 'aria-expanded': 'false' });
      var tr = h('tr', null, [h('td', { class: 'vt-title' }, [h('div', { text: r.p.title }), more, detail]), h('td', { class: 'vt-avg', text: fmt(r.avg) }), h('td', { text: String(r.all.length) })]);
      d.groups.forEach(function (g) { tr.appendChild(h('td', { text: r.by[g] ? fmt(stat(r.by[g])) + ' (' + r.by[g].length + ')' : '–' })); });
      tb.appendChild(tr);
      more.addEventListener('click', function () {
        detail.hidden = !detail.hidden;
        more.setAttribute('aria-expanded', String(!detail.hidden));
      });
    });
    t.appendChild(tb);
    if (!rows.length) t.appendChild(h('caption', { text: 'Im Repertoire stehen noch keine Stücke.' }));

    var active = d.members.filter(function (m) { return !m.expired; }).length;
    $('vt-members-info').textContent = d.members.length + ' Mitglieder, davon ' + active + ' aktiv und ' + (d.members.length - active) + ' mit abgelaufenem Abi-Jahr. Gezählt werden ' + Object.keys(counted).length + '.';
    var ul = $('vt-members'); clear(ul);
    d.members.slice().sort(function (a, b) { return a.group.localeCompare(b.group, 'de') || a.part.localeCompare(b.part, 'de', { numeric: true }) || a.name.localeCompare(b.name, 'de'); }).forEach(function (m) {
      var mineV = d.votes[m.id] || {};
      var n = d.pieces.filter(function (p) { return mineV[p.id] != null; }).length;
      var rst = h('button', { type: 'button', class: 'btn small', text: 'Passwort zurücksetzen' });
      armed(rst, 'Passwort zurücksetzen', function () {
        /* Das vorläufige Passwort entsteht hier im Browser und wird umgerechnet (PBKDF2); der Server der Bewertungsseite bekommt nur den Rechenwert.
           Der ältere Server auf Render erzeugt sein Passwort selbst und schickt es mit (r.password). */
        var tmpPw = tempPassword();
        derivePwh(tmpPw).then(function (hh) { return api('POST', '/api/votes/reset', { id: m.id, pwh: hh }); }).then(function (r) {
          var o = $('vt-reset-out'); clear(o); o.hidden = false;
          o.appendChild(h('b', { text: 'Neues vorläufiges Passwort für „' + r.name + '“:' }));
          o.appendChild(h('p', { class: 'vt-pw', text: r.password || tmpPw }));
          o.appendChild(h('p', { class: 'hint', text: 'Gib es der Person weiter. Sie muss beim nächsten Anmelden ein eigenes Passwort festlegen. Dieses Passwort wird nur jetzt angezeigt.' }));
          o.scrollIntoView({ block: 'nearest' });
        }).catch(function (e) { status(e.message, 'err'); });
      }, 'Wirklich zurücksetzen?');
      var del = h('button', { type: 'button', class: 'btn small danger', text: 'Löschen' });
      del.addEventListener('click', function () {
        if (armedDel !== m.id) { armedDel = m.id; renderVotes(); return; }
        armedDel = null;
        api('POST', '/api/votes/member', { id: m.id }).then(function () { return loadVotes(); }).catch(function (e) { status(e.message, 'err'); });
      });
      if (armedDel === m.id) { del.textContent = 'Wirklich löschen?'; del.classList.add('armed'); }
      var zc = h('input', { type: 'checkbox', id: 'vt-inc-' + m.id, 'aria-label': 'Zählt mit: ' + m.name }); zc.checked = !!counted[m.id];
      zc.addEventListener('change', function () { inclOv[m.id] = zc.checked; renderVotes(); var again = $('vt-inc-' + m.id); if (again) again.focus(); });
      var zlabel = h('label', { class: 'check vt-zaehlt', title: 'Zählt in der Auswertung mit' }, [zc, h('span', { text: 'zählt mit' })]);
      var look = h('button', { type: 'button', class: 'btn small', text: openMember === m.id ? 'Bewertungen ausblenden' : 'Bewertungen ansehen', 'aria-expanded': String(openMember === m.id) });
      look.addEventListener('click', function () { openMember = openMember === m.id ? null : m.id; renderVotes(); });
      var li = h('li', { class: 'item' + (m.expired ? ' past' : '') }, [
        h('div', { class: 'info' }, [h('b', { text: m.name }), h('span', { text: m.part + ' · Abi ' + m.abi + (m.expired ? ' (abgelaufen)' : '') + ' · ' + n + ' von ' + d.pieces.length + ' bewertet' })]),
        h('div', { class: 'btns' }, [zlabel, look, rst, del])
      ]);
      if (openMember === m.id) li.appendChild(memberDetail(m, d));
      ul.appendChild(li);
    });
  }
  function syncVotingLink() { if (content) $('vt-linkpub').checked = !!content.votingUrl; }
  $('vt-linkpub').addEventListener('change', function () {
    if (!content || !votingUrl) return;
    if ($('vt-linkpub').checked) content.votingUrl = votingUrl; else delete content.votingUrl;
    markDirty();
  });
  $('vt-reload').addEventListener('click', loadVotes);
  $('vt-code-rand').addEventListener('click', function () { $('vt-code').value = String(Math.floor(Math.random() * 10000)).padStart(4, '0'); });
  armed($('vt-code-save'), $('vt-code-save').textContent, function () {
    api('POST', '/api/votes/code', { code: $('vt-code').value.trim() }).then(function (r) { $('vt-code').value = r.bandCode; status('Bandcode gespeichert: ' + r.bandCode, 'ok'); }).catch(function (e) { status(e.message, 'err'); })
  }, 'Wirklich ändern?');

  $('vt-expired').addEventListener('change', function () {
    if (votesData) votesData.members.forEach(function (m) { if (m.expired) delete inclOv[m.id]; });
    renderVotes();
  });
  $('vt-stat').addEventListener('change', function () { setStat($('vt-stat').value); renderVotes(); });
  $('vt-sort').addEventListener('change', renderVotes);


  /* ---------- Umfragen ---------- */
  /* ---------- Stückvorschläge ---------- */
  var prLoaded = false, prTries = 0, prArmed = null, prList = [];
  function prShowMsg(t) { var m = $('pr-msg'); m.hidden = !t; m.textContent = t || ''; }
  function loadProposals() {
    if (!prTries) wakeVoting();
    prShowMsg('Lade Vorschläge … (nach Pausen kann das eine halbe Minute dauern)');
    $('pr-body').hidden = true;
    api('GET', '/api/votes/proposals').then(function (d) {
      prLoaded = true; prTries = 0; prList = d.proposals || [];
      $('pr-open').checked = !!d.open;
      prShowMsg(''); $('pr-body').hidden = false; renderProposals();
    }).catch(function (e) {
      if (prTries < 12) { prTries++; wakeVoting(); prShowMsg('Die Bewertungsseite startet gerade … (Versuch ' + prTries + ' von 12)'); setTimeout(function () { if (!prLoaded && currentTab === 'proposals') loadProposals(); }, 5000); return; }
      prTries = 0; prShowMsg(e.message);
    });
  }
  $('pr-reload').addEventListener('click', function () { prLoaded = false; loadProposals(); });
  $('pr-open').addEventListener('change', function () {
    var on = $('pr-open').checked;
    if (!window.confirm(on ? 'Stückvorschläge einschalten? Die Musiker sehen dann den Knopf zum Vorschlagen.' : 'Stückvorschläge ausschalten? Die Musiker können dann keine Stücke mehr vorschlagen.')) { $('pr-open').checked = !on; return; }
    api('POST', '/api/votes/proposals-status', { open: on }).then(function () { status(on ? 'Vorschläge sind eingeschaltet.' : 'Vorschläge sind ausgeschaltet.', 'ok'); })
      .catch(function (e) { $('pr-open').checked = !on; status(e.message, 'err'); });
  });
  function prLink(label, url) { return h('a', { href: url, target: '_blank', rel: 'noopener', text: label }); }
  function renderProposals() {
    var ul = $('pr-list'); clear(ul);
    $('pr-count').textContent = prList.length ? prList.length + (prList.length === 1 ? ' Vorschlag' : ' Vorschläge') + ', neueste zuerst.' : 'Noch keine Vorschläge.';
    prList.forEach(function (p) {
      var when = new Date(p.created).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
      var links = [prLink('Kaufseite', p.buyUrl)];
      if (p.pubUrl) links.push(prLink('Verlagsaufnahme' + (p.pubIncomplete ? ' (unvollständig)' : ''), p.pubUrl));
      if (p.altUrl) links.push(prLink('Andere Aufnahme', p.altUrl));
      var linkRow = h('span', { class: 'pr-links' });
      links.forEach(function (a, i) { if (i) linkRow.appendChild(document.createTextNode(' · ')); linkRow.appendChild(a); });
      var info = h('div', { class: 'info' }, [
        h('b', { text: p.title + ' – ' + p.arranger }),
        h('span', { text: 'Level ' + p.level + ' · von ' + p.user + ' (' + p.part + ') · ' + when }),
        linkRow
      ]);
      if (p.message) info.appendChild(h('span', { class: 'pr-msgtext', text: '„' + p.message + '“' }));
      var del = h('button', { type: 'button', class: 'btn small danger' + (prArmed === p.id ? ' armed' : ''), text: prArmed === p.id ? 'Wirklich löschen?' : 'Löschen' });
      del.addEventListener('click', function () {
        if (prArmed !== p.id) { prArmed = p.id; renderProposals(); return; }
        prArmed = null;
        api('POST', '/api/votes/proposal-delete', { id: p.id }).then(function () { prList = prList.filter(function (x) { return x.id !== p.id; }); renderProposals(); }).catch(function (e) { status(e.message, 'err'); });
      });
      ul.appendChild(h('li', { class: 'item' }, [info, h('div', { class: 'btns' }, [del])]));
    });
  }

  var svLoaded = false, svList = [], svEditing = null, svDraft = null, svArmed = null;
  var QTYPE = { single: 'Einzelauswahl', multi: 'Mehrfachauswahl', rating: 'Bewertung 1 bis 10' };
  var STATUS = { draft: 'Entwurf', open: 'Offen', closed: 'Geschlossen' };
  function rid() { return 'x' + Math.random().toString(36).slice(2, 10); }
  function svShowMsg(t) { var m = $('sv-msg'); m.hidden = !t; m.textContent = t || ''; }
  function loadSurveys() {
    if (!svTries) wakeVoting();
    svShowMsg('Lade Umfragen … (nach Pausen kann das eine halbe Minute dauern)');
    $('sv-body').hidden = true;
    api('GET', '/api/votes/surveys').then(function (d) {
      svList = d.surveys; svLoaded = true; svTries = 0; svShowMsg('');
      $('sv-body').hidden = false;
      svShowList();
    }).catch(function (e) {
      if (svTries < 12) { svTries++; wakeVoting(); svShowMsg('Die Bewertungsseite startet gerade … (Versuch ' + svTries + ' von 12)'); setTimeout(function () { if (!svLoaded) loadSurveys(); }, 5000); return; }
      svTries = 0; svShowMsg(e.message);
    });
  }
  function svShowList() {
    $('sv-form').hidden = true; $('sv-results').hidden = true; $('sv-listview').hidden = false;
    var ul = $('sv-list'); clear(ul);
    if (!svList.length) ul.appendChild(h('li', { class: 'hint', text: 'Noch keine Umfragen. Mit „Neue Umfrage“ legst du die erste an.' }));
    svList.forEach(function (sv) {
      var info = h('div', { class: 'info' }, [h('b', { text: sv.title }), h('span', { text: STATUS[sv.status] + ' · ' + (sv.anonymous ? 'anonym' : 'namentlich') + ' · ' + sv.questions.length + ' Fragen · ' + sv.responses + ' Antworten' })]);
      var btns = h('div', { class: 'btns' });
      function b(text, cls, fn) { var x = h('button', { type: 'button', class: 'btn small ' + (cls || ''), text: text }); x.addEventListener('click', fn); btns.appendChild(x); return x; }
      b('Auswerten', '', function () { svResults(sv.id, false); });
      if (sv.status === 'draft') armed(b('Öffnen', 'primary', function () {}), 'Öffnen', function () { svStatus(sv, 'open'); }, 'Wirklich öffnen?');
      if (sv.status === 'open') armed(b('Schließen', '', function () {}), 'Schließen', function () { svStatus(sv, 'closed'); }, 'Wirklich schließen?');
      if (sv.status === 'closed') armed(b('Wieder öffnen', '', function () {}), 'Wieder öffnen', function () { svStatus(sv, 'open'); }, 'Wirklich öffnen?');
      b('Bearbeiten', '', function () { svEdit(sv, false); });
      b('Kopie', '', function () { svEdit(sv, true); });
      var del = b(svArmed === sv.id ? 'Wirklich löschen?' : 'Löschen', 'danger' + (svArmed === sv.id ? ' armed' : ''), function () {
        if (svArmed !== sv.id) { svArmed = sv.id; svShowList(); return; }
        svArmed = null;
        api('POST', '/api/votes/survey-delete', { id: sv.id }).then(loadSurveys).catch(function (e) { status(e.message, 'err'); });
      });
      ul.appendChild(h('li', { class: 'item' }, [info, btns]));
    });
  }
  function svStatus(sv, st) {
    api('POST', '/api/votes/survey-status', { id: sv.id, status: st }).then(function () {
      status(st === 'open' ? 'Umfrage ist offen: Die Musiker sehen sie jetzt.' : 'Umfrage ist geschlossen.', 'ok'); loadSurveys();
    }).catch(function (e) { status(e.message, 'err'); });
  }
  function svBlankQ(type) { return { id: rid(), type: type, text: '', source: 'custom', options: type === 'rating' ? [{ id: rid(), label: '' }] : [{ id: rid(), label: '' }, { id: rid(), label: '' }] }; }
  function svEdit(sv, copy) {
    if (!sv) svDraft = { id: null, title: '', description: '', anonymous: false, questions: [svBlankQ('single')], locked: false };
    else svDraft = JSON.parse(JSON.stringify(sv));
    if (sv && copy) { svDraft.id = null; svDraft.title = sv.title + ' (Kopie)'; svDraft.responses = 0; svDraft.questions.forEach(function (q) { q.id = rid(); (q.options || []).forEach(function (o) { o.id = rid(); }); }); }
    svDraft.locked = !!(svDraft.id && svDraft.responses > 0);
    $('sv-listview').hidden = true; $('sv-results').hidden = true; $('sv-form').hidden = false;
    $('sv-form-title').textContent = svDraft.id ? 'Umfrage bearbeiten' : (copy ? 'Kopie der Umfrage' : 'Neue Umfrage');
    $('sv-title').value = svDraft.title; $('sv-desc').value = svDraft.description || '';
    $('sv-anon').checked = !!svDraft.anonymous; $('sv-anon').disabled = !!svDraft.id;
    $('sv-locked').hidden = !svDraft.locked; $('sv-addq').hidden = svDraft.locked;
    $('sv-err').hidden = true;
    svRenderQuestions();
  }
  function svRenderQuestions() {
    var root = $('sv-questions'); clear(root);
    svDraft.questions.forEach(function (q, i) {
      var dis = svDraft.locked;
      var card = h('div', { class: 'form' });
      card.appendChild(h('h3', { text: 'Frage ' + (i + 1) + ' · ' + QTYPE[q.type] }));
      var txt = h('input', { maxlength: '200', value: q.text, placeholder: 'z. B. Welches Stück sollen wir für das Konzert proben?' });
      if (dis) txt.disabled = true;
      txt.addEventListener('input', function () { q.text = txt.value; });
      card.appendChild(h('label', { text: 'Fragetext' })); card.appendChild(txt);
      var src = h('select', {}, [h('option', { value: 'custom', text: 'Eigene Einträge' }), h('option', { value: 'pieces', text: 'Alle Stücke aus dem Repertoire' })]);
      src.value = q.source; if (dis) src.disabled = true;
      card.appendChild(h('label', { text: q.type === 'rating' ? 'Was soll bewertet werden?' : 'Antwortmöglichkeiten' })); card.appendChild(src);
      var ta = h('textarea', { rows: '4', placeholder: q.type === 'rating' ? 'Ein Eintrag pro Zeile' : 'Eine Antwort pro Zeile (mindestens zwei)' });
      ta.value = (q.options || []).map(function (o) { return o.label; }).join('\n'); if (dis) ta.disabled = true;
      var taWrap = h('div', {}, [h('label', { text: q.type === 'rating' ? 'Einträge (eine pro Zeile)' : 'Antworten (eine pro Zeile)' }), ta]);
      taWrap.hidden = q.source === 'pieces';
      ta.addEventListener('input', function () {
        var lines = ta.value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        var old = q.options || [];
        q.options = lines.map(function (l, k) { return { id: old[k] ? old[k].id : rid(), label: l }; });
      });
      src.addEventListener('change', function () { q.source = src.value; taWrap.hidden = q.source === 'pieces'; });
      card.appendChild(taWrap);
      if (!dis) {
        var acts = h('div', { class: 'actions' });
        function a(text, fn, cls) { var x = h('button', { type: 'button', class: 'btn tiny ' + (cls || ''), text: text }); x.addEventListener('click', fn); acts.appendChild(x); }
        if (i > 0) a('↑', function () { svDraft.questions.splice(i - 1, 0, svDraft.questions.splice(i, 1)[0]); svRenderQuestions(); });
        if (i < svDraft.questions.length - 1) a('↓', function () { svDraft.questions.splice(i + 1, 0, svDraft.questions.splice(i, 1)[0]); svRenderQuestions(); });
        if (svDraft.questions.length > 1) a('Frage entfernen', function () { svDraft.questions.splice(i, 1); svRenderQuestions(); }, 'danger');
        card.appendChild(acts);
      }
      root.appendChild(card);
    });
  }
  $('sv-new').addEventListener('click', function () { svEdit(null, false); });
  $('sv-reload').addEventListener('click', loadSurveys);
  $('sv-cancel').addEventListener('click', svShowList);
  Array.prototype.forEach.call(document.querySelectorAll('#sv-addq [data-add]'), function (b) {
    b.addEventListener('click', function () { if (svDraft.questions.length < 30) { svDraft.questions.push(svBlankQ(b.getAttribute('data-add'))); svRenderQuestions(); } });
  });
  $('sv-form').addEventListener('submit', function (e) {
    e.preventDefault();
    svDraft.title = $('sv-title').value.trim(); svDraft.description = $('sv-desc').value.trim(); svDraft.anonymous = $('sv-anon').checked;
    var body = { id: svDraft.id, title: svDraft.title, description: svDraft.description, anonymous: svDraft.anonymous, questions: svDraft.questions.map(function (q) {
      var o = { id: q.id, type: q.type, text: q.text.trim(), source: q.source };
      if (q.source === 'custom') o.options = (q.options || []).filter(function (x) { return x.label.trim(); }).map(function (x) { return { id: x.id, label: x.label.trim() }; });
      return o;
    }) };
    api('POST', '/api/votes/survey', body).then(function () { status('Umfrage gespeichert.', 'ok'); loadSurveys(); })
      .catch(function (er) { $('sv-err').textContent = er.message; $('sv-err').hidden = false; });
  });
  function pct(n, total) { return total ? Math.round(100 * n / total) + ' %' : '–'; }
  function svResults(id, withExpired) {
    var root = $('sv-results');
    $('sv-listview').hidden = true; $('sv-form').hidden = true; root.hidden = false; clear(root);
    root.appendChild(h('p', { class: 'hint', text: 'Lade Auswertung …' }));
    api('GET', '/api/votes/survey-results?id=' + encodeURIComponent(id) + '&expired=1').then(function (d) {
      clear(root);
      var back = h('button', { type: 'button', class: 'btn small', text: '← Zurück zur Liste' }); back.addEventListener('click', loadSurveys);
      root.appendChild(back);
      root.appendChild(h('h3', { text: d.title }));
      root.appendChild(h('p', { class: 'hint', text: (d.anonymous ? 'Anonym' : 'Namentlich') + ' · ' + STATUS[d.status] + ' · ' + d.responses + ' Antworten' }));
      var incl = {};   // Mitglieder-ID -> zählt mit (nur namentliche Umfragen)
      var groups = ['Saxophon', 'Trompete', 'Posaune', 'Rhythmusgruppe', 'Sonstige'];
      var withExp = !!withExpired;
      var tables = h('div'), detBox = h('div');
      function counts(e) { return Object.prototype.hasOwnProperty.call(incl, e.id) ? incl[e.id] : (withExp || !e.expired); }
      // Namentlich: Auswertung aus den Rohantworten (so lassen sich einzelne Personen herausnehmen); anonym: vom Server berechnet
      function itemsFor(q) {
        if (d.anonymous) return q.items.map(function (it) { return { label: it.label, n: it.n, sum: it.sum, vals: it.vals || [], byGroup: it.byGroup }; });
        var map = {}, list = q.items.map(function (it) { var x = { label: it.label, n: 0, sum: 0, vals: [], byGroup: {} }; map[it.id] = x; return x; });
        d.raw.forEach(function (e) {
          if (!counts(e)) return;
          var v = e.a[q.id]; if (v === undefined) return;
          var ids = q.type === 'rating' ? Object.keys(v) : q.type === 'single' ? [v] : v;
          ids.forEach(function (id) {
            var it = map[id]; if (!it) return;
            var sc = q.type === 'rating' ? v[id] : 1;
            it.n += 1; it.sum += sc;
            var bg = it.byGroup[e.g] || (it.byGroup[e.g] = { n: 0, sum: 0, vals: [] });
            bg.n += 1; bg.sum += sc;
            if (q.type === 'rating') { it.vals.push(sc); bg.vals.push(sc); }
          });
        });
        return list;
      }
      function answeredCount(q) { return d.anonymous ? q.answered : d.raw.filter(function (e) { return counts(e) && e.a[q.id] !== undefined; }).length; }
      function drawTables() {
        clear(tables);
        d.questions.forEach(function (q) {
          tables.appendChild(h('h3', { text: q.text }));
          tables.appendChild(h('p', { class: 'hint', text: QTYPE[q.type] + ' · ' + answeredCount(q) + ' haben geantwortet' }));
          var rating = q.type === 'rating';
          var items = itemsFor(q);
          items.forEach(function (it) { it.v = rating ? stat(it.vals.length ? it.vals : (it.n ? [it.sum / it.n] : [])) : null; });
          items.sort(function (a, b) { return rating ? ((b.v == null ? -1 : b.v) - (a.v == null ? -1 : a.v)) : b.n - a.n; });
          var total = items.reduce(function (x, it) { return x + it.n; }, 0);
          var t = h('table', { class: 'vt' });
          var head = h('tr', {}, [h('th', { class: 'vt-title', text: rating ? 'Eintrag' : 'Antwort' }), h('th', { text: rating ? statName() : 'Stimmen' }), h('th', { text: rating ? 'Anzahl' : 'Anteil' })]);
          groups.forEach(function (g) { head.appendChild(h('th', { text: g === 'Rhythmusgruppe' ? 'Rhythmus' : g })); });
          t.appendChild(h('thead', {}, [head]));
          var tb = h('tbody');
          items.forEach(function (it) {
            var tr = h('tr', {}, [h('td', { class: 'vt-title', text: it.label }), h('td', { class: 'vt-avg', text: rating ? fmt(it.v) : String(it.n) }), h('td', { text: rating ? String(it.n) : pct(it.n, total) })]);
            groups.forEach(function (g) {
              var bg = it.byGroup[g];
              tr.appendChild(h('td', { text: bg ? (rating ? fmt(stat(bg.vals && bg.vals.length ? bg.vals : [bg.sum / bg.n])) + ' (' + bg.n + ')' : String(bg.n)) : '–' }));
            });
            tb.appendChild(tr);
          });
          t.appendChild(tb);
          tables.appendChild(h('div', { class: 'vt-scroll' }, [t]));
        });
      }
      function drawPeople() {
        clear(detBox);
        if (d.anonymous) return;
        var det = h('details', { class: 'form', open: '' }, [h('summary', { text: 'Wer zählt mit? (' + d.raw.filter(counts).length + ' von ' + d.raw.length + ')' })]);
        det.appendChild(h('p', { class: 'hint', text: 'Entferne den Haken, um eine Person aus der Auswertung zu nehmen. Das ändert nur diese Ansicht, nichts wird gelöscht.' }));
        var texts = {}; d.rows.forEach(function (r) { texts[r.name] = r; });
        d.raw.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); }).forEach(function (e) {
          var cb = h('input', { type: 'checkbox', id: 'svp-' + e.id }); cb.checked = counts(e);
          cb.addEventListener('change', function () { incl[e.id] = cb.checked; drawTables(); drawPeople(); var again = $('svp-' + e.id); if (again) again.focus(); });
          var r = texts[e.name], tx = r && r.text.length ? r.text.join(' · ') : 'keine Antworten';
          det.appendChild(h('label', { class: 'check sv-person' }, [cb, h('span', { text: e.name + ' (' + e.part + (e.expired ? ', ehemalig' : '') + '): ' + tx })]));
        });
        detBox.appendChild(det);
      }
      var sel = h('select', { id: 'sv-stat' }, [h('option', { value: 'avg', text: 'Durchschnitt' }), h('option', { value: 'median', text: 'Median' })]);
      sel.value = statMode;
      sel.addEventListener('change', function () { setStat(sel.value); drawTables(); });
      root.appendChild(h('div', { class: 'row' }, [h('label', { for: 'sv-stat', text: 'Wert' }), sel, h('span', { class: 'hint', text: 'Der Median ist der mittlere Wert: Die Hälfte hat höher, die Hälfte niedriger bewertet. Einzelne Ausreißer verzerren ihn weniger.' })]));
      if (!d.anonymous) {
        var cb2 = h('input', { type: 'checkbox' }); cb2.checked = withExp;
        cb2.addEventListener('change', function () {
          withExp = cb2.checked;
          d.raw.forEach(function (e) { if (e.expired) delete incl[e.id]; });
          drawTables(); drawPeople();
        });
        root.appendChild(h('label', { class: 'check' }, [cb2, h('span', { text: 'Auch ehemalige Mitglieder mitzählen (Abi-Jahr abgelaufen)' })]));
      } else if (!d.groupsShown) {
        root.appendChild(h('p', { class: 'hint', text: 'Die Aufteilung nach Instrumentengruppe erscheint erst, wenn jede beteiligte Gruppe mindestens ' + d.minGroup + ' Antworten hat. Sonst könnte man aus kleinen Gruppen auf einzelne Personen schließen.' }));
      }
      root.appendChild(tables); root.appendChild(detBox);
      drawTables(); drawPeople();
    }).catch(function (e) { clear(root); root.appendChild(h('p', { class: 'error', text: e.message })); });
  }

  /* ---------- Hinweis ---------- */
  function renderNotice() {
    $('no-text').value = content.notice.text || '';
    $('no-link-text').value = content.notice.linkText || '';
    $('no-link-url').value = content.notice.linkUrl || '';
  }
  [['no-text', 'text'], ['no-link-text', 'linkText'], ['no-link-url', 'linkUrl']].forEach(function (p) {
    $(p[0]).addEventListener('input', function () { content.notice[p[1]] = $(p[0]).value; markDirty(); });
  });

  /* ---------- Tabs ---------- */
  function selectTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false');
    });
    currentTab = name;
    if (name === 'photos' && content) renderPhotos();
    if (name === 'votes' && !votesData && !votesLoading) loadVotes();
    if (name === 'surveys' && !svLoaded) loadSurveys();
    if (name === 'proposals' && !prLoaded) loadProposals();
    ['events', 'photos', 'recordings', 'pieces', 'timeline', 'votes', 'surveys', 'proposals', 'notice', 'advanced'].forEach(function (n) { $('tab-' + n).hidden = n !== name; });
    var page = name === 'advanced' ? ($('pv-page').value.split('#')[0] || TAB_PAGE.advanced) : TAB_PAGE[name];
    $('pv-page').value = page.split('#')[0];
    showPage(page);
  }
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.addEventListener('click', function () { selectTab(b.dataset.tab); });
  });
  $('pv-page').addEventListener('change', function () { showPage($('pv-page').value); });
  $('pv').addEventListener('load', function () { /* Bereitmeldung kommt per postMessage */ });

  /* ---------- Laden und Veröffentlichen ---------- */
  function renderAll() {
    renderEvents(); renderPhotos(); renderGroups(); renderNotice(); renderPieces(); renderTimeline(); renderAdvanced();
  }
  // Speicherplatz des Repos (GitHub empfiehlt: unter 1 GB bleiben, dringend: unter 5 GB)
  function mbText(mb) { return (mb < 10 ? mb.toFixed(1) : String(Math.round(mb))).replace('.', ','); }
  function showRepoSize() {
    api('GET', '/api/repo-size').then(function (d) {
      var mb = d.kb / 1024, warn = false, txt = 'Speicher der Seite: ' + mbText(mb) + ' MB von höchstens 5000 MB (' + Math.round(mb / 50) + ' %).';
      if (d.mediaConfigured) {
        if (d.mediaActive) txt += ' Neue Fotos und Aufnahmen werden jetzt im Medien-Repo gespeichert' + (d.mediaKb != null ? ' (dort: ' + mbText(d.mediaKb / 1024) + ' MB)' : '') + '.';
        else txt += ' Ab ' + d.switchMb + ' MB werden neue Fotos und Aufnahmen automatisch im Medien-Repo gespeichert.';
      } else if (mb >= 3000) {
        warn = true;
        txt += ' Es wird eng: Bitte keine langen Aufnahmen mehr hochladen. Ein Medien-Repo einzurichten oder Audios als Link einzubinden schafft wieder Platz.';
      }
      Array.prototype.forEach.call(document.querySelectorAll('.repo-size'), function (el) { el.textContent = txt; el.hidden = false; el.classList.toggle('warn', warn); });
    }).catch(function () { /* Anzeige ist nur eine Zusatzinfo */ });
  }
  function loadContent(keepStatus) {
    return api('GET', '/api/content').then(function (d) {
      showRepoSize();
      content = d.content;
      content.notice = content.notice || { text: '', linkText: '', linkUrl: '' };
      content.events = content.events || [];
      content.groups = content.groups || [];
      content.photos = content.photos || [];
      content.pieces = content.pieces || [];
      content.overrides = content.overrides || {};
      content.timeline = content.timeline || JSON.parse(JSON.stringify(DEFAULT_TIMELINE));
      baseSha = d.baseSha;
      pending = {}; deletes = {};
      $('who').textContent = 'Angemeldet: ' + d.user;
      markClean();
      renderAll();
      sendPreview();
      if (!keepStatus) status('', '');
    });
  }

  function referenced() {
    var set = {};
    content.photos.forEach(function (p) { set[p.src] = true; });
    content.events.forEach(function (ev) { if (ev.image) set[ev.image] = true; });
    Object.keys(content.overrides).forEach(function (k) { if (content.overrides[k].image) set[content.overrides[k].image] = true; });
    content.groups.forEach(function (g) { g.tracks.forEach(function (t) { if (t.type === 'mp3') set[t.src] = true; }); });
    content.pieces.forEach(function (p) { ['arrangement', 'recording'].forEach(function (k) { if (p[k] && p[k].audio) set[p[k].audio] = true; }); });
    return set;
  }

  $('btn-publish').addEventListener('click', function () {
    var btn = $('btn-publish');
    if (!dirty) { status('Es gibt nichts zu veröffentlichen.', 'info'); return; }
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed'); btn.textContent = 'Wirklich veröffentlichen?';
      setTimeout(function () { btn.classList.remove('armed'); btn.textContent = 'Veröffentlichen'; }, 4000);
      status('Zum Bestätigen noch einmal auf „Wirklich veröffentlichen?“ klicken. Die Änderungen sind dann für alle sichtbar.', 'info');
      return;
    }
    btn.classList.remove('armed'); btn.textContent = 'Veröffentlichen';
    var used = referenced();
    var list = Object.keys(pending).filter(function (p) { return used[p]; });
    var dels = Object.keys(deletes);
    btn.disabled = true;
    status('Wird veröffentlicht …', 'info');
    /* Jede Datei wird einzeln hochgeladen (kleine Anfragen), danach folgt die Veröffentlichung mit den Verweisen darauf. */
    var uploaded = [];
    var chain = Promise.resolve();
    list.forEach(function (p, i) {
      chain = chain.then(function () {
        status('Datei ' + (i + 1) + ' von ' + list.length + ' wird hochgeladen …', 'info');
        return api('POST', '/api/upload', { path: p, data: pending[p].data }).then(function (r) { uploaded.push(r); });
      });
    });
    chain.then(function () {
      status('Wird veröffentlicht …', 'info');
      return api('POST', '/api/publish', { content: content, baseSha: baseSha, files: uploaded, deletes: dels });
    })
      .then(function (r) {
        return loadContent(true).then(function () {
          status(r.unchanged
            ? 'Es gab keine Änderung gegenüber der veröffentlichten Seite.'
            : 'Veröffentlicht. Die Seite ist in etwa einer Minute aktualisiert.', r.unchanged ? 'info' : '');
        });
      })
      .catch(function (err) {
        if (err.status === 401) { showLogin(); return; }
        status(err.message, 'err');
      })
      .then(function () { btn.disabled = false; });
  });

  $('btn-discard').addEventListener('click', function () {
    if (!dirty) { status('Es gibt keine ungespeicherten Änderungen.', 'info'); return; }
    var b = $('btn-discard');
    if (!b.classList.contains('armed')) {
      b.classList.add('armed'); b.textContent = 'Wirklich verwerfen?';
      setTimeout(function () { b.classList.remove('armed'); b.textContent = 'Änderungen verwerfen'; }, 4000);
      return;
    }
    b.classList.remove('armed'); b.textContent = 'Änderungen verwerfen';
    resetEventForm();
    loadContent().then(function () { status('Änderungen verworfen.', 'info'); }).catch(function (e) { status(e.message, 'err'); });
  });

  $('btn-logout').addEventListener('click', function () {
    api('POST', '/api/logout', {}).then(function () { dirty = false; showLogin(); });
  });

  /* ---------- Anmeldung ---------- */
  function showLogin() {
    $('app').hidden = true;
    $('login').hidden = false;
    $('login-pw').value = '';
    $('login-user').focus();
  }
  function showApp() {
    $('login').hidden = true;
    $('app').hidden = false;
    selectTab('events');
  }
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('login-error');
    err.hidden = true;
    derivePwh($('login-pw').value, 'fsg-editor-v1|' + $('login-user').value.trim().toLowerCase(), 310000).then(function (hh) { return api('POST', '/api/login', { user: $('login-user').value, password: hh }); })
      .then(function () { return start(); })
      .catch(function (x) { err.textContent = x.message; err.hidden = false; });
  });

  function start() {
    return loadContent().then(showApp).catch(function (e) {
      if (e.status === 401) { showLogin(); return; }
      showApp();
      status(e.message, 'err');
    });
  }

  /* ---------- Start ---------- */
  api('GET', '/api/config').then(function (c) {
    siteUrl = c.siteUrl;
    mediaUrl = c.mediaUrl || '';
    ytCfg = c.youtube || ytCfg;
    votingUrl = c.votingUrl;
    if (votingUrl) { $('vt-link').href = votingUrl; $('vt-link').hidden = false; }
    siteOrigin = new URL(siteUrl).origin;
    return api('GET', '/api/me').then(start, showLogin);
  }).catch(function (e) {
    $('login').hidden = false;
    var err = $('login-error');
    err.textContent = e.message; err.hidden = false;
  });
})();
