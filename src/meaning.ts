import type { Verse } from "./timing";

/** Things a word can do on screen. The position in this list is the number the particles use. */
export const EFFECTS = [
  "none", "fire", "rain", "fall", "fly", "heart", "wind", "cold", "light", "night", "break", "dance", "dream",
] as const;
export type Effect = Exclude<(typeof EFFECTS)[number], "none">;

const ENGLISH: Record<Effect, string> = {
  fire: "fire burn burning burned burnt burns flame flames heat hot ablaze ignite smoke ashes hell",
  rain: "rain raining rainy tears tear cry crying cried cries river ocean sea drown drowning water flood waves storm",
  fall: "fall falling falls fell fallen down drop drops dropping sink sinking low gravity",
  fly: "fly flying flies flew high higher rise rising sky heaven wings bird birds climb soar float moon",
  heart: "heart hearts love loved loves loving lover lovers kiss kisses kissing heartbeat baby darling",
  wind: "wind gone goodbye leave leaving leaves away disappear fade fading faded ghost lost vanish breeze blow",
  cold: "cold ice icy freeze freezing frozen snow winter december",
  light: "light lights shine shining star stars sun sunlight sunshine bright gold golden diamond diamonds glow glitter lightning fireworks",
  night: "night nights midnight dark darkness shadow shadows black tonight",
  break: "break breaking breaks broke broken shatter shattered crash crashing crack tear apart destroy ruin ruined bullet bang",
  dance: "dance dancing danced dancer shake shaking jump jumping crazy party move moving rhythm swing",
  dream: "dream dreams dreaming dreamed sleep sleeping asleep lullaby imagine memory memories forever",
};

const INDONESIAN: Record<Effect, string> = {
  fire: "api bakar terbakar membakar membara panas hangus nyala menyala asap abu neraka",
  rain: "hujan air tangis menangis nangis tangisan laut lautan samudra sungai ombak gelombang badai tenggelam basah banjir",
  fall: "jatuh terjatuh menjatuhkan turun runtuh terpuruk gugur roboh",
  fly: "terbang tinggi langit angkasa awan sayap naik melayang burung bulan surga",
  heart: "hati cinta mencintai dicintai bercinta sayang menyayangi kasih kekasih jantung rindu merindukan kangen cium",
  wind: "angin pergi hilang menghilang berlalu lenyap berpisah perpisahan meninggalkan tinggalkan pamit melepas lepaskan",
  cold: "dingin beku membeku salju es",
  light: "cahaya bercahaya terang bintang bersinar sinar matahari mentari surya kilau berkilau emas permata pelangi",
  night: "malam gelap kegelapan bayang bayangan bayangmu hitam kelam petang",
  break: "patah hancur menghancurkan pecah retak remuk rusak luka terluka sakit",
  dance: "menari tari goyang bergoyang joget loncat melompat gila pesta berdansa dansa",
  dream: "mimpi bermimpi tidur terlelap lelap khayal khayalan angan kenangan selamanya",
};

const toMap = (lists: Record<Effect, string>) =>
  new Map(Object.entries(lists).flatMap(([effect, words]) => words.split(" ").map((word) => [word, effect as Effect])));

const DICTIONARY = { en: toMap(ENGLISH), id: toMap(INDONESIAN) };
type Language = keyof typeof DICTIONARY;

/** Small words that nearly every sentence of a language has. */
const COMMON: Record<Language, Set<string>> = {
  en: new Set("the you i and to me my it is a in of that your we on for be all i'm don't".split(" ")),
  id: new Set("yang aku kau dan di ku kamu tak ini itu dengan untuk akan tuk mu dia kita pada ada tiada bila".split(" ")),
};

const clean = (word: string) =>
  word
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");

/** "air" is water in Indonesian but not in English, so the language matters. */
export function guessLanguage(verses: Verse[]): Language {
  const count = { en: 0, id: 0 };
  for (const { words } of verses) {
    for (const { text } of words) {
      const word = clean(text);
      if (COMMON.en.has(word)) count.en++;
      if (COMMON.id.has(word)) count.id++;
    }
  }
  return count.id > count.en ? "id" : "en";
}

export function effectOf(text: string, language: Language): Effect | undefined {
  const word = clean(text);
  const words = DICTIONARY[language];
  // "Hati-hati" means "careful", not "hearts".
  if (word === "hati-hati") return undefined;
  const simple = (word.includes("-") ? word.split("-")[0] : word).replace(/'s$/, "");
  const known = words.get(simple);
  if (known) return known;
  // "burnin'" is "burning", and "hatiku" is "hati" with an ending.
  return language === "en"
    ? words.get(simple.replace(/in$/, "ing"))
    : words.get(simple.replace(/(nya|ku|mu|lah|kah)$/, ""));
}

/** Marks the words that can act out what they mean, each effect at most once per line. */
export function addEffects(verses: Verse[]): Verse[] {
  const language = guessLanguage(verses);
  return verses.map((verse) => {
    const used = new Set<Effect>();
    const words = verse.words.map((word) => {
      const effect = effectOf(word.text, language);
      if (!effect || used.has(effect)) return word;
      used.add(effect);
      return { ...word, effect };
    });
    return used.size > 0 ? { ...verse, words } : verse;
  });
}
