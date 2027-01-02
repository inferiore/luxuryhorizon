/*
 * Luxury Horizon — catálogos generados desde catalogo.json.
 *
 * Las páginas cartagena.html y medellin.html conservan su diseño (HTML hecho a
 * mano) y este script lo "hidrata" con los datos de catalogo.json, que publica
 * el administrador de tours de rag.luxuryhorizon.lat:
 *   - tours inactivos (ausentes del JSON) → su página y su entrada del índice se ocultan;
 *   - nombre, precio (y USD si viene), "Qué incluye", "No incluye", punto de
 *     encuentro, destacados e imágenes se toman del JSON;
 *   - tours nuevos (sin página propia) → se genera una página con la plantilla estándar.
 * Si el texto del JSON es igual al del HTML se conserva el marcado original
 * (negritas, etc.). Un campo vacío en el JSON conserva lo que muestra el diseño.
 * Si el JSON no carga (p. ej. abriendo el archivo local) la página queda tal cual.
 *
 * catalogo.html (hub) solo toma el nombre de cada destino y oculta los que ya no
 * tienen tours activos.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LHCatalog = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SITE_BASE = 'https://luxuryhorizon.lat/website/';
  var SEP = ' — ';
  var LOGO = 'https://luxuryhorizon.lat/biolink/assest/logo.jpeg';
  var LABELS = {
    includes: { es: 'Qué incluye tu experiencia', en: "What's included" },
    highlights: { es: 'Destacados', en: 'Highlights' },
    meeting: { es: 'Punto de encuentro', en: 'Meeting point' },
    notIncluded: { es: '<strong>No incluye:</strong>', en: '<strong>Not included:</strong>' },
    experiences: { es: 'EXPERIENCIAS', en: 'EXPERIENCES' },
    since: { es: 'desde', en: 'from' },
  };

  // ── Funciones puras (probadas en tests/catalogo-render.test.js) ──────────

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

  /** Texto visible de un fragmento HTML (sin etiquetas, entidades decodificadas). */
  function htmlToText(html) {
    return String(html == null ? '' : html)
      .replace(/<[^>]*>/g, '')
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (m, e) {
        if (e[0] === '#') {
          var code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
          return isNaN(code) ? m : String.fromCodePoint(code);
        }
        var named = ENTITIES[e.toLowerCase()];
        return named === undefined ? m : named;
      });
  }

  function norm(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function sameText(html, text) {
    return norm(htmlToText(html)) === norm(text);
  }

  function thousands(n) {
    return String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  /** 390000 → "$390.000" (formato colombiano, sin decimales). */
  function formatCop(value) {
    return '$' + thousands(value);
  }

  /**
   * Separa "Título — Descripción". Si hay varios " — ", elige el corte que
   * coincide con el título o la descripción que ya muestra la página; si no, el primero.
   */
  function splitHighlight(text, currentTitle, currentDesc) {
    var s = norm(text);
    var cuts = [];
    var i = s.indexOf(SEP);
    while (i !== -1) {
      cuts.push(i);
      i = s.indexOf(SEP, i + 1);
    }
    if (!cuts.length) return { t: s, d: '' };
    var options = cuts.map(function (c) {
      return { t: s.slice(0, c), d: s.slice(c + SEP.length) };
    });
    var ct = norm(currentTitle);
    var cd = norm(currentDesc);
    for (var k = 0; k < options.length; k++) {
      if ((ct && options[k].t === ct) || (cd && options[k].d === cd)) return options[k];
    }
    return options[0];
  }

  /** URL guardada → ruta relativa a website/ cuando la imagen es del propio sitio. */
  function localPath(url) {
    var s = String(url || '').trim();
    if (s.indexOf(SITE_BASE) === 0) return s.slice(SITE_BASE.length);
    if (s.indexOf('/website/') === 0) return s.slice('/website/'.length);
    return s;
  }

  /**
   * Reparte las imágenes del JSON en los huecos de la página. Devuelve null si
   * todas las imágenes actuales siguen en el JSON (se conserva el diseño); si no,
   * la lista nueva: los huecos cuya imagen sigue se quedan y los demás se llenan
   * con las imágenes que aún no salen en la página (y luego cíclicamente).
   */
  function planImages(current, images) {
    var list = (images || []).map(localPath).filter(Boolean);
    if (!list.length || !current.length) return null;
    var cur = current.map(localPath);
    if (cur.every(function (src) { return list.indexOf(src) !== -1; })) return null;
    var pool = list.filter(function (src) { return cur.indexOf(src) === -1; }).concat(list);
    var p = 0;
    return cur.map(function (src) {
      return list.indexOf(src) !== -1 ? src : pool[p++ % pool.length];
    });
  }

  function listOf(bilingual, lang) {
    var items = bilingual && bilingual[lang];
    return Array.isArray(items) ? items.map(norm).filter(Boolean) : [];
  }

  function textOf(bilingual, lang) {
    return norm(bilingual && bilingual[lang]);
  }

  /** "<strong>No incluye:</strong> a · b" → { label, rest }. */
  function parseNotIncluded(html) {
    var m = /^\s*(<strong>[\s\S]*?<\/strong>)\s*([\s\S]*)$/i.exec(String(html || ''));
    return m ? { label: m[1], rest: m[2] } : { label: '', rest: String(html || '') };
  }

  /** "08:00" → "8:00". */
  function shortTime(hhmm) {
    return String(hhmm || '').replace(/^0(\d)/, '$1');
  }

  function scheduleLabel(schedule, lang) {
    if (!schedule || !schedule.start) return '';
    if (schedule.end) return shortTime(schedule.start) + '–' + shortTime(schedule.end);
    return (lang === 'en' ? 'from ' : 'desde ') + shortTime(schedule.start);
  }

  function isValidCatalog(catalog) {
    return !!(
      catalog &&
      catalog.meta &&
      Array.isArray(catalog.destinations) &&
      catalog.destinations.length &&
      catalog.destinations.every(function (d) {
        return d && d.id && Array.isArray(d.products);
      })
    );
  }

  function findDestination(catalog, id) {
    for (var i = 0; i < catalog.destinations.length; i++) {
      if (catalog.destinations[i].id === id) return catalog.destinations[i];
    }
    return null;
  }

  function pageFileOf(destination) {
    var page = destination && destination.catalog_page;
    return page ? String(page).split('/').pop() : '';
  }

  // ── DOM ──────────────────────────────────────────────────────────────────

  /**
   * Contexto de traducciones. Se crea ANTES de aplicar el idioma guardado para
   * capturar el HTML en español de cada clave.
   */
  function createContext(doc, i18n) {
    var tr = (i18n && i18n.translations) || { es: {}, en: {} };
    tr.es = tr.es || {};
    tr.en = tr.en || {};
    var base = {};
    var count = {};
    Array.prototype.forEach.call(doc.querySelectorAll('[data-i18n]'), function (el) {
      var key = el.getAttribute('data-i18n');
      count[key] = (count[key] || 0) + 1;
      if (!(key in base)) base[key] = tr.es[key] !== undefined ? tr.es[key] : el.innerHTML;
    });
    return {
      doc: doc,
      tr: tr,
      base: base,
      count: count,
      seq: 0,
      touched: [],
      report: [],
      apply: i18n && i18n.apply,
    };
  }

  function ensureKey(ctx, el) {
    var key = el.getAttribute('data-i18n');
    if (key && ctx.count[key] === 1) return key;
    var es = key ? ctx.base[key] : el.innerHTML;
    var en = key ? ctx.tr.en[key] : undefined;
    var fresh = 'lhcat.' + ++ctx.seq;
    el.setAttribute('data-i18n', fresh);
    ctx.count[fresh] = 1;
    ctx.base[fresh] = es == null ? '' : es;
    if (en !== undefined) ctx.tr.en[fresh] = en;
    return fresh;
  }

  function log(ctx, slug, field, from, to) {
    ctx.report.push({ slug: slug, field: field, from: from, to: to });
  }

  /** Texto traducible: es/en del JSON; si coincide con el HTML se conserva su marcado. */
  function bindText(ctx, el, es, en, slug, field) {
    if (!el || !norm(es)) return;
    var key = ensureKey(ctx, el);
    var curEs = ctx.base[key];
    var curEn = ctx.tr.en[key];
    var newEs = sameText(curEs, es) ? curEs : escapeHtml(norm(es));
    var esChanged = newEs !== curEs;
    var newEn;
    if (norm(en)) newEn = curEn != null && sameText(curEn, en) ? curEn : escapeHtml(norm(en));
    else newEn = esChanged || curEn == null ? newEs : curEn;
    if (esChanged) log(ctx, slug, field, htmlToText(curEs), norm(es));
    if (newEn !== curEn && curEn != null && !esChanged) log(ctx, slug, field + '.en', htmlToText(curEn), htmlToText(newEn));
    ctx.base[key] = newEs;
    ctx.tr.es[key] = newEs;
    ctx.tr.en[key] = newEn;
    ctx.touched.push(el);
  }

  /** Texto igual en ambos idiomas (nombre, precio). */
  function bindPlain(ctx, el, text, slug, field) {
    if (!el || !norm(text)) return false;
    if (el.hasAttribute('data-i18n')) {
      // Tiene traducción propia (p. ej. un nombre en inglés): se compara con el español.
      var before = ctx.report.length;
      bindText(ctx, el, text, null, slug, field);
      return ctx.report.length > before;
    }
    if (norm(el.textContent) === norm(text)) return false;
    log(ctx, slug, field, norm(el.textContent), norm(text));
    el.textContent = text;
    return true;
  }

  function hide(el) {
    if (el) {
      el.style.display = 'none';
      el.setAttribute('data-inactive', '');
    }
  }

  function tocEntries(ctx, page) {
    if (!page.id) return [];
    return Array.prototype.filter.call(ctx.doc.querySelectorAll('a.toc-entry'), function (a) {
      return a.getAttribute('href') === '#' + page.id;
    });
  }

  function bindList(ctx, ul, esItems, enItems, slug, field) {
    if (!ul || !esItems.length) return;
    var lis = Array.prototype.filter.call(ul.children, function (c) { return c.tagName === 'LI'; });
    var total = Math.max(lis.length, esItems.length);
    for (var i = 0; i < total; i++) {
      if (i < esItems.length) {
        var li = lis[i];
        if (!li) {
          li = ctx.doc.createElement('li');
          ul.appendChild(li);
        }
        bindText(ctx, li, esItems[i], enItems[i], slug, field + '[' + i + ']');
      } else {
        log(ctx, slug, field + '[' + i + ']', norm(lis[i].textContent), '');
        lis[i].parentNode.removeChild(lis[i]);
      }
    }
  }

  function bindNotIncluded(ctx, page, prod, slug) {
    var es = listOf(prod.not_includes, 'es');
    if (!es.length) return;
    var en = listOf(prod.not_includes, 'en');
    var p = page.querySelector('.not-included p');
    if (!p) {
      var ul = page.querySelector('.includes-list');
      if (!ul) return;
      var box = ctx.doc.createElement('div');
      box.className = 'not-included';
      box.style.marginTop = '14px';
      p = ctx.doc.createElement('p');
      box.appendChild(p);
      var after = ul.nextElementSibling && ul.nextElementSibling.classList.contains('detail-row') ? ul.nextElementSibling : ul;
      after.parentNode.insertBefore(box, after.nextSibling);
    }
    var key = ensureKey(ctx, p);
    var curEs = parseNotIncluded(ctx.base[key]);
    var curEn = parseNotIncluded(ctx.tr.en[key] || '');
    var joinedEs = es.join(' · ');
    var joinedEn = (en.length ? en : es).join(' · ');
    var labelEs = curEs.label || LABELS.notIncluded.es;
    var labelEn = curEn.label || LABELS.notIncluded.en;
    var newEs = sameText(curEs.rest, joinedEs) && curEs.label ? ctx.base[key] : labelEs + ' ' + escapeHtml(joinedEs);
    var newEn = ctx.tr.en[key] && curEn.label && sameText(curEn.rest, joinedEn) ? ctx.tr.en[key] : labelEn + ' ' + escapeHtml(joinedEn);
    if (newEs !== ctx.base[key]) log(ctx, slug, 'not_includes', htmlToText(curEs.rest), joinedEs);
    ctx.base[key] = newEs;
    ctx.tr.es[key] = newEs;
    ctx.tr.en[key] = newEn;
    ctx.touched.push(p);
  }

  function commonAncestor(nodes) {
    if (!nodes.length) return null;
    var anc = nodes[0].parentNode;
    while (anc && !nodes.every(function (n) { return anc.contains(n); })) anc = anc.parentNode;
    return anc;
  }

  function bindHighlights(ctx, page, prod, slug) {
    var es = listOf(prod.highlights, 'es');
    if (!es.length) return;
    var en = listOf(prod.highlights, 'en');
    var parts = Array.prototype.slice.call(page.querySelectorAll('[data-hl]'));
    if (!parts.length) return;
    var groups = {};
    parts.forEach(function (el) {
      var i = el.getAttribute('data-hl');
      (groups[i] = groups[i] || {})[el.getAttribute('data-hl-part') || 'f'] = el;
    });
    var container = commonAncestor(parts);
    function boxOf(el) {
      var node = el;
      while (node.parentNode && node.parentNode !== container) node = node.parentNode;
      return node.parentNode === container ? node : el;
    }
    Object.keys(groups).forEach(function (k) {
      var i = Number(k);
      var g = groups[k];
      var field = 'highlights[' + i + ']';
      if (i >= es.length) {
        log(ctx, slug, field, norm(boxOf(g.f || g.t || g.d).textContent), '');
        hide(boxOf(g.f || g.t || g.d));
        return;
      }
      if (g.f) {
        bindText(ctx, g.f, es[i], en[i], slug, field);
        return;
      }
      var tKey = g.t && g.t.getAttribute('data-i18n');
      var dKey = g.d && g.d.getAttribute('data-i18n');
      var sp = splitHighlight(es[i], htmlToText(ctx.base[tKey]), htmlToText(ctx.base[dKey]));
      var spEn = en[i] ? splitHighlight(en[i], htmlToText(ctx.tr.en[tKey]), htmlToText(ctx.tr.en[dKey])) : { t: '', d: '' };
      bindText(ctx, g.t, sp.t, spEn.t, slug, field + '.t');
      if (sp.d) bindText(ctx, g.d, sp.d, spEn.d, slug, field + '.d');
      else if (g.d) hide(g.d);
    });
  }

  function bindImages(ctx, page, prod, slug) {
    var slots = Array.prototype.filter.call(page.querySelectorAll('img'), function (img) {
      return !img.closest('.brand');
    });
    var plan = planImages(
      slots.map(function (img) { return img.getAttribute('src'); }),
      prod.images
    );
    if (!plan) return;
    slots.forEach(function (img, i) {
      if (localPath(img.getAttribute('src')) !== plan[i]) {
        log(ctx, slug, 'images[' + i + ']', img.getAttribute('src'), plan[i]);
        img.setAttribute('src', plan[i]);
      }
    });
  }

  function bindPage(ctx, page, prod) {
    var slug = prod.id;
    bindPlain(ctx, page.querySelector('.club-name'), norm(prod.name), slug, 'name');
    var price = prod.price_cop != null ? formatCop(prod.price_cop) : '';
    var priceChanged = bindPlain(ctx, page.querySelector('.price-badge .precio'), price, slug, 'price_cop');
    var cop = page.querySelector('.price-badge .cop');
    if (cop && !cop.hasAttribute('data-i18n') && /USD/.test(cop.textContent)) {
      var usdText = prod.price_usd != null
        ? cop.textContent.replace(/USD\s*\$[\d.,]+/, 'USD $' + thousands(prod.price_usd))
        : priceChanged ? cop.textContent.replace(/\s*·\s*USD\s*\$[\d.,]+/, '') : cop.textContent;
      bindPlain(ctx, cop, usdText, slug, 'price_usd');
    }
    tocEntries(ctx, page).forEach(function (a) {
      var spans = a.querySelectorAll(':scope > span');
      var pill = spans[spans.length - 1];
      if (pill && /^\$[\d.]+$/.test(norm(pill.textContent))) bindPlain(ctx, pill, price, slug, 'toc.price');
    });
    bindList(ctx, page.querySelector('.includes-list'), listOf(prod.includes, 'es'), listOf(prod.includes, 'en'), slug, 'includes');
    bindNotIncluded(ctx, page, prod, slug);
    bindText(ctx, page.querySelector('.meeting-box-val'), textOf(prod.embarkation, 'es'), textOf(prod.embarkation, 'en'), slug, 'embarkation');
    bindHighlights(ctx, page, prod, slug);
    bindImages(ctx, page, prod, slug);
  }

  /** Nodo traducible para las páginas generadas. */
  function t(ctx, tag, attrs, es, en) {
    var key = 'lhcat.' + ++ctx.seq;
    ctx.count[key] = 1;
    ctx.base[key] = es;
    ctx.tr.es[key] = es;
    ctx.tr.en[key] = en || es;
    return '<' + tag + (attrs ? ' ' + attrs : '') + ' data-i18n="' + key + '">' + es + '</' + tag + '>';
  }

  function slugify(text) {
    return String(text || '').trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  /** Página estándar (diseño de Pao Pao) para un tour sin página propia. */
  function renderPage(ctx, prod, destination) {
    var e = escapeHtml;
    var images = (prod.images || []).map(localPath).filter(Boolean);
    var strip = images.slice(1, 4);
    var descEs = textOf(prod.description, 'es');
    var shortDesc = descEs && descEs.length <= 40 && descEs.indexOf('\n') === -1;
    var embEs = textOf(prod.embarkation, 'es');
    var embEn = textOf(prod.embarkation, 'en') || embEs;
    var incEs = listOf(prod.includes, 'es');
    var incEn = listOf(prod.includes, 'en');
    var niEs = listOf(prod.not_includes, 'es');
    var niEn = listOf(prod.not_includes, 'en');
    var hlEs = listOf(prod.highlights, 'es');
    var hlEn = listOf(prod.highlights, 'en');
    var schedules = Array.isArray(prod.schedules) ? prod.schedules.filter(function (s) { return s && s.start; }) : [];
    var destName = e(destination.name || '');
    var html = '';
    html += '<div class="section-header"><div class="brand"><img src="' + LOGO + '" alt="LH"><div>';
    html += '<div class="brand-name">LUXURY HORIZON</div>';
    html += t(ctx, 'div', 'class="brand-sub"', LABELS.experiences.es + ' · ' + e(String(destination.name || '').toUpperCase()), LABELS.experiences.en + ' · ' + e(String(destination.name || '').toUpperCase()));
    html += '</div></div>';
    html += shortDesc
      ? t(ctx, 'div', 'class="page-label"', e(descEs), e(textOf(prod.description, 'en') || descEs))
      : '<div class="page-label"></div>';
    html += '</div>';
    html += '<div style="position:relative; height:270px; overflow:hidden;">';
    if (images[0]) html += '<img src="' + e(images[0]) + '" alt="' + e(prod.name) + '" style="width:100%; height:100%; object-fit:cover; display:block;">';
    html += '<div class="hero-overlay"><div>';
    html += '<div class="club-badge">' + destName + '</div>';
    html += '<div class="club-name">' + e(prod.name) + '</div>';
    if (embEs) html += t(ctx, 'div', 'class="club-location"', '📍 ' + e(embEs), '📍 ' + e(embEn));
    html += '</div></div>';
    html += '<div class="price-badge">';
    html += t(ctx, 'span', 'class="desde"', LABELS.since.es, LABELS.since.en);
    html += '<span class="precio">' + formatCop(prod.price_cop) + '</span>';
    html += '<span class="cop">' + e(prod.price_unit || 'COP / persona') + '</span>';
    html += '</div></div>';
    if (strip.length) {
      html += '<div class="photo-strip photo-strip-' + strip.length + '" style="display:grid; gap:2px;">';
      strip.forEach(function (src, i) {
        html += '<img src="' + e(src) + '" alt="' + e(prod.name) + ' ' + (i + 2) + '" style="width:100%; object-fit:cover; display:block;">';
      });
      html += '</div>';
    }
    html += '<div class="content-grid"><div>';
    if (incEs.length) {
      html += t(ctx, 'div', 'class="section-label"', LABELS.includes.es, LABELS.includes.en);
      html += '<ul class="includes-list">';
      incEs.forEach(function (item, i) { html += t(ctx, 'li', '', e(item), e(incEn[i] || item)); });
      html += '</ul>';
    }
    if (schedules.length) {
      html += '<div class="detail-row" style="margin-top:14px;">';
      schedules.forEach(function (s) {
        html += '<div class="detail-tag"><span class="tag-icon">🕐</span> ' + t(ctx, 'span', '', e(scheduleLabel(s, 'es')), e(scheduleLabel(s, 'en'))) + '</div>';
      });
      html += '</div>';
    }
    if (niEs.length) {
      html += '<div class="not-included" style="margin-top:14px;">';
      html += t(ctx, 'p', '', LABELS.notIncluded.es + ' ' + e(niEs.join(' · ')), LABELS.notIncluded.en + ' ' + e((niEn.length ? niEn : niEs).join(' · ')));
      html += '</div>';
    }
    if (embEs) {
      html += '<div class="meeting-box" style="margin-top:14px;"><div class="icon">📍</div><div class="meeting-box-text">';
      html += t(ctx, 'div', 'class="meeting-box-label"', LABELS.meeting.es, LABELS.meeting.en);
      html += t(ctx, 'div', 'class="meeting-box-val"', e(embEs), e(embEn));
      html += '</div></div>';
    }
    html += '</div><div>';
    var boxes = '';
    hlEs.forEach(function (item, i) {
      var sp = splitHighlight(item);
      var spEn = splitHighlight(hlEn[i] || item);
      boxes += '<div style="display:flex; align-items:center; gap:10px; background:#f9f7f2; border-radius:4px; padding:12px 14px;">';
      boxes += '<span style="font-size:1.3rem; flex-shrink:0;">✨</span><div>';
      boxes += t(ctx, 'div', 'style="font-size:.65rem; font-weight:600; color:var(--golden); letter-spacing:1.5px; text-transform:uppercase;"', e(sp.t), e(spEn.t));
      if (sp.d) boxes += t(ctx, 'div', 'style="font-size:.74rem; color:#444; margin-top:2px; line-height:1.45;"', e(sp.d), e(spEn.d || sp.d));
      boxes += '</div></div>';
    });
    (Array.isArray(prod.price_options) ? prod.price_options : []).forEach(function (o) {
      if (!o || o.price_cop == null) return;
      boxes += '<div style="display:flex; align-items:center; gap:10px; background:var(--midnight); border-radius:4px; padding:12px 14px;">';
      boxes += t(ctx, 'span', 'style="font-size:.78rem; color:#fff; line-height:1.4;"',
        '<strong style="color:var(--golden-light);">' + formatCop(o.price_cop) + '</strong> · ' + e(o.label_es || ''),
        '<strong style="color:var(--golden-light);">' + formatCop(o.price_cop) + '</strong> · ' + e(o.label_en || o.label_es || ''));
      boxes += '</div>';
    });
    if (prod.upsell && norm(prod.upsell.es)) {
      boxes += '<div style="background:var(--midnight); border-radius:4px; padding:12px 14px;">';
      boxes += t(ctx, 'div', 'style="font-size:.74rem; color:rgba(240,240,240,.85); line-height:1.45;"', e(prod.upsell.es), e(prod.upsell.en || prod.upsell.es));
      boxes += '</div>';
    }
    if (boxes) {
      html += t(ctx, 'div', 'class="section-label"', LABELS.highlights.es, LABELS.highlights.en);
      html += '<div style="display:flex; flex-direction:column; gap:8px;">' + boxes + '</div>';
    }
    html += '</div></div>';
    html += '<a href="#indice" class="back-to-index" data-i18n="backtoindex">&#8679; &nbsp;Índice</a>';
    html += '<div class="club-footer"></div>';

    var page = ctx.doc.createElement('div');
    page.className = 'page';
    page.setAttribute('data-product', prod.id);
    page.setAttribute('data-generated', '');
    page.setAttribute('style', 'min-height:297mm; position:relative; padding-bottom:4px;');
    var id = slugify(prod.name) || prod.id;
    if (ctx.doc.getElementById(id)) id = prod.id;
    page.id = id;
    page.innerHTML = html;
    return page;
  }

  function hydrateDestination(ctx, catalog, destinationId) {
    var destination = findDestination(catalog, destinationId) || { id: destinationId, products: [] };
    var bySlug = {};
    destination.products.forEach(function (p) { if (p && p.id) bySlug[p.id] = p; });
    var seen = {};
    Array.prototype.forEach.call(ctx.doc.querySelectorAll('.page[data-product]'), function (page) {
      var slug = page.getAttribute('data-product');
      var prod = bySlug[slug];
      if (!prod) {
        log(ctx, slug, 'activo', true, false);
        tocEntries(ctx, page).forEach(hide);
        hide(page);
        return;
      }
      seen[slug] = true;
      bindPage(ctx, page, prod);
    });
    var anchor = ctx.doc.querySelector('.page.back-cover');
    destination.products.forEach(function (prod) {
      if (!prod || !prod.id || seen[prod.id]) return;
      log(ctx, prod.id, 'nuevo', null, prod.name);
      var page = renderPage(ctx, prod, destination);
      if (anchor) anchor.parentNode.insertBefore(page, anchor);
      else ctx.doc.body.appendChild(page);
    });
  }

  function hydrateHub(ctx, catalog) {
    Array.prototype.forEach.call(ctx.doc.querySelectorAll('a.card[href]'), function (card) {
      var file = card.getAttribute('href').split('/').pop();
      var destination = null;
      catalog.destinations.forEach(function (d) {
        if (pageFileOf(d) === file || d.id + '.html' === file) destination = d;
      });
      if (destination && destination.products.length) {
        bindPlain(ctx, card.querySelector('.card-title'), norm(destination.name), destination.id, 'destination.name');
      } else if (!card.classList.contains('soon')) {
        log(ctx, file, 'destination', true, false);
        hide(card);
      }
    });
  }

  function finish(ctx) {
    if (typeof ctx.apply === 'function') {
      ctx.apply();
      return;
    }
    ctx.touched.forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      if (key && ctx.tr.es[key] !== undefined) el.innerHTML = ctx.tr.es[key];
    });
  }

  /** Aplica el catálogo a la página. opts.destination = id del destino o 'hub'. */
  function hydrate(ctx, catalog, opts) {
    if (!isValidCatalog(catalog)) return null;
    if (opts.destination === 'hub') hydrateHub(ctx, catalog);
    else hydrateDestination(ctx, catalog, opts.destination);
    finish(ctx);
    return ctx.report;
  }

  /**
   * Punto de entrada desde cada página. Debe llamarse ANTES de aplicar el idioma
   * guardado (captura el HTML en español). Devuelve una promesa con el reporte de cambios.
   */
  function init(opts) {
    var doc = opts.document || document;
    var ctx = createContext(doc, opts.i18n);
    var url = opts.url || 'catalogo.json';
    var api = typeof self !== 'undefined' ? self.LHCatalog : null;
    var ready = typeof fetch !== 'function'
      ? Promise.resolve(null)
      : fetch(url, { cache: 'no-cache' })
          .then(function (res) { return res.ok ? res.json() : null; })
          .then(function (catalog) {
            var report = hydrate(ctx, catalog, opts);
            if (api) api.report = report;
            return report;
          })
          .catch(function (err) {
            if (typeof console !== 'undefined') console.warn('[catálogo] se conserva el contenido del HTML:', err && err.message);
            return null;
          });
    if (api) api.ready = ready;
    return ready;
  }

  return {
    escapeHtml: escapeHtml,
    htmlToText: htmlToText,
    norm: norm,
    sameText: sameText,
    formatCop: formatCop,
    splitHighlight: splitHighlight,
    localPath: localPath,
    planImages: planImages,
    listOf: listOf,
    parseNotIncluded: parseNotIncluded,
    scheduleLabel: scheduleLabel,
    isValidCatalog: isValidCatalog,
    findDestination: findDestination,
    pageFileOf: pageFileOf,
    slugify: slugify,
    createContext: createContext,
    hydrate: hydrate,
    init: init,
  };
});
