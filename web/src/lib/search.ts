import type { Category } from "./types";

/** One row in `catalogue/<area>.ts`. The id is stored in user data: never rename it. Words are comma separated. */
export type Entry = [id: string, name: string, category: Category, domain: string, words: string];

export interface Service {
  id: string;
  name: string;
  /** Other ways to write the name. Search words such as "burger" are not here. */
  aliases: string[];
  category: Category;
  rank: number; // 0 is the most popular
}

/** Everything the search is made from. `popular` holds ids, best known first. */
export interface Source {
  entries: Entry[];
  popular: string[];
  /** What a search word stands for: [searches, answers]. */
  guides: [searches: string, answers: string][];
}

const categoryWords: Partial<Record<Category, string>> = {
  home: "boende,bostad,hem,home,housing",
  electricity: "el,elektricitet,elbolag,electricity",
  water: "vatten,water",
  heating: "värme,heating",
  loans: "lån,bank,loan,lender",
  subscriptions: "abonnemang,prenumeration,subscription",
  food: "mat,food",
  transport: "resor,transport,travel",
  insurance: "försäkring,insurance",
  phone: "mobil,telefon,internet,bredband,phone,mobile,broadband",
  health: "hälsa,health",
  family: "familj,barn,family,kids",
  fun: "nöje,fun",
  savings: "sparande,savings",
};

/** Words that say where or which kind, not who: "Subway Lund", "KFC Sverige", "Mitt Apollo". Skipped when they are in the way. */
const towns = new Set((
  "stockholm,göteborg,goteborg,gothenburg,malmö,malmo,uppsala,lund,umeå,umea,luleå,lulea,örebro,orebro,västerås,vasteras,linköping,"
  + "linkoping,norrköping,norrkoping,helsingborg,jönköping,jonkoping,gävle,gavle,borås,boras,södertälje,sodertalje,karlstad,växjö,vaxjo,"
  + "halmstad,sundsvall,östersund,ostersund,kalmar,falun,skellefteå,skelleftea,kristianstad,solna,nacka,täby,taby,kista,visby,kiruna"
).split(","));
const extras = new Set([...towns, ...(
  "möllan,mollan,sverige,sweden,swedish,svenska,se,nu,com,www,app,appen,premium,plus,pro,privat,business,biz,företag,foretag,student,meny,butik,shop,ab,inc,"
  + "mitt,min,mina,my,nya,new,the,for,by,and,och,i,in,på,pa,ny,nytt,nära,nara,near,mig,me,köp,kop,buy,rea,sale,abonnemang,betalning,betalningar,"
  + "appar,apps,cheap,cheapest,billig,billiga,billigt,billigast,bästa,basta,best,tasty,goda"
).split(",")]);

/** Words in very many names, which alone say too little: "Love Coffee" is not about dating, nor "Lords Mobile" about operators. */
const vague = new Set((
  "of,go,on,to,at,a,with,av,för,till,från,med,en,ett,är,we,are,hyra,rent,love,surf,mobile,mobil,world,home,hem,house,street,game,tag,run,take,drive,black,"
  + "company,system,online,design,studio,social,card,cards,first,big,group,center,centrum"
).split(","));

/** What can be glued to a Swedish word without changing who is meant: "musikapp", "hamburgerrestaurang". */
const ENDINGS = /(?<=[a-zåäö]{4})(app|appen|appar|butik|butiken|butiker|affär|affar|restaurang|restauranger|abonnemang)$/;

const fold = (text: string) =>
  text
    .toLowerCase()
    .replaceAll("ø", "o")
    .replaceAll("æ", "ae")
    .replace(/(?<![\p{L}\d])([a-z]) ?& ?([a-z])(?![\p{L}\d])/gu, "$1$2") // "H&M" is one word
    .normalize("NFD");
const tidy = (text: string) => text.replace(/[\u0300-\u036f.'’´`+!]/g, "").replace(/[^a-z0-9åäö]+/g, " ").trim();

/** "Wayne's Coffee" to "waynes coffee", "Hemköp" to "hemkop". */
const plain = (text: string) => tidy(fold(text));

/** The same, but with å, ä and ö left as they are: "lås" is not "läs". */
const swedish = (text: string) => tidy(fold(text).replace(/a\u030a|[ao]\u0308/g, (letter) => letter.normalize("NFC")));

/** The same without spaces, to compare whole names: "Disney Plus" and "disneyplus". */
export const compact = (text: string) => plain(text).replaceAll(" ", "");

/** Drops Swedish and English endings, so that "burgers", "burgare" and "burger" are one word, as "kabel" and "kablar", but not "dator" and "date". */
const stem = (word: string) =>
  word.replace(/(?<=\w{3})s$/, "").replace(/((?<=[\wåäö]{3})(en|et)|(?<=[\wåäö]{4})(arna|erna|orna|are|ar|er|or|e|a))$/, "")
    .replace(/(?<=[\wåäö]{2}[^aeiouyåäö\d ])e(?=[lr]$)/, "");

const WRONG_LETTER = 1.5; // worse than a missing, extra or swapped one

/** How many typing mistakes lie between `a` and `b`. */
function mistakes(a: string, b: string): number {
  let before: number[] = [], last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : WRONG_LETTER));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, before[j - 2]! + 1);
      row.push(cost);
    }
    before = last;
    last = row;
  }
  return last[b.length]!;
}

/** Short words are often another company with one letter changed ("Swix", "Swish"), so they may differ less than long ones. */
const allowed = (length: number) => (length < 4 ? 0 : length < 6 ? 1 : length < 8 ? WRONG_LETTER : 2);

/** "lund", and "lunds" in "Lunds taxi". */
const isExtra = (word: string) => extras.has(word) || extras.has(word.replace(/s$/, ""));

/** The towns in a text, "Lunds taxi" as "lund". */
const townsIn = (text: string) =>
  plain(text).split(" ").flatMap((word) => [word, word.replace(/s$/, "")].find((town) => towns.has(town)) ?? []);

/** Terms as "| max | max burgers |": " bur" finds the start of any word and "| max |" a whole term. */
const joined = (terms: string[]) => `| ${terms.join(" | ")} |`;

const COMMON = 3; // a word shared by this many companies says what they do, not who they are
const FEW = 3; // with fewer results than this, look for typing mistakes
const TIERS = { name: 0, guide: 1, alias: 2, meaning: 3, nameStart: 4, aliasStart: 5, meaningStart: 6, words: 7, inside: 8, other: 9 };

/** Every company once, most popular first. The order is the same wherever it is made, so a rank means one company. */
export function sortCompanies({ entries, popular }: Source) {
  const rows = new Map<string, { name: string; category: Category; domain: string; words: string }>();
  for (const [id, name, category, domain, words] of entries) {
    const first = rows.get(id);
    if (first) first.words += `,${words}`;
    else rows.set(id, { name, category, domain, words });
  }
  const position = new Map(popular.map((id, i) => [id, i]));
  const place = (id: string) => position.get(id) ?? popular.length;
  return [...rows].sort(([a], [b]) => place(a) - place(b)); // stable, so files keep their order
}

/** Among equally good hits the well-known go first, then the wanted kinds. */
export function kindsFirst(list: Service[], kinds: Category[], popular: Set<string>): Service[] {
  if (!kinds.length) return list;
  const place = (s: Service) => (popular.has(s.id) ? 0 : 2) + (kinds.includes(s.category) ? 0 : 1);
  return [...list].sort((a, b) => place(a) - place(b));
}

/** "steampowered.com" in "https://www.steampowered.com/". */
const siteIn = (text: string) => /^(?:https?:\/\/)?(?:www\.)?([^\s/]+\.[a-z]{2,})\/?$/.exec(text.trim().toLowerCase())?.[1];

/** The same function, but it keeps up to `max` answers instead of working them out again. */
function remember<T>(work: (text: string) => T, max = Infinity): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => {
    if (known.size >= max) known.clear();
    if (!known.has(text)) known.set(text, work(text));
    return known.get(text)!;
  };
}

export function createCatalogue(source: Source) {
  const sorted = sortCompanies(source);
  const popular = new Set(source.popular);

  /** The searchable text of every company, with or without å, ä and ö. */
  function createIndex(spell: (text: string) => string) {
    const root = remember(stem);
    const spellings = remember((text) => [...new Set([spell(text), spell(text).replaceAll(" ", "")])].filter(Boolean));
    const terms = sorted.map(([, { words }]) => words.split(",").flatMap(spellings));
    const uses = new Map<string, number>();
    const having = new Map<string, number[]>();
    terms.forEach((list, rank) => {
      for (const word of new Set(list.map(root))) uses.set(word, (uses.get(word) ?? 0) + 1);
      for (const term of new Set(list)) having.get(term)?.push(rank) ?? having.set(term, [rank]);
    });

    const named = new Map<string, number>();
    sorted.forEach(([id], rank) => named.set(id, rank));
    sorted.forEach(([, { name }], rank) => { if (!named.has(spell(name))) named.set(spell(name), rank); });
    const guided = new Map<string, Map<number, number>>(); // search -> company -> its place among the answers
    const rooted = new Map<string, Map<number, number>>(); // the same, by the stem of the search
    const learned = new Map<number, string[]>(); // the searches a company answers
    for (const [searches, answers] of source.guides) {
      const ranks = new Set(answers.split(",").flatMap((answer) => named.get(spell(answer)) ?? having.get(spell(answer)) ?? []));
      const order = new Map([...ranks].map((rank, i) => [rank, i]));
      const keys = [...new Set(searches.split(",").flatMap(spellings))];
      for (const key of keys) if (!guided.has(key)) guided.set(key, order);
      for (const stemmed of keys.map(root)) if (stemmed.length > 3 && !rooted.has(stemmed)) rooted.set(stemmed, order);
      for (const rank of ranks) learned.set(rank, [...(learned.get(rank) ?? []), ...keys]);
    }

    const index = sorted.map(([, { name, category }], rank) => {
      const own = terms[rank]!.filter((term) => uses.get(root(term))! < COMMON);
      const meanings = [
        ...terms[rank]!.filter((term) => uses.get(root(term))! >= COMMON),
        ...(learned.get(rank) ?? []),
        ...(categoryWords[category]?.split(",").map(spell) ?? []),
      ];
      return { name: joined(spellings(name)), inside: `${spell(name)} `, alias: joined(own), meaning: joined(meanings), stems: joined([...new Set(meanings.map(root))]), own };
    });

    // Every word a typing mistake can be compared with, by its first letter.
    let vocabulary: Map<string, Set<string>> | undefined;
    const alike = (letter: string) => {
      if (!vocabulary) {
        vocabulary = new Map();
        for (const text of index.flatMap(({ name, alias, meaning }) => [name.replaceAll(" | ", " ").replace(/[| ]+/g, "|"), alias, meaning])) {
          for (const part of text.split("|")) {
            const word = part.replaceAll(" ", "");
            if (word.length > 2) (vocabulary.get(word[0]!) ?? vocabulary.set(word[0]!, new Set()).get(word[0]!)!).add(word);
          }
        }
      }
      return vocabulary.get(letter) ?? new Set<string>();
    };
    return { spell, index, having, guided, rooted, alike };
  }

  const simple = createIndex(plain);
  let accented: typeof simple | undefined; // made the first time someone types å, ä or ö

  const services = sorted.map(([id, { name, category }], rank): Service => {
    const whole = compact(name);
    const aliases = simple.index[rank]!.own.filter((term) => {
      const other = compact(term);
      return other.length > 1 && (other.startsWith(whole) || whole.startsWith(other)
        || (Math.abs(other.length - whole.length) < 3 && mistakes(other, whole) <= Math.min(allowed(other.length), WRONG_LETTER)));
    });
    return { id, name, aliases, category, rank };
  });
  const byId = new Map(services.map((s) => [s.id, s]));

  type Tiers = Service[][];
  const noTiers = (): Tiers => Array.from({ length: TIERS.other + 1 }, () => []);
  const good = (tiers: Tiers) => tiers.slice(0, TIERS.inside).flat();

  /** Hits for the search as it stands, best tier first (see TIERS). Popular first within each. */
  function match(query: string, { spell, index, having, guided, rooted }: typeof simple): Tiers {
    const q = spell(query);
    const tiers = noTiers();
    if (!q) return query.trim() ? tiers : [services];
    const whole = `| ${q} |`, start = ` ${q}`, root = `| ${stem(q)} |`;
    const words = q.split(" ").map((word) => (word.length < 4 ? ` ${word} ` : ` ${word}`));
    const last = q.split(" ").at(-1)!;
    if (!extras.has(last)) words[words.length - 1] = ` ${last}`; // still being typed
    const answers = guided.get(q) ?? (having.has(q) ? undefined : rooted.get(stem(q))); // "tenta" is a word of its own, not a tent

    index.forEach(({ name, inside, alias, meaning, stems }, rank) => {
      const known = popular.has(services[rank]!.id);
      const tier = (): number => {
        if (name.includes(whole)) return TIERS.name;
        // A company whose name begins with all that was typed goes before the answers of a guide: "papa's scooperia".
        if (answers && q.includes(" ") && name.includes(`| ${q} `)) return TIERS.name;
        if (answers?.has(rank)) return TIERS.guide;
        // One or two letters fit very many companies, so whole words such as "ai" and "el", and the well-known, come first.
        if (q.length < 3) {
          if (meaning.includes(whole)) return TIERS.guide;
          if (known && name.includes(start)) return TIERS.alias;
          if (!answers && known && alias.includes(start)) return TIERS.meaning;
        }
        if (alias.includes(whole)) return TIERS.alias;
        // With an answer of its own, "mattor" is not "matte" and "trans" is not "träning".
        if (meaning.includes(whole) || (!answers && stems.includes(root)) || name.includes(` ${q} `)) return TIERS.meaning;
        // "vatten" is a word, but also the way to Vattenfall.
        if (name.includes(start)) return known ? TIERS.meaning : TIERS.nameStart;
        if (alias.includes(start)) return TIERS.aliasStart;
        // "bra" and "trans" have answers of their own, and one or two letters start far too many words ("pr", "prenumeration").
        if (!answers && q.length > 2 && meaning.includes(start)) return TIERS.meaningStart;
        if (!answers && words.length > 1 && words.every((w) => name.includes(w) || alias.includes(w) || meaning.includes(w))) return TIERS.words;
        // Four letters in the middle of a name are chance ("orca" in Lorcana), at its end they are often meant ("flix").
        return !answers && q.length > 3 && inside.includes(q.length > 4 ? q : `${q} `) ? TIERS.inside : -1;
      };
      tiers[tier()]?.push(services[rank]!);
    });
    if (answers) tiers[TIERS.guide]!.sort((a, b) => (answers.get(a.rank) ?? Infinity) - (answers.get(b.rank) ?? Infinity) || a.rank - b.rank);
    return tiers;
  }

  /** The search with å, ä and ö taken seriously when they are typed. Whole names count without them too. */
  const direct = remember((query): Tiers => {
    if (!/[åäö]/i.test(query.normalize("NFC"))) return match(query, simple);
    const exact = match(query, (accented ??= createIndex(swedish)));
    const loose = match(query, simple);
    const enough = good(exact).length >= FEW;
    return exact.map((list, i) => [...list, ...(enough && i !== TIERS.name && i !== TIERS.alias ? [] : loose[i]!)]);
  }, 200);

  /** Companies with the word that was probably meant: the closest words, in each names before meanings. */
  function mistyped(query: string): Service[] {
    const q = compact(query);
    const limit = allowed(q.length);
    if (!limit) return [];
    let best = limit, words: string[] = [];
    const compare = (word: string, other: string) => {
      if (Math.abs(other.length - q.length) > best) return;
      const distance = mistakes(q, other);
      if (distance > best || (distance === best && words.includes(word))) return;
      if (distance < best) words = [];
      best = distance;
      words.push(word);
    };
    const candidates = [...simple.alike(q[0]!)];
    for (const word of candidates) compare(word, word);
    // A long word may still be on its way.
    const typing = !words.length && q.length > 5;
    if (typing) for (const word of candidates) if (word.length > q.length) compare(word, word.slice(0, q.length));
    // A forgotten letter is more common than one too many, so longer words come first.
    words.sort((a, b) => b.length - a.length);
    const kinds = typing ? [TIERS.name, TIERS.nameStart] : [TIERS.name, TIERS.guide, TIERS.alias, TIERS.meaning, TIERS.nameStart];
    return words.flatMap((word) => {
      const tiers = match(word, simple);
      return kinds.flatMap((tier) => (word.length < 4 && tier > TIERS.alias ? [] : tiers[tier]!)); // "noir" is not "nor", nor Nordea
    });
  }

  /** The words of a search, "netflix.com" as two. */
  const wordsOf = (query: string) => swedish(query.replace(/\.(?=\w{2,3}\b)/g, " ")).split(" ").slice(0, 8);

  /** Hits for the search without the words in `extras` and without glued endings, if it has any of them. */
  function trimmed(query: string): Tiers {
    const words = wordsOf(query);
    const telling = words.filter((word) => !isExtra(word)).map((word) => word.replace(ENDINGS, ""));
    return telling.length && telling.join(" ") !== words.join(" ") ? direct(telling.join(" ")) : noTiers();
  }

  /** When all the words together say little: first without the words in `extras`, then the companies and the meanings in it. */
  function parts(query: string, rest: Tiers): Service[] {
    const words = wordsOf(query);
    const telling = words.filter((word) => !isExtra(word));
    if (!telling.length) return [];
    if (rest[TIERS.name]!.length) return rest[TIERS.name]!;
    if (rest[TIERS.alias]!.length) return rest.slice(0, TIERS.meaning).flat();
    if (good(rest).length) return good(rest);
    if (words.length < 2) return [];

    const names: Service[] = [], guides: Service[] = [], found: Service[] = [];
    for (let size = telling.length; size > 0; size--) {
      for (let from = 0; from + size <= telling.length; from++) {
        const phrase = telling.slice(from, from + size).join(" ");
        if (phrase.length < 2 || vague.has(phrase)) continue;
        const tiers = direct(phrase);
        names.push(...tiers[TIERS.name]!);
        // "ai" is no reason to show Airbnb, and "teams phone" is about Microsoft Teams, not sports teams.
        if (phrase.length < 3 || tiers[TIERS.name]!.length) continue;
        guides.push(...tiers[TIERS.guide]!);
        found.push(...tiers[TIERS.alias]!);
      }
    }
    const clear = telling.filter((word) => word.length > 2 && !vague.has(word) && !direct(word)[TIERS.name]!.length);
    for (const word of clear) found.push(...direct(word)[TIERS.meaning]!);
    const all = [...names, ...guides, ...found];
    return all.length ? all : clear.filter((word) => word.length > 4).flatMap(mistyped);
  }

  const answers = new Map<string, Tiers>();

  /** Hits for a search without a star, see `tiersOf`. */
  function tiersOfText(text: string): Tiers {
    const tiers = direct(text).map((list) => [...list]);
    if (!compact(text)) return tiers;
    const site = siteIn(text);
    if (site) tiers[TIERS.name]!.unshift(...services.filter((_, rank) => sorted[rank]![1].domain === site));
    const words = wordsOf(text), telling = words.filter((word) => !isExtra(word)), here = townsIn(text);
    // A name, a word explained in `guides` or another way to write a name says enough, but "taxi malmö" is more than Taxi Skåne.
    const alias = tiers[TIERS.alias]!.length > 0;
    if (tiers[TIERS.name]!.length || tiers[TIERS.guide]!.length || (alias && !here.length)) return tiers;
    const rest = trimmed(text);
    if (tiers[TIERS.words]!.length) {
      // "gym plus" is about gyms, but in "gym umeå" the town matters. "Shopify email" is Shopify before those that work with it.
      if (!here.length) tiers[TIERS.meaning]!.push(...rest.slice(0, TIERS.nameStart).flat());
      if (telling.length > 1 && !vague.has(telling[0]!)) tiers[TIERS.meaning]!.push(...direct(telling[0]!)[TIERS.name]!);
    }
    if (!alias && good(tiers).length < FEW && !good(rest).length) tiers[TIERS.other]!.push(...mistyped(here.length ? telling.join(" ") : text));
    if (!alias) tiers[TIERS.name]!.push(...rest[TIERS.name]!); // "AirKey app"
    if (!good(tiers).length || rest.some((list) => list.length) || words.some(isExtra)) tiers[TIERS.other]!.push(...parts(text, rest));
    // "Taxi Umeå" is not Taxi Stockholm.
    const elsewhere = (s: Service) => townsIn(s.name).some((town) => !here.includes(town));
    return here.length ? tiers.map((list) => list.filter((s) => !elsewhere(s))) : tiers;
  }

  /** All hits, best first. The last tier holds guesses: typing mistakes, and parts of the search. */
  function tiersOf(query: string): Tiers {
    const known = answers.get(query);
    if (known) return known;
    // A statement says "PAYPAL *STEAM": the shop is behind the star, and how it was paid before it.
    const [, payment, shop] = /^([^*]+)\*(.+)$/.exec(query) ?? [];
    let tiers = tiersOfText(shop ?? query);
    if (payment) {
      const paid = direct(payment);
      const payer = paid[TIERS.name]!.length ? paid[TIERS.name]! : paid[TIERS.alias]!;
      if (payer.length) {
        const best = good(tiers).length ? tiers.find((list) => list.length)! : []; // "UBR* PENDING" has no shop
        tiers = noTiers();
        tiers[TIERS.name]!.push(...best, ...payer);
      }
    }
    const seen = new Set<Service>();
    const unique = tiers.map((list) => list.filter((s) => !seen.has(s) && seen.add(s)));
    if (answers.size > 50) answers.clear();
    answers.set(query, unique);
    return unique;
  }

  function search(query: string, kinds: Category[] = []): Service[] {
    const best = (s: Service) => popular.has(s.id) && kinds.includes(s.category);
    return tiersOf(query).flatMap((list, tier) => {
      if (tier === TIERS.other) return list; // the company that was typed is first here, and stays there
      // The answers of a guide have an order of their own, so only the well-known of the wanted kinds move up.
      if (tier === TIERS.guide) return [...list.filter(best), ...list.filter((s) => !best(s))];
      return kindsFirst(list, kinds, popular);
    });
  }

  /** How many hits start with what was typed or mean it; letters inside a name and guesses do not count. */
  const countGoodHits = (query: string) => good(tiersOf(query)).length;

  /** Every way to write a company's name, to the ranks of those called so: names first, then other ways to write one. */
  const spellings = new Map<string, number[]>();
  const add = (name: string, rank: number) => {
    const ranks = spellings.get(compact(name)) ?? [];
    if (!ranks.includes(rank)) spellings.set(compact(name), [...ranks, rank]);
  };
  for (const { name, rank } of services) add(name, rank);
  for (const { aliases, rank } of services) for (const alias of aliases) add(alias, rank);

  /** Does the slow first-time work of a search with å, ä or ö and of a typing mistake before anyone waits for it. */
  function prepare() {
    accented ??= createIndex(swedish);
    simple.alike("a");
  }

  return { services, byId, search, countGoodHits, spellings, prepare };
}
