'use strict';
const A = window.apl;
const $ = (id) => document.getElementById(id);
const TYP = { web: 'strona', program: 'program', link: 'aplikacja' };

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
}
function btn(text, title, onClick, cls = 'ghost') {
  const b = el('button', { type: 'button', textContent: text, title, className: cls });
  b.addEventListener('click', onClick);
  return b;
}

function render(s) {
  const ul = $('lista');
  ul.replaceChildren();
  if (!s.aplikacje.length) ul.append(el('li', { className: 'pusto', textContent: 'Nic nie jest podłączone – dodaj coś poniżej.' }));
  s.aplikacje.forEach((a, i) => {
    const nazwa = el('span', { className: 'nazwa', textContent: a.nazwa, title: a.url || a.sciezka || '' });
    nazwa.contentEditable = 'true';
    nazwa.spellcheck = false;
    nazwa.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); nazwa.blur(); } });
    nazwa.addEventListener('blur', () => { if (nazwa.textContent.trim() !== a.nazwa) A.nazwa(a.id, nazwa.textContent); });
    const kids = [nazwa];
    if (a.n) kids.push(el('span', { className: 'licznik', textContent: a.n }));
    kids.push(el('span', { className: 'typ', textContent: TYP[a.typ] || a.typ }));
    if (a.typ === 'web') {
      const cb = el('input', { type: 'checkbox', checked: !!a.tlo });
      cb.addEventListener('change', () => A.tlo(a.id, cb.checked));
      kids.push(el('label', { title: 'Pilnuj powiadomień w tle' }, cb, 'w tle'));
    }
    const gora = btn('↑', 'Wyżej w menu', () => A.przesun(a.id, -1));
    gora.disabled = i === 0;
    const dol = btn('↓', 'Niżej w menu', () => A.przesun(a.id, 1));
    dol.disabled = i === s.aplikacje.length - 1;
    kids.push(btn('Otwórz', 'Otwórz teraz', () => A.otworz(a.id), ''), gora, dol, btn('✕', 'Odłącz', () => A.usun(a.id)));
    ul.append(el('li', {}, ...kids));
  });

  $('katalog').replaceChildren(...s.katalog.map((k) => btn(`+ ${k.nazwa}`, k.url, () => A.zKatalogu(k.id), '')));
  if (!s.katalog.length) $('katalog').append(el('span', { className: 'uwaga', textContent: 'Wszystko z listy jest już podłączone.' }));
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('blad').textContent = '';
  const r = await A.strona({ nazwa: $('nazwa').value, url: $('url').value });
  if (!r.ok) { $('blad').textContent = r.error; return; }
  $('nazwa').value = '';
  $('url').value = '';
});
$('program').addEventListener('click', () => A.program());

A.onStan(render);
A.stan().then(render);
