# Kerava Parkour, vaihe 5: fysiikka ja ragdoll

Vaihe 5 tuo hahmolle fyysisen kaatumisen. Liian kova pudotus tai täysillä seinään juokseminen kaataa hahmon maahan ragdollina. Kun keho on pysähtynyt, hahmo nousee animaatiolla ylös ja ohjaus palaa pelaajalle. Hahmo on veltto vain kaatumisen ajan, ei koskaan pysyvästi.

## Mitä tutkittiin

- Vaiheessa 2 erittäin kova laskeutuminen (yli 15 m/s eli noin 5,4 m:n pudotus) jähmetti hahmon 0,8 sekunniksi ilman mitään näkyvää. Seinään juokseminen täysillä vain pysäytti hahmon.
- Fysiikkakirjastoja (Rapier, cannon-es) harkittiin. Ne olisivat tuoneet toisen törmäysmaailman, joka pitäisi pitää samassa tahdissa maaston, siltojen, rakennusten ja vaiheen 3 esteiden kanssa. Kaatuvaan ihmiseen riittää pieni oma ragdoll, joka käyttää pelin omaa maanpintaa ja seiniä. Spesifikaation mukaisesti isoa riippuvuutta ei lisätty.

## Juurisyyt

- Liikeohjaimessa ei ollut tilaa sille, että keho on maassa, eikä animaatiossa ollut ylösnousua. Siksi kovan iskun seuraus oli pelkkä hidastus.

## Mitä tehtiin

### Ragdoll (`src/game/physics/ragdoll.ts`)

- Verlet-hiukkasragdoll, jossa on yksi hiukkanen jokaista luurangon niveltä kohti (17 kpl).
- Rajoitteet:
  - Luut pitävät pituutensa, ja tukipalkit pitävät vartalon jäykkänä laatikkona.
  - Raajat eivät taitu kokonaan kiinni, eikä pää painu rintaan.
  - Polvet taipuvat vain eteen ja kyynärpäät vain taakse (sarana).
- Törmäykset käyttävät samaa maanpintafunktiota ja samoja seiniä kuin pelaaja: maasto, sillat ja vaiheen 3 kiinteät esteet. Toista törmäysjärjestelmää ei ole. Maassa ei pomppaa, ja kitka pysäyttää liukumisen.
- Simulointi etenee kiinteinä 1/120 s:n askelina, joten tulos ei riipu ruudunpäivitystahdista.
- `ragdollPose` muuttaa hiukkaset takaisin luiden kulmiksi. Lantion, rinnan ja kaulan asento lasketaan vartalon kolmioista, raajat kääntämällä lepoasennon luu nykyiseen suuntaan. Skinnattu mesh seuraa ragdollia sellaisenaan.
- Ragdoll aloitetaan siitä asennosta, joka hahmolla oli kaatumishetkellä. Kaatumisen alussa ei siis tule nykäystä.

### Kaatuminen liikeohjaimessa (`movementController.ts`)

- Uudet tilat ovat `tumble` (maassa, fysiikka liikuttaa) ja `getup` (nousee ylös, 1,4 s).
- Mikä kaataa:
  - **Erittäin kova laskeutuminen** (yli 15 m/s) ilman kierähdystä. Keho jatkaa vähän vauhdin suuntaan ja kaatuu eteenpäin. Q-kierähdys ottaa laskeutumisen edelleen vastaan ilman kaatumista, ja kova laskeutuminen (9,5–15 m/s) on yhä pelkkä horjahdus.
  - **Täysillä seinään** (yli 6,5 m/s vauhtia menee kerralla seinään). Hahmo kimpoaa taaksepäin. Hölkkä tai kävely seinää päin ei kaada.
  - `knockDown(m, …, 'hit')` on valmis rajapinta myöhemmille iskuille.
- Jos fysiikka ei jostain syystä palauta ohjausta, ohjain nousee itse ylös 3,5 s:n kuluttua. Hahmo ei voi jäädä maahan.
- R (viimeinen turvallinen paikka) toimii myös maassa maatessa.

### Kaatumisen ohjaus (`src/game/physics/tumble.ts`)

- `Tumble` käynnistää ragdollin kaatumishetkellä ja liikuttaa ohjaimen juurta lantion mukana.
- Kun keho on levossa, `Tumble` päättelee, makaako hahmo vatsallaan vai selällään ja mihin suuntaan pää osoittaa. Sitten se kääntää juuren noususuuntaan ja palauttaa ohjauksen (`endTumble`).
- Ääni: kaatuessa kuuluu `hurt` ja kehon osuessa maahan uusi `thud`, jonka voimakkuus riippuu iskusta.

### Ylösnousu (`src/game/animation/getup.ts`)

- Ylösnousu etenee vaiheittain:
  1. Ragdollin viimeisestä asennosta makuulle.
  2. Vatsallaan maatessa kontalleen, kädet osuvat IK:lla maahan. Selällään maatessa istumaan, kädet takana maassa.
  3. Kyykkyyn jalat lantion alla.
  4. Seisomaan.
- Ensimmäinen siirtymä tehdään kvaternioiden lyhintä reittiä, koska ragdollin Euler-kulmat voivat olla kaukana kohdeasennosta.

## Muutetut tiedostot

- Uudet: `src/game/physics/ragdoll.ts`, `tumble.ts`, `physics.test.ts`, `src/game/animation/getup.ts`
- `src/game/movement/movementController.ts`: tilat `tumble` ja `getup`, `knockDown`, `endTumble`, seinään juoksu ja virityksen arvot (`bonkSpeed`, `tumbleMax`, `getupTime`).
- `src/game/movement/movementController.test.ts`: erittäin kova laskeutuminen kaataa, ja hahmo nousee.
- `src/game/animation/animator.ts`: ragdollin ja ylösnousun asento. Korjaus: ruutu, jolla aikaa ei kulu (dt = 0), ei enää tuota NaN-arvoja.
- `src/game/animation/movePoses.ts`: apufunktiot exportattu ylösnousua varten.
- `src/components/world/PlayerCharacter.tsx`: Tumble kytketty, äänet, suunta lukitaan kaatuessa ja noustessa. Debug-kutsu `window.__keravaLift(m)` nostaa pelaajan ilmaan pudotusten kokeilua varten.
- `src/audio/sounds.ts`: `thud`.

## Arkkitehtuuripäätökset

- Oma ragdoll fysiikkakirjaston sijaan: ei uutta riippuvuutta eikä toista törmäysmaailmaa, ja kaikki on deterministististä ja testattavaa Nodessa.
- Liikeohjain pysyy puhtaana. Se tietää vain, että keho on maassa, ja ragdoll on erillinen kerros (`Tumble`), joka liikuttaa juurta. Ohjaimella on oma varanousu, joten se ei riipu siitä, että fysiikka toimii.
- Ragdoll vaikuttaa vain kaatumiseen. Normaali liike on kinemaattista kuten ennenkin, joten ohjauksen tarkkuudesta ei luovuttu.

## Testit ja tulokset

- `npx vitest run`: 204 testiä läpi (vaihe 4: 195).
- Uudet testit:
  - Ragdoll muuttuu takaisin samaksi asennoksi, josta se tehtiin (nivelet alle 2 cm:n päässä).
  - Ragdoll putoaa, laskeutuu ja pysähtyy yhtenä kappaleena: ei maan läpi, luiden pituudet säilyvät eikä NaN-arvoja synny.
  - Polvet ja kyynärpäät eivät taivu väärään suuntaan.
  - Ragdoll pysähtyy seinään.
  - 9 m:n pudotus: hahmo kaatuu, nousee ja jatkaa juoksua. Noustessa mikään nivel ei liiku yli 10 cm ruudussa.
  - Täysillä seinään: hahmo kaatuu, kimpoaa seinästä ja nousee. Hölkällä ei kaadu.
  - Kierähdys ottaa saman pudotuksen vastaan ilman kaatumista.
  - Ohjain nousee itse, jos fysiikka ei palauta ohjausta.
  - Pysäytetty ruutu (dt = 0) ei tuota NaN-arvoja.
- `npx tsc -b` (sama kuin `npm run build`): ei virheitä.
- Selaimessa oikealla Keravan kartalla parkour-pihalla:
  - 9 m:n pudotus nurmelle: tilat `fall → tumble → getup → idle`.
  - Sprintti 18 m:n seinäjuoksumuuria päin: tilat `sprint → tumble → getup → idle`.
  - Ei sivuvirheitä.
  - Kuvat: `/mnt/project-files/screenshots/parkour-vaihe5/`.
  - Selaintestissä löytyi bugi: pysäytetyllä ruudulla (dt = 0) maassa makaava hahmo katosi NaN-arvojen takia. Bugi korjattiin ja sille lisättiin testi.

## Suorituskyky

- Ragdollin askel vie noin 44 µs ja asennoksi muunto noin 13 µs ruudussa, vain kaatumisen ajan. Muulloin kulu on nolla.

## Tunnetut rajoitukset

- Ragdollissa ei ole itsetörmäyksiä: käsi voi mennä hetkeksi vartalon läpi.
- Ylösnousussa jalat eivät ole IK:lla lukittuina maahan, vaan ne kulkevat valmiiden asentojen kautta.
- Kaatumisen kesto riippuu siitä, milloin keho pysähtyy. Tyypillisesti hahmo on maassa noin 1–1,6 s ja nousee 1,4 s:ssa.
- Autot eivät vielä kaada pelaajaa (liikenne ei törmää pelaajaan). `knockDown(…, 'hit')` on valmis sitä varten.

## Suositeltu seuraava vaihe

Vaihe 6, pelattavuus: parkour-haasteet, joissa on checkpointit, ajanotto ja pisteytys liikkeistä. Kaatuminen katkaisee liikesarjan ja maksaa aikaa.
