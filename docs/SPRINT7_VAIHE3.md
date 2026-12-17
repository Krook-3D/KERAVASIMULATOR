# Sprint 7 – vaihe 3: Parkour-esteet ympäri Keravaa

## Mitä tutkittiin
- Ennen tätä vaihetta parkour-esteitä oli vain treenipihalla (`parkour/yard.ts`). Kaupungissa liikkeet osuivat vain rakennuksiin, autoihin ja bussikatoksiin.
- Kartan data (OSM): 2 204 rakennusta tyyppeineen (school, retail, industrial, warehouse, parking, apartments…), 1 833 polkua, 384 puistoa ja nimetyt mäet. Portaita tai pysäköintialueita ei ole erikseen. Siksi konteksti päätellään:
  - kaltevat kävelypolut ovat kaiteiden paikkoja,
  - parking-, carport- ja garage-rakennukset ovat porsaiden ja pollarien paikkoja,
  - rakennustyypit kertovat, mitä seinän edessä on.
- Liikkeiden tunnistus luki jo valmiiksi vain geometriaa (`sense.ts`). Ohuet esineet, kuten 6 cm:n kaide, jäivät kuitenkin luotaimen väliin, eikä niitä voinut holvata.

## Toteutus (`src/game/parkour/objects/`)
| Tiedosto | Vastuu |
|---|---|
| `parkourObjectDefinitions.ts` | 15 estetyyppiä, todellisen kokoisina laatikko- ja tolppaosina: kaide, matala muuri, kukkalaatikko, betoniporsasrivi, pollaririvi, penkki, porrasmuurit, kivijalka, merikontti (20 ft), lavapino, lastauslaituri, rakennusteline (kaksi tasoa), korkea muuri, kuntoiluteline, pyörätelineet. Tyypistä ei päätellä liikettä. |
| `parkourObjectGeometry.ts` | Osat maailmaan. Esine on jäykkä: korkeudet lasketaan sen omasta maasta, joten kaiteet pysyvät suorina ja muurin päällinen vaakasuorana. Maassa seisovat osat ulottuvat rinteessä alimman maan alle, joten rakoja ei näy. |
| `parkourObjectColliders.ts` | Osat `PropCollider`iin oikeine pohjineen, päällisineen ja materiaaleineen (metalli, puu, betoni…). Samasta datasta syntyvät liike, parkour-luotaimet ja Rapierin törmäysmuodot. |
| `parkourObjectPlacement.ts` | Siemenellinen, deterministinen sijoittelu (sama kartta → samat esineet), katso alla. |
| `parkourZones.ts` | Kuusi vyöhykettä, jotka löytyvät kartan datasta. |

### Vyöhykkeet (oikealla kartalla)
| Vyöhyke | Mistä löytyy | Esineitä |
|---|---|---|
| Asema | aseman kaupunginpuoli | 32: kaiteet, pollarit, porsaat, muurit, penkit, pyörätelineet |
| Aurinkomäki | nimetty mäki kartassa | 30: muurit, porrasmuurit, penkit, kivijalat |
| Kauppakeskuksen parkki | suurin kauppa- tai pysäköintirakennus keskustan länsipuolella | 20: porsaat, pollarit, kukkalaatikot |
| Koulun piha | lähin suuri koulu | 34: kuntoilutelineet, kaiteet, muurit, seinäjuoksumuuri |
| Teollisuusalue | teollisuus- ja varastorakennusten tihein rypäs | 48: kontit, lavapinot, laiturit, telineet |
| Keskuspuisto | suurin puisto 120–450 m asemalta | 36: muurit, kivijalat, korkeat muurit |

- Vyöhykkeet pidetään irti torista (Pörssi) ja treenipihasta.
- Kun pelaaja juoksee vyöhykkeelle, ruudulle tulee ilmoitus: "🏃 Parkour-alue: …".

### Muualla kartalla (267 esinettä)
- Kaiteet kaltevien kävelypolkujen viereen (kaltevuus 4–25 %).
- Seinän eteen rakennustyypin mukaan, ulospäin käännettynä:
  - pysäköintitalot: porsaat ja pollarit,
  - kaupat: kukkalaatikot, penkit ja pyörätelineet,
  - teollisuus: lavat, kontit ja laiturit seinää vasten,
  - koulut: telineet ja muurit,
  - kerrostalot: pyörätelineet ja muurit,
  - kirkko, urheiluhalli ja asema.
- Puistoihin penkkejä, muureja ja porrasmuureja pinta-alan mukaan.

### Mitä ei tukita (tarkistetaan jokaisesta esineestä 15 pisteestä)
- Kadut: vähintään 1,2 m reunasta. Polut: ei polulle.
- Rakennukset: vähintään 1,5 m seinästä. Poikkeus on laituri, joka seisoo seinää vasten.
- Asema-alue, raiteet, vesi, tori ja Pörssi, vankila, tontit, louhokset, treenipiha sekä siltojen ja alikulkujen rampit.
- Ovet (7 m), bussipysäkit, grillit, löydöt, kätköt ja Jonne. Lyhtypylväät, pysäköidyt autot ja puut.
- Esine on enintään 60 % seinän pituudesta, joten seinän ovi jää aina vapaaksi.
- Esineiden väliin jää vähintään 2,2 m juoksutilaa.
- Maa ei saa olla liian kalteva esineen alla.

## Tunnistus geometriasta
`sense.ts` sai ohuiden esteiden haun. Kun luotain ei löydä päällistä kosketuskohdasta (ohut kaide tai tanko jäi väliin), se käy kosketusvyön läpi 3 cm välein ja ottaa ensimmäisen päällisen. Ensin tehdään yksi halpa maakysely pistettä kohden, jotta korkean seinän vieressä haku ei maksa lähes mitään. Holvi kaiteen yli syntyy siis kaiteen muodosta, ei tyypistä.

## Muut muutokset
- `propCollider.ts`: muodoilla on valinnainen materiaali, ja `staticScene.ts` vie sen Rapieriin (kaiteet ovat metallia, lavat puuta).
- `components/world/ParkourObjects.tsx`: kaikki esineet piirretään instansoituina, yksi mesh muotoa ja materiaalia kohden (14 drawcallia 1 159 osalle). Värisävy vaihtelee esineittäin, ja kontit ovat eri värisiä.
- `systems/useParkourZones.ts`: vyöhykeilmoitus ja debug-koukku `window.__keravaZones()`. Se kertoo esineet, vyöhykkeet, hylkäyssyyt (`stats`) ja listan esineistä.
- `__keravaAuto.jump`: testiautopilotti voi hypätä.

## Testit
- `npm test`: 291/291. Uusia testejä on 32 (`objects/parkourObjects.test.ts`), ja ne ajetaan sekä vanhalla että Rapier-polulla. Muodosta tunnistetaan:
  - holvi kaiteen, muurin, porsaan, kukkalaatikon ja lavapinon yli,
  - reunalle nousu kivijalalle ja laiturille,
  - porrasmuurit ylös kävellen,
  - konttiin juoksu seinää ylös ja roikkumaan,
  - seinäjuoksu korkealla muurilla,
  - liuku kuntoilutelineen alta,
  - pollarien välistä kulku,
  - telineen alta kulku ja tasot.
  
  Lisäksi testataan, että osat pysyvät jalanjäljen sisällä, että esine on jäykkä rinteessä, ja että placeholder-kartalla on kuusi vyöhykettä, sijoittelu on deterministinen, mitään ei ole tiellä, talossa tai vapaana pidetyssä paikassa ja esineiden väliin jää juoksutila.
- `npx tsc -b`: puhdas. `npm run build`: OK.
- **Pelitesti oikealla kartalla (Playwright, Rapier-polku):**
  - Kartalla on 467 esinettä ja 1 159 osaa.
  - Jokaisella vyöhykkeellä kävin ja tarkistin ilmoituksen.
  - Autopilotilla juostiin esteisiin ja hypättiin:
    - matala muuri asemalla: `vault`,
    - kaide asemalla: `vault`,
    - porsasrivi kauppakeskuksen parkissa: `vault`,
    - kontti teollisuusalueella: `wallClimb` ja `hang`,
    - kivijalka Keskuspuistossa: `mantle`.
  - Väärin ajoitettu juoksu päin estettä kaataa, kuten ennenkin.
  - Kuvat: `sprint7/vault-rail.png`, `zone-teollisuus.png`, `zone-aurinkomaki.png`.
- **Suorituskyky:** fysiikkaa ja liikettä 3–13 ms ruutua kohden ohjelmistorenderöijällä (vaihe 1: 2–10 ms). Paikallisia törmäysmuotoja 220–550 striimattuna.

## Rajoitukset ja seuraavaksi
- NPC:t eivät vielä kierrä esineitä. Niiden reitit kulkevat enimmäkseen teillä, joilla esineitä ei ole.
- Asemalle-radan portit lasketaan ilman esineitä. Esineen yli voi silti juosta.
- Esineiden ulkonäkö on yksinkertainen (laatikot ja tolpat, sävyvaihtelu). Pintamateriaalit ja yksityiskohdat, kuten lavan rimat ja kontin aallotus, tulevat vaiheessa 6.
- Kahden alikulun jumikohdat (vaiheen 1 raportti) ovat yhä tutkimatta. Ne siirtyvät vaiheen 7 validointiin.
- Tasapainoilu kaiteella ei vielä ole liike. Se tulee vaiheessa 5 animaatioiden kanssa.
