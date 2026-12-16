# Mini-Agent: awatar na pulpit

> Od wersji 0.7.0 aplikacja nazywa się **Mini-Agent** (wcześniej Mini-Marek). Instalator usuwa starą wersję,
> a przy pierwszym starcie aplikacja przenosi ustawienia, muzykę, model i logowania z `%APPDATA%\Mini-Marek`.

Postać 3D (model GLB/FBX ze szkieletem i animacjami) chodzi po dolnej krawędzi ekranu i buja się na boki. Opiera się o krawędź monitora i robi salta.
Gdy w komputerze gra muzyka, tańczy w jej rytm. Po kliknięciu otwiera się dymek czatu, w którym odpowiada model AI jako „Mini-Agent”.

Domyślny model to `model/marek.glb`: figurka art toy z twarzą, brodą i tatuażem z grafiki z Gemini,
w koszuli bez rękawów z szelkami, pasie z ćwiekami, przetartych jeansach i glanach, ze słuchawkami na szyi.
Ma szkielet i 9 animacji: chód, bezczynność, taniec (120 BPM), salto, machanie, mówienie, spadanie,
opieranie się (ręce skrzyżowane) i zakładanie słuchawek, które odpala się przed tańcem.
Zapasowy robot (CC0) leży w `model/inne/`. Inny model wczytasz w menu w zasobniku: „Wybierz model 3D…”.

## Jak powstał model Marka

Obecna postać (`model/marek.glb`) pochodzi z gotowej, oteksturowanej bryły z generatora 3D (`postac.glb`, plik źródłowy 47 MB
nie jest w gicie: wrzuć go do `narzedzia/zrodla/postac/postac.glb`):
1. `python3 narzedzia/marek3d/postac_przygotuj.py` – zmniejsza siatkę (ok. 1 mln → 100 tys. trójkątów), robi nowe UV
   i przenosi na nie teksturę z pełnej siatki, poprawia kolory brody, włosów i nosa, ustawia bryłę w układzie szkieletu
   i przenosi wagi kości z siatki hy. Wynik: `pc_*.bin`, `pc_tekstura.jpg`. Wymaga `pip install trimesh pymeshlab xatlas`.
2. `GENERATOR=pc node narzedzia/marek3d/generuj.js` – składa `model/marek.glb` (`model_pc.js`) z animacjami.

Wcześniejszy sposób (bryła z Miora i kolory wypalane ze zdjęć) zostaje poniżej i działa z `GENERATOR=hy`.

Kształt to siatka z Miora 3D (`narzedzia/zrodla/miora/ksztalt.glb`), przygotowana przez `narzedzia/marek3d/hy_przygotuj.py`
(dopasowanie do zdjęć, UV, szkielet i wagi). Kolory są wypalane ze zdjęć widoków postaci:
0. `python3 narzedzia/marek3d/popraw_bryle.py` – poprawia siatkę: wydłuża głowę w pionie wg `Y_MAPA` (proporcje twarzy
   jak na zdjęciach), usuwa bryłę słuchawek z szyi (gładka łata biharmoniczna) i wygładza twarz, wygładza bruzdy i nozdrza w dolnej części twarzy, dopasowuje obrys głowy do zdjęć z przodu i z boku
   (bez środka twarzy) oraz spłyca oczodoły, żeby oczy nie wychodziły zmrużone. Zawsze startuje
   z `hy_pozycje_oryg.bin`/`hy_normalne_oryg.bin`, więc można go uruchamiać wielokrotnie (kroki: zmienna `KROKI`, domyślnie `123456`).
1. `python3 narzedzia/marek3d/dopasuj.py` – przesuwa piksele zdjęć tak, żeby leżały na odpowiednich miejscach siatki:
   twarz punktami charakterystycznymi (oczy, nos, usta, broda, uszy, linia włosów), ręce na widokach z boku wiersz po wierszu
   (tatuaż trafia na ramię, a nie na bok kamizelki). Wygląd ze stylizowanych widoków `styl_*` (jak na filmie z Gemini),
   postać na razie bez słuchawek (`SLUCHAWKI = False`). Wynik w `narzedzia/marek3d/dopasowane/` (nie trafia do gita),
   razem z obrazami kontrolnymi `kontrola_*.jpg` (krawędzie zdjęcia na rzucie siatki).
   Punkty twarzy są w `PUNKTY` na początku skryptu – po zmianie zdjęć trzeba je odczytać na nowo.
2. `GENERATOR=hy node narzedzia/marek3d/generuj.js` – w Chromium (Playwright) wypala teksturę 4096×4096 z 4 widoków
   (`model_hy.js`) i zapisuje `model/marek.glb` z animacjami ze `szkielet_animacje.glb`. Każdy texel bierze kolor głównie
   z widoku, na który patrzy najbardziej (bez przenikania sąsiednich zdjęć); miejsca niewidoczne na zdjęciach (spód ramienia,
   wnętrze ud) dostają kolor rozlany po siatce tej samej części ciała (bez kanciastych plam w ruchu). Parametry w adresie strony (zmienna `PARAMS`):
   `ostrosc=6` (wykładnik wagi widoku), `zrodla=stare` (pierwotne widoki), `zblizenia=1` (realistyczne zbliżenia głowy).

Starszy generator z brył (`model.js`, `tekstury.py`) zostaje w katalogu dla porównania.

## Inny model 3D (np. z Tripo3D)

1. Wygeneruj w Gemini figurę w pozie T (cała postać, przód, jednolite tło).
2. Tripo3D (tripo3d.ai): Image to 3D → Rig → Animate. Dodaj animacje: walk, idle, dance, backflip, wave, talking.
   Pobierz GLB. Tripo potrafi dać jeden plik z kilkoma animacjami.
   Zamiennik: Meshy (Image to 3D + Animate) albo model z Tripo/Meshy wgrany do Mixamo (FBX, „With Skin” dla postaci,
   „Without Skin” dla pozostałych animacji, „In Place” zaznaczone).
3. W menu w zasobniku „Wybierz model 3D…” i zaznacz wszystkie pliki naraz (postać i animacje).
   Aplikacja przeładuje się sama. Poprzedni model trafia do `model-poprzedni`.

Animacje są dobierane po nazwie klipu albo pliku: walk/chod, idle/stand, dance, flip/jump/salto, wave, talk/yes, fall, lean, headphone/sluchawki.
Gdy nazwy są inne, przypisz je w `config.json` → `model3d.animacje`, np. `"taniec": "Hip Hop Dancing.fbx"`.
Brakujące ruchy (bujanie, salto, podskoki do rytmu) program robi sam.

## Instalacja z pliku exe (Windows)

1. Uruchom `Mini-Agent-Setup-0.8.0.exe`. Instalator nie jest podpisany, więc Windows pokaże ostrzeżenie SmartScreen:
   „Więcej informacji” → „Uruchom mimo to”.
2. Instalacja idzie na konto użytkownika, bez uprawnień administratora; tworzy skrót na pulpicie i w menu Start.
3. Ustawienia, persona i muzyka są w `%APPDATA%\Mini-Agent` (w menu w zasobniku: „Otwórz folder ustawień, muzyki i modelu”).
   Po zmianie `config.json` wybierz „Uruchom ponownie (wczytaj ustawienia)”.
4. W menu w zasobniku jest też „Uruchamiaj razem z Windows”.

5. Odinstalowanie: Ustawienia → Aplikacje → Mini-Agent. Folder `%APPDATA%\Mini-Agent` zostaje (usuń ręcznie, jeśli chcesz).

Budowanie instalatora (Linux, bez Wine): `build/zbuduj-instalator.sh`, wynik w `dist/`.
electron-builder pakuje aplikację, a instalator składa `makensis` ze skryptu `build/instalator.nsi`.
Ikonę i opis pliku .exe ustawia `build/ikona-exe.js` (biblioteka resedit).

## Instalacja na Macu

Dwie paczki w `pobierz/`: `Mini-Agent-0.7.0-mac-arm64.tar.xz` (Apple Silicon: M1, M2, M3, M4) i
`Mini-Agent-0.7.0-mac-x64.tar.xz` (starsze Maki z procesorem Intel; który masz: menu  → Ten Mac → Układ/Procesor).
Aplikacja nie jest podpisana kontem Apple Developer (tylko podpis ad hoc), więc najprościej zainstalować ją w Terminalu:

```bash
tar -xJf ~/Downloads/Mini-Agent-0.7.0-mac-arm64.tar.xz -C /Applications
xattr -dr com.apple.quarantine /Applications/Mini-Agent.app
open /Applications/Mini-Agent.app
```

Mini-Agent nie ma ikony w Docku – jego ikonka jest na pasku menu u góry ekranu (i pod prawym przyciskiem na postaci).
Taniec do dźwięku z komputera wymaga zgody na nagrywanie ekranu i dźwięku (Ustawienia systemowe → Prywatność).
Zamykanie: menu → „Zamknij Mini-Agenta” albo ⌘⌥Q. Ustawienia: `~/Library/Application Support/Mini-Agent`.

Budowanie (Linux): `build/zbuduj-mac.sh` – electron-builder pakuje .app, `rcodesign` podpisuje ad hoc, wynik to tar.xz
(zip byłby większy niż limit 100 MB na plik w GitHubie). Nietestowane na prawdziwym Macu.

## Połączone aplikacje

Gmail, Kalendarz Google i inne usługi Google otwierają się w zwykłej przeglądarce: Google blokuje logowanie w oknach
wbudowanych w aplikacje („Ta przeglądarka lub aplikacja może nie być bezpieczna”). Gdy dowolna strona w Mini-Agencie
przekieruje do logowania Google (np. „Zaloguj przez Google” w ChatGPT albo YouTube Music), Mini-Agent zamyka swoje okno
i otwiera tę stronę w przeglądarce – na stałe dla tej aplikacji.

Menu (kliknięcie w postać) → sekcja „Aplikacje” → „+ Połącz…” otwiera okno **Połącz aplikacje**:
- **Dodaj z listy**: WhatsApp, Messenger, Telegram, Signal, Discord, Slack, Microsoft Teams, Outlook, Gmail,
  Kalendarz Google, Instagram, LinkedIn, X, ChatGPT, Claude, Spotify (aplikacja). Na start podłączone są 4 komunikatory.
- **Dodaj własną stronę**: nazwa + adres (np. poczta firmowa, system ticketowy).
- **Dodaj program z komputera**: dowolny .exe / skrót (Windows) albo .app (macOS).
- Na liście podłączonych: „Otwórz”, „w tle” (pilnowanie powiadomień), kolejność w menu (↑ ↓), odłączenie (✕);
  kliknięcie w nazwę pozwala ją zmienić.

Strony otwierają się w osobnych oknach z zapamiętanym logowaniem (każda aplikacja ma swoją sesję). Zamknięcie okna je
chowa. Gdy strona ma włączone „w tle”, po starcie Mini-Agenta ładuje się ukryta; nowa wiadomość = Mini-Agent macha
i mówi, ile jest nieprzeczytanych (liczba z tytułu strony, np. „(3) WhatsApp”). Signal i Spotify nie mają wersji
webowej z czatem/odtwarzaniem – otwierają się jako aplikacje. Logowanie Google bywa blokowane w aplikacjach innych niż
przeglądarka – wtedy Gmail/Kalendarz lepiej dodać jako program (skrót do Chrome) albo używać w przeglądarce.

## Playlista

**Okno „Muzyka”** (przycisk ♪ w dymku czatu albo menu → „Muzyka – wybierz, z czego gra…”): wybór źródła w jednym miejscu –
pole na link, zapisane playlisty (▶ gra, ✕ usuwa z listy), kafelki serwisów, pliki z folderu „muzyka”, przyciski
„Zatrzymaj” i „Pokaż odtwarzacz”. U góry widać, co teraz gra. Każdy wklejony link trafia na listę zapisanych.

Każdy może podpiąć swoją playlistę: skopiuj link (SoundCloud, YouTube, Mixcloud…) i wybierz w menu
„Wklej link do playlisty (ze schowka)” albo po prostu wklej link w czacie. Link zapisuje się w `config.json`
(`playlista.url`). „Graj moją playlistę” / „Zatrzymaj playlistę” w menu; „Pokaż odtwarzacz” otwiera okno odtwarzacza
(następny utwór, głośność). Gdy playlista gra, Mini-Agent tańczy (rytm z metronomu `bpm`, a na Windowsie z nasłuchu dźwięku).
Domyślnie wpisana jest playlista Marka „tech” z SoundCloud.

Obsługiwane serwisy (menu → „Muzyka z serwisu” albo link do playlisty):
- w oknie Mini-Agenta: **SoundCloud** (odtwarzacz widżet), **YouTube Music** (pełna strona, można się zalogować; link
  do playlisty od razu gra), **YouTube**, **Mixcloud**, **Bandcamp** i inne strony z muzyką. Logowanie zostaje zapamiętane;
- w swojej aplikacji albo przeglądarce: **Spotify** (link otwiera aplikację Spotify, jeśli jest zainstalowana),
  **Apple Music**, **Tidal**, **Deezer**, **Amazon Music**. Te serwisy chronią nagrania zabezpieczeniem DRM, którego
  Electron bez dodatkowej licencji nie odtworzy. Mini-Agent tańczy do nich, gdy włączone jest
  „Tańcz, gdy w komputerze gra muzyka”.

## Uruchomienie z kodu (Mac – sprawdzone na macOS 14, Apple Silicon)

Gdy paczka .app nie startuje (Gatekeeper odrzuca podpis ad hoc), działa uruchomienie z kodu – Electron pobiera się
wtedy z oficjalnego rejestru npm. Potrzebny Node.js LTS (nodejs.org). W Terminalu:

```bash
cd ~/Documents/Mini-agent-main
```

```bash
npm install
```

```bash
npm start
```

- Karta Terminala z `npm start` musi zostać otwarta, dopóki Mini-Agent ma działać.
- Druga kopia się nie uruchomi – pierwsza powie dymkiem „Już działam!”.
- Jeśli `npm install` nie pobierze Electrona, uruchom `node node_modules/electron/install.js` i jeszcze raz `npm start`.
- Klucz API najlepiej wpisać w menu → „Klucze i linki” (albo w kreatorze przy pierwszym starcie).
  Ręczna zmiana `config.json` przy działającej aplikacji też już nie ginie – aplikacja przy zapisie dołącza zmiany z dysku.
- Domyślny czat to Hermes na prywatnym serwerze Marka – na innym komputerze wybierz w kreatorze np. Gemini.

## Uruchomienie z kodu (Windows)

1. Zainstaluj Node.js LTS (nodejs.org).
2. W PowerShellu, w katalogu repozytorium:

```bash
cd projekty/awatar-pulpit
```

```bash
npm install
```

```bash
npm start
```

Ikona Mini-Agenta pojawia się w zasobniku obok zegara. Menu pod prawym przyciskiem: pogadaj, fikołek, taniec z metronomem, muzyka z folderu, taniec do dźwięku z komputera, schowaj, zamknij.

## Obsługa

Chowanie: Mini-Agent wyjmuje telefon, klika, obok otwiera się czarna dziura i do niej wskakuje. Pojawianie się (start, „Schowaj / pokaż” w zasobniku): w powietrzu otwiera się dziura i z niej wypada.

| Akcja | Efekt |
|---|---|
| kliknięcie w postać | otwiera menu w dymku: Pogadaj, Muzyka, Komunikatory (z licznikiem wiadomości), Tańcz, Fikołek, Gwiazda (sam też je robi od czasu do czasu), Odpocznij (siada po turecku i medytuje – „Wstań” kończy), Oprzyj się o krawędź (idzie do brzegu ekranu i opiera się z założonymi rękami), taniec do muzyki z komputera, Model 3D, Folder ustawień, Uruchom ponownie, Więcej opcji, Schowaj, Zamknij (Esc zamyka menu) |
| przeciągnięcie | przenosisz postać, po puszczeniu spada na pasek zadań |
| dwuklik | salto |
| prawy przycisk na postaci | menu (to samo co w zasobniku): wybór rozmówcy czatu, **Zamknij Mini-Agenta** |
| Ctrl+Alt+Q | zamyka aplikację (gdy ikona w zasobniku jest schowana pod „^”) |
| muzyka w komputerze (Windows) | po ok. sekundzie zaczyna tańczyć w rytm, po ciszy wraca do chodzenia |

Okno jest przezroczyste i przepuszcza kliknięcia wszędzie poza postacią i dymkiem, więc nie blokuje pulpitu.

## Kreator konfiguracji

Przy pierwszym uruchomieniu otwiera się kreator (później: kliknij w postać → „Konfiguracja…”):
1. **Czat AI** – z kim rozmawia czat, w grupach:
   - *agenci*: **Hermes** (port 8642, `API_SERVER_KEY`), **OpenClaw** (port 18789, włączone
     `gateway.http.endpoints.chatCompletions`, klucz = token bramki, model `openclaw/default`), **Open WebUI**
     (`/api`, klucz z Ustawienia → Konto), **AnythingLLM** (`/api/v1/openai`, model = slug przestrzeni roboczej);
   - *modele lokalne*: Ollama, LM Studio;
   - *API w chmurze*: Gemini, OpenAI, Anthropic, OpenRouter, Groq, Mistral, DeepSeek;
   - *własny serwer / agent* zgodny z OpenAI.
   Przy każdym: podpowiedź, co ustawić po stronie serwera, „Sprawdź połączenie” i „Gdzie wziąć klucz ↗”.
2. **Aplikacje** – podłączanie z listy i logowanie: „Zaloguj” otwiera okno aplikacji (np. kod QR WhatsAppa),
   logowanie zostaje zapamiętane; „w tle” = pilnowanie wiadomości. Hasła wpisuje się na stronach logowania –
   Mini-Agent ich nie widzi ani nie zapisuje.
3. **Muzyka** – link do playlisty.

## Klucze i linki (bez edycji plików)

Menu (kliknięcie w postać) → „Klucze i linki…”: wybór, z kim rozmawia czat (Hermes, Ollama, Gemini, własny serwer
zgodny z OpenAI), dla każdego adres, model i klucz API, przycisk „Sprawdź połączenie” (pyta serwer o listę modeli
i mówi, czy klucz pasuje) oraz link do playlisty. Klucze są zapisywane zaszyfrowane przez system (Windows: DPAPI,
macOS: Pęk kluczy) w `config.json` jako `apiKeyEnc` – działają tylko na tym koncie i komputerze.
Pole klucza nie pokazuje zapisanej wartości; „Usuń” kasuje klucz.

## Konfiguracja – `config.json`

- `rozmiar` – wysokość postaci w px (domyślnie 220), `predkosc` – px/s, `bpm` – tempo metronomu.
- `muzyka.plik` – ścieżka do pliku; puste = pierwszy plik z folderu `muzyka/`. `muzyka.startOd` – sekunda startu (28).
  W folderze jest `demo-150bpm.ogg`, wygenerowana pętla testowa. Własne pliki z tego folderu nie trafiają do gita.
- `nasluchSystemu` – taniec do dźwięku z komputera (Windows). YouTube od 0:28: dopisz `&t=28s` do linku.
- `czat.dostawca` – `hermes` (domyślnie), `ollama` albo `gemini`. Wszystkie używają API zgodnego z OpenAI.
  Przełączysz też w menu: prawy przycisk na postaci → „Z kim rozmawia czat” (wybór zapisuje się w config.json).
  - `hermes`: Hermes Agent na VM 102 ai-pulpit, adres `http://ai-pulpit:8642/v1` (przez Tailscale), model `hermes-agent`.
    Czat rozmawia z agentem, więc Hermes ma swoje narzędzia, pamięć i umiejętności. Odpowiedź może trwać kilka minut
    (`limitCzasuSek: 600`). Po stronie Hermesa trzeba włączyć serwer API – w `~/.hermes/.env`:
    `API_SERVER_KEY=<losowy, min. 16 znaków>` (sam klucz włącza serwer) i `API_SERVER_HOST=0.0.0.0`, potem restart bramki
    (`hermes gateway restart`). Ten sam klucz wpisz w `apiKey` w `%APPDATA%\Mini-Agent\config.json`
    albo w zmiennej `HERMES_API_KEY`. Port 8642 tylko w tailnecie, nigdy do internetu.
  - `ollama`: `http://ollama-104:11434/v1`, model `gpt-oss:20b` (LXC 104 przez Tailscale). Komputer musi być w tailnecie.
    Przy ok. 7 tok/s odpowiedź trwa kilkanaście–kilkadziesiąt sekund.
  - `gemini`: szybkie odpowiedzi; klucz z Google AI Studio w zmiennej środowiskowej `GEMINI_API_KEY`
    (`setx GEMINI_API_KEY "klucz"`, potem nowe okno terminala). Klucza nie wpisuj do plików w repo.
- `model3d`: `plik` – który plik z folderu `model` jest postacią (puste = ten z największą siatką), `obrotY` – korekta
  obrotu w stopniach, gdy model stoi tyłem lub bokiem, `bpmTanca` – tempo, w którym nagrano animację tańca (do dopasowania
  do muzyki), `predkoscChodu` – prędkość, do której pasuje animacja chodu, `ekspozycja` – jasność,
  `saltoProceduralne` – `false`, gdy model ma własną animację salta.
- `persona.md` – kim jest Mini-Agent i czego nie mówi (bez danych prywatnych, bez obietnic w imieniu Marka).

## Jak to jest zrobione

- `main.js` – Electron: przezroczyste okno na obszar roboczy ekranu, zawsze na wierzchu; przełączanie przepuszczania kliknięć
  na podstawie pozycji kursora; zapytania do modelu (strumieniowo, z procesu głównego – klucz nie trafia do strony);
  przechwytywanie dźwięku systemowego (loopback).
- `renderer/pet3d.js` – three.js (0.187, w `renderer/vendor/three`): kamera ortogonalna lekko z góry, światło kluczowe,
  kontrowe i wypełniające, cień pod stopami. Płótno WebGL wędruje razem z postacią. Animacje szkieletowe z płynnymi przejściami;
  ruch bioder w poziomie jest wycinany, bo przesuwa program. Maszyna stanów: chód, bujanie, opieranie o krawędź, salto,
  taniec, czat (machanie na powitanie), przeciąganie, spadanie.
  Rytm: filtr dolnoprzepustowy 150 Hz, obwiednia RMS, uderzenie = skok o 30% ponad średnią z ~0,75 s.
  Na pętli demo wykrywa 150 BPM co do setnej sekundy.
- Postać obraca się w stronę ruchu (model 3D), więc tatuaż zostaje na lewym ramieniu.
- `assets/` – ikony aplikacji; warstwy PNG to pozostałość wersji 2D. `narzedzia/` – skrypty Pythona (numpy, opencv, scipy) z wersji 2D:
  - `usun_lwa.py` – usuwa tatuaż z lwem z prawego ramienia (sylwetka ramienia + interpolacja Laplace'a skóry),
  - `tatuaz.py` – nakłada tusz tatuażu na lewy bark,
  - `sprite.py` – wycina postać z tła i dzieli na warstwy,
  - `demo_techno.py` – generuje pętlę testową.

## Tatuaż

Prawdziwy tatuaż: niedźwiedź i wiking w hełmie, czarno-szary, na lewym barku.
Obecny tatuaż na figurce to wersja tymczasowa, wycięta z klatki filmu Gemini (`narzedzia/zrodla/klatka_filmu_9.9s.jpg`), więc jest mało czytelny.
W modelu 3D tatuaż to naklejka (decal) na lewym barku z `narzedzia/marek3d/tatuaz.png`. Na razie to tusz z grafiki
z Gemini. Po wgraniu zbliżenia prawdziwego tatuażu wystarczy podmienić wycinek w `tekstury.py` i przebudować model.

## Ograniczenia

- Model jest złożony z brył (jak figurka z ruchomymi stawami), a nie z jednej siatki ze skórą,
  więc w łokciach i barkach widać łączenia.
- Na komputerze bez sterownika GPU WebGL działa programowo (wolniej).
- Przetestowane: podgląd w Chromium i Electron 45 na wirtualnym ekranie Linuksa (okno, czat ze strumieniowaniem, taniec, przeciąganie).
  Na Windowsie trzeba jeszcze sprawdzić przezroczystość, przepuszczanie kliknięć i nasłuch dźwięku.
- Linux: dźwięku z systemu nie da się przechwycić; zostaje metronom i muzyka z folderu.
