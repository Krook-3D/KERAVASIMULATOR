# Kerava Parkour – vaihe 1: auditointi ja ympäristön korjaukset

Tämä on uuden suunnan (urbaani parkour-peli Keravalla) ensimmäinen vaihe. Tavoite oli vakaa ympäristö ja rinnetietoinen hahmon perusta ennen varsinaista parkour-ohjainta. Uusia parkour-liikkeitä ei vielä tehty.

## 1. Mitä tutkittiin

- Repo, haarat ja PR:t: avoimia PR:iä ei ole, kaikki aiemmat `claude/*`-haarat on yhdistetty mainiin.
- Asemansillan takaiset tiet oikealla OSM-kartalla (`kerava-world.json`): ramppien korkeusprofiilit, sivukatujen liittymät, jalkakäytävät, risteykset, maastoverkon ja tien suhde, sillan kannen alla kulkevat polut. Mittasin profiilit skripteillä ja kuvasin samat paikat ennen ja jälkeen.
- Hahmon liike: `PlayerCharacter.tsx` (liike, hyppy, kieriminen, korkeus), `movement.ts`, maastokyselyt `heightAt` / `surfaceAt` / `groundAt`, luuranko (`buildHumanoid.ts`) ja proseduraalinen animaatio (`animate.ts`).

## 2. Löydetyt juurisyyt

### Tiet sillan takana

1. **Sivukadun tasanne katkoi rampin portaiksi.** Kun sivukatu liittyy sillan rampille, sille tehtiin oma "syöttöramppi", joka oli liittymän takana *tasainen* koko pääkadun leveydeltä (ja vielä 12 m sivuille). Korkeudet yhdistettiin kovalla maksimilla, joten pääkadun laskeva ramppi sai tasanteen ja sen perään jyrkänteen. Mitattuna sillan itäpuolella: 4,56 m tasanne 9 m matkalla ja heti perään 1,4 m pudotus 5 metrissä (kaltevuus 0,30, kun rampin pitäisi olla enintään 0,13). Tukimuurit seurasivat tätä profiilia, siksi ne näyttivät porrastetuilta.
2. **Sivukatujen penkereet pääkadun reunassa.** Sivukadun penger levisi pääkadun suuntaisesti kohtiin, joissa pääramppi oli jo matalampi, jolloin pääkadun reunaan tuli jyrkänne.
3. **Maastoverkko pisti tien läpi.** Maasto on 6 m ruudukko tasaisia kolmioita, tie taas seuraa ramppia tarkasti. Rampin alapäässä (kovera kohta) kolmiot olivat tien yläpuolella, joten nurmikko ja hiekka näkyivät asfaltin läpi, ja samalla korkeudella pinnat välkkyivät (z-fighting).
4. **Jalkakäytävät ja reunakivet kulkivat toisten teiden asfaltin yli.** OSM:ssä tiet usein kohtaavat ilman yhteistä pistettä tai erkanevat loivassa kulmassa. Risteystunnistus ei nähnyt näitä, joten korotetut jalkakäytävät ja reunakivet jatkuivat suoraan toisen tien ajoradan poikki. Yhdistetyn risteyksen keskipiste jäi lisäksi ensimmäiseen löydettyyn pisteeseen, ei risteyksen keskelle.
5. **Kävelytiet piirtyivät asfaltin päälle.** OSM:n jalkakäytäväviivat (path) kulkevat suojateiden kohdalla ajoradan poikki ja ovat vain 1 cm asfaltin alapuolella, joten ne välkkyivät asfaltin läpi.
6. **Sillan alla kulkevat polut nousivat kannelle.** Kävelypinta oli sillan kohdalla aina kannen korkeudella, joten radan vartta sillan ali kulkevat polut piirtyivät kannen päälle.

### Liike rinteissä

1. **Korkeus seurasi maata viiveellä** (`pos.y` lerp 14/s): ylämäessä hahmo upposi ja alamäessä leijui. Oikealla kartalla 60 fps mitattuna: rampilla jopa 5 cm uppoamista, mäkisellä kadulla 8 cm ja penkereen sivulla 28 cm leijumista.
2. **Hyppy oli piirretty maan päälle, ei fysiikkaa.** Hypyn korkeus oli suhteessa maahan, joten rinteessä hypätessä hahmo liukui maan muotoa pitkin. Reunalta kävellessä hahmo "valui" alas viiveellä eikä pudonnut.
3. **Nopeus ei riippunut rinteestä**, eikä liian jyrkkä rinne pysäyttänyt (vain 0,6 m yksittäinen nousu).
4. **Jalat eivät reagoineet maahan**: animaatio oli sama tasaisella ja rinteessä.

## 3. Mitä toteutettiin

### Tiet
- Sivukatu alkaa siitä kohdasta, jossa se lähtee pääkadun reunasta, ja pääkadun korkeudesta siinä kohdassa. Pääkadun oma ramppi päättää korkeuden koko pääkadun leveydeltä.
- Sivukadun penger saa nousta tai laskea pääkadun reunasta korkeintaan 0,6 m metriä kohden.
- Pääkadun pengertä ei nosteta sivukadun ajoradan kohdalla, vaan sivukatu laskee omaa loivaa ramppiaan.
- Päällekkäiset rampit yhdistetään pehmeällä maksimilla, jotta saumaan ei jää taitetta.
- Tiepohja: maastoverkon solmut tien alla pidetään 12 cm tien pinnan alapuolella (tien ympäristön matalimman kohdan mukaan), joten maasto ei pistä asfaltin läpi. Kyse on tiepohjasta eikä mielivaltaisesta siirrosta: tie on aina päällimmäinen pinta, ja korkeudet tulevat edelleen samasta `surfaceAt`-funktiosta.
- Jalkakäytävät, reunakivet ja reunaviivat katkeavat siihen, missä ne osuisivat toisen tien asfalttiin. Kävelytiet katkeavat ajoradan kohdalla (suojatie piirtyy asfaltin päälle). Yhdistetyn risteyksen keskipiste on solmujen keskellä.
- Sillan alla kulkevat polut piirretään kannen alle maahan. Maastolle tuli kerroksellinen kysely `groundBelow(x, z, y)`: kannen alla oleva seisoo radan tasolla, kannella oleva kannella.
- Tienauhat tihennetään 2,5 metriin rampeilla ja risteyksissä, muualla 5 metriä.

### Liike (`src/game/movement/`)
- `groundMotion.ts`: puhdas, deterministinen liikemoduuli: maan korkeus ja normaali, rinnetietoinen nopeus (ylämäki hitaampi, alamäki hieman nopeampi), jalat pysyvät tarkasti maassa (ei viivettä), porrasraja 0,6 m, liian jyrkkä rinne (> 52°) pysäyttää, reunalta käveleminen on oikea pudotus, hyppy on ballistinen lento painovoimalla, laskeutuminen palauttaa iskunopeuden ja ilmassa seinä pysäyttää. Pitkät ruudut jaetaan osiin, joten liike on sama 30, 60 ja 144 fps:llä.
- `footPlacement.ts`: kaksiluinen jalan IK, lantion lasku alemman jalan mukaan ja jalkaterän kallistus maan mukaan.
- `PlayerCharacter.tsx` käyttää näitä: liike, hyppy ja kieriminen kulkevat saman moduulin kautta, jalat asettuvat maahan ja vartalo nojaa ylämäkeen. Teleportit ja ovet toimivat kuten ennen (liike alkaa uudesta paikasta).

### Foot IK -arvio
Nykyinen hahmo on proseduraalisesti animoitu luuranko (lantio, reisi, sääri, jalkaterä), jossa reisi ja sääri ovat yhtä pitkät (0,415 m). Analyyttinen kaksiluinen IK sopii siihen hyvin ilman animaatiotiedostoja. Varsinainen parkour-animaatiojärjestelmä (vaihe 4) voi rakentaa tämän päälle.

## 4. Muutetut tiedostot

- `src/game/world/crossings.ts`: sivukatujen alkukohta ja korkeus, pääkadun auktoriteetti, penkereen rajaus
- `src/game/world/terrain.ts`: pehmeä maksimi, tiepohja (`bedRoads`), `deckOver`, `groundBelow`
- `src/game/world/geometry.ts`: jalkakäytävien ja polkujen leikkaus toisten teiden asfaltin kohdalla, sillan alla kulkevat polut maahan, tienauhojen tihennys
- `src/game/world/junctions.ts`: yhdistetyn risteyksen keskipiste
- `src/game/movement/groundMotion.ts`, `footPlacement.ts` (uudet)
- `src/components/world/PlayerCharacter.tsx`, `GameWorld/Player.tsx`, `GameWorld/GameWorld.tsx`, `GameWorld/useWorldSetup.ts`: integraatio
- Testit: `src/game/world/roadSurface.test.ts`, `src/game/movement/groundMotion.test.ts`, `src/game/movement/footPlacement.test.ts`

## 5. Arkkitehtuuripäätökset

- Ei uutta fysiikkakirjastoa tässä vaiheessa. Liike on kinemaattinen ja pelilogiikka on `src/game/movement/`-kansiossa, joka on testattavissa ilman Reactia ja three.js:ää. Ragdoll-vaihetta (5) varten kirjaston tarve arvioidaan erikseen.
- Toista korkeusjärjestelmää ei tehty. `groundAt` on edelleen maan auktoriteetti, ja `groundBelow` on sama kysely, joka lisäksi tietää sillan kannen alla olevan kerroksen.
- NPC:t ja autot käyttävät edelleen `groundAt`-kyselyä ilman kerroksia. Kerroksellinen kysely on toistaiseksi vain pelaajalla.

## 6. Testit

- `npm test`: 139 testiä läpi (ennen 116). Uudet regressiotestit kattavat rampin portaat (vanha koodi antaa kaltevuudeksi 0,34, uusi alle 0,16), sivukadun saumat, maaston tien alla, sillan alla seisomisen, jalkakäytävät loivassa liittymässä, liikkeen rinteissä, reunalta putoamisen, hypyn rinteessä, ruudunpäivitysnopeuden vaikutuksen ja jalan IK:n.
- `tsc -b`: ei virheitä.
- Selaimessa (Playwright, oikea kartta): kuvattu sillan itäpuolen ramppi ja länsipuolen risteys ennen ja jälkeen, eikä sivulla tullut ajonaikaisia virheitä.

## 7. Suorituskyky (lähtötaso)

Mitattu Node.js:ssä oikealla kartalla (pilvikone, ei näytönohjainta):

| Mittari | Ennen | Jälkeen |
|---|---|---|
| Maaston rakennus | 0,61 s | 0,93 s |
| Tiegeometrian rakennus | 1,29 s | 1,91 s |
| Tiegeometrian verteksit | 1,24 M | 1,63 M |
| `groundAt` sillan lähellä | 1,35 µs | 1,36 µs |
| `groundBelow` sillan lähellä | – | 1,55 µs |
| Pelaajan uppoaminen/leijuminen rinteessä (60 fps) | jopa 8 cm / 28 cm | 0 / 0 |

Latausaika kasvoi noin 0,9 s, ja tiegeometriassa on noin 30 % enemmän verteksejä. Ruudunpäivitysnopeutta ei voi mitata luotettavasti pilvikoneen ohjelmistorenderöijällä (1–2 fps), joten se pitää mitata omalla koneella.

## 8. Tunnetut rajoitukset

- Kun OSM:n tiet erkanevat loivassa kulmassa, niiden väliin jää vaaleaa pohjapäällystettä sahalaitaisin reunoin (ei enää jalkakäytäviä tai reunakiviä ajoradan päällä). Kunnollinen korjaus on risteyspolygonien rakentaminen. Se on oma työnsä.
- Rampit ja tukimuurit ovat edelleen suoria siltaosuuden suunnassa. Asemansillalla tie on lähes suora, joten tämä ei näy, mutta voimakkaasti kaartuvalla rampilla tie voisi karata rampin ulkopuolelle.
- Ruudukon kolmiot voivat kaartuvassa rampissa olla muutaman sentin tien pinnan yläpuolella tien reunan ulkopuolella. Tienauhat lepäävät tällöin korkeamman pinnan päällä, joten reikää ei synny.
- Jalkojen sijoittelu on tarkistettu yksikkötesteillä. Omalla koneella kannattaa katsoa, miltä se näyttää juostessa.
- Ilmaohjausta ei vielä ole (hyppy säilyttää lähtönopeuden). Se kuuluu vaiheen 2 liikeohjaimeen.

## 9. Suositeltu seuraava vaihe

Vaihe 2, uusi liikeohjain: tilakone (seisoo, kävelee, hölkkää, sprinttaa, ilmassa, laskeutuu, kierii), kiihtyvyys ja hidastuvuus, liikemäärä, vaihteleva hypyn korkeus, ilmaohjaus ja laskeutumisen laatu. Kaikki rakennetaan `groundMotion.ts`:n päälle. Ensin kannattaa tarkistaa tämän vaiheen jalkojen sijoittelu ja tiet omalla koneella.
