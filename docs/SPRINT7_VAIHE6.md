# Sprint 7 — Vaihe 6: Visuaalinen viimeistely (esteiden materiaalit)

## Mitä tutkittiin
Vaiheen 3 parkour-esteet piirrettiin yhdellä tasavärisellä `MeshStandardMaterial`-materiaalilla per
(muoto, materiaali)-erä. Esteet näyttivät muovisilta laatikoilta, eikä 15 m seinää ja 1 m
istutuslaatikkoa voinut erottaa pinnan perusteella.

## Ratkaisu
- Uusi `src/components/world/parkourMaterials.ts`: jokaiselle `ObjMaterial`-tyypille generoidaan
  kerran 128×128 laattautuva korkeuskenttä (betonin huokoset ja valusauma, graniitti, tiilikerrokset
  laastisaumoineen, lautalankut, kontin poimutus ja ruoste, harjattu teräs / maalattu metalli).
  Kentästä tehdään värisävy- (`map`), normaali- (`normalMap`) ja karheuskartta (`roughnessMap`,
  vihreä kanava). Ei kuvatiedostoja, ei lisenssikysymyksiä.
- **Metriset UV:t:** `onBeforeCompile` korvaa `uv_vertex`-osan: laatikon tahkojen UV lasketaan
  instanssin omasta skaalasta (hallitseva normaaliakseli) metreinä ja siirretään instanssin
  sijainnilla, joten tekstuuri ei veny pitkillä seinillä eivätkä vierekkäiset kappaleet toistu
  samassa tahdissa. Pylväät (sylinterit) käyttävät tavallisia UV:itä toistolla 2×3.
- Instanssikohtainen väri (`setColorAt`) säilyy: kartta on harmaasävy, joka kerrotaan sävyllä.
- Materiaalit välimuistissa (`parkourMaterial(mat, shape, look)`), sama määrä draw calleja kuin ennen.

## Muutetut tiedostot
- `src/components/world/parkourMaterials.ts` (uusi)
- `src/components/world/parkourMaterials.test.ts` (uusi, 7 testiä: kentät äärellisiä ja järkevällä välillä)
- `src/components/world/ParkourObjects.tsx` (käyttää uutta materiaalia)

## Testit
- `npm test` vihreä, `npx tsc -b` puhdas, `npm run build` OK.
- Pelissä (oikea Kerava-kartta, Playwright): kontti teollisuusalueella (poimutus näkyy, seinäkiipeily
  ja roikunta toimivat yhä), matala betonimuuri asemalla (huokoinen betoni, holvaus toimii), lavat
  (lautarakenne). Kuvat: `sprint7/materiaali-kontti.png`, `materiaali-betoni.png`, `materiaali-lavat.png`.

## Suorituskyky
Tekstuurit 7 materiaalia × 3 karttaa × 128² ≈ 1,4 Mt GPU-muistia mipmappeineen; kaikkien kenttien
generointi kertaluonteisesti noin 80 ms (Node, ilman tekstuurien lähetystä GPU:lle). Draw callit ennallaan (yksi instanced mesh per erä).

## Rajoitukset
- Tekstuurit ovat proseduraalisia ja pieniä; lähikuvassa toisto voi erottua.
- Hahmon GLB-materiaaleja ei muutettu tässä vaiheessa.
- NPC:t ovat yhä proseduraalisia.

## Seuraavaksi
Vaihe 7: koko validointi (kaikki testit, palvelintestit, jumikohdat alikulkutunneleissa,
suorituskyvyn profilointi) ja loppuraportti.
