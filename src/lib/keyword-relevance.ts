/**
 * Does this suggestion belong to this business?
 *
 * Google autocomplete answers about whatever is biggest, not about the
 * client. Run against nineteen unrelated sites on 27 Dec 2026, the seed
 * was often right and the answers were about somebody else: "aeo"
 * (Webflow's answer-engine tools) returned American Eagle flip flops,
 * "cms" (Drupal) returned "cms to inches", "integrations" (Ghost)
 * returned "integration by parts".
 *
 * The rule is the site's own words. A suggestion is the seed plus other
 * words; those other words must be ordinary search wording ("best",
 * "near me", "price") or something the site itself says. "cms software"
 * passes on drupal.org because the site talks about software. "cms to
 * inches" does not, because it never mentions inches.
 */

const SEGMENTER = new Intl.Segmenter(undefined, { granularity: "word" });

/** Words, in any script. Japanese, Chinese and Thai have no spaces. */
export function wordsOf(text: string): string[] {
  const out: string[] = [];
  for (const s of SEGMENTER.segment(
    text.toLowerCase().replace(/[’‘]/g, "'"),
  )) {
    if (s.isWordLike) out.push(s.segment.replace(/'s$/, ""));
  }
  return out;
}

const list = (s: string) => s.trim().split(/\s+/);

/**
 * Small words that join a phrase rather than name anything.
 *
 * Several languages, because the sites are. Short on purpose: a missing
 * one costs a phrase, a wrong one splits a real product name.
 */
const FUNCTION_WORDS = new Set(
  list(`
  a an the and or but nor so of to in on at by for from with without into onto
  over under about after before between through during against within across
  as is are was were be been being am do does did has have had having can could
  will would shall should may might must not no yes if then than that this these
  those there here it its i me my we us our ours you your yours he him his she
  her they them their who whom whose which what when where why how all any each
  every both few more most much many some such only own same too very just also
  up down out off again once now ever never always while because until

  el la los las un una unos unas y o de del al en con sin por para su sus tu tus
  mi mis nuestro nuestra nuestros nuestras cómo es son que como más se lo

  le les des du une et ou au aux dans sur avec sans pour par son sa ses votre
  vos notre nos ce cette ces est sont qui que plus

  der die das den dem ein eine einen einem einer und oder im am an auf aus bei
  mit nach von vom zu zum zur für über unter ist sind wir sie ihr ihre unser
  unsere nicht auch

  o os as um uma e do da dos das no na nos nas com sem por para seu sua nosso
  nossa são

  il lo gli uno di del della dei delle nel nella con per tra fra che è sono

  het een van voor met op bij naar uit is zijn wij onze uw

  og i på til med af som en et er vi

  och att det som för av är
  `),
);

/** Verbs and adverbs a company uses about itself. Never part of a search. */
const SELF_TALK = new Set(
  list(`
  build builds building deliver delivers delivering grow grows growing help
  helps helping provide provides providing offer offers offering create creates
  creating make makes making specialise specialises specialize specializes
  specialising specializing work works working serve serves serving let lets
  letting get gets getting give gives giving find finds discover explore enjoy
  bring brings turn turns keep keeps use uses using need needs want wants learn
  start starts started join shop browse visit see try meet meets love loves
  trusted leading premier trust welcome introducing easily simply quickly
  beautifully designed built made powered based including include includes
  located established founded since today new world world's best-in-class
  everything anything something everyone anyone thousands millions hundreds
  sell sells selling focused focusing dedicated committed view plan plans
  encuentra descubre conoce compra ver découvrez trouvez profitez entdecken
  finden begrüßt vereinbaren scopri trova descubra encontre ontdek
  `),
);

/** Nouns that end a clause without adding to what it names. */
const TRAILING_FILLER = new Set(
  list(`strategies strategy solutions solution needs options feel experience
  experiences range ranges team teams businesses business customers clients
  company companies people way ways site website official home page homepage`),
);

/** Ordinary search wording that says nothing about which business is meant. */
const SEARCH_WORDS = new Set(
  list(`
  best top good great cheap cheapest affordable free premium professional local
  near nearby me online buy shop store price prices pricing cost costs rate
  rates quote deal deals sale discount offer offers review reviews rating
  ratings compare comparison vs versus alternative alternatives like similar
  example examples guide tutorial tips ideas checklist template templates
  beginner beginners service services company companies agency agencies
  provider providers supplier suppliers manufacturer manufacturers wholesale
  wholesaler expert experts specialist specialists contractor contractors
  software platform tool tools app apps system website
  open now today emergency same day 24 hour hours custom small large big new
  used men women kids business businesses home

  precio precios barato baratos mejor mejores cerca comprar tienda opiniones
  prix pas cher meilleur meilleure meilleurs acheter avis ligne boutique proche
  preis preise günstig kaufen beste bester bestes nähe erfahrungen test online-shop
  preço preços melhor melhores perto loja
  prezzo prezzi migliore migliori vicino negozio recensioni
  prijs prijzen goedkoop kopen beste winkel
  価格 値段 通販 おすすめ 人気 口コミ 比較 安い 店舗 近く
  价格 推荐 便宜 哪里 购买
  कीमत सस्ता
  سعر أسعار شراء أفضل
  `),
);

/**
 * Searches nobody becomes a customer from.
 *
 * Dictionary lookups, job hunting and homework are what autocomplete
 * offers first for any ordinary word, so they arrive in bulk.
 */
const NOT_A_BUYER =
  /\b(meaning|definition|synonyms?|antonyms?|pronunciation|translat(e|ion)|crossword|meme|lyrics|salary|salaries|jobs?|vacanc(y|ies)|internship|interview questions?|wikipedia|reddit|quora|ppt|pdf|class \d+|in (hindi|urdu|punjabi|tamil|telugu|marathi|bengali|gujarati|spanish|french|german))\b/i;

/** Search wording that also says what sort of thing it is: "cms software". */
const KINDS = new Set(list("software platform platforms tool tools app apps system agency"));

const ENDINGS = /^(s|es|e|ed|d|er|ers|r|rs|ing|ings|en|al|y)$/;

/** Same word, allowing for an ending: tape/tapes, plumber/plumbing. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < 3) return false;
  // Only a real ending counts. "Up to three more letters" matched
  // "flatten" to "flat" and "deskew" to "desk", and offered shop desks to
  // an image tool.
  if (long.startsWith(short) && ENDINGS.test(long.slice(short.length))) return true;
  const stem = (w: string) =>
    w.length > 5 ? w.replace(/(ations?|ings?|ers?|ies|ors?|es|ed|s|e|y)$/, "") : w;
  return stem(a).length >= 4 && stem(a) === stem(b);
}

/** Scripts where two characters are a whole word: 天気, 予約, 날씨. */
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

/** Words that carry meaning, in any script. `min` is for spelled-out ones. */
export function meaningfulWords(text: string, min = 3): string[] {
  return wordsOf(text).filter(
    (w) => w.length >= (DENSE.test(w) ? 2 : min) && !FUNCTION_WORDS.has(w),
  );
}

/**
 * Finds a phrase as whole words, in any script.
 *
 * `\b` only knows English letters: it never matched "天気" or "café " and
 * matched "rs" inside "ärs". Scripts written without spaces have no word
 * edge to ask for.
 */
export function phrasePattern(phrase: string, flags = "iu"): RegExp {
  const p = phrase
    .trim()
    .replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  const letter = "[\\p{L}\\p{N}\\p{M}]";
  return new RegExp(DENSE.test(phrase) ? p : `(?<!${letter})${p}(?!${letter})`, flags);
}

const isPlain = (w: string) => FUNCTION_WORDS.has(w) || /^\d+$/.test(w);

/** The words that carry meaning. */
export function contentWords(text: string): string[] {
  return wordsOf(text).filter((w) => !isPlain(w));
}

export type RelevanceContext = {
  /** Words the site uses. */
  words: ReadonlySet<string>;
  /** Places the client serves, which are always welcome in a search. */
  places?: string[];
  /** Its customers are nearby. */
  local?: boolean;
  /** A site that explains things wants "what is" searches; a shop does not. */
  editorial?: boolean;
};

export function isRelevant(
  suggestion: string,
  seed: string,
  ctx: RelevanceContext,
): boolean {
  if (!ctx.editorial && NOT_A_BUYER.test(suggestion)) return false;
  if (ctx.editorial && /\bnear me\b/i.test(suggestion)) return false;

  const seedWords = contentWords(seed);
  if (seedWords.length === 0) return false;
  const words = contentWords(suggestion);

  // Autocomplete corrects the seed into something else ("aeo" into
  // "american eagle"), and what comes back is then not about it at all.
  const carried = seedWords.filter((s) => words.some((w) => sameWord(s, w)));
  const needed =
    seedWords.length <= 2 ? seedWords.length : Math.ceil(seedWords.length * 0.6);
  if (carried.length < needed) return false;

  const places = (ctx.places ?? []).flatMap(wordsOf);
  const unknown = words.filter(
    (w) =>
      !seedWords.some((s) => sameWord(s, w)) &&
      !SEARCH_WORDS.has(w) &&
      !places.includes(w) &&
      !knows(ctx.words, w),
  );
  // One word on its own ("design", "themes", "food") matches everybody, so
  // it needs a second word that is the site's own, or a local customer
  // looking for the thing itself: "dentures near me".
  if (seedWords.length === 1) {
    const second = words.some(
      (w) =>
        !sameWord(seedWords[0], w) &&
        (!SEARCH_WORDS.has(w) || KINDS.has(w)) &&
        knows(ctx.words, w),
    );
    const nearby = !!ctx.local && /\b(near me|cost|price)\b/i.test(suggestion);
    if (!second && !nearby) return false;
  }
  // One surprise is allowed when the seed is specific enough to hold the
  // meaning by itself: "drain cleaning brush" is still drain cleaning.
  // A one-word seed holds nothing, so there it means another subject.
  return unknown.length <= (carried.length >= 2 ? 1 : 0);
}

function knows(words: ReadonlySet<string>, w: string): boolean {
  if (words.has(w)) return true;
  if (w.length < 4) return false;
  for (const known of words) if (known.length >= 4 && sameWord(known, w)) return true;
  return false;
}

/**
 * The phrases in a piece of prose that name something.
 *
 * Splits at punctuation and at joining words, and keeps what is left
 * between them. "a virtual collaborative whiteboard tool that lets you
 * easily sketch diagrams" gives "virtual collaborative whiteboard tool"
 * and "sketch diagrams". A two-word window over the same text gave "tool
 * lets" and "lets easily".
 */
export function phrasesInProse(
  text: string,
  exclude: ReadonlySet<string> = new Set(),
): string[] {
  const out: string[] = [];
  const keep = (words: string[]) => {
    while (words.length > 1 && TRAILING_FILLER.has(words[words.length - 1])) words.pop();
    if (words.length < 2 || words.length > 4) return;
    // "best place", "official store": wording, with nothing named.
    if (words.every((w) => SEARCH_WORDS.has(w) || VAGUE.has(w))) return;
    const phrase = words.join(" ");
    if (!out.includes(phrase)) out.push(phrase);
  };
  for (const part of text.toLowerCase().replace(/[’‘]/g, "'").split(/[^\p{L}\p{N}\p{M}\s'-]+|\s-+\s/u)) {
    let run: string[] = [];
    for (const raw of part.split(/\s+/)) {
      const w = raw.replace(/^['-]+|['-]+$/g, "");
      if (!w) continue;
      const breaks =
        isPlain(w) ||
        SELF_TALK.has(w) ||
        exclude.has(w) ||
        w.includes("'") ||
        (w.length > 4 && w.endsWith("ly") && !w.includes("-") && !LY_NOUNS.has(w));
      if (breaks) {
        keep(run);
        run = [];
      } else run.push(w);
    }
    keep(run);
  }
  return out;
}

const VAGUE = new Set(list("place places official latest modern powerful simple smart one next great leading data world page"));

const LY_NOUNS = new Set(list("family supply assembly jelly italy bully belly butterfly fly reply apply"));

/** Ends or starts mid-sentence: "the people's path to", "where there's work". */
export function isSentenceFragment(term: string): boolean {
  const words = term.toLowerCase().replace(/[’‘]/g, "'").split(/\s+/);
  const last = words[words.length - 1];
  return (
    /[?!:;,.]\s|[?!:;,]$/.test(term) ||
    /\b\w+(n't|'re|'ve|'ll|'m)\b|\b(there|here|where|what|that|it|let)'s\b/.test(words.join(" ")) ||
    (words.length > 1 && FUNCTION_WORDS.has(last)) ||
    (words.length > 2 && words.filter((w) => SELF_TALK.has(w)).length >= 2)
  );
}
