'use strict';
const U = window.ust;
const $ = (id) => document.getElementById(id);
let dane = null;
let wybrany = null;
const zmiany = {}; // key → { baseUrl, model, apiKey }

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
}

function linkBtn(u) {
  const b = el('button', { type: 'button', className: 'ghost', textContent: 'Gdzie wziąć klucz ↗' });
  b.addEventListener('click', () => U.link(u));
  return b;
}

function karta(p) {
  const z = (zmiany[p.key] = zmiany[p.key] || {});
  const url = el('input', { type: 'url', value: z.baseUrl ?? p.baseUrl, placeholder: 'http://serwer:port/v1' });
  url.addEventListener('input', () => { z.baseUrl = url.value; });
  const model = el('input', { type: 'text', value: z.model ?? p.model, placeholder: 'nazwa modelu' });
  model.addEventListener('input', () => { z.model = model.value; });
  const klucz = el('input', {
    type: 'password', autocomplete: 'off',
    placeholder: p.maKlucz ? (p.zEnv ? 'klucz ze zmiennej środowiskowej' : '•••••• zapisany – wpisz nowy, aby zmienić') : 'wklej klucz API',
  });
  if (z.apiKey) klucz.value = z.apiKey;
  klucz.addEventListener('input', () => { z.apiKey = klucz.value; });
  const pokaz = el('button', { type: 'button', className: 'ghost', textContent: '👁', title: 'Pokaż / ukryj' });
  pokaz.addEventListener('click', () => { klucz.type = klucz.type === 'password' ? 'text' : 'password'; });
  const usun = el('button', { type: 'button', className: 'ghost', textContent: 'Usuń', title: 'Usuń zapisany klucz' });
  usun.disabled = !p.maKlucz || p.zEnv;
  usun.addEventListener('click', () => { z.apiKey = ''; klucz.value = ''; klucz.placeholder = 'klucz zostanie usunięty po zapisaniu'; });
  const wynik = el('div', { className: 'wynik' });
  const test = el('button', { type: 'button', className: 'ghost', textContent: 'Sprawdź połączenie' });
  test.addEventListener('click', async () => {
    wynik.className = 'wynik';
    wynik.textContent = 'Sprawdzam…';
    const r = await U.test({ key: p.key, baseUrl: url.value, model: model.value, apiKey: klucz.value });
    wynik.className = `wynik ${r.ok ? 'ok' : 'zle'}`;
    wynik.textContent = r.ok ? `✓ ${r.info}` : `✗ ${r.error}`;
  });
  return el('div', { className: `karta${p.key === wybrany ? ' wybrany' : ''}`, id: `k-${p.key}` },
    el('h3', {}, p.nazwa, el('small', { textContent: p.wymagaKlucza ? 'wymaga klucza' : 'klucz opcjonalny' })),
    el('div', { className: 'pole' }, el('label', { textContent: 'Adres' }), url),
    el('div', { className: 'pole' }, el('label', { textContent: 'Model' }), model),
    el('div', { className: 'pole' }, el('label', { textContent: 'Klucz API' }), el('div', { className: 'klucz' }, klucz, pokaz, usun)),
    el('div', { className: 'row' }, test, ...(p.link ? [linkBtn(p.link)] : [])),
    ...(p.pomoc ? [el('p', { className: 'uwaga', textContent: p.pomoc })] : []),
    wynik);
}

function render() {
  $('szyfr').textContent = dane.szyfrowanie
    ? 'Klucze są zapisywane zaszyfrowane przez system (tylko na tym koncie). Nigdzie ich nie wysyłamy poza wybrany serwer.'
    : 'Uwaga: ten system nie udostępnia szyfrowania – klucze trafią do config.json jako zwykły tekst.';
  const w = $('wybor');
  w.replaceChildren(...dane.dostawcy.map((p) => {
    const b = el('button', { type: 'button', textContent: p.nazwa, className: p.key === wybrany ? 'on' : '' });
    b.addEventListener('click', () => { wybrany = p.key; render(); });
    return b;
  }));
  // karta tylko wybranego dostawcy – kafelki u góry przełączają
  $('karty').replaceChildren(...dane.dostawcy.filter((p) => p.key === wybrany).map(karta));
}

$('zapisz').addEventListener('click', async () => {
  await U.zapisz({ dostawca: wybrany, dostawcy: zmiany, playlista: $('playlista').value });
  $('zapisano').textContent = 'Zapisano ✓';
  for (const k of Object.keys(zmiany)) delete zmiany[k];
  dane = await U.dane();
  render();
  setTimeout(() => { $('zapisano').textContent = ''; }, 2500);
});

(async () => {
  dane = await U.dane();
  wybrany = dane.dostawca;
  $('playlista').value = dane.playlista;
  render();
})();
