# Sprint 7 – vaihe 4: Realistinen pelaajahahmo

## Mitä tutkittiin
- Pelaaja oli koodissa rakennettu, tyylitelty ihmishahmo (`buildHumanoid`). Sen 18 luun luuranko (`animation/rig.ts`) ajaa kaikkea: animaattoria, IK:ta, jalkojen sijoitusta, ragdollia ja kädessä pidettäviä esineitä.
- Lisensoitavia realistisia ihmismalleja verkossa:
  - Mixamo- ja Ready Player Me -mallien ehdot rajoittavat jakelua.
  - Monet ilmaiset mallit ovat CC-BY-tasoa tai epäselviä.
  - MakeHumanin pohjaverkko, targetit, luuranko, painot, järjestelmän vaatteet, hiukset ja ihotekstuurit on julkaistu **CC0**-lisenssillä (2020). Tämä valittiin.
- Kontin verkkorajojen takia data haettiin GitHubista (makehuman, targetit) ja npm:stä (`ara3d-data`, CC0, MakeHumanin järjestelmäassetit pakattuina). Lähteet ja lisenssit ovat tiedostoissa `tools/character/README.md` ja `public/models/kerava-runner.LICENSE.txt`.

## Toteutus
- **`tools/character/`** on toistettava rakennusputki. Data ei ole repossa, vain tulos.
  - `prepTextures.py`: iho, vaatteet (T-paita värjätty hiilenharmaaksi ja MakeHuman-logo maalattu pois), kengät, hiukset, silmät, kulmakarvat ja ripset.
  - `buildRunner.ts`: muotoilu (nuori urheilullinen mies), vaatteiden sovitus MakeHumanin tavalla ja ihon piilotus vaatteiden alta. 163 luun painot yhdistetään pelin 18 luuhun. Raajat käännetään ja venytetään pelin lepoasennon niveliin, kädet A-asennosta alas ja varpaat suoraan eteen.
  - `glbWriter.ts`: oma GLB-kirjoitin (luuranko, PBR-materiaalit, upotetut tekstuurit).
- **`public/models/kerava-runner.glb`**: 3,6 Mt, 27 640 kolmiota, 7 osaa (vartalo, vaatteet, kengät, hiukset, silmät, kulmakarvat, ripset). Normaalikartta on vaatteissa. Hiukset, kulmakarvat ja ripset käyttävät alfamaskia.
- **`components/world/humanoid/RealisticHumanoid.tsx`**: malli ladataan kerran ja kloonataan luurankoineen. Luut annetaan samalla `HumanBones`-rajapinnalla kuin proseduraalisella hahmolla.
- `PlayerCharacter.tsx` näyttää realistisen hahmon, kun malli on latautunut. Siihen asti, latausvirheessä tai `?procedural=1`-tilassa näytetään proseduraalinen hahmo. NPC:t pysyvät proseduraalisina.

**Animaatio ja fysiikka:** luiden nimet, vanhemmat ja lepoasento ovat täsmälleen pelin rigin. Siksi samat asennot, IK, jalkojen sijoitus, Rapier-ragdoll (asento luista ja luihin) ja käsiesineet toimivat sellaisinaan. Visuaalinen malli on erillään fysiikasta: kapseli ja ragdollin kappaleet eivät riipu mallin verkosta.

## Testit
- `npm test`: 296/296. Uudet 5 testiä (`animation/runnerModel.test.ts`) tarkistavat:
  - koon alle 5 Mt ja tekstuurit,
  - samat luut, vanhemmat ja lepoasennon nivelet ilman lepokiertoja,
  - täysikokoisen ihmisen, jonka jalat ovat y = 0:ssa ja kasvot +z:aan päin,
  - jokaisen verteksin painot rigin luille summalla 1 ilman NaN-arvoja,
  - käsien verteksit käden luulla.
- `npx tsc -b`: puhdas. `npm run build`: OK (malli kopioituu `dist/models/`).
- **Pelitesti oikealla kartalla:**
  - Lähikuvat paikallaan, juoksussa ja holvissa kaiteen yli: kädet tarttuvat kaiteeseen, vaatteet ja iho seuraavat luita.
  - 8 m pudotus → Rapier-ragdoll → nousu → kävely toimii. Realistinen hahmo makaa ja nousee oikein.
  - Kuvat: `sprint7/hahmo-pelissa.png`, `hahmo-lahikuva.png`.

## Suorituskyky
- Proseduraalinen hahmo oli yksi drawcall. Realistinen hahmo on 7 drawcallia ja 27,6 tuhatta kolmiota, mikä on pieni kustannus yhdelle hahmolle.
- Malli ladataan taustalla, eikä se kasvata JS-bundlea.

## Rajoitukset ja seuraavaksi
- Hahmoeditorin värit (paita, housut, iho) eivät vielä vaikuta realistiseen malliin, joka näyttää aina samalta. Eri vaatesarjoja ja ihoja voi lisätä samalla putkella myöhemmin.
- Kasvot ovat staattiset (ei ilmeitä eikä silmänräpäyksiä). Sormet ovat yhtä käden luuta, joten käsi ei nyrkkiydy.
- Lepoasennon olkapäät ovat hieman kapeat, koska kädet laskettiin A-asennosta.
- Seuraavaksi vaihe 5: animaatioiden integrointi (siirtymät, fyysiset reaktiot, tasapainoilu).
