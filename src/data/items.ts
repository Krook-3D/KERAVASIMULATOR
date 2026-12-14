import type { ItemDef, Rarity } from '../types/game';
import { FISH } from '../game/fishing/fish';

/**
 * Item catalogue. Everything is fictional or generic; brand-like names are
 * parodies. `hands` marks items you can hold (1 = either hand, 2 = both).
 */
type Def = Omit<ItemDef, 'id' | 'stackable'> & { stackable?: boolean };

const defs: Record<string, Def> = {
  // ---- quest
  viila: { name: 'Viila', description: 'Pieni metalliviila, leivottu serkun tuomaan pullaan.', category: 'quest', value: 0, rarity: 'uncommon', icon: '🪚', hands: 1 },
  pulla: { name: 'Serkun pulla', description: 'Vähän kova. Nyt tiedät miksi.', category: 'food', value: 1, rarity: 'common', stackable: true, effects: { energy: 10 }, icon: '🥐' },

  // ---- world finds: tools and weapons-ish (held in the hands)
  ruuvimeisseli: { name: 'Ruuvimeisseli', description: 'Ristipää. Avaa ruuveja ja joskus muutakin.', category: 'tool', value: 3, rarity: 'common', hands: 1, icon: '🪛' },
  jakoavain: { name: 'Jakoavain', description: 'Raskas ja luotettava.', category: 'tool', value: 4, rarity: 'common', hands: 1, icon: '🔧' },
  taskulamppu: { name: 'Taskulamppu', description: 'Paristot puoliksi täynnä.', category: 'tool', value: 4, rarity: 'common', hands: 1, icon: '🔦' },
  koysi: { name: 'Köysi', description: 'Kymmenen metriä punottua köyttä.', category: 'tool', value: 5, rarity: 'common', hands: 1, icon: '🪢' },
  ketju: { name: 'Ketju', description: 'Ruosteinen pyöränlukon ketju.', category: 'tool', value: 6, rarity: 'common', hands: 1, icon: '⛓️' },
  spraymaali: { name: 'Spraymaali, musta', description: 'Spraymaalitölkki graffiteihin. Pidä kädessä ja maalaa seinään.', category: 'tool', value: 6, rarity: 'common', stackable: true, hands: 1, icon: '🎨', price: 7 },
  spray_punainen: { name: 'Spraymaali, punainen', description: 'Spraymaalitölkki graffiteihin. Pidä kädessä ja maalaa seinään.', category: 'tool', value: 6, rarity: 'common', stackable: true, hands: 1, icon: '🎨', price: 7 },
  spray_sininen: { name: 'Spraymaali, sininen', description: 'Spraymaalitölkki graffiteihin. Pidä kädessä ja maalaa seinään.', category: 'tool', value: 6, rarity: 'common', stackable: true, hands: 1, icon: '🎨', price: 7 },
  spray_keltainen: { name: 'Spraymaali, keltainen', description: 'Spraymaalitölkki graffiteihin. Pidä kädessä ja maalaa seinään.', category: 'tool', value: 6, rarity: 'common', stackable: true, hands: 1, icon: '🎨', price: 7 },
  spray_vihrea: { name: 'Spraymaali, vihreä', description: 'Spraymaalitölkki graffiteihin. Pidä kädessä ja maalaa seinään.', category: 'tool', value: 6, rarity: 'common', stackable: true, hands: 1, icon: '🎨', price: 7 },
  spray_valkoinen: { name: 'Spraymaali, valkoinen', description: 'Spraymaalitölkki graffiteihin. Pidä kädessä ja maalaa seinään.', category: 'tool', value: 6, rarity: 'common', stackable: true, hands: 1, icon: '🎨', price: 7 },
  spray_pinkki: { name: 'Spraymaali, pinkki', description: 'Spraymaalitölkki graffiteihin. Pidä kädessä ja maalaa seinään.', category: 'tool', value: 6, rarity: 'common', stackable: true, hands: 1, icon: '🎨', price: 7 },
  puukko: { name: 'Puukko', description: 'Perinteinen suomalainen puukko tupessa. Työkalu, ei lelu.', category: 'tool', value: 12, rarity: 'uncommon', hands: 1, icon: '🔪' },
  shankki: { name: 'Shänkki', description: 'Itse teroitettu. Ei kannata jäädä kiinni tämän kanssa.', category: 'tool', value: 8, rarity: 'uncommon', hands: 1, harm: 4, icon: '🗡️' },
  sorkkarauta: { name: 'Sorkkarauta', description: 'Avaa laatikot, ovet ja keskustelut.', category: 'tool', value: 14, rarity: 'uncommon', hands: 1, icon: '🦯' },
  pesapallomaila: { name: 'Pesäpallomaila', description: 'Kotimaisen pesäpallon maila. Lyöntiin tarkoitettu.', category: 'tool', value: 15, rarity: 'uncommon', hands: 2, icon: '🏏' },
  voimapihdit: { name: 'Voimapihdit', description: 'Katkaisee lukot ja ketjut kuin voita.', category: 'tool', value: 35, rarity: 'rare', hands: 2, icon: '✂️' },
  rallakka: { name: 'Rälläkkä', description: 'Akkukäyttöinen kulmahiomakone. Kipinät lentää.', category: 'tool', value: 80, rarity: 'epic', hands: 2, icon: '⚙️' },
  kiikarit: { name: 'Kiikarit', description: 'Hyvä tiedusteluun.', category: 'tool', value: 18, rarity: 'uncommon', hands: 2, icon: '🔭' },
  avainnippu: { name: 'Avainnippu', description: 'Kymmenen avainta. Mihin ne käyvät?', category: 'misc', value: 10, rarity: 'uncommon', icon: '🗝️' },

  // ---- wearables and valuables
  commandopipo: { name: 'Commandopipo', description: 'Musta pipo silmäreiillä. Talvella lämmin, poliisille epäilyttävä.', category: 'equipment', value: 4, rarity: 'common', equipSlot: 'head', icon: '🥷' },
  lippis: { name: 'Lippis', description: 'Lippalakki lippa taaksepäin.', category: 'equipment', value: 3, rarity: 'common', equipSlot: 'head', icon: '🧢' },
  aurinkolasit: { name: 'Aurinkolasit', description: 'Peililinssit. Sisälläkin.', category: 'equipment', value: 9, rarity: 'uncommon', equipSlot: 'accessory', icon: '🕶️' },
  tyomiehenliivi: { name: 'Huomioliivi', description: 'Keltainen huomioliivi. Kukaan ei kysy mitään.', category: 'equipment', value: 6, rarity: 'uncommon', equipSlot: 'body', icon: '🦺' },
  kultaketju: { name: 'Kultaketju', description: 'Paksu kaulaketju. Aito? Ehkä.', category: 'collectible', value: 120, rarity: 'rare', equipSlot: 'accessory', icon: '📿' },
  hopearasia: { name: 'Hopeinen savukerasia', description: 'Kaiverrettu nimikirjaimin "E.K."', category: 'collectible', value: 60, rarity: 'rare', icon: '🚬' },
  nokka3310: { name: 'Nokka 3310', description: 'Vanha kännykkä, akku kestää viikon. Kerääjien himoitsema.', category: 'collectible', value: 70, rarity: 'rare', icon: '📱' },
  timanttisormus: { name: 'Timanttisormus', description: 'Joku etsii tätä varmasti.', category: 'collectible', value: 400, rarity: 'epic', icon: '💍' },
  kultakello: { name: 'Kultainen Rolux', description: 'Kultainen rannekello. Painava, kiiltävä ja täysin hillitön.', category: 'collectible', value: 1500, rarity: 'legendary', equipSlot: 'accessory', icon: '⌚' },
  kultaranneke: { name: 'Kultaranneke', description: 'Painava kultainen ranneke, leimat kunnossa. Aito.', category: 'collectible', value: 180, rarity: 'rare', equipSlot: 'accessory', icon: '🔗' },
  terasrolux: { name: 'Rolux Teräs', description: 'Teräksinen Rolux. Raskas, hiljaa tikittävä ja aito.', category: 'collectible', value: 450, rarity: 'rare', equipSlot: 'accessory', icon: '⌚' },
  // fakes: look the part from a distance, worth next to nothing
  feikkiketju: { name: 'Kultaketju (feikki)', description: 'Kiiltää kuin aito, kunnes kaula muuttuu vihreäksi.', category: 'collectible', value: 4, rarity: 'common', equipSlot: 'accessory', icon: '📿' },
  feikkiranneke: { name: 'Kultaranneke (feikki)', description: 'Kevyt kuin muovi. Koska se on muovia.', category: 'collectible', value: 3, rarity: 'common', equipSlot: 'accessory', icon: '🔗' },
  feikkirolux: { name: 'Rolux (feikki)', description: 'Sekuntiviisari nykii ja logossa lukee ROLUKS. Torilta parilla kympillä.', category: 'collectible', value: 8, rarity: 'common', equipSlot: 'accessory', icon: '⌚' },
  // package drops only
  kultasorkkarauta: { name: 'Kultainen sorkkarauta', description: 'Kullattu sorkkarauta. Avaa samat paikat kuin tavallinenkin, mutta tyylillä.', category: 'tool', value: 2000, rarity: 'legendary', hands: 1, icon: '🦯' },
  kultanokka: { name: 'Kultainen Nokka 3310', description: 'Kullattu Nokka 3310. Matopeli on nyt luksusta.', category: 'collectible', value: 1800, rarity: 'legendary', icon: '📱' },
  kultaharkko: { name: 'Kultaharkko', description: 'Mistä tämä on tänne tullut?', category: 'collectible', value: 2500, rarity: 'legendary', icon: '🥇' },

  // ---- junk
  tolkki: { name: 'Tyhjä tölkki', description: 'Pantti 15 senttiä.', category: 'misc', value: 0.15, rarity: 'common', stackable: true, icon: '🥫' },
  pullo: { name: 'Pantillinen pullo', description: 'Pantti 40 senttiä.', category: 'misc', value: 0.4, rarity: 'common', stackable: true, icon: '🍾' },
  kebabkuponki: { name: 'Kebab-kuponki', description: '"Toinen rulla puoleen hintaan." Vanhentunut?', category: 'misc', value: 1, rarity: 'common', stackable: true, icon: '🎟️' },
  lottokuponki: { name: 'Lottokuponki', description: 'Raaputtamaton. Tänään se on sinun päiväsi.', category: 'misc', value: 2, rarity: 'uncommon', stackable: true, icon: '🎫' },
  rikkinainenpuhelin: { name: 'Rikkinäinen puhelin', description: 'Näyttö säpäleinä. Osat voi myydä.', category: 'misc', value: 5, rarity: 'common', icon: '📵' },
  potkulautaakku: { name: 'Potkulaudan akku', description: 'Sähköpotkulaudan akku. Raskas.', category: 'material', value: 25, rarity: 'uncommon', icon: '🔋' },

  // ---- building materials (Motonet)
  lauta: { name: 'Lauta', description: 'Höylätty rakennuslauta 2×4. Rungot, seinät ja puutyöt.', category: 'material', value: 3, rarity: 'common', stackable: true, price: 6, icon: '🪵' },
  sementti: { name: 'Sementtisäkki', description: '25 kg säkki. Sekoita vedellä, valuta perustukseen.', category: 'material', value: 4, rarity: 'common', stackable: true, price: 9, icon: '🧱' },
  kattopelti: { name: 'Kattopelti', description: 'Profiloitu teräspelti. Ei vuoda, kolisee sateella.', category: 'material', value: 7, rarity: 'common', stackable: true, price: 14, icon: '🔩' },
  ikkuna: { name: 'Ikkuna', description: 'Kolmilasinen ikkuna karmeineen.', category: 'material', value: 18, rarity: 'uncommon', stackable: true, price: 35, icon: '🪟' },
  // K-Rauta: extensions and finishing for a finished house
  terassilauta: { name: 'Terassilauta', description: 'Painekyllästetty lauta. Kestää grillibileet ja sateen.', category: 'material', value: 2, rarity: 'common', stackable: true, price: 5, icon: '🪵' },
  aitaelementti: { name: 'Aitaelementti', description: 'Valmis säleaitaelementti 1,8 m. Naapuri ei enää kurki.', category: 'material', value: 10, rarity: 'common', stackable: true, price: 22, icon: '🚧' },
  multasakki: { name: 'Multasäkki', description: '50 litraa puutarhamultaa.', category: 'material', value: 2, rarity: 'common', stackable: true, price: 5, icon: '🟫' },
  kukkasipulit: { name: 'Kukkasipulit', description: 'Tulppaaneja ja narsisseja. Kevät tulee.', category: 'material', value: 3, rarity: 'common', stackable: true, price: 7, icon: '🌷' },
  eriste: { name: 'Mineraalivilla', description: 'Eristelevy. Kutittaa, mutta lämmittää.', category: 'material', value: 5, rarity: 'common', stackable: true, price: 11, icon: '🧽' },
  kiuas: { name: 'Sähkökiuas', description: '6 kW kiuas kivineen. Löylyä!', category: 'material', value: 140, rarity: 'uncommon', stackable: true, price: 290, icon: '♨️' },
  tiili: { name: 'Tiili', description: 'Punatiili. Kestää sukupolvia.', category: 'material', value: 0.6, rarity: 'common', stackable: true, price: 1.5, icon: '🧱' },
  nostoovi: { name: 'Autotallin nosto-ovi', description: 'Lamellinen nosto-ovi kaukosäätimellä.', category: 'material', value: 120, rarity: 'uncommon', stackable: true, price: 240, icon: '🚪' },
  talomaali: { name: 'Talomaali', description: '10 litran ämpäri ulkomaalia. Värin saa valita.', category: 'material', value: 10, rarity: 'common', stackable: true, price: 24, icon: '🪣' },
  aurinkopaneeli: { name: 'Aurinkopaneeli', description: '400 W paneeli. Sähkölasku pienenee, vuokra nousee.', category: 'material', value: 90, rarity: 'uncommon', stackable: true, price: 180, icon: '🔆' },

  // ---- groceries (shops)
  maito: { name: 'Maito', description: 'Litra kevytmaitoa.', category: 'food', value: 0.5, rarity: 'common', stackable: true, price: 1.2, icon: '🥛', effects: { energy: 4 } },
  kananmunat: { name: 'Kananmunat', description: 'Kuuden kennon pakkaus.', category: 'food', value: 1, rarity: 'common', stackable: true, price: 2.5, icon: '🥚' },
  jauhot: { name: 'Vehnäjauhot', description: 'Leivontaan.', category: 'food', value: 0.5, rarity: 'common', stackable: true, price: 1.3, icon: '🌾' },
  makkara: { name: 'Lenkkimakkara', description: 'Grillattuna paras.', category: 'food', value: 1, rarity: 'common', stackable: true, price: 3.2, icon: '🌭', effects: { energy: 6 } },
  peruna: { name: 'Perunat', description: 'Kilon pussi.', category: 'food', value: 0.5, rarity: 'common', stackable: true, price: 1.5, icon: '🥔' },
  juusto: { name: 'Juusto', description: 'Kermajuustoa, 500 g.', category: 'food', value: 2, rarity: 'common', stackable: true, price: 5.9, icon: '🧀', effects: { energy: 5 } },
  leipa: { name: 'Ruisleipä', description: 'Reikäleipä, tietysti.', category: 'food', value: 0.8, rarity: 'common', stackable: true, price: 2.2, icon: '🍞', effects: { energy: 8 } },
  kahvi: { name: 'Kahvipaketti', description: 'Vaalea paahto, 500 g.', category: 'food', value: 2, rarity: 'common', stackable: true, price: 5.5, icon: '☕' },
  energiajuoma: { name: 'Energiajuoma', description: 'Tölkki sokeria ja kofeiinia.', category: 'food', value: 0.8, rarity: 'common', stackable: true, price: 1.9, icon: '🥤', effects: { energy: 15 } },
  karkkipussi: { name: 'Karkkipussi', description: 'Irtokarkkeja, enimmäkseen salmiakkia.', category: 'food', value: 1, rarity: 'common', stackable: true, price: 3.5, icon: '🍬', effects: { energy: 10 } },
  pakastepizza: { name: 'Pakastepizza', description: 'Kinkku-ananas. Kiistanalainen.', category: 'food', value: 1, rarity: 'common', stackable: true, price: 3.9, icon: '🍕', effects: { energy: 12 } },
  kerma: { name: 'Kuohukerma', description: '2 dl, risottoon ja kastikkeisiin.', category: 'food', value: 0.47, rarity: 'common', stackable: true, price: 1.4, icon: '🥛', effects: { energy: 3 } },
  jauheliha: { name: 'Jauheliha', description: '400 g naudan jauhelihaa.', category: 'food', value: 1.5, rarity: 'common', stackable: true, price: 4.5, icon: '🥩' },
  broileri: { name: 'Broilerin fileet', description: 'Marinoimaton, 450 g.', category: 'food', value: 1.97, rarity: 'common', stackable: true, price: 5.9, icon: '🍗' },
  pulla_k: { name: 'Korvapuusti', description: 'Kaupan leipomon tuore pulla.', category: 'food', value: 0.5, rarity: 'common', stackable: true, price: 1.5, icon: '🥐', effects: { energy: 8 } },
  sipuli: { name: 'Sipuli', description: 'Keltasipuli, 500 g.', category: 'food', value: 0.3, rarity: 'common', stackable: true, price: 0.9, icon: '🧅' },
  tomaatti: { name: 'Tomaatit', description: 'Kotimaisia kirsikkatomaatteja.', category: 'food', value: 0.83, rarity: 'common', stackable: true, price: 2.5, icon: '🍅', effects: { energy: 2 } },
  omena: { name: 'Omena', description: 'Punainen ja rapea.', category: 'food', value: 0.2, rarity: 'common', stackable: true, price: 0.6, icon: '🍎', effects: { energy: 3 } },
  pasta: { name: 'Spagetti', description: '500 g pastaa.', category: 'food', value: 0.37, rarity: 'common', stackable: true, price: 1.1, icon: '🍝' },
  riisi: { name: 'Riisi', description: 'Jasmiiniriisi, 1 kg.', category: 'food', value: 0.73, rarity: 'common', stackable: true, price: 2.2, icon: '🍚' },
  mausteet: { name: 'Maustepurkki', description: 'Mustapippuria ja suolaa.', category: 'food', value: 0.63, rarity: 'common', stackable: true, price: 1.9, icon: '🧂' },
  sipsit: { name: 'Sipsipussi', description: 'Ranch-maustetut.', category: 'food', value: 0.8, rarity: 'common', stackable: true, price: 2.4, icon: '🥔', effects: { energy: 5 } },
  jaatelo: { name: 'Jäätelö', description: 'Vanilja, 1 l.', category: 'food', value: 1.3, rarity: 'common', stackable: true, price: 3.9, icon: '🍨', effects: { energy: 6 } },
  // ---- cooked food
  grillimakkara: { name: 'Grillimakkara', description: 'Sinappia päälle ja nautiskele.', category: 'food', value: 2.8, rarity: 'common', stackable: true, icon: '🌭', effects: { energy: 22 } },
  munakas: { name: 'Munakas', description: 'Kuohkea ja kultainen.', category: 'food', value: 2.5, rarity: 'common', stackable: true, icon: '🍳', effects: { energy: 20 } },
  perunamuusi: { name: 'Perunamuusi', description: 'Voita ja maitoa, kuten mummolla.', category: 'food', value: 3.2, rarity: 'common', stackable: true, icon: '🥔', effects: { energy: 26 } },
  letut: { name: 'Letut', description: 'Hillon kanssa parhaat.', category: 'food', value: 4.0, rarity: 'common', stackable: true, icon: '🥞', effects: { energy: 32 } },
  lihapullat: { name: 'Lihapullat', description: 'Kotitekoiset, oikeat lihapullat.', category: 'food', value: 5.2, rarity: 'common', stackable: true, icon: '🧆', effects: { energy: 42 } },
  bolognese: { name: 'Spagetti bolognese', description: 'Pitkään haudutettu kastike.', category: 'food', value: 6.9, rarity: 'common', stackable: true, icon: '🍝', effects: { energy: 55 } },
  broileririisi: { name: 'Broileririisi', description: 'Proteiinia salille.', category: 'food', value: 7.5, rarity: 'common', stackable: true, icon: '🍛', effects: { energy: 60 } },
  lammitettypizza: { name: 'Grillattu pizza', description: 'Rapea pohja, sula juusto.', category: 'food', value: 3.0, rarity: 'common', stackable: true, icon: '🍕', effects: { energy: 24 } },
  palanut: { name: 'Palanut annos', description: 'Hiiltä. Syötävä, juuri ja juuri.', category: 'food', value: 0.4, rarity: 'common', stackable: true, icon: '🔥', effects: { energy: 3 } },
  // ---- gym roina (fictional, see game/gym/roina.ts)
  tankkioljy: { name: 'Tankkiöljy', description: 'Pieni ruskea pullo, etiketissä hauis ja salama. Fiktiivinen salituote.', category: 'drug', value: 0, rarity: 'rare', stackable: true, harm: 2, icon: '🧴' },
  massamix: { name: 'Massamix-X', description: '"Ammattilaisille." Pakkaus on käsin teipattu. Fiktiivinen.', category: 'drug', value: 0, rarity: 'rare', stackable: true, harm: 3, icon: '💉' },
  kuivatin: { name: 'Kuivatin 9000', description: 'Lupaa sixpackin viikossa. Fiktiivinen.', category: 'drug', value: 0, rarity: 'uncommon', stackable: true, harm: 2, icon: '💊' },
  palautin: { name: 'Peptidi P-17 "Palautin"', description: 'Kylmälaukussa säilytettävä ampulli. Fiktiivinen.', category: 'drug', value: 0, rarity: 'uncommon', stackable: true, harm: 1, icon: '🧪' },
  tuplaus: { name: 'GH-Tuplaus', description: 'Kallein kaikista. Pete kutsuu tätä "kultakaivokseksi". Fiktiivinen.', category: 'drug', value: 0, rarity: 'epic', stackable: true, harm: 3, icon: '⚗️' },
  leikkuri: { name: 'Leikkuri-T', description: 'Pete sanoo että tämä "tasoittaa". Fiktiivinen.', category: 'drug', value: 0, rarity: 'uncommon', stackable: true, harm: 1, icon: '💠' },
  // ---- street goods (fictional, see game/street/streetDeals.ts)
  jokivihrea: { name: 'Jokivarren Vihreä', description: 'Pieni minigrip-pussi, jossa jotain vihreää. Fiktiivinen katukama.', category: 'drug', value: 0, rarity: 'uncommon', stackable: true, harm: 3, icon: '🌿' },
  asemanpolly: { name: 'Asemanpölly', description: 'Taiteltu paperinpala. Fiktiivinen katukama.', category: 'drug', value: 0, rarity: 'rare', stackable: true, harm: 4, icon: '🧂' },
  lahijunasieni: { name: 'Lähijunasieni', description: 'Kuivattuja "sieniä" rasiassa. Fiktiivinen katukama.', category: 'drug', value: 0, rarity: 'rare', stackable: true, harm: 3, icon: '🍄' },
  feikkipussi: { name: 'Feikkipussi', description: 'Oreganoa ja talkkia. Sinua huijattiin.', category: 'misc', value: 0, rarity: 'common', stackable: true, icon: '🫙' },
  oljy: { name: 'Moottoriöljy', description: 'Litra 5W-30.', category: 'material', value: 4, rarity: 'common', stackable: true, price: 12, icon: '🛢️' },

  // ---- fishing (Motonet sells the rods; the catch comes from game/fishing/fish.ts)
  onkivapa: { name: 'Onkivapa', description: 'Bambuvapa, koho ja koukku. Kalastukseen Keravanjoella.', category: 'tool', value: 8, rarity: 'common', hands: 1, price: 25, icon: '🎣' },
  heittovapa: { name: 'Heittovapa', description: 'Hiilikuituvapa ja kunnon kela. Kala syö nopeammin eikä pääse irti yhtä helposti.', category: 'tool', value: 50, rarity: 'uncommon', hands: 1, price: 120, icon: '🎣' },

  // ---- Puunhakkuu and Louhinta (game/gathering): tools from Motonet and K-Rauta, the rest from trees and rocks
  kirves: { name: 'Kirves', description: 'Perinteinen puukirves. Kuuset kaatuu. Puunhakkuu 1.', category: 'tool', value: 12, rarity: 'common', hands: 1, price: 29, icon: '🪓' },
  metsurinkirves: { name: 'Metsurin kirves', description: 'Pitkävartinen ja terävä. Nopeampi ja osuu paremmin. Puunhakkuu 20.', category: 'tool', value: 55, rarity: 'uncommon', hands: 2, price: 139, icon: '🪓' },
  moottorisaha: { name: 'Moottorisaha', description: 'Bensakäyttöinen ketjusaha. Kuulosuojaimet suositeltavat. Puunhakkuu 45.', category: 'tool', value: 220, rarity: 'rare', hands: 2, price: 549, icon: '🪚' },
  hakku: { name: 'Hakku', description: 'Raskas kivihakku. Kivet ja kupari irtoaa. Louhinta 1.', category: 'tool', value: 12, rarity: 'common', hands: 2, price: 32, icon: '⛏️' },
  terashakku: { name: 'Teräshakku', description: 'Karkaistu terä, ei tylsy graniitissakaan. Louhinta 20.', category: 'tool', value: 60, rarity: 'uncommon', hands: 2, price: 149, icon: '⛏️' },
  piikkausvasara: { name: 'Piikkausvasara', description: 'Sähkökäyttöinen piikkausvasara. Kallio murenee. Louhinta 45.', category: 'tool', value: 230, rarity: 'rare', hands: 2, price: 589, icon: '🔨' },
  kuusitukki: { name: 'Kuusitukki', description: 'Pätkä kuusen runkoa. Lankuiksi työpenkillä tai sulatusuunin polttopuuksi.', category: 'material', value: 2, rarity: 'common', stackable: true, icon: '🪵' },
  koivutukki: { name: 'Koivutukki', description: 'Valkoinen koivupölkky. Kovaa ja kaunista puuta.', category: 'material', value: 4, rarity: 'common', stackable: true, icon: '🪵' },
  mantytukki: { name: 'Mäntytukki', description: 'Pihkainen mäntypölkky. Tiivistä ja lujaa.', category: 'material', value: 7, rarity: 'uncommon', stackable: true, icon: '🪵' },
  ikihonkatukki: { name: 'Ikihongan tukki', description: 'Satoja vuosia vanhan hongan kelopuuta. Hopeanharmaa ja kova kuin luu.', category: 'material', value: 30, rarity: 'rare', stackable: true, icon: '🪵' },
  linnunpesa: { name: 'Linnunpesä', description: 'Putosi puusta. Sisällä kiiltää jotain, harakka on käynyt ostoksilla.', category: 'collectible', value: 25, rarity: 'uncommon', stackable: true, icon: '🪺' },
  kivi: { name: 'Kivi', description: 'Harmaa graniitinmurikka. Laatoiksi ja takkaan.', category: 'material', value: 1, rarity: 'common', stackable: true, icon: '🪨' },
  kuparimalmi: { name: 'Kuparimalmi', description: 'Vihertävää malmia. Sulata harkoiksi.', category: 'material', value: 4, rarity: 'common', stackable: true, icon: '🟤' },
  graniitti: { name: 'Punagraniitti', description: 'Punertava graniittilohkare. Laatoiksi ja takkaan.', category: 'material', value: 6, rarity: 'common', stackable: true, icon: '🪨' },
  rautamalmi: { name: 'Rautamalmi', description: 'Raskasta ja ruosteen punaista. Sulata harkoiksi.', category: 'material', value: 9, rarity: 'uncommon', stackable: true, icon: '🟫' },
  kvartsi: { name: 'Kvartsi', description: 'Kirkas kidekimpale. Kruunuihin ja vitriineihin.', category: 'material', value: 14, rarity: 'uncommon', stackable: true, icon: '💎' },
  hopeamalmi: { name: 'Hopeamalmi', description: 'Harmaata kiveä hopeisin juonin.', category: 'material', value: 22, rarity: 'rare', stackable: true, icon: '⚪' },
  kultamalmi: { name: 'Kultamalmi', description: 'Kivessä kimaltaa kulta. Keravan kultaryntäys alkaa nyt.', category: 'material', value: 45, rarity: 'rare', stackable: true, icon: '🟡' },
  ametisti: { name: 'Ametisti', description: 'Violetti kide, joka irtosi kivestä.', category: 'collectible', value: 30, rarity: 'uncommon', stackable: true, icon: '🔮' },
  safiiri: { name: 'Safiiri', description: 'Syvänsininen jalokivi. Harvinainen löytö Keravan kalliosta.', category: 'collectible', value: 90, rarity: 'rare', stackable: true, icon: '🔷' },
  keravankristalli: { name: 'Keravan kristalli', description: 'Sisältä hohtava kide. Kukaan ei tiedä, mistä se on peräisin.', category: 'collectible', value: 1200, rarity: 'legendary', stackable: true, icon: '💠' },
  // ---- Käsityö (game/crafting): made at the workbench
  koivulankku: { name: 'Koivulankku', description: 'Höylätty koivulankku. Huonekaluihin.', category: 'material', value: 5, rarity: 'common', stackable: true, icon: '🟨' },
  mantylankku: { name: 'Mäntylankku', description: 'Leveä mäntylankku, pinta öljytty.', category: 'material', value: 9, rarity: 'uncommon', stackable: true, icon: '🟧' },
  ikihonkalankku: { name: 'Ikihonkalankku', description: 'Kelohongasta sahattu lankku. Huonekalujen aatelia.', category: 'material', value: 35, rarity: 'rare', stackable: true, icon: '🟫' },
  kivilaatta: { name: 'Kivilaatta', description: 'Tasaiseksi lohkottu kivilaatta.', category: 'material', value: 4, rarity: 'common', stackable: true, icon: '⬜' },
  graniittilaatta: { name: 'Graniittilaatta', description: 'Kiillotettu punagraniittilaatta.', category: 'material', value: 16, rarity: 'uncommon', stackable: true, icon: '🟥' },
  kupariharkko: { name: 'Kupariharkko', description: 'Punertava kupariharkko.', category: 'material', value: 12, rarity: 'common', stackable: true, icon: '🟠' },
  rautaharkko: { name: 'Rautaharkko', description: 'Taottava rautaharkko.', category: 'material', value: 22, rarity: 'uncommon', stackable: true, icon: '⬛' },
  hopeaharkko: { name: 'Hopeaharkko', description: 'Kiiltävä hopeaharkko.', category: 'material', value: 55, rarity: 'rare', stackable: true, icon: '⚪' },
  kultavalanne: { name: 'Kultavalanne', description: 'Pieni itse valettu kultaharkko. Koruihin.', category: 'material', value: 110, rarity: 'rare', stackable: true, icon: '🟡' },
  kuparisormus: { name: 'Kuparisormus', description: 'Itse taottu kuparisormus. Vihertää vähän.', category: 'collectible', value: 25, rarity: 'common', equipSlot: 'accessory', icon: '💍' },
  hopeasormus: { name: 'Hopeasormus', description: 'Hopeasormus ametistilla. Käsityötä Keravalta.', category: 'collectible', value: 160, rarity: 'rare', equipSlot: 'accessory', icon: '💍' },
  // furniture: placed in your home (game/crafting FURNITURE)
  jakkara: { name: 'Jakkara', description: 'Kolmijalkainen puujakkara. Kalustettava kotiin: tuolin paikka.', category: 'furniture', value: 10, rarity: 'common', icon: '🪑' },
  keinutuoli: { name: 'Keinutuoli', description: 'Koivuinen keinutuoli. Mummolan tunnelmaa. Tuolin paikka.', category: 'furniture', value: 90, rarity: 'uncommon', icon: '🪑' },
  puupoyta: { name: 'Puupöytä', description: 'Tukeva lautapöytä. Pöydän paikka.', category: 'furniture', value: 25, rarity: 'common', icon: '🟫' },
  koivupoyta: { name: 'Koivupöytä', description: 'Vaalea koivuinen ruokapöytä. Pöydän paikka.', category: 'furniture', value: 70, rarity: 'uncommon', icon: '🟫' },
  puusanky: { name: 'Puusänky', description: 'Yksinkertainen lautasänky. Sängyn paikka.', category: 'furniture', value: 30, rarity: 'common', icon: '🛏️' },
  mantysanky: { name: 'Mäntysänky', description: 'Leveä mäntysänky. Uni maistuu. Sängyn paikka.', category: 'furniture', value: 140, rarity: 'uncommon', icon: '🛏️' },
  ikihonkasanky: { name: 'Ikihonkasänky', description: 'Kelohongasta veistetty kuninkaallinen sänky kultakoristein. Sängyn paikka.', category: 'furniture', value: 900, rarity: 'epic', icon: '🛏️' },
  kivitakka: { name: 'Kivitakka', description: 'Muurattu kivitakka. Rätisee mukavasti. Takan paikka.', category: 'furniture', value: 60, rarity: 'common', icon: '🔥' },
  graniittitakka: { name: 'Graniittitakka', description: 'Punagraniittinen varaava takka. Takan paikka.', category: 'furniture', value: 240, rarity: 'rare', icon: '🔥' },
  kirjahylly: { name: 'Kirjahylly', description: 'Koivuinen kirjahylly. Hyllyn paikka.', category: 'furniture', value: 45, rarity: 'common', icon: '📚' },
  kristallivitriini: { name: 'Kristallivitriini', description: 'Ikihonkainen vitriini, jossa hohtaa Keravan kristalli. Hyllyn paikka.', category: 'furniture', value: 1800, rarity: 'legendary', icon: '🗄️' },
  kuparilamppu: { name: 'Kuparilamppu', description: 'Taottu kuparinen kattovalaisin. Kattovalaisimen paikka.', category: 'furniture', value: 50, rarity: 'common', icon: '💡' },
  kristallikruunu: { name: 'Kristallikruunu', description: 'Hopeaa ja kvartsia. Säkenöi. Kattovalaisimen paikka.', category: 'furniture', value: 420, rarity: 'epic', icon: '✨' },
  graniittikeittio: { name: 'Graniittikeittiö', description: 'Mäntykaapit ja graniittitaso. Keittiön paikka.', category: 'furniture', value: 260, rarity: 'rare', icon: '🍽️' },
  ...Object.fromEntries(
    FISH.map((f): [string, Def] => [
      f.id,
      {
        name: f.name,
        description: f.kind === 'mutant' ? `${f.description} ☢️ Radioaktiivinen: syöminen vie HP:ta ja nostaa säteilyä.` : f.description,
        category: f.kind === 'junk' ? 'misc' : 'food',
        value: f.value,
        rarity: f.rarity,
        stackable: true,
        icon: f.icon,
        ...(f.effects ? { effects: f.effects } : {}),
      },
    ]),
  ),
};

/** Ids of everything that comes out of the river (kept out of loot and drops). */
export const RIVER_CATCH = new Set(FISH.map((f) => f.id));

export const ITEMS: Record<string, ItemDef> = Object.fromEntries(Object.entries(defs).map(([id, d]) => [id, { id, stackable: false, ...d }]));

export const itemName = (id: string) => ITEMS[id]?.name ?? id;
export const itemIcon = (id: string) => ITEMS[id]?.icon ?? '📦';

export const RARITY_NAMES: Record<Rarity, string> = { common: 'Tavallinen', uncommon: 'Epätavallinen', rare: 'Harvinainen', epic: 'Eeppinen', legendary: 'Legendaarinen' };
export const RARITY_COLORS: Record<Rarity, string> = { common: '#c8ccd2', uncommon: '#5ee07a', rare: '#3a9bff', epic: '#c084fc', legendary: '#ffb43c' };

/** Items that can turn up lying around the map, weighted by rarity. */
/** Found only in package drops, never lying around. */
export const DROP_ONLY = new Set(['kultasorkkarauta', 'kultanokka']);
/** Gathered from trees and rocks or made at the workbench: never lying around as loot or in drops. */
export const GATHERED_OR_CRAFTED = new Set(['kuusitukki', 'koivutukki', 'mantytukki', 'ikihonkatukki', 'linnunpesa', 'kivi', 'kuparimalmi', 'graniitti', 'rautamalmi', 'kvartsi', 'hopeamalmi', 'kultamalmi', 'ametisti', 'safiiri', 'keravankristalli', 'koivulankku', 'mantylankku', 'ikihonkalankku', 'kivilaatta', 'graniittilaatta', 'kupariharkko', 'rautaharkko', 'hopeaharkko', 'kultavalanne', 'kuparisormus', 'hopeasormus']);
export const WORLD_LOOT = Object.values(ITEMS).filter((i) => i.category !== 'quest' && i.category !== 'food' && i.category !== 'drug' && !i.price && i.id !== 'oljy' && i.id !== 'feikkipussi' && !DROP_ONLY.has(i.id) && !RIVER_CATCH.has(i.id) && !GATHERED_OR_CRAFTED.has(i.id) && i.category !== 'furniture');
/** What a package drop can hold: every legendary item. */
export const DROP_POOL = Object.values(ITEMS).filter((i) => i.rarity === 'legendary' && i.category !== 'quest' && !RIVER_CATCH.has(i.id) && !GATHERED_OR_CRAFTED.has(i.id) && i.category !== 'furniture').map((i) => i.id);
export const RARITY_WEIGHT: Record<Rarity, number> = { common: 60, uncommon: 26, rare: 10, epic: 3.4, legendary: 0.6 };

/** Paint colour of each spray can. */
export const SPRAY_COLORS: Record<string, string> = {
  spraymaali: '#1b1d22',
  spray_punainen: '#e23b3b',
  spray_sininen: '#3a7bd5',
  spray_keltainen: '#ffd23f',
  spray_vihrea: '#2ecc71',
  spray_valkoinen: '#f4f4f4',
  spray_pinkki: '#ff5fb2',
};
export const isSpray = (id?: string) => !!id && id in SPRAY_COLORS;
