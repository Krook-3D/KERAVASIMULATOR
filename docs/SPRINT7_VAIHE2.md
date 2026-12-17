# Sprint 7 – vaihe 2: Rapier-ragdoll

## Mitä tutkittiin
- Vaiheessa 1 kaatuminen (`Tumble`) käytti vielä omaa Verlet-ragdollia (`physics/ragdoll.ts`). Se törmäsi vain maahan ja 2D-seiniin, ei Rapierin kiinteisiin muotoihin.
- Rapierissa on valmiina pallo- ja saranaliitokset, liitosten rajat ja moottorit. Niillä saadaan rajoitettu keho ja aktiivinen ragdoll ilman omaa ratkaisijaa.

## Toteutus (`src/game/physics/rapier/ragdoll.ts`)
- **16 kappaletta** animaatioluurangon luiden mukaan: lantio, vatsa, rinta, kaula+pää, olkavarret, kyynärvarret, kädet, reidet, sääret ja jalkaterät. Kapselit kulkevat nivelestä niveleen, joten liitosten kiinnityspisteet ovat kappaleiden päissä eivätkä kapselin pinnalla.
- **Massat** ovat ihmisen massajakauman mukaiset (72 kg yhteensä).
- **Liitokset ja rajat:**
  - Kyynärpää ja polvi ovat saranoita. Kyynärpää taipuu vain yhteen suuntaan (−2,5…0 rad), polvi toiseen (0…2,5 rad).
  - Muut ovat palloliitoksia, ja jokaisella akselilla on oma raja (olkapää, lonkka, selkä, kaula, ranne, nilkka).
  - Liitosten väliset törmäykset on pois päältä. Ragdollin osat eivät törmää toisiinsa, vain maailmaan ja dynaamisiin esineisiin.
- **Kolme tilaa:**
  1. *Animoitu*: ei ragdollia. Animaattori ohjaa luita kuten ennen.
  2. *Aktiivinen ragdoll* (`setActive(pose, jäykkyys)`): liitosmoottorit vetävät kohti asentoa. Kaatumisen alussa keho "suojautuu" 0,35 s ajan (`BRACE`).
  3. *Täysi ragdoll*: moottorit pois, vain liitoskitka. Suojautuminen häivytetään täyteen ragdolliin pehmeästi.
- **Siirtymät:** animoitu → ragdoll syntyy animaation nykyisestä asennosta ja nopeudesta (ei hyppäystä). Ragdoll → nousu: kun keho on asettunut, nousu (`getup.ts`) alkaa makuuasennosta. Selältä ja vatsalta noustaan eri tavalla, kuten vaiheessa 5. Ragdollin kappaleet vapautetaan heti.
- **Vakaus:**
  - Ratkaisijan iteraatiot nostettiin 16:een.
  - Nopeuskatot ovat 30 m/s ja 25 rad/s. Kaikilla kappaleilla on jatkuva törmäystarkistus.
  - Lattiaverkko nostaa kappaleen, jos sen alin pintapiste on yli 1 cm maan alla. Rapierin korkeuskenttä on yksipuolinen, ja nopea pää saattoi muuten livahtaa sen läpi.
  - Jos jokin osa on yli 2,2 m lantiosta (räjähdys), kaatuminen lopetetaan turvallisesti.
- **Vanha polku säilyy:** sisätiloissa ja `__keravaNoRapier`-tilassa käytetään edelleen Verlet-ragdollia.

## Muutetut tiedostot
- Uudet: `rapier/ragdoll.ts`, `rapier/ragdoll.test.ts`.
- `physics/tumble.ts`: `TumblePhysics`-parametri. Jos se annetaan, käytetään Rapier-ragdollia ja suojautumista.
- `physics/ragdoll.ts`: `ragdollPose` hyväksyy kummankin ragdollin.
- `rapier/physicsWorld.ts`: ratkaisijan iteraatiot 16.
- `rapier/playerPhysics.ts`: `floor` julkiseksi (ragdollin lattiaverkko).
- `PlayerCharacter.tsx`: kaatuminen saa Rapier-maailman ulkona.

## Testit
- `npm test`: 259/259 (uusia 7, `ragdoll.test.ts`):
  - Luuranko vastaa animaatioluurankoa, ja asento palautuu ragdollista samana.
  - Putoaminen ja lepo: ei NaN-arvoja eikä räjähdystä, alin piste maan päällä, luiden pituudet ±2 cm, 2 s levossa ilman liikettä tai pyörimistä eikä yhtään lattiakorjausta levossa.
  - Polven ja kyynärpään rajat pitävät.
  - Aktiivinen tila pitää asennon painottomassa tilassa, täysi tila ei.
  - Nopeus: ragdollin askel alle 2 ms.
  - Pudotus korkealta: aktiivinen ja täysi tila, vatsalleen kaatuminen, juuri ei hyppää yli 0,4 m, nousu ja juoksu jatkuvat, ja kappaleet vapautetaan.
  - Seinään törmäys: selälleen, nousu 9 s kuluessa, näppäimet toimivat.
- `npx tsc -b`: puhdas. `npm run build`: OK.
- **Pelitesti** (oikea kartta, Playwright): asemalla `__keravaLift(8)`.
  - Kulku: pudotus 13 m → 5,35 m maahan → makuu (tumble) noin 6 s → nousu → idle.
  - Korkeus pysyi maan tasolla koko makuun ajan (5,32–5,35), ei uppoamista eikä pomppimista.
  - Kävely toimi heti nousun jälkeen (4,3 m / 5 s autopilotilla).
  - Kuvat: `sprint7/rd-fall.png` (makuulla suojatiellä) ja `rd-getup.png` (nousu).

## Rajoitukset ja seuraavaksi
- Ragdoll ei vielä ole "osumareaktio pystyssä" (osittainen ragdoll yhdelle raajalle). Se tulee vaiheessa 5 (animaatioiden integrointi).
- Konsolissa näkyvät 500-virheet tulevat moninpelipalvelimen rajapinnasta, joka ei ollut testissä käynnissä. Ne eivät liity ragdolliin.
- Seuraavaksi vaihe 3: parkour-esteet ympäri Keravaa. Samalla tutkitaan vaiheessa 1 löydetyt alikulkujen jumikohdat.
