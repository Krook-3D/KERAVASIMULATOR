# Sprint 7 – vaihe 5: Animaatioiden integrointi ja fyysiset reaktiot

## Mitä tutkittiin
- Animaattori (`animation/animator.ts`) häivyttää jo tilasta toiseen: vaihtoon liikkeeseen 22/s, ilmaan 14/s ja takaisin askellukseen 12/s. Askellus on liukumaton, ja nousu ragdollista on omansa (`getup.ts`).
- `PlayerCharacter` hoiti jo laskeutumisen notkahduksen (`landingDip`), kiihdytyksen nojan ja jalkojen sijoituksen.
- Puuttui kehon massan tuntu:
  - vartalo ei kallistunut kaarteessa,
  - pää ei vakautunut,
  - laskeutuminen ja seinään törmäys eivät näkyneet ylävartalossa ja käsissä.
- Myöskään kapealla tasolla tasapainoilua ei ollut (spec osa 6: "balance").

## Toteutus
### Fyysiset reaktiot (`animation/secondaryMotion.ts`)
Jousi-vaimennin-järjestelmät animaation päällä. Avainruutuja ei ole: vasteet tulevat kehon nopeudesta ja tapahtumista.
- **Kaarre:** sivuttaiskiihtyvyys kehon koordinaatistossa kallistaa vartaloa kaarteen sisään (enintään 0,28 rad), ja vartalo palaa suoraan.
- **Pää:** pitää 70 % vartalon kallistuksesta poissa silmistä, eli katse pysyy vaakasuorassa.
- **Laskeutuminen:** rintakehä taittuu eteen ja kädet heilahtavat ylös laskeutumisnopeuden mukaan, kovemmasta enemmän. Lopuksi tila tasaantuu. Kieriminen ei aiheuta tätä.
- **Törmäys:** kun juoksu pysähtyy seinään yli 3 m/s vauhdista ilman kaatumista, ylävartalo nytkähtää taakse.
- **Tasapainoilu:** kädet levittyvät ja vartalo huojuu jalkojen yllä.
- Valmiit liikkeet (holvit, kiipeäminen, roikkuminen, liuku, seinäjuoksu, ragdoll ja nousu) ohittavat tason. Jouset lepäävät silloin, joten luovutus takaisin ei nytkähdä.

### Tasapainoilu kapealla tasolla (`movementController.ts`)
- `onNarrowTop()` lukee pelkästä maakyselystä, putoaako maa molemmilta puolilta kulkusuunnan poikki (leveys alle 0,6 m). Tämä löytää muurien päälliset, betoniporsaat ja korkeiden muurien harjat. Tyyppitageja ei käytetä.
- `Mover.narrow` (0–1, pehmennetty):
  - nopeus rajataan 3,2 m/s:iin, joten sprintti hidastuu varovaisiksi askeliksi,
  - kapealla ei käännytä liukuen (skid), jolloin keho ei luiskahda reunalta.
- `__keravaMove()` näyttää `narrow`-arvon.

## Testit
- `npm test`: 304/304. Uusia testejä on 8 (`animation/secondaryMotion.test.ts`):
  - lepo on nolla,
  - vasen kaarre kallistaa vasemmalle rajattuna, pää vastakallistuu ja vartalo palaa suoraan,
  - laskeutuminen: kovempi antaa enemmän, rajattu, tasaantuu,
  - törmäys nytkäyttää taakse,
  - kapealla kädet levittyvät ja vartalo huojuu,
  - valmiit liikkeet nollaavat, dt 0 ja pitkät ruudut pysyvät äärellisinä ja rajattuina,
  - 0,45 m muurin harjalla sprintti rajautuu, `narrow` > 0,9 ja keho pysyy päällä,
  - 3 m leveällä tasolla sprintti on täysi.
- `npx tsc -b`: puhdas. `npm run build`: OK.
- **Pelitesti oikealla kartalla:** asemalla matalan muurin harjalle päästyä `narrow` nousi arvoon 1,0. Hahmo käveli kädet levällään (kuva `sprint7/tasapaino.png`). Juoksu, holvi ja ragdoll toimivat kuten vaiheessa 4.

## Suorituskyky
Neljä jousta ja kaksi maakyselyä ruutua kohden: mitätön.

## Rajoitukset ja seuraavaksi
- Ohuilla kaiteilla (6 cm) ei voi tasapainoilla. Rapierin kapseli ei pysy niin ohuella, joten kaiteen yli holvataan. Kaiteella kävely vaatisi oman "rail"-liikkeen, jossa keho lukitaan kaiteeseen.
- Osittaista ragdollia (vain osuman saanut raaja) ei ole. Kaatuminen on edelleen koko kehon ragdoll suojautumisineen (vaihe 2).
- Seuraavaksi vaihe 6: visuaalinen viimeistely.
