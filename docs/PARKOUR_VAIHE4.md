# Kerava Parkour, vaihe 4: animaatiouudistus

Vaihe 4 korvaa pelaajahahmon vanhat sini-käyrälle rakennetut animaatiot uudella animaatiomoduulilla (`src/game/animation/`). Moduuli lukee liikeohjaimen tilan joka ruudulla ja tekee siitä koko kehon asennon. Jalat pysyvät maassa askeleen aikana, kädet osuvat esteisiin ja reunoihin, ja tilasta toiseen siirrytään ilman nykäyksiä.

## Mitä tutkittiin

- Vanha animaatio (`humanoid/animate.ts`, `poseLocomotion`) heilutti jalkoja `sin(phase)`-käyrällä. Askeltiheys tuli `gaitFor`-funktiosta, mutta jalkojen liike ei riippunut nopeudesta. Seuraukset:
  - Pohjat liukuivat maata pitkin. Askeleen pituus ja vauhti eivät täsmänneet: juostessa jalka liikkui maassa noin puolet hitaammin kuin keho.
  - Parkour-asennot (`poseVault`, `poseHang`, `poseClimb`) olivat kiinteitä kulmia. Kädet eivät osuneet esteen päälle eivätkä reunaan, vaan jäivät 0,3–0,6 m irti.
  - Tilasta toiseen hypättiin suoraan: hyppy, laskeutuminen ja liikkeen alku vaihtoivat asennon yhdessä ruudussa.
- Luuranko (`buildHumanoid.ts`) on kunnossa. Siinä on 18 luuta, ja polvet ja kyynärpäät taipuvat x-akselin ympäri. Lepoasennossa raajat ovat hieman koukussa, mikä piti ottaa huomioon IK-laskuissa.

## Juurisyyt

- Animaatio ei tiennyt, missä jalka on maailmassa. Siksi jalka ei voinut pysyä paikallaan, kun keho liikkui sen yli.
- Käsien paikat eivät perustuneet esteen geometriaan. Liikkeistä (`Traversal`) puuttui tieto esteen reunasta ja yläpinnan korkeudesta.

## Mitä tehtiin

### Luurangon data ja eteenpäin-kinematiikka

- `rig.ts`: luiden nimet, vanhemmat ja lepoasennon nivelpisteet ovat nyt puhdasta dataa. Mesh-rakentaja ja animaatio käyttävät samaa dataa, joten animaatiota voi laskea ja testata ilman meshiä.
- `fk.ts`:
  - `RigFK` laskee, mihin kukin nivel päätyy tietyssä asennossa.
  - `armIK` ja `legAngles` ovat kaksiluisia IK-ratkaisuja. Ne korjaavat lepoasennon pienet taivutukset, joten ranne ja nilkka osuvat millin tarkkuudella haluttuun kohtaan.
- `pose.ts`: asento on tietorakenne (`Pose`), jossa on kulmat jokaiselle nivelelle ja lantion paikka. Tiedostossa ovat myös sekoitus (`blendToward`) ja asennon siirto luihin (`applyPose`).

### Askelsykli ilman liukumista (`locomotion.ts`)

- `gaitShape(speed)` laskee nopeudesta:
  - askeltiheyden
  - ajan, jonka kukin jalka on maassa (kävelyssä yli puolet syklistä, juoksussa vähemmän ja välissä lentovaihe)
  - matkan, jonka jalka kulkee maassa
  - nostokorkeuden ja kantapään potkun taakse.
- Maassa oleva jalka liikkuu kehoon nähden taaksepäin täsmälleen kehon nopeudella, joten se pysyy paikallaan maailmassa. Ilmassa jalka heilahtaa eteen seuraavaan askeleeseen.
- Jalan pituus rajaa askeleen:
  - Kävellessä lantio laskee askeleen päissä kuin heiluri (`hipHeight`).
  - Juostessa jalka osuu maahan niin läheltä, että koukussa oleva jalka ylettyy.
  - Hitaalla kävelyllä otetaan tiheämpiä, lyhyempiä askelia eikä jalkaa venytetä yli mittansa.
- Kädet heilahtavat jalkoja vastaan, ja kyynärpää koukistuu vauhdin mukaan. Vartalossa on kallistus, kierto jalkoja vastaan ja hengitys paikallaan seistessä. Pää pysyy vaakatasossa.

### Liikkeiden asennot (`movePoses.ts`)

- `handsOn` asettaa kädet esteen pintaan hahmon oman eteenpäin-kinematiikan avulla. Kämmen painaa esteen päälle tai sormet koukistuvat reunan yli.
- Asennot:
  - Ilma: noustessa polvet koukussa, juoksuhypyssä toinen jalka edessä. Alas tullessa jalat ojentuvat maata kohti, ja pitkässä pudotuksessa kädet huitovat.
  - Jarrutus: etujalka edessä, kehossa taaksekallistus.
  - Kieriminen ja liuku.
  - Roikkuminen: hartiat reunan alla, kädet reunalla ja kehon heilahdus.
  - Holvaus: vasen käsi esteen päällä, keho kallistuu käden varaan ja jalat heilahtavat sivulta yli.
  - Kong: molemmat kädet esteellä ja jalat käsien välistä.
  - Päälle nousu ja kiipeäminen: kädet reunalla, polvi päälle ja ylös seisomaan.
  - Seinälle juoksu: kaksi askelta seinää ylös ja kädet kohti reunaa.
  - Seinäjuoksu: jalat seinää vasten.
- `Traversal` sai kentät `edge` (esteen lähin yläreuna) ja `top` (yläpinnan korkeus). Animaatio tietää niistä, minne kädet viedään.

### Animaattori (`animator.ts`)

- `Animator.update(mover, dt, t)` valitsee tilan mukaan askelsyklin tai liikkeen asennon ja sekoittaa sen edelliseen:
  - liikkeeseen nopeasti (22/s)
  - ilmaan pehmeämmin (14/s)
  - takaisin juoksuun 12/s.
- Askelsykli pyörii koko ajan maavauhdin mukaan. Kun liike päättyy, askel jatkuu siitä, mihin se jäi.
- Askelten laskuri antaa askeläänet oikeaan aikaan, kun jalka osuu maahan. Seinäjuoksussa kuuluu oma ääni jokaisesta askeleesta.
- Koko kehon kierto: kieriminen tekee täyden kierroksen, liukuessa keho kallistuu taakse ja seinäjuoksussa poispäin seinästä.
- Hahmon koko (`outfit.height`, 0,92–1,08) huomioidaan, jotta kädet osuvat reunaan myös pitkällä ja lyhyellä hahmolla.

### Kytkentä hahmoon (`PlayerCharacter.tsx`)

- Pelaaja käyttää `Animator`-luokkaa. Vaiheen 1 maastoon sovitus jatkaa sen päällä: jalat sovitetaan rinteeseen, ja kyykky ja laskeutumisen jousto lisätään kuten ennen.
- Kallistus tulee nyt askelsyklistä, eikä sitä lisätä toiseen kertaan. Kiihdytyksen ja kyykyn kallistus säilyivät.
- Debug-kutsu `window.__keravaMove()` kertoo nyt myös käynnissä olevan liikkeen ja sen edistymisen (`trav: { kind, k }`) sekä tilan keston.
- Pelaajan vanhat parkour-asennot poistettiin `animate.ts`:stä. NPC:t, sisätilat ja välianimaatiot käyttävät edelleen sen muita asentoja, eikä niihin koskettu.

## Muutetut tiedostot

- Uudet: `src/game/animation/rig.ts`, `pose.ts`, `fk.ts`, `locomotion.ts`, `movePoses.ts`, `animator.ts`, `animation.test.ts`
- `src/components/world/humanoid/buildHumanoid.ts`: luurangon data tulee `rig.ts`:stä, mesh ei muuttunut.
- `src/components/world/humanoid/animate.ts`: poistettiin pelaajan käytöstä jääneet parkour-asennot.
- `src/components/world/PlayerCharacter.tsx`: Animator, askeläänet ja debug-tiedot.
- `src/game/parkour/moves.ts`: `Traversal.edge` / `top` ja `LEDGE_GAP`.

## Arkkitehtuuripäätökset

- Animaatio on puhdasta TypeScriptiä `src/game/animation/`-kansiossa. Se ei riipu Reactista eikä meshistä. Eteenpäin-kinematiikka käyttää three.js:n `Bone`-luokkaa ilman näkymää, joten testit tarkistavat oikeat nivelpisteet.
- Proseduraalinen animaatio animaatiotiedostojen sijaan, koska:
  - hahmolla ei ole valmiita animaatioita
  - liikkeet ovat dynaamisia (esteen korkeus, nopeus, reunan paikka)
  - mitään toisen pelin animaatiota ei kopioida.
  Jokainen asento on laskettu tästä luurangosta ja liikkeen geometriasta.
- Jalkojen maastoon sovitus (`footPlacement`) pidettiin erillisenä kerroksena. Animaatio olettaa tasaisen maan, ja sovitus korjaa rinteet. Toista maanpintajärjestelmää ei tehty.

## Testit ja tulokset

- `npx vitest run`: 195 testiä läpi (vaihe 3: 187).
- Uudet testit (`animation.test.ts`, 8 kpl):
  - Käden IK vie ranteen haluttuun kohtaan myös vartalon ollessa kallellaan, ja kyynärpää taipuu oikeaan suuntaan.
  - Maassa olevan jalan liukuma pysyy alle 5 %:n vauhdista kävelyssä, hölkässä ja sprintissä, ja nilkka pysyy nilkan korkeudella.
  - Ilmassa heilahtava jalka on irti maasta.
  - Sprintissä askeleet ovat pidempiä ja korkeampia kuin kävelyssä, ja juoksussa on lentovaihe.
  - Mikään nivel ei käänny yli 0,45 rad yhdessä ruudussa (60 fps), kun liike alkaa, pysähtyy, hypätään ja laskeudutaan.
  - Holvatessa käsi on esteen päällä (virhe alle 12 cm).
  - Roikkuessa kädet ovat reunalla.
  - Juostessa jokaisesta askeleesta tulee askelääni.
- `npx tsc -b` (sama tyyppitarkistus kuin `npm run build`): ei virheitä (strict).
- Selaimessa oikealla Keravan kartalla parkour-pihalla (Playwright, swiftshader):
  - hölkkä ja sprintti
  - holvaus kolmen esteen rivissä
  - kiipeäminen 2,1 m seinälle
  - tarttuminen 2,8 m reunaan, roikkuminen ja ylösnousu
  - seinäjuoksu.
  Kaikki onnistuivat, eikä sivulla ollut virheitä. Kuvat: `/mnt/project-files/screenshots/parkour-vaihe4/`.

## Suorituskyky

- `Animator.update` vie noin 6 µs ruudussa (Node, sprintti ja holvaukset vuorotellen). Mukana on eteenpäin-kinematiikka käsien IK:ta varten. Ruudun budjetista se on mitätön.
- Uusia muistivarauksia ruudussa ei tehdä asentoja varten: asennot ja kinematiikan luut ovat valmiiksi varattuja.

## Tunnetut rajoitukset

- Jalkojen liukumattomuus on varmistettu tasaisella maalla. Rinteessä vaiheen 1 sovitus korjaa korkeuden, mutta askeleen pituutta ei säädetä rinteen mukaan.
- Sormia ei ole luurangossa, joten koukku reunan yli on koko kämmenen kääntö.
- Kävelyssä lantio heilahtaa askeleen päissä hieman enemmän kuin oikealla ihmisellä, koska nilkka ei nouse kantapäältä varpaille. Kantapään nousu olisi seuraava parannus.
- Selainkuvat ovat swiftshaderilla noin 1,3 fps:ssä ja hidastettuna (`__keravaSlow`). Liikkeen sulavuus on varmistettu testeillä, ei silmällä täydellä nopeudella.

## Suositeltu seuraava vaihe

Vaihe 5, fysiikka ja ragdoll: kova laskeutuminen tai törmäys juoksuvauhdissa kaataa hahmon hetkeksi fysiikan varaan, ja hahmo nousee siitä animaation avulla takaisin hallintaan. Hahmo ei jää pysyvästi veltoksi.
