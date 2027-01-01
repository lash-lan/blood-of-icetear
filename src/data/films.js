// The story films, in the order they should be watched.
// They play from the Blood of Icetear channel on YouTube. The pictures are
// our own files in public/films/<slug>-640.webp and -1280.webp, so nothing is
// loaded from YouTube until a visitor presses play.
//
// To add a film: add an entry here and its two pictures. `story` is the page
// with the written version, and can be left out.
export const CHANNEL = 'https://www.youtube.com/@bloodoficetear';

export const FILM_GROUPS = [
  { key: 'first', label: 'First Age', title: 'The Rise of Humanity', note: 'Twelve films, one story. Start at the beginning.' },
  { key: 'third', label: 'Third Age', title: 'The Greywall Order', note: 'The Great Grey Wall, the brothers who man it, and the things on the other side.' },
  { key: 'legend', label: 'A legend', title: 'The White Dragon', note: '' },
];

export const FILMS = [
  {
    slug: "abels-stand",
    title: "Abel’s Stand",
    youtube: "GpJdHdRI8yM",
    time: "7:00",
    age: "first",
    part: "Part 1 of 12",
    line: "Two brothers grow up in a garden that was never built for humans. One of them is loved for standing his ground. The other one notices.",
    story: "/library/foundation-age/first-child-of-man-and-elf"
  },
  {
    slug: "the-empty-chair",
    title: "The Empty Chair",
    youtube: "ZapMTx_-LSE",
    time: "6:07",
    age: "first",
    part: "Part 2 of 12",
    line: "A table is set, a wooden horse waits, and an uncle has stopped coming to visit. The smallest people in the house are the first to feel it.",
    story: "/library/foundation-age/abel-walks-too-far"
  },
  {
    slug: "those-who-hear-the-dead",
    title: "Those Who Hear the Dead",
    youtube: "k0vwmxk6EMI",
    time: "6:23",
    age: "first",
    part: "Part 3 of 12",
    line: "Some elves can hear the dead, and for a long time that was a mercy. Then one of them asked what else could be done with a soul.",
    story: "/library/foundation-age/the-exile-of-the-soul-defilers"
  },
  {
    slug: "under-the-flowering-tree",
    title: "Under the Flowering Tree",
    youtube: "dDuDDN1Jwh0",
    time: "5:44",
    age: "first",
    part: "Part 4 of 12",
    line: "Two brothers meet under a tree in bloom. Only one of them walks away, and an entire world has to learn what a funeral is.",
    story: "/library/foundation-age/the-first-funeral"
  },
  {
    slug: "the-price",
    title: "The Price",
    youtube: "SbdC8vD3_4c",
    time: "5:07",
    age: "first",
    part: "Part 5 of 12",
    line: "A mother will not leave her son’s grave. Somebody in a hood sits down beside her, and he is the only one who tells her the truth.",
    story: "/library/foundation-age/the-first-funeral"
  },
  {
    slug: "exile",
    title: "Exile",
    youtube: "Kb8Zejlk0lY",
    time: "4:31",
    age: "first",
    part: "Part 6 of 12",
    line: "The gate closes behind the first humans. They take their children, one spear, and very little else."
  },
  {
    slug: "the-hunt-for-the-whisperer",
    title: "The Hunt for the Whisperer",
    youtube: "qGt0dA_-Mww",
    time: "6:50",
    age: "first",
    part: "Part 7 of 12",
    line: "Adamas goes looking for the voice that broke his family. He meant to go alone. Two of his people had other ideas."
  },
  {
    slug: "the-primortal-duel",
    title: "The Primortal Duel",
    youtube: "ii4IEKv3hKY",
    time: "6:22",
    age: "first",
    part: "Part 8 of 12",
    line: "One man, one spear, and a god who has never been made to kneel. Everyone who shut the gate has come to watch.",
    story: "/library/foundation-age/the-world-watches-the-duel"
  },
  {
    slug: "the-first-kingdom",
    title: "The First Kingdom",
    youtube: "6Bvoie7NHqQ",
    time: "5:05",
    age: "first",
    part: "Part 9 of 12",
    line: "Humanity finally has walls of its own. The Gods Blood arrive, bow, smile, and start counting.",
    story: "/library/foundation-age/king-solomon"
  },
  {
    slug: "the-oath-they-did-not-share",
    title: "The Oath They Did Not Share",
    youtube: "D5L3yKYOWx0",
    time: "6:54",
    age: "first",
    part: "Part 10 of 12",
    line: "A ring of stones, an alliance of every people, and one oath sworn in secret above the snow.",
    story: "/library/foundation-age/the-oath-they-did-not-share"
  },
  {
    slug: "the-clearing",
    title: "The Clearing",
    youtube: "2_M_kvzOrIM",
    time: "6:37",
    age: "first",
    part: "Part 11 of 12",
    line: "They waited until he was old and alone. They had not understood who taught the world to fight.",
    story: "/library/foundation-age/the-spear-that-was-not-meant-to-exist"
  },
  {
    slug: "the-last-morning-of-adamas",
    title: "The Last Morning of Adamas",
    youtube: "SiEJY4xHeRA",
    time: "10:22",
    age: "first",
    part: "Part 12 of 12",
    line: "The first man wakes up, makes his wife laugh, and climbs the hill one more time. His eldest son is on the road.",
    story: "/library/foundation-age/the-brother-who-waited"
  },
  {
    slug: "the-greywall-order-initiate",
    title: "The Greywall Order Initiate",
    youtube: "hSohzy_OsfM",
    time: "3:49",
    age: "third",
    part: "Third Age",
    line: "Your first night on the Wall. An old Grey Brother has six rules for you. The last man forgot one."
  },
  {
    slug: "the-bestiary",
    title: "The Bestiary",
    youtube: "zI0R0fhy4Sw",
    time: "3:16",
    age: "third",
    part: "Third Age",
    line: "There is a knight. Something keeps happening near him. A short walk through the creatures of Blood of Icetear, from the small ones to the one that is six hundred metres tall, seated."
  },
  {
    slug: "nilrealm-the-white-dragon",
    title: "Nilrealm, the White Dragon",
    youtube: "6xAEgkwR0YI",
    time: "3:09",
    age: "legend",
    part: "A legend",
    line: "The son of Ra, Titan of Power, and the Morrigan, Titan of Magic, too vast for the world he was born into. This is where Nilrealm comes from."
  }
];
