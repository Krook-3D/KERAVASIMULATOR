# Kerava Parkour – vaihe 7: laatukierros ja läpipeluu

## Mitä tutkittiin
- Koko peli käännettiin tuotantoversioksi (`npm run build` = `tsc -b` + Vite). Se onnistuu ilman virheitä.
- Kaikki neljä rataa ajettiin selaimessa (Playwright + swiftshader) oikealla Keravan kartalla. Botti ohjaa kameraa kohti seuraavaa porttia ja painaa Shift+W:tä. Pihan radoilla se hyppää, kun edessä on este tai rako.
  - **Asemalle! (kaupunkirata, 6 porttia, noin 211 m):** maaliin 26,4 sekunnissa ilman kaatumisia. Ennätys tallentui.
  - **Portaat ja rako:** maaliin 8,4 sekunnissa, vaikka botti pysähtyi kahdesti.
  - **Holvikuja:** 2,67 s (vaiheen 6 ajo).
  - **Seinät ja tanko:** botti pääsi kahden kiipeilyportin läpi. Seinäjuoksuporttia se ei osaa, koska se vaatii oikean ajoituksen seinän vieressä. Seinäjuoksu, roikkuminen ja ylösnousu on varmennettu yksitellen vaiheissa 3–4.
- Mitään sivuvirheitä (pageerror) ei tullut yhdessäkään ajossa.

## Löydetyt virheet ja juurisyyt
1. **Jumi puun juurelle kaatumisen jälkeen.** Ensimmäisellä kaupunkiajolla hahmo juoksi täysillä puuhun, kaatui ja nousi ylös rungon sisältä. Sen jälkeen se ei liikkunut enää mihinkään suuntaan, vaan jäi kyykkyyn paikalleen. Tämä mitattiin selaimesta: kohta (0,38, 138,83) on puun törmäyssäteen sisällä. Juurisyitä oli kaksi:
   - `Ragdoll.collide` antoi seinätarkistukselle argumentit väärin päin: uusi ja vanha kohta olivat vaihtaneet paikkaa. Nivel saattoi siksi luiskahtaa esteen sisään yhden alivaiheen ajaksi ja jäädä sinne.
   - Mikään ei siirtänyt maassa olevaa kehoa pois esteen sisältä. Jokainen askel sisältä ulos tulkittiin estetyksi, joten hahmo oli jumissa pysyvästi.
2. **Mitalirajat olivat liian löysiä.** Suora sprintti ilman temppuja ylitti kultarajan reilusti (26,4 s, kun raja oli 30,5 s). Myös kömpelö ajo Portaissa riitti kultaan (8,4 s, kun raja oli 10 s).
3. **Tulosikkunan otsikko** näytti muodon "Asemalle!: maali!".

## Mitä korjattiin
- `parkour/sense.ts`: uusi `freeSpot()` etsii lähimmän vapaan kohdan renkaittain enintään 1,6 m päästä.
- `movementController.ts`: uusi `unstick()`. Jos maassa oleva keho on esteen sisällä edes kyykyssä (liukuessa liukukorkeudella), se siirretään lähimpään vapaaseen kohtaan. Jos keho mahtuu paikalleen, mitään ei tapahdu. Tarkistus on yksi `blocked`-kutsu ruutua kohden, eikä sen kustannusta pystynyt mittaamaan (noin 5 µs per ruutu ennen ja jälkeen).
- `physics/tumble.ts`: kun keho pysähtyy, ylösnousu alkaa vapaasta kohdasta. Asento lasketaan uudesta juuresta, joten nivelet eivät hyppää.
- `physics/ragdoll.ts`: seinätarkistuksen argumenttijärjestys korjattu (minne, mistä).
- Mitalit:
  - Asemalle!: kulta = pituus/8,1 + 0,5 s, eli juuri ja juuri puhtaalla täysvauhtisella juoksulla.
  - Portaat: 7 / 9,5 / 14 s.
  - Seinät: 11 / 15 / 22 s.
- Tulosikkunan otsikko on nyt "Maali: <radan nimi>".

## Testit
- 215 testiä menee läpi. Uusia on kaksi: esteen sisältä pääsee ulos ja juoksemaan, ja tumble päättyy vapaaseen kohtaan esteen vieressä. `npx tsc -b` on puhdas, ja `npm run build` onnistuu.
- Ylösnousutestin mittari muuttui. Ennen testi vaati, että mikään nivel ei liiku yli 0,1 m ruudussa. Kun ragdollin seinätörmäys korjattiin, keho jää eri asentoon, ja jalka pyyhkäisee ylösnousussa nopeammin, enimmillään 0,137 m ruudussa. Testi tarkistaa nyt kaksi asiaa:
  - ettei mikään nivel nyki eli liiku ruudussa paljon enemmän kuin edellisessä (alle 0,03 m, mitattu 0,014 m)
  - että nopeinkin raaja liikkuu alle 0,16 m ruudussa.

## Rajoitukset ja jatko
- Kun hahmo nousee seinän vieressä kasvot seinään päin, jalka voi käväistä hetken seinän pinnan sisällä. Kunnollinen korjaus olisi nousun suunnan valinta esteet huomioiden.
- Kaupunkiradan portit seuraavat kävelyreittiä. Suora linja porttien välillä voi kulkea puun kautta, joten pelaajan pitää väistää.
- Seinät ja tanko -rataa ei ole ajettu automaattisesti maaliin asti. Se kannattaa testata käsin.
- Yläpalkin logossa lukee yhä "KERAVA SIMULATOR" ja päävalikossa "SHERWOOD". Nimen vaihtaminen on tuotepäätös, joten sitä ei muutettu.

Kuvakaappaukset: `/mnt/project-files/screenshots/parkour-vaihe7/`.
