import type { SkillId } from '../types/game';

export interface SkillDef {
  id: SkillId;
  name: string;
  icon: string;
  description: string;
}

export const SKILLS: SkillDef[] = [
  { id: 'strength', name: 'Voima', icon: '💪', description: 'Kuntosali, kantaminen ja Aseman Areenan tönäisyt.' },
  { id: 'endurance', name: 'Kestävyys', icon: '🫀', description: 'Pidemmät lenkit, enemmän energiaa, parempi torjunta.' },
  { id: 'running', name: 'Juoksu', icon: '👟', description: 'Nopeampi liikkuminen ja ketterämpi väistö.' },
  { id: 'cooking', name: 'Ruoanlaitto', icon: '🍳', description: 'Raaka-aineista ruokaa, joka palauttaa energiaa.' },
  { id: 'fishing', name: 'Kalastus', icon: '🎣', description: 'Keravanjoen kalat Motonetin vavalla, särjestä legendaariseen Kuningashaukeen. Vanhan tehtaan putken mutanttikaloja ei kannata syödä.' },
  { id: 'hustling', name: 'Hustlaus', icon: '🤝', description: 'Katukauppa, välitys ja paremmat hinnat. Kovempi maine avaa isommat diilit.' },
  { id: 'art', name: 'Art', icon: '🎨', description: 'Graffitit spraymaaleilla. Rähjäisiin paikkoihin plussaa karmaan, siisteille alueille miinusta. Älä jää kiinni.' },
  { id: 'martial', name: 'Kamppailu', icon: '🥊', description: 'Säkki, paini ja sparri Ahjo Training Centerissä. Yhdessä Voiman kanssa ratkaisee, pärjäätkö kun jengi käy kimppuun.' },
  { id: 'construction', name: 'Rakentaminen', icon: '🔨', description: 'Osta oma tontti ja rakenna talo: perustus, runko, katto ja ikkunat, sitten laajennukset. Materiaalit Motonetista ja K-Raudasta.' },
  { id: 'woodcutting', name: 'Puunhakkuu', icon: '🪓', description: 'Kaada puita kirveellä: kuusi, koivu, mänty ja vanhat ikihongat. Tukit lankuiksi työpenkillä tai polttopuiksi sulatukseen.' },
  { id: 'mining', name: 'Louhinta', icon: '⛏️', description: 'Louhi kiveä ja malmia hakulla Keravan kivikoista ja louhoksista: harmaakivestä kultasuoneen. Joskus kivestä irtoaa jalokivi.' },
  { id: 'crafting', name: 'Käsityö', icon: '🛠️', description: 'Työpenkillä omalla tontilla: lankut, kivilaatat, metalliharkot, työkalut, korut ja huonekalut omaan kotiin. Kalusteet nostavat kodin mukavuutta.' },
  { id: 'evasion', name: 'Kyttien pakoilu', icon: '🚨', description: 'Partioiden välttely, jahdeista karkuun pääsy ja pienempi heat.' },
];
