# Sprint 7 — Vaihe 7: Koko validointi ja loppuraportti

## Mitä tutkittiin
- Koko testiajo: `npm test`, `npx tsc -b`, `npm run build`, `cd server && npm test`.
- Vaiheen 1 raportissa auki jääneet kaksi alikulun jumikohtaa: (94, 263) aseman pohjoispuolella ja
  (150, −42) aseman eteläpäässä.
- Vaiheiden 3–6 liikkeet uudelleen pelissä korjausten jälkeen.

## Jumikohtien juurisyyt
Kävelin alikulun keskilinjan läpi 1,5 m välein ja kirjasin, mikä esti liikkeen.
1. **Rakennukset alikulun päällä.** OSM-pohjat radan vieressä (pitkä kapea laiturikatos, pieniä
   varastoja ja yksi iso kortteli) ulottuivat alikulun käytävän yli. Rakennuksen lattiataso on sen
   pohjan matalin maapiste, joten osa pohjasta upposi alikulun pohjaan ja täytti käytävän lattiasta
   ylöspäin. Pieniä taloja käsitellään täysinä pylväinä, joten ne tukkivat käytävän kokonaan.
2. **Aseman raidealue.** `isTrackBlocked` estää kävelemästä raiteille. Eteläinen alikulku menee
   aseman raidealueen ali, ja sama kielto pysäytti hahmon myös alikulun pohjalla, kolme metriä
   raiteiden alapuolella.

## Korjaukset
- Uusi `src/game/world/underpassClear.ts`:
  - `clearUnderpasses(buildings, crossings)` leikkaa jokaisen alikulun käytävän (seinät + 0,5 m,
    koko luiska) pois rakennusten pohjista. Jäljelle jäävät osat käytävän molemmin puolin
    säilyvät omina rakennuksinaan; alle 4 m² palat jätetään pois.
  - `inUnderpass(crossings, p)` kertoo, onko piste alikulun pohjalla seinien välissä.
- `useWorldSetup.ts`:
  - maasto rakennetaan sijoitetusta maailmasta, ja sen jälkeen `world.buildings` leikataan
    maaston alikulkujen mukaan. Sama data menee piirtoon, törmäyksiin ja Rapieriin, joten kaikki
    kolme pysyvät samassa tahdissa;
  - raidealue ei estä liikettä alikulun pohjalla.
- Testit: `src/game/world/underpassClear.test.ts` (5 testiä: laiturikatos jakautuu kahtia, pinta-ala
  säilyy käytävän ulkopuolella, luiskan pään yli jatkuva kortteli säilyy, käytävän ulkopuoliset
  rakennukset pysyvät samana oliona, käytävässä seisova vaja poistuu).

## Testit
- `npm test`: 316/316 (24 tiedostoa). `npx tsc -b` puhdas. `npm run build` OK.
- `cd server && npm test`: 69/69 (PostgreSQL 16 kontissa).
- Pelissä (oikea Kerava-kartta, Playwright, autopilotti alikulun keskilinjaa pitkin):

  | Alikulku | Ennen | Jälkeen |
  | --- | --- | --- |
  | (94, 263), aseman pohjoispuoli | pysähtyi pisteeseen 9/41 | läpi 40/41, ei jumia |
  | (150, −42), aseman eteläpää | pysähtyi raidealueeseen | läpi 43/44, ei jumia |
  | (65, 404), pohjoisempi | läpi | läpi 49/50 |

- Uusintatarkistus pelissä: kaiteen ja matalan muurin holvaus asema-alueella toimii, alueet
  löytyvät kartalta. Esteitä on nyt 458 (ennen 467), koska leikatut rakennukset muuttavat
  sijoittelun laskemia hieman.
- Kuvat: `sprint7/alikulku-asema-pohjoinen.png`, `sprint7/alikulku-etela.png`.

## Suorituskyky
Mitattu ohjelmistorenderöijällä (swiftshader), joten ruutuajat ovat paljon hitaampia kuin oikealla
näytönohjaimella. Suhteelliset luvut ovat silti vertailukelpoisia.
- Rapier-askel keskimäärin 5–7 ms per ruutu juostessa, 330–580 törmäyskappaletta ladattuna
  hahmon ympärillä (virtautus). Pelastuksia (`rescues`) ei tullut yhtään.
- Esteet: 7 materiaalia × 2 muotoa, yksi instanced mesh per erä. Tekstuurit noin 1,4 Mt.
- Alikulkujen leikkaus ajetaan kerran maailman latauksessa.

## Rajoitukset
- Leikattu rakennus näkyy käytävän kohdalla aukkona. Oikeasti laiturikatos jatkuisi alikulun yli
  sillan tapaan, mutta se vaatisi rakennuksille kerroksellisen törmäysmallin.
- Eteläisessä alikulussa on lyhyt putoaminen luiskan alussa (fall/land kerran); ei jumia.
- NPC:t eivät väistä parkour-esteitä, eikä hahmoeditorin väri vaikuta GLB-malliin.
- Tasapainoilu onnistuu muurin harjalla, mutta ei 6 cm kaiteella.

## Sprint 7 kokonaisuudessaan
| Vaihe | PR | Sisältö |
| --- | --- | --- |
| 1 | #14 | Rapier-fysiikka, virtautetut staattiset törmäyskappaleet |
| 2 | #15 | Rapier-ragdoll, nousu selältä ja vatsalta |
| 3 | #16 | 15 estetyyppiä ja 6 aluetta ympäri Keravaa, liike tunnistetaan geometriasta |
| 4 | #17 | Realistinen GLB-hahmo MakeHumanin CC0-datasta |
| 5 | #18 | Sekundääriliike (jouset) ja tasapaino kapealla |
| 6 | #19 | Proseduraaliset materiaalit metrisillä UV:illä |
| 7 | tämä | Alikulkujen jumikohdat, koko validointi |
