// Pruebas de las funciones puras de website/catalogo-render.js.
// Ejecutar: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../website/catalogo-render.js');

test('escapeHtml escapa los caracteres especiales', () => {
  assert.equal(C.escapeHtml('<b>"A" & \'B\'</b>'), '&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;');
  assert.equal(C.escapeHtml(null), '');
});

test('htmlToText quita etiquetas y decodifica entidades', () => {
  assert.equal(C.htmlToText('<strong>2x1</strong> en c&oacute;cteles &amp; m&aacute;s'), '2x1 en c&oacute;cteles & m&aacute;s');
  assert.equal(C.htmlToText('A&nbsp;B &#8679; &#x41;'), 'A B ⇧ A');
  assert.equal(C.htmlToText(undefined), '');
});

test('sameText ignora el marcado y los espacios', () => {
  assert.ok(C.sameText('Tour bilingüe — <strong>solicitar  con anticipación</strong>', 'Tour bilingüe — solicitar con anticipación'));
  assert.ok(!C.sameText('Cóctel de bienvenida', 'Cóctel de bienvenida premium'));
});

test('formatCop usa puntos de miles y sin decimales', () => {
  assert.equal(C.formatCop(390000), '$390.000');
  assert.equal(C.formatCop(1250000.4), '$1.250.000');
  assert.equal(C.formatCop(85000), '$85.000');
});

test('splitHighlight separa título y descripción', () => {
  assert.deepEqual(C.splitHighlight('Snorkel Guiado — Explora los arrecifes'), { t: 'Snorkel Guiado', d: 'Explora los arrecifes' });
  assert.deepEqual(C.splitHighlight('Sin separador'), { t: 'Sin separador', d: '' });
});

test('splitHighlight con varios separadores elige el corte que coincide con la página', () => {
  const s = 'Mejor Precio — $230.000 — La opción más accesible';
  assert.deepEqual(C.splitHighlight(s, 'Mejor Precio — $230.000', ''), { t: 'Mejor Precio — $230.000', d: 'La opción más accesible' });
  const m = '6x5 Cervezas — Pagas 5 y tomas 6 — todo el día';
  assert.deepEqual(C.splitHighlight(m, 'Otro título', 'Pagas 5 y tomas 6 — todo el día'), { t: '6x5 Cervezas', d: 'Pagas 5 y tomas 6 — todo el día' });
  assert.deepEqual(C.splitHighlight(m), { t: '6x5 Cervezas', d: 'Pagas 5 y tomas 6 — todo el día' });
});

test('localPath vuelve relativas las imágenes del sitio', () => {
  assert.equal(C.localPath('https://luxuryhorizon.lat/website/images/catalogo/a.webp'), 'images/catalogo/a.webp');
  assert.equal(C.localPath('/website/images/b.jpg'), 'images/b.jpg');
  assert.equal(C.localPath('https://cdn.example.com/x.jpg'), 'https://cdn.example.com/x.jpg');
});

test('planImages conserva el diseño si todas las imágenes siguen', () => {
  assert.equal(C.planImages(['images/a.webp', 'images/c.webp'], ['images/a.webp', 'images/b.webp', 'images/c.webp']), null);
  assert.equal(C.planImages(['images/a.webp'], []), null);
});

test('planImages reemplaza solo los huecos cuya imagen salió del JSON', () => {
  const plan = C.planImages(
    ['images/a.webp', 'images/x.webp', 'images/b.webp', 'images/x.webp'],
    ['https://luxuryhorizon.lat/website/images/a.webp', 'images/b.webp', 'images/c.webp']
  );
  assert.deepEqual(plan, ['images/a.webp', 'images/c.webp', 'images/b.webp', 'images/a.webp']);
});

test('listOf limpia y filtra ítems vacíos', () => {
  assert.deepEqual(C.listOf({ es: [' a ', '', 'b'] }, 'es'), ['a', 'b']);
  assert.deepEqual(C.listOf({ es: null }, 'es'), []);
  assert.deepEqual(C.listOf(null, 'en'), []);
});

test('parseNotIncluded separa la etiqueta en negrita', () => {
  assert.deepEqual(C.parseNotIncluded('<strong>Notas:</strong> No fumar · Ropa cómoda'), { label: '<strong>Notas:</strong>', rest: 'No fumar · Ropa cómoda' });
  assert.deepEqual(C.parseNotIncluded('sin etiqueta'), { label: '', rest: 'sin etiqueta' });
});

test('scheduleLabel formatea el horario', () => {
  assert.equal(C.scheduleLabel({ start: '08:00', end: '12:00' }, 'es'), '8:00–12:00');
  assert.equal(C.scheduleLabel({ start: '07:30' }, 'es'), 'desde 7:30');
  assert.equal(C.scheduleLabel({ start: '07:30' }, 'en'), 'from 7:30');
  assert.equal(C.scheduleLabel(null, 'es'), '');
});

test('isValidCatalog exige meta y destinos con productos', () => {
  assert.ok(C.isValidCatalog({ meta: {}, destinations: [{ id: 'cartagena', products: [] }] }));
  assert.ok(!C.isValidCatalog(null));
  assert.ok(!C.isValidCatalog({ meta: {}, destinations: [] }));
  assert.ok(!C.isValidCatalog({ destinations: [{ id: 'x', products: [] }] }));
  assert.ok(!C.isValidCatalog({ meta: {}, destinations: [{ id: 'x' }] }));
});

test('findDestination y pageFileOf', () => {
  const cat = { meta: {}, destinations: [{ id: 'cartagena', catalog_page: 'website/cartagena.html', products: [] }] };
  assert.equal(C.findDestination(cat, 'cartagena').id, 'cartagena');
  assert.equal(C.findDestination(cat, 'sai'), null);
  assert.equal(C.pageFileOf(cat.destinations[0]), 'cartagena.html');
  assert.equal(C.pageFileOf({}), '');
});

test('slugify quita tildes y símbolos', () => {
  assert.equal(C.slugify('Guatapé & El Peñol'), 'guatape-el-penol');
});

test('catalogo.json del sitio es un catálogo válido sin datos internos', () => {
  const cat = require('../website/catalogo.json');
  assert.ok(C.isValidCatalog(cat));
  const text = JSON.stringify(cat);
  for (const forbidden of ['"neto"', '"costo_muelle"', '"costoMuelle"', '"proveedor', '"net"']) {
    assert.ok(!text.includes(forbidden), forbidden);
  }
});
