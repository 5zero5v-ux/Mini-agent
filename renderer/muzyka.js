'use strict';
const M = window.muzyka;
const $ = (id) => document.getElementById(id);

function render(s) {
  const teraz = $('teraz');
  teraz.textContent = s.teraz ? `${s.gra || s.folder ? 'Gra' : 'Wybrane'}: ${s.teraz}` : 'Cisza.';
  teraz.classList.toggle('gra', !!(s.gra || s.folder));
  $('stop').disabled = !(s.otwarte || s.folder);
  $('pokaz').disabled = !s.otwarte;
  $('folder').classList.toggle('on', !!s.folder);
  $('folder').textContent = s.folder ? 'Gra folder „muzyka” – wyłącz' : 'Graj z folderu „muzyka”';

  const ul = $('zapisane');
  ul.textContent = '';
  if (!s.zapisane.length) {
    const li = document.createElement('li');
    li.className = 'pusto';
    li.textContent = 'Jeszcze nic – wklej link powyżej.';
    ul.append(li);
  }
  for (const z of s.zapisane) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = z.nazwa;
    name.title = z.url;
    name.addEventListener('click', () => play(z.url));
    const graj = document.createElement('button');
    graj.textContent = '▶';
    graj.title = 'Graj';
    graj.addEventListener('click', () => play(z.url));
    const usun = document.createElement('button');
    usun.className = 'ghost';
    usun.textContent = '✕';
    usun.title = 'Usuń z listy';
    usun.addEventListener('click', () => M.usun(z.url));
    li.append(name, graj, usun);
    ul.append(li);
  }

  const k = $('serwisy');
  k.textContent = '';
  for (const sv of s.serwisy) {
    const b = document.createElement('button');
    b.textContent = sv.zewn ? `${sv.nazwa} *` : sv.nazwa;
    b.addEventListener('click', () => play(sv.url));
    k.append(b);
  }
}

async function play(url) {
  $('blad').textContent = '';
  const r = await M.graj(url);
  if (r && !r.ok) $('blad').textContent = r.error;
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('link').value.trim();
  if (!v) return;
  await play(v);
  $('link').value = '';
});
$('stop').addEventListener('click', async () => { const s = await M.stan(); if (s.folder) M.folder(false); M.stop(); });
$('pokaz').addEventListener('click', () => M.odtwarzacz());
$('folder').addEventListener('click', async () => { const s = await M.stan(); M.folder(!s.folder); });
$('otworzFolder').addEventListener('click', () => M.otworzFolder());

M.onStan(render);
M.stan().then(render);
