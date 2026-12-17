# Pelaajahahmon rakennus (`public/models/kerava-runner.glb`)

Realistinen pelaajahahmo rakennetaan **MakeHumanin CC0-datasta**. Pohjaverkko, muototargetit, luuranko ja painot, vaatteet, kengät, hiukset, silmät ja ihotekstuurit on julkaistu CC0 1.0 -lisenssillä (MakeHuman, syyskuu 2020). Mallia ei ole kopioitu mistään pelistä eikä kaupallisesta mallikirjastosta. Liikekaappausdataa ei käytetä: animaatio on pelin omaa.

## Lähteet
| Data | Mistä | Lisenssi |
|---|---|---|
| Muototargetit (`macrodetails/*.target`) | `github.com/makehumancommunity/makehuman`, `makehuman/data/targets/macrodetails` | CC0 1.0 (`LICENSE.md`, osio C) |
| Pohjaverkko, painot, nivelet, vaatteet, hiukset, silmät ja tekstuurit (`*.pack`) | npm-paketti `ara3d-data@1.3.1` (MakeHumanin järjestelmäassetit pakattuna) | CC0 1.0 (paketin `assets/LICENSE.txt`) |

Käytetyt assetit: pohjaverkko, `male_casualsuit02` (T-paita värjätty hiilenharmaaksi ja MakeHuman-logo poistettu rinnasta), `shoes02`, `short02`-hiukset, `high-poly`-silmät (ruskea), `eyebrow001`, `eyelashes01` ja `young_caucasian_male`-iho. ara3d-datan CMU-liikekaappauksia ei käytetä.

## Ajo
```sh
# 1. data (ei tallenneta repoon)
mkdir -p /tmp/mh && cd /tmp/mh
npm pack ara3d-data@1.3.1 && tar xzf ara3d-data-1.3.1.tgz
git clone --depth 1 --filter=blob:none --sparse https://github.com/makehumancommunity/makehuman.git mh
(cd mh && git sparse-checkout set --no-cone 'makehuman/data/targets/macrodetails/*')
# 2. tekstuurit ja malli
cd <repo>
python3 tools/character/prepTextures.py /tmp/mh/package/assets/textures
npx vite-node tools/character/buildRunner.ts /tmp/mh/package/assets /tmp/mh/mh/makehuman/data/targets/macrodetails
```

## Mitä skripti tekee
1. Muotoilee pohjaverkon nuoreksi, urheilulliseksi mieheksi. Lihaksikkuus on keskiarvon ja maksimin puolivälissä, paino keskimääräinen.
2. Sovittaa vaatteet ja muut osat MakeHumanin tapaan: kolme viitepistettä ja skaalattu siirtymä. Vaatteiden alle jäävä iho poistetaan, jotta se ei pistä läpi.
3. Yhdistää MakeHumanin 163 luun painot pelin 18 luuhun (`src/game/animation/rig.ts`). Sormet menevät käteen, kasvot päähän, kiertoluut raajaan, ja olkapää jakautuu puoliksi rinnan ja olkavarren kesken.
4. Kääntää ja venyttää raajat niin, että nivelet osuvat pelin lepoasennon niveliin, ja laskee kädet A-asennosta alas. Luiden lepoasento on sama kuin proseduraalisella hahmolla, joten sama animaatio, ragdoll ja kädessä pidettävät esineet toimivat suoraan.
5. Kirjoittaa GLB:n omalla kirjoittimella (`glbWriter.ts`): yksi luuranko, osat omina mesheinään ja tekstuurit upotettuina (3,6 Mt).

Testi `src/game/animation/runnerModel.test.ts` tarkistaa mallin: luut, lepoasento, koko, painot ja ettei NaN-arvoja ole.
