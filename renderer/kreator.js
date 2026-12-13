'use strict';
const $ = (id) => document.getElementById(id);
const kroki = [...document.querySelectorAll('.krok')];
let krok = 0;
let dane = null; // ust-dane
let wybrany = null;
const zmiany = {};

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
}
function btn(text, onClick, cls = 'ghost', title = '') {
  const b = el('button', { type: 'button', textContent: text, className: cls, title });
  b.addEventListener('click', onClick);
  return b;
}

// ---------- krok 2: czat AI
function renderCzat() {
  const GRUPY = [['agent', 'Agenci (z narzędziami i pamięcią)'], ['lokalny', 'Modele lokalne'], ['api', 'API w chmurze'], ['wlasny', 'Inne']];
  $('dostawcy').replaceChildren(...GRUPY.flatMap(([r, t]) => {
    const lista = dane.dostawcy.filter((p) => (p.rodzaj || 'api') === r);
    if (!lista.length) return [];
    return [el('h2', { className: 'grupa', textContent: t }),
      el('div', { className: 'kafle' }, ...lista.map((p) => btn(p.nazwa + (p.maKlucz ? ' ✓' : ''), () => { wybrany = p.key; renderCzat(); }, p.key === wybrany ? 'on' : '')))];
  }));
  const p = dane.dostawcy.find((x) => x.key === wybrany);
  if (!p) { $('karta').replaceChildren(); return; }
  const z = (zmiany[p.key] = zmiany[p.key] || {});
  const url = el('input', { type: 'url', value: z.baseUrl ?? p.baseUrl, placeholder: 'http://serwer:port/v1' });
  url.addEventListener('input', () => { z.baseUrl = url.value; });
  const model = el('input', { type: 'text', value: z.model ?? p.model, placeholder: 'nazwa modelu' });
  model.addEventListener('input', () => { z.model = model.value; });
  const klucz = el('input', { type: 'password', autocomplete: 'off', placeholder: p.maKlucz ? '•••••• zapisany – wpisz nowy, aby zmienić' : (p.wymagaKlucza ? 'wklej klucz API' : 'klucz (jeśli serwer wymaga)') });
  if (z.apiKey) klucz.value = z.apiKey;
  klucz.addEventListener('input', () => { z.apiKey = klucz.value; });
  const wynik = el('div', { className: 'wynik' });
  const test = btn('Sprawdź połączenie', async () => {
    wynik.className = 'wynik';
    wynik.textContent = 'Sprawdzam…';
    const r = await window.ust.test({ key: p.key, baseUrl: url.value, model: model.value, apiKey: klucz.value });
    wynik.className = `wynik ${r.ok ? 'ok' : 'zle'}`;
    wynik.textContent = r.ok ? `✓ ${r.info}` : `✗ ${r.error}`;
  });
  const extra = p.link ? [btn('Gdzie wziąć klucz ↗', () => window.ust.link(p.link))] : [];
  const pomoc = p.pomoc ? el('p', { className: 'uwaga', textContent: p.pomoc }) : el('span');
  $('karta').replaceChildren(el('div', { className: 'karta wybrany' },
    el('h3', {}, p.nazwa, el('small', { textContent: p.wymagaKlucza ? 'wymaga klucza' : 'klucz opcjonalny' })),
    el('div', { className: 'pole' }, el('label', { textContent: 'Adres' }), url),
    el('div', { className: 'pole' }, el('label', { textContent: 'Model' }), model),
    el('div', { className: 'pole' }, el('label', { textContent: 'Klucz API' }), klucz),
    el('div', { className: 'row' }, test, ...extra),
    wynik, pomoc));
}

// ---------- krok 3: aplikacje i logowania
function renderApl(s) {
  const ul = $('podlaczone');
  ul.replaceChildren(...s.aplikacje.map((a) => {
    const kids = [el('span', { className: 'nazwa', textContent: a.nazwa })];
    if (a.typ === 'web') {
      const cb = el('input', { type: 'checkbox', checked: !!a.tlo });
      cb.addEventListener('change', () => window.apl.tlo(a.id, cb.checked));
      kids.push(el('label', {}, cb, 'w tle'), btn('Zaloguj', () => window.apl.otworz(a.id), 'zaloguj'));
    } else {
      kids.push(el('span', { className: 'typ', textContent: a.typ === 'program' ? 'program' : 'aplikacja' }), btn('Otwórz', () => window.apl.otworz(a.id)));
    }
    kids.push(btn('✕', () => window.apl.usun(a.id), 'ghost', 'Odłącz'));
    return el('li', {}, ...kids);
  }));
  $('katalog').replaceChildren(...s.katalog.map((k) => btn(`+ ${k.nazwa}`, () => window.apl.zKatalogu(k.id), '')));
}

// ---------- nawigacja
function podsumowanie() {
  const p = dane.dostawcy.find((x) => x.key === wybrany);
  const z = zmiany[wybrany] || {};
  const maKlucz = p && (p.maKlucz || z.apiKey);
  return [
    `Czat: ${p ? p.nazwa : '—'}${p && p.wymagaKlucza && !maKlucz ? ' (brak klucza – czat poprosi o niego)' : ''}`,
    `Playlista: ${$('playlista').value || 'bez zmian'}`,
  ];
}
async function zapisz() {
  await window.ust.zapisz({ dostawca: wybrany, dostawcy: zmiany, playlista: $('playlista').value });
  for (const k of Object.keys(zmiany)) delete zmiany[k];
  dane = await window.ust.dane();
}
async function pokaz(n) {
  if (krok === 1 || krok === 3) await zapisz();
  krok = Math.max(0, Math.min(kroki.length - 1, n));
  kroki.forEach((k, i) => k.classList.toggle('akt', i === krok));
  [...$('kroki').children].forEach((li, i) => { li.className = i === krok ? 'akt' : i < krok ? 'zrob' : ''; });
  $('wstecz').style.visibility = krok ? 'visible' : 'hidden';
  $('dalej').textContent = krok === kroki.length - 1 ? 'Zakończ' : krok === 0 ? 'Zaczynamy' : 'Dalej';
  if (krok === 1) renderCzat();
  if (krok === kroki.length - 1) $('podsumowanie').replaceChildren(...podsumowanie().map((t) => el('li', { textContent: t })));
  window.scrollTo(0, 0);
}
$('dalej').addEventListener('click', async () => {
  if (krok === kroki.length - 1) { await zapisz(); window.kreator.koniec(); return; }
  pokaz(krok + 1);
});
$('wstecz').addEventListener('click', () => pokaz(krok - 1));
$('program').addEventListener('click', () => window.apl.program());

(async () => {
  dane = await window.ust.dane();
  wybrany = dane.dostawca;
  $('playlista').value = dane.playlista;
  $('kroki').replaceChildren(...kroki.map((k) => el('li', { textContent: k.dataset.tytul })));
  window.apl.onStan(renderApl);
  renderApl(await window.apl.stan());
  pokaz(0);
})();
