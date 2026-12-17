# Kerava Parkour, vaihe 6: radat, checkpointit ja pisteytys

Vaihe 6 tekee liikkumisesta pelin. Tarjolla on neljä rataa ajanotolla ja mitaleilla: kolme parkour-pihalla ja yksi pihalta Keravan asemalle. Radoilla on portit, joilta R jatkaa. Kaikki parkour-liikkeet antavat tyylipisteitä, ja liikkeet putkeen kasvattavat kerrointa. Ennätykset tallentuvat.

## Mitä tutkittiin

- Vaiheiden 2–5 liikkeistä tulee jo tapahtumat (`MoveEvents.action`: vault, kong, grab, wallrun …). Pisteytys ja radat voivat siksi kuunnella samaa tietoa, eikä liikeohjaimeen tarvinnut koskea.
- Tallennus (`kerava-sim:save`, versio 1) on pelaajan simulaattoritietoa. Ennätysten lisääminen siihen olisi vaatinut skeemamuutoksen ja migraation. Ennätykset tallennetaan siksi omaan avaimeensa, eikä vanha tallennus muutu.
- Oikean kartan reitti pihalta asemalle tarvitsi kävelykelpoisen polun. Pelissä on jo NPC:iden A*-reitinhaku (`nav.ts`, `npcPassable`), joten rata rakennetaan sen avulla.

## Juurisyyt

- Pelissä ei ollut tavoitetta liikkumiselle: liikkeet toimivat, mutta mikään ei mitannut tai palkinnut niitä.

## Mitä tehtiin

### Radat (`src/game/parkour/challenges.ts`)

- Rata koostuu lähdöstä, järjestyksessä läpäistävistä porteista (viimeinen on maali) ja mitaliajoista (kulta, hopea, pronssi).
- Portti on kohta pinnalla. Se läpäistään olemalla sen säteellä ja vähintään sen korkeudella. Lohkon päällä oleva portti vaatii siis kiipeämään sinne, ja seinäjuoksuportti on ilmassa seinän vieressä.
- Pihan radat (`yardCourses`) lukevat porttien korkeudet pihan oikeista lohkoista:
  - **Holvikuja**: kolme muuria peräkkäin. Kulta 2,9 s / hopea 3,6 s / pronssi 5 s.
  - **Portaat ja rako**: muuri, kaksi lohkoa ylös, alas ja rakohyppy tasolta toiselle. Kulta 10 / hopea 14 / pronssi 20 s.
  - **Seinät ja tanko**: kiipeäminen, tarttuminen 2,8 m:n reunaan, seinän ylös juokseminen, seinäjuoksu ja liuku tangon alta. Kulta 13 / hopea 18 / pronssi 26 s.
- **Asemalle!** (`townCourse`) rakennetaan kartasta pelin käynnistyessä:
  - A*-polku kulkee pihalta aseman kaupunginpuoleisen oven eteen, ja polulle tulee portti noin 35 m:n välein.
  - Oikealla kartalla matka on noin 165 m ja portteja on 6.
  - Mitaliajat lasketaan matkasta: kulta 30,3 / hopea 37,7 / pronssi 49,8 s.
  - Portit lasketaan paljaasta maasta, joten auton tai katoksen yli oikaiseminen kelpaa.
  - Jos polkua ei löydy (esimerkiksi varakartalla), rataa ei tarjota.
- Suoritus etenee näin:
  - 3 sekunnin lähtölaskenta, jonka aikana hahmo ei liiku.
  - Kello käy, ja portit lasketaan vain järjestyksessä.
  - R vie viimeiselle läpäistylle portille, ja kello käy edelleen.
  - Kaatumiset lasketaan.
  - Yli 140 m:n päähän seuraavasta portista karkaaminen tai sisätilaan meneminen keskeyttää suorituksen. Askelpalautin keskeyttää itse.

### Tyylipisteet (`src/game/parkour/flow.ts`)

- Jokaisesta liikkeestä saa pisteitä:
  - holvaus 100, kong 220, päälle nousu 60, kiipeäminen 120
  - seinälle juoksu 160, ylösnousu 80, tartunta 60
  - seinäjuoksu 180, seinästä ponnistus 160, liuku 110
  - kierähdys alastulossa 150.
- Sarja:
  - Liikkeet putkeen muodostavat sarjan, jossa kerroin kasvaa 0,25 per liike, enintään ×4.
  - Sama liike kuin jompikumpi kahdesta edellisestä antaa puolet.
  - Sarja kirjataan, kun hahmo pysähtyy hetkeksi tai liikettä ei tule 2,6 sekuntiin.
  - Kaatuminen vie koko sarjan.
- Pelkkä hyppy tai Q-kieriminen tasaisella maassa ei anna pisteitä, joten pisteitä ei voi kerätä toistamalla helppoa liikettä.
- Pisteet lasketaan myös vapaassa liikkumisessa ratojen ulkopuolella.

### Ennätykset (`src/game/parkour/records.ts`)

- Ennätykset ovat localStorage-avaimessa `kerava-parkour:records` (`{ version: 1, courses }`). Paras aika, paras tyyli ja paras mitali säilyvät kukin erikseen.
- Lukukelvoton data tulkitaan siten, ettei ennätyksiä ole. Peli ei kaadu.
- Vanha pelitallennus ei muutu, joten migraatiota ei tarvita.

### Pelissä

- `systems/useParkourChallenges.ts`:
  - tarjoaa radan, kun pelaaja seisoo lähtörenkaassa (E aloittaa)
  - pitää hahmon paikallaan lähtölaskennan ajan
  - ajaa kellon, portit ja pisteet liikeohjaimen tapahtumista
  - tallentaa ennätykset.
- `PlayerCharacter` sai kaksi uutta propsia: `onMoveEvents` (tapahtumat joka ruudulla) ja `resetPoint` (R radalla).
- `ChallengeMarkers.tsx`:
  - Lähtöpaikalla on sykkivä rengas ja kyltti, jossa on radan nimi ja "E: aloita rata".
  - Suorituksen aikana seuraava portti on kaukaa näkyvä hehkuva pylväs, sitä seuraava himmeä rengas, ja maali on kultainen.
- `hud/ChallengeHud.tsx`:
  - radan kortti: kuvaus, mitaliajat ja oma ennätys
  - iso lähtölaskenta
  - kello, portti n/N, matka ja vihje seuraavalle portille, tyylipisteet ja kaatumiset
  - tuloskortti: aika, mitali, tyylipisteet ja uusi ennätys
  - sarjan liikkeet, pisteet ja kerroin.
- Minikartta näyttää ratojen lähdöt (sininen) ja suorituksen aikana seuraavan portin (sykkivä kulta).
- Äänet: lähtö, portti ja maali käyttävät olemassa olevia ääniä.
- Ohjeet päivitettiin: alalaidan vihjerivi, päävalikon Ohjaimet (radat, tyylipisteet, R portille, kaatuminen) ja README.
- Debug-kutsut `window.__keravaCourses()` ja `__keravaRun()` (vain `?debug=1`).

## Muutetut tiedostot

- Uudet:
  - `src/game/parkour/challenges.ts`, `flow.ts`, `records.ts`, `challenges.test.ts`
  - `src/components/world/GameWorld/systems/useParkourChallenges.ts`
  - `src/components/world/ChallengeMarkers.tsx`
  - `src/components/world/GameWorld/hud/ChallengeHud.tsx`
- Muutetut:
  - `PlayerCharacter.tsx`: `onMoveEvents`, `resetPoint`
  - `GameWorld/Player.tsx`, `GameWorld/GameWorld.tsx`: kytkentä, HUD, merkit, minikartta ja liikkeen pito lähtölaskennan ajan
  - `hud/Minimap.tsx`
  - `styles/global.css`
  - `pages/GamePage.tsx`, `pages/MainMenu.tsx`, `README.md`

## Arkkitehtuuripäätökset

- Pelilogiikka (radat, suoritus, pisteet, ennätykset) on puhdasta TypeScriptiä `game/parkour`-kansiossa ja testataan ilman Reactia. Hook vain kytkee sen peliin.
- Liikeohjain ei tiedä radoista mitään. Radat kuuntelevat sen tapahtumia, joten liikkeen laatuun ei vaikuteta.
- Kaupunkirata johdetaan kartasta eikä sitä kovakoodata, joten se pysyy kävelykelpoisena myös, jos kartta muuttuu. Rata ei laajennu Savioon: se kulkee pihalta asemalle.

## Testit ja tulokset

- `npx vitest run`: 213 testiä läpi (vaihe 5: 204).
- Uudet testit:
  - Tyylipisteet: kerroin, toistosta puolet ja sarjan kirjaus pysähtyessä.
  - Kaatuminen vie sarjan, ja helppo liike ei anna pisteitä.
  - Ennätykset: paras aika, tyyli ja mitali erikseen, oma avain, lukukelvoton data.
  - Lohkon päällä olevat portit vaativat nousemaan päälle, ja seinäjuoksuportti on ilmassa.
  - Lähtölaskenta ensin, portit vain järjestyksessä, R viimeiselle portille.
  - Holvikuja juostuna oikealla liikeohjaimella: kolme holvausta ja kulta (2,5 s).
  - Kaupunkirata: polku seinän ympäri, portit alle 45 m:n välein ja jokainen väli kävelykelpoinen. Ilman polkua rataa ei synny.
  - Lähtörenkaat ovat yli 5 m:n päässä toisistaan.
- `npx tsc -b`: ei virheitä.
- Selaimessa oikealla kartalla:
  - Kaikki 4 rataa syntyivät, mukaan lukien Asemalle! (6 porttia).
  - Holvikuja ajettiin lähtörenkaasta: E, lähtölaskenta, sprintti ja kolme holvausta. Maaliaika oli 2,7 s (kulta) ja tyylipisteet 300, ja ennätys tallentui avaimeen `kerava-parkour:records`.
  - Ei sivuvirheitä.
  - Kuvat: `/mnt/project-files/screenshots/parkour-vaihe6/`.

## Suorituskyky

- Radan ja pisteiden päivitys on muutama vertailu ruudussa. HUD päivittyy 10 kertaa sekunnissa omasta ajastimestaan, ei joka ruudulla.
- Kaupunkiradan A*-haku tehdään kerran kartan latautuessa.

## Tunnetut rajoitukset

- Mitaliajat on varmistettu botilla vain Holvikujalle. Portaat ja rako, Seinät ja tanko sekä Asemalle! ovat arvioita matkan ja liikkeiden kestojen perusteella. Ne kannattaa säätää, kun ratoja on pelattu käsin (vaihe 7).
- Kaupunkiradan portit seuraavat NPC-polkua. Oikaisu esteiden yli on sallittua, mutta portin korkeus lasketaan polun maasta.
- Radan aikana E aloittaa radan vain lähtörenkaassa, mutta lähellä oleva muu kohde (ovi tms.) reagoi samaan näppäimeen. Pihalla ja lähtöpaikoilla ei ole muita kohteita.

## Suositeltu seuraava vaihe

Vaihe 7, laatukierros: koko pelin läpipeluu oikealla kartalla (kaikki radat, asema, sillat ja rinteet), mitaliaikojen säätö, suorituskyvyn mittaus ja löytyneiden virheiden korjaus.
