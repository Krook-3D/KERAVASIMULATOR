# Kerava Parkour, vaihe 2: uusi liikeohjain

Tämä raportti kertoo, mitä vaiheessa 2 tehtiin. Vaihe rakentuu vaiheen 1 maastoliikkeen (`groundMotion.ts`) päälle.

## Mitä tutkittiin

- Vanha liike: `PlayerCharacter.tsx` antoi `stepMotion`ille joka ruudussa suunnan ja vakionopeuden 7 m/s. Vauhti oli siis heti täysi ja loppui heti, käännös oli välitön ja ilmassa ei voinut ohjata. Hyppy oli aina saman korkuinen. Alastulot olivat kaikki samanlaisia, ja Shift-kieriminen oli oma erillinen ajastimensa.
- Näppäimet: `CameraRig.tsx` seurasi vain liikenäppäimiä, joten pohjassa pidettäviä muuntimia (Shift, Ctrl, välilyönti) ei voinut lukea.
- Animaatio: askeltahti oli kiinteä (11 rad/s riippumatta vauhdista), eikä vartalo kallistunut vauhdin mukaan.

## Juurisyyt

- Liikkeellä ei ollut omaa tilaa (nopeus, suunta, tila). Siksi kiihtyvyyttä, liikemäärää tai tilakonetta ei voinut rakentaa ilman uutta kerrosta.
- Pohjassa pidettäviä näppäimiä ei seurattu.

## Mitä tehtiin

### Liikeohjain `src/game/movement/movementController.ts`

Puhdas ja deterministinen tilakone: syöte ja aika-askel sisään, tila ulos. Pitkät ruudut pilkotaan sisällä enintään 1/60 s paloiksi, joten tulos ei riipu ruudunpäivitysnopeudesta.

- **Tilat:** `idle`, `walk`, `jog`, `sprint`, `crouch`, `skid`, `jump`, `fall`, `land`, `roll`. Vaiheen 3 parkour-liikkeet kytketään näihin.
- **Vauhti:** kävely 2,2 m/s, hölkkä 5,6 m/s (oletus), juoksu 8,4 m/s (Shift) ja kyykky 2,0 m/s.
  - Kiihtyvyys on nopea lähdössä (18 m/s²) ja hiipuu kohti huippua (3 m/s²). Hölkkävauhti tulee noin 0,35 sekunnissa, täysi juoksu noin 0,8 sekunnissa.
  - Hidastuvuus on 20 m/s². Täydestä juoksusta pysähtyy 1–2,5 metrissä.
- **Käännökset:** kävellessä käännös on terävä (14 rad/s), juostessa leveä (4,2 rad/s). Jyrkkä käännös syö vähän vauhtia.
- **Luisto:** yli 126° suunnanvaihto yli 5 m/s vauhdissa jarruttaa ensin luistaen (`skid`, 30 m/s²) ja kääntyy vasta sitten. Kävelyvauhdissa käännös tehdään paikallaan.
- **Hyppy:**
  - Lähtönopeus on 5,4 m/s, ja juoksusta lähtiessä +0,5 m/s.
  - Ylös mentäessä painovoima on 16 m/s², alas 21 m/s², jolloin pudotus tuntuu painavammalta.
  - Hypyn korkeus vaihtelee: kun napin päästää irti nousun aikana, loppunousu leikkautuu puoleen. Täysi hyppy on noin 0,9 m, napautus noin puolet siitä.
  - Juoksuhyppy kantaa 5–7,5 m ja ylittää 4 metrin raon. Hölkkähyppy ei ylitä sitä.
- **Armonajat:** hyppy kelpaa vielä 0,12 s reunalta putoamisen jälkeen ("coyote"). Ennen maahantuloa painettu hyppy muistetaan 0,15 s ("buffer").
- **Ilmaohjaus:** ilmassa voi ohjata 5 m/s² kohti haluttua suuntaa. Ohjaus ei kuitenkaan nosta vauhtia yli lähtövauhdin (tai 5,6 m/s), joten paikaltaan ei voi "uida" pitkälle eikä juoksuhyppyä voi pysäyttää ilmassa.
- **Alastulot:**
  - Pehmeä (alle 9,5 m/s): vauhdista jää 92 %.
  - Kova (9,5–15 m/s, noin 2,2–5,4 m pudotus): vauhdista jää 45 %, ja toipumiseen menee 0,32 s 35 %:n vauhdilla.
  - Erittäin kova (yli 15 m/s): vauhdista jää 10 %, ja toipumiseen menee 0,8 s.
- **Kieriminen (Q):** kestää 0,6 s ja vauhti on vähintään 5,2 m/s. Kun Q:ta painaa enintään 0,25 s ennen maahantuloa, kieriminen ottaa alastulon vastaan: vauhti säilyy eikä tule kompastumista. Kierimisestä noustaan hölkkään tai juoksuun.
- **Seinä:** seinään juostessa vauhti katoaa siltä osin kuin liike estyi. Seinän suuntainen liukuminen toimii kuten vaiheessa 1.
- **Kohteeseen käveleminen (E):** pysähtyy kohteeseen ylittämättä sitä ja hidastaa viimeisillä metreillä.

`groundMotion.ts` sai kaksi lisäkenttää: `vel` (ohjaimen oma vaakanopeus) ja `gravity`. Maahan kiinnitys, askelraja, rinteet ja kerrokset sillan alla ovat edelleen vaiheen 1 koodia, eli `groundAt`/`groundBelow` on ainoa maanpinnan lähde.

### Animaation perusteet `src/game/movement/gait.ts`

- Askeltahti seuraa vauhtia: noin 2 askelta sekunnissa kävellessä, 3 hölkässä ja 3,9 juostessa. Askeleen pituus kasvaa vauhdin mukana. Askeläänet seuraavat samaa tahtia.
- Juostessa vartalo nojaa eteen. Kiihdyttäessä nojaus kasvaa ja jarruttaessa vartalo nojaa taakse. Luistossa vartalo nojaa taakse ja jalat ovat koukussa.
- Kyykyssä lantio laskee 0,26 m ja polvet koukistuvat jalkojen pysyessä maassa. `footPlacement` sai tätä varten `crouch`-parametrin, joka käyttää samaa jalkojen IK:ta kuin rinteet.
- Alastulossa jalat joustavat: lantio notkahtaa nopeasti ja nousee takaisin. Kova alastulo painuu syvemmälle ja pysyy alhaalla toipumisen ajan.

Täysi animaatiouudistus kuuluu vaiheeseen 4. Nämä luvut ovat sen pohja.

### Näppäimet

| Näppäin | Toiminto |
| --- | --- |
| WASD / nuolet | Liiku (hölkkä) |
| Shift pohjassa | Juoksu täysillä |
| Välilyönti | Hyppy, pohjassa pidettynä korkeampi |
| C (tai Ctrl) | Kyykky |
| Q | Kieriminen, myös alastulon vastaanotto |
| R | Paluu viimeiseen tasaiseen kohtaan |

- `controls.ts`: `keyName` tallentaa Shiftin, Ctrl:n, C:n ja välilyönnin fyysisen näppäinkoodin mukaan. `heldMods` lukee ne.
- `CameraRig.tsx` estää Ctrl+liikenäppäin-yhdistelmien selainpikakomennot (Ctrl+D, Ctrl+S…). Ctrl+W:tä selain ei anna estää, joten ohjeissa suositellaan C:tä.
- Ohjeet on päivitetty pelin vihjeriville (`GamePage.tsx`), päävalikon Ohjaimet-ikkunaan (`MainMenu.tsx`) ja README:hen.
- R muistaa paikan puolen sekunnin välein, kun hahmo on ollut maassa vakaasti vähintään 0,3 s. Kun hahmo putoaa jostain, R palauttaa siis pudotusta edeltävään kohtaan.

## Muutetut tiedostot

- Uudet: `src/game/movement/movementController.ts` (+ testi), `src/game/movement/gait.ts` (+ testi).
- `src/game/movement/groundMotion.ts`: `vel` ja `gravity`.
- `src/game/movement/footPlacement.ts` (+ testi): `crouch`.
- `src/components/world/PlayerCharacter.tsx`: käyttää ohjainta. Vanha Shift-kierimisen ajastin ja vakionopeus poistettiin. Lisäksi `?debug=1` → `window.__keravaMove()`.
- `src/components/world/controls.ts`, `CameraRig.tsx`: pohjassa pidettävät näppäimet.
- `src/pages/GamePage.tsx`, `src/pages/MainMenu.tsx`, `README.md`: ohjeet.
- `server/src/presence/world.ts`: vain kommentti. Palvelimen nopeusraja 10 m/s × 1,25 riittää juoksuun (8,4) ja kierimiseen (enintään 8,9).

## Arkkitehtuuripäätökset

- Ohjain on puhdas moduuli, joka ei käytä Reactia eikä three.js:ää. Komponentti vain lukee näppäimet ja kirjoittaa asennon. Näin ohjain on testattavissa ja tulos on sama joka koneella.
- Ohjain ei tee omaa maanpintalaskentaa, vaan kulkee `stepMotion`in kautta. Liikemäärä ja ilmaohjaus annetaan `vel`-kentässä.
- Tila on yksi merkkijono, jonka aika kulkee mukana (`stateTime`). Vaiheen 3 liikkeet (holvaus, seinäjuoksu, kiipeäminen) lisätään uusina tiloina samaan koneeseen.
- Uutta fysiikkakirjastoa ei tarvittu.
- Tallennus ei muuttunut: ohjaimen tila ei tallennu, ja sijainti tallentuu kuten ennen.

## Testit ja tulokset

- `npx vitest run`: **166 testiä läpi**. Lähtötaso oli 139, uusia testejä on 27.
  - `movementController.test.ts` (23): kiihtyvyyskäyrä, huippuvauhti ei ylity, pysähtymismatka, käännössäde vauhdin mukaan, luisto ja käännös kävellen, seinä syö vauhdin, juoksuhyppy pidempi kuin hölkkähyppy, vaihteleva korkeus, buffer, liian aikaisen painalluksen hylkäys, coyote (50 ms kelpaa, 250 ms ei), ilmaohjauksen rajat, 4 metrin rako, pehmeä, kova ja erittäin kova alastulo, kieriminen alastulossa, kieriminen maasta, kyykky, tilat vauhdin mukaan, kohteeseen pysähtyminen, ja sama lopputulos 30, 60 ja 144 fps:llä sekä 10 fps:n nykäyksessä.
  - `gait.test.ts` (3) ja `footPlacement.test.ts` (+1): kyykky pitää jalat maassa.
- `npx tsc -b`: puhdas (strict).
- Selaintesti (Playwright, swiftshader, oikea Kerava-kartta, aseman edusta):
  - Hölkkä 5,6 m/s, juoksu kiihtyi 7,2 → 8,2 → 8,4 m/s.
  - Juoksuhyppy irtosi maasta ja laskeutui juoksuun.
  - Kieriminen juoksusta jatkui juoksuna (8,4 m/s).
  - Kyykky 2,0 m/s, pysähdys ja R toimivat.
  - Sivun virheitä ei ollut.
  - Kuvat: `/mnt/project-files/screenshots/parkour-vaihe2/` (sprintti-sivulta, kyykky).

## Suorituskyky

- Ohjaimen askel maksaa noin 1,3 µs ruutua kohden analyyttisellä maalla mitattuna. Oikealla maastolla aikaa vievät samat maastokyselyt kuin vaiheessa 1, eikä niiden määrä kasvanut merkittävästi.
- Pitkä ruutu pilkotaan enintään 10 palaan, ja yli 0,2 s ruudut rajataan. Hidas kone pelaa siis hitaammin mutta samalla tavalla eikä hyppää reunojen yli.
- Swiftshader-selaimessa (ohjelmistorenderöinti) peli pyöri noin 1,3 fps:llä kuten ennenkin. Grafiikkaan ei koskettu.

## Tunnetut rajoitukset

- Ctrl+W sulkee selaimen välilehden, eikä sitä voi estää. Kyykkyyn kannattaa käyttää C:tä.
- Animaatio on vielä vanha proseduraalinen runko uusilla luvuilla. Jalkojen liukuminen maata vasten suurilla vauhdeilla, kunnollinen hyppyyn ponnistus ja luistoasento kuuluvat vaiheeseen 4.
- Kova alastulo hidastaa, mutta hahmo ei vielä horju eikä kaadu. Kaatuminen ja ragdoll kuuluvat vaiheeseen 5.
- Ilmassa seinään osuminen pysäyttää vaakaliikkeen kokonaan. Seinästä ponnistus tulee vaiheessa 3.
- R palaa vain saman käynnin aikana muistettuun paikkaan, eikä paikka tallennu.
- Ruudunpäivitysnopeuden vaikutus on pieni mutta ei nolla: 30 ja 60 fps:n juoksuhyppy päättyy alle 0,35 m:n päähän toisistaan.
- Arvot on viritetty testien ja laskelmien perusteella. Kunnollinen tuntumatesti vaatii pelaamista omalla koneella oikealla ruudunpäivityksellä.

## Suositeltu seuraava vaihe

Vaihe 3, parkour-liikkeet: holvaus matalan esteen yli juoksusta, kiipeäminen reunalle (tarttuminen ja ylösveto), seinästä ponnistus, lyhyt seinäjuoksu ja liuku (Ctrl/C juoksusta). Ensin tarvitaan esteiden tunnistus: matalat esteet, reunat ja seinät hahmon edessä rakennusten ja katukalusteiden törmäysdatasta. Ennen sitä kannattaa kokeilla tämän vaiheen tuntumaa omalla koneella ja kertoa, onko vauhti, hyppy tai käännös liian nopea tai hidas. Arvot ovat yhdessä paikassa (`PARKOUR` tiedostossa `movementController.ts`), joten niitä on helppo säätää.
