# Kerava Parkour, vaihe 3: parkour-liikkeet

Vaihe 3 rakentuu vaiheen 2 liikeohjaimen päälle (`movementController.ts`). Uudet liikkeet ovat holvaus, kong-holvi, päälle nousu, kiipeäminen, seinän ylös juokseminen, reunaan tarttuminen, roikkuminen, sivuttain siirtyminen, ylösnousu, seinäjuoksu, seinästä ponnistus ja liuku. Kaupungissa on lisäksi kiinteitä esteitä korkeuksineen sekä parkour-piha.

## Mitä tutkittiin

- Törmäykset olivat pelkkiä 2D-pohjapiirroksia: `BuildingCollider` ja `PropCollider` vastasivat vain kysymykseen "onko tämä kohta tukossa". Esteillä ei ollut korkeutta, joten auton päälle ei voinut nousta eikä mitään voinut holvata.
- Rakennusten katot: matalissa taloissa on harjakatto (`isSmallHouse`), tasakatot ovat yleensä yli 8 metrissä.
- Esteitä parkourille: pysäköidyt autot (5 korityyppiä), bussikatokset ja niiden penkit. Matalia muureja ei OSM-datassa ollut.

## Juurisyyt

- Törmäystiedosta puuttui pystysuunta, eikä maanpinnan kysely (`ground`) tiennyt esineiden päälle seisomisesta mitään.

## Mitä tehtiin

### Kiinteät esteet korkeuksineen (`src/game/parkour/solids.ts`)

- `SolidSource`-rajapinta on kaksi kyselyä:
  - `topBelow(x, z, y, tol)`: korkein yläpinta, jolle voi astua.
  - `blocks(x, z, r, lo, hi)`: osuuko keho korkeusvälillä esteeseen.
- `BuildingCollider` ja `PropCollider` toteuttavat rajapinnan. Muodoille voi antaa ala- ja yläreunan. Vanha 2D-kysely `isBlocked` toimii kuten ennen, joten NPC:t, liikenne ja sijoittelut eivät muutu.
- `solidGround(base, solids)` lisää esteiden yläpinnat maanpintaan. `solidBlocked` tekee esteistä seiniä vain sille osalle, joka on askelta (0,6 m) korkeammalla ja kehon korkeuden alla. Maa ja seinät tulevat siis samasta datasta, eikä toista maanpintajärjestelmää synny. Maaston pohja on edelleen `groundAt` / `groundBelow`.
- `BlockedFn` sai vapaaehtoiset parametrit `y` ja `height`. Vanhat kutsujat saavat edelleen 2D-tarkistuksen.
- Kehon korkeus on 1,75 m seistessä, 1,15 m kyykyssä ja 0,9 m liukuessa.
- Keravan esteet:
  - **Autot** ovat lohkoja korin profiilin mukaan (`carSolidSections`): konepelti, tuulilasi, katto ja takaosa. Sedanin yli voi holvata, ja katolle pääsee.
  - **Bussikatokset**: seinät ylettyvät kattoon (2,46 m), katolle voi kiivetä ja katon alla voi kävellä. Penkille voi astua.
  - **Tasakatot**: rakennuksen katolle voi seistä, jos sinne pääsee. Harjakattoiset talot, asema ja vankila pysyvät umpinaisina.
  - **Parkour-piha** (`yard.ts`, `ParkourYard.tsx`) on avoimessa puistossa noin 200 m asemalta pohjoiseen. Paikka valittiin oikean kartan haulla: tasainen, ei rakennuksia, puita tai teitä 20 m säteellä, eikä tori.
    - Kolmen holvauksen rata (0,9 / 1,1 / 1,25 m) ja kong-laatikko.
    - Kahden kivuttavan lohkon portaat (1,2 ja 2,2 m).
    - 3 metrin rako kahden tason välissä.
    - Kiipeilyseinä 2,1 m, tartuttava reuna 2,8 m ja ylös juostava seinä 3,3 m.
    - 18 m pitkä seinäjuoksumuuri ja liukutanko 1,0 m korkeudella.
    - Kyltti kertoo mihin mikin este on.
    - Puut, tontit, löydöt ja grillipaikat pidetään poissa pihalta.

### Esteiden tunnistus (`src/game/parkour/sense.ts`)

- `senseAhead` katsoo liikesuuntaan ja palauttaa:
  - esteen etäisyyden ja korkeuden jaloista mitattuna,
  - syvyyden, eli kuinka pitkälle yläpinta jatkuu,
  - onko päällä tilaa seistä,
  - vapaan alastulopaikan takana.

  Tunnistus käyttää samoja `ground`- ja `blocked`-kyselyjä kuin liike.
- `wallNormal` kertoo, mihin suuntaan vieressä oleva seinä osoittaa. Se tutkii 16 suuntaa rinnan korkeudelta.

### Liikkeet (`src/game/parkour/moves.ts`, kytkentä `movementController.ts`)

Liikkeet ovat lyhyitä polkuja kahden tarkistetun pisteen välillä, ei vapaata fysiikkaa. Siksi ne eivät mene seinän sisään. Space on kontekstuaalinen: maassa este edessä ratkaisee, mitä tapahtuu.

| Este (korkeus jaloista) | Liike |
| --- | --- |
| 0,6–1,35 m, ohut (≤ 1,8 m), alastulopaikka takana, vauhti ≥ 2,5 m/s | **Holvaus**: vauhdista jää 93 %. **F + yli 6 m/s**: kong-holvi, vauhdista jää 103 % |
| 0,6–1,35 m, paksu tai hidas vauhti | **Päälle nousu** |
| 1,35–2,4 m, tilaa päällä | **Kiipeäminen** (vetäminen ja nousu) |
| 2,4–3,7 m, vauhti ≥ 4 m/s | **Seinän ylös juokseminen** reunalle roikkumaan |
| muu | tavallinen hyppy |

- **Ilmassa:**
  - Kädet tarttuvat reunaan itsestään, jos reuna on 1,15–2,35 m jalkojen yläpuolella, päällä on tilaa ja jalat jäävät irti maasta.
  - Matalamman yläpinnan, jota hyppy ei aivan ylitä, hahmo nousee päälle itse.
- **Roikkuminen:**
  - Space tai W (0,25 s jälkeen): ylösnousu.
  - A/D: siirtyminen sivuttain, joka pysähtyy reunan loppuun.
  - C: irti.
  - S + Space: ponnistus taaksepäin.
- **Seinäjuoksu:**
  - Alkaa, kun hyppää Shift pohjassa vähintään 5 m/s ja juoksee seinän suuntaisesti (enintään 40°).
  - Nousee 2,6 m/s ja kestää enintään 0,9 s painovoimalla 6 m/s².
  - Space ponnistaa irti eteen ja ulos.
  - Kaksi seinäjuoksua per hyppy.
- **Seinästä ponnistus:** Space ilmassa seinää vasten heijastaa vauhdin seinästä poispäin ja nostaa 5,6 m/s. Enintään kolme kertaa ennen maahan osumista.
- **Liuku:**
  - Alkaa C:stä vähintään 5,5 m/s vauhdissa. Keho on 0,9 m korkea.
  - Kitka on 4,2 m/s², ja alamäki pitää liukua yllä.
  - Loppuu 1,2 s jälkeen, kun vauhti putoaa alle 2,4 m/s tai C päästetään.
  - Matalan esteen alla hahmo jää kyykkyyn, kunnes tilaa on seistä.
- **Äänet:** kädet osuvat (`vault`), reunaan tarttuminen (`grab`), kengät seinällä (`wallStep`) ja liuku (`slide`). Kaikki on syntetisoitu kuten muutkin äänet.
- **Asennot:** perusasennot roikkumiselle, kiipeämiselle, holvaukselle, kong-holville, liu'ulle ja seinäjuoksun kallistukselle (`animate.ts`). Kunnollinen animaatio tulee vaiheessa 4.

## Muutetut tiedostot

- Uudet: `src/game/parkour/solids.ts`, `sense.ts`, `moves.ts` ja `yard.ts`, joilla on testit `parkour.test.ts` ja `yard.test.ts`. Lisäksi `src/components/world/ParkourYard.tsx`.
- `src/game/movement/movementController.ts` (uudet tilat ja liikkeet) ja `groundMotion.ts` (`BlockedFn` y/height).
- `src/game/world/collision.ts` ja `propCollider.ts` (korkeudet) sekä `geometry.ts` (`isSmallHouse` vietiin ulos).
- `src/components/world/GameWorld/useWorldSetup.ts`: esteet, piha ja poissulkemiset. Myös `GameMap.tsx`, `GameWorld.tsx`, `Player.tsx` ja `useDebugHook.ts` (`__kerava.setup`).
- `src/components/world/PlayerCharacter.tsx`: esteet, F, äänet ja asennot. Lisäksi `controls.ts` (F) ja `vehicles/carBodies.ts` (`carSolidSections`).
- `src/components/world/humanoid/animate.ts`: asennot.
- `src/audio/sounds.ts`: 4 ääntä.
- Ohjeet: `GamePage.tsx`, `MainMenu.tsx` ja `README.md`.

## Arkkitehtuuripäätökset

- Liikkeet tunnistetaan samoilla `ground`- ja `blocked`-funktioilla kuin kävely. Erillistä esteluetteloa liikkeille ei ole, joten kaikki millä on korkeus toimii automaattisesti, myös tulevat esteet.
- Liikkeet ovat tarkistettuja polkuja, eivät fysiikkaa. Holvaus tarkistaa alastulopaikan ja kiipeäminen tilan päällä ennen kuin liike alkaa.
- Kaikki puhtaana TypeScriptinä `src/game/parkour/`. React-komponentti vain välittää esteet ja näppäimet.
- Fysiikkakirjastoa ei tarvittu. Tallennus ei muuttunut.

## Testit ja tulokset

- `npx vitest run`: **187 testiä läpi**. Vaiheen 2 lopussa testejä oli 166, eli uusia on 21.
  - `parkour.test.ts` (17): esteet maana ja seininä, ylhäällä olevan esteen alitus, tunnistuksen korkeus/syvyys/alastulo, seinän suunta, holvaus pitää vauhdin, keho pysyy esteen yläpuolella koko holvauksen, kong pitää enemmän vauhtia, ilman Spacea seinä pysäyttää, päälle nousu, kiipeäminen 2 m seinälle, seinän ylös juokseminen roikkumaan ja ylösnousu, reunaan tarttuminen ja irti päästäminen, sivuttain siirtyminen loppuu reunan päähän, seinäjuoksu ja sen loppuminen, seinästä ponnistus, liuku tangon ali (seisten ei pääse) ja liu'un loppuminen.
  - `yard.test.ts` (4): pihan esteet ovat pihalla eivätkä ole päällekkäin, korkeudet sopivat liikkeisiin, holvausradan voi juosta kolmella holvauksella ja portaat nousevat kahdella päälle nousulla.
- `npx tsc -b`: puhdas.
- Selaintesti oikealla kartalla (Playwright, pihalla, hidastettuna `__keravaSlow`-asetuksella, koska pilviselain pyörii noin 1,3 fps):
  - holvausradan kolme holvausta peräkkäin juoksuvauhdissa (8,3 m/s ennen ja jälkeen),
  - kiipeäminen 2,1 m seinälle,
  - hyppy 2,8 m reunaan, roikkuminen ja Space ylös,
  - seinäjuoksu muurin vieressä.
  - Sivun virheitä ei ollut.
- Kuvat: `/mnt/project-files/screenshots/parkour-vaihe3/`.

## Suorituskyky

- Liikeohjaimen askel pihalla esteiden kanssa kestää noin 4 µs ruutua kohden (vaiheessa 2 tyhjällä maalla 1,3 µs). Tunnistus ajetaan vain, kun Space painetaan tai kun seinä on aivan vieressä ilmassa.
- Esteiden kyselyt ovat ruudukkoindeksissä (rakennukset 25 m, esineet 8 m). Autoja on enintään 260, ja niissä on 6–8 lohkoa.
- Pihan 15 lohkoa piirretään 15 meshinä, joilla on omat värit pinnan mukaan.

## Tunnetut rajoitukset

- **Space-ajoitus hitaalla koneella:** jos ruudunpäivitys on hyvin matala (alle 10 fps), juostessa painettu Space voi ehtiä seinään asti ennen kuin painallus luetaan. Silloin tulee päälle nousu holvauksen sijaan. Normaalilla ruudunpäivityksellä ongelmaa ei ole.
- **Asennot:** liikkeiden asennot ovat yksinkertaisia (vaihe 4). Seinäjuoksun kallistus ja kädet esteellä eivät vielä ole tarkasti oikeissa kohdissa.
- **Rakennukset:** harjakattoisten talojen ja yli 3,7 m seinien päälle ei pääse. Tasakatot ovat yleensä liian korkealla.
- **Sivuttain siirtyminen:** toimii vain suoralla reunalla, ei kulman ympäri.
- **Muut kohteet:** junalla ja raiteilla ei ole parkour-esteitä (raiteet ovat kiellettyä aluetta kuten ennen). Kaiteet, aidat ja penkit puistoissa puuttuvat, koska OSM-datassa niitä ei ole.
- **NPC:t** kiertävät pihan esteet 2D-törmäyksellä. Ne eivät kiipeä.

## Suositeltu seuraava vaihe

Vaihe 4, animaatiouudistus. Kunnolliset siirtymät tilojen välillä, jalat oikeassa kohdassa (ei liukumista), kädet esteen päällä holvauksessa, seinäjuoksun askeleet seinällä, ponnistus- ja alastuloasennot sekä pään ja katseen suunta.
