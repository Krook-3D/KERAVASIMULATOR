# Sprint 7 – vaihe 1: Rapier-fysiikan pohja

## Mitä tutkittiin
- **Riippuvuudet:** React 19.3, R3F 9.8, Three.js 0.187. Fysiikkakirjastoa ei ollut. Kaikki liike ja törmäykset olivat omaa koodia:
  - `groundMotion.ts` + `movementController.ts`: liikeohjain, joka kysyy maata (`GroundFn`) ja seiniä (`BlockedFn`) pystypylväinä.
  - `BuildingCollider` / `PropCollider`: 2D-ruudukot, joissa on korkeudet.
  - `physics/ragdoll.ts`: oma Verlet-ragdoll.
- **@react-three/rapier 2.2.0** on yhteensopiva (peer: React ^19, R3F ^9.0.4, three ≥ 0.159). Se käyttää sisällään `@dimforge/rapier3d-compat` 0.19.2:ta.
- **Valinta:** sama moottori (`@dimforge/rapier3d-compat`, lukittu versioon 0.19.2) otettiin käyttöön suoraan TypeScriptissä, ei @react-three/rapierin JSX-komponentteina. Syyt:
  - Kaupungin törmäysmuodot syntyvät datasta (OSM-rakennukset, rekvisiitta, sillat), eivät JSX-puusta.
  - Hahmo-ohjain ja parkour-tunnistus ajetaan vitestissä ilman selainta. Kaikki fysiikkatestit ajavat oikeaa Rapieria.
  - Fysiikka on React-tilasta irti: kiinteä 60 Hz askel akulla, viittaukset ja frame-silmukka, ei setStateä.
  - Kahta fysiikkajärjestelmää ei ole. Jos myöhemmin halutaan deklaratiivisia dynaamisia esineitä, @react-three/rapier on samaa versiota.

## Arkkitehtuuri (`src/game/physics/rapier/`)
| Tiedosto | Vastuu |
|---|---|
| `engine.ts` | Moottorin lataus kerran. Ladataan dynaamisesti omana palanaan (2,2 MB), joten aloitusbundle ei kasva. |
| `groups.ts` | Törmäysryhmät: kiinteät, maasto, pelaaja, ohjaimen kapseli, ragdoll, dynaamiset, sensorit. Kyselymaskit. |
| `materials.ts` | Fysiikkamateriaalit (asfaltti, betoni, tiili, metalli, puu, nurmi, sora, lasi, kumi, keho): kitka ja kimmoisuus. |
| `physicsWorld.ts` | Yksi maailma: laatikot, sylinterit, rakennusten pohjat särmiöinä (kovera pohja kolmioina kuperiksi paloiksi), korkeuskentät, kolmioverkot. Kiinteä askel, `alpha` interpolointia varten, `flush()` kyselyjen päivitykseen. |
| `terrainStreamer.ts` | Maa korkeuskenttinä 24 m paloissa (0,5 m välein). Korkeudet tulevat samasta maakyselystä kuin muualla pelissä. Pelaajan alla oleva pala rakennetaan heti, muut muutama rivi ruudussa. |
| `staticScene.ts` | Kaupungin kiinteät muodot samasta datasta kuin vanhat törmäystarkistukset: rakennukset, rekvisiitta, siltojen kannet. `StaticStreamer` lataa ne 32 m soluissa pelaajan ympäriltä. |
| `characterBody.ts` | Pelaajan keho: kapseli + Rapierin kinemaattinen hahmo-ohjain ja sitä seuraava kinemaattinen kappale (dynaamiset esineet ja sensorit tuntevat pelaajan). |
| `rapierSolids.ts` | Parkour-kyselyt (päälliset ja seinät) suoraan törmäysmuodoista. Holvit, reunat ja seinäjuoksut löytyvät siis samasta geometriasta, johon keho törmää. |
| `sensors.ts` | Nimetyt laukaisualueet (vyöhykkeet, portit), sisään/ulos-tapahtumat törmäystapahtumista. |
| `playerPhysics.ts` | Kokoaa ulkomaailman yhteen: `beginFrame` (striimaus) ja `endFrame` (kiinteät askeleet). |

**Liitos liikeohjaimeen:** `stepMover(…, motion)` saa askelfunktion (`MotionStepper`). Oletus on vanha `stepMotion`, jolla sisätilat toimivat edelleen. Ulkona askel on `CharacterPhysics.stepper`. Liikeohjain päättää edelleen nopeudet, tilat ja parkour-liikkeet. Rapier päättää, minne keho oikeasti pääsee.

## Hahmo-ohjain
- Kapseli 0,3 m säteellä. Korkeus vaihtuu seistessä, kyykyssä ja liukuessa (1,75 / 1,15 / 0,9 m), jalat pysyvät paikallaan.
- Maan tunnistus ja maahan kiinnitys 0,35 m (portaat, reunakivet, alamäet). Kun maa putoaa enemmän, alkaa putoaminen.
- Automaattinen askel 0,6 m, sama kuin vanha askelraja, jotta parkour-tunnistus ja keho ovat samaa mieltä siitä, mikä on maata.
- Rinteet: kiipeää 52°:een asti (vanha raja oli 1,3:n kaltevuus). Liukuu yli 62°:n rinteiltä.
- Ilmassa: lentorata säilyy. Seinä vie nopeuden seinää kohti mutta jättää seinän suuntaisen. Katto katkaisee hypyn.
- Laskeutuminen raportoidaan pystynopeuden kanssa kuten ennen, joten kovat laskeutumiset, kierähdykset ja kaatumiset toimivat ennallaan.
- Rapierin kapselia ei voi työntää seinän läpi edes 40 m/s yhdessä askeleessa: jatkuva törmäystarkistus.
- Varaverkko: jos keho löytyy alimman lattian alta, se nostetaan takaisin ja `rescues` kasvaa. Koko testiajon aikana arvo oli 0.
- Pelilliset 2D-säännöt, jotka eivät ole geometriaa (raidepohja, vesi), pätevät edelleen.

## Testit
- `npm test`: **252 testiä läpi** (ennen 215 + 37 uutta).
  - `physics/rapier/rapier.test.ts`, 20 testiä: tasamaa, rinne ylös ja alas, liian jyrkkä rinne, portaat ylös ja alas, ohut seinä suurella nopeudella, viisto seinä, hyppy ja laskeutuminen, reunalta putoaminen, katto, kyykky matalan riman alta, 2D-säännöt, kyselyjen vastaavuus vanhoihin laatikoihin, kovera rakennus, maan striimaus, kiinteiden muotojen striimaus, sillan kansi ja kannen alus, sensorit, kiinteä askel, seinään juoksu → kaatuminen → ylösnousu → ohjaus palaa, korkea pudotus.
  - `parkour/parkour.test.ts` ajetaan nyt kahdesti: vanhoilla pylväillä ja Rapierilla. Kaikki parkour-liikkeet (holvi, kong, mantle, kiipeäminen, roikkuminen, reunaa pitkin siirtyminen, seinäjuoksu, seinähyppy, liuku) menevät läpi molemmilla.
- `npx tsc -b` puhdas, `npm run build` onnistuu.
- `cd server && npm test`: 69/69 (PostgreSQL käynnissä).

## Pelitesti oikealla kartalla (Playwright + swiftshader, noin 1 fps)
- **Aurinkomäki:** 117 m sprintti rinteen yli. Keho pysyi maassa koko matkan, ja suurin ero maakyselyyn oli 3 cm.
- **Aseman maantiesilta:** 70 m sprintti sillan kannella raiteiden yllä. Korkeus pysyi 6,9–7,2 m:ssä, ilmassa ei oltu kertaakaan, eikä yhtään pelastusta tarvittu.
- **Seinät:** juoksu suoraan parkour-pihan seinään pysähtyy seinän pintaan, ja täysvauhtinen juoksu tunnelin tukimuuriin kaataa hahmon, joka nousee ylös. Keho ei kertaakaan päätynyt rakennuksen pohjan sisään.
- **Alikulut:** kahdella alikulkureitillä hahmo pysähtyi samaan kohtaan kuin vanhalla liikkeellä (`__keravaNoRapier = true`). Toisella alikululla on OSM-rakennuksen pohja, toisella muuri reitin poikki. Kyse ei ole Rapierin regressiosta, mutta asia on syytä katsoa vaiheessa 3, kun esineitä sijoitellaan.
- Sivuvirheitä (pageerror) ei tullut.

## Suorituskyky
- Koko kaupunki olisi noin 26 000 törmäysmuotoa. Ensimmäinen versio rakensi ne kaikki, ja Rapierin askel vei 1,4 ms (mitattu: aika kasvaa lineaarisesti muotojen määrän mukaan). Siksi kiinteät muodot striimataan: pelaajan ympärillä on 300–600 muotoa, ja askel on noin 0,02–0,1 ms.
- Liikeohjaimen askel Rapierilla mitattiin 0,16 ms per 1/60 s, mukana parkour-kyselyt (topBelow noin 1,8 µs, blocks noin 4,4 µs).
- Maapalan 2 401 korkeusnäytettä jaetaan noin 400 näytteeseen ruudussa, ettei mikään ruutu maksa koko palaa. Poikkeus on teleportti, jossa pala rakennetaan heti.
- Selaimessa 1 fps:n ohjelmistografiikalla (10 alivaihetta ruudussa) fysiikka vei 2–10 ms ruudussa. Normaalilla 60 fps:llä se on yksi alivaihe.
- Rapier ladataan omana palanaan, joten aloitusbundle on ennallaan (index 1,07 MB).

## Debug
- `window.__keravaPhysics()`: törmäysmuodot, ladatut solut ja palat, askeleet, pelastukset, kyselyt, ms/ruutu.
- `window.__keravaNoRapier = true` (ennen latausta): vanha liike vertailua varten.
- `window.__keravaAuto = { dirX, dirZ, sprint }`: testiautopilotti maailman suuntaan.

## Rajoitukset ja seuraava vaihe
- Kaatuminen käyttää vielä vanhaa Verlet-ragdollia (`physics/ragdoll.ts`). Vaihe 2 korvaa sen Rapierin kappaleilla ja nivelillä: 15 segmenttiä, animoitu, aktiivinen ja täysi ragdoll, sekä nousu selältä ja vatsalta.
- Pelaajan rakentamat talot lisätään maailmaan, kun ne muuttuvat (`syncHouses`). Sisätilat käyttävät vielä vanhaa liikettä.
- Harjakattoja ei voi vielä kävellä: ne ovat korkeita pylväitä kuten ennen. Kattoreitit kuuluvat vaiheeseen 3 (parkour-vyöhykkeet).

Kuvakaappaukset: `/mnt/project-files/screenshots/sprint7-vaihe1/`.
