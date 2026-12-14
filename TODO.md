# TODO

Vaiheet: ks. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#8-kehitysjärjestys).

## Vaihe 1: Projektin pohja ✅
- [x] Arkkitehtuuri, kansiorakenne, MVP-lista, tietomalli, UI-rakenne, karttaratkaisu
- [x] Vite + React + TypeScript
- [x] 3D-maailma (React Three Fiber): maa, tiet, rata, vedet, puistot, rakennukset
- [x] OSM-hakuskripti `npm run fetch:osm` + väliaikainen keskusta ilman dataa
- [x] Low-poly-pelaajahahmo Keravan asemalla, kävelyanimaatio
- [x] Klikkaa ja kävele, seinätörmäys
- [x] Kolmannen persoonan kamera: raahaus, rulla, nuolet / WASD
- [x] Läpinäkyvä reikä rakennuksissa kameran ja pelaajan välissä

## Grafiikka ja intro ✅
- [x] Taivas, pilvet, ympäristövalo, varjot, AO/bloom (Korkea/Kevyt-valinta HUDissa)
- [x] Proseduraaliset julkisivut ikkunoineen, harjakatot, suomalainen värimaailma
- [x] Jalkakäytävät, tiemerkinnät, katuvalot, parkkiautot, rata ratapölkkyineen
- [x] Kuuset, männyt ja koivut
- [x] Keravan asema: laituri, katos, asemarakennus, kyltit, penkit, matkustajat
- [x] Lähijuna liukuovineen, kiertää asemalla
- [x] Intro: lipuntarkastaja heittää pelaajan ulos junasta ("Voihan vittu."), ohitettavissa
- [ ] Omat glTF-mallit myöhemmin, äänet ja musiikki
- [x] Hahmolle ja junalle törmäys (raiteet, asemarakennus, sillat), NPC-reitinhaku (Sprint 6)

## Vaihe 2: Pelin UI-runko ✅
- [x] HUD: level, XP-palkki, raha, energia
- [x] Alapalkki: Kartta / Hahmo / Skillit / Reppu / Questit
- [x] Paneelikomponentti kartan päälle
- [x] Visuaalinen teema (fontit, värit)

## Vaihe 3: Player ✅
- [x] Game store (reducer + context)
- [x] Hahmon luonti -ruutu (nimi, väri, K18-vahvistus)
- [x] localStorage-tallennus (`kerava-sim:save`, versio 1)

## Vaihe 4–5: Skillit ja XP
- [x] XP-käyrä `src/game/xp`, tasot 1–99
- [x] Skillit (13) ja skill-paneeli
- [x] Level-up-ääni

## Vaihe 6–7: Liikkuminen ja POI:t
- [ ] ~~Commitoi oikea Keravan data~~ Ei commitoida: jokainen ajaa `npm run fetch:osm` itse, eikä `public/data/kerava-world.json` kuulu repoon
- [x] NPC-reitinhaku rakennusten, seinien, veden ja raiteiden ympäri (`src/game/world/nav.ts`, Sprint 6). Pelaajalla ei ole klikkaa-ja-kävele-reitinhakua, koska ohjaus on WASD
- [x] Minikartta (kääntyy kameran mukana, kello, paketti- ja Pörssi-merkit)
- [ ] Energia kuluu liikkuessa, Running/Endurance XP matkasta
- [ ] 10 POI:ta `src/data/pois.ts`
- [ ] POI-kortti ja aktiviteetit
- [ ] Aktiviteettijärjestelmä: vaatimus, kesto, energiankulutus, XP + saalis (RuneScape-henkinen skillaus)

## Vaihe 8–10: Questit, inventory, NPC:t
- [ ] 5 questia, quest-tracker
- [x] Esineet (124 kpl) ja reppupaneeli
- [ ] 5 NPC:tä, dialogi, kauppa

## Vaihe 10b: Aseman Areena (vain Keravan asemalla)
- [ ] `src/game/duel/`: tila, liikkeet (Tönäisy / Torjunta / Väistö), stamina, vuoron ratkaisu
- [ ] 3–5 NPC-haastajaa `src/data/duelists.ts`
- [ ] Panos ja asemamaksu, palkinnot (XP, raha, rankki, collectible)
- [ ] DuelScreen-UI
- [ ] Myöhemmin: PvP backendin kautta

## Vaihe 10c: Katukauppa, heat ja poliisi (K18)
- [ ] Fiktiiviset aineet ja välittäjä-NPC:t `src/data/street.ts`
- [ ] Markkina: alue- ja päiväkohtaiset hinnat, satunnaistapahtumat
- [ ] Kotivarasto (home-POI) ja repun kantoraja
- [ ] Heat-mittari HUDiin, nousu ja lasku
- [ ] Poliisipartiot kartalle, jahti-minipeli (Running/Endurance)
- [ ] Satunnaiset kotietsinnät: todennäköisyys heatin ja kotivaraston mukaan
- [ ] Kuulustelu: dialogi skill-check-vaihtoehdoilla (Charisma, Knowledge, reputation)
- [ ] Vankila: tuomion kesto, vankila-aktiviteetit ja -NPC:t, takavarikko
- [ ] Charisma- ja Knowledge-skillit
- [ ] Katukaupan maine ja rangit

## Maailma, sisätilat ja ensimmäinen quest ✅
- [x] 3D-maasto, metsät Talmaan päin, joki
- [x] Silta aseman yli, reitinhaku sillan kautta
- [x] Sisätilat: asematunneli, asemahalli, Prisma, vankila, kuntosali, uimahalli
- [x] Quest "Viilattu vapaus"
- [x] Kuntosali: penkki, kyykky, maastaveto, levyjen lastaus, voimarajat

## Seuraavaksi (jono)
- [x] Joukkoliikenne: bussipysäkit, määränpäävalikko, bussi hakee
- [x] Savio: asema, lähijuna Kerava ↔ Savio, Alepa (juna ja Savion bussipysäkki pois käytöstä 12/2026: `SAVIO_TRAVEL_ENABLED`)
- [x] SHERWOOD-alkuvalikko, taustalla ilmakuva Keravasta
- [x] Hahmoeditori ja parturi
- [x] Kokkaus raaka-aineilla, Art-skilli graffiteilla
- [x] Karma ja aura, kaupan vartijat, poliisiasema ja putka
- [x] Esineet common → legendary, 30 paikan reppu, ostoskori
- [x] Maastokätköt, jotka aloittavat questin
- [ ] Tarinan pääketjut alueittain (ks. ARCHITECTURE luku 11)
- [x] Laaja grafiikkakierros, kasvojen yksityiskohdat
- [x] Esineiden 3D-mallit ja ikonit kuntoon
- [x] Koodin laadun tarkistus (yksikkötestit `npm test`)
- [x] Kaupungin elämä: jengit huutelevat, kansalaiset ja perheet, kaikille voi puhua (2–3 valintaa)
- [x] Motonet (spraymaalit, työkalut), Savion Alepa samalla kauppamekaniikalla
- [x] Salin roina-talous (fiktiiviset tuotteet, abstraktit vaikutukset)
- [x] GameWorld.tsx pilkotaan hookeiksi (useShop, useGraffiti, useStashes…)

## Moninpeli ja talous (ks. [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md))
- [x] Suunnitelma: tilit, palvelinauktoriteetti, läsnäolo, kauppa, Pörssi torilla, talouden tasapaino, huijausten esto
- [x] M1 Palvelimen pohja `server/`: Fastify, PostgreSQL-skeema, migraatiot, tilit (K18), sessiot, hahmot
- [x] M2 WebSocket: läsnäolo ja näkyvyysalueet, liikkeen validointi, lähichat, nopeusrajat
- [x] M3 Kirjanpito: raha ja tavarat vain ledgerin kautta, tarkastus
- [x] M4 Pelaajien kauppa: kaksoisvahvistus, atominen commit, dupetustestit
- [x] M5 Client online-tilaan: kirjautuminen, muut pelaajat, chat, kauppaikkuna
- [ ] M5b Online-lompakko ja yksinpelin tallennus yhteen (nyt verkkokaupassa liikkuu palvelimen raha ja reppu, ei paikallinen tallennus)
- [ ] M6 Aktiviteetit, NPC-kaupat ja questit palvelimelle
- [x] M7 Kerava-Pörssi torilla: tietokantaintegraatio, escrow, noutolaatikko, ohjehinta, hintahistoria, Torikauppias (NPC), paviljonki ja Pörssi-ikkuna
- [ ] Online-tavaroiden lähteet palvelimelle (M6): kokkaus, löydöt, työt, jotta muutakin kuin kaupan tavaraa liikkuu
- [ ] M8 Talouden mittarit, admin-työkalut, moderointi, varmuuskopiot
- [ ] M9 Katukauppa ja poliisi palvelimella, Areena PvP

## Marraskuun loppu 2026 ✅
- [x] Pakettipudotukset: laskuvarjolaatikko 6–12 min välein, aina legendaarinen esine (Kultainen sorkkarauta ja Kultainen Nokka 3310 vain paketeista)
- [x] K-Rauta Motonetin viereen, 10 uutta rakennustarviketta
- [x] Talon laajennukset (kukkapenkit, terassi, aita, lisäeristys, pihasauna, autotalli, aurinkopaneelit), maalaus, lepo kotona, vuokraus
- [x] Vuorokausirytmi: aurinko liikkuu, ilta, yö, tähdet, valaistut ikkunat, katulamput, kello
- [x] Kauppahallien julkisivut (Motonet, K-Rauta, salit, uimahalli)
- [x] Bugikierros: quest-esine mahtuu aina reppuun, raha senttitarkkuudella
- [x] Äänet: kaikki tehosteet syntetisoidaan selaimessa (src/audio), ympäristöäänet vuorokauden ja paikan mukaan, askeleet, juna, äänenvoimakkuus valikossa, M mykistää
- [x] Ajettavat autot: Keravan Autotori Motonetin pihalla (3 mallia), ajo W/S/A/D, käsijarru, kolarit, auto jää parkkiin ja tallentuu
- [x] Rata kulkee siltojen ali avoimena, juna seuraa radan korkeutta
- [x] Ahjo: paini ja thaiboxing-sparri ajoituspelinä (6 nuolta per erä, ikkuna kasvaa Kamppailun mukana). Ohilyönnit vähentävät XP:tä; painissa yli puolet ohi → valmentaja niputtaa (−25 % XP), sparrissa ohilyönnit ovat osumia naamaan. Uusi animaatio (`Bout` FightGymInteriorissa): synkattu clinch, kaadot ja pinnaus matolla, sparri kehän lattialla eikä sen sisällä
- [x] Kalastus Keravanjoella: ~26 kalapaikkaa rannalla, onki- ja heittovapa Motonetista, 11 kalaa (salakasta Kuningashaukeen), 6 koomista mutanttikalaa ja roskat. Koho painuu → Space iskee. Vanhan tehtaan putki on täynnä mutantteja. Mutantin syöminen vie HP:ta ja nostaa säteilyä (☢️ HUDissa, laskee itsestään, yli 50 vie HP:ta)
- [x] Taidot tasolle 99 asti
- [x] Hyppy (Space) ja kierintä (Shift): `stepJump`/`rollSpin` (game/world/movement.ts), asennot `poseJump`/`poseRoll`, äänet jump/land/roll. Debug: `window.__keravaSlow = 0.01` hidastaa pelaajan animaatiota
- [x] NPC-liikenne kaduilla (16 autoa, 3 poliisipartiota), autovarkaus seisovasta autosta, poliisin pysäytykset (todennäköisyys kasvaa huumeista ja varastetusta autosta), takaa-ajot ja pidätys
- [x] Autojen korimallit: sedan, pikkuauto, farmari, pakettiauto ja lava-auto pyöreillä muodoilla, heijastava metallimaali, lasit, kromivanteet; pyörät pyörivät, etupyörät kääntyvät ja kori kallistuu
- [x] Puunhakkuu (kaikki puut, ikihongat), Louhinta (8 kivikkoa, 7 kivilajia, jalokivet) ja Käsityö (30 reseptiä työpenkillä), työkalut Motonetista, oma koti sisätilana ja 14 huonekalua mukavuuspisteineen
- [ ] Autot: tankkaus, pysäköintisakot, liikennevalot
- [ ] Taustamusiikki
- [x] Kalastus-skillille oma aktiviteetti (Keravanjoen kalapaikat)

## Myöhemmin
- [ ] PostGIS
- [ ] Maailma chunkeiksi, koko Kerava
- [ ] Omat glTF-mallit (hahmo, puut, maamerkit)
- [ ] Achievementit, daily/weekly, minipelit, GPS

## Sprint 6: aseman hionta ja vakautus (12/2026)
- [x] Vesi (lammet ja joki) estää kävelyn ja ajon; sillat toimivat, ja vedestä pääsee aina pois
- [x] Vanha tallennus rakennuksen sisällä, vedessä, kartan ulkopuolella tai Saviossa alkaa aseman ovelta
- [x] NPC-kävelijät kiertävät talot, seinät, veden ja raiteet (ennen 17/90 käveli talon läpi)
- [x] Kätkön omistajat ja jengit juoksevat talojen ympäri eivätkä läpi
- [x] Kokkaus täydellä repulla ei enää hävitä ruokaa, kaksikätinen esine vapauttaa molemmat kädet, palkkiorahat senttitarkkuudella
- [x] Kaupungin 3D-puu ei piirry uudelleen joka HUD-päivityksellä
- [ ] Alepa on Saviossa, joten sinne ei pääse: siirto Keravan keskustaan?
- [ ] Ilman palvelinta `/api`-kutsut (Pörssi) antavat konsoliin 500-virheitä
- [ ] Perheiden seuraajat kävelevät 0,7–0,8 m sivussa johtajan reitistä, joten ne voivat hipaista seinää
